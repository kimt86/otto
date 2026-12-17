// iPhone 알림 읽기 바탕(O-65 P0) — 받은 알림을 한 번만 읽어 notify_reads 에 「읽은 것」을, notify_rooms 에 「대화 상대」를 남긴다.
// 길:
//  - 가계부 읽기(N6~N8)가 결과를 적으면(버스 notify_ledger.handled) 읽는다 — 결제는 그 결과를 그대로 쓴다(read-rules.ts payFromLedger).
//    가계부 모듈이 없으면(시험) phone_notify.received 에 바로 읽는다.
//  - 규칙(read-rules.ts)이 먼저. 끝내지 못한 것(사람이 보낸 대화·메일)은 두뇌가 있으면 같은 방 5분 묶음으로 light 모델 한 번(read-model.ts),
//    기다리는 동안 by = pending(규칙 읽기 값을 미리 넣어 둠). 모델이 실패하거나 두뇌가 없으면 규칙 읽기 그대로 by = rule.
//    꺼진 방(muted)은 모델에 안 보낸다.
//  - 끝나면(rule·model) 버스 「notify_read.done」 {id, kind, roomId, quiet} — 할 일·약속 후보(B·C)·다시 알림(E)·만료(F)가 듣는다.
//  - 따라잡기(backfill): 결과가 있고 읽은 것이 없는 알림 + 기다리던(pending) 것. 두 번 돌려도 같다(읽은 줄은 다시 안 만듦 — PRIMARY KEY).
//  - 원문이 30일 뒤 지워지면 읽은 것도 함께(CASCADE). 방 줄(끔·학습)은 남는다.
// 방 중요도(roomLevel): 끔 → muted, 넣은 후보가 버린 것보다 많으면 high, 버린 것이 많으면 low, 처음엔 normal.
import { localDay, localHm } from "@otto/shared/tz";
import type { Repo } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";
import { clean, READ_KINDS, roomOf, ruleRead, type ReadKind, type RoomOf, type RuleRead } from "./read-rules.ts";
import { sanitizeReadAnswer, type ReadModel } from "./read-model.ts";
import type { PhoneNotification, PhoneNotifyStore } from "./store.ts";

/** 같은 방 묶음 창 */
export const BATCH_MS = 5 * 60_000;
/** 한 묶음 최대 알림 수 */
export const BATCH_MAX = 20;

export type RoomLevel = "muted" | "high" | "normal" | "low";

export interface NotifyRoom {
  id: number;
  app: string;
  key: string;
  name: string;
  isGroup: boolean;
  muted: boolean;
  received: number;
  accepted: number;
  dropped: number;
  level: RoomLevel;
  /** 이름이 같은 들은 것의 사람(O-63) — 제안만 */
  voice: { id: number; name: string } | null;
  lastAt: string;
}

export interface NotifyRead {
  id: number;
  roomId: number | null;
  sender: string;
  kind: ReadKind;
  asksMe: boolean;
  dueDate: string | null;
  dueTime: string | null;
  amount: number | null;
  summary: string;
  by: "rule" | "model" | "pending";
  candidateId: number | null;
  closedAt: string | null;
  remindedAt: string | null;
  receivedAt: string;
}

interface RoomRow {
  id: number;
  app: string;
  room_key: string;
  name: string;
  is_group: number;
  muted: number;
  received: number;
  accepted: number;
  dropped: number;
  voice_id: number | null;
  voice_name?: string | null;
  last_at: string;
}

interface ReadRow {
  notification_id: number;
  room_id: number | null;
  sender: string;
  kind: ReadKind;
  asks_me: number;
  due_date: string | null;
  due_time: string | null;
  amount: number | null;
  summary: string;
  by: "rule" | "model" | "pending";
  candidate_id: number | null;
  closed_at: string | null;
  reminded_at: string | null;
  received_at: string;
}

export function roomLevel(r: { muted: boolean | number; accepted: number; dropped: number; received: number }): RoomLevel {
  if (r.muted) return "muted";
  if (r.accepted > 0 && r.accepted >= r.dropped * 2) return "high";
  if (r.dropped >= 3 && r.dropped > r.accepted * 2) return "low";
  // 많이 왔는데 한 번도 안 고른 방은 점점 조용히
  if (r.received >= 200 && r.accepted === 0) return "low";
  return "normal";
}

const roomView = (r: RoomRow): NotifyRoom => ({
  id: r.id,
  app: r.app,
  key: r.room_key,
  name: r.name,
  isGroup: !!r.is_group,
  muted: !!r.muted,
  received: r.received,
  accepted: r.accepted,
  dropped: r.dropped,
  level: roomLevel({ muted: r.muted, accepted: r.accepted, dropped: r.dropped, received: r.received }),
  voice: r.voice_id !== null && r.voice_name ? { id: r.voice_id, name: r.voice_name } : null,
  lastAt: r.last_at,
});

const readView = (r: ReadRow): NotifyRead => ({
  id: r.notification_id,
  roomId: r.room_id,
  sender: r.sender,
  kind: r.kind,
  asksMe: !!r.asks_me,
  dueDate: r.due_date,
  dueTime: r.due_time,
  amount: r.amount,
  summary: r.summary,
  by: r.by,
  candidateId: r.candidate_id,
  closedAt: r.closed_at,
  remindedAt: r.reminded_at,
  receivedAt: r.received_at,
});

/** 놓친 것 요약(D)의 방 한 줄 */
export interface MissedRoom {
  roomId: number;
  name: string;
  app: string;
  isGroup: boolean;
  level: RoomLevel;
  count: number;
  /** 요약 줄 — 중요도 높은 앞 셋 방은 셋까지 펼침, 나머지는 마지막 한 줄 */
  lines: string[];
}

/** 답하지 않은 물음(D) — 답했는지는 모른다(내가 보낸 말은 알림이 안 옴). 「확인」으로 닫는다 */
export interface MissedQuestion {
  id: number;
  room: string;
  sender: string;
  text: string;
  at: string;
}

export interface MissedNotify {
  /** 세는 종류(대화·부탁·약속·공지·만료)의 알림 수 — 꺼진 방·결제·광고·보안 빼고 */
  total: number;
  rooms: MissedRoom[];
  /** 목록에 못 넣은 방 수 */
  more: number;
  questions: MissedQuestion[];
}

/** 요약에 세는 종류 */
export const MISSED_KINDS: readonly ReadKind[] = ["chat", "request", "meeting", "notice", "expiry"];
/** 요약에 펼치는 방 수 · 펼친 방의 줄 수 · 목록 방 수 · 물음 수 · 물음을 들고 있는 날 수 */
export const MISSED_OPEN = 3;
export const MISSED_LINES = 3;
export const MISSED_ROOMS = 8;
export const MISSED_QUESTIONS = 5;
export const QUESTION_DAYS = 3;
const LEVEL_RANK: Record<RoomLevel, number> = { high: 0, normal: 1, low: 2, muted: 3 };

export interface NotifyReadDeps {
  repo: Repo;
  phone: PhoneNotifyStore;
  model?: ReadModel | null;
  /** 주인 이름(단톡방에서 나를 부른 말) */
  ownerName?: () => string;
  /** 가계부 결과가 오기 전엔 읽지 않는다(가계부 모듈이 있을 때). 시험·가계부 없는 core 는 false */
  waitLedger?: boolean;
  bus?: EventBus | null;
  now?: () => number;
  log?: (m: string) => void;
  /** 묶음 창(시험이 줄임) */
  batchMs?: number;
}

interface Queue {
  ids: number[];
  timer: ReturnType<typeof setTimeout> | null;
  quiet: boolean;
}

export class NotifyReadService {
  private readonly d: NotifyReadDeps;
  private readonly now: () => number;
  private readonly queues = new Map<number, Queue>();
  private chain: Promise<void> = Promise.resolve();
  private closed = false;

  constructor(d: NotifyReadDeps) {
    this.d = d;
    this.now = d.now ?? Date.now;
  }

  setModel(m: ReadModel | null): void {
    this.d.model = m;
  }

  private get db() {
    return this.d.repo.db;
  }

  // ── 방 ─────────────────────────────

  /** 방 줄 찾기·만들기 + 받은 수 하나 더함 */
  private touchRoom(r: RoomOf, at: string): number {
    const nowIso = new Date(this.now()).toISOString();
    this.db
      .prepare(
        `INSERT INTO notify_rooms (app, room_key, name, is_group, received, last_at, created_at) VALUES (?, ?, ?, ?, 1, ?, ?)
         ON CONFLICT(app, room_key) DO UPDATE SET received = received + 1, name = excluded.name, is_group = MAX(is_group, excluded.is_group),
           last_at = MAX(last_at, excluded.last_at)`,
      )
      .run(r.app, r.key, r.name.slice(0, 120), r.isGroup ? 1 : 0, at, nowIso);
    const row = this.db.prepare("SELECT id, voice_id FROM notify_rooms WHERE app = ? AND room_key = ?").get(r.app, r.key) as { id: number; voice_id: number | null };
    // 들은 것의 사람(O-63)과 이름이 같으면 잇기 제안(1:1 만 — 합치지 않는다)
    if (row.voice_id === null && !r.isGroup && r.person && r.sender) this.suggestVoice(row.id, r.sender);
    return row.id;
  }

  private suggestVoice(roomId: number, sender: string): void {
    try {
      const names = [sender, sender.replace(/\(.*?\)/g, "").trim(), ...sender.split(/\s+/)].filter((x) => x.length >= 2);
      for (const name of new Set(names)) {
        const v = this.db.prepare("SELECT id FROM voices WHERE name = ? AND dismissed = 0 ORDER BY last_at DESC LIMIT 1").get(name) as { id: number } | undefined;
        if (v) {
          this.db.prepare("UPDATE notify_rooms SET voice_id = ? WHERE id = ?").run(v.id, roomId);
          return;
        }
      }
    } catch {
      /* voices 표가 없는 옛 DB — 제안 없음 */
    }
  }

  room(id: number): NotifyRoom | null {
    const r = this.db.prepare("SELECT r.*, v.name AS voice_name FROM notify_rooms r LEFT JOIN voices v ON v.id = r.voice_id WHERE r.id = ?").get(id) as RoomRow | undefined;
    return r ? roomView(r) : null;
  }

  rooms(): NotifyRoom[] {
    const rows = this.db.prepare("SELECT r.*, v.name AS voice_name FROM notify_rooms r LEFT JOIN voices v ON v.id = r.voice_id ORDER BY r.last_at DESC").all() as unknown as RoomRow[];
    return rows.map(roomView);
  }

  setMuted(id: number, muted: boolean, actor = "me"): NotifyRoom | null {
    const r = this.db.prepare("UPDATE notify_rooms SET muted = ? WHERE id = ?").run(muted ? 1 : 0, id);
    if (!r.changes) return null;
    this.d.repo.audit(actor, muted ? "notify_room.muted" : "notify_room.unmuted", `notify_room:${id}`, {});
    this.d.bus?.publish("notify_read.rooms", { id, muted });
    return this.room(id);
  }

  /** 후보를 넣거나 버림 → 그 알림의 방 학습 */
  learn(candidateId: number, op: "accepted" | "dropped"): void {
    const r = this.db.prepare("SELECT room_id FROM notify_reads WHERE candidate_id = ? AND room_id IS NOT NULL LIMIT 1").get(candidateId) as { room_id: number } | undefined;
    if (!r) return;
    this.db.prepare(`UPDATE notify_rooms SET ${op === "accepted" ? "accepted = accepted + 1" : "dropped = dropped + 1"} WHERE id = ?`).run(r.room_id);
  }

  // ── 읽은 것 ─────────────────────────────

  get(id: number): NotifyRead | null {
    const r = this.db.prepare("SELECT * FROM notify_reads WHERE notification_id = ?").get(id) as ReadRow | undefined;
    return r ? readView(r) : null;
  }

  /** 받은 때 [from, to) 안의 읽은 것(받은 차례) */
  between(from: string, to: string): NotifyRead[] {
    const rows = this.db.prepare("SELECT * FROM notify_reads WHERE received_at >= ? AND received_at < ? ORDER BY received_at, notification_id").all(from, to) as unknown as ReadRow[];
    return rows.map(readView);
  }

  /** 종류별 수(설정 화면) — 원문이 남은 30일 */
  counts(): Record<ReadKind | "pending" | "unread", number> {
    const out = Object.fromEntries([...READ_KINDS, "pending", "unread"].map((k) => [k, 0])) as Record<ReadKind | "pending" | "unread", number>;
    for (const r of this.db.prepare("SELECT kind, by, COUNT(*) AS n FROM notify_reads GROUP BY kind, by").all() as { kind: ReadKind; by: string; n: number }[]) {
      out[r.kind] += r.n;
      if (r.by === "pending") out.pending += r.n;
    }
    out.unread = (this.db.prepare("SELECT COUNT(*) AS n FROM phone_notifications p WHERE NOT EXISTS (SELECT 1 FROM notify_reads r WHERE r.notification_id = p.id)").get() as { n: number }).n;
    return out;
  }

  /**
   * 놓친 것(D): 받은 때 [from, to) 의 읽은 것을 방별로(중요도 높은 방 먼저, 같으면 1:1 먼저, 그다음 많이 온 방).
   * 답하지 않은 물음은 to 앞 QUESTION_DAYS 날 안에서 나에게 묻고 닫지 않았고 후보로 옮기지 않은 것. 둘 다 없으면 null(조용한 날).
   */
  missed(from: string, to: string): MissedNotify | null {
    const rooms = new Map(this.rooms().map((r) => [r.id, r]));
    const groups = new Map<number, NotifyRead[]>();
    let total = 0;
    for (const r of this.between(from, to)) {
      if (!MISSED_KINDS.includes(r.kind) || r.roomId === null) continue;
      const room = rooms.get(r.roomId);
      if (!room || room.muted) continue;
      total++;
      const list = groups.get(r.roomId) ?? [];
      list.push(r);
      groups.set(r.roomId, list);
    }
    const ordered = [...groups.entries()]
      .map(([id, list]) => ({ room: rooms.get(id)!, list }))
      .sort((a, b) => LEVEL_RANK[a.room.level] - LEVEL_RANK[b.room.level] || Number(!a.list.some((r) => r.asksMe)) - Number(!b.list.some((r) => r.asksMe)) || Number(a.room.isGroup) - Number(b.room.isGroup) || b.list.length - a.list.length || b.room.lastAt.localeCompare(a.room.lastAt));
    const outRooms: MissedRoom[] = ordered.slice(0, MISSED_ROOMS).map(({ room, list }, i) => {
      const weight = (r: NotifyRead) => (r.asksMe ? 0 : r.kind === "request" || r.kind === "meeting" || r.kind === "expiry" ? 1 : 2);
      const pick = i < MISSED_OPEN ? [...list].sort((a, b) => weight(a) - weight(b) || b.receivedAt.localeCompare(a.receivedAt)).slice(0, MISSED_LINES) : list.slice(-1);
      const line = (r: NotifyRead) => (room.isGroup && r.sender ? `${r.sender}: ${r.summary}` : r.summary);
      return { roomId: room.id, name: room.name, app: room.app, isGroup: room.isGroup, level: room.level, count: list.length, lines: pick.map(line).filter(Boolean) };
    });
    const questions = this.openQuestions(to);
    if (!total && !questions.length) return null;
    return { total, rooms: outRooms, more: Math.max(0, ordered.length - MISSED_ROOMS), questions };
  }

  /** 답하지 않은 물음: to 앞 QUESTION_DAYS 날 안, 나에게 묻고, 닫지 않았고, 후보로 옮기지 않았고, 꺼진 방이 아님(새것 먼저) */
  openQuestions(to: string = new Date(this.now()).toISOString()): MissedQuestion[] {
    const from = new Date(Date.parse(to) - QUESTION_DAYS * 86_400_000).toISOString();
    const rows = this.db
      .prepare(
        `SELECT r.*, m.name AS room_name, m.is_group AS room_group FROM notify_reads r JOIN notify_rooms m ON m.id = r.room_id
         WHERE r.asks_me = 1 AND r.kind IN ('chat', 'request', 'meeting') AND r.closed_at IS NULL AND r.candidate_id IS NULL AND r.by <> 'pending'
           AND m.muted = 0 AND r.received_at >= ? AND r.received_at < ? ORDER BY r.received_at DESC LIMIT ?`,
      )
      .all(from, to, MISSED_QUESTIONS) as unknown as (ReadRow & { room_name: string; room_group: number })[];
    return rows.map((r) => ({ id: r.notification_id, room: r.room_name, sender: r.room_group ? r.sender : "", text: r.summary, at: r.received_at }));
  }

  linkCandidate(id: number, candidateId: number): void {
    this.db.prepare("UPDATE notify_reads SET candidate_id = ?, updated_at = ? WHERE notification_id = ?").run(candidateId, new Date(this.now()).toISOString(), id);
  }

  markReminded(id: number): void {
    this.db.prepare("UPDATE notify_reads SET reminded_at = ? WHERE notification_id = ?").run(new Date(this.now()).toISOString(), id);
  }

  /** 「확인」 — 답하지 않은 물음 닫기(D). 이미 닫혔거나 없으면 false */
  close(id: number, actor = "me"): boolean {
    const r = this.db.prepare("UPDATE notify_reads SET closed_at = ?, updated_at = ? WHERE notification_id = ? AND closed_at IS NULL").run(new Date(this.now()).toISOString(), new Date(this.now()).toISOString(), id);
    if (!r.changes) return false;
    this.d.repo.audit(actor, "notify_read.closed", `notify:${id}`, {});
    this.d.bus?.publish("notify_read.closed", { id });
    return true;
  }

  private ledgerAmount = (lineId: number): number | null => {
    try {
      const r = this.db.prepare("SELECT amount FROM rec_ledger WHERE id = ?").get(lineId) as { amount: number } | undefined;
      return r ? Math.round(r.amount) : null;
    } catch {
      return null;
    }
  };

  /** 규칙 읽기(저장 없이) — 시험·실측 */
  rule(n: PhoneNotification): { room: RoomOf; read: RuleRead } {
    const room = roomOf(n);
    return { room, read: ruleRead(n, room, { ownerName: this.d.ownerName?.() ?? "", ledgerAmount: this.ledgerAmount }) };
  }

  /**
   * 알림 하나 읽기. 이미 읽었거나(가계부 결과를 기다리는 중이면) null. quiet = 따라잡기(다시 알림 안 함 — 듣는 쪽이 본다)
   * 모델 차례면 by = pending 으로 두고 묶음에 넣는다(끝나면 done 알림).
   */
  handle(id: number, o: { quiet?: boolean } = {}): NotifyRead | null {
    const n = this.d.phone.get(id);
    if (!n) return null;
    if (this.d.waitLedger && n.result === null) return null;
    if (this.get(id)) return null;
    const { room, read } = this.rule(n);
    const roomId = this.touchRoom(room, n.receivedAt);
    const muted = this.room(roomId)?.muted ?? false;
    const toModel = !read.settled && !!this.d.model && !muted && !this.closed;
    const at = new Date(this.now()).toISOString();
    const res = this.db
      .prepare(
        `INSERT OR IGNORE INTO notify_reads (notification_id, room_id, sender, kind, asks_me, due_date, due_time, amount, summary, by, received_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, roomId, clean(room.sender).slice(0, 120), read.kind, read.asksMe ? 1 : 0, read.dueDate, read.dueTime, read.amount, read.summary, toModel ? "pending" : "rule", n.receivedAt, at, at);
    if (!res.changes) return null;
    if (toModel) this.enqueue(roomId, id, !!o.quiet);
    else this.done(id, !!o.quiet);
    return this.get(id);
  }

  private done(id: number, quiet: boolean): void {
    const r = this.get(id);
    if (!r) return;
    this.d.bus?.publish("notify_read.done", { id, kind: r.kind, roomId: r.roomId, quiet });
  }

  // ── 묶음(모델) ─────────────────────────────

  private enqueue(roomId: number, id: number, quiet: boolean): void {
    let q = this.queues.get(roomId);
    if (!q) {
      q = { ids: [], timer: null, quiet };
      this.queues.set(roomId, q);
    }
    q.ids.push(id);
    q.quiet = q.quiet && quiet;
    if (q.ids.length >= BATCH_MAX) return void this.flushRoom(roomId);
    if (!q.timer) {
      q.timer = setTimeout(() => void this.flushRoom(roomId), this.d.batchMs ?? BATCH_MS);
      q.timer.unref?.();
    }
  }

  private flushRoom(roomId: number): Promise<void> {
    const q = this.queues.get(roomId);
    if (!q) return this.chain;
    this.queues.delete(roomId);
    if (q.timer) clearTimeout(q.timer);
    const ids = q.ids;
    this.chain = this.chain.then(() => this.askBatch(roomId, ids, q.quiet)).catch(() => {});
    return this.chain;
  }

  /** 기다리는 묶음을 모두 지금 보낸다(따라잡기·시험·끄기) */
  async flush(): Promise<void> {
    for (const roomId of [...this.queues.keys()]) void this.flushRoom(roomId);
    await this.chain;
  }

  private async askBatch(roomId: number, ids: number[], quiet: boolean): Promise<void> {
    const pending = ids.map((id) => ({ id, n: this.d.phone.get(id), r: this.get(id) })).filter((x) => x.n && x.r && x.r.by === "pending");
    if (!pending.length) return;
    const room = this.room(roomId);
    const model = this.d.model;
    let answers: ReturnType<typeof sanitizeReadAnswer> = [];
    if (model && room && !room.muted) {
      try {
        const first = Date.parse(pending[0]!.n!.receivedAt);
        const raw = await model.read({
          app: room.app,
          room: room.name,
          isGroup: room.isGroup,
          today: localDay(first),
          ownerName: this.d.ownerName?.() ?? "",
          items: pending.map(({ id, n, r }) => ({
            id,
            sender: r!.sender,
            at: `${localDay(Date.parse(n!.receivedAt)).slice(5)} ${localHm(Date.parse(n!.receivedAt))}`,
            text: [clean(n!.title), clean(n!.subtitle), clean(n!.body)].filter(Boolean).join(" / "),
          })),
        });
        answers = sanitizeReadAnswer(raw, pending.map((p) => p.id));
      } catch (e) {
        this.d.log?.(`[otto-core] 알림 읽기 모델 실패(방 ${roomId}, ${pending.length}건): ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`);
      }
    }
    const byId = new Map(answers.map((a) => [a.id, a]));
    const at = new Date(this.now()).toISOString();
    for (const { id, r } of pending) {
      const a = byId.get(id);
      if (a)
        this.db
          .prepare("UPDATE notify_reads SET kind = ?, asks_me = ?, due_date = COALESCE(?, due_date), due_time = CASE WHEN ? IS NULL THEN due_time ELSE ? END, summary = ?, by = 'model', updated_at = ? WHERE notification_id = ? AND by = 'pending'")
          .run(a.kind, a.asksMe ? 1 : 0, a.dueDate, a.dueDate, a.dueTime, a.summary || r!.summary, at, id);
      else this.db.prepare("UPDATE notify_reads SET by = 'rule', updated_at = ? WHERE notification_id = ? AND by = 'pending'").run(at, id);
      this.done(id, quiet);
    }
  }

  // ── 따라잡기 ─────────────────────────────

  /** 아직 안 읽은 알림(가계부 결과가 있는 것) + 기다리던 것. 몇 번 돌려도 같다 */
  async backfill(): Promise<{ processed: number; kinds: Record<string, number> }> {
    const kinds: Record<string, number> = {};
    let processed = 0;
    // 꺼졌다 켜진 core: 모델 차례를 기다리던 것은 다시 묶음에
    const waiting = this.db.prepare("SELECT notification_id AS id, room_id FROM notify_reads WHERE by = 'pending' ORDER BY received_at").all() as { id: number; room_id: number | null }[];
    for (const w of waiting) {
      if (this.d.model && w.room_id !== null) this.enqueue(w.room_id, w.id, true);
      else {
        this.db.prepare("UPDATE notify_reads SET by = 'rule' WHERE notification_id = ?").run(w.id);
        this.done(w.id, true);
      }
    }
    const rows = this.db
      .prepare(`SELECT p.id FROM phone_notifications p WHERE NOT EXISTS (SELECT 1 FROM notify_reads r WHERE r.notification_id = p.id)${this.d.waitLedger ? " AND p.result IS NOT NULL" : ""} ORDER BY p.received_at, p.id`)
      .all() as { id: number }[];
    for (const { id } of rows) {
      const r = this.handle(id, { quiet: true });
      if (!r) continue;
      processed++;
      kinds[r.kind] = (kinds[r.kind] ?? 0) + 1;
    }
    await this.flush();
    if (processed) this.d.repo.audit("phone_notify", "notify_read.backfill", "notify_read", { processed, kinds });
    return { processed, kinds };
  }

  stop(): void {
    this.closed = true;
    for (const q of this.queues.values()) if (q.timer) clearTimeout(q.timer);
  }
}
