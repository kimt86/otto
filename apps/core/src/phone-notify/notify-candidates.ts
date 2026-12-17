// iPhone 알림 → 후보함(O-65 B·C). 알림 읽기(P0)가 끝나면(버스 notify_read.done) 읽은 것을 보고 후보 한 줄을 넣는다.
// 저절로 할 일·일정을 만들지 않는다 — 후보함까지만(사용자가 넣기를 눌러야 할 일이 된다).
//  B 할 일 후보(kind todo): 나에게 온 부탁(request + 나에게 묻나) · 행동이 필요한 만료 안내(신청·연장·등록·제출·갱신·해지).
//    기한이 읽히면 함께. 같은 방·같은 보낸 이의 부탁이 1시간 안에 여러 알림으로 오면 한 후보(뒤 알림은 앞 후보에 잇기만).
//  C 약속 후보(kind promise — 넣으면 날짜·시각 붙은 할 일, 기존 promise 길): 약속 말(meeting)이 나에게 왔거나 1:1 이면.
//    날짜·시각이 읽히면 함께, 그때 일정(Google + 기록 캘린더)과 겹치면 글 끝에 「같은 때 일정: …」. 같은 방에서 하루 안에 같은 날 약속 말이 또 오면 한 후보.
//    계획의 「kind meeting」은 후보함에 따로 없어 이미 있는 promise 를 쓴다(마이그레이션 없음).
//  공통: 꺼진 방은 안 넣는다. 중요도 low 인 단톡방도 안 넣는다(1:1 은 넣음).
//  따라잡기(quiet)는 받은 지 48시간 안이고 기한이 지나지 않은 것만(오래된 부탁이 한꺼번에 쌓이지 않게).
//  알림 하나는 후보 하나에만(notify_reads.candidate_id) — 두 번 돌려도 같다.
import { localDay } from "@otto/shared/tz";
import type { CandidateKind, CandidateStore } from "../candidates/store.ts";
import { t } from "../i18n.ts";
import type { NotifyRead, NotifyReadService } from "./reads.ts";

/** 따라잡기가 후보를 넣는 받은 때 한도 */
export const BACKFILL_FRESH_MS = 48 * 3_600_000;
/** 같은 부탁을 한 후보로 묶는 때 */
export const SAME_REQUEST_MS = 3_600_000;
/** 행동이 필요한 만료 안내 */
const EXPIRY_ACTION = /신청|연장|등록|제출|갱신|해지|변경|확인\s*(하|해|필요)/; // i18n-ignore — 알림 원문 읽기

export const NOTIFY_REF = (id: number) => `notify:${id}`;

/** 같은 약속 말을 한 후보로 묶는 때 */
export const SAME_MEETING_MS = 86_400_000;
/** 일정과 겹친다고 보는 앞뒤 시간 */
export const CLASH_MS = 60 * 60_000;

export interface EventLike {
  /** HH:MM(종일이면 null) */
  start: string | null;
  end: string | null;
  title: string;
}

export interface NotifyCandidateDeps {
  reads: NotifyReadService;
  /** 그날 일정(주인 시간대 날짜) — 약속이 겹치는지(C). 없거나 못 읽으면 표시 없음 */
  events?: ((day: string) => Promise<EventLike[]>) | undefined;
  candidates: () => CandidateStore | undefined;
  now?: () => number;
  log?: (m: string) => void;
}

export class NotifyCandidates {
  private readonly d: NotifyCandidateDeps;
  private readonly now: () => number;

  constructor(d: NotifyCandidateDeps) {
    this.d = d;
    this.now = d.now ?? Date.now;
  }

  /** 이 읽은 것이 넣을 후보 종류(없으면 null) */
  kindFor(r: NotifyRead): CandidateKind | null {
    if (r.kind === "request" && r.asksMe) return "todo";
    if (r.kind === "expiry" && EXPIRY_ACTION.test(r.summary)) return "todo";
    if (r.kind === "meeting") {
      const room = r.roomId !== null ? this.d.reads.room(r.roomId) : null;
      if (r.asksMe || (room && !room.isGroup)) return "promise";
    }
    return null;
  }

  /** 그때 일정과 겹치면 그 일정 제목 */
  async clash(day: string, time: string): Promise<string | null> {
    if (!this.d.events) return null;
    let list: EventLike[];
    try {
      list = await this.d.events(day);
    } catch {
      return null;
    }
    const min = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
    const at = min(time);
    for (const e of list) {
      if (!e.start) continue;
      const s = min(e.start);
      const end = e.end ? min(e.end) : s + 60;
      if (at >= s - CLASH_MS / 60_000 && at < Math.max(end, s + 1)) return e.title;
    }
    return null;
  }

  /** 읽은 것 하나 → 후보(넣었거나 이었으면 후보 번호) */
  async handle(id: number, o: { quiet?: boolean } = {}): Promise<number | null> {
    const store = this.d.candidates();
    const r = this.d.reads.get(id);
    if (!store || !r || r.candidateId !== null || r.by === "pending") return null;
    const kind = this.kindFor(r);
    if (!kind) return null;
    const room = r.roomId !== null ? this.d.reads.room(r.roomId) : null;
    if (room?.muted || (room?.isGroup && room.level === "low")) return null;
    const today = localDay(this.now());
    if (r.dueDate && r.dueDate < today) return null;
    if (o.quiet && this.now() - Date.parse(r.receivedAt) > BACKFILL_FRESH_MS) return null;
    try {
      const same = this.sameRequest(r, kind);
      if (same !== null) {
        this.d.reads.linkCandidate(id, same);
        return same;
      }
      const who = room ? (room.isGroup && r.sender ? `${room.name} · ${r.sender}` : room.name) : r.sender;
      let text = t("coreNotify.notifyTodoText", { who, text: r.summary });
      if (kind === "promise" && r.dueDate && r.dueTime) {
        const title = await this.clash(r.dueDate, r.dueTime);
        if (title) text += t("coreNotify.notifyMeetClash", { title });
      }
      // 그 사이(일정 읽는 동안) 같은 알림이 이미 후보가 됐으면 그대로
      if (this.d.reads.get(id)?.candidateId != null) return this.d.reads.get(id)!.candidateId;
      const { candidate } = store.add(
        { kind, text, dueDate: r.dueDate, dueTime: r.dueDate ? r.dueTime : null, talkRef: NOTIFY_REF(id), tentative: kind === "promise" && r.by === "rule" },
        "phone_notify",
      );
      this.d.reads.linkCandidate(id, candidate.id);
      return candidate.id;
    } catch (e) {
      this.d.log?.(`[otto-core] 알림 후보 넣기 실패(#${id}): ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`);
      return null;
    }
  }

  /**
   * 같은 요청·약속의 기다리는 후보: 할 일은 같은 방·같은 보낸 이에게서 1시간 안,
   * 약속은 같은 방에서 하루 안에 같은 날(날짜를 모르면 날짜 없는 것끼리).
   */
  private sameRequest(r: NotifyRead, kind: CandidateKind): number | null {
    if (r.roomId === null) return null;
    const meet = kind === "promise";
    const from = new Date(Date.parse(r.receivedAt) - (meet ? SAME_MEETING_MS : SAME_REQUEST_MS)).toISOString();
    const rows = this.d.reads
      .between(from, r.receivedAt)
      .filter((x) => x.id !== r.id && x.roomId === r.roomId && x.candidateId !== null && (meet ? x.dueDate === r.dueDate : x.sender === r.sender));
    const store = this.d.candidates();
    for (const x of rows.reverse()) {
      const c = store?.get(x.candidateId!);
      if (c && c.kind === kind && c.status === "pending") return c.id;
    }
    return null;
  }
}
