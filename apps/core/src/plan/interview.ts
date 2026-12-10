// 계획 인터뷰(O-26 — U33 를 다시 만듦, docs/decisions.md O-03·O-04·O-08·O-26, docs/ref/plan-interview-research.md).
// 고정 설문을 걷고, 칸(slot)을 채우는 턴 루프로 바꿨다. 판단의 주인은 이 서버다(GPTCoach 단계 판정 체인 자리):
//   1. 사용자 말을 먼저 가른다: answer·partial·dont_know·question_or_meta·correction·off_topic·skip.
//      글 가드(localKind — 「모르겠어요」·질문/메타·나중에)가 잡으면 모델이 answer 라 해도 칸에 쓰지 않는다.
//   2. 칸은 구조화된 갱신(SlotUpdate)으로만 바뀌고, 서버 검사(interview-rules validate*)를 넘어야 쓴다. 정리 문장(statement) + 사용자 원문(quote)을 함께 둔다.
//   3. 깊이 예산: 칸마다 되묻기 2번(1번 구체적 장면 또는 「모르겠어요」면 형식 바꾸기, 2번 앞 답에서 끌어낸 가설 칩) → 그래도 안 되면 보류하고 넘어간다.
//      답이 짧거나 같은 말을 되풀이하면 바로 가설 칩·보류로. 질문/메타는 먼저 답하고 지금 칸을 다시 설명해 다시 묻는다(칸 그대로, 되묻기로 세지 않음).
//   4. 한 메시지 = 반영 한 문장 + 질문 하나(checkReply). 어기면 모델에 한 번 다시 쓰게 하고, 그래도 어기면 대본(scriptTurn).
//   5. 1부(영역·모습·방향) 끝에 요약과 「2부로?」(gate), 2부(올해 목표·세는 법·장애물 if-then) 끝에 초안. 다시 열면 3줄 요약 + 보류 칸부터 할지.
// - 모델(InterviewerModel)은 heavy 등급(opus) 한 턴. 없거나 늦거나 실패하면 대본 길(질문이 늘 나오고, 답이 아닌 말은 절대 쓰지 않음).
// - 상태는 kv `plan.interview.<threadId>`(JSON v2 — v1 은 읽지 않는다), 묻고 답한 글은 그 대화(thread)의 메시지로도 남는다.
// - 결과는 초안으로만 보여 주고, 사용자가 확정해야 life_plan·life_areas·goals 에 쓴다(O-03). 장애물은 kv `plan.goal.obstacle.<goalId>`.
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Repo } from "../db/repo.ts";
import {
  AREA_CHOICES,
  checkReply,
  coreLen,
  exceedsUser,
  GOAL_SOFT_CAP,
  isDoneText,
  isFinishWord,
  isMetaText,
  isNoneText,
  isYesText,
  localKind,
  NO_OBSTACLE,
  META_BUDGET,
  OBSTACLE_LIMIT,
  parseAreaNames,
  PROBE_BUDGET,
  scriptTurn,
  splitGoalLines,
  splitIfThen,
  squash,
  validateDirection,
  validateGoal,
  validateObstaclePart,
  validateVision,
  WRITING_KINDS,
  yesNoGate,
  type Choice,
  type Reply,
  type ScriptContext,
  type SlotInfo,
  type TurnKind,
  type TurnMode,
  withValueDescription,
} from "./interview-rules.ts";
import { parseOutput, type BranchName, type InterviewerInput, type InterviewerModel, type InterviewerOutput, type SlotUpdate, type TurnNext } from "./interview-model.ts";
import { checkMeasure, explain, isCheck, MeasureError, type Measure } from "./measure.ts";
import { periodOf, today } from "./period.ts";
import { PlanError, type CapState, type Goal, type LifePlan, type PlanStore } from "./store.ts";

export { AREA_CHOICES } from "./interview-rules.ts";
export type { InterviewerModel } from "./interview-model.ts";

export type InterviewScope = "all" | "life" | "year";
export const INTERVIEW_SCOPES: InterviewScope[] = ["all", "life", "year"];
export type InterviewStep = "areas" | "vision" | "direction" | "gate" | "goals" | "measures" | "obstacles" | "draft" | "confirmed";
export type SlotStatus = "open" | "set" | "held";

const MAX_AREAS = 12;
const MAX_GOALS = 20;
const kvKey = (threadId: string) => `plan.interview.${threadId}`;
const LATEST_KEY = "plan.interview.latest";
export const obstacleKey = (goalId: string) => `plan.goal.obstacle.${goalId}`;

// ── 모양 ─────────────────────────────

export interface Obstacle {
  if: string;
  then: string;
}

export interface InterviewQuestion {
  /** 답할 때 돌려주면 다른 질문에 답이 붙는 것을 막는다 */
  id: string;
  step: Exclude<InterviewStep, "draft" | "confirmed">;
  /** 칸 키(areas · vision:<영역> · direction · gate · goals · measures · obstacle:<목표 id>) */
  slot: string;
  mode: TurnMode;
  /** 반영 한 문장(질문/메타 때는 답) — 없을 수 있음 */
  lead: string | null;
  /** 질문 하나 */
  text: string;
  /** 보기(AskUserQuestion 꼴 label+description) — 「잘 모르겠어요」·「나중에」는 화면이 늘 붙인다 */
  choices: Choice[];
  /** 여럿 고르기(영역) */
  multi: boolean;
  /** 미리 골라 둔 보기(지난번 영역) */
  preset: string[];
  /** 누가 썼나: model · script(대본) */
  by: "model" | "script";
  /** 단계 끝 요약 줄(gate) */
  summary: string[] | null;
  area?: string;
  /** 세는 법 확인: 목표마다 세는 법 한 줄 */
  goals?: { id: string; text: string; explain: string }[];
}

export interface DraftArea {
  name: string;
  vision: string;
  quote: string;
  status: SlotStatus;
}

export interface DraftGoal {
  id: string;
  text: string;
  quote: string;
  measure: Measure;
  explain: string;
  /** 올해 권장 상한을 넘는 자리 */
  overCap: boolean;
  obstacle: Obstacle | null;
}

export interface InterviewDraft {
  year: number;
  scope: InterviewScope;
  /** 인생 층(scope year 면 지금 저장된 것을 보여 주기만). 숫자 칸 없음 */
  direction: string;
  directionQuote: string;
  directionStatus: SlotStatus;
  areas: DraftArea[];
  yearGoals: DraftGoal[];
  cap: CapState;
  overCap: boolean;
  /** 보류한 칸(초안의 빈칸) */
  held: { key: string; label: string }[];
}

export interface InterviewStepDot {
  key: string;
  label: string;
  phase: 1 | 2;
  status: SlotStatus;
  current: boolean;
}

export interface InterviewView {
  threadId: string;
  scope: InterviewScope;
  year: number;
  step: InterviewStep;
  phase: 1 | 2;
  question: InterviewQuestion | null;
  /** 실시간 초안(칸이 채워지는 대로) — 확정 전까지 아무 데도 쓰지 않음 */
  draft: InterviewDraft;
  steps: InterviewStepDot[];
  /** 다시 열 때 보여 줄 세 줄 */
  recap: string[];
  /** 「오늘은 여기까지」로 쉬는 중 */
  paused: boolean;
  /** 방금 사용자 말의 종류(화면이 「칸은 그대로예요」 같은 표시에) */
  lastKind: TurnKind | null;
  progress: { done: number; total: number };
  startedAt: string;
  updatedAt: string;
  confirmedAt: string | null;
}

interface Said {
  statement: string;
  quote: string;
  by: "model" | "script" | "edit";
}

interface GoalItem {
  id: string;
  text: string;
  quote: string;
  measure: Measure;
  obstacle: Obstacle | null;
}

interface SlotState {
  status: SlotStatus;
  probes: number;
  metas: number;
  last: string;
}

/** 한 턴 쓰기 표시: 누가 정리했나 · 목표 「이제 됐어요」 · 마지막 검사 실패 까닭 */
interface WriteCtx {
  by: Said["by"];
  goalsDone: boolean;
  why: string | null;
}

interface TurnState {
  id: string;
  target: string;
  mode: TurnMode;
  lead: string | null;
  question: string;
  choices: Choice[];
  multi: boolean;
  preset: string[];
  by: "model" | "script";
  summary: string[] | null;
}

/** 모델 없이 받은 글: 칸에 쓰기 전에 「이렇게 적어 둘까요?」로 묻고, 그대로 적기를 고르면 쓴다(O-26 보강) */
interface Pending {
  updates: SlotUpdate[];
  text: string;
  /** 묻기 전 질문 꼴(다시 말하기·다른 말이면 이 꼴로 돌아간다) */
  mode: TurnMode;
}

interface State {
  v: 2;
  threadId: string;
  scope: InterviewScope;
  year: number;
  step: InterviewStep;
  areas: string[];
  visions: Record<string, Said>;
  direction: Said | null;
  goals: GoalItem[];
  slots: Record<string, SlotState>;
  turn: TurnState | null;
  pending?: Pending | null;
  paused: boolean;
  lastKind: TurnKind | null;
  answered: number;
  startedAt: string;
  updatedAt: string;
  confirmedAt: string | null;
}

const AreaSchema = z.object({ name: z.string().trim().min(1, "영역 이름이 없어요").max(40), vision: z.string().trim().max(1000).default("") }).strict();
const ObstacleSchema = z.object({ if: z.string().trim().max(300), then: z.string().trim().max(300) }).strict();
const DraftGoalInput = z.object({ text: z.string().trim().min(1, "목표 문장이 없어요").max(300), measure: z.unknown().optional(), obstacle: ObstacleSchema.nullable().optional() }).strict();
/** 초안 고치기: 준 칸만 통째로 바꾼다. 인생 층에 숫자 칸(target 등)은 strict 로 거절 */
const DraftPatchSchema = z
  .object({
    direction: z.string().trim().max(2000).optional(),
    areas: z.array(AreaSchema).max(MAX_AREAS).optional(),
    yearGoals: z.array(DraftGoalInput).max(MAX_GOALS).optional(),
  })
  .strict();
const StartSchema = z
  .object({
    threadId: z.string().trim().min(1).max(100).optional(),
    scope: z.enum(INTERVIEW_SCOPES as [InterviewScope, ...InterviewScope[]]).optional(),
    year: z.number().int().optional(),
  })
  .strict();
const AnswerSchema = z.object({
  answer: z.union([z.string().max(4000), z.array(z.string().max(200)).max(MAX_AREAS)]),
  intent: z.enum(["choice", "dont_know", "skip"]).optional(),
  questionId: z.string().max(200).optional(),
});

function check<T>(schema: z.ZodType<T>, v: unknown): T {
  const r = schema.safeParse(v);
  if (!r.success) {
    const i = r.error.issues[0];
    throw new PlanError("invalid", `${i?.path.join(".") || "입력"}: ${i?.message ?? "형식이 맞지 않아요"}`);
  }
  return r.data;
}

export class InterviewError extends Error {
  readonly code: "conflict" | "busy";
  constructor(code: InterviewError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

const LIFE_KEYS = (k: string) => k === "areas" || k === "direction" || k.startsWith("vision:");
const phaseOfKey = (k: string): 1 | 2 => (LIFE_KEYS(k) || k === "gate" ? 1 : 2);
function stepOfKey(k: string): Exclude<InterviewStep, "draft" | "confirmed"> {
  if (k.startsWith("vision:")) return "vision";
  if (k.startsWith("obstacle:")) return "obstacles";
  return k as Exclude<InterviewStep, "draft" | "confirmed">;
}

export interface PlanInterviewDeps {
  repo: Repo;
  plan: PlanStore;
  model?: InterviewerModel | null;
  now?: () => number;
  /** 모델 한 턴 기다림 상한(넘으면 대본) */
  turnTimeoutMs?: number;
  log?: (m: string) => void;
}

export class PlanInterview {
  private readonly repo: Repo;
  private readonly plan: PlanStore;
  private model: InterviewerModel | null;
  private readonly now: () => number;
  private readonly turnTimeoutMs: number;
  private readonly log: (m: string) => void;
  private readonly busy = new Set<string>();

  constructor(d: PlanInterviewDeps) {
    this.repo = d.repo;
    this.plan = d.plan;
    this.model = d.model ?? null;
    this.now = d.now ?? Date.now;
    this.turnTimeoutMs = d.turnTimeoutMs ?? 45_000;
    this.log = d.log ?? (() => {});
  }

  setModel(m: InterviewerModel | null): void {
    this.model = m;
  }

  private iso(): string {
    return new Date(this.now()).toISOString();
  }

  /** 기본 해: 오늘(KST)의 해, 12월이면 다음 해(O-08 「2027 계획」) */
  defaultYear(): number {
    const d = today(this.now());
    const y = Number(d.slice(0, 4));
    return d.slice(5, 7) === "12" ? y + 1 : y;
  }

  // ── 상태 ─────────────────────────────

  private load(threadId: string): State | null {
    const raw = this.repo.getKv(kvKey(threadId));
    if (!raw) return null;
    try {
      const s = JSON.parse(raw) as State;
      return s && s.v === 2 && s.threadId === threadId ? s : null;
    } catch {
      return null;
    }
  }

  private save(s: State): void {
    s.updatedAt = this.iso();
    this.repo.setKv(kvKey(s.threadId), JSON.stringify(s));
  }

  private must(threadId: string): State {
    const s = this.load(threadId);
    if (!s) throw new PlanError("not_found", `인터뷰가 없는 대화: ${threadId}`);
    return s;
  }

  private say(threadId: string, role: "user" | "assistant", content: string, meta: Record<string, unknown>): void {
    if (!content.trim()) return;
    this.repo.addMessage({ threadId, role, content, status: "complete", model: null, meta: { interview: meta } });
  }

  // ── 칸 ─────────────────────────────

  private slot(s: State, key: string): SlotState {
    return (s.slots[key] ??= { status: "open", probes: 0, metas: 0, last: "" });
  }

  private status(s: State, key: string): SlotStatus {
    return s.slots[key]?.status ?? "open";
  }

  /** 칸 차례. 장애물은 앞 목표 OBSTACLE_LIMIT 개만 */
  private order(s: State): string[] {
    const out: string[] = [];
    if (s.scope !== "year") out.push("areas", ...s.areas.map((a) => `vision:${a}`), "direction");
    if (s.scope === "all") out.push("gate");
    if (s.scope !== "life") {
      out.push("goals");
      if (s.goals.length) out.push("measures", ...s.goals.slice(0, OBSTACLE_LIMIT).map((g) => `obstacle:${g.id}`));
    }
    return out;
  }

  private nextOpen(s: State): string | null {
    return this.order(s).find((k) => this.status(s, k) === "open") ?? null;
  }

  private goalOf(s: State, key: string): GoalItem | undefined {
    const id = key.replace(/^(obstacle|measure|goal):/, "");
    return s.goals.find((g) => g.id === id);
  }

  private info(s: State, key: string): SlotInfo {
    const y = s.year;
    if (key === "areas") return { key, label: "영역", explain: "인생에서 함께 살펴볼 영역을 고르는 차례예요." };
    if (key.startsWith("vision:")) {
      const area = key.slice(7);
      return { key, label: `${area}의 모습`, explain: `${area}에서 몇 년 뒤 되고 싶은 모습을 여쭙고 있어요.`, area };
    }
    if (key === "direction") return { key, label: "방향", explain: "앞에 적은 모습들을 한두 문장으로 묶은 삶의 방향을 여쭙고 있어요." };
    if (key === "gate") return { key, label: "1부 정리", explain: "1부를 마치고 2부로 넘어갈지 여쭙고 있어요." };
    if (key === "goals") return { key, label: `${y}년 목표`, explain: `${y}년 안에 이루고 싶은 목표를 여쭙고 있어요.` };
    if (key === "measures") return { key, label: "세는 법", explain: "목표마다 진척을 어떻게 셀지 확인하는 차례예요." };
    const g = this.goalOf(s, key);
    return { key, label: `장애물 — ${g?.text ?? ""}`, explain: `「${g?.text ?? ""}」을 가로막을 만한 것과 그때 할 일을 여쭙고 있어요.`, goal: g?.text ?? "" };
  }

  private saved(s: State): ScriptContext["saved"] {
    const life = this.plan.life();
    return {
      direction: life.direction,
      areas: life.areas.map((a) => ({ name: a.name, vision: a.vision })),
      yearGoals: this.existingYearGoals(s.year).map((g) => g.text),
    };
  }

  private ctx(s: State, first = false): ScriptContext {
    return {
      year: s.year,
      visions: s.areas.map((a) => ({ area: a, statement: s.visions[a]?.statement ?? "" })),
      saved: this.saved(s),
      goals: s.goals.map((g) => g.text),
      heldInPhase1: this.order(s).filter((k) => phaseOfKey(k) === 1 && this.status(s, k) === "held").length,
      first,
    };
  }

  /** 칸에 내용이 있나(되묻다 모르겠다 해도 앞 답을 버리지 않게) */
  private hasContent(s: State, key: string): boolean {
    if (key === "areas") return s.areas.length > 0;
    if (key.startsWith("vision:")) return !!s.visions[key.slice(7)]?.statement;
    if (key === "direction") return !!s.direction?.statement;
    if (key === "goals") return s.goals.length > 0;
    if (key === "measures") return true;
    if (key.startsWith("obstacle:")) return !!this.goalOf(s, key)?.obstacle?.if;
    return false;
  }

  /** 영역이 바뀌면 사라진 영역의 모습·칸을 지운다 */
  private setAreas(s: State, names: string[]): void {
    s.areas = names.slice(0, MAX_AREAS);
    for (const k of Object.keys(s.visions)) if (!s.areas.includes(k)) delete s.visions[k];
    for (const k of Object.keys(s.slots)) if (k.startsWith("vision:") && !s.areas.includes(k.slice(7))) delete s.slots[k];
  }

  /**
   * 칸 갱신 하나 적용(검사를 넘을 때만). 지금 칸이면 "target", 앞 칸 고치기면 "other", 못 쓰면 null.
   * answer·partial 은 지금 칸(세는 법 단계는 measure:<id>)만, correction 은 이미 지나온 칸도.
   */
  private async applyUpdate(s: State, u: SlotUpdate, current: string, kind: TurnKind, userText: string, w: WriteCtx, dry = false): Promise<"target" | "other" | null> {
    const k = squash(u.slot ?? "");
    const isTarget = k === current || (current === "measures" && k.startsWith("measure:")) || (current === "goals" && k.startsWith("goal:"));
    if (!isTarget) {
      if (kind !== "correction") return null;
      // 고치기는 이미 지나온 칸만(아직 안 온 칸을 미리 채우지 않음)
      const known = this.order(s).includes(k) || k.startsWith("goal:") || k.startsWith("measure:");
      if (!known) return null;
    }
    const quote = squash(u.quote ?? "").slice(0, 1000) || squash(userText).slice(0, 1000);
    const hit = isTarget ? ("target" as const) : ("other" as const);
    /** 모델 정리 문장이 사용자 말을 넘으면(빈도·정도·숫자를 보탬) 쓰지 않는다 */
    const beyond = (t: string | undefined): string | null => (w.by === "model" && t ? exceedsUser(t, `${userText} ${quote}`, s.year) : null);
    const measureOf = (t: string): Promise<Measure> => (dry ? Promise.resolve({ source: "check" } as Measure) : this.yearDraft(t));
    if (k === "areas") {
      const names = parseAreaNames(u.names?.length ? u.names : (u.statement ?? ""), MAX_AREAS);
      if (!names.length) return null;
      this.setAreas(s, names);
      return hit;
    }
    if (k.startsWith("vision:")) {
      const area = k.slice(7);
      if (!s.areas.includes(area)) return null;
      const v = validateVision(u.statement, area);
      if (!v.ok) return ((w.why = v.why), null);
      const over = beyond(v.value);
      if (over) return ((w.why = over), null);
      s.visions[area] = { statement: v.value, quote, by: w.by };
      if (!isTarget) this.slot(s, k).status = "set";
      return hit;
    }
    if (k === "direction") {
      const v = validateDirection(u.statement, s.areas);
      if (!v.ok) return ((w.why = v.why), null);
      const over = beyond(v.value);
      if (over) return ((w.why = over), null);
      s.direction = { statement: v.value, quote, by: w.by };
      if (!isTarget) this.slot(s, k).status = "set";
      return hit;
    }
    if (k === "goals") {
      let added = 0;
      for (const g of u.goals ?? []) {
        const v = validateGoal(g.text, s.year, s.areas);
        if (!v.ok) {
          w.why = v.why;
          continue;
        }
        const over = w.by === "model" ? exceedsUser(v.value, `${userText} ${g.quote ?? ""} ${quote}`, s.year) : null;
        if (over) {
          w.why = over;
          continue;
        }
        if (s.goals.some((x) => x.text === v.value) || s.goals.length >= MAX_GOALS) continue;
        s.goals.push({ id: randomUUID().slice(0, 8), text: v.value, quote: squash(g.quote ?? "").slice(0, 1000) || quote, measure: await measureOf(v.value), obstacle: null });
        added++;
      }
      if (u.done && s.goals.length) w.goalsDone = true;
      return added || (u.done && s.goals.length) ? hit : null;
    }
    if (k.startsWith("goal:") || k.startsWith("measure:")) {
      const g = this.goalOf(s, k);
      if (!g) return null;
      if (k.startsWith("measure:") && u.check) {
        g.measure = { source: "check" };
        return hit;
      }
      const v = validateGoal(u.text ?? u.statement, s.year, s.areas);
      if (!v.ok) return ((w.why = v.why), null);
      g.text = v.value;
      g.measure = await measureOf(v.value);
      return hit;
    }
    if (k.startsWith("obstacle:")) {
      const g = this.goalOf(s, k);
      if (!g) return null;
      const ifPart = u.if !== undefined ? validateObstaclePart(u.if) : null;
      const thenPart = u.then !== undefined && u.then.trim() ? validateObstaclePart(u.then) : null;
      const nextIf = ifPart?.ok ? ifPart.value : (g.obstacle?.if ?? "");
      const nextThen = thenPart?.ok ? thenPart.value : (g.obstacle?.then ?? "");
      if (!nextIf || (!ifPart?.ok && !thenPart?.ok)) return null;
      g.obstacle = { if: nextIf, then: nextThen };
      return hit;
    }
    return null;
  }

  /** 모델이 없을 때 글에서 바로 뽑는 갱신(검사는 applyUpdate 가 똑같이 한다) */
  private scriptUpdates(s: State, key: string, text: string, raw: unknown, mode: TurnMode): SlotUpdate[] {
    if (key === "areas") return [{ slot: "areas", names: parseAreaNames(raw, MAX_AREAS) }];
    if (key.startsWith("vision:") || key === "direction") return [{ slot: key, statement: text, quote: text }];
    if (key === "goals") {
      if (mode === "more" && isDoneText(text)) return [{ slot: "goals", done: true }];
      return [{ slot: "goals", goals: splitGoalLines(raw).map((t) => ({ text: t, quote: t })) }];
    }
    if (key.startsWith("obstacle:")) {
      const g = this.goalOf(s, key);
      if (mode === "plan" || (g?.obstacle?.if && !g.obstacle.then)) return [{ slot: key, then: text }];
      const p = splitIfThen(text);
      return [{ slot: key, if: p.if, ...(p.then ? { then: p.then } : {}) }];
    }
    return [];
  }

  /** 쓰지 않고 검사만: 지금 칸에 들어갈 수 있으면 null, 아니면 까닭 */
  private async dryRun(s: State, ups: SlotUpdate[], key: string, text: string): Promise<string | null> {
    const c = structuredClone(s);
    const w: WriteCtx = { by: "script", goalsDone: false, why: null };
    let hit = false;
    for (const u of ups) if ((await this.applyUpdate(c, u, key, "answer", text, w, true)) === "target") hit = true;
    return hit ? null : (w.why ?? "칸에 넣을 말이 없어요");
  }

  /** 「이렇게 적어 둘까요?」에 보일 글(검사를 넘는 것만) */
  private preview(s: State, key: string, ups: SlotUpdate[]): string {
    const u = ups[0];
    if (!u) return "";
    if (key === "areas") return parseAreaNames(u.names?.length ? u.names : (u.statement ?? ""), MAX_AREAS).join(", ");
    if (key === "goals") return (u.goals ?? []).map((g) => squash(g.text)).filter((t) => validateGoal(t, s.year, s.areas).ok).join(" · ");
    if (key.startsWith("obstacle:")) {
      const g = this.goalOf(s, key);
      const ifPart = squash(u.if ?? g?.obstacle?.if ?? "");
      const thenPart = squash(u.then ?? "");
      return thenPart ? `${ifPart} → ${thenPart}` : ifPart;
    }
    return squash(u.statement ?? "");
  }

  private confirmReply(s: State, key: string, ups: SlotUpdate[]): Reply {
    const prev = this.preview(s, key, ups);
    const short = prev.length > 140 ? `${prev.slice(0, 139)}…` : prev;
    return {
      lead: `${key.startsWith("obstacle:") ? "장애물" : this.info(s, key).label} — 「${short.replace(/[?？]/g, "")}」`,
      question: "이렇게 적어 둘까요?",
      target: key,
      choices: [
        { label: "그대로 적기", description: "들은 말 그대로 초안에 적어요" },
        { label: "다시 말하기", description: "이 질문에 다시 답해요" },
      ],
    };
  }

  // ── 모델 ─────────────────────────────

  private history(threadId: string): InterviewerInput["history"] {
    return this.repo
      .listMessages(threadId)
      .filter((m) => m.role === "user" || m.role === "assistant")
      .slice(-14)
      .map((m) => ({ role: m.role as "user" | "assistant", text: m.content.slice(0, 500) }));
  }

  private next(s: State, key: string, mode: TurnMode): TurnNext {
    const i = this.info(s, key);
    return { key, label: i.label, mode, explain: i.explain };
  }

  private modelInput(s: State, task: InterviewerInput["task"], text: string, extra: Pick<InterviewerInput, "branches" | "decided">): InterviewerInput {
    const t = s.turn!;
    const st = this.slot(s, t.target);
    return {
      task,
      year: s.year,
      today: today(this.now()),
      scope: s.scope,
      target: { ...this.info(s, t.target), mode: t.mode, lastQuestion: [t.lead, t.question].filter(Boolean).join(" "), probes: st.probes },
      user: text,
      ...extra,
      slots: {
        areas: s.areas,
        visions: s.areas.map((a) => ({ area: a, statement: s.visions[a]?.statement ?? "", status: this.status(s, `vision:${a}`) })),
        direction: { statement: s.direction?.statement ?? "", status: this.status(s, "direction") },
        goals: s.goals.map((g) => ({ id: g.id, text: g.text, explain: explain(g.measure), obstacle: g.obstacle ? `${g.obstacle.if} → ${g.obstacle.then}` : null })),
        held: this.order(s).filter((k) => this.status(s, k) === "held").map((k) => this.info(s, k).label),
      },
      saved: this.saved(s),
      history: this.history(s.threadId),
    };
  }

  private async callModel(input: InterviewerInput): Promise<InterviewerOutput | null> {
    const m = this.model;
    if (!m) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const raw = await Promise.race([
        m.turn(input),
        new Promise<null>((res) => {
          timer = setTimeout(() => res(null), this.turnTimeoutMs);
        }),
      ]);
      if (raw === null) {
        this.log(`계획 인터뷰 모델 시간 초과(${this.turnTimeoutMs}ms) — 대본으로`);
        return null;
      }
      const out = parseOutput(raw);
      if (!out) this.log("계획 인터뷰 모델 답 모양이 틀림 — 대본으로");
      return out;
    } catch (e) {
      this.log(`계획 인터뷰 모델 실패(대본으로): ${e instanceof Error ? e.message : String(e)}`);
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  // ── 차례 정하기 ─────────────────────────────

  /** 이 칸을 다시 묻지 않고 넘길 때: 내용이 있으면 set, 없으면 held */
  private close(s: State, key: string): void {
    this.slot(s, key).status = this.hasContent(s, key) ? "set" : "held";
  }

  /** 칸을 못 채운 말 뒤의 다음 꼴(되묻기 예산). null 이면 넘어감 */
  private probeMode(s: State, key: string, kind: TurnKind, text: string): TurnMode | null {
    const st = this.slot(s, key);
    if (this.hasContent(s, key)) return null;
    const repeat = !!st.last && squash(st.last) === squash(text);
    const short = coreLen(text) <= 3 && kind !== "dont_know";
    // 짧은 답·되풀이 = 되묻기를 멈출 신호: 칩을 아직 안 보였으면 바로 칩, 보였으면 보류
    if (repeat || short) st.probes = st.probes < PROBE_BUDGET ? PROBE_BUDGET : PROBE_BUDGET + 1;
    else st.probes++;
    if (st.probes > PROBE_BUDGET) return null;
    if (st.probes === PROBE_BUDGET) return "hypotheses";
    return kind === "dont_know" ? "reframe" : "scene";
  }

  /** 다음 칸(또는 초안)으로: 새 칸은 ask, 목표 칸이 이어지면 more */
  private advance(s: State): { key: string; mode: TurnMode } | null {
    const k = this.nextOpen(s);
    if (!k) return null;
    if (k === "gate") return { key: k, mode: "gate" };
    if (k === "goals" && s.goals.length) return { key: k, mode: "more" };
    const g = k.startsWith("obstacle:") ? this.goalOf(s, k) : undefined;
    if (g?.obstacle?.if && !g.obstacle.then) return { key: k, mode: "plan" };
    return { key: k, mode: "ask" };
  }

  // ── 질문 내기 ─────────────────────────────

  private decorate(s: State, key: string, mode: TurnMode, r: Reply): { choices: Choice[]; multi: boolean; preset: string[] } {
    let choices = r.choices.slice(0, 4);
    let multi = false;
    let preset: string[] = [];
    if (mode === "confirm" || key === "gate") return { choices, multi, preset };
    // 칸에 적히는 보기(모습·방향·목표·장애물): 설명 = 고르면 적히는 글, 적힐 글이 그 칸 검사를 못 넘거나 기계 낱말(done·next)이면 뺀다
    if (key.startsWith("vision:") || key === "direction" || key === "goals" || key.startsWith("obstacle:")) {
      const ok = (t: string): boolean => {
        if (/^[a-z_]+$/i.test(t)) return false;
        if (key === "goals" && isDoneText(t)) return true;
        if (key.startsWith("vision:")) return validateVision(t, key.slice(7)).ok;
        if (key === "direction") return validateDirection(t, s.areas).ok;
        if (key === "goals") return validateGoal(t, s.year, s.areas).ok;
        return validateObstaclePart(t).ok;
      };
      choices = choices.filter((c) => ok(c.value ?? c.label)).map(withValueDescription);
    }
    if (key === "areas") {
      const saved = this.plan.life().areas.map((a) => a.name);
      const extra = [...saved, ...s.areas].filter((a, i, all) => !(AREA_CHOICES as readonly string[]).includes(a) && all.indexOf(a) === i);
      choices = [...AREA_CHOICES, ...extra].map((a) => ({ label: a }));
      multi = true;
      preset = s.areas.length ? [...s.areas] : saved;
    } else if (key === "measures") {
      if (!choices.some((c) => (c.value ?? c.label) === "이대로 좋아요")) choices = [{ label: "이대로 좋아요", value: "이대로 좋아요" }, ...choices].slice(0, 4);
    } else if (key === "goals" && mode === "more") {
      // 끝내기 보기는 앱 것 하나만(모델의 「이제 됐어요」「이걸로 충분해요」는 뺀다)
      choices = choices.filter((c) => !isFinishWord(c.value ?? c.label) && !isFinishWord(c.label)).slice(0, 3);
      choices = [...choices, { label: "이 정도면 돼요", value: "이 정도면 돼요" }];
    }
    return { choices, multi, preset };
  }

  /** 다음 질문을 정해 상태에 두고 대화에 남긴다. reply 가 없거나 규칙을 어기면 대본 */
  private ask(s: State, key: string, mode: TurnMode, reply: Reply | null, by: "model" | "script", lastText = "", first = false): void {
    let r = reply;
    let who = by;
    const again = s.turn?.target === key;
    if (!r || r.target !== key || (by === "model" && checkReply(r, mode, LIFE_KEYS(key)))) {
      if (r) this.log(`계획 인터뷰 말 규칙 어김(${r.target !== key ? `차례 ${r.target}≠${key}` : checkReply(r, mode, LIFE_KEYS(key))}) — 대본으로`);
      // gate 대본은 「다시 보일 때」만 사용자 말을 본다(처음 gate 에 들어올 때 앞 칸 답을 gate 에 대한 말로 읽지 않게)
      r = scriptTurn(this.info(s, key), mode, this.ctx(s, first), key === "gate" && !again ? "" : lastText);
      who = "script";
    }
    const d = this.decorate(s, key, mode, r);
    const summary = key === "gate" ? this.summaryLines(s, 1) : null;
    s.turn = { id: `${key}#${s.answered}`, target: key, mode, lead: r.lead, question: squash(r.question), choices: d.choices, multi: d.multi, preset: d.preset, by: who, summary };
    s.step = stepOfKey(key);
    if (summary && !again) this.say(s.threadId, "assistant", `여기까지 정리했어요.\n${summary.join("\n")}`, { slot: key, kind: "summary" });
    this.say(s.threadId, "assistant", [r.lead, r.question].filter(Boolean).join("\n"), { slot: key, mode, by: who, questionId: s.turn.id });
  }

  // ── 바깥 ─────────────────────────────

  get(threadId: string): InterviewView | null {
    const s = this.load(threadId);
    return s ? this.view(s) : null;
  }

  /** 마지막으로 시작한 인터뷰(확정하지 않은 것만) — 화면의 「이어 하기」 */
  latest(): InterviewView | null {
    const id = this.repo.getKv(LATEST_KEY);
    const s = id ? this.load(id) : null;
    return s && !s.confirmedAt ? this.view(s) : null;
  }

  /** 시작(threadId 에 인터뷰가 있으면 이어 간다 — 새 메시지 없음). 첫 질문은 대본(빠르게) */
  async start(input: unknown = {}): Promise<{ resumed: boolean; interview: InterviewView }> {
    const f = check(StartSchema, input ?? {});
    if (f.threadId) {
      const old = this.load(f.threadId);
      if (old) return { resumed: true, interview: this.view(old) };
      if (!this.repo.getThread(f.threadId)) throw new PlanError("not_found", `없는 대화: ${f.threadId}`);
    }
    const year = f.year ?? this.defaultYear();
    const thisYear = Number(today(this.now()).slice(0, 4));
    if (year !== thisYear && year !== thisYear + 1) throw new PlanError("invalid", `해는 ${thisYear} 또는 ${thisYear + 1} 만`);
    const scope = f.scope ?? "all";
    const threadId = f.threadId ?? this.repo.createThread(scope === "year" ? `${year}년 계획 인터뷰` : "계획 인터뷰").id;
    const at = this.iso();
    const s: State = {
      v: 2,
      threadId,
      scope,
      year,
      step: scope === "year" ? "goals" : "areas",
      areas: [],
      visions: {},
      direction: null,
      goals: [],
      slots: {},
      turn: null,
      paused: false,
      lastKind: null,
      answered: 0,
      startedAt: at,
      updatedAt: at,
      confirmedAt: null,
    };
    const first = this.nextOpen(s)!;
    this.ask(s, first, "ask", null, "script", "", true);
    this.save(s);
    this.repo.setKv(LATEST_KEY, threadId);
    this.repo.audit("me", "plan.interview.start", `thread:${threadId}`, { scope, year });
    return { resumed: false, interview: this.view(s) };
  }

  private async locked<T>(threadId: string, f: () => Promise<T>): Promise<T> {
    if (this.busy.has(threadId)) throw new InterviewError("busy", "앞 답을 아직 처리하고 있어요");
    this.busy.add(threadId);
    try {
      return await f();
    } finally {
      this.busy.delete(threadId);
    }
  }

  /**
   * 사용자 말 한 번 → 가르기 → (답이면) 칸 쓰기 → 다음 질문(또는 초안).
   * intent: choice(보기를 고름 — 답으로 본다) · dont_know(「잘 모르겠어요」 낱말) · skip(「나중에」 낱말).
   */
  answer(threadId: string, input: unknown): Promise<InterviewView> {
    return this.locked(threadId, async () => {
      const s = this.must(threadId);
      if (s.step === "draft" || s.step === "confirmed" || !s.turn) throw new InterviewError("conflict", s.step === "confirmed" ? "이미 확정한 인터뷰예요" : "질문이 끝났어요 — 초안을 고치거나 확정해 주세요");
      const f = check(AnswerSchema, input);
      const t = s.turn;
      if (f.questionId !== undefined && f.questionId !== t.id) throw new InterviewError("conflict", "다른 질문에 대한 답이에요 — 지금 질문을 다시 불러 주세요");
      const raw = f.answer;
      const text = squash(Array.isArray(raw) ? raw.join(", ") : raw);
      if (!text) throw new PlanError("invalid", "answer: 답이 비었어요");
      const key = t.target;
      s.answered++;
      // 보기 고르기(choice)는 지금 차례의 보기일 때만 믿는다 — 아니면 글로 본다(「그대로 적기」가 모습 칸에 적힌 일 — 검토 2026-12-10)
      if (f.intent === "choice" && !t.multi) {
        const own = t.choices.some((c) => squash(c.value ?? c.label) === text || squash(c.label) === text);
        if (!own) delete f.intent;
      }

      // 1부 끝(gate): 정해진 보기 — 명시적인 예·보기 고르기만 2부로, 그 밖은 같은 보기를 다시
      if (key === "gate") {
        this.say(threadId, "user", text, { slot: key, kind: "answer" });
        await this.gate(s, text, f.intent);
        this.save(s);
        return this.view(s);
      }

      const st = this.slot(s, key);
      // 0. 「이렇게 적어 둘까요?」 차례: 그대로 적기 → 쓴다 · 다시 말하기 → 같은 칸을 다시 · 그 밖의 말은 원래 칸에 대한 새 말
      const pend = t.mode === "confirm" ? (s.pending ?? null) : null;
      if (t.mode === "confirm") {
        s.pending = null;
        t.mode = pend?.mode ?? "ask";
      }
      const accept = !!pend && f.intent !== "dont_know" && f.intent !== "skip" && (text === "그대로 적기" || isYesText(text));
      if (pend && !accept && /^다시(\s*말|\s*할|$)/.test(text) && coreLen(text) <= 10) {
        this.say(threadId, "user", text, { slot: key, kind: "retry" });
        s.lastKind = null;
        const base = scriptTurn(this.info(s, key), pend.mode, this.ctx(s), "");
        this.ask(s, key, pend.mode, { ...base, lead: "좋아요, 다시 들을게요." }, "script", text);
        this.save(s);
        return this.view(s);
      }

      let kind: TurnKind;
      let out: InterviewerOutput | null = null;
      let wroteTarget = false;
      let flowText = text;
      const w: WriteCtx = { by: "script", goalsDone: false, why: null };
      if (accept) {
        kind = "answer";
        flowText = pend!.text;
        this.say(threadId, "user", text, { slot: key, kind: "confirm" });
        for (const u of pend!.updates) if ((await this.applyUpdate(s, u, key, "answer", pend!.text, w)) === "target") wroteTarget = true;
      } else if (key.startsWith("obstacle:") && isNoneText(text) && f.intent !== "dont_know") {
        // 장애물 칸 「없어」: 칸을 「장애물 없음」으로 닫는다(상황 칸에 「없어」를 적지 않는다)
        kind = "answer";
        this.say(threadId, "user", text, { slot: key, kind });
        const g = this.goalOf(s, key);
        if (g && !g.obstacle?.if) g.obstacle = { if: NO_OBSTACLE, then: "" };
        wroteTarget = true;
      } else {
        // 1. 가르기: 낱말(intent) > 글 가드 > 모델(실패·늦음이면 한 번 더)
        const forced: TurnKind | null = f.intent === "dont_know" ? "dont_know" : f.intent === "skip" ? "skip" : null;
        const guard = forced ?? (f.intent === "choice" ? null : localKind(text));
        const branches = this.branches(s, key);
        // 세는 법 칸은 글 가드가 잡은 말(질문·모르겠어요)이면 모델 없이 — 대본 보기가 정확하고 빠르다(턴 10~16초였음)
        const useModel =
          !!this.model && f.intent !== "choice" && !(key === "goals" && t.mode === "more" && isDoneText(text)) && !(key === "measures" && (isYesText(text) || !!guard));
        if (useModel && !forced) {
          out = await this.callModel(this.modelInput(s, "turn", text, { branches }));
          if (!out && !guard) out = await this.callModel(this.modelInput(s, "turn", text, { branches }));
        }
        kind = guard ?? out?.kind ?? "answer";
        // 모델이 answer 인데 글 가드가 답이 아니라고 하면 가드가 이긴다(실패 사례 회귀 — O-26)
        this.say(threadId, "user", text, { slot: key, kind });

        // 2. 칸 쓰기(answer·partial·correction 만). 보기 고르기는 바로, 모델 정리는 검사 뒤, 모델 없이 받은 글은 「적어 둘까요?」 뒤
        if (WRITING_KINDS.includes(kind)) {
          let raw0 = false;
          if (f.intent === "choice") {
            for (const u of this.scriptUpdates(s, key, text, raw, t.mode)) if ((await this.applyUpdate(s, u, key, kind, text, w)) === "target") wroteTarget = true;
          } else if (out) {
            w.by = "model";
            for (const u of out.updates) if ((await this.applyUpdate(s, u, key, kind, text, w)) === "target") wroteTarget = true;
            if (!wroteTarget && w.why) this.log(`계획 인터뷰 모델 정리 버림(${key}): ${w.why}`);
            raw0 = !wroteTarget && kind === "answer";
          } else raw0 = true;
          const doneWord = key === "goals" && t.mode === "more" && isDoneText(text);
          if (raw0 && !wroteTarget && !doneWord && key !== "measures") {
            const ups = this.scriptUpdates(s, key, text, raw, t.mode);
            const why = await this.dryRun(s, ups, key, text);
            if (!why) {
              s.pending = { updates: ups, text, mode: t.mode };
              s.lastKind = kind;
              this.ask(s, key, "confirm", this.confirmReply(s, key, ups), "script", text);
              this.save(s);
              return this.view(s);
            }
            w.why ??= why;
          }
          if (!wroteTarget && kind === "answer" && key !== "measures") kind = "partial";
        }
      }
      s.lastKind = kind;

      // 3. 차례
      let nextKey: string | null = key;
      let mode: TurnMode = t.mode;
      if (key === "measures") {
        // 세는 법: 명시적인 예·보기 고르기·모델이 고친 것만 넘어간다. 그 밖은 같은 보기로 다시(세 번이면 지금 세는 법 그대로)
        if (f.intent === "choice" || isYesText(text) || wroteTarget || kind === "skip") {
          st.status = "set";
          nextKey = null;
        } else {
          st.metas++;
          if (st.metas >= META_BUDGET) {
            st.status = "set";
            nextKey = null;
          } else mode = "reask";
        }
      } else if (wroteTarget) {
        st.last = flowText;
        if (key === "goals") {
          if (w.goalsDone || s.goals.length >= GOAL_SOFT_CAP) st.status = "set";
          else mode = "more";
        } else if (key.startsWith("obstacle:") && this.goalOf(s, key)?.obstacle?.if !== NO_OBSTACLE && !this.goalOf(s, key)?.obstacle?.then) {
          mode = "plan";
        } else if (kind === "partial" && st.probes < 1) {
          st.probes++;
          mode = "scene";
        } else st.status = "set";
        if (st.status === "set") nextKey = null;
      } else if (key.startsWith("obstacle:") && t.mode === "plan" && isNoneText(text)) {
        st.status = "set";
        nextKey = null;
      } else if (key === "goals" && t.mode === "more" && (kind === "dont_know" || kind === "skip" || isDoneText(text))) {
        st.status = "set";
        nextKey = null;
      } else if (kind === "question_or_meta" || kind === "off_topic") {
        st.metas++;
        if (st.metas >= META_BUDGET) {
          this.close(s, key);
          nextKey = null;
        } else mode = "reask";
      } else if (kind === "correction") {
        // 앞 칸을 고쳤다 — 지금 칸은 그대로 다시
      } else if (kind === "skip") {
        this.close(s, key);
        nextKey = null;
      } else {
        const pm = this.probeMode(s, key, kind, text);
        st.last = text;
        if (pm) mode = pm;
        else {
          this.close(s, key);
          nextKey = null;
        }
      }

      const nx = nextKey ? { key: nextKey, mode } : this.advance(s);
      if (!nx) {
        this.makeDraft(s);
        this.save(s);
        return this.view(s);
      }
      // 4. 다음 말: turn 답이 같은 종류·같은 차례면 그대로, 아니면 write 로 다시, 그래도 안 되면 대본
      let reply: Reply | null = null;
      let by: "model" | "script" = "script";
      // gate 는 늘 대본(보기가 정해져 있다 — 모델이 보기를 지어내지 않게)
      if (nx.key === "gate" || (nx.key === "measures" && nx.mode === "ask")) {
        // gate·세는 법 첫 말은 늘 대본(보기가 정해져 있고, 모델 write 한 번을 아낀다)
        reply = null;
      } else if (out && out.kind === kind && out.reply.target === nx.key && !checkReply(out.reply, nx.mode, LIFE_KEYS(nx.key))) {
        reply = out.reply;
        by = "model";
      } else if (key === "measures" && nx.key === "measures" && kind !== "question_or_meta") {
        // 세는 법을 글로 고치려 할 때(모델 없이는 못 읽는다): 고칠 곳을 알려 주고 같은 보기
        const base = scriptTurn(this.info(s, key), "reask", this.ctx(s), text);
        reply = { ...base, lead: "세는 법은 마지막 확정 화면에서 고칠 수 있어요." };
      } else if (this.model && nx.key !== "gate" && (out || f.intent)) {
        const wr = await this.callModel(this.modelInput(s, "write", text, { decided: { kind, next: this.next(s, nx.key, nx.mode), ...(w.why ? { note: `칸에 넣지 못한 까닭: ${w.why}` } : {}) } }));
        if (wr && wr.reply.target === nx.key && !checkReply(wr.reply, nx.mode, LIFE_KEYS(nx.key))) {
          reply = wr.reply;
          by = "model";
        } else if (wr) this.log(`계획 인터뷰 write 답도 규칙 어김 — 대본으로`);
      }
      this.ask(s, nx.key, nx.mode, reply, by, text);
      this.save(s);
      return this.view(s);
    });
  }

  /** 종류마다 다음 차례(모델에 넘김) — 실제 차례는 answer 가 다시 정한다 */
  private branches(s: State, key: string): Partial<Record<BranchName, TurnNext>> {
    const t = s.turn!;
    const st = this.slot(s, key);
    const after = (): TurnNext | undefined => {
      const save = st.status;
      st.status = "set";
      const nx = this.advance(s);
      st.status = save;
      return nx ? this.next(s, nx.key, nx.mode) : undefined;
    };
    const written: TurnNext | undefined =
      key === "goals" ? this.next(s, "goals", "more") : key === "areas" ? { key: "vision:<고른 첫 영역>", label: "첫 영역의 모습", mode: "ask", explain: "고른 영역 가운데 첫 영역의 모습을 묻는다" } : after();
    const probe = (k: TurnKind): TurnNext | undefined => {
      if (this.hasContent(s, key)) return after();
      const p = st.probes + 1;
      if (p > PROBE_BUDGET) return after();
      return this.next(s, key, p === PROBE_BUDGET ? "hypotheses" : k === "dont_know" ? "reframe" : "scene");
    };
    return {
      ...(written ? { written } : {}),
      ...(probe("dont_know") ? { dont_know: probe("dont_know")! } : {}),
      ...(probe("partial") ? { partial: probe("partial")! } : {}),
      question_or_meta: st.metas + 1 >= META_BUDGET ? (after() ?? this.next(s, key, "reask")) : this.next(s, key, "reask"),
      off_topic: this.next(s, key, "reask"),
      ...(after() ? { skip: after()! } : {}),
      ...(t.mode === "more" ? { written: this.next(s, "goals", "more") } : {}),
    };
  }

  /**
   * 1부 끝 보기: 2부 시작 · 보류한 칸 먼저 · 오늘은 여기까지.
   * 넘어가는 것은 명시적인 예(isYesText)나 「2부 시작」 보기뿐 — 그 밖의 말(질문·불평·모르겠어요)은 2부가 무엇인지 한 문장과 같은 보기를 다시 보인다.
   * 2부 첫 질문은 모델이 있으면 모델이 쓴다(1부 모습을 이어 받아 2부가 무엇인지 한 문장 + 질문 하나).
   */
  private async gate(s: State, text: string, intent?: string): Promise<void> {
    const pick = squash(text);
    const meta = isMetaText(pick);
    if (yesNoGate.isHeld(pick) && !meta && (intent === "choice" || coreLen(pick) <= 12)) {
      this.reopenHeld(s, 1);
    } else if (yesNoGate.isPause(pick) && !meta && !isYesText(pick) && coreLen(pick) <= 20) {
      s.paused = true;
      this.say(s.threadId, "assistant", "여기까지 저장해 뒀어요. 다음에 열면 2부부터 이어 해요.", { slot: "gate", kind: "pause" });
      return;
    } else if ((intent === "choice" && /2부/.test(pick)) || isYesText(pick)) {
      this.slot(s, "gate").status = "set";
      s.lastKind = "answer";
    } else {
      s.lastKind = localKind(pick) ?? "partial";
      this.ask(s, "gate", "gate", null, "script", text || " ");
      return;
    }
    s.paused = false;
    const nx = this.advance(s);
    if (!nx) return this.makeDraft(s);
    let reply: Reply | null = null;
    let by: "model" | "script" = "script";
    if (this.model && nx.key === "goals" && nx.mode === "ask") {
      const visions = s.areas.filter((a) => s.visions[a]?.statement).map((a) => `${a}: ${s.visions[a]!.statement}`);
      const wr = await this.callModel(
        this.modelInput(s, "write", text, {
          decided: {
            kind: "answer",
            next: this.next(s, nx.key, nx.mode),
            note: `2부의 첫 질문이다. lead 한 문장으로 2부가 무엇을 하는지(1부에서 그린 모습을 ${s.year}년 한 해 할 일로 옮기기) 말하고, question 은 1부 모습 하나를 이어 받아 올해 꼭 해 보고 싶은 일을 하나 묻는다. 1부 모습: ${visions.join(" / ") || "(없음)"}`,
          },
        }),
      );
      if (wr && wr.reply.target === nx.key && !checkReply(wr.reply, nx.mode, false)) {
        reply = wr.reply;
        by = "model";
      }
    }
    this.ask(s, nx.key, nx.mode, reply, by);
  }

  private reopenHeld(s: State, phase?: 1 | 2): number {
    let n = 0;
    for (const k of this.order(s)) {
      if (this.status(s, k) !== "held" || (phase && phaseOfKey(k) !== phase)) continue;
      s.slots[k] = { status: "open", probes: 0, metas: 0, last: "" };
      n++;
    }
    return n;
  }

  /**
   * 다시 열기: from held 면 보류한 칸을 다시 열고 그 첫 칸부터(초안 단계여도 질문으로 돌아감), here 면 쉬던 자리 그대로.
   * 쉬던 gate 에서 here 는 2부 시작과 같다.
   */
  resume(threadId: string, input: unknown): Promise<InterviewView> {
    return this.locked(threadId, async () => {
      const s = this.must(threadId);
      if (s.step === "confirmed") throw new InterviewError("conflict", "이미 확정한 인터뷰예요");
      const from = (input as { from?: unknown } | null)?.from;
      if (from !== "held" && from !== "here") throw new PlanError("invalid", "from 은 held 또는 here");
      if (from === "held") {
        if (!this.reopenHeld(s)) throw new InterviewError("conflict", "보류한 칸이 없어요");
        if (s.turn?.target === "gate") this.slot(s, "gate").status = "open";
        s.paused = false;
        const nx = this.advance(s)!;
        this.ask(s, nx.key, nx.mode, null, "script");
      } else if (s.paused && s.turn?.target === "gate") {
        await this.gate(s, "2부 시작", "choice");
      } else s.paused = false;
      this.save(s);
      return this.view(s);
    });
  }

  // ── 초안 ─────────────────────────────

  private yearCap(year: number, draftCount: number, skipTexts: string[] = []): CapState {
    const existing = this.existingYearGoals(year).filter((g) => !skipTexts.includes(g.text.trim())).length;
    const cap = this.plan.caps().year;
    const count = existing + draftCount;
    return { level: "year", cap, count, overCap: count > cap };
  }

  private existingYearGoals(year: number): Goal[] {
    return this.plan.list({ level: "year", date: `${year}-01-01` });
  }

  private async yearDraft(text: string): Promise<Measure> {
    const m = (await this.plan.draft(text, "year")).measure;
    return isCheck(m) ? m : { ...m, period: "year" };
  }

  private buildDraft(s: State): InterviewDraft {
    const texts = s.goals.map((g) => g.text.trim());
    const cap = this.yearCap(s.year, s.goals.length, texts);
    const existing = cap.count - s.goals.length;
    const life: LifePlan | null = s.scope === "year" ? this.plan.life() : null;
    const held = this.order(s)
      .filter((k) => k !== "gate" && this.status(s, k) === "held")
      .map((k) => ({ key: k, label: this.info(s, k).label }));
    return {
      year: s.year,
      scope: s.scope,
      direction: life ? life.direction : (s.direction?.statement ?? ""),
      directionQuote: life ? "" : (s.direction?.quote ?? ""),
      directionStatus: life ? "set" : this.status(s, "direction"),
      areas: life
        ? life.areas.map((a) => ({ name: a.name, vision: a.vision, quote: "", status: "set" as const }))
        : s.areas.map((a) => ({ name: a, vision: s.visions[a]?.statement ?? "", quote: s.visions[a]?.quote ?? "", status: this.status(s, `vision:${a}`) })),
      yearGoals: s.goals.map((g, i) => ({ id: g.id, text: g.text, quote: g.quote, measure: g.measure, explain: explain(g.measure), overCap: existing + i >= cap.cap, obstacle: g.obstacle })),
      cap,
      overCap: cap.overCap,
      held,
    };
  }

  /** 단계 끝 요약(대본 — 칸에 들어간 것만) */
  private summaryLines(s: State, phase: 1 | 2): string[] {
    const d = this.buildDraft(s);
    if (phase === 1)
      return [
        `영역: ${d.areas.map((a) => a.name).join(", ") || "(보류)"}`,
        ...d.areas.map((a) => `· ${a.name} — ${a.vision || "(보류)"}`),
        `방향: ${d.direction || "(보류)"}`,
      ];
    return d.yearGoals.map((g, i) => `${i + 1}. ${g.text} — ${g.explain}${g.obstacle ? ` / ${g.obstacle.if} → ${g.obstacle.then || "?"}` : ""}`);
  }

  private makeDraft(s: State): void {
    s.step = "draft";
    s.turn = null;
    s.paused = false;
    const lines = [...(s.scope !== "year" ? this.summaryLines(s, 1) : []), ...(s.scope !== "life" ? [`${s.year}년 목표:`, ...this.summaryLines(s, 2)] : [])];
    const held = this.buildDraft(s).held;
    this.say(
      s.threadId,
      "assistant",
      `초안을 만들었어요. 항목마다 그대로·고치기·빼기를 골라 확정해 주세요.${held.length ? ` 보류한 칸 ${held.length}개는 빈칸으로 두었어요.` : ""}\n${lines.join("\n")}`,
      { step: "draft" },
    );
  }

  private recap(s: State): string[] {
    const d = this.buildDraft(s);
    const vs = d.areas.filter((a) => a.vision).length;
    const l1 = s.scope === "year" ? `방향: ${d.direction || "아직 없어요"}` : d.areas.length || d.direction ? `방향 ${d.direction ? `「${d.direction}」` : "(아직)"} · 영역 ${d.areas.length}개 중 모습 ${vs}개` : "1부(영역·모습·방향)는 아직이에요";
    const l2 = s.scope === "life" ? "올해 목표는 이번 범위가 아니에요" : d.yearGoals.length ? `${s.year}년 목표 ${d.yearGoals.length}개: ${d.yearGoals.map((g) => g.text).join(" · ")}` : `${s.year}년 목표는 아직이에요`;
    const l3 = d.held.length ? `보류 ${d.held.length}칸: ${d.held.map((h) => h.label).join(", ")}` : s.turn ? `다음: ${this.info(s, s.turn.target).label}` : "질문을 다 마쳤어요";
    return [l1, l2, l3];
  }

  private view(s: State): InterviewView {
    const order = this.order(s).filter((k) => k !== "gate");
    const cur = s.turn?.target ?? null;
    const t = s.turn;
    const question: InterviewQuestion | null = t
      ? {
          id: t.id,
          step: stepOfKey(t.target),
          slot: t.target,
          mode: t.mode,
          lead: t.lead,
          text: t.question,
          choices: t.choices,
          multi: t.multi,
          preset: t.preset,
          by: t.by,
          summary: t.summary,
          ...(t.target.startsWith("vision:") ? { area: t.target.slice(7) } : {}),
          ...(t.target === "measures" ? { goals: s.goals.map((g) => ({ id: g.id, text: g.text, explain: explain(g.measure) })) } : {}),
        }
      : null;
    const done = order.filter((k) => this.status(s, k) !== "open").length;
    return {
      threadId: s.threadId,
      scope: s.scope,
      year: s.year,
      step: s.step,
      phase: cur ? phaseOfKey(cur) : s.scope === "life" ? 1 : 2,
      question,
      draft: this.buildDraft(s),
      steps: order.map((k) => ({ key: k, label: this.info(s, k).label, phase: phaseOfKey(k), status: this.status(s, k), current: k === cur })),
      recap: this.recap(s),
      paused: s.paused,
      lastKind: s.lastKind,
      progress: { done, total: order.length },
      startedAt: s.startedAt,
      updatedAt: s.updatedAt,
      confirmedAt: s.confirmedAt,
    };
  }

  /** 세는 법 검사 + 세는 기간은 올해로 */
  private yearMeasure(raw: unknown, i: number): Measure {
    let m: Measure;
    try {
      m = checkMeasure(raw);
    } catch (e) {
      throw new PlanError("invalid", `${i + 1}번째 세는 법: ${e instanceof MeasureError ? e.message : String(e)}`);
    }
    return isCheck(m) ? m : { ...m, period: "year" };
  }

  /** 초안 고치기(초안 단계에서만): 준 칸을 통째로 바꾼다. 사용자가 고친 글은 사용자 말이라 그대로 받는다(O-03 「사용자는 고치기만」) */
  editDraft(threadId: string, patch: unknown): Promise<InterviewView> {
    return this.locked(threadId, async () => {
      const s = this.must(threadId);
      if (s.step !== "draft") throw new InterviewError("conflict", s.step === "confirmed" ? "이미 확정한 인터뷰예요" : "아직 질문이 남았어요");
      const f = check(DraftPatchSchema, patch);
      if (s.scope === "year" && (f.direction !== undefined || f.areas !== undefined)) throw new PlanError("invalid", "올해 계획만 다시 하는 중이에요 — 인생 층은 고치지 않아요");
      if (s.scope === "life" && f.yearGoals !== undefined) throw new PlanError("invalid", "인생 층만 다시 하는 중이에요 — 올해 목표는 고치지 않아요");
      if (f.direction !== undefined) {
        s.direction = { statement: f.direction, quote: s.direction?.quote ?? "", by: "edit" };
        this.slot(s, "direction").status = f.direction ? "set" : "held";
      }
      if (f.areas !== undefined) {
        this.setAreas(
          s,
          f.areas.map((a) => a.name),
        );
        for (const a of f.areas) {
          s.visions[a.name] = { statement: a.vision, quote: s.visions[a.name]?.quote ?? "", by: "edit" };
          this.slot(s, `vision:${a.name}`).status = a.vision ? "set" : "held";
        }
        this.slot(s, "areas").status = f.areas.length ? "set" : "held";
      }
      if (f.yearGoals !== undefined) {
        const before = s.goals;
        const next: GoalItem[] = [];
        for (const [i, g] of f.yearGoals.entries()) {
          const same = before.find((b) => b.text === g.text);
          const measure = g.measure !== undefined ? this.yearMeasure(g.measure, i) : same ? same.measure : await this.yearDraft(g.text);
          const obstacle = g.obstacle !== undefined ? (g.obstacle && (g.obstacle.if || g.obstacle.then) ? g.obstacle : null) : (same?.obstacle ?? null);
          next.push({ id: same?.id ?? randomUUID().slice(0, 8), text: g.text, quote: same?.quote ?? "", measure, obstacle });
        }
        s.goals = next;
      }
      this.save(s);
      this.repo.audit("me", "plan.interview.edit", `thread:${threadId}`, { fields: Object.keys(f).sort() });
      return this.view(s);
    });
  }

  /**
   * 확정: 초안을 life_plan·life_areas(scope all·life)와 goals(scope all·year)에 쓴다.
   * 보류한 칸은 지난번 값을 지킨다(방향을 보류했다고 저장된 방향을 빈 글로 덮지 않음). 올해 목표는 더하기만(같은 문장은 건너뜀).
   */
  confirm(threadId: string): Promise<{ interview: InterviewView; life: LifePlan; goals: Goal[]; skipped: string[]; cap: CapState }> {
    return this.locked(threadId, async () => {
      const s = this.must(threadId);
      if (s.step === "confirmed") throw new InterviewError("conflict", "이미 확정한 인터뷰예요");
      if (s.step !== "draft") throw new InterviewError("conflict", "아직 질문이 남았어요");
      const before = this.plan.life();
      const direction = s.direction?.statement.trim() || before.direction;
      const names = s.areas.length ? s.areas : before.areas.map((a) => a.name);
      const areas = names.map((n) => ({ name: n, vision: s.visions[n]?.statement.trim() || before.areas.find((a) => a.name === n)?.vision || "" }));
      if (s.scope === "life" && !direction.trim() && !areas.length) throw new PlanError("invalid", "방향이나 영역이 하나는 있어야 해요");
      const goals = s.goals.map((g, i) => ({ text: g.text.trim(), measure: this.yearMeasure(g.measure, i), obstacle: g.obstacle }));
      const lifeChanged = s.scope !== "year" && (direction.trim() || areas.length);
      const life = lifeChanged ? this.plan.saveLife({ direction, areas }, "me") : before;
      const made: Goal[] = [];
      const skipped: string[] = [];
      if (s.scope !== "life") {
        const have = new Set(this.existingYearGoals(s.year).map((g) => g.text.trim()));
        const date = periodOf("year", `${s.year}-01-01`).start;
        for (const [i, g] of goals.entries()) {
          if (have.has(g.text)) {
            skipped.push(g.text);
            continue;
          }
          have.add(g.text);
          const goal = (await this.plan.create({ text: g.text, level: "year", date, measure: g.measure, sort: i }, "me")).goal;
          made.push(goal);
          if (g.obstacle && g.obstacle.if !== NO_OBSTACLE && (g.obstacle.if || g.obstacle.then)) this.repo.setKv(obstacleKey(goal.id), JSON.stringify({ ...g.obstacle, at: this.iso() }));
        }
      }
      s.step = "confirmed";
      s.confirmedAt = this.iso();
      s.turn = null;
      this.save(s);
      this.say(threadId, "assistant", `계획을 저장했어요.${made.length ? ` 올해 목표 ${made.length}개를 넣었어요.` : ""}`, { step: "confirmed" });
      this.repo.audit("me", "plan.interview.confirm", `thread:${threadId}`, { scope: s.scope, year: s.year, goals: made.length, skipped: skipped.length });
      return { interview: this.view(s), life, goals: made, skipped, cap: this.plan.capState("year", periodOf("year", `${s.year}-01-01`).start) };
    });
  }

  /** 그만두기: 상태만 지운다(대화 메시지는 남음) */
  cancel(threadId: string): boolean {
    if (!this.load(threadId)) return false;
    this.repo.db.prepare("DELETE FROM kv WHERE key = ?").run(kvKey(threadId));
    if (this.repo.getKv(LATEST_KEY) === threadId) this.repo.db.prepare("DELETE FROM kv WHERE key = ?").run(LATEST_KEY);
    this.repo.audit("me", "plan.interview.cancel", `thread:${threadId}`, {});
    return true;
  }
}
