// iPhone 알림 다시 알림(O-65 E) — 놓치면 안 되는 알림만 OTTO 푸시(알림 엔진 kind my_turn)와 G2 안경 한 줄로 한 번 더.
//  - 대상: (1) 자주 챙기는 방(roomLevel high)에서 온 나에게 한 말(부탁·약속·1:1 대화·단톡방에서 나를 부른 것),
//          (2) 오늘까지인 나에게 온 부탁(방 중요도와 상관없이).
//  - 빼는 것: 꺼진 방·조용히 방(low), 결제·광고·보안·공지·기타, 따라잡기(quiet)·받은 지 30분 넘은 것, 이미 다시 알린 것,
//            같은 방을 30분 안에 다시 알린 것, 하루(주인 시간대) 5건을 넘는 것(O-65 §6 정한 것).
//  - reminded_at 을 먼저 적는다 — 보내다 실패해도 같은 알림을 또 보내지 않는다.
//  - 조용 시간·보낼 기기는 알림 엔진이 정한다. 안경은 붙어 있을 때만(상황 줄 자리).
import { localDay } from "@otto/shared/tz";
import type { Repo } from "../db/repo.ts";
import { t } from "../i18n.ts";
import type { NotifyInput } from "../notify/engine.ts";
import type { NotifyRead, NotifyReadService } from "./reads.ts";

/** 하루 다시 알림 수(O-65 §6) */
export const REMIND_DAILY_CAP = 5;
/** 받은 지 이만큼 넘은 알림은 다시 알리지 않는다 */
export const REMIND_FRESH_MS = 30 * 60_000;
/** 같은 방을 다시 알리지 않는 사이 */
export const REMIND_ROOM_GAP_MS = 30 * 60_000;
export const REMIND_URL = "/#/today";

export type RemindWhy = "important" | "due_today";

export interface NotifyRemindDeps {
  repo: Repo;
  reads: NotifyReadService;
  notify?: ((i: NotifyInput) => Promise<unknown>) | undefined;
  /** 안경 한 줄(붙어 있을 때만) */
  glasses?: ((text: string) => void) | undefined;
  now?: () => number;
  log?: (m: string) => void;
}

export class NotifyReminder {
  private readonly d: NotifyRemindDeps;
  private readonly now: () => number;

  constructor(d: NotifyRemindDeps) {
    this.d = d;
    this.now = d.now ?? Date.now;
  }

  /** 다시 알릴 까닭(아니면 null) — 수·사이 제한은 빼고 */
  why(r: NotifyRead): RemindWhy | null {
    if (r.by === "pending" || r.remindedAt) return null;
    const room = r.roomId !== null ? this.d.reads.room(r.roomId) : null;
    if (room && (room.level === "muted" || room.level === "low")) return null;
    const today = localDay(this.now());
    if (r.kind === "request" && r.asksMe && r.dueDate === today) return "due_today";
    if (room?.level !== "high") return null;
    if (r.kind === "request" || r.kind === "meeting") return r.asksMe || !room.isGroup ? "important" : null;
    if (r.kind === "chat") return !room.isGroup || r.asksMe ? "important" : null;
    return null;
  }

  /** 오늘(주인 시간대) 다시 알린 수 */
  sentToday(): number {
    const today = localDay(this.now());
    const rows = this.d.repo.db.prepare("SELECT reminded_at FROM notify_reads WHERE reminded_at >= ?").all(new Date(this.now() - 86_400_000).toISOString()) as { reminded_at: string }[];
    return rows.filter((x) => localDay(Date.parse(x.reminded_at)) === today).length;
  }

  /** 읽기가 끝난 알림 하나. 다시 알렸으면 까닭 */
  async handle(id: number, o: { quiet?: boolean } = {}): Promise<RemindWhy | null> {
    if (o.quiet) return null;
    const r = this.d.reads.get(id);
    if (!r) return null;
    if (this.now() - Date.parse(r.receivedAt) > REMIND_FRESH_MS) return null;
    const why = this.why(r);
    if (!why) return null;
    if (this.sentToday() >= REMIND_DAILY_CAP) return null;
    if (r.roomId !== null) {
      const recent = this.d.repo.db
        .prepare("SELECT 1 FROM notify_reads WHERE room_id = ? AND reminded_at >= ? AND notification_id <> ? LIMIT 1")
        .get(r.roomId, new Date(this.now() - REMIND_ROOM_GAP_MS).toISOString(), id);
      if (recent) return null;
    }
    this.d.reads.markReminded(id);
    const room = r.roomId !== null ? this.d.reads.room(r.roomId) : null;
    const who = room ? (room.isGroup && r.sender ? `${room.name} · ${r.sender}` : room.name) : r.sender;
    const title = why === "due_today" ? t("coreNotify.remindDueToday", { who }) : t("coreNotify.remindFrom", { who });
    const body = r.summary.slice(0, 120);
    try {
      this.d.glasses?.(`${title} — ${body}`.slice(0, 80));
    } catch (e) {
      this.d.log?.(`[otto-core] 다시 알림 안경 실패(#${id}): ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`);
    }
    try {
      await this.d.notify?.({ kind: "my_turn", title, body, url: REMIND_URL, ref: `notify-remind:${id}`, tag: `otto-notify-remind-${id}` });
    } catch (e) {
      this.d.log?.(`[otto-core] 다시 알림 실패(#${id}): ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`);
    }
    return why;
  }
}
