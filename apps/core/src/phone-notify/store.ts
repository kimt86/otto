// iPhone 알림 입구(O-57 N5). iOS 27 단축어 「알림」 자동화(앱마다 하나 — 토스·현대카드 …)가 받은 알림을
// POST /ingest/notify(machine 리스너, Bearer 토큰)로 보낸다. 여기는 원문을 phone_notifications 표(v43)에 30일 두고 알린다
// (bus 「phone_notify.received」 — 가계부 읽기 N6 가 듣는다).
// - 허용 앱 목록은 서버에 두지 않는다: 어느 앱 알림을 보낼지는 사용자가 단축어 자동화에서 앱을 골라 정한다(2026-12-15 정함).
// - 인증번호 꼴 알림은 저장하지 않는다(수만 센다). 감사 로그에는 앱 이름과 수만.
// - 같은 알림(앱·제목·부제·본문·받은 분)은 한 줄 — 단축어가 두 번 보내도.
// 문서: docs/notify-ingest.md, 계획 docs/plan-omi-notify.md.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Repo } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";

export const NOTIFY_TOKEN_KV = "phone_notify.token_sha256";
export const NOTIFY_PATH = "/ingest/notify";
/** 원문 보관 날 수 */
export const KEEP_DAYS = 30;
/** 몸 크기 상한(바이트) · 한 번에 받는 알림 수 */
export const MAX_BODY_BYTES = 200_000;
export const MAX_ITEMS = 50;
/** 칸 길이 상한(넘으면 자름) */
const MAX_APP = 60;
const MAX_TEXT = 2_000;

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** 입구 토큰: 만들기(값은 한 번만)·지우기·확인 — 운동 입구(HealthToken)와 같은 꼴 */
export class NotifyToken {
  private readonly repo: Repo;
  constructor(repo: Repo) {
    this.repo = repo;
  }
  configured(): boolean {
    return !!this.repo.getKv(NOTIFY_TOKEN_KV);
  }
  issue(actor = "me"): string {
    const token = `otto_n_${randomBytes(32).toString("base64url")}`;
    this.repo.setKv(NOTIFY_TOKEN_KV, sha(token));
    this.repo.audit(actor, "phone_notify.token.issued", "phone_notify", {});
    return token;
  }
  revoke(actor = "me"): void {
    this.repo.db.prepare("DELETE FROM kv WHERE key = ?").run(NOTIFY_TOKEN_KV);
    this.repo.audit(actor, "phone_notify.token.revoked", "phone_notify", {});
  }
  check(authorization: string | undefined): boolean {
    const want = this.repo.getKv(NOTIFY_TOKEN_KV);
    if (!want || !authorization) return false;
    const m = /^Bearer\s+(\S+)\s*$/i.exec(authorization);
    if (!m) return false;
    const a = Buffer.from(sha(m[1]!), "hex");
    const b = Buffer.from(want, "hex");
    return a.length === b.length && timingSafeEqual(a, b);
  }
}

export interface PhoneNotification {
  id: number;
  app: string;
  title: string;
  subtitle: string;
  body: string;
  /** 받은 시각(ISO) — 보낸 쪽 at 이 있으면 그것, 없으면 서버가 받은 때 */
  receivedAt: string;
  /** 처리 결과(N6~): null = 아직 아무도 안 봄 */
  result: string | null;
  /** 같은 알림 해시(앱·제목·부제·본문·받은 분) — 가계부 ext_id notify:<해시> */
  hash: string;
}

export interface NotifyIngestResult {
  received: number;
  stored: number;
  duplicate: number;
  /** 인증번호 꼴이라 저장하지 않은 수 */
  skipped: number;
  failed: { index: number; problem: string }[];
}

export class NotifyInputError extends Error {}

/** 인증번호·일회용 코드 꼴 — 저장하지 않는다 */
export function looksLikeOtp(text: string): boolean {
  return /인증\s*번호|인증\s*코드|보안\s*코드|확인\s*코드|일회용\s*(비밀번호|코드)|OTP|verification code|security code|passcode/i.test(text);
}

const str = (v: unknown, max: number): string | null => (typeof v === "string" ? v.trim().slice(0, max) : v === undefined || v === null ? "" : null);

/** 몸 → 알림 목록. { items: [...] } 또는 알림 하나({ app, title, subtitle, body, at }) */
export function parseNotifyBody(body: unknown): unknown[] {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new NotifyInputError("몸은 JSON 객체여야 한다"); // i18n-ignore — 기계 입구 답
  const b = body as Record<string, unknown>;
  const items = "items" in b ? b.items : [b];
  if (!Array.isArray(items)) throw new NotifyInputError("items 는 목록이어야 한다"); // i18n-ignore
  if (items.length > MAX_ITEMS) throw new NotifyInputError(`한 번에 ${MAX_ITEMS}개까지`); // i18n-ignore
  return items;
}

export class PhoneNotifyStore {
  private readonly repo: Repo;
  private readonly bus: EventBus | null;
  private readonly now: () => number;
  constructor(repo: Repo, bus: EventBus | null = null, now: () => number = Date.now) {
    this.repo = repo;
    this.bus = bus;
    this.now = now;
  }

  ingest(body: unknown, source = "shortcut"): NotifyIngestResult {
    const items = parseNotifyBody(body);
    const r: NotifyIngestResult = { received: items.length, stored: 0, duplicate: 0, skipped: 0, failed: [] };
    const nowIso = new Date(this.now()).toISOString();
    const ins = this.repo.db.prepare(
      "INSERT OR IGNORE INTO phone_notifications (app, title, subtitle, body, received_at, source, hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    );
    const stored: PhoneNotification[] = [];
    const apps = new Set<string>();
    items.forEach((it, index) => {
      if (!it || typeof it !== "object" || Array.isArray(it)) return void r.failed.push({ index, problem: "알림은 객체여야 한다" }); // i18n-ignore
      const o = it as Record<string, unknown>;
      const app = str(o.app, MAX_APP);
      const title = str(o.title, MAX_TEXT);
      const subtitle = str(o.subtitle, MAX_TEXT);
      const text = str(o.body ?? o.message, MAX_TEXT);
      if (app === null || title === null || subtitle === null || text === null) {
        const bad = (["app", "title", "subtitle", "body"] as const).filter((k, i) => [app, title, subtitle, text][i] === null).map((k) => `${k}:${Array.isArray(o[k === "body" ? (o.body !== undefined ? "body" : "message") : k]) ? "array" : typeof o[k === "body" ? (o.body !== undefined ? "body" : "message") : k]}`);
        return void r.failed.push({ index, problem: `글이 아닌 칸 ${bad.join(",")}` }); // i18n-ignore
      }
      if (!title && !subtitle && !text) return void r.failed.push({ index, problem: "제목·부제·본문이 모두 비었다" }); // i18n-ignore
      let at = nowIso;
      if (o.at !== undefined && o.at !== null && o.at !== "") {
        const ms = typeof o.at === "string" ? Date.parse(o.at) : NaN;
        if (!Number.isFinite(ms)) return void r.failed.push({ index, problem: "at 은 ISO 시각이어야 한다" }); // i18n-ignore
        at = new Date(ms).toISOString();
      }
      if (looksLikeOtp(`${title}\n${subtitle}\n${text}`)) return void r.skipped++;
      const appName = app || "?";
      const hash = sha([appName, title, subtitle, text, at.slice(0, 16)].join("\u0000"));
      const res = ins.run(appName, title, subtitle, text, at, source, hash, nowIso);
      if (res.changes === 0) return void r.duplicate++;
      r.stored++;
      apps.add(appName);
      stored.push({ id: Number(res.lastInsertRowid), app: appName, title, subtitle, body: text, receivedAt: at, result: null, hash });
    });
    this.prune();
    this.repo.audit("phone", "phone_notify.ingest", source, { apps: [...apps], received: r.received, stored: r.stored, duplicate: r.duplicate, skipped: r.skipped, failed: r.failed.length });
    for (const n of stored) this.bus?.publish("phone_notify.received", { id: n.id, app: n.app });
    return r;
  }

  get(id: number): PhoneNotification | null {
    const row = this.repo.db.prepare("SELECT * FROM phone_notifications WHERE id = ?").get(id) as unknown as Row | undefined;
    return row ? toView(row) : null;
  }

  recent(limit = 20): PhoneNotification[] {
    const rows = this.repo.db.prepare("SELECT * FROM phone_notifications ORDER BY received_at DESC, id DESC LIMIT ?").all(Math.max(1, Math.min(200, limit))) as unknown as Row[];
    return rows.map(toView);
  }

  /** 아직 처리 안 한 알림(result 가 빈 것) — 받은 차례. 가계부 읽기의 켤 때 따라잡기(N6) */
  unprocessed(limit = 500): PhoneNotification[] {
    const rows = this.repo.db.prepare("SELECT * FROM phone_notifications WHERE result IS NULL ORDER BY received_at, id LIMIT ?").all(limit) as unknown as Row[];
    return rows.map(toView);
  }

  /** 받은 시각이 [from, to](ISO) 안이고 결과가 prefix 로 시작하는 알림 — 겹침 맞추기(N7) */
  between(from: string, to: string, resultPrefix: string): PhoneNotification[] {
    const rows = this.repo.db
      .prepare("SELECT * FROM phone_notifications WHERE received_at >= ? AND received_at <= ? AND result LIKE ? ORDER BY received_at, id")
      .all(from, to, `${resultPrefix}%`) as unknown as Row[];
    return rows.map(toView);
  }

  /** 처리 결과 적기(N6~ — 「가계부 12」·「후보 3」·「버림」) */
  setResult(id: number, result: string): void {
    this.repo.db.prepare("UPDATE phone_notifications SET result = ? WHERE id = ?").run(result.slice(0, 200), id);
  }

  /** KEEP_DAYS 지난 원문 지우기. 지운 수 */
  prune(): number {
    const cut = new Date(this.now() - KEEP_DAYS * 86_400_000).toISOString();
    return Number(this.repo.db.prepare("DELETE FROM phone_notifications WHERE received_at < ?").run(cut).changes);
  }
}

interface Row {
  id: number;
  app: string;
  title: string;
  subtitle: string;
  body: string;
  received_at: string;
  result: string | null;
  hash: string;
}
const toView = (r: Row): PhoneNotification => ({ id: r.id, app: r.app, title: r.title, subtitle: r.subtitle, body: r.body, receivedAt: r.received_at, result: r.result, hash: r.hash });
