// 계획 탭의 데이터 층(U36). 계획 화면·인터뷰 화면은 여기 한 곳에서만 core API 를 부른다.
//   GET    /api/plan                                  한눈: 주·달·해 목표(진척·상한)와 인생 층(core plan/store.ts overview)
//   POST   /api/plan/measure/draft {text, level}      세는 법 초안(규칙 → 모델 → check) — 확인 줄에 보이는 한 줄
//   POST   /api/plan/goals {text, level, measure, parentId?, date?}   만들기(「맞아요」를 누른 뒤에만). 상한을 넘어도 만든다(cap.overCap)
//                                                     date 는 다가오는 해 덩어리에서 그 해 1/1(F1-1)
//   PATCH  /api/plan/goals/:id {text?, measure?, parentId?, status?}   체크 끝냄·되돌림, 목표 고치기·위 목표 묶기/풀기·내려놓기(dropped) — F1-1
//   DELETE /api/plan/goals/:id                       지우기(F1-1)
//   PUT    /api/plan/life {direction, areas:[{name, vision}]}   인생 층 손 고침(숫자 칸 없음 — F1-1)
//   GET    /api/plan/beats?date=                      진척의 결: 셀 수 있는 목표마다 눈금 칸 값(주 요일 7 · 달 주 칸 · 해 12달 — D2-2)
//   GET    /api/todos?view=open&goal= · view=done&from=&to=   목표에 닿아 있는 할 일(줄기를 켰을 때 — D2-2)
//   GET    /api/projects?archived=1                   묶인 프로젝트 요즘 상황 한 줄(작업실 보고판 그대로 — projects-api.ts)
//   GET    /api/plan/reviews/pending                  안 끝낸 바로 앞 주·달 — 이번 주·달 층 머리에 「지난 주 돌아보기」 + 인주 점
//   GET    /api/plan/interview                        마지막 인터뷰(확정 안 한 것)
//   POST   /api/plan/interview {scope?}               시작(201) · 이어 가기(200)
//   POST   /api/plan/interview/:threadId/answer {answer, questionId, intent?}   한 턴(O-26 — 말 가르기·칸·다음 질문)
//   POST   /api/plan/interview/:threadId/resume {from: held|here}       다시 열기
//   PATCH  /api/plan/interview/:threadId/draft {direction?, areas?, yearGoals?[{text, measure?, obstacle?}]}
//   POST   /api/plan/interview/:threadId/confirm      확정(이때만 life_plan·life_areas·goals 에 씀 — O-03)
//   GET    /api/plan/reset · POST /api/plan/reset     처음부터 다시: 확인 셈 · 보관하고 비움(O-41)
//   GET    /api/plan/archives                         지난 계획 · POST /api/plan/archives/:id/restore {replace?} 되살리기(지금 계획이 있으면 409)
// 모양은 core plan/store.ts·plan/interview.ts 와 같게 둔다(바꾸면 둘 다).
import { call } from "../api.ts";
import { projectsApi, type ProjectBoard } from "../projects/projects-api.ts";

export type Level = "year" | "month" | "week";
/** 계획 덩어리: 세 층 + 다가오는 해(12월이거나 다음 해 목표가 있을 때 — F1-1) + 인생 */
export type Block = Level | "nextYear" | "life";

export type SourceId = "workout" | "expense" | "income" | "diary" | "reading" | "videos" | "todos" | "meal" | "travel" | "body";

export interface CountMeasure {
  source: SourceId;
  filter?: Record<string, string>;
  agg: "count" | "sum" | "last";
  field?: string;
  period: Level;
  target: number;
  direction?: "atLeast" | "atMost";
}
export type Measure = CountMeasure | { source: "check" };
export const isCheck = (m: Measure): m is { source: "check" } => m.source === "check";

export type Progress =
  | { kind: "count"; current: number | null; target: number; direction: "atLeast" | "atMost"; achieved: boolean; over: boolean; text: string }
  | { kind: "check"; done: boolean };

export type GoalStatus = "active" | "done" | "carried" | "shrunk" | "dropped";

export interface Goal {
  id: string;
  level: Level;
  periodStart: string;
  periodEnd: string;
  text: string;
  parentId: string | null;
  measure: Measure;
  explain: string;
  status: GoalStatus;
  doneAt: string | null;
  sort: number;
  createdAt: string;
  updatedAt: string;
  progress: Progress;
  source: "carried" | "shrunk" | null;
  fromId: string | null;
  /** 인터뷰에서 정한 장애물(옛 core 는 안 보냄) */
  obstacle?: { if: string; then: string } | null;
}

export interface CapState {
  level: Level;
  cap: number;
  count: number;
  overCap: boolean;
}

export interface LifePlan {
  direction: string;
  areas: { id: number; name: string; vision: string; sort: number }[];
  updatedAt: string | null;
}

export interface LevelView extends CapState {
  period: { start: string; end: string };
  goals: Goal[];
}

export interface PlanOverview {
  date: string;
  levels: Record<Level, LevelView>;
  /** 다음 해 목표 묶음(core 가 그 날이 12월이거나 다음 해 목표가 있을 때만 year 를 준다) */
  upcoming?: { year?: LevelView };
  life: LifePlan;
}

/** 목표 고치기 몸(core PatchSchema 와 같은 칸 — 준 칸만 바뀐다) */
export interface GoalPatch {
  text?: string;
  measure?: Measure;
  parentId?: string | null;
  status?: GoalStatus;
}

/** 인생 층 저장 몸(숫자 칸 없음 — core LifeSchema strict) */
export interface LifeInput {
  direction: string;
  areas: { name: string; vision: string }[];
}

export interface MeasureDraft {
  measure: Measure;
  explain: string;
  by: "rule" | "model" | "none";
  level: Level | null;
}

export interface CreateResult {
  goal: Goal;
  cap: CapState;
  draft: MeasureDraft | null;
  suggested: string[];
}

// ── 인터뷰(core plan/interview.ts InterviewView) ─────────────────────────────

export type InterviewScope = "all" | "life" | "year";
export type InterviewStep = "recap" | "areas" | "vision" | "direction" | "gate" | "goals" | "measures" | "obstacles" | "draft" | "confirmed";
export type SlotStatus = "open" | "set" | "held";
export type TurnKind = "answer" | "partial" | "dont_know" | "question_or_meta" | "correction" | "off_topic" | "skip";
export type TurnMode = "ask" | "scene" | "reframe" | "hypotheses" | "reask" | "more" | "plan" | "gate" | "confirm" | "explore" | "propose" | "recap";
/** 말에 붙이는 뜻: choice 보기를 고름 · dont_know 「잘 모르겠어요」 · skip 「나중에」 */
export type AnswerIntent = "choice" | "dont_know" | "skip";

export interface InterviewChoice {
  label: string;
  description?: string;
  value?: string;
}

export interface InterviewQuestion {
  id: string;
  step: Exclude<InterviewStep, "draft" | "confirmed">;
  slot: string;
  mode: TurnMode;
  lead: string | null;
  text: string;
  choices: InterviewChoice[];
  multi: boolean;
  preset: string[];
  /** model 인터뷰어 모델 · script 대본(모델이 없거나 실패) · fixed 앱 화면(O-28) */
  by: "model" | "script" | "fixed";
  summary: string[] | null;
  /** O-28 propose: OTTO 가 쓴 초안(고칠 수 있는 제안) */
  proposal?: string | null;
  /** O-28: 질문이 기댄 데이터 출처(작게) */
  source?: string | null;
  area?: string;
  goals?: { id: string; text: string; explain: string }[];
}

export interface Obstacle {
  if: string;
  then: string;
}

export interface DraftGoal {
  id: string;
  text: string;
  quote: string;
  measure: Measure;
  explain: string;
  overCap: boolean;
  obstacle: Obstacle | null;
}

export interface DraftArea {
  name: string;
  vision: string;
  quote: string;
  status: SlotStatus;
}

export interface InterviewDraft {
  year: number;
  scope: InterviewScope;
  direction: string;
  directionQuote: string;
  directionStatus: SlotStatus;
  areas: DraftArea[];
  yearGoals: DraftGoal[];
  cap: CapState;
  overCap: boolean;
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
  draft: InterviewDraft;
  steps: InterviewStepDot[];
  recap: string[];
  paused: boolean;
  lastKind: TurnKind | null;
  progress: { done: number; total: number };
  /** O-28 끝맺음(인정 · 방향 확인 · 이번 주 제안) — 초안 단계에서만 */
  closing?: string[] | null;
  startedAt: string;
  updatedAt: string;
  confirmedAt: string | null;
}

export interface DraftPatch {
  direction?: string;
  areas?: { name: string; vision: string }[];
  yearGoals?: { text: string; measure?: Measure; obstacle?: Obstacle | null }[];
}

export interface ConfirmResult {
  interview: InterviewView;
  life: LifePlan;
  goals: Goal[];
  skipped: string[];
  cap: CapState;
}

/** 목표에 닿아 있는 할 일 한 줄(core todos 의 일부 칸) */
export interface GoalTodo {
  id: number;
  title: string;
  goalId: string | null;
  status: string;
  dueDate: string | null;
  doneAt: string | null;
}

/** 안 끝낸 지난 기간 돌아보기(review-api.ts PendingReview 와 같은 모양) */
export interface PendingReviewRef {
  level: "week" | "month";
  periodStart: string;
  periodEnd: string;
  url: string;
}

/** 처음부터 다시 셈(core plan/archive.ts ResetCounts) */
export interface ResetCounts {
  year: number;
  month: number;
  week: number;
  direction: boolean;
  areas: number;
  interviews: number;
  todos: number;
  tags: number;
}
export interface ResetPreview {
  counts: ResetCounts;
  empty: boolean;
  /** 「12월 11일까지의 계획」 */
  label: string;
}
export interface PlanArchive {
  id: string;
  at: string;
  day: string;
  label: string;
  counts: ResetCounts;
  lines: string[];
}

const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });

export const planApi = {
  overview: (date?: string) => call<PlanOverview>(`/api/plan${date ? `?date=${encodeURIComponent(date)}` : ""}`),
  draft: (text: string, level: Level) => call<MeasureDraft>("/api/plan/measure/draft", json("POST", { text, level })),
  create: (input: { text: string; level: Level; measure: Measure; parentId?: string; date?: string }) => call<CreateResult>("/api/plan/goals", json("POST", input)),
  patchGoal: (id: string, patch: GoalPatch) => call<{ goal: Goal }>(`/api/plan/goals/${encodeURIComponent(id)}`, json("PATCH", patch)),
  removeGoal: (id: string) => call<{ ok: true }>(`/api/plan/goals/${encodeURIComponent(id)}`, { method: "DELETE" }),
  saveLife: (input: LifeInput) => call<LifePlan>("/api/plan/life", json("PUT", input)),
  board: (): Promise<ProjectBoard> => projectsApi.board(),
  beats: (date?: string) => call<{ date: string; beats: Record<string, (number | null)[]> }>(`/api/plan/beats${date ? `?date=${encodeURIComponent(date)}` : ""}`),
  /** 목표에 닿아 있는 할 일: 열린 것 + 그 기간에 끝낸 것 */
  goalTodos: async (goalId: string, period: { start: string; end: string }): Promise<GoalTodo[]> => {
    const [open, done] = await Promise.all([
      call<{ todos: GoalTodo[] }>(`/api/todos?view=open&goal=${encodeURIComponent(goalId)}&limit=20`),
      call<{ todos: GoalTodo[] }>(`/api/todos?view=done&from=${period.start}&to=${period.end}&limit=200`),
    ]);
    return [...done.todos.filter((t) => t.goalId === goalId), ...open.todos];
  },
  /** 안 끝낸 바로 앞 주·달(돌아보기 줄을 만들지 않음) */
  pendingReviews: () => call<{ pending: PendingReviewRef[] }>("/api/plan/reviews/pending"),
  interviewLatest: () => call<{ interview: InterviewView | null }>("/api/plan/interview"),
  interviewStart: (input: { scope?: InterviewScope } = {}) => call<{ resumed: boolean; interview: InterviewView }>("/api/plan/interview", json("POST", input)),
  interviewAnswer: (threadId: string, answer: string | string[], questionId?: string, intent?: AnswerIntent) =>
    call<{ interview: InterviewView }>(`/api/plan/interview/${encodeURIComponent(threadId)}/answer`, json("POST", { answer, ...(questionId ? { questionId } : {}), ...(intent ? { intent } : {}) })),
  interviewResume: (threadId: string, from: "held" | "here") => call<{ interview: InterviewView }>(`/api/plan/interview/${encodeURIComponent(threadId)}/resume`, json("POST", { from })),
  interviewEditDraft: (threadId: string, patch: DraftPatch) => call<{ interview: InterviewView }>(`/api/plan/interview/${encodeURIComponent(threadId)}/draft`, json("PATCH", patch)),
  resetPreview: () => call<ResetPreview>("/api/plan/reset"),
  reset: () => call<{ archive: PlanArchive }>("/api/plan/reset", { method: "POST" }),
  archives: () => call<{ archives: PlanArchive[] }>("/api/plan/archives"),
  restore: (id: string, replace = false) => call<{ restored: PlanArchive; replaced: string | null }>(`/api/plan/archives/${encodeURIComponent(id)}/restore`, json("POST", { replace })),
  interviewConfirm: (threadId: string) => call<ConfirmResult>(`/api/plan/interview/${encodeURIComponent(threadId)}/confirm`, { method: "POST" }),
};
export type PlanApi = typeof planApi;
