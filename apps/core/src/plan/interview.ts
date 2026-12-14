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
import { t as tr } from "../i18n.ts";
import { briefHeadline, briefText, buildBrief, factsFor, type DataBrief } from "./interview-brief.ts";
import {
  AREA_CHOICES,
  areaChoice,
  checkAnswerable,
  checkReply,
  coreLen,
  exceedsUser,
  GOAL_SOFT_CAP,
  isDoneText,
  isAcceptText,
  isControlWord,
  isFinishWord,
  isKeepText,
  isMetaText,
  isNoneText,
  isYesText,
  localKind,
  NO_OBSTACLE,
  META_BUDGET,
  OBSTACLE_LIMIT,
  parseAreaNames,
  PROBE_BUDGET,
  areaSeq,
  looksLikeNonAnswer,
  repairReply,
  scriptTurn,
  splitGoalLines,
  splitIfThen,
  isSituationText,
  areaGoalCandidates,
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
export type InterviewStep = "recap" | "areas" | "vision" | "direction" | "gate" | "goals" | "measures" | "obstacles" | "draft" | "confirmed";
/** 누가 쓴 질문인가: model 인터뷰어 모델 · script 모델이 없거나 실패해 쓴 대본 · fixed 앱이 늘 정해 두는 화면(지난 계획 · 1부 끝 · 세는 법 확인) */
export type QuestionBy = "model" | "script" | "fixed";
/** O-28: 영역 하나를 구체 → 추상으로 살피는 질문 수(이만큼 들으면 모습 초안을 내민다) */
export const EXPLORE_MIN = 2;
export const EXPLORE_MAX = 4;
/** O-28 목표 후보 화면의 「이 영역은 올해 안 정하기」 — 칸에 적지 않고 다음 영역으로 */
/** 장애물 할 일 추천 「빼기」 — then 을 비워 두고 넘어간다 */
export const THEN_DROP = "할 일은 비워 두기"; // i18n-ignore — 조작 낱말(고르면 가는 값·비교 값). 보이는 이름은 planDataIv* 열쇠
/** 세는 법 화면의 「고치기」 — 확정 화면에서 고친다 */
export const MEASURE_FIX = "확정 화면에서 고치기"; // i18n-ignore — 조작 낱말(값)
export const SKIP_AREA_GOAL = "올해는 안 정하기"; // i18n-ignore — 조작 낱말(값)
// 영어판(O-51 ②-2b): 앱이 붙이는 조작 보기는 이름(label)만 그 언어로, 고르면 가는 값(value)은 한국어 낱말 그대로(interview-rules 와 같은 꼴).
// ko 는 이름 = 값이라 지금 모양 그대로(value 없는 보기는 value 없이).
const KEEP_AS_IS = "그대로 적기"; // i18n-ignore — 조작 낱말(값)
const SAY_AGAIN = "다시 말하기"; // i18n-ignore — 조작 낱말(값)
const OK_AS_IS = "이대로 좋아요"; // i18n-ignore — 조작 낱말(값)
const ENOUGH = "이 정도면 돼요"; // i18n-ignore — 조작 낱말(값)
const KEEP_ALL = "전부 그대로"; // i18n-ignore — 조작 낱말(값)
const PART2_START = "2부 시작"; // i18n-ignore — 조작 낱말(값)
/** 조작 보기(값이 이름과 같으면 value 를 두지 않는다 — ko 모양 그대로) */
const ctlChoice = (value: string, label: string, description?: string): Choice => ({ label, ...(label !== value ? { value } : {}), ...(description ? { description } : {}) });
/** 「올해는 안 정하기」 보기인가(이름이 한국어·지금 언어 어느 쪽이어도) */
const isSkipChoice = (c: Choice): boolean => c.label === SKIP_AREA_GOAL || c.label === tr("coreWork.planDataIvSkipArea");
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
  /** 누가 썼나: model · script(대본) · fixed(앱 화면) */
  by: QuestionBy;
  /** O-28 propose: OTTO 가 쓴 초안 — 화면이 고칠 수 있는 제안으로 */
  proposal: string | null;
  /** O-28: 질문이 기댄 데이터 출처(작게) */
  source: string | null;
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
  /** O-28 끝맺음(플레이북 규칙 34 — SFBT 끝맺음 메시지): 구체적 인정 · 바라는 방향 확인 · 이번 주 제안 하나. 초안 단계에서만 */
  closing: string[] | null;
  startedAt: string;
  updatedAt: string;
  confirmedAt: string | null;
}

interface Said {
  statement: string;
  quote: string;
  /** keep = 「그대로」로 지난번 값을 지킴(O-28) */
  by: "model" | "script" | "edit" | "keep";
}

/** O-28: 영역에서 들은 구체 답(모습 초안 재료). 답(answer·partial)만 — 답이 아닌 말은 적지 않는다 */
interface Note {
  q: string;
  a: string;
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
  by: QuestionBy;
  summary: string[] | null;
  proposal?: string | null;
  source?: string | null;
}

/** 모델 없이 받은 글: 칸에 쓰기 전에 「이렇게 적어 둘까요?」로 묻고, 그대로 적기를 고르면 쓴다(O-26 보강) */
interface Pending {
  updates: SlotUpdate[];
  text: string;
  /** 묻기 전 질문 꼴(다시 말하기·다른 말이면 이 꼴로 돌아간다) */
  mode: TurnMode;
}

interface State {
  /** 3 = O-28(2 도 읽는다 — 빠진 칸은 빈 값) */
  v: 2 | 3;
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
  /** O-28: 시작 때 만든 데이터 요약 */
  brief?: DataBrief | null;
  /** O-28: 영역마다 들은 구체 답 */
  notes?: Record<string, Note[]>;
  /** O-28: 지난 계획이 있어 「그대로 / 다시 보기」로 시작했나 */
  recap?: boolean;
  /** O-28: WOOP Outcome — 목표를 이룬 연말에 제일 좋은 것(장애물 질문의 재료, 저장하지 않음) */
  outcome?: string;
  /** O-28: 목표를 정했거나 「올해는 안 정하기」로 넘긴 영역(목표 후보는 남은 영역 맨 앞부터) */
  goalDone?: string[];
  paused: boolean;
  lastKind: TurnKind | null;
  answered: number;
  startedAt: string;
  updatedAt: string;
  confirmedAt: string | null;
}

const AreaSchema = z.object({ name: z.string().trim().min(1, { error: () => tr("coreWork.planDataErrNoAreaName") }).max(40), vision: z.string().trim().max(1000).default("") }).strict();
const ObstacleSchema = z.object({ if: z.string().trim().max(300), then: z.string().trim().max(300) }).strict();
const DraftGoalInput = z.object({ text: z.string().trim().min(1, { error: () => tr("coreWork.planDataErrNoText") }).max(300), measure: z.unknown().optional(), obstacle: ObstacleSchema.nullable().optional() }).strict();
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
    throw new PlanError("invalid", `${i?.path.join(".") || tr("coreWork.planDataErrInput")}: ${i?.message ?? tr("coreWork.planDataErrFormat")}`);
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

const LIFE_KEYS = (k: string) => k === "recap" || k === "areas" || k === "direction" || k.startsWith("vision:");
const phaseOfKey = (k: string): 1 | 2 => (LIFE_KEYS(k) || k === "gate" ? 1 : 2);
function stepOfKey(k: string): Exclude<InterviewStep, "draft" | "confirmed"> {
  if (k.startsWith("vision:")) return "vision";
  if (k.startsWith("obstacle:") || k === "outcome") return "obstacles";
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

  /** 기본 해: 오늘(주인 시간대)의 해, 12월이면 다음 해(O-08 「2027 계획」) */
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
      if (!s || (s.v !== 2 && s.v !== 3) || s.threadId !== threadId) return null;
      s.notes ??= {};
      return s;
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
    if (!s) throw new PlanError("not_found", tr("coreWork.planDataIvNoInterview", { id: threadId }));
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
    if (s.scope !== "year") out.push(s.recap ? "recap" : "areas", ...s.areas.map((a) => `vision:${a}`), "direction");
    if (s.scope === "all") out.push("gate");
    if (s.scope !== "life") {
      out.push("goals");
      // 장애물 앞에 연말 결과 한 번(O-28 — WOOP 의 Outcome: 바라는 결과를 그려 본 뒤에 장애물을 묻는다)
      if (s.goals.length) out.push("measures", "outcome", ...s.goals.slice(0, OBSTACLE_LIMIT).map((g) => `obstacle:${g.id}`));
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
    if (key === "recap") return { key, label: tr("coreWork.planDataIvRecapLabel"), explain: tr("coreWork.planDataIvRecapExplain") };
    if (key === "areas") return { key, label: tr("coreWork.planDataIvAreasLabel"), explain: tr("coreWork.planDataIvAreasExplain") };
    if (key.startsWith("vision:")) {
      const area = key.slice(7);
      return { key, label: tr("coreWork.planDataIvVisionLabel", { area }), explain: tr("coreWork.planDataIvVisionExplain", { area }), area };
    }
    if (key === "direction") return { key, label: tr("coreWork.planDataIvDirectionLabel"), explain: tr("coreWork.planDataIvDirectionExplain") };
    if (key === "gate") return { key, label: tr("coreWork.planDataIvGateLabel"), explain: tr("coreWork.planDataIvGateExplain") };
    if (key === "goals") return { key, label: tr("coreWork.planDataIvGoalsLabel", { year: y }), explain: tr("coreWork.planDataIvGoalsExplain", { year: y }) };
    if (key === "measures") return { key, label: tr("coreWork.planDataIvMeasuresLabel"), explain: tr("coreWork.planDataIvMeasuresExplain") };
    if (key === "outcome") return { key, label: tr("coreWork.planDataIvOutcomeLabel"), explain: tr("coreWork.planDataIvOutcomeExplain", { year: y }), goal: s.goals[0]?.text ?? "" };
    const g = this.goalOf(s, key);
    return { key, label: tr("coreWork.planDataIvObstacleLabel", { goal: g?.text ?? "" }), explain: tr("coreWork.planDataIvObstacleExplain", { goal: g?.text ?? "" }), goal: g?.text ?? "" };
  }

  /** O-28: 목표 후보를 낼 영역 — 고른 영역 가운데 아직 목표를 정하지도 넘기지도 않은 맨 앞(올해만 다시 하기처럼 영역이 없으면 null) */
  private goalArea(s: State): string | null {
    return s.areas.find((a) => !(s.goalDone ?? []).includes(a)) ?? null;
  }

  /** 지금 영역의 목표 차례를 마친다(목표를 적었거나 안 정하기) */
  private finishGoalArea(s: State): void {
    const a = this.goalArea(s);
    if (a) s.goalDone = [...(s.goalDone ?? []), a];
  }

  private saved(s: State): ScriptContext["saved"] {
    const life = this.plan.life();
    return {
      direction: life.direction,
      areas: life.areas.map((a) => ({ name: a.name, vision: a.vision })),
      yearGoals: this.existingYearGoals(s.year).map((g) => g.text),
    };
  }

  private ctx(s: State, first = false, key?: string): ScriptContext {
    const area = key?.startsWith("vision:") ? key.slice(7) : null;
    return {
      ...(area
        ? { facts: factsFor(s.brief, area), notes: s.notes?.[area] ?? [] }
        : key === "areas"
          ? { facts: this.headFacts(s) }
          : key === "goals"
            ? { facts: this.goalArea(s) ? factsFor(s.brief, this.goalArea(s)!) : (s.brief?.facts ?? []), goalArea: this.goalArea(s) }
            : {}),
      year: s.year,
      visions: s.areas.map((a) => ({ area: a, statement: s.visions[a]?.statement ?? "" })),
      saved: this.saved(s),
      goals: s.goals.map((g) => g.text),
      heldInPhase1: this.order(s).filter((k) => phaseOfKey(k) === 1 && this.status(s, k) === "held").length,
      first,
    };
  }

  /** 영역 고르기 첫 질문에 쓸 사실(영역마다 하나, 셋까지) */
  private headFacts(s: State): NonNullable<ScriptContext["facts"]> {
    const h = briefHeadline(s.brief);
    return h ? [{ text: h.line, source: h.sources.join("·") }] : [];
  }

  /** 지난번 값(「그대로」로 지킬 것): 영역 모습·방향 */
  private previousValue(s: State, key: string): string | null {
    const life = this.plan.life();
    if (key.startsWith("vision:")) return life.areas.find((a) => a.name === key.slice(7))?.vision.trim() || null;
    if (key === "direction") return life.direction.trim() || null;
    return null;
  }

  /**
   * 숫자·빈도 검사(exceedsUser)가 「사용자가 본 말」로 받는 글: 이 인터뷰에서 사용자가 한 말 전부 + 들은 답 + 지난 계획 + 데이터 요약.
   * O-28 — 「5년」을 지난 계획에서 말했는데 이번 답에 없다고 모델 정리를 버린 일(2026-12-11 사용자 세션)을 막는다.
   */
  private context(s: State, userText: string): string {
    const life = this.plan.life();
    const said = this.repo
      .listMessages(s.threadId)
      .filter((m) => m.role === "user")
      .map((m) => m.content);
    const notes = Object.values(s.notes ?? {}).flatMap((ns) => ns.map((n) => n.a));
    return [userText, ...said, ...notes, life.direction, ...life.areas.map((a) => a.vision), ...this.existingYearGoals(s.year).map((g) => g.text), briefText(s.brief)].join(" ");
  }

  /** 칸에 내용이 있나(되묻다 모르겠다 해도 앞 답을 버리지 않게) */
  private hasContent(s: State, key: string): boolean {
    if (key === "areas" || key === "recap") return s.areas.length > 0;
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
    const beyond = (t: string | undefined): string | null => (w.by === "model" && t ? exceedsUser(t, `${quote} ${this.context(s, userText)}`, s.year) : null);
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
        const over = w.by === "model" ? exceedsUser(v.value, `${g.quote ?? ""} ${quote} ${this.context(s, userText)}`, s.year) : null;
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
      // 상황으로 끝나는 then(「…날이면」)은 할 일이 아니다 — 버린다(O-28 평가)
      const thenPart = u.then !== undefined && u.then.trim() && !isSituationText(u.then) ? validateObstaclePart(u.then) : null;
      const nextIf = ifPart?.ok ? ifPart.value : (g.obstacle?.if ?? "");
      const nextThen = thenPart?.ok ? thenPart.value : (g.obstacle?.then ?? "");
      if (!nextIf || (!ifPart?.ok && !thenPart?.ok)) return null;
      g.obstacle = { if: nextIf, then: nextThen };
      return hit;
    }
    return null;
  }

  /** 모델이 없을 때 글에서 바로 뽑는 갱신(검사는 applyUpdate 가 똑같이 한다) */
  private scriptUpdates(s: State, key: string, text: string, raw: unknown, mode: TurnMode, picked = false): SlotUpdate[] {
    if (key === "areas") return [{ slot: "areas", names: parseAreaNames(raw, MAX_AREAS) }];
    if (key.startsWith("vision:") || key === "direction") return [{ slot: key, statement: text, quote: text }];
    if (key === "goals") {
      if (mode === "more" && isDoneText(text)) return [{ slot: "goals", done: true }];
      return [{ slot: "goals", goals: splitGoalLines(raw).map((t) => ({ text: t, quote: t })) }];
    }
    if (key.startsWith("obstacle:")) {
      const g = this.goalOf(s, key);
      if (mode === "plan" || (g?.obstacle?.if && !g.obstacle.then)) return [{ slot: key, then: text }];
      // 고른 보기는 「→」가 있을 때만 나눈다 — 상황만 적힌 보기를 둘로 쪼개 then 을 지어낸 일(O-28 평가 r3-fresh #30)
      const p = picked && !/(→|->|=>)/.test(text) ? { if: squash(text), then: "" } : splitIfThen(text);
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
    return hit ? null : (w.why ?? "칸에 넣을 말이 없어요"); // i18n-ignore — 까닭 메모(로그·모델 메모)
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
      lead: tr("coreWork.planDataIvConfirmLead", { label: key.startsWith("obstacle:") ? tr("coreWork.planDataIvObstacleShort") : this.info(s, key).label, text: short.replace(/[?？]/g, "") }),
      question: tr("coreWork.planDataIvConfirmQuestion"),
      target: key,
      choices: [
        ctlChoice(KEEP_AS_IS, tr("coreWork.planDataIvConfirmKeep"), tr("coreWork.planDataIvConfirmKeepDesc")),
        ctlChoice(SAY_AGAIN, tr("coreWork.planDataIvConfirmAgain"), tr("coreWork.planDataIvConfirmAgainDesc")),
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
    const area = t.target.startsWith("vision:") ? t.target.slice(7) : null;
    return {
      task,
      year: s.year,
      today: today(this.now()),
      scope: s.scope,
      // i18n-ignore — 모델 입력
      target: { ...this.info(s, t.target), mode: t.mode, lastQuestion: [t.lead, t.question, t.proposal ? `초안: ${t.proposal}` : ""].filter(Boolean).join(" "), probes: st.probes, choices: t.choices.map((c) => c.value ?? c.label) },
      user: text,
      ...extra,
      slots: {
        areas: s.areas,
        visions: s.areas.map((a) => ({ area: a, statement: s.visions[a]?.statement ?? "", status: this.status(s, `vision:${a}`) })),
        direction: { statement: s.direction?.statement ?? "", status: this.status(s, "direction") },
        goals: s.goals.map((g) => ({ id: g.id, text: g.text, explain: explain(g.measure), obstacle: g.obstacle ? (g.obstacle.then ? `${g.obstacle.if} → ${g.obstacle.then}` : g.obstacle.if) : null })),
        held: this.order(s).filter((k) => this.status(s, k) === "held").map((k) => this.info(s, k).label),
      },
      saved: this.saved(s),
      history: this.history(s.threadId),
      brief: briefText(s.brief),
      ...(area ? { notes: s.notes?.[area] ?? [], explore: { heard: s.notes?.[area]?.length ?? 0, min: EXPLORE_MIN, max: EXPLORE_MAX }, sequence: areaSeq(area, factsFor(s.brief, area)).map((q) => q.question) } : {}),
      notesAll: Object.fromEntries(Object.entries(s.notes ?? {}).map(([k, v]) => [k, v.map((n) => n.a)])),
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
    if (k.startsWith("vision:")) return { key: k, mode: (s.notes?.[k.slice(7)]?.length ?? 0) >= EXPLORE_MIN ? "propose" : "explore" };
    if (k === "direction" && s.scope !== "year") return { key: k, mode: "propose" };
    if (k === "goals" && s.goals.length) return { key: k, mode: "more" };
    const g = k.startsWith("obstacle:") ? this.goalOf(s, k) : undefined;
    if (g?.obstacle?.if && !g.obstacle.then) return { key: k, mode: "plan" };
    return { key: k, mode: "ask" };
  }

  // ── 질문 내기 ─────────────────────────────

  private decorate(s: State, key: string, mode: TurnMode, r: Reply): { choices: Choice[]; multi: boolean; preset: string[]; proposal: string | null } {
    let choices = r.choices.slice(0, 4);
    let multi = false;
    let preset: string[] = [];
    let proposal: string | null = null;
    if (mode === "confirm" || key === "gate" || key === "recap") return { choices, multi, preset, proposal };
    // O-28 모습 초안: 첫 보기는 늘 「이대로 좋아요」(값 = 초안), 모델이 준 다른 꼴은 검사를 넘는 것만 둘까지
    if (key.startsWith("vision:") && mode === "propose") {
      const area = key.slice(7);
      proposal = squash(r.proposal ?? choices[0]?.value ?? "") || null;
      const alts = choices.filter((c) => (c.value ?? c.label) !== proposal && validateVision(c.value ?? "", area).ok).slice(0, 2).map(withValueDescription);
      return { choices: proposal ? [{ label: tr("coreWork.planDataIvOkAsIs"), value: proposal }, ...alts] : alts, multi, preset, proposal };
    }
    // 영역을 살피는 질문(explore·reframe)의 보기는 칸에 적히는 글이 아니라 답 — 이름 그대로 둔다
    const exploring = key.startsWith("vision:") && mode !== "hypotheses";
    // 「다른 것」류 보기는 고를 답이 아니다(고르면 들은 답에 「다른 때」가 적혔다) — 글 칸이 늘 있으니 뺀다
    if (exploring) choices = choices.filter((c) => !/^다른\s*(것|거|때|쪽|날)/.test(c.value ?? c.label));
    // 칸에 적히는 보기(모습·방향·목표·장애물): 설명 = 고르면 적히는 글, 적힐 글이 그 칸 검사를 못 넘거나 기계 낱말(done·next)이면 뺀다
    if (!exploring && (key.startsWith("vision:") || key === "direction" || key === "goals" || key.startsWith("obstacle:"))) {
      const ok = (t: string): boolean => {
        if (/^[a-z_]+$/i.test(t)) return false;
        if (key === "goals" && isDoneText(t)) return true;
        if (key.startsWith("vision:")) return validateVision(t, key.slice(7)).ok;
        if (key === "direction") return validateDirection(t, s.areas).ok;
        if (key === "goals") return validateGoal(t, s.year, s.areas).ok;
        const p = splitIfThen(t);
        return validateObstaclePart(p.if).ok && (!p.then || validateObstaclePart(p.then).ok);
      };
      // 「다른 것」류 보기는 적힐 글이 아니다 — 글 칸이 늘 있으니 뺀다
      choices = choices.filter((c) => ok(c.value ?? c.label) && !/^다른\s*(것|거|때|쪽)/.test(c.value ?? c.label));
      // 목표 보기는 기준선 설명(「지금 주 1회 → 주 2회」)을 살린다: 설명 = 적힐 글 · 기준선
      choices =
        key === "goals"
          ? choices.map((c) => {
              const v = c.value ?? c.label;
              const base = c.description && c.description !== v ? ` · ${c.description}` : "";
              return { label: c.label, value: v, ...(v !== c.label || base ? { description: `${v !== c.label ? v : ""}${base}`.replace(/^ · /, "") } : {}) };
            })
          : choices.map(withValueDescription);
    }
    if (key === "areas") {
      const saved = this.plan.life().areas.map((a) => a.name);
      const extra = [...saved, ...s.areas].filter((a, i, all) => !(AREA_CHOICES as readonly string[]).includes(a) && all.indexOf(a) === i);
      choices = [...AREA_CHOICES, ...extra].map((a) => areaChoice(a));
      multi = true;
      preset = s.areas.length ? [...s.areas] : saved;
    } else if (key === "measures") {
      if (!choices.some((c) => (c.value ?? c.label) === OK_AS_IS)) choices = [{ label: tr("coreWork.planDataIvOkAsIs"), value: OK_AS_IS }, ...choices].slice(0, 3);
      // 고치기(O-28 검토): 세는 법은 확정 화면에서 목표마다 고친다 — 여기서는 그 자리로 미루고 넘어간다
      if (!choices.some((c) => c.label === MEASURE_FIX || c.label === tr("coreWork.planDataIvMeasureFix")))
        choices = [...choices, { label: tr("coreWork.planDataIvMeasureFix"), value: MEASURE_FIX, description: tr("coreWork.planDataIvMeasureFixDesc") }];
    } else if (key.startsWith("obstacle:") && mode === "propose") {
      // 할 일 추천 하나: 이대로 좋아요(값 = 추천) · 빼기(then 비움)
      const v = squash(r.proposal ?? "");
      proposal = v && validateObstaclePart(v).ok && !isSituationText(v) ? v : null;
      choices = [...(proposal ? [{ label: tr("coreWork.planDataIvOkAsIs"), value: proposal }] : []), { label: tr("coreWork.planDataIvThenDrop"), value: THEN_DROP }];
    } else if (key === "goals" && mode === "propose") {
      // 모르겠어요 뒤 추천 하나(C24-3): 이대로 좋아요(값 = 추천) · 고쳐 쓰기(화면의 초안 단추) · 올해는 안 정하기
      const v = squash(r.proposal ?? choices.find((c) => !isFinishWord(c.value ?? c.label) && !isSkipChoice(c))?.value ?? "");
      proposal = v && validateGoal(v, s.year, s.areas).ok ? v : null;
      choices = [...(proposal ? [{ label: tr("coreWork.planDataIvOkAsIs"), value: proposal }] : []), { label: tr("coreWork.planDataIvSkipArea"), value: SKIP_AREA_GOAL }];
    } else if (key === "goals" && (mode === "ask" || mode === "more") && this.goalArea(s) && choices.filter((c) => !isFinishWord(c.value ?? c.label) && !isSkipChoice(c)).length < 2) {
      // 영역 목표 후보가 하나뿐이면 데이터 후보로 채운다(O-28 평가 — 「보기가 사실상 하나」)
      const have = new Set(choices.map((c) => squash(c.value ?? c.label)));
      const fill = areaGoalCandidates(this.goalArea(s)!, factsFor(s.brief, this.goalArea(s)!), s.year).filter((c) => !have.has(squash(c.value ?? c.label)));
      const own = choices.filter((c) => !isFinishWord(c.value ?? c.label) && !isSkipChoice(c));
      choices = [...own, ...fill].slice(0, 3);
      choices = [...choices.map((c) => ({ label: c.label, value: c.value ?? c.label, ...(c.description ? { description: c.description } : {}) })), { label: tr("coreWork.planDataIvSkipArea"), value: SKIP_AREA_GOAL }, ...(mode === "more" ? [{ label: tr("coreWork.planDataIvEnough"), value: ENOUGH }] : [])];
    } else if (key === "goals" && mode === "more") {
      // 끝내기 보기는 앱 것 하나만(모델의 「이제 됐어요」「이걸로 충분해요」는 뺀다). 후보가 있으면 「올해는 안 정하기」(플레이북 C17 — 안 하기도 메뉴에)
      choices = choices.filter((c) => !isFinishWord(c.value ?? c.label) && !isFinishWord(c.label) && !isSkipChoice(c)).slice(0, 3);
      choices = [...choices, ...(choices.length ? [{ label: tr("coreWork.planDataIvSkipArea"), value: SKIP_AREA_GOAL }] : []), { label: tr("coreWork.planDataIvEnough"), value: ENOUGH }];
    } else if (key === "goals" && choices.length) {
      // O-28: 영역 하나의 목표 후보(작게/중간/크게) + 「올해는 안 정하기」(플레이북 규칙 24)
      choices = [...choices.filter((c) => !isSkipChoice(c)).slice(0, 3), { label: tr("coreWork.planDataIvSkipArea"), value: SKIP_AREA_GOAL }];
    }
    return { choices, multi, preset, proposal };
  }

  /** 다음 질문을 상태에 두고 대화에 남긴다. reply 가 없으면 대본(검사는 speak 가 이미 했다) */
  private ask(s: State, key: string, mode: TurnMode, reply: Reply | null, by: QuestionBy, lastText = "", first = false): void {
    let r = reply;
    let who = by;
    const again = s.turn?.target === key;
    if (!r || r.target !== key) {
      // gate 대본은 「다시 보일 때」만 사용자 말을 본다(처음 gate 에 들어올 때 앞 칸 답을 gate 에 대한 말로 읽지 않게)
      r = scriptTurn(this.info(s, key), mode, this.ctx(s, first, key), key === "gate" && !again ? "" : lastText);
      if (who === "model") who = "script";
    }
    const d = this.decorate(s, key, mode, r);
    const summary = key === "gate" ? this.summaryLines(s, 1) : key === "recap" ? this.savedLines() : null;
    s.turn = {
      id: `${key}#${s.answered}`,
      target: key,
      mode,
      lead: r.lead,
      question: squash(r.question),
      choices: d.choices,
      multi: d.multi || (key === "recap" && r.choices.length > 0),
      preset: d.preset,
      by: who,
      summary,
      proposal: d.proposal,
      source: r.source?.trim() || null,
    };
    s.step = stepOfKey(key);
    if (summary && !again && key === "gate") this.say(s.threadId, "assistant", tr("coreWork.planDataIvSummarySaid", { lines: summary.join("\n") }), { slot: key, kind: "summary" });
    const body = [r.lead, r.question, d.proposal ? `「${d.proposal}」` : null].filter(Boolean).join("\n");
    this.say(s.threadId, "assistant", body, { slot: key, mode, by: who, questionId: s.turn.id, ...(s.turn.source ? { source: s.turn.source } : {}) });
  }

  /** 모델 답 하나를 다음 차례에 맞춰 검사(작은 흠은 고쳐 쓴다). 문제가 있으면 까닭 */
  private replyProblem(s: State, nx: { key: string; mode: TurnMode }, raw: Reply & { mode?: TurnMode | undefined }): { r: Reply; problem: string | null } {
    const r = repairReply(raw);
    // i18n-ignore — 모델에 넘기는 까닭·메모(로그)
    if (r.target !== nx.key) return { r, problem: `차례 ${r.target}≠${nx.key}` };
    const rm = raw.mode ?? (r.proposal ? "propose" : null);
    // i18n-ignore — 모델에 넘기는 까닭·메모(로그)
    if (rm && (rm === "propose") !== (nx.mode === "propose")) return { r, problem: `꼴 ${rm}≠${nx.mode}` };
    const p = checkReply(r, nx.mode, LIFE_KEYS(nx.key)) ?? checkAnswerable(r, nx.mode);
    if (p) return { r, problem: p };
    if (nx.mode === "propose" && nx.key.startsWith("vision:")) {
      const prop = squash(r.proposal ?? r.choices[0]?.value ?? "");
      const v = validateVision(prop, nx.key.slice(7));
      // i18n-ignore — 모델에 넘기는 까닭·메모(로그)
      if (!v.ok) return { r, problem: `모습 초안 검사: ${v.why}` };
      const over = exceedsUser(v.value, this.context(s, ""), s.year);
      // i18n-ignore — 모델에 넘기는 까닭·메모(로그)
      if (over) return { r, problem: `모습 초안이 들은 말을 넘음: ${over}` };
    }
    // i18n-ignore — 모델에 넘기는 까닭·메모(로그)
    if (nx.mode === "propose" && nx.key === "direction" && this.decorate(s, nx.key, nx.mode, r).choices.length < 1) return { r, problem: "방향 후보가 검사를 못 넘음" };
    // i18n-ignore — 모델에 넘기는 까닭·메모(로그)
    if (nx.key === "goals" && nx.mode === "ask" && r.choices.length && this.decorate(s, nx.key, nx.mode, r).choices.length < 1) return { r, problem: "목표 후보가 검사를 못 넘음" };
    return { r, problem: null };
  }

  /**
   * 다음 말 내기(O-28): turn 답이 다음 차례에 맞으면 그대로 → 아니면 까닭을 붙여 write 로 한 번 다시 → 그래도 안 되면 대본.
   * 까닭은 로그에 구체적으로 남긴다(「계획 인터뷰 대본으로(vision:돈·explore): turn: 맨손 추상 질문 / write: …」).
   * modelOk=false 면(turn 이 두 번 실패·늦음) write 도 부르지 않는다 — 사용자를 더 기다리게 하지 않는다.
   */
  private async speak(s: State, nx: { key: string; mode: TurnMode }, out: InterviewerOutput | null, kind: TurnKind, text: string, o: { note?: string | null; modelOk?: boolean } = {}): Promise<void> {
    if (nx.key === "gate" || (nx.key === "measures" && nx.mode === "ask")) return this.ask(s, nx.key, nx.mode, null, "fixed", text);
    // 목표 차례(O-28): 이번 후보를 낼 영역을 서버가 정해 넘긴다 — 모델이 영역을 건너뛰거나 되풀이하지 않게
    const ga = nx.key === "goals" ? this.goalArea(s) : null;
    if (ga) {
      const rest = s.areas.filter((a) => !(s.goalDone ?? []).includes(a));
      const g =
        nx.mode === "propose"
          // i18n-ignore — 모델에 넘기는 까닭·메모(로그)
          ? `목표 차례: 사용자가 모르겠다·귀찮다고 했다. 판정 없이 받고, 「${ga}」 영역의 작은 목표 하나를 proposal 에 넣어 「이대로 둘까요?」로 묻는다(보기는 앱이 「이대로 좋아요 · 올해는 안 정하기」를 붙인다).`
          // i18n-ignore — 모델에 넘기는 까닭·메모(로그)
          : `목표 차례: 이번 후보는 「${ga}」 영역 하나만(남은 영역 ${rest.join("·")}). 데이터 기준선이 있으면 「지금 → 목표」로.`;
      o = { ...o, note: [o.note, g].filter(Boolean).join(" ") };
    }
    const tries: string[] = [];
    if (out) {
      // i18n-ignore — 모델에 넘기는 까닭·메모(로그)
      if (out.kind !== kind) tries.push(`turn: 종류 ${out.kind}≠${kind}`);
      else {
        const c = this.replyProblem(s, nx, out.reply);
        if (!c.problem) return this.ask(s, nx.key, nx.mode, c.r, "model", text);
        tries.push(`turn: ${c.problem}`);
      }
    }
    if (this.model && o.modelOk !== false) {
      // i18n-ignore — 모델에 넘기는 까닭·메모(로그)
      const fix = tries.length ? `앞서 쓴 말이 앱 규칙에 걸렸다(${tries.join("; ")}). 이 까닭을 고쳐 다시 써라.` : null;
      const wr = await this.callModel(this.modelInput(s, "write", text, { decided: { kind, next: this.next(s, nx.key, nx.mode), ...(o.note || fix ? { note: [o.note, fix].filter(Boolean).join(" ") } : {}) } }));
      if (wr) {
        const c = this.replyProblem(s, nx, wr.reply);
        if (!c.problem) return this.ask(s, nx.key, nx.mode, c.r, "model", text);
        tries.push(`write: ${c.problem}`);
      // i18n-ignore — 모델에 넘기는 까닭·메모(로그)
      } else tries.push("write: 답 없음");
    }
    if (this.model) this.log(`계획 인터뷰 대본으로(${nx.key}·${nx.mode}): ${tries.join(" / ") || "모델 실패"}`);
    this.ask(s, nx.key, nx.mode, null, "script", text);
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

  /** 지난 계획 줄(recap 요약) */
  private savedLines(): string[] {
    const life = this.plan.life();
    return [
      ...life.areas.map((a) => `· ${a.name} — ${a.vision.trim() || tr("coreWork.planDataIvEmpty")}`),
      ...(life.direction.trim() ? [tr("coreWork.planDataIvDirectionLine", { text: life.direction.trim() })] : []),
    ];
  }

  /** 데이터 요약(시작 때 한 번 — 읽기만). 실패해도 인터뷰는 돈다 */
  private makeBrief(): DataBrief | null {
    try {
      const on = today(this.now());
      const goals = this.plan.list({ level: "year", date: on }).map((g) => ({
        text: g.text,
        progress: g.progress.kind === "count" ? g.progress.text : g.status === "done" ? tr("coreWork.planDataIvBriefDone") : tr("coreWork.planDataIvBriefChecking"),
      }));
      return buildBrief(this.repo.db, on, goals);
    } catch (e) {
      this.log(`계획 인터뷰 데이터 요약 실패(없이 진행): ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  }

  /** 지난 계획 「그대로 / 다시 보기」 첫 화면(fixed) */
  private recapTurn(s: State): Reply {
    const life = this.plan.life();
    return {
      lead: tr("coreWork.planDataIvRecapLead", { year: s.year }),
      question: tr("coreWork.planDataIvRecapQuestion"),
      target: "recap",
      choices: [
        ctlChoice(KEEP_ALL, tr("coreWork.planDataIvKeepAll"), tr("coreWork.planDataIvKeepAllDesc")), ...life.areas.map((a) => ({ label: a.name, ...(a.vision.trim() ? { description: a.vision.trim().slice(0, 60) } : {}) }))],
    };
  }

  /** 시작(threadId 에 인터뷰가 있으면 이어 간다 — 새 메시지 없음). 첫 질문은 앱 화면(fixed — 빠르게) */
  async start(input: unknown = {}): Promise<{ resumed: boolean; interview: InterviewView }> {
    const f = check(StartSchema, input ?? {});
    if (f.threadId) {
      const old = this.load(f.threadId);
      if (old) return { resumed: true, interview: this.view(old) };
      if (!this.repo.getThread(f.threadId)) throw new PlanError("not_found", tr("coreWork.planDataIvNoThread", { id: f.threadId }));
    }
    const year = f.year ?? this.defaultYear();
    const thisYear = Number(today(this.now()).slice(0, 4));
    if (year !== thisYear && year !== thisYear + 1) throw new PlanError("invalid", tr("coreWork.planDataIvBadYear", { a: thisYear, b: thisYear + 1 }));
    const scope = f.scope ?? "all";
    const threadId = f.threadId ?? this.repo.createThread(scope === "year" ? tr("coreWork.planDataIvThreadYear", { year }) : tr("coreWork.planDataIvThread")).id;
    const at = this.iso();
    const life = this.plan.life();
    const recap = scope !== "year" && life.areas.some((a) => a.vision.trim());
    const s: State = {
      v: 3,
      threadId,
      scope,
      year,
      step: scope === "year" ? "goals" : recap ? "recap" : "areas",
      areas: recap ? life.areas.map((a) => a.name) : [],
      visions: {},
      direction: null,
      goals: [],
      slots: {},
      turn: null,
      brief: this.makeBrief(),
      notes: {},
      recap,
      paused: false,
      lastKind: null,
      answered: 0,
      startedAt: at,
      updatedAt: at,
      confirmedAt: null,
    };
    const first = this.nextOpen(s)!;
    if (first === "recap") this.ask(s, first, "recap", this.recapTurn(s), "fixed");
    else this.ask(s, first, "ask", null, first === "areas" ? "fixed" : "script", "", true);
    this.save(s);
    this.repo.setKv(LATEST_KEY, threadId);
    this.repo.audit("me", "plan.interview.start", `thread:${threadId}`, { scope, year, recap, facts: s.brief?.facts.length ?? 0 });
    return { resumed: false, interview: this.view(s) };
  }

  private async locked<T>(threadId: string, f: () => Promise<T>): Promise<T> {
    if (this.busy.has(threadId)) throw new InterviewError("busy", tr("coreWork.planDataIvBusy"));
    this.busy.add(threadId);
    try {
      return await f();
    } finally {
      this.busy.delete(threadId);
    }
  }

  /**
   * 지난 계획 답(O-28): 고른 영역만 다시 보고, 고르지 않은 영역은 지난번 모습을 지킨다(by keep). 다 그대로면 방향도 지킨다.
   * 알아듣지 못한 말은 같은 화면을 다시(칸은 그대로).
   */
  private async recapAnswer(s: State, raw: string | string[], text: string): Promise<void> {
    const life = this.plan.life();
    const names = life.areas.map((a) => a.name);
    const items = (Array.isArray(raw) ? raw.map((x) => squash(x)).filter(Boolean) : []).filter((x) => !isControlWord(x));
    let pick: string[] | null = null;
    let extra: string[] = [];
    const keepAll = (x: string) => x === KEEP_ALL || x === tr("coreWork.planDataIvKeepAll") || isKeepText(x) || /^(전부|다|모두)\s*그대로/.test(x);
    if (items.some(keepAll) || (!items.length && keepAll(text))) pick = [];
    else if (items.length) {
      pick = items.filter((x) => names.includes(x));
      extra = parseAreaNames(items.filter((x) => !names.includes(x) && !keepAll(x)), MAX_AREAS);
    } else if (/(전부|다|모두)\s*다시/.test(text)) pick = names;
    else {
      const hit = names.filter((n) => text.includes(n));
      if (hit.length && !localKind(text)) pick = hit;
    }
    if (!pick) {
      s.lastKind = localKind(text) ?? "partial";
      this.ask(s, "recap", "recap", { ...this.recapTurn(s), lead: tr("coreWork.planDataIvRecapRetry") }, "fixed", text);
      return;
    }
    s.lastKind = "answer";
    this.setAreas(s, [...names, ...extra.filter((x) => !names.includes(x))]);
    for (const a of life.areas) {
      // 모습이 비어 있던 영역은 고르지 않아도 다시 본다(빈 칸을 「그대로」 둘 수는 없다)
      if (pick.includes(a.name) || !a.vision.trim()) continue;
      if (a.vision.trim()) s.visions[a.name] = { statement: a.vision.trim(), quote: tr("coreWork.planDataIvKeptQuote"), by: "keep" };
      this.slot(s, `vision:${a.name}`).status = a.vision.trim() ? "set" : "held";
    }
    if (!pick.length && !extra.length && life.direction.trim() && life.areas.every((a) => a.vision.trim())) {
      s.direction = { statement: life.direction.trim(), quote: tr("coreWork.planDataIvKeptQuote"), by: "keep" };
      this.slot(s, "direction").status = "set";
    }
    this.slot(s, "recap").status = "set";
    const nx = this.advance(s);
    if (!nx) return this.makeDraft(s);
    // 모습이 빈 영역은 「그대로」가 아니다(다시 본다) — 「취미·놀이는 그대로 둘게요」라 해 놓고 취미를 묻던 일(O-28 검토)
    const kept = life.areas.filter((a) => !pick!.includes(a.name) && a.vision.trim()).map((a) => a.name);
    const again = life.areas.filter((a) => !pick!.includes(a.name) && !a.vision.trim()).map((a) => a.name);
    await this.speak(s, nx, null, "answer", text, {
      // i18n-ignore — 모델에 넘기는 메모
      note: `사용자가 지난 계획에서 ${pick.length || extra.length ? `「${[...pick, ...extra].join("·")}」만 다시 보고` : "전부 그대로 두고"}${kept.length ? ` 「${kept.join("·")}」은 그대로 두기로 했다` : ""}.${again.length ? ` 「${again.join("·")}」은 지난번 모습이 비어 있어 앱이 다시 묻는다(그대로 둔다고 말하지 않는다).` : ""} lead 한 문장으로 이것을 짧게 받고 다음 차례를 묻는다.`,
    });
  }

  /**
   * 사용자 말 한 번 → 가르기 → (답이면) 칸 쓰기·들은 답 적기 → 다음 질문(또는 초안).
   * intent: choice(보기를 고름 — 답으로 본다) · dont_know(「잘 모르겠어요」 낱말) · skip(「나중에」 낱말).
   * O-28: 영역 모습 칸은 바로 묻지 않는다 — explore 답은 들은 답(notes)에 적고, 충분히 들으면 OTTO 가 모습 초안을 내민다(propose).
   */
  answer(threadId: string, input: unknown): Promise<InterviewView> {
    return this.locked(threadId, async () => {
      const s = this.must(threadId);
      if (s.step === "draft" || s.step === "confirmed" || !s.turn) throw new InterviewError("conflict", s.step === "confirmed" ? tr("coreWork.planDataIvConfirmed") : tr("coreWork.planDataIvQuestionsDone"));
      const f = check(AnswerSchema, input);
      const t = s.turn;
      if (f.questionId !== undefined && f.questionId !== t.id) throw new InterviewError("conflict", tr("coreWork.planDataIvOtherQuestion"));
      let raw: string | string[] = f.answer;
      let text = squash(Array.isArray(raw) ? raw.join(", ") : raw);
      if (!text) throw new PlanError("invalid", tr("coreWork.planDataIvEmptyAnswer"));
      const key = t.target;
      s.answered++;
      const ownChoice = (x: string): boolean => t.choices.some((c) => squash(c.value ?? c.label) === squash(x) || squash(c.label) === squash(x));
      // 목표 후보 여럿 고르기(O-28): 지금 보기는 바로 적고, 적은 말은 글 답으로 모델에 넘긴다
      let picked: string[] = [];
      if (f.intent === "choice" && t.multi && key === "goals") {
        const items = (Array.isArray(raw) ? raw : [raw]).map((x) => squash(x)).filter(Boolean);
        picked = items.filter(ownChoice).map((x) => t.choices.find((c) => squash(c.label) === x || squash(c.value ?? c.label) === x)!).map((c) => c.value ?? c.label);
        const others = items.filter((x) => !ownChoice(x));
        if (others.length) {
          raw = others.join("\n");
          text = squash(others.join(", "));
          delete f.intent;
        }
      } else if (f.intent === "choice" && !t.multi && !ownChoice(text)) {
        // 보기 고르기(choice)는 지금 차례의 보기일 때만 믿는다 — 아니면 글로 본다(「그대로 적기」가 모습 칸에 적힌 일 — 검토 2026-12-10)
        delete f.intent;
      }

      // 1부 끝(gate): 정해진 보기 — 명시적인 예·보기 고르기만 2부로, 그 밖은 같은 보기를 다시
      if (key === "gate") {
        this.say(threadId, "user", text, { slot: key, kind: "answer" });
        await this.gate(s, text, f.intent);
        this.save(s);
        return this.view(s);
      }
      if (key === "outcome") {
        // WOOP Outcome(O-28): 답이면 장애물 질문의 재료로만 두고(저장 안 함), 모르겠어요·나중에도 넘어간다. 질문·메타만 한 번 다시
        const k0 = f.intent === "choice" ? null : (f.intent === "skip" ? "skip" : f.intent === "dont_know" ? "dont_know" : localKind(text));
        this.say(threadId, "user", text, { slot: key, kind: k0 ?? "answer" });
        s.lastKind = k0 ?? "answer";
        const st0 = this.slot(s, key);
        if ((k0 === "question_or_meta" || k0 === "off_topic") && st0.metas < 1) {
          st0.metas++;
          this.ask(s, key, "reask", null, "script", text);
        } else {
          if (!k0 && validateObstaclePart(text).ok) s.outcome = text.slice(0, 200);
          st0.status = "set";
          const nx = this.advance(s);
          if (!nx) this.makeDraft(s);
          // i18n-ignore — 모델에 넘기는 메모
          else await this.speak(s, nx, null, k0 ?? "answer", text, { note: s.outcome ? `사용자가 바란 연말 결과: 「${s.outcome}」. 이걸 짧게 반영하고, 그 결과를 막을 만한 내 안의 장면을 묻는다(WOOP Obstacle).` : null });
        }
        this.save(s);
        return this.view(s);
      }
      if (key === "recap") {
        this.say(threadId, "user", text, { slot: key, kind: "answer" });
        await this.recapAnswer(s, raw, text);
        this.save(s);
        return this.view(s);
      }

      const st = this.slot(s, key);
      const area = key.startsWith("vision:") ? key.slice(7) : null;
      // 0. 「이렇게 적어 둘까요?」 차례: 그대로 적기 → 쓴다 · 다시 말하기 → 같은 칸을 다시 · 그 밖의 말은 원래 칸에 대한 새 말
      const pend = t.mode === "confirm" ? (s.pending ?? null) : null;
      if (t.mode === "confirm") {
        s.pending = null;
        t.mode = pend?.mode ?? "ask";
      }
      const accept = !!pend && f.intent !== "dont_know" && f.intent !== "skip" && (text === KEEP_AS_IS || isYesText(text));
      if (pend && !accept && /^다시(\s*말|\s*할|$)/.test(text) && coreLen(text) <= 10) {
        this.say(threadId, "user", text, { slot: key, kind: "retry" });
        s.lastKind = null;
        const base = scriptTurn(this.info(s, key), pend.mode, this.ctx(s, false, key), "");
        this.ask(s, key, pend.mode, { ...base, lead: tr("coreWork.planDataIvHearAgain") }, "script", text);
        this.save(s);
        return this.view(s);
      }
      // O-28 「올해는 안 정하기」: 목표로 적지 않고 다음 영역 후보로(영역 수만큼 넘기면 목표 칸을 닫는다)
      if (key === "goals" && squash(text) === SKIP_AREA_GOAL) {
        this.say(threadId, "user", text, { slot: key, kind: "skip_area" });
        s.lastKind = "answer";
        this.finishGoalArea(s);
        // 남은 영역이 있으면 그 영역 후보, 없으면 목표 칸을 닫는다(목표가 하나도 없으면 보류)
        const nx = this.goalArea(s) ? { key, mode: (s.goals.length ? "more" : "ask") as TurnMode } : (s.goals.length ? (st.status = "set") : this.close(s, key), this.advance(s));
        if (!nx) this.makeDraft(s);
        // i18n-ignore — 모델에 넘기는 메모
        else await this.speak(s, nx, null, "answer", text, { note: "사용자가 방금 영역의 목표는 올해 안 정하기로 했다. 판정 없이 받고, 아직 목표가 없는 다음 영역의 후보를 낸다." });
        this.save(s);
        return this.view(s);
      }
      // O-28 지난번 그대로: 지난 값이 있으면 확인 없이 지키고 넘어간다(「이것도 그대로야」에 「이렇게 적어 둘까요?」가 뜬 일 — 2026-12-11).
      // 모습 초안(propose) 앞의 「그대로」는 초안을 받는다는 말이라 여기서 빼고, 방향 후보 앞의 「그대로」는 지난 방향이다.
      const prev = this.previousValue(s, key);
      if (!pend && f.intent !== "choice" && f.intent !== "dont_know" && f.intent !== "skip" && (t.mode !== "propose" || key === "direction") && prev && isKeepText(text)) {
        this.say(threadId, "user", text, { slot: key, kind: "keep" });
        if (area) s.visions[area] = { statement: prev, quote: text, by: "keep" };
        else s.direction = { statement: prev, quote: text, by: "keep" };
        st.status = "set";
        s.lastKind = "answer";
        const nx = this.advance(s);
        if (!nx) this.makeDraft(s);
        // i18n-ignore — 모델에 넘기는 메모
        else await this.speak(s, nx, null, "answer", text, { note: `사용자가 「${this.info(s, key).label}」을 지난번 그대로(「${prev.slice(0, 60)}」) 두기로 했다. lead 한 문장으로 그대로 둔다고만 받고 다음 차례를 묻는다.` });
        this.save(s);
        return this.view(s);
      }
      // O-28 초안 받아들이기: 「맞아」「좋아」「그대로」 = 내민 초안(첫 보기)을 고른 것
      if (t.mode === "propose" && !f.intent && !pend && isAcceptText(text)) {
        const v = t.proposal ?? t.choices[0]?.value ?? null;
        if (v) {
          f.intent = "choice";
          raw = v;
        }
      }
      const exploring = !!area && t.mode !== "propose" && t.mode !== "hypotheses" && t.mode !== "confirm";

      let kind: TurnKind;
      let out: InterviewerOutput | null = null;
      let wroteTarget = false;
      let noted = false;
      let thenDrop = false;
      let modelOk = true;
      let flowText = text;
      const w: WriteCtx = { by: "script", goalsDone: false, why: null };
      const writeText = f.intent === "choice" ? squash(Array.isArray(raw) ? raw.join(", ") : raw) : text;
      if (accept) {
        kind = "answer";
        flowText = pend!.text;
        this.say(threadId, "user", text, { slot: key, kind: "confirm" });
        for (const u of pend!.updates) if ((await this.applyUpdate(s, u, key, "answer", pend!.text, w)) === "target") wroteTarget = true;
      } else if (key.startsWith("obstacle:") && f.intent === "choice" && writeText === THEN_DROP) {
        // 할 일 추천을 「빼기」: then 은 비워 두고 이 장애물 칸을 마친다
        kind = "answer";
        this.say(threadId, "user", text, { slot: key, kind });
        thenDrop = true;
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
          if (!out) modelOk = false;
        }
        kind = guard ?? (f.intent === "choice" ? "answer" : (out?.kind ?? "answer"));
        // 모델이 answer 인데 글 가드가 답이 아니라고 하면 가드가 이긴다(실패 사례 회귀 — O-26)
        this.say(threadId, "user", text, { slot: key, kind });

        if (exploring && (kind === "answer" || kind === "partial")) {
          // 2a. O-28 영역 살피기: 답은 들은 답(notes)에 — 모습 칸은 아직 쓰지 않는다(OTTO 가 나중에 초안)
          // 글 답은 모습 칸 검사(자모·알 수 없는 글·영역 이름만·화면 낱말)를 넘어야 들은 답 — 「ㅇㅇ」「건강」이 초안 재료가 된 일(2026-12-11 시험)
          if (f.intent === "choice" ? !isControlWord(writeText) : !looksLikeNonAnswer(writeText) && !isControlWord(writeText) && !isKeepText(writeText) && validateVision(writeText, area!).ok) {
            (s.notes![area!] ??= []).push({ q: [t.lead, t.question].filter(Boolean).join(" ").slice(0, 300), a: writeText.slice(0, 600) });
            noted = true;
          }
        } else if (WRITING_KINDS.includes(kind)) {
          // 2b. 칸 쓰기(answer·partial·correction 만). 보기 고르기는 바로, 모델 정리는 검사 뒤, 모델 없이 받은 글은 「적어 둘까요?」 뒤
          let raw0 = false;
          if (f.intent === "choice") {
            for (const u of this.scriptUpdates(s, key, writeText, raw, t.mode, true)) if ((await this.applyUpdate(s, u, key, kind, writeText, w)) === "target") wroteTarget = true;
          } else if (out) {
            w.by = "model";
            for (const u of out.updates) if ((await this.applyUpdate(s, u, key, kind, text, w)) === "target") wroteTarget = true;
            if (!wroteTarget && w.why) this.log(`계획 인터뷰 모델 정리 버림(${key}): ${w.why}`);
            raw0 = !wroteTarget && kind === "answer";
          } else raw0 = true;
          const doneWord = key === "goals" && t.mode === "more" && isDoneText(text);
          if (raw0 && !wroteTarget && !doneWord && key !== "measures" && !picked.length) {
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
      // 여럿 고른 목표 후보는 지금 보기라 바로 적는다
      if (picked.length) {
        for (const p of picked) if ((await this.applyUpdate(s, { slot: "goals", goals: [{ text: p, quote: p }] }, key, "answer", p, { by: "script", goalsDone: false, why: null })) === "target") wroteTarget = true;
        if (wroteTarget && (kind === "partial" || kind === "dont_know" || kind === "skip")) kind = "answer";
      }
      s.lastKind = kind;

      // 3. 차례
      let nextKey: string | null = key;
      let mode: TurnMode = t.mode;
      const og = key.startsWith("obstacle:") ? this.goalOf(s, key) : undefined;
      const thenOpen = !!og?.obstacle?.if && og.obstacle.if !== NO_OBSTACLE && !og.obstacle.then;
      if (thenDrop) {
        st.status = "set";
        nextKey = null;
      } else if (thenOpen && (kind === "dont_know" || kind === "skip") && t.mode !== "propose" && !wroteTarget) {
        // 할 일 질문에서 「대충 해줘/모르겠어」(O-28 평가 r3-fresh #32): 빈 then 으로 닫지 않고 첫 후보를 이대로/빼기로(목표와 같은 C24-3)
        const cand = t.choices.map((c) => c.value ?? c.label).find((v) => v !== THEN_DROP && !isControlWord(v) && !isSituationText(v) && validateObstaclePart(v).ok);
        if (cand) {
          this.ask(s, key, "propose", { lead: tr("coreWork.planDataIvPickForYou"), question: tr("coreWork.planDataIvPickForYouQuestion", { if: og!.obstacle!.if }), target: key, choices: [], proposal: cand }, "script", text);
          this.save(s);
          return this.view(s);
        }
        st.status = "set";
        nextKey = null;
      } else if (thenOpen && t.mode === "propose" && kind === "dont_know") {
        st.status = "set";
        nextKey = null;
      } else if (noted) {
        // O-28: 충분히 들었으면(모델이 ready, 또는 상한) 모습 초안, 아니면 다음 구체 질문
        const n = s.notes![area!]!.length;
        const seqLen = this.model ? EXPLORE_MAX : Math.min(EXPLORE_MAX, scriptTurnCount(area!, s));
        const ready = n >= EXPLORE_MIN && (!!out?.ready || out?.reply.mode === "propose");
        st.last = text;
        mode = n >= seqLen || ready ? "propose" : "explore";
      } else if (key === "measures") {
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
          // 영역마다 목표 하나 — 적었으면 다음 영역 후보로, 남은 영역이 없으면 목표 칸을 마친다(O-28)
          const areaMode = !!this.goalArea(s);
          if (areaMode) this.finishGoalArea(s);
          if (w.goalsDone || s.goals.length >= GOAL_SOFT_CAP || (areaMode && !this.goalArea(s))) st.status = "set";
          else mode = "more";
        } else if (key.startsWith("obstacle:") && this.goalOf(s, key)?.obstacle?.if !== NO_OBSTACLE && !this.goalOf(s, key)?.obstacle?.then) {
          mode = "plan";
        } else st.status = "set";
        if (st.status === "set") nextKey = null;
      } else if (key.startsWith("obstacle:") && t.mode === "plan" && isNoneText(text)) {
        st.status = "set";
        nextKey = null;
      } else if (key === "goals" && kind === "dont_know" && this.goalArea(s)) {
        // O-28 「귀찮아 대충 해줘」「모르겠어」: 목표 칸을 닫지 않는다 — 남은 영역마다 추천 하나(이대로·고치기·안 정하기, 플레이북 C24-3).
        // 추천 앞에서 또 모르겠다면 그 영역은 안 정하기로 넘기고 다음 영역 추천
        if (t.mode === "propose") this.finishGoalArea(s);
        if (this.goalArea(s)) mode = "propose";
        else {
          if (s.goals.length) st.status = "set";
          else this.close(s, key);
          nextKey = null;
        }
      } else if (key === "goals" && t.mode === "more" && (kind === "skip" || isDoneText(text) || kind === "dont_know")) {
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
      } else if (t.mode === "propose" && kind !== "dont_know") {
        // 초안에 대한 말인데 초안을 고친 문장이 못 나왔다 — 고친 초안을 한 번 더(두 번까지), 그다음은 보류
        st.probes++;
        if (st.probes > PROBE_BUDGET) {
          this.close(s, key);
          nextKey = null;
        } else mode = out?.reply.mode === "explore" && area ? "explore" : "propose";
      } else if (area && (kind === "dont_know" || kind === "partial") && (s.notes?.[area]?.length ?? 0) > 0 && t.mode !== "propose") {
        // 들은 답이 있는 영역에서 「모르겠어요」: 한 번은 형식을 바꿔 묻고, 그다음은 들은 것으로 초안
        st.probes++;
        mode = st.probes >= PROBE_BUDGET ? "propose" : "reframe";
      } else {
        const pm = this.probeMode(s, key, kind, text);
        st.last = text;
        if (pm) mode = pm === "scene" && area ? "explore" : pm;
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
      // 4. 다음 말: turn 답이 맞으면 그대로, 아니면 까닭을 붙여 write 로 다시, 그래도 안 되면 대본
      const note = w.why ? `칸에 넣지 못한 까닭: ${w.why}` : null; // i18n-ignore — 모델에 넘기는 메모
      await this.speak(s, nx, out, kind, text, { note, modelOk: modelOk || !!f.intent });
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
    const area = key.startsWith("vision:") ? key.slice(7) : null;
    const n = area ? (s.notes?.[area]?.length ?? 0) : 0;
    if (area && t.mode !== "propose" && t.mode !== "hypotheses") {
      // O-28 영역 살피기: 답이면 다음 구체 질문(written) 또는 — 충분하면 — 모습 초안(ready). 상한이면 초안만
      const ready = this.next(s, key, "propose");
      const more = this.next(s, key, "explore");
      return {
        ...(n + 1 >= EXPLORE_MAX ? { written: ready } : { written: more, ...(n + 1 >= EXPLORE_MIN ? { ready } : {}) }),
        partial: n + 1 >= EXPLORE_MAX ? ready : more,
        dont_know: st.probes + 1 >= PROBE_BUDGET && n > 0 ? ready : this.next(s, key, "reframe"),
        question_or_meta: this.next(s, key, "reask"),
        off_topic: this.next(s, key, "reask"),
        ...(after() ? { skip: after()! } : {}),
      };
    }
    const written: TurnNext | undefined =
      // i18n-ignore — 모델에 넘기는 차례 설명
      key === "goals" ? this.next(s, "goals", "more") : key === "areas" ? { key: "vision:<고른 첫 영역>", label: "첫 영역의 모습", mode: "explore", explain: "고른 영역 가운데 첫 영역의 요즘 장면부터 묻는다" } : after();
    const probe = (k: TurnKind): TurnNext | undefined => {
      if (this.hasContent(s, key)) return after();
      const p = st.probes + 1;
      if (p > PROBE_BUDGET) return after();
      return this.next(s, key, p === PROBE_BUDGET ? "hypotheses" : k === "dont_know" ? "reframe" : "scene");
    };
    return {
      ...(written ? { written } : {}),
      ...(t.mode === "propose" ? { partial: this.next(s, key, "propose") } : probe("partial") ? { partial: probe("partial")! } : {}),
      ...(probe("dont_know") ? { dont_know: probe("dont_know")! } : {}),
      question_or_meta: st.metas + 1 >= META_BUDGET ? (after() ?? this.next(s, key, "reask")) : this.next(s, key, "reask"),
      off_topic: this.next(s, key, "reask"),
      ...(after() ? { skip: after()! } : {}),
      ...(t.mode === "more" ? { written: this.next(s, "goals", "more") } : {}),
    };
  }

  /**
   * 1부 끝 보기: 2부 시작 · 보류한 칸 먼저 · 오늘은 여기까지.
   * 넘어가는 것은 명시적인 예(isYesText)나 「2부 시작」 보기뿐 — 그 밖의 말(질문·불평·모르겠어요)은 2부가 무엇인지 한 문장과 같은 보기를 다시 보인다.
   * 2부 첫 질문(목표 후보)은 모델이 쓴다(1부 모습·데이터 기준선을 이어 받아).
   */
  private async gate(s: State, text: string, intent?: string): Promise<void> {
    const pick = squash(text);
    const meta = isMetaText(pick);
    if (yesNoGate.isHeld(pick) && !meta && (intent === "choice" || coreLen(pick) <= 12)) {
      this.reopenHeld(s, 1);
    } else if (yesNoGate.isPause(pick) && !meta && !isYesText(pick) && coreLen(pick) <= 20) {
      s.paused = true;
      this.say(s.threadId, "assistant", tr("coreWork.planDataIvPaused"), { slot: "gate", kind: "pause" });
      return;
    } else if ((intent === "choice" && /2부/.test(pick)) || isYesText(pick)) {
      this.slot(s, "gate").status = "set";
      s.lastKind = "answer";
    } else {
      s.lastKind = localKind(pick) ?? "partial";
      this.ask(s, "gate", "gate", null, "fixed", text || " ");
      return;
    }
    s.paused = false;
    const nx = this.advance(s);
    if (!nx) return this.makeDraft(s);
    const visions = s.areas.filter((a) => s.visions[a]?.statement).map((a) => `${a}: ${s.visions[a]!.statement}`);
    await this.speak(s, nx, null, "answer", text, {
      note:
        nx.key === "goals"
          ? // i18n-ignore — 모델에 넘기는 메모
            `2부의 첫 질문이다. lead 한 문장으로 2부가 무엇을 하는지(1부 모습을 ${s.year}년 한 해 할 일로 옮기기) 말하고, 첫 영역 하나를 골라 그 모습과 데이터 기준선에서 뽑은 ${s.year}년 목표 후보 2~3개(작게/중간/크게)를 choices 로 낸다. 1부 모습: ${visions.join(" / ") || "(없음)"}`
          : null,
    });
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
      if (s.step === "confirmed") throw new InterviewError("conflict", tr("coreWork.planDataIvConfirmed"));
      const from = (input as { from?: unknown } | null)?.from;
      if (from !== "held" && from !== "here") throw new PlanError("invalid", tr("coreWork.planDataIvBadFrom"));
      if (from === "held") {
        if (!this.reopenHeld(s)) throw new InterviewError("conflict", tr("coreWork.planDataIvNoHeld"));
        if (s.turn?.target === "gate") this.slot(s, "gate").status = "open";
        s.paused = false;
        const nx = this.advance(s)!;
        this.ask(s, nx.key, nx.mode, null, "script");
      } else if (s.paused && s.turn?.target === "gate") {
        await this.gate(s, PART2_START, "choice");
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

  /**
   * 올해 목표의 세는 법: 세는 기간은 올해. 문장이 「주 2회」「한 달에 3번」이면 한 해 몫으로 늘린다(주 ×52, 달 ×12).
   * O-28 함정: 예전엔 period 만 year 로 바꿔 「주 2회 운동」이 「한 해 2번이면 달성」이 됐다(페르소나 평가 2026-12-11).
   */
  private async yearDraft(text: string): Promise<Measure> {
    const m = (await this.plan.draft(text, "year")).measure;
    if (isCheck(m)) return m;
    const per = m.period === "week" ? 52 : m.period === "month" ? 12 : 1;
    return { ...m, period: "year", target: Math.round(m.target * per * 100) / 100 };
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
        tr("coreWork.planDataIvAreasLine", { list: d.areas.map((a) => a.name).join(", ") || tr("coreWork.planDataIvHeld") }),
        ...d.areas.map((a) => `· ${a.name} — ${a.vision || tr("coreWork.planDataIvHeld")}`),
        tr("coreWork.planDataIvDirectionLine", { text: d.direction || tr("coreWork.planDataIvHeld") }),
      ];
    return d.yearGoals.map((g, i) => `${i + 1}. ${g.text} — ${g.explain}${g.obstacle ? ` / ${g.obstacle.then ? `${g.obstacle.if} → ${g.obstacle.then}` : g.obstacle.if}` : ""}`);
  }

  private makeDraft(s: State): void {
    s.step = "draft";
    s.turn = null;
    s.paused = false;
    const lines = [...(s.scope !== "year" ? this.summaryLines(s, 1) : []), ...(s.scope !== "life" ? [tr("coreWork.planDataIvGoalsHeader", { year: s.year }), ...this.summaryLines(s, 2)] : [])];
    const held = this.buildDraft(s).held;
    this.say(
      s.threadId,
      "assistant",
      `${tr("coreWork.planDataIvDraftMade")}${held.length ? tr("coreWork.planDataIvDraftHeld", { count: held.length }) : ""}\n${lines.join("\n")}`,
      { step: "draft" },
    );
  }

  private recap(s: State): string[] {
    const d = this.buildDraft(s);
    const vs = d.areas.filter((a) => a.vision).length;
    const l1 =
      s.scope === "year"
        ? tr("coreWork.planDataIvDirectionLine", { text: d.direction || tr("coreWork.planDataIvNotYet") })
        : d.areas.length || d.direction
          ? tr("coreWork.planDataIvRecapPart1", { direction: d.direction ? `「${d.direction}」` : tr("coreWork.planDataIvNotYetParen"), areas: d.areas.length, visions: vs })
          : tr("coreWork.planDataIvRecapPart1None");
    const l2 =
      s.scope === "life"
        ? tr("coreWork.planDataIvRecapGoalsOut")
        : d.yearGoals.length
          ? tr("coreWork.planDataIvRecapGoals", { year: s.year, count: d.yearGoals.length, list: d.yearGoals.map((g) => g.text).join(" · ") })
          : tr("coreWork.planDataIvRecapGoalsNone", { year: s.year });
    const l3 = d.held.length
      ? tr("coreWork.planDataIvRecapHeld", { count: d.held.length, list: d.held.map((h) => h.label).join(", ") })
      : s.turn
        ? tr("coreWork.planDataIvRecapNext", { label: this.info(s, s.turn.target).label })
        : tr("coreWork.planDataIvRecapAllDone");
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
          proposal: t.proposal ?? null,
          source: t.source ?? null,
          ...(t.target.startsWith("vision:") ? { area: t.target.slice(7) } : {}),
          ...(t.target === "measures" ? { goals: s.goals.map((g) => ({ id: g.id, text: g.text, explain: explain(g.measure) })) } : {}),
        }
      : null;
    const done = order.filter((k) => this.status(s, k) !== "open").length;
    const ahead = s.scope !== "life" && !s.goals.length && s.step !== "draft" && s.step !== "confirmed";
    return {
      threadId: s.threadId,
      scope: s.scope,
      year: s.year,
      step: s.step,
      phase: cur ? phaseOfKey(cur) : s.scope === "life" ? 1 : 2,
      question,
      draft: this.buildDraft(s),
      // 목표가 아직 없으면 세는 법·장애물 차례가 order 에 없다 — 걸음 수가 「7/7」로 끝나 보이던 일(O-28 검토) → 자리만 미리 보인다
      steps: [
        ...order.map((k) => ({ key: k, label: this.info(s, k).label, phase: phaseOfKey(k), status: this.status(s, k), current: k === cur })),
        ...(ahead ? [{ key: "measures", label: tr("coreWork.planDataIvMeasuresLabel"), phase: 2 as const, status: "open" as const, current: false }, { key: "obstacles", label: tr("coreWork.planDataIvObstaclesStep"), phase: 2 as const, status: "open" as const, current: false }] : []),
      ],
      recap: this.recap(s),
      paused: s.paused,
      lastKind: s.lastKind,
      progress: { done, total: order.length + (ahead ? 2 : 0) },
      closing: s.step === "draft" ? closingLines(s) : null,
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
      throw new PlanError("invalid", tr("coreWork.planDataIvMeasureNth", { n: i + 1, message: e instanceof MeasureError ? e.message : String(e) }));
    }
    return isCheck(m) ? m : { ...m, period: "year" };
  }

  /** 초안 고치기(초안 단계에서만): 준 칸을 통째로 바꾼다. 사용자가 고친 글은 사용자 말이라 그대로 받는다(O-03 「사용자는 고치기만」) */
  editDraft(threadId: string, patch: unknown): Promise<InterviewView> {
    return this.locked(threadId, async () => {
      const s = this.must(threadId);
      if (s.step !== "draft") throw new InterviewError("conflict", s.step === "confirmed" ? tr("coreWork.planDataIvConfirmed") : tr("coreWork.planDataIvQuestionsLeft"));
      const f = check(DraftPatchSchema, patch);
      if (s.scope === "year" && (f.direction !== undefined || f.areas !== undefined)) throw new PlanError("invalid", tr("coreWork.planDataIvYearOnly"));
      if (s.scope === "life" && f.yearGoals !== undefined) throw new PlanError("invalid", tr("coreWork.planDataIvLifeOnly"));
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
      if (s.step === "confirmed") throw new InterviewError("conflict", tr("coreWork.planDataIvConfirmed"));
      if (s.step !== "draft") throw new InterviewError("conflict", tr("coreWork.planDataIvQuestionsLeft"));
      const before = this.plan.life();
      const direction = s.direction?.statement.trim() || before.direction;
      const names = s.areas.length ? s.areas : before.areas.map((a) => a.name);
      const areas = names.map((n) => ({ name: n, vision: s.visions[n]?.statement.trim() || before.areas.find((a) => a.name === n)?.vision || "" }));
      if (s.scope === "life" && !direction.trim() && !areas.length) throw new PlanError("invalid", tr("coreWork.planDataIvNeedLife"));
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
      this.say(threadId, "assistant", `${tr("coreWork.planDataIvSaved")}${made.length ? tr("coreWork.planDataIvSavedGoals", { count: made.length }) : ""}`, { step: "confirmed" });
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

/** 모델 없을 때 영역 하나에 묻는 대본 질문 수(질문열 길이) */
function scriptTurnCount(area: string, s: { brief?: DataBrief | null }): number {
  return areaSeq(area, factsFor(s.brief, area)).length;
}

const clip = (t: string, n: number): string => (t.length <= n ? t : `${t.slice(0, n - 1)}…`);

/**
 * 끝맺음 세 줄(O-28, 플레이북 규칙 34 · SFBT 매뉴얼 Session-ending message p.30–31):
 * 들은 장면을 짚은 인정 한 줄 + 바라는 방향 확인 한 줄 + 이번 주 「해 보기」(장애물 then 이 있으면 그것) 또는 「알아채 보기」 하나.
 */
export function closingLines(s: Pick<State, "areas" | "notes" | "direction" | "goals">): string[] {
  const out: string[] = [];
  const heard = s.areas.map((a) => ({ a, n: (s.notes?.[a] ?? []).at(-1) })).find((x) => x.n && x.n.a.length >= 4);
  if (heard) out.push(tr("coreWork.planDataIvCloseHeard", { scene: clip(heard.n!.a, 28), area: heard.a }));
  else if (s.goals.length) out.push(tr("coreWork.planDataIvCloseGoals", { count: s.goals.length }));
  if (s.direction?.statement) out.push(tr("coreWork.planDataIvCloseDirection", { direction: clip(s.direction.statement, 40) }));
  const step = s.goals.find((g) => g.obstacle?.then);
  if (step) out.push(tr("coreWork.planDataIvCloseStep", { then: clip(step.obstacle!.then, 30) }));
  else if (s.goals[0]) out.push(tr("coreWork.planDataIvCloseNotice", { goal: clip(s.goals[0].text, 30) }));
  return out;
}
