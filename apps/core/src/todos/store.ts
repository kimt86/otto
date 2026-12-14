// 할 일 저장소(U21, O-07·O-09·O-19) — 표 todos(v29). 할 일 원본은 OTTO DB.
// - 만들기·고치기·완료·되살리기·버리기·지우기. 반복 할 일을 완료하면 다음 것을 하나 만든다(repeat_from 으로 한 번만, 시각·알림 시각 간격 유지).
// - 목표(선택, goal_id 느슨한 참조)·프로젝트(선택, 하나 — projects.id) 묶기. 출처 칸 source·source_ref((source, source_ref) 두 번 넣으면 한 줄).
// - 오늘 목록 = 열린 것 중 날짜 없음 + 오늘 마감 + 지난 마감. 끝난 목록 = done(done_at 늦은 순).
// - 알림 시각 remind_at(ISO UTC)은 마감 날짜·시각이 있고 따로 안 주면 그 시각(정각)으로 잡힌다(G3-3). 알림 엔진(U30)이 reminders(from, to) 로 읽는다.
// - 권하기(suggest)는 TodoSuggester 인터페이스 — 지금은 낱말 겹침, 모델 권하기는 setSuggester 로 바꿔 끼운다.
// 날짜는 주인 시간대 날짜(기본 Asia/Seoul) 기준. 감사 로그에는 제목·메모 글을 넣지 않고 칸 이름만 넣는다.
import { z } from "zod";
import type { Repo } from "../db/repo.ts";
import { t as tr } from "../i18n.ts";
import type { EventBus } from "../events/bus.ts";
import { goalExists } from "../plan/ref.ts";
import { addDays, describeRepeat, nextDate, normalizeRepeat, parseRepeat, RepeatRuleError } from "./repeat.ts";
import { WordOverlapSuggester, type SuggestTarget, type Suggestion, type TodoSuggester } from "./suggest.ts";
import { dayBounds, localDay, zonedMs } from "@otto/shared/tz";

export type TodoStatus = "open" | "done" | "dropped";
export const TODO_SOURCES = ["manual", "google", "nanalog", "candidate", "briefing", "command", "agent"] as const;
export type TodoSource = (typeof TODO_SOURCES)[number];

export interface Todo {
  id: number;
  title: string;
  notes: string;
  dueDate: string | null;
  dueTime: string | null;
  remindAt: string | null;
  repeat: string | null;
  /** 반복 규칙을 사람이 읽는 말(매주 월·수) */
  repeatText: string | null;
  repeatFrom: number | null;
  goalId: string | null;
  projectId: string | null;
  projectName: string | null;
  status: TodoStatus;
  doneAt: string | null;
  source: TodoSource;
  sourceRef: string | null;
  sort: number;
  createdAt: string;
  updatedAt: string;
  /** 열린 할 일의 마감이 오늘보다 앞(오늘 목록에서 표시) */
  overdue: boolean;
}

export class TodoError extends Error {
  readonly code: "not_found" | "invalid";
  constructor(code: TodoError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

/** 주인 시간대 날짜(YYYY-MM-DD) — 이름은 옛 그대로(기본 Asia/Seoul, O-51 ②-1 owner 시간대) */
export const kstDate = (ms: number) => localDay(ms);
/** 한국 날짜·시각(YYYY-MM-DD, HH:MM)의 UTC ISO. 없는 값이면 null */
const kstIso = (date: string | null, time: string | null): string | null => {
  if (!date || !time) return null;
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(date) && /^\d{2}:\d{2}$/.test(time) ? zonedMs(date, time) : NaN;
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
};

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, { error: () => tr("coreNotify.todoBadDate") })
  .refine((s) => new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s, { error: () => tr("coreNotify.todoNoSuchDate") });
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, { error: () => tr("coreNotify.todoBadTime") });
const remind = z
  .string()
  .refine((s) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(s) && !Number.isNaN(Date.parse(s)), { error: () => tr("coreNotify.todoBadRemind") });
const idText = z.string().trim().min(1).max(100);

/** 만들기·고치기 칸(고치기는 모두 선택, null 은 비우기) */
export const TodoFields = z
  .object({
    title: z.string().trim().min(1, { error: () => tr("coreNotify.todoNoTitle") }).max(300),
    notes: z.string().max(10_000),
    dueDate: isoDate.nullable(),
    dueTime: hhmm.nullable(),
    remindAt: remind.nullable(),
    repeat: z.string().max(200).nullable(),
    goalId: idText.nullable(),
    projectId: idText.nullable(),
    sort: z.number().finite(),
  })
  .strict();
export type TodoInput = z.input<typeof TodoFields>;
const CreateSchema = TodoFields.partial().required({ title: true });
const PatchSchema = TodoFields.partial();
const LinkSchema = z.object({ goalId: idText.nullable().optional(), projectId: idText.nullable().optional() }).strict();

interface Row {
  id: number;
  title: string;
  notes: string;
  due_date: string | null;
  due_time: string | null;
  remind_at: string | null;
  repeat_rule: string | null;
  repeat_from: number | null;
  goal_id: string | null;
  project_id: string | null;
  project_name: string | null;
  status: TodoStatus;
  done_at: string | null;
  source: TodoSource;
  source_ref: string | null;
  sort: number;
  created_at: string;
  updated_at: string;
}

const SELECT = `SELECT t.*, p.name AS project_name FROM todos t LEFT JOIN projects p ON p.id = t.project_id`;
/** 오늘 목록 순서: 마감 있는 것(이른 날·이른 시각) 먼저, 날짜 없음은 sort·만든 순 */
const OPEN_ORDER = `ORDER BY t.due_date IS NULL, t.due_date, t.due_time IS NULL, t.due_time, t.sort, t.id`;

export type GoalSource = () => { id: string; text: string }[];

/** goals 표(v32, U26)의 진행 중 목표 문장. 계획 모듈이 setGoalSource 로 바꿔 끼워도 된다 */
function defaultGoals(repo: Repo): GoalSource {
  return () => {
    const has = repo.db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'goals'").get();
    if (!has) return [];
    try {
      return repo.db.prepare("SELECT id, text FROM goals WHERE status = 'active' ORDER BY sort, id").all() as { id: string; text: string }[];
    } catch {
      return [];
    }
  };
}

function check<T>(schema: z.ZodType<T>, v: unknown): T {
  const r = schema.safeParse(v);
  if (!r.success) {
    const i = r.error.issues[0];
    throw new TodoError("invalid", tr("coreNotify.todoInvalid", { field: i?.path.join(".") || tr("coreNotify.todoInput"), message: i?.message ?? tr("coreNotify.todoBadShape") }));
  }
  return r.data;
}

export interface TodoStoreDeps {
  repo: Repo;
  bus?: EventBus;
  now?: () => number;
  suggester?: TodoSuggester;
  goals?: GoalSource;
}

export class TodoStore {
  private readonly repo: Repo;
  private readonly bus: EventBus | undefined;
  private readonly now: () => number;
  private suggester: TodoSuggester;
  private goals: GoalSource;

  constructor(d: TodoStoreDeps) {
    this.repo = d.repo;
    this.bus = d.bus;
    this.now = d.now ?? Date.now;
    this.suggester = d.suggester ?? new WordOverlapSuggester();
    this.goals = d.goals ?? defaultGoals(d.repo);
  }

  private get db() {
    return this.repo.db;
  }

  /** 모델 권하기 등으로 바꿔 끼운다 */
  setSuggester(s: TodoSuggester): void {
    this.suggester = s;
  }

  /** 목표 목록 출처(U26 goals 서비스) */
  setGoalSource(g: GoalSource): void {
    this.goals = g;
  }

  today(): string {
    return kstDate(this.now());
  }

  private view(r: Row, today = this.today()): Todo {
    return {
      id: r.id,
      title: r.title,
      notes: r.notes,
      dueDate: r.due_date,
      dueTime: r.due_time,
      remindAt: r.remind_at,
      repeat: r.repeat_rule,
      repeatText: r.repeat_rule ? describeRepeat(r.repeat_rule) : null,
      repeatFrom: r.repeat_from,
      goalId: r.goal_id,
      projectId: r.project_id,
      projectName: r.project_name,
      status: r.status,
      doneAt: r.done_at,
      source: r.source,
      sourceRef: r.source_ref,
      sort: r.sort,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      overdue: r.status === "open" && r.due_date !== null && r.due_date < today,
    };
  }

  get(id: number): Todo | null {
    const r = this.db.prepare(`${SELECT} WHERE t.id = ?`).get(id) as Row | undefined;
    return r ? this.view(r) : null;
  }

  private must(id: number): Todo {
    const t = this.get(id);
    if (!t) throw new TodoError("not_found", tr("coreNotify.todoNotFound", { id }));
    return t;
  }

  private checkProject(projectId: string | null | undefined): void {
    if (projectId == null) return;
    if (!this.db.prepare("SELECT 1 FROM projects WHERE id = ?").get(projectId)) throw new TodoError("invalid", tr("coreNotify.noProject", { id: projectId }));
  }

  /** 목표는 goals 표의 것만(v32 — U26 이 잇는다. 트리거도 막지만 400 으로 알리려고 먼저 본다) */
  private checkGoal(goalId: string | null | undefined): void {
    if (goalId == null) return;
    if (!goalExists(this.db, goalId)) throw new TodoError("invalid", tr("coreNotify.noGoal", { id: goalId }));
  }

  private repeatOf(input: string | null | undefined): string | null {
    try {
      return normalizeRepeat(input);
    } catch (e) {
      if (e instanceof RepeatRuleError) throw new TodoError("invalid", e.message);
      throw e;
    }
  }

  private changed(actor: string, op: string, id: number, detail: Record<string, unknown> = {}): void {
    this.repo.audit(actor, `todos.${op}`, `todo:${id}`, { id, ...detail });
    this.bus?.publish("todos.changed", { id, op });
  }

  /**
   * 만들기. source_ref 가 있고 같은 (source, source_ref) 줄이 이미 있으면 새로 만들지 않고 그 줄을 돌려준다(created false — 가져오기 다시 돌리기).
   * 반복인데 마감일이 없으면 오늘부터 규칙에 맞는 첫날을 마감일로 둔다.
   */
  create(input: unknown, o: { actor?: string; source?: TodoSource; sourceRef?: string | null } = {}): { todo: Todo; created: boolean } {
    const f = check(CreateSchema, input);
    const source = o.source ?? "manual";
    if (!TODO_SOURCES.includes(source)) throw new TodoError("invalid", tr("coreNotify.todoBadSource", { source }));
    const sourceRef = o.sourceRef?.trim() ? o.sourceRef.trim().slice(0, 300) : null;
    if (sourceRef) {
      const same = this.db.prepare("SELECT id FROM todos WHERE source = ? AND source_ref = ?").get(source, sourceRef) as { id: number } | undefined;
      if (same) return { todo: this.get(same.id)!, created: false };
    }
    this.checkProject(f.projectId);
    this.checkGoal(f.goalId);
    const repeat = this.repeatOf(f.repeat);
    const today = this.today();
    const dueDate = f.dueDate ?? (repeat ? nextDate(repeat, addDays(today, -1)) : null);
    const at = new Date(this.now()).toISOString();
    // 알림 시각을 안 줬고(undefined) 마감 날짜·시각이 있으면 그 시각(정각)으로 잡는다. 명시 null 은 「알림 없음」, 지난 시각은 안 잡는다
    let remindAt: string | null = f.remindAt ? new Date(f.remindAt).toISOString() : null;
    if (f.remindAt === undefined) {
      const due = kstIso(dueDate, f.dueTime ?? null);
      if (due && due > at) remindAt = due;
    }
    const r = this.db
      .prepare(
        `INSERT INTO todos (title, notes, due_date, due_time, remind_at, repeat_rule, goal_id, project_id, status, source, source_ref, sort, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?)`,
      )
      .run(f.title, f.notes ?? "", dueDate, f.dueTime ?? null, remindAt, repeat, f.goalId ?? null, f.projectId ?? null, source, sourceRef, f.sort ?? 0, at, at);
    const id = Number(r.lastInsertRowid);
    this.changed(o.actor ?? "me", "created", id, { source, fields: Object.keys(f).sort() });
    return { todo: this.get(id)!, created: true };
  }

  /** 고치기(준 칸만, null 은 비우기). 상태는 complete·reopen·drop 으로만 */
  update(id: number, patch: unknown, actor = "me"): Todo {
    const f = check(PatchSchema, patch);
    const old = this.must(id);
    this.checkProject(f.projectId);
    this.checkGoal(f.goalId);
    // 알림 시각을 안 건드렸고 옛 알림이 옛 마감 시각과 같았으면(=기본으로 잡힌 값) 새 마감 시각으로 같이 옮긴다
    let follow: string | null | undefined;
    if (f.remindAt === undefined && (f.dueDate !== undefined || f.dueTime !== undefined) && old.remindAt !== null && old.remindAt === kstIso(old.dueDate, old.dueTime)) {
      const due = kstIso(f.dueDate !== undefined ? f.dueDate : old.dueDate, f.dueTime !== undefined ? f.dueTime : old.dueTime);
      follow = due && due > new Date(this.now()).toISOString() ? due : null;
    }
    const sets: string[] = [];
    const vals: (string | number | null)[] = [];
    const put = (col: string, v: string | number | null) => {
      sets.push(`${col} = ?`);
      vals.push(v);
    };
    if (f.title !== undefined) put("title", f.title);
    if (f.notes !== undefined) put("notes", f.notes);
    if (f.dueDate !== undefined) put("due_date", f.dueDate);
    if (f.dueTime !== undefined) put("due_time", f.dueTime);
    if (f.remindAt !== undefined) put("remind_at", f.remindAt ? new Date(f.remindAt).toISOString() : null);
    if (follow !== undefined) put("remind_at", follow);
    if (f.repeat !== undefined) put("repeat_rule", this.repeatOf(f.repeat));
    if (f.goalId !== undefined) put("goal_id", f.goalId);
    if (f.projectId !== undefined) put("project_id", f.projectId);
    if (f.sort !== undefined) put("sort", f.sort);
    if (!sets.length) return this.must(id);
    put("updated_at", new Date(this.now()).toISOString());
    this.db.prepare(`UPDATE todos SET ${sets.join(", ")} WHERE id = ?`).run(...vals, id);
    this.changed(actor, "updated", id, { fields: Object.keys(f).sort() });
    return this.must(id);
  }

  /** 목표·프로젝트 묶기(준 칸만 — null 은 떼기). 프로젝트는 하나만(새로 주면 바꿈) */
  link(id: number, input: unknown, actor = "me"): Todo {
    const f = check(LinkSchema, input);
    return this.update(id, f, actor);
  }

  /**
   * 완료. done_at 을 찍고, 반복 할 일이면 다음 할 일을 하나 만든다(이미 만들었으면 다시 안 만듦).
   * 다음 날짜는 마감일(없으면 오늘) 다음, 오늘까지는 건너뛴 첫 규칙 날. 시각·메모·목표·프로젝트·반복은 그대로, 알림 시각은 같은 날 수만큼 민다.
   */
  complete(id: number, actor = "me"): { todo: Todo; next: Todo | null; madeNext: boolean } {
    const t = this.must(id);
    if (t.status === "done") return { todo: t, next: this.nextOf(id), madeNext: false };
    const at = new Date(this.now()).toISOString();
    const today = this.today();
    let nextId: number | null = null;
    this.db.exec("BEGIN");
    try {
      this.db.prepare("UPDATE todos SET status = 'done', done_at = ?, updated_at = ? WHERE id = ?").run(at, at, id);
      if (t.repeat && !this.nextOf(id)) {
        const base = t.dueDate ?? today;
        const due = nextDate(parseRepeat(t.repeat), base, addDays(today, 1));
        const shift = Date.parse(`${due}T00:00:00Z`) - Date.parse(`${base}T00:00:00Z`);
        const remindAt = t.remindAt ? new Date(Date.parse(t.remindAt) + shift).toISOString() : null;
        const r = this.db
          .prepare(
            `INSERT INTO todos (title, notes, due_date, due_time, remind_at, repeat_rule, repeat_from, goal_id, project_id, status, source, source_ref, sort, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, NULL, ?, ?, ?)`,
          )
          .run(t.title, t.notes, due, t.dueTime, remindAt, t.repeat, id, t.goalId, t.projectId, t.source, t.sort, at, at);
        nextId = Number(r.lastInsertRowid);
      }
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
    this.changed(actor, "done", id, nextId ? { next: nextId } : {});
    if (nextId) this.changed(actor, "created", nextId, { source: t.source, repeatFrom: id });
    // madeNext: 이번 완료가 다음 할 일을 새로 만들었나(「오토야 취소」가 그것만 지운다 — G1-5)
    return { todo: this.must(id), next: nextId ? this.get(nextId) : this.nextOf(id), madeNext: nextId !== null };
  }

  /** 반복으로 만든 다음 할 일 */
  private nextOf(id: number): Todo | null {
    const r = this.db.prepare(`${SELECT} WHERE t.repeat_from = ?`).get(id) as Row | undefined;
    return r ? this.view(r) : null;
  }

  /** 되살리기(끝냄·버림 → 열림). 반복으로 이미 만든 다음 할 일은 그대로 둔다 */
  reopen(id: number, actor = "me"): Todo {
    const t = this.must(id);
    if (t.status === "open") return t;
    const at = new Date(this.now()).toISOString();
    this.db.prepare("UPDATE todos SET status = 'open', done_at = NULL, updated_at = ? WHERE id = ?").run(at, id);
    this.changed(actor, "reopened", id, { from: t.status });
    return this.must(id);
  }

  /** 버리기(하지 않기로 함 — 지우지 않고 남김, 반복이어도 다음 것을 만들지 않음) */
  drop(id: number, actor = "me"): Todo {
    const t = this.must(id);
    if (t.status === "dropped") return t;
    const at = new Date(this.now()).toISOString();
    this.db.prepare("UPDATE todos SET status = 'dropped', done_at = NULL, updated_at = ? WHERE id = ?").run(at, id);
    this.changed(actor, "dropped", id);
    return this.must(id);
  }

  /** 지우기(줄을 없앰). 없으면 false */
  remove(id: number, actor = "me"): boolean {
    const r = this.db.prepare("DELETE FROM todos WHERE id = ?").run(id);
    if (!r.changes) return false;
    this.changed(actor, "deleted", id);
    return true;
  }

  /** 오늘 할 일: 열린 것 중 날짜 없음 + 오늘 마감 + 지난 마감(overdue). 마감 있는 것 먼저 */
  listToday(o: { date?: string } = {}): Todo[] {
    const today = o.date ?? this.today();
    const rows = this.db.prepare(`${SELECT} WHERE t.status = 'open' AND (t.due_date IS NULL OR t.due_date <= ?) ${OPEN_ORDER}`).all(today) as unknown as Row[];
    return rows.map((r) => this.view(r, today));
  }

  /** 열린 할 일 전부(미래 마감 포함) — 프로젝트·목표로 고르기 */
  listOpen(o: { projectId?: string; goalId?: string; limit?: number } = {}): Todo[] {
    const where = ["t.status = 'open'"];
    const vals: (string | number)[] = [];
    if (o.projectId) {
      where.push("t.project_id = ?");
      vals.push(o.projectId);
    }
    if (o.goalId) {
      where.push("t.goal_id = ?");
      vals.push(o.goalId);
    }
    const rows = this.db.prepare(`${SELECT} WHERE ${where.join(" AND ")} ${OPEN_ORDER} LIMIT ?`).all(...vals, clamp(o.limit, 500)) as unknown as Row[];
    return rows.map((r) => this.view(r));
  }

  /** 지난(끝난) 할 일: done(또는 dropped) — done_at(버림은 updated_at) 늦은 순. from·to 는 한국 날짜(끝낸 날) */
  listFinished(o: { status?: "done" | "dropped"; from?: string; to?: string; projectId?: string; limit?: number } = {}): Todo[] {
    const status = o.status ?? "done";
    const col = status === "done" ? "t.done_at" : "t.updated_at";
    const where = [`t.status = ?`];
    const vals: (string | number)[] = [status];
    // 주인 시간대 날짜 → UTC 경계(서울이면 그날 00:00 KST = 전날 15:00Z)
    if (o.from) {
      where.push(`${col} >= ?`);
      vals.push(new Date(dayBounds(check(isoDate, o.from))[0]).toISOString());
    }
    if (o.to) {
      where.push(`${col} < ?`);
      vals.push(new Date(dayBounds(check(isoDate, o.to))[1]).toISOString());
    }
    if (o.projectId) {
      where.push("t.project_id = ?");
      vals.push(o.projectId);
    }
    const rows = this.db.prepare(`${SELECT} WHERE ${where.join(" AND ")} ORDER BY ${col} DESC, t.id DESC LIMIT ?`).all(...vals, clamp(o.limit, 200)) as unknown as Row[];
    return rows.map((r) => this.view(r));
  }

  /** 알림 엔진(U30): 열린 할 일 중 remind_at 이 [from, to) 안인 것(이른 순) */
  reminders(fromIso: string, toIso: string): Todo[] {
    const from = new Date(fromIso).toISOString();
    const to = new Date(toIso).toISOString();
    const rows = this.db.prepare(`${SELECT} WHERE t.status = 'open' AND t.remind_at IS NOT NULL AND t.remind_at >= ? AND t.remind_at < ? ORDER BY t.remind_at, t.id`).all(from, to) as unknown as Row[];
    return rows.map((r) => this.view(r));
  }

  /** 권할 대상: 진행 중 목표 문장 + 보관 안 한 프로젝트 이름 */
  targets(): SuggestTarget[] {
    const goals = this.goals().map((g) => ({ kind: "goal" as const, id: String(g.id), text: g.text }));
    const projects = (this.db.prepare("SELECT id, name FROM projects WHERE archived_at IS NULL ORDER BY name").all() as { id: string; name: string }[]).map((p) => ({ kind: "project" as const, id: p.id, text: p.name }));
    return [...goals, ...projects];
  }

  /** 이 할 일에 어울리는 목표·프로젝트 후보(이미 묶인 것은 뺌). 묶지는 않는다 */
  async suggest(id: number): Promise<{ goals: Suggestion[]; projects: Suggestion[]; by: string }> {
    const t = this.must(id);
    const all = await this.suggester.suggest({ title: t.title, notes: t.notes }, this.targets());
    return {
      goals: all.filter((s) => s.kind === "goal" && s.id !== t.goalId),
      projects: all.filter((s) => s.kind === "project" && s.id !== t.projectId),
      by: this.suggester.name,
    };
  }
}

const clamp = (n: number | undefined, max: number) => (n && Number.isInteger(n) && n > 0 ? Math.min(n, max) : max);
