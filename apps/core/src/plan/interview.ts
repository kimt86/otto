// 계획 인터뷰(U33, docs/decisions.md O-03·O-08, docs/migration.md §3.1): OTTO 가 묻고 사용자가 답하면 초안을 만든다.
// - 단계: 인생 영역 고르기(areas) → 영역마다 되고 싶은 모습(vision) → 방향 문장(direction) → 올해 목표(goals, 권장 상한 5)
//   → 세는 법 확인(measures) → 초안(draft). 다시 하기 범위(scope): all(전부)·life(인생 층만)·year(올해 목표만).
// - 질문 묶음은 아래 상수(QUESTIONS)가 바탕이고, 모델(InterviewModel)이 앞 답에 맞춰 다음 질문 글을 다듬는다.
//   모델이 없거나 실패하거나 이상한 글을 주면 바탕 질문 그대로. 인생 층 질문(영역·모습·방향)에 숫자가 든 다듬은 글은 버린다(O-04 — 인생 층 숫자 없음).
// - 상태는 대화(thread) 메타에 둔다: threads 표에 메타 칸이 없어 kv `plan.interview.<threadId>` 에 JSON 으로(docs/open-items.md U33).
//   묻고 답한 글은 그 대화의 메시지로도 남긴다(대화 목록에서 다시 열 수 있게). 같은 thread 로 다시 시작하면 남은 질문부터.
// - 결과는 초안(draft)으로만 보여 주고, 사용자가 고친 뒤 확정(confirm)해야 life_plan·life_areas·goals 에 쓴다(O-03 「사용자는 고치기만」).
import { z } from "zod";
import type { Repo } from "../db/repo.ts";
import { checkMeasure, explain, isCheck, MeasureError, type Measure } from "./measure.ts";
import { periodOf, today } from "./period.ts";
import { PlanError, type CapState, type Goal, type LifePlan, type PlanStore } from "./store.ts";

export type InterviewScope = "all" | "life" | "year";
export const INTERVIEW_SCOPES: InterviewScope[] = ["all", "life", "year"];
export type InterviewStep = "areas" | "vision" | "direction" | "goals" | "measures" | "draft" | "confirmed";

/** 영역 고르기 보기(고르지 않은 영역 이름도 받는다) */
export const AREA_CHOICES = ["건강", "일", "가족", "관계", "돈", "배움", "마음", "취미·놀이"] as const;

/** 질문 묶음(바탕 글). {area}·{year} 는 채워 넣는다. 모델은 이 글을 앞 답에 맞춰 다듬기만 한다 */
export const QUESTIONS: Record<Exclude<InterviewStep, "draft" | "confirmed">, string> = {
  areas: "인생에서 함께 살펴볼 영역을 골라 주세요. 보기에서 고르거나 직접 적어도 돼요.",
  vision: "「{area}」에서 몇 년 뒤 어떤 모습이 되고 싶나요? 한두 줄로 적어 주세요.",
  direction: "지금까지 적은 모습들을 한두 문장으로 묶으면 어떤 방향일까요?",
  goals: "{year}년에 이루고 싶은 목표를 한 줄에 하나씩 적어 주세요. 다섯 개 안쪽을 권해요.",
  measures: "목표마다 세는 법을 이렇게 잡았어요. 맞으면 「맞아요」, 바꿀 것이 있으면 알려 주세요.",
};

/** 영역 수 상한(LifeSchema 와 같은 12) · 올해 목표 문장 수 상한(권장 상한과 다른 막는 상한) */
const MAX_AREAS = 12;
const MAX_GOALS = 20;
const LIFE_STEPS: InterviewStep[] = ["areas", "vision", "direction"];
const kvKey = (threadId: string) => `plan.interview.${threadId}`;
const LATEST_KEY = "plan.interview.latest";

export interface InterviewQuestion {
  /** 답할 때 돌려주면 다른 질문에 답이 붙는 것을 막는다(같은 thread 에서 두 화면이 답할 때) */
  id: string;
  step: Exclude<InterviewStep, "draft" | "confirmed">;
  text: string;
  /** 바탕 질문 글(모델이 다듬기 전) */
  base: string;
  /** 다듬은 쪽: list(상수 그대로) · model */
  by: "list" | "model";
  choices?: string[];
  /** vision 단계: 어느 영역 */
  area?: string;
  /** measures 단계: 목표마다 세는 법 한 줄 */
  goals?: { text: string; explain: string }[];
}

export interface DraftGoal {
  text: string;
  measure: Measure;
  explain: string;
  /** 올해 권장 상한을 넘는 자리(이미 있는 올해 목표 + 초안 앞 목표 수 ≥ 상한) */
  overCap: boolean;
}

export interface InterviewDraft {
  year: number;
  scope: InterviewScope;
  /** 인생 층(scope year 면 지금 저장된 것을 보여 주기만 — 확정해도 쓰지 않음). 숫자 칸 없음 */
  direction: string;
  areas: { name: string; vision: string }[];
  yearGoals: DraftGoal[];
  cap: CapState;
  overCap: boolean;
}

export interface InterviewView {
  threadId: string;
  scope: InterviewScope;
  year: number;
  step: InterviewStep;
  question: InterviewQuestion | null;
  draft: InterviewDraft | null;
  /** 답한 질문 수 / 지금 아는 전체 질문 수(영역을 고른 뒤에 늘어남) */
  progress: { done: number; total: number };
  startedAt: string;
  updatedAt: string;
  confirmedAt: string | null;
}

interface GoalAnswer {
  text: string;
  measure: Measure;
}

interface State {
  v: 1;
  threadId: string;
  scope: InterviewScope;
  year: number;
  step: InterviewStep;
  areas: string[];
  visions: string[];
  direction: string;
  goals: GoalAnswer[];
  question: InterviewQuestion | null;
  /** 초안(draft 단계부터 — 초안 고치기가 여기를 바꾼다) */
  draft: { direction: string; areas: { name: string; vision: string }[]; yearGoals: GoalAnswer[] } | null;
  answered: number;
  startedAt: string;
  updatedAt: string;
  confirmedAt: string | null;
}

/** 다음 질문 다듬기 모델(가벼운 모델 한 번 — 시험은 가짜). null 이면 바탕 질문 그대로 */
export interface InterviewModel {
  readonly name: string;
  refine(input: {
    step: InterviewQuestion["step"];
    base: string;
    area?: string;
    scope: InterviewScope;
    year: number;
    /** 지금까지 답(인생 층) */
    answers: { areas: string[]; visions: { area: string; vision: string }[]; direction: string; goals: string[] };
    /** 바로 앞 답 글 */
    lastAnswer: string | null;
  }): Promise<string | null>;
}

const lifeText = z.string().trim().min(1, "답이 비었어요").max(1000);
const AreaSchema = z.object({ name: z.string().trim().min(1, "영역 이름이 없어요").max(40), vision: z.string().trim().max(1000).default("") }).strict();
const DraftGoalInput = z.object({ text: z.string().trim().min(1, "목표 문장이 없어요").max(300), measure: z.unknown().optional() }).strict();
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

/** 「건강, 일 · 가족」 같은 글 또는 배열 → 영역 이름 목록(겹침 뺌) */
export function parseAreas(answer: unknown): string[] {
  const raw = Array.isArray(answer) ? answer.map((x) => String(x ?? "")) : typeof answer === "string" ? answer.split(/[,，、\n/]|\s·\s|\s+및\s+/) : null;
  if (!raw) throw new PlanError("invalid", "영역은 글이나 목록으로 주세요");
  const out: string[] = [];
  for (const a of raw.map((s) => s.trim()).filter(Boolean)) {
    if (a.length > 40) throw new PlanError("invalid", "영역 이름은 40자까지예요");
    if (!out.includes(a)) out.push(a);
  }
  if (!out.length) throw new PlanError("invalid", "영역을 하나 이상 골라 주세요");
  if (out.length > MAX_AREAS) throw new PlanError("invalid", `영역은 ${MAX_AREAS}개까지예요`);
  return out;
}

/** 목표 글(한 줄에 하나, 앞 번호·글머리 뺌) 또는 배열 → 목표 문장 목록 */
export function parseGoals(answer: unknown): string[] {
  const raw = Array.isArray(answer) ? answer.map((x) => String(x ?? "")) : typeof answer === "string" ? answer.split(/\n/) : null;
  if (!raw) throw new PlanError("invalid", "목표는 글이나 목록으로 주세요");
  const out = raw.map((s) => s.replace(/^\s*(?:[-*•·]|\d+[.)])\s*/, "").trim()).filter(Boolean);
  if (!out.length) throw new PlanError("invalid", "목표를 하나 이상 적어 주세요");
  if (out.length > MAX_GOALS) throw new PlanError("invalid", `목표는 ${MAX_GOALS}개까지 적을 수 있어요`);
  for (const g of out) if (g.length > 300) throw new PlanError("invalid", "목표 문장은 300자까지예요");
  return out;
}

/** 다듬은 질문 글 받기: 비었거나 너무 길면 버림. 인생 층 단계는 숫자가 들면 버림(숫자 목표를 묻지 않게) */
export function acceptRefined(step: InterviewQuestion["step"], text: unknown): string | null {
  if (typeof text !== "string") return null;
  // 글 전체를 감싼 따옴표만 벗긴다(「건강」은 … 처럼 앞에 낫표로 시작하는 질문은 그대로)
  let t = text.trim();
  const wrapped = /^"([^"]*)"$|^'([^']*)'$|^「([^「」]*)」$|^『([^『』]*)』$/.exec(t);
  if (wrapped) t = (wrapped[1] ?? wrapped[2] ?? wrapped[3] ?? wrapped[4] ?? "").trim();
  if (!t || t.length > 300) return null;
  if (LIFE_STEPS.includes(step) && /\d/.test(t)) return null;
  return t;
}

export interface PlanInterviewDeps {
  repo: Repo;
  plan: PlanStore;
  model?: InterviewModel | null;
  now?: () => number;
  /** 모델 다듬기 기다림 상한(넘으면 바탕 질문) */
  refineTimeoutMs?: number;
  log?: (m: string) => void;
}

export class PlanInterview {
  private readonly repo: Repo;
  private readonly plan: PlanStore;
  private model: InterviewModel | null;
  private readonly now: () => number;
  private readonly refineTimeoutMs: number;
  private readonly log: (m: string) => void;
  /** 같은 thread 에 답이 겹쳐 들어오지 않게(모델을 기다리는 동안) */
  private readonly busy = new Set<string>();

  constructor(d: PlanInterviewDeps) {
    this.repo = d.repo;
    this.plan = d.plan;
    this.model = d.model ?? null;
    this.now = d.now ?? Date.now;
    this.refineTimeoutMs = d.refineTimeoutMs ?? 25_000;
    this.log = d.log ?? (() => {});
  }

  setModel(m: InterviewModel | null): void {
    this.model = m;
  }

  private iso(): string {
    return new Date(this.now()).toISOString();
  }

  /** 기본 해: 오늘(KST)의 해, 12월이면 다음 해(연말에 세우는 계획은 새해 것 — O-08 「2027 계획」) */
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
      return s && s.v === 1 && s.threadId === threadId ? s : null;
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

  // ── 질문 ─────────────────────────────

  /** 이 범위의 첫 단계 */
  private firstStep(scope: InterviewScope): InterviewStep {
    return scope === "year" ? "goals" : "areas";
  }

  private total(s: State): number {
    const life = s.scope === "year" ? 0 : 1 + Math.max(s.areas.length, 1) + 1;
    const year = s.scope === "life" ? 0 : 2;
    return life + year;
  }

  private baseQuestion(s: State): InterviewQuestion | null {
    const step = s.step;
    if (step === "draft" || step === "confirmed") return null;
    const fill = (t: string, area?: string) => t.replace("{year}", String(s.year)).replace("{area}", area ?? "");
    const id = `${step}:${s.answered}`;
    if (step === "areas") return { id, step, text: QUESTIONS.areas, base: QUESTIONS.areas, by: "list", choices: [...AREA_CHOICES] };
    if (step === "vision") {
      const area = s.areas[s.visions.length]!;
      const t = fill(QUESTIONS.vision, area);
      return { id, step, text: t, base: t, by: "list", area };
    }
    if (step === "direction") return { id, step, text: QUESTIONS.direction, base: QUESTIONS.direction, by: "list" };
    if (step === "goals") {
      const t = fill(QUESTIONS.goals);
      return { id, step, text: t, base: t, by: "list" };
    }
    // measures: 목표마다 세는 법 한 줄. 상한을 넘으면 한 마디 더(막지는 않음)
    const cap = this.yearCap(s.year, s.goals.length);
    const lines = s.goals.map((g, i) => `${i + 1}. ${g.text} — ${explain(g.measure)}`);
    const over = cap.overCap ? `\n올해 목표가 ${cap.count}개라 권장 상한 ${cap.cap}개를 넘어요. 하나 내려놓아도 좋아요.` : "";
    const t = `${QUESTIONS.measures}\n${lines.join("\n")}${over}`;
    return { id, step, text: t, base: t, by: "list", goals: s.goals.map((g) => ({ text: g.text, explain: explain(g.measure) })) };
  }

  /** 바탕 질문 → 모델 다듬기(measures 는 세는 법 줄이 바뀌면 안 되므로 다듬지 않음) */
  private async nextQuestion(s: State, lastAnswer: string | null): Promise<InterviewQuestion | null> {
    const q = this.baseQuestion(s);
    if (!q || !this.model || q.step === "measures") return q;
    const model = this.model;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const refined = await Promise.race([
        model.refine({
          step: q.step,
          base: q.base,
          ...(q.area ? { area: q.area } : {}),
          scope: s.scope,
          year: s.year,
          answers: {
            areas: s.areas,
            visions: s.visions.map((v, i) => ({ area: s.areas[i]!, vision: v })),
            direction: s.direction,
            goals: s.goals.map((g) => g.text),
          },
          lastAnswer,
        }),
        new Promise<null>((res) => {
          timer = setTimeout(() => res(null), this.refineTimeoutMs);
        }),
      ]);
      const t = acceptRefined(q.step, refined);
      return t ? { ...q, text: t, by: "model" } : q;
    } catch (e) {
      this.log(`계획 인터뷰 질문 다듬기 실패(바탕 질문으로): ${e instanceof Error ? e.message : String(e)}`);
      return q;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async ask(s: State, lastAnswer: string | null): Promise<void> {
    s.question = await this.nextQuestion(s, lastAnswer);
    if (s.question) this.say(s.threadId, "assistant", s.question.text, { step: s.question.step, questionId: s.question.id });
  }

  // ── 초안 ─────────────────────────────

  /** 올해 상한: 이미 있는(그 해 active·done) 올해 목표 + 초안 목표 수 */
  private yearCap(year: number, draftCount: number, skipTexts: string[] = []): CapState {
    const existing = this.existingYearGoals(year).filter((g) => !skipTexts.includes(g.text.trim())).length;
    const cap = this.plan.caps().year;
    const count = existing + draftCount;
    return { level: "year", cap, count, overCap: count > cap };
  }

  private existingYearGoals(year: number): Goal[] {
    return this.plan.list({ level: "year", date: `${year}-01-01` });
  }

  private buildDraft(s: State): InterviewDraft | null {
    if (!s.draft) return null;
    const texts = s.draft.yearGoals.map((g) => g.text.trim());
    const cap = this.yearCap(s.year, s.draft.yearGoals.length, texts);
    const existing = cap.count - s.draft.yearGoals.length;
    const life: LifePlan | null = s.scope === "year" ? this.plan.life() : null;
    return {
      year: s.year,
      scope: s.scope,
      direction: life ? life.direction : s.draft.direction,
      areas: life ? life.areas.map((a) => ({ name: a.name, vision: a.vision })) : s.draft.areas.map((a) => ({ name: a.name, vision: a.vision })),
      yearGoals: s.draft.yearGoals.map((g, i) => ({ text: g.text, measure: g.measure, explain: explain(g.measure), overCap: existing + i >= cap.cap })),
      cap,
      overCap: cap.overCap,
    };
  }

  private makeDraft(s: State): void {
    s.draft = {
      direction: s.scope === "year" ? "" : s.direction,
      areas: s.scope === "year" ? [] : s.areas.map((name, i) => ({ name, vision: s.visions[i] ?? "" })),
      yearGoals: s.scope === "life" ? [] : s.goals.map((g) => ({ ...g })),
    };
    s.step = "draft";
    s.question = null;
    const d = this.buildDraft(s)!;
    const lines = [
      ...(s.scope !== "year" ? [`방향: ${d.direction}`, ...d.areas.map((a) => `· ${a.name} — ${a.vision}`)] : []),
      ...(s.scope !== "life" ? [`${s.year}년 목표:`, ...d.yearGoals.map((g, i) => `${i + 1}. ${g.text} (${g.explain})`)] : []),
    ];
    this.say(s.threadId, "assistant", `초안을 만들었어요. 고칠 곳을 고친 뒤 확정해 주세요.\n${lines.join("\n")}`, { step: "draft" });
  }

  private view(s: State): InterviewView {
    return {
      threadId: s.threadId,
      scope: s.scope,
      year: s.year,
      step: s.step,
      question: s.question,
      draft: this.buildDraft(s),
      progress: { done: s.answered, total: this.total(s) },
      startedAt: s.startedAt,
      updatedAt: s.updatedAt,
      confirmedAt: s.confirmedAt,
    };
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

  /**
   * 시작. threadId 를 주고 그 대화에 인터뷰가 있으면 이어 간다(남은 질문부터 — 새 메시지를 더하지 않음).
   * 없으면 새 대화(threadId 를 줬으면 그 대화)에 새 인터뷰. 확정한 인터뷰를 같은 대화로 다시 하려면 새로 시작(threadId 없이).
   */
  async start(input: unknown = {}): Promise<{ resumed: boolean; interview: InterviewView }> {
    const f = check(StartSchema, input ?? {});
    if (f.threadId) {
      const old = this.load(f.threadId);
      if (old) return { resumed: true, interview: this.view(old) };
      if (!this.repo.getThread(f.threadId)) throw new PlanError("not_found", `없는 대화: ${f.threadId}`);
    }
    const base = this.defaultYear();
    const year = f.year ?? base;
    const thisYear = Number(today(this.now()).slice(0, 4));
    if (year !== thisYear && year !== thisYear + 1) throw new PlanError("invalid", `해는 ${thisYear} 또는 ${thisYear + 1} 만`);
    const scope = f.scope ?? "all";
    const threadId = f.threadId ?? this.repo.createThread(scope === "year" ? `${year}년 계획 인터뷰` : "계획 인터뷰").id;
    const at = this.iso();
    const s: State = {
      v: 1,
      threadId,
      scope,
      year,
      step: this.firstStep(scope),
      areas: [],
      visions: [],
      direction: "",
      goals: [],
      question: null,
      draft: null,
      answered: 0,
      startedAt: at,
      updatedAt: at,
      confirmedAt: null,
    };
    await this.ask(s, null);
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

  /** 답 하나 → 다음 질문(또는 초안). questionId 를 주면 지금 질문과 맞아야 한다 */
  answer(threadId: string, input: { answer?: unknown; questionId?: unknown }): Promise<InterviewView> {
    return this.locked(threadId, async () => {
      const s = this.must(threadId);
      if (s.step === "draft" || s.step === "confirmed" || !s.question) throw new InterviewError("conflict", s.step === "confirmed" ? "이미 확정한 인터뷰예요" : "질문이 끝났어요 — 초안을 고치거나 확정해 주세요");
      if (input.questionId !== undefined && input.questionId !== s.question.id) throw new InterviewError("conflict", "다른 질문에 대한 답이에요 — 지금 질문을 다시 불러 주세요");
      const a = input.answer;
      let said: string;
      switch (s.step) {
        case "areas": {
          s.areas = parseAreas(a);
          s.visions = [];
          said = s.areas.join(", ");
          s.step = "vision";
          break;
        }
        case "vision": {
          said = check(lifeText, a);
          s.visions.push(said);
          if (s.visions.length >= s.areas.length) s.step = "direction";
          break;
        }
        case "direction": {
          said = check(lifeText, a);
          s.direction = said;
          s.step = s.scope === "life" ? "draft" : "goals";
          break;
        }
        case "goals": {
          const texts = parseGoals(a);
          said = texts.join("\n");
          s.goals = [];
          for (const t of texts) s.goals.push({ text: t, measure: (await this.plan.draft(t, "year")).measure });
          s.step = "measures";
          break;
        }
        case "measures": {
          said = this.applyMeasures(s, a);
          s.step = "draft";
          break;
        }
        default:
          throw new InterviewError("conflict", "질문이 끝났어요");
      }
      this.say(threadId, "user", said, { step: s.question.step, questionId: s.question.id });
      s.answered++;
      if (s.step === "draft") this.makeDraft(s);
      else await this.ask(s, said);
      this.save(s);
      return this.view(s);
    });
  }

  /** 세는 법 확인 답: 글(「맞아요」 등)이면 그대로, {measures:[Measure|"check"|null…]} 이면 준 자리만 바꿈 */
  private applyMeasures(s: State, a: unknown): string {
    if (typeof a === "string" || a === true) return typeof a === "string" && a.trim() ? a.trim() : "맞아요";
    const list = (a as { measures?: unknown } | null)?.measures;
    if (!Array.isArray(list) || list.length > s.goals.length) throw new PlanError("invalid", "세는 법 답은 「맞아요」 또는 {measures:[…]}(목표 수까지)");
    list.forEach((m, i) => {
      if (m === null || m === undefined) return;
      s.goals[i]!.measure = this.yearMeasure(m === "check" ? { source: "check" } : m, i);
    });
    return s.goals.map((g, i) => `${i + 1}. ${g.text} — ${explain(g.measure)}`).join("\n");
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

  /** 초안 고치기(초안 단계에서만): 준 칸을 통째로 바꾼다. 목표 문장을 바꾸고 세는 법을 안 주면 세는 법을 다시 초안 */
  editDraft(threadId: string, patch: unknown): Promise<InterviewView> {
    return this.locked(threadId, async () => {
      const s = this.must(threadId);
      if (s.step !== "draft" || !s.draft) throw new InterviewError("conflict", s.step === "confirmed" ? "이미 확정한 인터뷰예요" : "아직 질문이 남았어요");
      const f = check(DraftPatchSchema, patch);
      if (s.scope === "year" && (f.direction !== undefined || f.areas !== undefined)) throw new PlanError("invalid", "올해 계획만 다시 하는 중이에요 — 인생 층은 고치지 않아요");
      if (s.scope === "life" && f.yearGoals !== undefined) throw new PlanError("invalid", "인생 층만 다시 하는 중이에요 — 올해 목표는 고치지 않아요");
      if (f.direction !== undefined) s.draft.direction = f.direction;
      if (f.areas !== undefined) s.draft.areas = f.areas.map((a) => ({ name: a.name, vision: a.vision }));
      if (f.yearGoals !== undefined) {
        const before = s.draft.yearGoals;
        const next: GoalAnswer[] = [];
        for (const [i, g] of f.yearGoals.entries()) {
          if (g.measure !== undefined) next.push({ text: g.text, measure: this.yearMeasure(g.measure, i) });
          else {
            const same = before.find((b) => b.text === g.text);
            next.push({ text: g.text, measure: same ? same.measure : (await this.plan.draft(g.text, "year")).measure });
          }
        }
        s.draft.yearGoals = next;
      }
      this.save(s);
      this.repo.audit("me", "plan.interview.edit", `thread:${threadId}`, { fields: Object.keys(f).sort() });
      return this.view(s);
    });
  }

  /**
   * 확정: 초안을 life_plan·life_areas(scope all·life)와 goals(scope all·year — 그 해 올해 목표)에 쓴다.
   * 올해 목표는 더하기만 한다: 그 해에 같은 문장의 목표(active·done)가 있으면 새로 만들지 않는다(다시 하기에서 겹치지 않게).
   * 그 밖의 이미 있는 목표는 그대로 둔다(내려놓기는 계획 탭·돌아보기에서).
   */
  confirm(threadId: string): Promise<{ interview: InterviewView; life: LifePlan; goals: Goal[]; skipped: string[]; cap: CapState }> {
    return this.locked(threadId, async () => {
      const s = this.must(threadId);
      if (s.step === "confirmed") throw new InterviewError("conflict", "이미 확정한 인터뷰예요");
      if (s.step !== "draft" || !s.draft) throw new InterviewError("conflict", "아직 질문이 남았어요");
      const d = s.draft;
      if (s.scope !== "year" && !d.direction.trim() && !d.areas.length) throw new PlanError("invalid", "방향이나 영역이 하나는 있어야 해요");
      // 쓰기 전에 모두 검사(중간에 실패해 반만 쓰이지 않게)
      const goals = d.yearGoals.map((g, i) => ({ text: g.text.trim(), measure: this.yearMeasure(g.measure, i) }));
      const life = s.scope === "year" ? this.plan.life() : this.plan.saveLife({ direction: d.direction, areas: d.areas }, "me");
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
          made.push((await this.plan.create({ text: g.text, level: "year", date, measure: g.measure, sort: i }, "me")).goal);
        }
      }
      s.step = "confirmed";
      s.confirmedAt = this.iso();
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

/** 가벼운 모델 한 번 묻기(ask)로 만든 다듬기 모델 — 모듈이 열쇠가 있을 때만 붙인다 */
export function askInterviewModel(ask: (system: string, prompt: string) => Promise<string>): InterviewModel {
  const system = [
    "너는 1인 비서 OTTO 다. 사용자와 인생·올해 계획 인터뷰를 하고 있다.",
    "주어진 바탕 질문을 사용자의 앞 답에 맞춰 한두 문장으로 다듬어라. 묻는 내용(무엇을 답해야 하는지)은 바꾸지 않는다.",
    "인생 영역·되고 싶은 모습·방향 질문에는 숫자 목표를 묻지 않는다(숫자를 쓰지 않는다).",
    "질문 글만 답한다. 따옴표·머리말·설명을 붙이지 않는다.",
  ].join("\n");
  return {
    name: "light",
    async refine(input) {
      const prompt = JSON.stringify({ step: input.step, area: input.area ?? null, year: input.year, answers: input.answers, lastAnswer: input.lastAnswer, baseQuestion: input.base });
      return (await ask(system, prompt)).trim().split(/\n{2,}/)[0] ?? null;
    },
  };
}
