// 계획 탭(U36)의 순수 셈 — 덩어리 차례·펼침, 목표 추가 흐름의 상태, 세는 법 고치기, 위 목표 권함, 묶인 프로젝트 한 줄, 상한 한 마디.
// F1-1: 다가오는 해 덩어리(자리 Slot), 이미 만든 목표 고치기(EditState)·인생 층 손 고침(LifeEdit).
// 화면(plan-view.tsx)은 이 함수들만 부르고, 시험은 DOM 없이 이것과 정적 그림으로 본다.
import type { ProjectBoard, ProjectView } from "../projects/projects-api.ts";
import { t, t as tr } from "../i18n.ts";
import { isCheck, type Block, type Goal, type GoalPatch, type LevelView, type LifeInput, type LifePlan, type Level, type Measure, type MeasureDraft, type PlanOverview } from "./plan-api.ts";

/** 덩어리 차례: 이번 주(펼침) → 이번 달 → 올해 → 다가오는 해(있을 때만) → 인생 */
export const BLOCKS: Block[] = ["week", "month", "year", "nextYear", "life"];
export const BLOCK_LABEL: Record<Block, string> = {
  get week() {
    return t("plan.thisWeek");
  },
  get month() {
    return t("plan.thisMonth");
  },
  get year() {
    return t("plan.thisYear");
  },
  get nextYear() {
    return t("plan.nextYear");
  },
  get life() {
    return t("plan.life");
  },
};
/** 달 이름: 「12월」(영어 「Dec」) — 글 묶음 plan.months 의 쉼표 목록 */
export const monthWord = (m: number): string => t("plan.months").split(",")[m - 1] ?? String(m);
/** 해 이름: 「2027년」(영어 「2027」) */
export const yearWord = (y: string): string => t("plan.yearName", { year: y });

/** 목표가 놓이는 덩어리 자리: 세 층 + 다가오는 해(층은 year, 기간은 다음 해) */
export type Slot = Level | "nextYear";
export const slotLevel = (s: Slot): Level => (s === "nextYear" ? "year" : s);
/** 그 자리의 목표 묶음. 다가오는 해는 core 가 줄 때만(12월이거나 다음 해 목표가 있을 때) */
export const slotView = (ov: PlanOverview, s: Slot): LevelView | null => (s === "nextYear" ? (ov.upcoming?.year ?? null) : ov.levels[s]);
/** 만들기 API 에 줄 날짜: 다가오는 해는 그 해 1/1, 나머지는 오늘(안 줌) */
export const slotDate = (ov: PlanOverview, s: Slot): string | undefined => (s === "nextYear" ? ov.upcoming?.year?.period.start : undefined);
/** 덩어리 이름: 다가오는 해는 「2027년」 */
export function blockLabel(ov: PlanOverview, b: Block): string {
  if (b !== "nextYear") return BLOCK_LABEL[b];
  const v = ov.upcoming?.year;
  return v ? yearWord(v.period.start.slice(0, 4)) : BLOCK_LABEL.nextYear;
}
/** 처음 펼침: 주 + 다가오는 해에 목표가 있으면 그것도(연말 인터뷰 확정 뒤 「계획 보기」로 왔을 때 바로 보이게) */
export function initialOpenFor(ov: PlanOverview): Set<Block> {
  const out = initialOpen();
  if (ov.upcoming?.year?.goals.length) out.add("nextYear");
  return out;
}
/** 처음에 펼쳐 둔 덩어리 */
export const initialOpen = (): Set<Block> => new Set<Block>(["week"]);
export function toggleBlock(open: Set<Block>, b: Block): Set<Block> {
  const next = new Set(open);
  if (next.has(b)) next.delete(b);
  else next.add(b);
  return next;
}

/** 바로 위 층(주 → 달, 달 → 해). 올해 목표는 위 묶음 없음(core U26 과 같은 규칙) */
export const PARENT_LEVEL: Record<Level, Level | null> = { week: "month", month: "year", year: null };

/** 돌아보기 주소(U32·U35a 와 같은 꼴 — 화면은 U36b). 돌아보기 API 가 주·달만 있어 해·인생은 없음 */
export const reviewHash = (level: Level, start: string): string | null => (level === "week" || level === "month" ? `#/plan/review/${level}/${start}` : null);
export const INTERVIEW_HASH = "#/plan/interview";
export const PLAN_HASH = "#/plan";

/** 상한을 넘었을 때 OTTO 한 마디(막지는 않는다 — U26 overCap) */
export const capLine = (label: string, count: number): string => t("plan.capLine", { label, count });
/** 하나 더 넣으면 상한을 넘나(확인 줄에서 미리) */
export function willOverCap(ov: PlanOverview, s: Slot): boolean {
  const v = slotView(ov, s);
  return !!v && v.count + 1 > v.cap;
}

// ── 목표 추가 흐름 ─────────────────────────────
// 문장 입력 → (초안 API) 세는 법 한 줄 확인·고치기 + 위 목표 권함 → 「맞아요」 → 만들기 API. 확인 전에는 저장하지 않는다.

export type AddState =
  | { step: "idle" }
  | { step: "text"; text: string; busy?: boolean }
  | {
      step: "confirm";
      text: string;
      measure: Measure;
      explain: string;
      /** 세는 법 초안 그대로(고친 것과 견줌) */
      drafted: Measure;
      draftedExplain: string;
      /** 묶을 위 목표(null 이면 안 묶음) */
      parentId: string | null;
      /** OTTO 가 권한 위 목표 */
      suggestedParent: string | null;
      busy?: boolean;
    }
  | { step: "saved"; text: string; goalId: string; overCap: boolean; count: number };

export const IDLE: AddState = { step: "idle" };

/** 낱말 겹침 점수(두 글자 조각) — 위 목표 권함. 같은 조각이 없으면 0 */
export function overlap(a: string, b: string): number {
  const grams = (s: string) => {
    const t = s.replace(/[\s\p{P}\d]+/gu, "");
    const out = new Set<string>();
    for (let i = 0; i + 1 < t.length; i++) out.add(t.slice(i, i + 2));
    return out;
  };
  const ga = grams(a);
  let n = 0;
  for (const g of grams(b)) if (ga.has(g)) n++;
  return n;
}

/** 위 목표 보기(바로 위 층의 진행 중 목표 — 한눈에 놓인 이번 달·올해) */
export function parentChoices(ov: PlanOverview, level: Level): Goal[] {
  const p = PARENT_LEVEL[level];
  return p ? ov.levels[p].goals.filter((g) => g.status === "active") : [];
}

/** 고칠 때 위 목표 보기: 진행 중 위 목표 + 지금 묶인 것(끝낸 위 목표여도 풀 수 있게) */
export function editParentChoices(ov: PlanOverview, g: Goal): Goal[] {
  const p = PARENT_LEVEL[g.level];
  if (!p) return [];
  return ov.levels[p].goals.filter((x) => x.status === "active" || x.id === g.parentId);
}

/** OTTO 가 권할 위 목표: 낱말이 가장 많이 겹치는 것 하나(같은 점수면 앞 것), 하나도 안 겹치면 null */
export function suggestParent(text: string, parents: Goal[]): string | null {
  let best: { id: string; n: number } | null = null;
  for (const g of parents) {
    const n = overlap(text, g.text);
    if (n > 0 && (!best || n > best.n)) best = { id: g.id, n };
  }
  return best?.id ?? null;
}

/** 초안을 받은 뒤 확인 줄 상태(권한 위 목표를 미리 골라 둔다 — 풀 수 있음) */
export function confirmState(text: string, d: MeasureDraft, parents: Goal[]): AddState {
  const sp = suggestParent(text, parents);
  return { step: "confirm", text, measure: d.measure, explain: d.explain, drafted: d.measure, draftedExplain: d.explain, parentId: sp, suggestedParent: sp };
}

/** 세는 법 한 줄의 목표 숫자 고치기 — 「운동 횟수, 월~일, 4번이면 달성」의 숫자만 바꾼다 */
// 세는 법 글은 core(모델)가 쓴 한국어 꼴을 숫자만 바꾼다 — 영어 글이면 맞지 않아 그대로 둔다.
export function explainWithTarget(explain: string, target: number): string {
  const m = explain.match(/^(.*, )([\d,.]+)(만)?([^\d,]*?)( 이하면| ?이면) 달성$/);
  if (!m) return explain;
  const unit = m[4] ?? "";
  // i18n-ignore — core 세는 법 글의 한국어 꼴(원·만·달성)을 그대로 잇는다
  const num = unit === "원" && target >= 10_000 && target % 10_000 === 0 ? `${target / 10_000}만` : target.toLocaleString("ko-KR");
  return `${m[1]}${num}${unit}${m[5]} 달성`; // i18n-ignore
}

export const checkExplain = (): string => t("plan.checkExplain");

/** 세는 법을 고칠 수 있는 상태(더하기 확인 줄·목표 고치기 칸) */
interface MeasureFix {
  measure: Measure;
  explain: string;
  drafted: Measure;
  draftedExplain: string;
}

function fixTarget<T extends MeasureFix>(s: T, target: number): T {
  if (isCheck(s.measure) || !Number.isFinite(target) || target <= 0) return s;
  return { ...s, measure: { ...s.measure, target }, explain: explainWithTarget(s.explain, target) };
}

function fixCheck<T extends MeasureFix>(s: T, check: boolean): T {
  if (check) return { ...s, measure: { source: "check" }, explain: checkExplain() };
  return isCheck(s.drafted) ? s : { ...s, measure: s.drafted, explain: s.draftedExplain };
}

/** 확인 줄에서 목표 숫자 고치기(셀 수 있는 세는 법만) */
export const withTarget = (s: AddState, target: number): AddState => (s.step === "confirm" ? fixTarget(s, target) : s);

/** 확인 줄에서 「셀 수 없음(체크)」으로 바꾸기 · 다시 누르면 초안 세는 법으로 */
export const withCheck = (s: AddState, check: boolean): AddState => (s.step === "confirm" ? fixCheck(s, check) : s);

export const withParent = (s: AddState, parentId: string | null): AddState => (s.step === "confirm" ? { ...s, parentId } : s);

// ── 진척·프로젝트 ─────────────────────────────

/** 목표 줄 오른쪽 진척 글: 셀 수 있으면 「3/4」, 체크는 null(체크 상자로 그림) */
export const progressText = (g: Goal): string | null => (g.progress.kind === "count" ? g.progress.text : null);
/** 닿았나(줄 흐림·표시) */
export const reached = (g: Goal): boolean => g.status === "done" || (g.progress.kind === "count" ? g.progress.achieved : g.progress.done);

/** 프로젝트 요즘 상황 한 줄: 요약 첫 줄 → 하는 일 → 최근 활동 날짜 */
export function projectStatus(p: ProjectView): string | null {
  const s = p.summary?.lines.find((l) => l.trim());
  if (s) return s.trim();
  if (p.doing) return p.doing;
  const at = p.lastActiveAt ?? p.createdAt;
  if (!at) return null;
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return null;
  const k = new Date(d.getTime() + 9 * 3_600_000);
  return t("plan.recentActivity", { date: `${k.getUTCMonth() + 1}/${k.getUTCDate()}` });
}

export interface GoalProject {
  id: string;
  name: string;
  line: string | null;
}

/** 목표 id → 묶인 프로젝트(사용자가 확인한 태그만 — OTTO 권함은 작업실 방에서 확인). 보관한 프로젝트는 뺌 */
export function projectsByGoal(board: ProjectBoard | null): Map<string, GoalProject[]> {
  const out = new Map<string, GoalProject[]>();
  if (!board) return out;
  for (const p of [...board.projects, ...board.quietOver30d]) {
    if (p.archivedAt) continue;
    for (const t of p.goalTags) {
      if (t.suggested) continue;
      const list = out.get(t.goalId) ?? [];
      if (!list.some((x) => x.id === p.id)) list.push({ id: p.id, name: p.name, line: projectStatus(p) });
      out.set(t.goalId, list);
    }
  }
  return out;
}

/** 인생 층이 비었나(인터뷰 확정 전) */
export const lifeEmpty = (ov: PlanOverview): boolean => !ov.life.direction.trim() && ov.life.areas.length === 0;

/** 덩어리 머리 옆 기간 글(숫자 개수는 넣지 않는다 — 띠 머리 개수 없음 규칙) */
export function periodText(level: Level, start: string, end: string): string {
  const md = (s: string) => `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}`;
  if (level === "week") return `${md(start)}~${md(end)}`;
  if (level === "month") return monthWord(Number(start.slice(5, 7)));
  return yearWord(start.slice(0, 4));
}

// ── 이미 만든 목표 고치기(F1-1) ─────────────────────────────
// 목표 줄 「고치기」 → 글·목표 숫자·체크로·위 목표 묶기/풀기 → 「저장」. 글이 바뀌면 바로 저장하지 않고 세는 법 초안을 다시 받아
// 확인 줄(「OTTO 이렇게 셀게요」)에서 「맞아요」를 눌러야 저장(더하기와 같은 규칙). 「내려놓기」는 status dropped, 「지우기」는 한 번 더 물은 뒤.

export interface EditState extends MeasureFix {
  goalId: string;
  level: Level;
  /** form: 고치는 칸 · confirm: 글이 바뀌어 다시 잡은 세는 법 확인 */
  step: "form" | "confirm";
  text: string;
  parentId: string | null;
  /** 고치기 전 값(바뀐 칸만 보내려고) */
  orig: { text: string; measure: Measure; parentId: string | null };
  /** 「지우기」를 한 번 눌러 확인을 기다림 */
  sure: "remove" | null;
  busy?: boolean;
}

export function startEdit(g: Goal): EditState {
  return {
    goalId: g.id,
    level: g.level,
    step: "form",
    text: g.text,
    measure: g.measure,
    explain: g.explain,
    drafted: g.measure,
    draftedExplain: g.explain,
    parentId: g.parentId,
    orig: { text: g.text, measure: g.measure, parentId: g.parentId },
    sure: null,
  };
}

/** 글이 바뀌었나(앞뒤 빈칸은 빼고 본다 — core 도 trim) */
export const textChanged = (e: EditState): boolean => e.text.trim() !== e.orig.text;
export const editTarget = (e: EditState, target: number): EditState => fixTarget(e, target);
export const editCheck = (e: EditState, check: boolean): EditState => fixCheck(e, check);
export const editParent = (e: EditState, parentId: string | null): EditState => ({ ...e, parentId });

/** 글이 바뀐 뒤 받은 세는 법 초안 → 확인 줄 */
export const editConfirm = (e: EditState, d: MeasureDraft): EditState => ({ ...e, step: "confirm", measure: d.measure, explain: d.explain, drafted: d.measure, draftedExplain: d.explain });

const sameMeasure = (a: Measure, b: Measure): boolean => JSON.stringify(a) === JSON.stringify(b);

/** 보낼 고치기 몸: 바뀐 칸만. 빈 몸이면 고친 것 없음 */
export function editPatch(e: EditState): GoalPatch {
  const p: GoalPatch = {};
  const t = e.text.trim();
  if (t && t !== e.orig.text) p.text = t;
  if (!sameMeasure(e.measure, e.orig.measure)) p.measure = e.measure;
  if (e.parentId !== e.orig.parentId) p.parentId = e.parentId;
  return p;
}

// ── 인생 층 손 고침(F1-1) ─────────────────────────────
// 방향 문장 + 영역(이름·모습)을 고쳐 PUT /api/plan/life(통째로 바꿈). 숫자 칸은 두지 않는다(core 도 거절).

export interface LifeEdit {
  direction: string;
  areas: { name: string; vision: string }[];
  busy?: boolean;
}

/** 영역 수 상한(core LifeSchema max 12) */
export const MAX_AREAS = 12;

export const startLifeEdit = (life: LifePlan): LifeEdit => ({ direction: life.direction, areas: life.areas.map((a) => ({ name: a.name, vision: a.vision })) });

/** 저장 몸: 글을 다듬고, 이름·모습이 모두 빈 줄은 뺀다 */
export function lifeInput(e: LifeEdit): LifeInput {
  return {
    direction: e.direction.trim(),
    areas: e.areas.map((a) => ({ name: a.name.trim(), vision: a.vision.trim() })).filter((a) => a.name || a.vision),
  };
}

/** 저장 전에 막을 일(모습만 있고 이름이 빈 영역) — 없으면 null */
export const lifeProblem = (e: LifeEdit): string | null => (lifeInput(e).areas.some((a) => !a.name) ? t("plan.needAreaName") : null);

/** 목표 장애물 한 줄(O-26 WOOP): 「막히면 — 야근이 이어질 때 → 아침에 30분 뛴다」. 한쪽만 있으면 있는 쪽만 */
export function obstacleLine(o: { if: string; then: string }): string {
  const i = o.if.trim();
  const t = o.then.trim();
  if (i && t) return tr("plan.obstacleBoth", { when: i, then: t });
  if (i) return tr("plan.obstacleWhen", { when: i });
  return tr("plan.obstacleThen", { then: t });
}
