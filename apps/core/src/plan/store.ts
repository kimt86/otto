// 계획 저장소(U26, docs/decisions.md O-04·O-09·O-11·O-17, docs/frame.md 「계획 탭 회의」·2차·작업실 회의 1).
// - 목표: 층 연·월·주, 기간은 그 날이 든 층 기간(주 월~일, 주인 시간대). 위 층 목표 하나에 선택으로 묶음(주 → 월, 월 → 연).
//   상태 active·done·carried·shrunk·dropped(이어가기·줄이기·내려놓기는 돌아보기 U32 가 바꾼다). done 이면 done_at.
// - 세는 법(measure.ts): 문장만 주면 규칙 → light 모델(인터페이스) → check 순으로 초안. 진척 = source 를 그 목표 기간으로 센 값/목표.
// - 층마다 권장 상한(kv plan.cap.week·month·year, 기본 주 5·월 3·연 5). 넘어도 만들기는 막지 않고 overCap 만 알린다.
// - 인생 층: 방향 문장 + 영역별 모습. 숫자 칸이 없다.
// - 프로젝트 목표 태그 권하기: 목표가 생기거나(문장을 고치거나) 프로젝트가 생기면 낱말 겹침으로 project_goal_tags(suggested=1).
//   사용자가 확인하면 suggested=0, 떼면 plan_tag_seen 에 남아 다시 권하지 않는다. 프로젝트 진척%는 계산하지 않는다(frame 2차).
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Repo } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";
import { t } from "../i18n.ts";
import type { ProjectsService } from "../projects/service.ts";
import type { RecordStore } from "../records/store.ts";
import { suggestByWords } from "../todos/suggest.ts";
import { checkMeasure, draftMeasure, explain, isCheck, MeasureError, progressText, SOURCES, type Draft, type SourceId, type Measure, type MeasureModel, type SourceDeps } from "./measure.ts";
import { beatsOf } from "./beats.ts";
import { isDay, LEVEL_LABEL, LEVELS, overlaps, PARENT_LEVEL, periodOf, today, type Level, type Period } from "./period.ts";

export type GoalStatus = "active" | "done" | "carried" | "shrunk" | "dropped";
/** 목표가 어디서 왔나(U32 돌아보기): null 직접 · carried 이어가기 · shrunk 줄이기 */
export type GoalSource = "carried" | "shrunk";
export const GOAL_STATUSES: GoalStatus[] = ["active", "done", "carried", "shrunk", "dropped"];
/** 상한·목록에서 그 기간의 목표로 세는 상태(이어가기·줄이기·내려놓기로 끝난 것은 뺀다) */
const LIVE: GoalStatus[] = ["active", "done"];

/** 권장 상한 기본값(docs/open-items.md — 주는 3~5 의 위쪽) */
export const DEFAULT_CAPS: Record<Level, number> = { week: 5, month: 3, year: 5 };
export const capKey = (level: Level) => `plan.cap.${level}`;

export type Progress =
  | {
      kind: "count";
      /** 지금 값. 셀 수 없으면(영상 글 서비스 없음 등) null */
      current: number | null;
      target: number;
      direction: "atLeast" | "atMost";
      /** atLeast: 목표 이상 · atMost: 기간이 끝났고 목표 이하 */
      achieved: boolean;
      /** atMost 에서 이미 넘음 */
      over: boolean;
      /** 「3/4」 */
      text: string;
    }
  | { kind: "check"; done: boolean };

export interface Goal {
  id: string;
  level: Level;
  periodStart: string;
  periodEnd: string;
  text: string;
  parentId: string | null;
  measure: Measure;
  /** 세는 법 한 줄 설명 */
  explain: string;
  status: GoalStatus;
  doneAt: string | null;
  sort: number;
  createdAt: string;
  updatedAt: string;
  progress: Progress;
  /** 돌아보기에서 이어 온 목표면 carried·shrunk(U32), 직접 만든 것은 null */
  source: GoalSource | null;
  /** 앞 기간 목표 id(이어가기·줄이기) */
  fromId: string | null;
  /** 인터뷰에서 정한 장애물 「만약 if 이면 then」(kv plan.goal.obstacle.<id>, O-26) — 없으면 null */
  obstacle: { if: string; then: string } | null;
}

export interface CapState {
  level: Level;
  cap: number;
  /** 그 기간의 목표 수(active·done) */
  count: number;
  overCap: boolean;
}

/** 한 층·한 기간의 목표와 상한(overview 의 칸) */
export type LevelBlock = { period: Period; goals: Goal[] } & CapState;

export interface LifeArea {
  id: number;
  name: string;
  vision: string;
  sort: number;
}

export interface LifePlan {
  direction: string;
  areas: LifeArea[];
  updatedAt: string | null;
}

interface Row {
  id: string;
  level: Level;
  period_start: string;
  period_end: string;
  text: string;
  parent_id: string | null;
  measure_json: string;
  status: GoalStatus;
  done_at: string | null;
  sort: number;
  created_at: string;
  updated_at: string;
  source?: GoalSource | null;
  from_goal_id?: string | null;
}

export class PlanError extends Error {
  readonly code: "invalid" | "not_found";
  constructor(code: PlanError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

const idText = z.string().trim().min(1).max(100);
const CreateSchema = z
  .object({
    text: z.string().trim().min(1, { error: () => t("coreWork.planDataErrNoText") }).max(300),
    level: z.enum(LEVELS as [Level, ...Level[]]).optional(),
    /** 이 날이 든 층 기간(기본 오늘) */
    date: z.string().refine(isDay, "YYYY-MM-DD").optional(),
    /** 위 층 목표 하나(배열은 안 됨 — 둘 이상 묶지 않는다) */
    parentId: idText.nullable().optional(),
    /** 확인한 세는 법. 없으면 초안(규칙 → 모델 → check) */
    measure: z.unknown().optional(),
    sort: z.number().finite().optional(),
  })
  .strict();
const PatchSchema = z
  .object({
    text: z.string().trim().min(1).max(300).optional(),
    parentId: idText.nullable().optional(),
    measure: z.unknown().optional(),
    status: z.enum(GOAL_STATUSES as [GoalStatus, ...GoalStatus[]]).optional(),
    sort: z.number().finite().optional(),
  })
  .strict();
/** 인생 층: 방향 문장 + 영역별 모습. 숫자 칸은 받지 않는다(strict — target 같은 칸은 거절) */
const LifeSchema = z
  .object({
    direction: z.string().trim().max(2000),
    areas: z
      .array(z.object({ name: z.string().trim().min(1, { error: () => t("coreWork.planDataErrNoAreaName") }).max(40), vision: z.string().trim().max(1000).default("") }).strict())
      .max(12),
  })
  .strict();
const CapsSchema = z.object({ week: z.number().int().min(1).max(50).optional(), month: z.number().int().min(1).max(50).optional(), year: z.number().int().min(1).max(50).optional() }).strict();

function check<T>(schema: z.ZodType<T>, v: unknown): T {
  const r = schema.safeParse(v);
  if (!r.success) {
    const i = r.error.issues[0];
    const where = i?.path.join(".") || t("coreWork.planDataErrInput");
    if (i?.path[0] === "parentId" && Array.isArray((v as { parentId?: unknown })?.parentId)) throw new PlanError("invalid", t("coreWork.planDataErrOneParent"));
    throw new PlanError("invalid", `${where}: ${i?.message ?? t("coreWork.planDataErrFormat")}`);
  }
  return r.data;
}

export interface PlanStoreDeps {
  repo: Repo;
  bus?: EventBus | undefined;
  now?: () => number;
  /** 기록 저장소(운동·가계부·일기 셈) — 늦게 붙는 모듈이 있어 함수로 */
  records?: () => RecordStore | undefined;
  /** 영상 글 편수(U25) */
  countPosts?: () => ((from: string, to: string) => number) | undefined;
  /** 프로젝트 서비스(태그 권함을 넣을 때 projects.updated 를 내려고). 없으면 표에 바로 */
  projects?: () => ProjectsService | undefined;
  /** 세는 법 light 모델(H2-2 — modules/plan.ts 가 열쇠 있을 때만 sdkMeasureModel 을 준다). 없으면 규칙 → check */
  model?: MeasureModel | null;
}

export class PlanStore {
  private readonly repo: Repo;
  private readonly bus: EventBus | undefined;
  private readonly now: () => number;
  private model: MeasureModel | null;
  private readonly d: PlanStoreDeps;

  constructor(d: PlanStoreDeps) {
    this.d = d;
    this.repo = d.repo;
    this.bus = d.bus;
    this.now = d.now ?? Date.now;
    this.model = d.model ?? null;
  }

  private get db() {
    return this.repo.db;
  }

  setModel(m: MeasureModel | null): void {
    this.model = m;
  }

  /** 붙은 세는 법 모델 이름(없으면 null) — 시험·상태 보기용 */
  modelName(): string | null {
    return this.model?.name ?? null;
  }

  today(): string {
    return today(this.now());
  }

  private iso(): string {
    return new Date(this.now()).toISOString();
  }

  private sourceDeps(): SourceDeps {
    return { db: this.db, records: this.d.records?.(), countPosts: this.d.countPosts?.() };
  }

  /** 기록 하나를 그 기간에 센 값(돌아보기 U32 — 「한 것」·위 목표에 닿았나). 셀 수 없으면 null */
  countSource(source: SourceId, period: Period): number | null {
    try {
      return SOURCES[source].count(this.sourceDeps(), period, { source, agg: "count", period: "week", target: 1 });
    } catch {
      return null;
    }
  }

  // ── 상한 ─────────────────────────────

  caps(): Record<Level, number> {
    const out = { ...DEFAULT_CAPS };
    for (const l of LEVELS) {
      const n = Number(this.repo.getKv(capKey(l)));
      if (Number.isInteger(n) && n >= 1) out[l] = n;
    }
    return out;
  }

  setCaps(input: unknown): Record<Level, number> {
    const f = check(CapsSchema, input);
    for (const l of LEVELS) if (f[l] !== undefined) this.repo.setKv(capKey(l), String(f[l]));
    this.repo.audit("me", "plan.caps", "plan", f);
    return this.caps();
  }

  /** 그 층·기간의 목표 수와 상한 넘음(상한보다 많으면 overCap) */
  capState(level: Level, periodStart: string): CapState {
    const cap = this.caps()[level];
    const count = (
      this.db.prepare(`SELECT COUNT(*) AS n FROM goals WHERE level = ? AND period_start = ? AND status IN (${LIVE.map(() => "?").join(", ")})`).get(level, periodStart, ...LIVE) as { n: number }
    ).n;
    return { level, cap, count, overCap: count > cap };
  }

  // ── 목표 ─────────────────────────────

  private row(id: string): Row | undefined {
    return this.db.prepare("SELECT * FROM goals WHERE id = ?").get(id) as Row | undefined;
  }

  private must(id: string): Row {
    const r = this.row(id);
    if (!r) throw new PlanError("not_found", t("coreWork.planDataErrNoGoal", { id }));
    return r;
  }

  /** 진척: 셀 수 있으면 그 목표 기간으로 센 값/목표, 아니면 체크(상태 done) */
  progress(r: Pick<Row, "period_start" | "period_end" | "status"> & { measure: Measure }): Progress {
    const m = r.measure;
    if (isCheck(m)) return { kind: "check", done: r.status === "done" };
    let current: number | null = null;
    try {
      current = SOURCES[m.source].count(this.sourceDeps(), { start: r.period_start, end: r.period_end }, m);
    } catch {
      current = null;
    }
    const direction = m.direction ?? "atLeast";
    const ended = this.today() > r.period_end;
    // 마지막 잰 값(체중 — O-28)은 기간 끝을 기다리지 않는다: 지금 값이 목표 이하면 달성, 넘음(over)은 「아직」일 뿐이다
    const last = m.agg === "last";
    const achieved = current !== null && (direction === "atLeast" ? current >= m.target : (ended || last) && current <= m.target);
    const over = !last && direction === "atMost" && current !== null && current > m.target;
    return { kind: "count", current, target: m.target, direction, achieved, over, text: progressText(m, current) };
  }

  private view(r: Row): Goal {
    let measure: Measure;
    try {
      measure = checkMeasure(JSON.parse(r.measure_json));
    } catch {
      measure = { source: "check" };
    }
    return {
      id: r.id,
      level: r.level,
      periodStart: r.period_start,
      periodEnd: r.period_end,
      text: r.text,
      parentId: r.parent_id,
      measure,
      explain: explain(measure),
      status: r.status,
      doneAt: r.done_at,
      sort: r.sort,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      progress: this.progress({ ...r, measure }),
      source: r.source ?? null,
      fromId: r.from_goal_id ?? null,
      obstacle: this.obstacle(r.id),
    };
  }

  /** 장애물 kv 읽기(깨진 값·빈 값은 null) */
  private obstacle(id: string): Goal["obstacle"] {
    const raw = this.repo.getKv(`plan.goal.obstacle.${id}`);
    if (!raw) return null;
    try {
      const o = JSON.parse(raw) as { if?: unknown; then?: unknown };
      const i = typeof o.if === "string" ? o.if.trim() : "";
      const t = typeof o.then === "string" ? o.then.trim() : "";
      return i || t ? { if: i, then: t } : null;
    } catch {
      return null;
    }
  }

  get(id: string): Goal | null {
    const r = this.row(id);
    return r ? this.view(r) : null;
  }

  /** 목록: 층·그 날이 든 기간·상태로 거른다(날짜를 주면 그 기간, 안 주면 모든 기간) */
  list(o: { level?: Level; date?: string; status?: GoalStatus | "live" | "all" } = {}): Goal[] {
    const where: string[] = [];
    const args: string[] = [];
    if (o.level) {
      where.push("level = ?");
      args.push(o.level);
    }
    if (o.date) {
      if (!isDay(o.date)) throw new PlanError("invalid", t("coreWork.planDataErrDate"));
      where.push("period_start <= ? AND period_end >= ?");
      args.push(o.date, o.date);
    }
    const st = o.status ?? "live";
    if (st === "live") {
      where.push(`status IN (${LIVE.map(() => "?").join(", ")})`);
      args.push(...LIVE);
    } else if (st !== "all") {
      where.push("status = ?");
      args.push(st);
    }
    const rows = this.db.prepare(`SELECT * FROM goals${where.length ? ` WHERE ${where.join(" AND ")}` : ""} ORDER BY period_start, sort, created_at, id`).all(...args) as unknown as Row[];
    return rows.map((r) => this.view(r));
  }

  /** 세는 법 초안(규칙 → 모델 → check) */
  draft(text: string, level?: Level): Promise<Draft> {
    const goalText = String(text ?? "").trim();
    if (!goalText) throw new PlanError("invalid", t("coreWork.planDataErrNoText"));
    return draftMeasure(goalText, { ...(level ? { level } : {}), model: this.model });
  }

  private measureOf(raw: unknown, level: Level): Measure {
    let m: Measure;
    try {
      m = checkMeasure(raw);
    } catch (e) {
      throw new PlanError("invalid", e instanceof MeasureError ? e.message : String(e));
    }
    // 세는 기간 = 목표 층(주 목표는 월~일로 센다)
    return isCheck(m) ? m : { ...m, period: level };
  }

  /** 위 목표 검사: 바로 위 층(주 → 월, 월 → 연)이고 기간이 겹치는 것 하나 */
  private checkParent(level: Level, period: Period, parentId: string | null | undefined, selfId?: string): void {
    if (parentId == null) return;
    const want = PARENT_LEVEL[level];
    if (!want) throw new PlanError("invalid", t("coreWork.planDataErrYearNoParent"));
    const p = this.row(parentId);
    if (!p || p.id === selfId) throw new PlanError("invalid", t("coreWork.planDataErrNoParent", { id: parentId }));
    if (p.level !== want) throw new PlanError("invalid", t("coreWork.planDataErrParentLevel", { level: LEVEL_LABEL[level], want: LEVEL_LABEL[want] }));
    if (!overlaps(period, { start: p.period_start, end: p.period_end })) throw new PlanError("invalid", t("coreWork.planDataErrParentPeriod"));
  }

  /**
   * 만들기. 세는 법을 안 주면 초안(규칙 → 모델 → check)을 그대로 쓴다(화면은 초안을 먼저 확인받고 measure 를 준다 — U36).
   * 층은 준 것 → 문장의 층 말 → 주. 상한을 넘어도 만들고 overCap 으로 알린다.
   */
  async create(
    input: unknown,
    actor = "me",
    o: { source?: GoalSource; fromId?: string } = {},
  ): Promise<{ goal: Goal; cap: CapState; draft: Draft | null; suggested: string[] }> {
    const f = check(CreateSchema, input);
    let draft: Draft | null = null;
    if (f.measure === undefined) draft = await this.draft(f.text, f.level);
    const level: Level = f.level ?? draft?.level ?? "week";
    const period = periodOf(level, f.date ?? this.today());
    const measure = this.measureOf(f.measure === undefined ? draft!.measure : f.measure, level);
    this.checkParent(level, period, f.parentId);
    const id = randomUUID();
    const at = this.iso();
    this.db
      .prepare(
        `INSERT INTO goals (id, level, period_start, period_end, text, parent_id, measure_json, status, sort, created_at, updated_at, source, from_goal_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`,
      )
      .run(id, level, period.start, period.end, f.text, f.parentId ?? null, JSON.stringify(measure), f.sort ?? 0, at, at, o.source ?? null, o.fromId ?? null);
    this.repo.audit(actor, "plan.goal.create", `goal:${id}`, { level, measure: measure.source, parent: !!f.parentId, ...(o.source ? { source: o.source } : {}) });
    const suggested = this.suggestForGoal(id);
    this.bus?.publish("plan.changed", { id, why: "create" });
    return { goal: this.get(id)!, cap: this.capState(level, period.start), draft, suggested };
  }

  /** 고치기(준 칸만). 상태를 done 으로 두면 done_at, 다른 상태면 비움. 문장을 고치면 태그 권함을 다시 본다 */
  update(id: string, patch: unknown, actor = "me"): Goal {
    const f = check(PatchSchema, patch);
    const r = this.must(id);
    const sets: string[] = [];
    const vals: (string | number | null)[] = [];
    const put = (col: string, v: string | number | null) => {
      sets.push(`${col} = ?`);
      vals.push(v);
    };
    if (f.text !== undefined) put("text", f.text);
    if (f.measure !== undefined) put("measure_json", JSON.stringify(this.measureOf(f.measure, r.level)));
    if (f.parentId !== undefined) {
      this.checkParent(r.level, { start: r.period_start, end: r.period_end }, f.parentId, id);
      put("parent_id", f.parentId);
    }
    if (f.status !== undefined && f.status !== r.status) {
      put("status", f.status);
      put("done_at", f.status === "done" ? this.iso() : null);
    }
    if (f.sort !== undefined) put("sort", f.sort);
    if (!sets.length) return this.view(r);
    put("updated_at", this.iso());
    this.db.prepare(`UPDATE goals SET ${sets.join(", ")} WHERE id = ?`).run(...vals, id);
    this.repo.audit(actor, "plan.goal.update", `goal:${id}`, { fields: Object.keys(f).sort(), ...(f.status ? { status: f.status } : {}) });
    if (f.text !== undefined) this.suggestForGoal(id);
    this.bus?.publish("plan.changed", { id, why: "update" });
    return this.get(id)!;
  }

  /** 지우기. 묶인 할 일은 떼고 프로젝트 태그는 지운다(트리거 goals_unlink), 아래 목표의 위 묶음은 비운다(FK SET NULL) */
  remove(id: string, actor = "me"): boolean {
    const n = Number(this.db.prepare("DELETE FROM goals WHERE id = ?").run(id).changes);
    if (n) {
      this.repo.audit(actor, "plan.goal.delete", `goal:${id}`, {});
      this.bus?.publish("plan.changed", { id, why: "delete" });
    }
    return n > 0;
  }

  /** 한 층·한 기간의 목표 묶음(진행 중·끝낸 것)과 상한 */
  private levelBlock(level: Level, day: string): LevelBlock {
    const period = periodOf(level, day);
    const goals = (this.db.prepare("SELECT * FROM goals WHERE level = ? AND period_start = ? AND status IN ('active', 'done') ORDER BY sort, created_at, id").all(level, period.start) as unknown as Row[]).map((r) =>
      this.view(r),
    );
    return { period, goals, ...this.capState(level, period.start) };
  }

  /**
   * 계획 한눈: 그 날(기본 오늘)이 든 주·달·해의 목표와 상한, 인생 층.
   * upcoming.year = 다음 해 목표 묶음 — 그 날이 12월이거나(연말 인터뷰가 다음 해 목표를 만든다 — O-08) 다음 해 목표가 이미 있으면 놓인다(F1-1).
   */
  overview(date?: string): { date: string; levels: Record<Level, LevelBlock>; upcoming: { year?: LevelBlock }; life: LifePlan } {
    const day = date ?? this.today();
    if (!isDay(day)) throw new PlanError("invalid", t("coreWork.planDataErrDate"));
    const levels = {} as Record<Level, LevelBlock>;
    for (const l of LEVELS) levels[l] = this.levelBlock(l, day);
    const upcoming: { year?: LevelBlock } = {};
    const next = this.levelBlock("year", `${Number(day.slice(0, 4)) + 1}-01-01`);
    if (day.slice(5, 7) === "12" || next.goals.length) upcoming.year = next;
    return { date: day, levels, upcoming, life: this.life() };
  }

  /**
   * 진척의 결(D2-2): 그 날이 든 주·달·해(+ 다가오는 해) 목표 가운데 셀 수 있는 것마다 눈금 칸 값.
   * 주 = 요일 7칸, 달 = 주 칸, 해 = 열두 달. 아직 오지 않은 칸은 null. 셀 수 없는 목표(체크)는 넣지 않는다.
   */
  beats(date?: string): { date: string; beats: Record<string, (number | null)[]> } {
    const ov = this.overview(date);
    const now = this.today();
    const out: Record<string, (number | null)[]> = {};
    const blocks = [...LEVELS.map((l) => ov.levels[l]), ...(ov.upcoming.year ? [ov.upcoming.year] : [])];
    for (const b of blocks)
      for (const g of b.goals) {
        const m = g.measure;
        if (isCheck(m)) continue;
        out[g.id] = beatsOf(g.level, { start: g.periodStart, end: g.periodEnd }, now, (p) => {
          try {
            return SOURCES[m.source].count(this.sourceDeps(), p, m);
          } catch {
            return null;
          }
        });
      }
    return { date: ov.date, beats: out };
  }

  /** 할 일 권하기(U21)·브리핑이 쓰는 진행 중 목표 문장 */
  activeGoals(): { id: string; text: string }[] {
    return this.db.prepare("SELECT id, text FROM goals WHERE status = 'active' ORDER BY sort, created_at, id").all() as { id: string; text: string }[];
  }

  // ── 인생 층 ─────────────────────────────

  life(): LifePlan {
    const p = this.db.prepare("SELECT direction_md, updated_at FROM life_plan WHERE id = 1").get() as { direction_md: string; updated_at: string } | undefined;
    const areas = this.db.prepare("SELECT id, name, vision, sort FROM life_areas ORDER BY sort, id").all() as unknown as LifeArea[];
    return { direction: p?.direction_md ?? "", areas, updatedAt: p?.updated_at ?? null };
  }

  /** 인생 층 저장: 방향 문장 + 영역(이름·모습) 전체를 바꾼다. 숫자 칸은 없다 */
  saveLife(input: unknown, actor = "me"): LifePlan {
    const f = check(LifeSchema, input);
    const at = this.iso();
    this.db.exec("BEGIN");
    try {
      this.db.prepare("INSERT INTO life_plan (id, direction_md, updated_at) VALUES (1, ?, ?) ON CONFLICT (id) DO UPDATE SET direction_md = excluded.direction_md, updated_at = excluded.updated_at").run(f.direction, at);
      this.db.exec("DELETE FROM life_areas");
      const ins = this.db.prepare("INSERT INTO life_areas (name, vision, sort) VALUES (?, ?, ?)");
      f.areas.forEach((a, i) => ins.run(a.name, a.vision, i));
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
    this.repo.audit(actor, "plan.life.save", "plan:life", { areas: f.areas.length });
    this.bus?.publish("plan.changed", { why: "life" });
    return this.life();
  }

  // ── 프로젝트 목표 태그 권하기 ─────────────────────────────

  private seen(projectId: string, goalId: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM plan_tag_seen WHERE project_id = ? AND goal_id = ?").get(projectId, goalId);
  }

  /** (프로젝트, 목표) 하나를 권한다: 이미 권했거나 태그가 있으면 안 함. 권했으면 true */
  private suggestPair(projectId: string, goalId: string): boolean {
    if (this.seen(projectId, goalId)) return false;
    if (this.db.prepare("SELECT 1 FROM project_goal_tags WHERE project_id = ? AND goal_id = ?").get(projectId, goalId)) return false;
    const projects = this.d.projects?.();
    let ok: boolean;
    if (projects) ok = projects.suggestGoalTag(projectId, goalId);
    else ok = Number(this.db.prepare("INSERT OR IGNORE INTO project_goal_tags (project_id, goal_id, suggested, created_at) VALUES (?, ?, 1, ?)").run(projectId, goalId, this.iso()).changes) > 0;
    if (ok) this.db.prepare("INSERT OR IGNORE INTO plan_tag_seen (project_id, goal_id, at) VALUES (?, ?, ?)").run(projectId, goalId, this.iso());
    return ok;
  }

  /** 목표 하나 → 낱말이 겹치는 (보관 안 한) 프로젝트마다 권함 태그. 권한 프로젝트 id */
  suggestForGoal(goalId: string): string[] {
    const g = this.row(goalId);
    if (!g || g.status !== "active") return [];
    const projects = (this.db.prepare("SELECT id, name FROM projects WHERE archived_at IS NULL").all() as { id: string; name: string }[]).map((p) => ({ kind: "project" as const, id: p.id, text: p.name }));
    return suggestByWords(g.text, projects)
      .filter((s) => this.suggestPair(s.id, goalId))
      .map((s) => s.id);
  }

  /** 프로젝트 하나 → 낱말이 겹치는 진행 중 목표마다 권함 태그. 권한 목표 id */
  suggestForProject(projectId: string): string[] {
    const p = this.db.prepare("SELECT name, archived_at FROM projects WHERE id = ?").get(projectId) as { name: string; archived_at: string | null } | undefined;
    if (!p || p.archived_at) return [];
    const goals = this.activeGoals().map((g) => ({ kind: "goal" as const, id: g.id, text: g.text }));
    return suggestByWords(p.name, goals)
      .filter((s) => this.suggestPair(projectId, s.id))
      .map((s) => s.id);
  }

  /** 권함 확인(suggested=0). 태그가 없으면 확인한 태그로 넣는다 */
  confirmTag(projectId: string, goalId: string, actor = "me"): void {
    this.must(goalId);
    const projects = this.d.projects?.();
    if (projects) projects.setGoalTag(projectId, goalId, false);
    else {
      if (!this.db.prepare("SELECT 1 FROM projects WHERE id = ?").get(projectId)) throw new PlanError("not_found", t("coreWork.planDataErrNoProject", { id: projectId }));
      this.db
        .prepare("INSERT INTO project_goal_tags (project_id, goal_id, suggested, created_at) VALUES (?, ?, 0, ?) ON CONFLICT (project_id, goal_id) DO UPDATE SET suggested = 0")
        .run(projectId, goalId, this.iso());
    }
    this.db.prepare("INSERT OR IGNORE INTO plan_tag_seen (project_id, goal_id, at) VALUES (?, ?, ?)").run(projectId, goalId, this.iso());
    this.repo.audit(actor, "plan.tag.confirm", `project:${projectId}`, { goal: goalId });
  }

  /** 권함 떼기(다시 권하지 않음) */
  dismissTag(projectId: string, goalId: string, actor = "me"): boolean {
    const n = Number(this.db.prepare("DELETE FROM project_goal_tags WHERE project_id = ? AND goal_id = ? AND suggested = 1").run(projectId, goalId).changes);
    if (n) {
      this.repo.audit(actor, "plan.tag.dismiss", `project:${projectId}`, { goal: goalId });
      this.bus?.publish("projects.updated", { id: projectId, why: "goal_dismissed" });
    }
    return n > 0;
  }

  /** 목표에 붙은 프로젝트(확인·권함) */
  projectsOf(goalId: string): { projectId: string; name: string; suggested: boolean }[] {
    return (
      this.db
        .prepare("SELECT t.project_id, p.name, t.suggested FROM project_goal_tags t JOIN projects p ON p.id = t.project_id WHERE t.goal_id = ? ORDER BY t.suggested, p.name")
        .all(goalId) as { project_id: string; name: string; suggested: number }[]
    ).map((r) => ({ projectId: r.project_id, name: r.name, suggested: r.suggested === 1 }));
  }

  /** 버스: 프로젝트가 생기면(직접 만들기·세션으로 저절로) 그 프로젝트에 목표 태그를 권한다. 떼는 함수 */
  attachBus(bus: EventBus, log?: (m: string) => void): () => void {
    return bus.subscribe((e) => {
      if (e.type !== "projects.updated") return;
      const data = e.data as { id?: unknown; why?: unknown } | null;
      if (typeof data?.id !== "string" || (data.why !== "create" && data.why !== "session" && data.why !== "rename")) return;
      try {
        this.suggestForProject(data.id);
      } catch (err) {
        log?.(`프로젝트 목표 태그 권하기 실패: ${err instanceof Error ? err.message : String(err)}`);
      }
    });
  }
}
