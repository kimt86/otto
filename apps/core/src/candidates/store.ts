// 후보함(U27, frame 들은 것 회의 1·2, docs/migration.md §3.4) — 표 candidates(v33).
// 대화 정리(talk-insights)에서 나온 할 일·약속·기록 후보를 나오자마자 pending 으로 넣는다(모모 talk-cards 의 승인 카드 보내기를 대신).
// - 넣기(accept): todo → 할 일(회의의 프로젝트를 물려받음), promise → 날짜 붙은 할 일(정리가 준 날짜 → 글의 날짜 말 → 오늘),
//   record → 한 줄 갈라 넣기(U28 이 setRecordSink 로 단다 — 없으면 unavailable). 넣은 후보는 accepted, 만든 할 일 번호는 todo_id.
// - 버리기(drop) → dropped. 넣기·버리기는 pending 에서만(두 번 누르면 conflict).
// - talk_ref = 「talk:<묶음 첫 대화 번호>」. 같은 묶음·종류·글은 한 줄(다시 정리해도 늘지 않음 — 부분 UNIQUE).
// 감사 로그에는 글을 넣지 않고 종류·번호만. 날짜는 주인 시간대 날짜(기본 Asia/Seoul).
// O-59(v44): 종류에 결정(decision)·알게 된 것(fact)·질문(question), 상태에 「나중에」(later — 다음 날 07:00 에 다시 고를 것으로).
//   결정·알게 된 것 넣기는 기록과 같은 길(한 줄 갈라 넣기), 질문 넣기는 할 일(제목 = 글, 기한 없음).
//   후보마다 근거 문장(quote_seg_id — 정리 항목의 첫 근거)과 잠정(tentative — 정리가 날짜를 어림한 할 일·약속)을 둔다.
//   errand 의 「들은 조언」(record.advice)은 근거 번호가 없어 후보로 만들지 않는다(같은 내용은 정리의 facts 로 온다).
import type { Repo } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";
import { t } from "../i18n.ts";
import { findWhen } from "../g2/schedule.ts";
import { zonedMs } from "@otto/shared/tz";
import { readInsights, type TalkInsights } from "../talk-insights.ts";
import { kstDate, type Todo, type TodoStore } from "../todos/store.ts";

export const CANDIDATE_KINDS = ["todo", "promise", "record", "decision", "fact", "question"] as const;
export type CandidateKind = (typeof CANDIDATE_KINDS)[number];
export const CANDIDATE_STATUSES = ["pending", "accepted", "dropped", "later"] as const;
export type CandidateStatus = (typeof CANDIDATE_STATUSES)[number];
/** 기록 줄로 넣는 종류(한 줄 갈라 넣기 — recordSink) */
const RECORD_KINDS: readonly CandidateKind[] = ["record", "decision", "fact"];
/** 근거 문장 글 길이(화면용) */
export const QUOTE_CHARS = 80;
/** 「나중에」 누른 후보가 다시 오는 시각(다음 날, 주인 시간대) */
export const LATER_AT = "07:00";
/** 후보 글 길이(할 일 제목 상한과 같음) */
export const CANDIDATE_TEXT_MAX = 300;

export interface CandidateTalk {
  /** 묶음 첫 대화 번호(/api/insights/talks/:id) */
  id: number;
  startedAt: string;
  /** 정리 제목(없으면 요약 앞부분) — 「어느 대화에서 나왔나」 한 줄 */
  title: string | null;
}

export interface Candidate {
  id: number;
  kind: CandidateKind;
  text: string;
  dueDate: string | null;
  dueTime: string | null;
  talkRef: string | null;
  talk: CandidateTalk | null;
  projectId: string | null;
  projectName: string | null;
  status: CandidateStatus;
  todoId: number | null;
  recordLineId: number | null;
  createdAt: string;
  decidedAt: string | null;
  /** 정리가 날짜·시각을 어림함(잠정 — O-59) */
  tentative: boolean;
  /** 「나중에」 누른 후보가 다시 고를 것에 오는 때(ISO). later 가 아니면 null */
  laterUntil: string | null;
  /** 근거 문장(정리 항목의 첫 근거 — 자막 보관 기한이 지나 없으면 null) */
  quote: CandidateQuote | null;
}

export interface CandidateQuote {
  segId: number;
  at: string;
  speaker: string | null;
  text: string;
}

export class CandidateError extends Error {
  readonly code: "not_found" | "invalid" | "conflict" | "unavailable";
  constructor(code: CandidateError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

/** kind=record 넣기 결과: 만든 record_lines 번호와, 후보를 accepted 로 못 바꿨을 때 그 줄을 되돌리는 undo */
export interface RecordSinkResult {
  lineId: number;
  undo?: (actor: string) => void;
}

/** 넣은 기록 줄 되돌리기(G1-5 — 후보 넣기 되돌리기가 부른다). 이미 되돌린 줄이면 아무것도 안 한다 */
export type RecordUndo = (lineId: number, actor: string) => void | Promise<void>;

/** kind=record 넣기(U28 한 줄 갈라 넣기가 단다). 만든 record_lines 번호를 돌려준다 */
export type RecordSink = (text: string, o: { candidateId: number; actor: string }) => RecordSinkResult | Promise<RecordSinkResult>;

interface Row {
  id: number;
  kind: CandidateKind;
  text: string;
  due_date: string | null;
  due_time: string | null;
  talk_ref: string | null;
  project_id: string | null;
  project_name: string | null;
  status: CandidateStatus;
  todo_id: number | null;
  record_line_id: number | null;
  created_at: string;
  decided_at: string | null;
  quote_seg_id: number | null;
  tentative: number;
  later_until: string | null;
}

const SELECT = "SELECT c.*, p.name AS project_name FROM candidates c LEFT JOIN projects p ON p.id = c.project_id";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export const talkRefOf = (groupId: number) => `talk:${groupId}`;
export function groupOfRef(ref: string | null): number | null {
  const m = ref ? /^talk:(\d+)$/.exec(ref) : null;
  return m ? Number(m[1]) : null;
}

const nextDay = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const clip = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, CANDIDATE_TEXT_MAX);
const okDate = (d: string | null | undefined) => (d && DATE_RE.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) ? d : null);
const okTime = (t: string | null | undefined) => (t && TIME_RE.test(t) ? t : null);

/**
 * 후보 글의 날짜 말(「금요일에 자료 보내기」, 「다음 주 월요일 3시」, 「12월 20일까지」) → 한국 날짜·시각. base 는 말한 때(ms).
 * 일정 확인 힌트와 같은 풀이(g2/schedule.ts findWhen). 지난 날·애매한 말(오늘이 그 요일인데 요일만)·날짜 말 없음은 null.
 * 「오늘」만 말해 애매(시각 없음)로 빠진 것은 오늘로 본다.
 */
export function whenFromText(text: string, base: number): { date: string; time: string | null } | null {
  const w = findWhen(text, base);
  if (!w) return null;
  if (w.ok) return { date: w.date, time: w.time };
  if (w.reason === "vague" && w.date === kstDate(base)) return { date: w.date, time: null };
  return null;
}

export interface CandidateDraft {
  kind: CandidateKind;
  text: string;
  dueDate: string | null;
  dueTime: string | null;
  /** 근거 문장(listen_segments.id) — 정리 항목의 첫 근거 */
  quoteSegId: number | null;
  tentative: boolean;
}

/**
 * 정리 → 후보 줄들(할 일은 안경 주인 것만 — parseInsights 가 이미 거름, 약속은 일정 후보, 기록은 나날로그 재료,
 * O-59: 결정·알게 된 것·질문(답이 나왔으면 「질문 → 답」)). 할 일·약속은 날짜를 어림했으면 잠정.
 */
export function candidatesFromInsights(ins: TalkInsights): CandidateDraft[] {
  const out: CandidateDraft[] = [];
  const q = (refs: number[]) => refs[0] ?? null;
  for (const t of ins.todos)
    if (t.who === "me" && t.text.trim())
      out.push({ kind: "todo", text: clip(t.text), dueDate: okDate(t.due), dueTime: okTime(t.time ?? null), quoteSegId: q(t.refs), tentative: t.estimated === true });
  for (const e of ins.events ?? [])
    if (e.text.trim()) out.push({ kind: "promise", text: clip(e.text), dueDate: okDate(e.date), dueTime: okTime(e.time), quoteSegId: q(e.refs), tentative: e.estimated === true });
  for (const n of ins.nanalog ?? []) if (n.text.trim()) out.push({ kind: "record", text: clip(n.text), dueDate: null, dueTime: null, quoteSegId: q(n.refs), tentative: false });
  for (const d of ins.decisions ?? []) if (d.text.trim()) out.push({ kind: "decision", text: clip(d.text), dueDate: null, dueTime: null, quoteSegId: q(d.refs), tentative: false });
  for (const f of ins.facts ?? []) if (f.text.trim()) out.push({ kind: "fact", text: clip(f.text), dueDate: null, dueTime: null, quoteSegId: q(f.refs), tentative: false });
  for (const x of ins.questions ?? [])
    if (x.text.trim()) out.push({ kind: "question", text: clip(x.answer ? `${x.text} → ${x.answer}` : x.text), dueDate: null, dueTime: null, quoteSegId: q(x.refs), tentative: false });
  return out;
}

export interface CandidateStoreDeps {
  repo: Repo;
  todos: TodoStore;
  bus?: EventBus;
  now?: () => number;
}

export class CandidateStore {
  private readonly repo: Repo;
  private readonly todos: TodoStore;
  private readonly bus: EventBus | undefined;
  private readonly now: () => number;
  private recordSink: RecordSink | null = null;
  private recordUndo: RecordUndo | null = null;
  /** kind=record 넣기가 진행 중인 후보(모델 길이면 몇 초) — 그 사이 같은 후보 넣기·버리기는 conflict */
  private readonly accepting = new Set<number>();

  constructor(d: CandidateStoreDeps) {
    this.repo = d.repo;
    this.todos = d.todos;
    this.bus = d.bus;
    this.now = d.now ?? Date.now;
  }

  private get db() {
    return this.repo.db;
  }

  /** U28 한 줄 갈라 넣기가 kind=record 넣기를 단다 */
  setRecordSink(s: RecordSink | null, undo?: RecordUndo | null): void {
    this.recordSink = s;
    this.recordUndo = undo ?? null;
  }

  /** 넣기를 되돌릴 수 있나(G1-5): 할 일·약속은 늘, 기록은 줄 되돌리기가 달렸을 때만. 없는 후보는 false */
  canUnaccept(id: number): boolean {
    const c = this.get(id);
    if (!c) return false;
    return !RECORD_KINDS.includes(c.kind) || this.recordUndo !== null;
  }

  private talkOf(ref: string | null): CandidateTalk | null {
    const g = groupOfRef(ref);
    if (g === null) return null;
    const r = this.db.prepare("SELECT first_conversation_id AS id, started_at, summary, insights FROM listen_talk_summaries WHERE first_conversation_id = ?").get(g) as
      | { id: number; started_at: string; summary: string | null; insights: string | null }
      | undefined;
    if (!r) {
      const c = this.repo.getConversation(g);
      return c ? { id: g, startedAt: c.startedAt, title: null } : null;
    }
    const title = readInsights(r.insights)?.title || (r.summary ? r.summary.slice(0, 40) : null);
    return { id: r.id, startedAt: r.started_at, title: title || null };
  }

  private quoteOf(segId: number | null): CandidateQuote | null {
    if (segId === null) return null;
    const s = this.db.prepare("SELECT id, start_at, speaker, text FROM listen_segments WHERE id = ?").get(segId) as
      | { id: number; start_at: string; speaker: string | null; text: string }
      | undefined;
    if (!s) return null;
    const t = s.text.replace(/\s+/g, " ").trim();
    return { segId: s.id, at: s.start_at, speaker: s.speaker, text: t.length > QUOTE_CHARS ? `${t.slice(0, QUOTE_CHARS - 1)}…` : t };
  }

  private view(r: Row): Candidate {
    return {
      id: r.id,
      kind: r.kind,
      text: r.text,
      dueDate: r.due_date,
      dueTime: r.due_time,
      talkRef: r.talk_ref,
      talk: this.talkOf(r.talk_ref),
      projectId: r.project_id,
      projectName: r.project_name,
      status: r.status,
      todoId: r.todo_id,
      recordLineId: r.record_line_id,
      createdAt: r.created_at,
      decidedAt: r.decided_at,
      tentative: r.tentative === 1,
      laterUntil: r.later_until,
      quote: this.quoteOf(r.quote_seg_id),
    };
  }

  get(id: number): Candidate | null {
    const r = this.db.prepare(`${SELECT} WHERE c.id = ?`).get(id) as Row | undefined;
    return r ? this.view(r) : null;
  }

  private must(id: number): Candidate {
    const c = this.get(id);
    if (!c) throw new CandidateError("not_found", t("coreNotify.candNotFound", { id }));
    return c;
  }

  /** 이 대화 묶음들에서 나온 후보(모든 상태, 새것 먼저) — 고를 것(heard/picks.ts) */
  listForTalks(groupIds: number[]): Candidate[] {
    if (!groupIds.length) return [];
    const refs = groupIds.map(talkRefOf);
    const rows = this.db.prepare(`${SELECT} WHERE c.talk_ref IN (${refs.map(() => "?").join(",")}) ORDER BY c.created_at DESC, c.id DESC`).all(...refs) as unknown as Row[];
    return rows.map((r) => this.view(r));
  }

  /** 「나중에」 후보 전부(다시 올 때 순) */
  listLater(): Candidate[] {
    return (this.db.prepare(`${SELECT} WHERE c.status = 'later' ORDER BY c.later_until, c.id`).all() as unknown as Row[]).map((r) => this.view(r));
  }

  /** from ≤ 고른 때 < to(ISO) 에 넣기·버리기·나중에를 고른 수 — 하루 상한 세기 */
  decidedBetween(from: string, to: string): number {
    return (
      this.db.prepare("SELECT COUNT(*) AS n FROM candidates WHERE status IN ('accepted', 'dropped', 'later') AND decided_at >= ? AND decided_at < ?").get(from, to) as { n: number }
    ).n;
  }

  /** 목록(기본 pending, 새것 먼저). talk 를 주면 그 대화 묶음 것만 */
  list(o: { status?: CandidateStatus | "all"; talk?: number; limit?: number } = {}): Candidate[] {
    const where: string[] = [];
    const vals: (string | number)[] = [];
    const status = o.status ?? "pending";
    if (status !== "all") {
      where.push("c.status = ?");
      vals.push(status);
    }
    if (o.talk !== undefined) {
      where.push("c.talk_ref = ?");
      vals.push(talkRefOf(o.talk));
    }
    const limit = Math.min(Math.max(1, o.limit ?? 200), 1000);
    const rows = this.db.prepare(`${SELECT} ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY c.created_at DESC, c.id DESC LIMIT ?`).all(...vals, limit) as unknown as Row[];
    return rows.map((r) => this.view(r));
  }

  pendingCount(): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM candidates WHERE status = 'pending'").get() as { n: number }).n;
  }

  private changed(actor: string, op: string, id: number, detail: Record<string, unknown> = {}): void {
    this.repo.audit(actor, `candidates.${op}`, `candidate:${id}`, { id, ...detail });
    this.bus?.publish("candidates.changed", { id, op, pending: this.pendingCount() });
  }

  /** 대화 묶음(또는 회의)에 고른 프로젝트 — 정리 줄이 먼저, 없으면 회의 기록 */
  projectOfTalk(groupId: number): string | null {
    const s = this.db.prepare("SELECT project_id FROM listen_talk_summaries WHERE first_conversation_id = ?").get(groupId) as { project_id: string | null } | undefined;
    if (s?.project_id) return s.project_id;
    const m = this.db.prepare("SELECT project_id FROM listen_meetings WHERE group_id = ?").get(groupId) as { project_id: string | null } | undefined;
    return m?.project_id ?? null;
  }

  private liveProject(id: string | null): string | null {
    return id && this.db.prepare("SELECT 1 FROM projects WHERE id = ?").get(id) ? id : null;
  }

  /** 후보 하나 넣기(pending). 같은 talk_ref·종류·글이 이미 있으면 그 줄(created false) */
  add(
    input: {
      kind: CandidateKind;
      text: string;
      dueDate?: string | null | undefined;
      dueTime?: string | null | undefined;
      talkRef?: string | null | undefined;
      projectId?: string | null | undefined;
      quoteSegId?: number | null | undefined;
      tentative?: boolean | undefined;
    },
    actor = "otto",
  ): { candidate: Candidate; created: boolean } {
    if (!CANDIDATE_KINDS.includes(input.kind)) throw new CandidateError("invalid", t("coreNotify.candBadKind", { kinds: CANDIDATE_KINDS.join("·") }));
    const text = typeof input.text === "string" ? clip(input.text) : "";
    if (!text) throw new CandidateError("invalid", t("coreNotify.candNoText"));
    if (input.dueDate != null && !okDate(input.dueDate)) throw new CandidateError("invalid", t("coreNotify.candBadDate"));
    if (input.dueTime != null && !okTime(input.dueTime)) throw new CandidateError("invalid", t("coreNotify.candBadTime"));
    const talkRef = input.talkRef?.trim() || null;
    if (input.projectId != null && !this.liveProject(input.projectId)) throw new CandidateError("invalid", t("coreNotify.noProject", { id: input.projectId }));
    if (talkRef) {
      const same = this.db.prepare("SELECT id FROM candidates WHERE talk_ref = ? AND kind = ? AND text = ?").get(talkRef, input.kind, text) as { id: number } | undefined;
      if (same) return { candidate: this.get(same.id)!, created: false };
    }
    const g = groupOfRef(talkRef);
    const projectId = input.projectId ?? (g !== null ? this.liveProject(this.projectOfTalk(g)) : null);
    const at = new Date(this.now()).toISOString();
    const r = this.db
      .prepare("INSERT INTO candidates (kind, text, due_date, due_time, talk_ref, project_id, status, created_at, quote_seg_id, tentative) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)")
      .run(input.kind, text, input.dueDate ?? null, input.dueTime ?? null, talkRef, projectId, at, Number.isInteger(input.quoteSegId) ? input.quoteSegId! : null, input.tentative ? 1 : 0);
    const id = Number(r.lastInsertRowid);
    this.changed(actor, "added", id, { kind: input.kind, talk: talkRef });
    return { candidate: this.get(id)!, created: true };
  }

  /**
   * 대화 정리가 저장되면(버스 g2.talk_summarized) 그 묶음의 정리에서 후보를 넣는다 — 새로 만든 후보들.
   * 정리가 없거나 못 읽으면 빈 목록. 같은 묶음을 다시 정리해도 같은 글은 다시 안 넣는다.
   */
  ingestTalk(groupId: number): Candidate[] {
    const r = this.db.prepare("SELECT insights FROM listen_talk_summaries WHERE first_conversation_id = ?").get(groupId) as { insights: string | null } | undefined;
    const ins = readInsights(r?.insights ?? null);
    if (!ins) return [];
    return this.ingestInsights(groupId, ins);
  }

  ingestInsights(groupId: number, ins: TalkInsights): Candidate[] {
    const out: Candidate[] = [];
    for (const c of candidatesFromInsights(ins)) {
      const r = this.add({ ...c, talkRef: talkRefOf(groupId) });
      if (r.created) out.push(r.candidate);
    }
    return out;
  }

  /** 대화 묶음에 프로젝트를 고르면 그 묶음의 기다리는 후보도 그 프로젝트로 — 바꾼 수 */
  setTalkProject(groupId: number, projectId: string | null): number {
    return Number(this.db.prepare("UPDATE candidates SET project_id = ? WHERE talk_ref = ? AND status = 'pending'").run(projectId, talkRefOf(groupId)).changes);
  }

  /** 말한 때(대화 시작) — 글의 날짜 말 풀이 기준. 대화가 없으면 지금 */
  private saidAt(c: Candidate): number {
    const t = c.talk ? Date.parse(c.talk.startedAt) : NaN;
    return Number.isNaN(t) ? this.now() : t;
  }

  /** 이미 고른 후보를 다시 고를 때의 conflict 글 */
  private decidedMessage(s: CandidateStatus): string {
    return s === "accepted" ? t("coreNotify.candAlreadyAccepted") : s === "dropped" ? t("coreNotify.candAlreadyDropped") : t("coreNotify.candChanged");
  }

  /**
   * 넣기. todo·promise 는 할 일을 만들고(source candidate, source_ref candidate:<id>), record·decision·fact 는 한 줄 갈라 넣기로,
   * question 은 할 일(제목 = 글, 기한 없음). pending 과 「나중에」에서 넣을 수 있다.
   */
  async accept(id: number, actor = "me"): Promise<{ candidate: Candidate; todo: Todo | null; recordLineId: number | null }> {
    const c = this.must(id);
    if (c.status !== "pending" && c.status !== "later") throw new CandidateError("conflict", this.decidedMessage(c.status));
    if (this.accepting.has(id)) throw new CandidateError("conflict", t("coreNotify.candAccepting"));
    const g = groupOfRef(c.talkRef);
    const projectId = this.liveProject(c.projectId ?? (g !== null ? this.projectOfTalk(g) : null));
    const at = new Date(this.now()).toISOString();
    if (RECORD_KINDS.includes(c.kind)) {
      if (!this.recordSink) throw new CandidateError("unavailable", t("coreNotify.candNoRecordSink"));
      // 두 번 누름·한꺼번에 넣기가 겹쳐도 줄·기록이 한 벌만 생기게, sink 를 부르기 전에 잡아 둔다
      this.accepting.add(id);
      let res: RecordSinkResult;
      try {
        res = await this.recordSink(c.text, { candidateId: id, actor });
      } finally {
        this.accepting.delete(id);
      }
      const { lineId } = res;
      const done = this.db
        .prepare("UPDATE candidates SET status = 'accepted', record_line_id = ?, decided_at = ?, later_until = NULL WHERE id = ? AND status = ?")
        .run(lineId, at, id, c.status);
      if (done.changes !== 1) {
        // 그 사이 다른 길(다른 프로세스·직접 고침)로 바뀌었으면 방금 만든 줄을 되돌려 기록이 겹치지 않게
        try {
          res.undo?.(actor);
        } catch {
          /* 되돌리기 실패는 conflict 로 함께 알림 — 줄은 기록 화면에서 되돌릴 수 있음 */
        }
        throw new CandidateError("conflict", t("coreNotify.candChanged"));
      }
      this.changed(actor, "accepted", id, { kind: c.kind, recordLineId: lineId });
      return { candidate: this.get(id)!, todo: null, recordLineId: lineId };
    }
    let dueDate = c.dueDate;
    let dueTime = c.dueTime;
    if (c.kind === "promise" && !dueDate) {
      const w = whenFromText(c.text, this.saidAt(c));
      dueDate = w?.date ?? this.todos.today();
      dueTime = dueTime ?? w?.time ?? null;
    }
    // 질문은 기한 없는 할 일(「확인하기」 — 제목 = 질문 글)
    if (c.kind === "question") {
      dueDate = null;
      dueTime = null;
    }
    const notes = c.talk ? t(c.kind === "promise" ? "coreNotify.candNotePromise" : "coreNotify.candNoteTodo", { title: c.talk.title ? t("coreNotify.candNoteTitle", { title: c.talk.title }) : "", date: kstDate(Date.parse(c.talk.startedAt)) }) : "";
    const { todo } = this.todos.create(
      { title: c.text, notes, dueDate, dueTime: dueDate ? dueTime : null, projectId },
      { actor, source: "candidate", sourceRef: `candidate:${id}` },
    );
    this.db.prepare("UPDATE candidates SET status = 'accepted', todo_id = ?, project_id = ?, decided_at = ?, later_until = NULL WHERE id = ?").run(todo.id, projectId, at, id);
    this.changed(actor, "accepted", id, { kind: c.kind, todoId: todo.id });
    return { candidate: this.get(id)!, todo, recordLineId: null };
  }

  /**
   * 넣기·버리기 되돌리기(G1-5, O-14 「오토야 취소」): 후보를 pending 으로. from 상태일 때만(아니면 conflict).
   * 넣은 것이면 만든 할 일을 지우고(이미 없으면 그대로), 기록이면 그 줄을 되돌린다(줄 되돌리기가 없으면 unavailable).
   * 넣을 때 정한 프로젝트(project_id)는 그대로 둔다 — 다시 넣으면 같은 프로젝트를 고른다.
   */
  async reopen(id: number, from: "accepted" | "dropped" | "later", actor = "me"): Promise<Candidate> {
    const c = this.must(id);
    if (c.status !== from)
      throw new CandidateError(
        "conflict",
        c.status === "pending" ? t("coreNotify.candAlreadyPending") : c.status === "accepted" ? t("coreNotify.candWasAccepted") : c.status === "dropped" ? t("coreNotify.candWasDropped") : t("coreNotify.candChanged"),
      );
    if (this.accepting.has(id)) throw new CandidateError("conflict", t("coreNotify.candAccepting"));
    if (from === "accepted" && c.recordLineId !== null) {
      if (!this.recordUndo) throw new CandidateError("unavailable", t("coreNotify.candNoRecordUndo"));
      await this.recordUndo(c.recordLineId, actor);
    }
    const r = this.db
      .prepare("UPDATE candidates SET status = 'pending', todo_id = NULL, record_line_id = NULL, decided_at = NULL, later_until = NULL WHERE id = ? AND status = ?")
      .run(id, from);
    if (r.changes !== 1) throw new CandidateError("conflict", t("coreNotify.candChanged"));
    if (from === "accepted" && c.todoId !== null) this.todos.remove(c.todoId, actor);
    this.changed(actor, "reopened", id, { kind: c.kind, from });
    return this.get(id)!;
  }

  /** 버리기(pending·「나중에」에서) */
  drop(id: number, actor = "me"): Candidate {
    const c = this.must(id);
    if (c.status !== "pending" && c.status !== "later") throw new CandidateError("conflict", this.decidedMessage(c.status));
    if (this.accepting.has(id)) throw new CandidateError("conflict", t("coreNotify.candAccepting"));
    this.db.prepare("UPDATE candidates SET status = 'dropped', decided_at = ?, later_until = NULL WHERE id = ?").run(new Date(this.now()).toISOString(), id);
    this.changed(actor, "dropped", id, { kind: c.kind });
    return this.get(id)!;
  }

  /**
   * 나중에(O-59): pending → later. 다음 날 07:00(주인 시간대)에 다시 고를 것에 온다(later_until). 고른 때(decided_at)는 지금 — 하루 상한에 센다.
   * 다시 온 「나중에」 후보를 또 미루면 later_until 만 다음 날로.
   */
  later(id: number, actor = "me"): Candidate {
    const c = this.must(id);
    if (c.status !== "pending" && c.status !== "later") throw new CandidateError("conflict", this.decidedMessage(c.status));
    if (this.accepting.has(id)) throw new CandidateError("conflict", t("coreNotify.candAccepting"));
    const now = this.now();
    const until = new Date(zonedMs(nextDay(kstDate(now)), LATER_AT)).toISOString();
    this.db.prepare("UPDATE candidates SET status = 'later', later_until = ?, decided_at = ? WHERE id = ?").run(until, new Date(now).toISOString(), id);
    this.changed(actor, "later", id, { kind: c.kind });
    return this.get(id)!;
  }
}
