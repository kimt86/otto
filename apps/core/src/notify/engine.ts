// 알림 엔진(U30, docs/migration.md §3.8 · O-17·O-18). 모든 알림은 여기만 거쳐 푸시를 부른다(push.notify 를 직접 부르는 곳은
// 이 파일과 설정의 「시험 알림」 단추뿐 — notify/engine.test.ts 의 grep 시험).
//
// 정책:
//  - 조용 시간(기본 22:30~07:00)에 만든 알림은 푸시하지 않고 모아 두었다가 끝나는 때(07:00) 뒤 한꺼번에(여럿이면 한 줄로 묶음).
//    빼는 것: command(방금 「오토야」로 시킨 일의 결과), briefing·wrap·pre_event(사용자가 정한 시각에 나가는 것), live(승인 카드처럼
//    지금 하는 일이 기다리는 알림).
//  - 권유·동기부여(suggest·midweek)는 브리핑·정리 밖에서 하루 suggestCap(기본 3)개. 넘치면 capped — 그날 저녁 정리로 미룸
//    (이미 정리가 나갔으면 다음 날 정리로). my_turn·command 는 상한에 세지 않는다.
//  - Claude Code 세션 알림(완료·질문·권한 — 누르면 그 세션 화면)은 줄인다(2026-12-19 사용자 「알림이 너무너무 자주 와, 확 줄여 줘」 —
//    이틀에 완료 597 · 질문 301): ccThrottle 참고. 줄인 알림도 표에는 남아 오늘 띠·세션 화면에서 보인다(folded_into = 0 = 「소리 없이」).
//  - 받는 곳: 푸시 한 줄 + 오늘 띠(/api/today/strip 이 오늘 알림 목록을 읽는다).
import type { Repo, StoredEvent } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";
import { t } from "../i18n.ts";
import type { PushAction, PushMessage } from "../push/service.ts";
import { addDays, firedKey, isQuiet, kstDay, quietEnd, readRhythm } from "./policy.ts";

export const NOTIFY_KINDS = ["briefing", "wrap", "midweek", "pre_event", "review", "my_turn", "command", "suggest", "question"] as const;
export type NotifyKind = (typeof NOTIFY_KINDS)[number];

/** 하루 상한에 세는 종류(권유·동기부여) */
export const CAPPED_KINDS: ReadonlySet<NotifyKind> = new Set(["suggest", "midweek"]);
/** 조용 시간에도 바로 보내는 종류 */
/** question(매일 질문 — O-29)은 사용자가 정한 시각(아침·저녁)에 하루 두 번만 나가므로 브리핑처럼 바로 보낸다 */
export const QUIET_EXEMPT: ReadonlySet<NotifyKind> = new Set(["command", "briefing", "wrap", "pre_event", "question"]);

export interface NotifyInput {
  kind: NotifyKind;
  title: string;
  body?: string;
  /** 누르면 열 웹앱 주소(없으면 오늘 탭) */
  url?: string;
  /** 같은 tag 푸시는 새 것으로 바뀐다(없으면 otto-<kind>) */
  tag?: string;
  /** 같은 ref 알림은 두 번 만들지 않는다 */
  ref?: string;
  /** 지금 하는 일이 기다리는 알림(승인 카드 등) — 조용 시간에도 바로 */
  live?: boolean;
  /** 푸시 동작 단추(「오토야」 명령 결과의 「되돌리기」 — U29). 표 actions_json 에 남고 푸시 payload 에 실린다 */
  actions?: PushAction[];
  /** 이때 보낸다(예약 — U32 일정 전 준비: 일정 10분 전). 지났거나 없으면 바로. 조용 시간 판단도 이 시각으로 */
  at?: number;
}

export type NotifyStatus = "sent" | "held" | "capped" | "folded" | "muted";

/** Claude Code 세션 알림 줄이기(2026-12-19) */
export const CC_SESSION_URL = "/#/workshop/session/";
/** 같은 세션: 완료는 이 안에 그 세션 알림이 나갔으면 소리 없이 */
export const CC_DONE_GAP_MS = 60 * 60_000;
/** 같은 세션: 질문·권한은 이 안에 그 세션 질문·권한이 나갔으면 소리 없이 */
export const CC_ASK_GAP_MS = 15 * 60_000;
/** 모든 세션 합쳐: Claude Code 푸시는 이 간격에 하나 — 그 사이 것은 모았다가 한 줄로 */
export const CC_ANY_GAP_MS = 15 * 60_000;
/** 소리 없이 남긴 알림 표시(folded_into 0 — 실제 알림 번호는 1부터) */
const MUTED = 0;

export interface Notification {
  id: number;
  kind: NotifyKind;
  title: string;
  body: string;
  url: string | null;
  tag: string | null;
  ref: string | null;
  live: boolean;
  day: string;
  createdAt: string;
  deliverAt: string;
  deliveredAt: string | null;
  capped: boolean;
  deferredTo: string | null;
  foldedInto: number | null;
  actions: PushAction[];
  status: NotifyStatus;
}

interface Row {
  id: number;
  kind: NotifyKind;
  title: string;
  body: string;
  url: string | null;
  tag: string | null;
  ref: string | null;
  live: number;
  day: string;
  created_at: string;
  deliver_at: string;
  delivered_at: string | null;
  capped: number;
  deferred_to: string | null;
  folded_into: number | null;
  actions_json?: string | null;
}

export interface PushPort {
  notify(m: PushMessage): Promise<{ sent: number; failed: number }>;
  /** 바탕 이벤트(승인 요청·안경 끊김·세션 끝남) → 푸시 글 */
  messageFor(e: StoredEvent): PushMessage | null;
}

export interface NotifyResult {
  notification: Notification;
  /** duplicate: 같은 ref 가 이미 있어 새로 만들지 않음 */
  status: NotifyStatus | "duplicate";
}

export const TODAY_URL = "/#/today";
/** 알림함을 마지막으로 연 시각(kv) */
export const INBOX_SEEN_KV = "notify.inbox.seenAt";

/** 알림함 커서 「<ISO>|<id>」 → 값(깨졌으면 null — 첫 쪽) */
export function parseCursor(c: string | null | undefined): { at: string; id: number } | null {
  if (!c) return null;
  const m = c.match(/^(\d{4}-\d{2}-\d{2}T[\d:.]+Z)\|(\d+)$/);
  return m ? { at: m[1]!, id: Number(m[2]) } : null;
}

export class NotificationEngine {
  private readonly repo: Repo;
  private readonly push: PushPort;
  readonly now: () => number;
  private readonly log: (m: string) => void;

  constructor(d: { repo: Repo; push: PushPort; now?: () => number; log?: (m: string) => void }) {
    this.repo = d.repo;
    this.push = d.push;
    this.now = d.now ?? Date.now;
    this.log = d.log ?? (() => {});
  }

  private view(r: Row): Notification {
    const status: NotifyStatus = r.folded_into === MUTED ? "muted" : r.folded_into !== null ? "folded" : r.capped ? "capped" : r.delivered_at ? "sent" : "held";
    return {
      id: r.id,
      kind: r.kind,
      title: r.title,
      body: r.body,
      url: r.url,
      tag: r.tag,
      ref: r.ref,
      live: r.live === 1,
      day: r.day,
      createdAt: r.created_at,
      deliverAt: r.deliver_at,
      deliveredAt: r.delivered_at,
      capped: r.capped === 1,
      deferredTo: r.deferred_to,
      foldedInto: r.folded_into,
      actions: r.actions_json ? (JSON.parse(r.actions_json) as PushAction[]) : [],
      status,
    };
  }

  get(id: number): Notification | null {
    const r = this.repo.db.prepare("SELECT * FROM notifications WHERE id = ?").get(id) as Row | undefined;
    return r ? this.view(r) : null;
  }

  byRef(ref: string): Notification | null {
    const r = this.repo.db.prepare("SELECT * FROM notifications WHERE ref = ?").get(ref) as Row | undefined;
    return r ? this.view(r) : null;
  }

  /** 그날 알림(새 것 먼저) */
  listDay(day: string, limit = 50): Notification[] {
    const rows = this.repo.db.prepare("SELECT * FROM notifications WHERE day = ? ORDER BY created_at DESC, id DESC LIMIT ?").all(day, Math.max(1, Math.min(200, limit))) as unknown as Row[];
    return rows.map((r) => this.view(r));
  }

  /**
   * 알림함(O-32): 지나간 알림 — 나간 것(delivered)과 저녁 정리로 미룬 것(capped). 아직 때가 안 된 것(held)은 뺀다.
   * 차례는 보인 시각(나간 시각, 미룬 것은 만든 시각) 새 것 먼저. 커서 before = 「<보인 시각 ISO>|<id>」(앞 쪽 마지막 줄) — 그보다 오래된 것.
   */
  inbox(o: { before?: string | null; limit?: number } = {}): { items: (Notification & { at: string })[]; next: string | null } {
    const limit = Math.max(1, Math.min(100, o.limit ?? 40));
    const cur = parseCursor(o.before);
    const rows = this.repo.db
      .prepare(
        `SELECT *, COALESCE(delivered_at, created_at) AS shown_at FROM notifications
         WHERE (delivered_at IS NOT NULL OR capped = 1)
           ${cur ? "AND (COALESCE(delivered_at, created_at) < ? OR (COALESCE(delivered_at, created_at) = ? AND id < ?))" : ""}
         ORDER BY shown_at DESC, id DESC LIMIT ?`,
      )
      .all(...(cur ? [cur.at, cur.at, cur.id] : []), limit + 1) as unknown as (Row & { shown_at: string })[];
    const more = rows.length > limit;
    const page = rows.slice(0, limit);
    const items = page.map((r) => ({ ...this.view(r), at: r.shown_at }));
    const last = page[page.length - 1];
    return { items, next: more && last ? `${last.shown_at}|${last.id}` : null };
  }

  /** 알림함을 마지막으로 연 시각(없으면 null) */
  inboxSeenAt(): string | null {
    return this.repo.getKv(INBOX_SEEN_KV) ?? null;
  }

  /** 「안 봄」을 가르는 시각: 마지막으로 연 시각, 한 번도 안 열었으면 하루 전 */
  inboxSeenFloor(): string {
    return this.inboxSeenAt() ?? new Date(this.now() - 24 * 3600_000).toISOString();
  }

  /** 알림함을 열었다 — 지금까지 것을 본 것으로 */
  markInboxSeen(): string {
    const at = new Date(this.now()).toISOString();
    this.repo.setKv(INBOX_SEEN_KV, at);
    return at;
  }

  /** 알림함에서 아직 안 본 수(마지막으로 연 뒤 나간 것). 한 번도 안 열었으면 최근 하루치만 센다(이어받은 옛 알림이 수를 채우지 않게) */
  inboxUnseen(): number {
    const seen = this.inboxSeenFloor();
    const r = this.repo.db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE delivered_at IS NOT NULL AND delivered_at > ?").get(seen) as { n: number };
    return r.n;
  }

  /** 오늘 상한에 센 권유 수(capped 아닌 suggest·midweek) */
  cappedCount(day: string): number {
    const kinds = [...CAPPED_KINDS];
    const r = this.repo.db.prepare(`SELECT COUNT(*) AS n FROM notifications WHERE day = ? AND capped = 0 AND kind IN (${kinds.map(() => "?").join(", ")})`).get(day, ...kinds) as { n: number };
    return r.n;
  }

  /** 알림 하나. 정책에 따라 바로 푸시·모아 두기·저녁 정리로 미루기 */
  async notify(input: NotifyInput): Promise<NotifyResult> {
    if (input.ref) {
      const dup = this.byRef(input.ref);
      if (dup) return { notification: dup, status: "duplicate" };
    }
    const now = this.now();
    const s = readRhythm(this.repo);
    const day = kstDay(now);
    let deliverAt = input.at !== undefined && Number.isFinite(input.at) ? Math.max(now, input.at) : now;
    let capped = false;
    let deferredTo: string | null = null;
    if (CAPPED_KINDS.has(input.kind) && this.cappedCount(day) >= s.suggestCap) {
      capped = true;
      // 그날 저녁 정리로 — 이미 나갔으면 다음 날 정리로
      deferredTo = this.repo.getKv(firedKey("wrap")) === day ? addDays(day, 1) : day;
    } else if (!input.live && !QUIET_EXEMPT.has(input.kind) && isQuiet(deliverAt, s)) deliverAt = quietEnd(deliverAt, s);
    const cc = !capped && deliverAt === now ? this.ccThrottle(input, now) : null;
    if (cc !== null && cc !== "mute") deliverAt = cc;
    const iso = new Date(now).toISOString();
    let id: number;
    try {
      id = Number(
        this.repo.db
          .prepare(
            `INSERT INTO notifications (kind, title, body, url, tag, ref, live, day, created_at, deliver_at, delivered_at, capped, deferred_to, actions_json)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
          )
          .run(
            input.kind,
            input.title,
            input.body ?? "",
            input.url ?? null,
            input.tag ?? null,
            input.ref ?? null,
            input.live ? 1 : 0,
            day,
            iso,
            new Date(deliverAt).toISOString(),
            capped ? 1 : 0,
            deferredTo,
            input.actions?.length ? JSON.stringify(input.actions) : null,
          ).lastInsertRowid,
      );
    } catch (e) {
      // 같은 ref 를 동시에 넣은 경우(UNIQUE) — 앞 것을 돌려준다
      const dup = input.ref ? this.byRef(input.ref) : null;
      if (dup) return { notification: dup, status: "duplicate" };
      throw e;
    }
    if (cc === "mute") {
      this.repo.db.prepare("UPDATE notifications SET delivered_at = ?, folded_into = ? WHERE id = ?").run(iso, MUTED, id);
      return { notification: this.get(id)!, status: "muted" };
    }
    if (capped) return { notification: this.get(id)!, status: "capped" };
    if (deliverAt > now) return { notification: this.get(id)!, status: "held" };
    await this.deliver([id]);
    return { notification: this.get(id)!, status: "sent" };
  }

  /**
   * Claude Code 세션 알림 줄이기. null = 그대로, "mute" = 소리 없이 남김, 숫자 = 그때로 미뤄 모음.
   *  - 완료: 같은 세션 알림(완료·질문)이 CC_DONE_GAP_MS 안에 나갔거나 아직 미뤄 둔 것이 있으면 소리 없이.
   *  - 질문·권한: 같은 세션 질문·권한이 CC_ASK_GAP_MS 안에 나갔거나 미뤄 둔 것이 있으면 소리 없이.
   *  - 그 밖: 어느 세션이든 Claude Code 푸시가 CC_ANY_GAP_MS 안에 나갔으면 그 끝으로 미룬다(flush 가 한 줄로 묶음).
   */
  ccThrottle(input: NotifyInput, now: number): "mute" | number | null {
    if (input.kind !== "my_turn" || !input.live || !input.url?.startsWith(CC_SESSION_URL)) return null;
    const done = input.tag?.startsWith("cc-") ?? false;
    const since = new Date(now - (done ? CC_DONE_GAP_MS : CC_ASK_GAP_MS)).toISOString();
    const sameSession = this.repo.db
      .prepare(
        `SELECT 1 FROM notifications WHERE kind = 'my_turn' AND url = ? AND folded_into IS NULL
           AND ((delivered_at IS NOT NULL AND delivered_at >= ?${done ? "" : " AND (tag IS NULL OR tag NOT LIKE 'cc-%')"}) OR delivered_at IS NULL) LIMIT 1`,
      )
      .get(input.url, since);
    if (sameSession) return "mute";
    const last = this.repo.db
      .prepare(`SELECT MAX(delivered_at) AS at FROM notifications WHERE kind = 'my_turn' AND url LIKE ? AND delivered_at IS NOT NULL AND folded_into IS NULL`)
      .get(`${CC_SESSION_URL}%`) as { at: string | null } | undefined;
    const lastAt = last?.at ? Date.parse(last.at) : 0;
    return now - lastAt < CC_ANY_GAP_MS ? lastAt + CC_ANY_GAP_MS : null;
  }

  /** 때가 된 모아 둔 알림을 보낸다(스케줄러가 30초마다). 보낸 개수 */
  async flush(): Promise<number> {
    const now = new Date(this.now()).toISOString();
    const rows = this.repo.db.prepare("SELECT id FROM notifications WHERE delivered_at IS NULL AND capped = 0 AND folded_into IS NULL AND deliver_at <= ? ORDER BY deliver_at, id").all(now) as { id: number }[];
    if (!rows.length) return 0;
    await this.deliver(rows.map((r) => r.id));
    return rows.length;
  }

  /** 보냄으로 적고 푸시 한 줄. 여럿이면 한 줄로 묶는다(밤사이 모은 것) */
  private async deliver(ids: number[]): Promise<void> {
    const at = new Date(this.now()).toISOString();
    const mark = this.repo.db.prepare("UPDATE notifications SET delivered_at = ? WHERE id = ? AND delivered_at IS NULL");
    const items = ids.filter((id) => Number(mark.run(at, id).changes) > 0).map((id) => this.get(id)!);
    if (!items.length) return;
    const m: PushMessage =
      items.length === 1
        ? {
            title: items[0]!.title,
            body: items[0]!.body,
            url: items[0]!.url ?? TODAY_URL,
            tag: items[0]!.tag ?? `otto-${items[0]!.kind}`,
            ...(items[0]!.actions.length ? { actions: items[0]!.actions } : {}),
          }
        : {
            title: t("coreNotify.bundleTitle", { count: items.length }),
            body: cut(items.map((n) => n.title).join(" · "), 180),
            url: TODAY_URL,
            tag: "otto-bundle",
          };
    try {
      await this.push.notify(m);
    } catch (e) {
      this.log(`알림 푸시 실패: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /** 저녁 정리가 묶을, 그날로 미뤄진 권유(접지 않은 것) */
  deferredFor(day: string): Notification[] {
    const rows = this.repo.db.prepare("SELECT * FROM notifications WHERE capped = 1 AND deferred_to = ? AND folded_into IS NULL ORDER BY created_at, id").all(day) as unknown as Row[];
    return rows.map((r) => this.view(r));
  }

  /** 미뤄진 권유를 저녁 정리 알림에 묶었다고 적는다 */
  fold(ids: number[], into: number): void {
    const st = this.repo.db.prepare("UPDATE notifications SET folded_into = ? WHERE id = ? AND folded_into IS NULL");
    for (const id of ids) st.run(into, id);
  }

  /**
   * 버스 이벤트 → 알림. 바탕 푸시(승인 요청·안경 끊김·세션 끝남)는 live my_turn 으로(지금 하는 일이 기다림),
   * OTTO 보고 턴(otto.report)은 my_turn(코치 자리면 그 종류) — 조용 시간이면 모아 둔다.
   */
  attach(bus: EventBus): () => void {
    return bus.subscribe((e) => {
      const input = this.inputFor(e);
      if (input) void this.notify(input).catch((err: unknown) => this.log(`알림 실패(${e.type}): ${err instanceof Error ? err.message : String(err)}`));
    });
  }

  inputFor(e: StoredEvent): NotifyInput | null {
    const d = (e.data ?? {}) as Record<string, unknown>;
    if (e.type === "otto.report") {
      // push:false 인 보고는 오늘 띠·대화에만
      if (d.push === false || typeof d.preview !== "string") return null;
      const kind: NotifyKind = d.coach === "briefing" ? "briefing" : d.coach === "review" ? "review" : d.coach === "midweek" ? "midweek" : "my_turn";
      // 공유(O-60)처럼 따로 연 대화의 보고는 누르면 그 대화로(웹 chatThreadHash 와 같은 꼴)
      const url = d.openThread === true && typeof d.threadId === "string" ? `${TODAY_URL}?thread=${encodeURIComponent(d.threadId)}` : TODAY_URL;
      return { kind, title: "OTTO", body: cut(d.preview, 180), url, tag: "otto-report", ...(typeof d.messageId === "string" ? { ref: `msg:${d.messageId}` } : {}) };
    }
    // 「영상 → 글」 링크로 맡긴 글이 끝남(O-61 — 폰 공유로 맡기고 잊어도 알게). 조용 시간이면 모아 둔다
    if (e.type === "videos.post_ready" && typeof d.videoId === "string" && typeof d.folder === "string" && typeof d.file === "string") {
      return {
        kind: "my_turn",
        title: t("coreNotify.videoReadyTitle"),
        body: cut(typeof d.title === "string" && d.title ? d.title : d.file.replace(/\.md$/, ""), 180),
        url: videoPostUrl(d.folder, d.file),
        tag: `otto-video-${d.videoId}`,
        ref: `video:${d.videoId}:${String(d.finishedAt ?? "")}`,
      };
    }
    if (e.type === "videos.post_failed" && typeof d.videoId === "string") {
      const title = typeof d.title === "string" ? d.title : "";
      return {
        kind: "my_turn",
        title: t("coreNotify.videoFailedTitle"),
        body: cut([title, typeof d.error === "string" ? d.error : ""].filter(Boolean).join(" — "), 180),
        url: VIDEO_TOOL_URL,
        tag: `otto-video-${d.videoId}`,
        ref: `video-failed:${d.videoId}:${String(d.finishedAt ?? "")}`,
      };
    }
    const m = this.push.messageFor(e);
    return m ? { kind: "my_turn", live: true, ...m } : null;
  }
}

/** 웹 도구 「영상 → 글」(tools/youtube — 웹 videoPostHash 와 같은 꼴: 조각마다 encodeURIComponent) */
const VIDEO_TOOL_URL = "/#/tools/youtube";
const videoPostUrl = (folder: string, file: string) => `${VIDEO_TOOL_URL}/p/${encodeURIComponent(folder)}/${encodeURIComponent(file)}`;

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);
