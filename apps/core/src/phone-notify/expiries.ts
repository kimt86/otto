// 「곧 끝나는 것」(O-65 F) — 체험 종료·정기 결제 갱신·서비스 종료·계좌 만기 안내를 표 notify_expiries(v49)에 한 줄씩 모은다.
//  - 알림 읽기가 끝나면(notify_read.done, kind expiry) 줄을 넣는다. 같은 방·같은 끝나는 날(날짜를 모르면 같은 요약)은 한 줄.
//    날짜를 나중 안내가 알려 주면 채운다.
//  - 가계부의 정기 지출과 맞춤: 방 이름(보낸 곳)·요약 앞 낱말과 가맹점이 비슷한 지출이 400일 안 서로 다른 두 달 이상이면 그 가맹점·마지막 금액을 붙인다.
//  - 사흘 전 알림: 리듬 스케줄러 한 차례마다(tick) 끝나는 날이 오늘~사흘 뒤이고 아직 안 알린 열린 줄 → 알림 엔진(kind my_turn — 조용 시간엔 모아 둠).
//    알림만 한다(해지·연장은 저절로 하지 않는다 — O-65).
//  - 목록: 열린 줄 중 끝나는 날이 오늘 이후(날짜 모름은 들어온 지 30일 안), 끝나는 날 차례.
import { localDay } from "@otto/shared/tz";
import type { Repo } from "../db/repo.ts";
import { t } from "../i18n.ts";
import type { NotifyInput } from "../notify/engine.ts";
import { merchantKey } from "../records/notify-ledger.ts";
import type { NotifyReadService } from "./reads.ts";

/** 며칠 전에 알리나 */
export const EXPIRY_REMIND_DAYS = 3;
/** 날짜 모르는 줄을 목록에 두는 날 수 */
export const UNDATED_DAYS = 30;
export const EXPIRIES_URL = "/#/settings/connect";

export interface NotifyExpiry {
  id: number;
  title: string;
  source: string;
  endsOn: string | null;
  /** 끝나는 날까지 남은 날(오늘 0). 날짜 모르면 null */
  daysLeft: number | null;
  ledger: { memo: string; amount: number | null } | null;
  status: "open" | "done" | "dismissed";
  remindedAt: string | null;
  createdAt: string;
}

interface Row {
  id: number;
  key: string;
  title: string;
  source: string;
  ends_on: string | null;
  notification_id: number | null;
  ledger_memo: string | null;
  ledger_amount: number | null;
  status: "open" | "done" | "dismissed";
  reminded_at: string | null;
  created_at: string;
}

const dayGap = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

export interface NotifyExpiryDeps {
  repo: Repo;
  reads: NotifyReadService;
  notify?: ((i: NotifyInput) => Promise<unknown>) | undefined;
  now?: () => number;
  log?: (m: string) => void;
}

export class NotifyExpiries {
  private readonly d: NotifyExpiryDeps;
  private readonly now: () => number;

  constructor(d: NotifyExpiryDeps) {
    this.d = d;
    this.now = d.now ?? Date.now;
  }

  private get db() {
    return this.d.repo.db;
  }

  private view(r: Row): NotifyExpiry {
    const today = localDay(this.now());
    return {
      id: r.id,
      title: r.title,
      source: r.source,
      endsOn: r.ends_on,
      daysLeft: r.ends_on ? dayGap(today, r.ends_on) : null,
      ledger: r.ledger_memo ? { memo: r.ledger_memo, amount: r.ledger_amount } : null,
      status: r.status,
      remindedAt: r.reminded_at,
      createdAt: r.created_at,
    };
  }

  get(id: number): NotifyExpiry | null {
    const r = this.db.prepare("SELECT * FROM notify_expiries WHERE id = ?").get(id) as Row | undefined;
    return r ? this.view(r) : null;
  }

  /** 읽은 것 하나(expiry) → 줄. 넣었거나 고친 줄 번호, 아니면 null */
  add(notificationId: number): number | null {
    const r = this.d.reads.get(notificationId);
    if (!r || r.kind !== "expiry" || r.by === "pending") return null;
    const room = r.roomId !== null ? this.d.reads.room(r.roomId) : null;
    if (room?.muted) return null;
    const source = room ? (room.app !== room.name ? `${room.name} · ${room.app}` : room.name) : r.sender;
    const title = r.summary || source;
    const roomKey = r.roomId !== null ? `room:${r.roomId}` : `sender:${r.sender}`;
    const at = new Date(this.now()).toISOString();
    // 같은 방에서 날짜 없이 먼저 온 줄이 있으면 날짜를 채운다
    if (r.dueDate) {
      const undated = this.db.prepare("SELECT id FROM notify_expiries WHERE key LIKE ? AND ends_on IS NULL AND status = 'open' ORDER BY id DESC LIMIT 1").get(`${roomKey}|?|%`) as { id: number } | undefined;
      const dated = this.db.prepare("SELECT id FROM notify_expiries WHERE key = ?").get(`${roomKey}|${r.dueDate}`) as { id: number } | undefined;
      if (undated && !dated) {
        this.db.prepare("UPDATE notify_expiries SET ends_on = ?, key = ?, title = ?, updated_at = ? WHERE id = ?").run(r.dueDate, `${roomKey}|${r.dueDate}`, title, at, undated.id);
        return undated.id;
      }
    }
    const key = r.dueDate ? `${roomKey}|${r.dueDate}` : `${roomKey}|?|${title.replace(/\s+/g, "").slice(0, 40)}`;
    // 방이 앱 하나(네이버 메일 등)면 방 이름은 가맹점 이름이 아니다 — 요약의 보낸 곳 낱말만
    const ledger = this.recurring([room && room.name !== room.app ? room.name : "", title], room?.app ?? "");
    this.db
      .prepare(
        `INSERT INTO notify_expiries (key, title, source, ends_on, notification_id, ledger_memo, ledger_amount, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET title = excluded.title, updated_at = excluded.updated_at`,
      )
      .run(key, title.slice(0, 200), source.slice(0, 120), r.dueDate, notificationId, ledger?.memo ?? null, ledger?.amount ?? null, at, at);
    return (this.db.prepare("SELECT id FROM notify_expiries WHERE key = ?").get(key) as { id: number }).id;
  }

  /** 가계부의 정기 지출(서로 다른 두 달 이상) 중 이름이 맞는 것 — 가맹점·마지막 금액 */
  recurring(names: string[], app = ""): { memo: string; amount: number } | null {
    const appKey = merchantKey(app);
    const first = (n: string) => n.replace(/\[Web발신\]/g, "").split(/[\s·:[\]()]+/).find((w) => w.length >= 2 && !(appKey && (appKey.includes(merchantKey(w)) || merchantKey(w).includes(appKey)))) ?? "";
    const keys = names
      .flatMap((n) => [n, first(n)])
      .map(merchantKey)
      .filter((k) => k.length >= 2);
    if (!keys.length) return null;
    const since = localDay(this.now() - 400 * 86_400_000);
    let rows: { memo: string; amount: number; date: string }[];
    try {
      rows = this.db.prepare("SELECT memo, amount, date FROM rec_ledger WHERE kind = 'expense' AND date >= ? AND memo <> '' ORDER BY date").all(since) as { memo: string; amount: number; date: string }[];
    } catch {
      return null;
    }
    const groups = new Map<string, { memo: string; amount: number; months: Set<string> }>();
    for (const r of rows) {
      const m = merchantKey(r.memo);
      if (m.length < 2 || !keys.some((k) => m.includes(k) || k.includes(m))) continue;
      const g = groups.get(m) ?? { memo: r.memo, amount: r.amount, months: new Set<string>() };
      g.amount = r.amount;
      g.months.add(r.date.slice(0, 7));
      groups.set(m, g);
    }
    const best = [...groups.values()].filter((g) => g.months.size >= 2).sort((a, b) => b.months.size - a.months.size)[0];
    return best ? { memo: best.memo, amount: Math.round(best.amount) } : null;
  }

  /** 「곧 끝나는 것」: 열린 줄 — 끝나는 날이 오늘 이후(날짜 모름은 30일 안), 끝나는 날 차례(모름은 뒤) */
  list(): NotifyExpiry[] {
    const today = localDay(this.now());
    const since = new Date(this.now() - UNDATED_DAYS * 86_400_000).toISOString();
    const rows = this.db
      .prepare("SELECT * FROM notify_expiries WHERE status = 'open' AND ((ends_on IS NOT NULL AND ends_on >= ?) OR (ends_on IS NULL AND created_at >= ?)) ORDER BY ends_on IS NULL, ends_on, id")
      .all(today, since) as unknown as Row[];
    return rows.map((r) => this.view(r));
  }

  /** 목록에서 빼기(done = 처리함, dismissed = 상관없음) */
  close(id: number, status: "done" | "dismissed", actor = "me"): NotifyExpiry | null {
    const r = this.db.prepare("UPDATE notify_expiries SET status = ?, updated_at = ? WHERE id = ? AND status = 'open'").run(status, new Date(this.now()).toISOString(), id);
    if (!r.changes) return null;
    this.d.repo.audit(actor, `notify_expiry.${status}`, `notify_expiry:${id}`, {});
    return this.get(id);
  }

  /** 사흘 전 알림(리듬 한 차례마다). 보낸 수 */
  async tick(): Promise<number> {
    const today = localDay(this.now());
    const until = new Date(Date.parse(`${today}T00:00:00Z`) + EXPIRY_REMIND_DAYS * 86_400_000).toISOString().slice(0, 10);
    const due = this.db.prepare("SELECT * FROM notify_expiries WHERE status = 'open' AND reminded_at IS NULL AND ends_on >= ? AND ends_on <= ? ORDER BY ends_on").all(today, until) as unknown as Row[];
    let sent = 0;
    for (const r of due) {
      // 먼저 적어 둔다 — 알림이 실패해도 차례마다 다시 보내지 않게
      this.db.prepare("UPDATE notify_expiries SET reminded_at = ? WHERE id = ? AND reminded_at IS NULL").run(new Date(this.now()).toISOString(), r.id);
      const left = dayGap(today, r.ends_on!);
      const when = left === 0 ? t("coreNotify.expiryToday") : t("coreNotify.expiryInDays", { count: left });
      const money = r.ledger_memo ? t("coreNotify.expiryLedger", { memo: r.ledger_memo, amount: (r.ledger_amount ?? 0).toLocaleString("en-US") }) : "";
      try {
        await this.d.notify?.({ kind: "my_turn", title: t("coreNotify.expiryTitle", { title: r.title.slice(0, 60), when }), body: `${r.source} · ${r.ends_on}${money}`, url: EXPIRIES_URL, ref: `notify-expiry:${r.id}`, tag: `otto-notify-expiry-${r.id}` });
        sent++;
      } catch (e) {
        this.d.log?.(`[otto-core] 만료 알림 실패(#${r.id}): ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`);
      }
    }
    return sent;
  }
}
