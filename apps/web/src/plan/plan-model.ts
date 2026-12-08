// 계획 탭(U36)의 순수 셈 — 덩어리 차례·펼침, 목표 추가 흐름의 상태, 세는 법 고치기, 위 목표 권함, 묶인 프로젝트 한 줄, 상한 한 마디.
// 화면(plan-view.tsx)은 이 함수들만 부르고, 시험은 DOM 없이 이것과 정적 그림으로 본다.
import type { ProjectBoard, ProjectView } from "../projects/projects-api.ts";
import { isCheck, type Block, type Goal, type Level, type Measure, type MeasureDraft, type PlanOverview } from "./plan-api.ts";

/** 덩어리 차례: 이번 주(펼침) → 이번 달 → 올해 → 인생 */
export const BLOCKS: Block[] = ["week", "month", "year", "life"];
export const BLOCK_LABEL: Record<Block, string> = { week: "이번 주", month: "이번 달", year: "올해", life: "인생" };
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
export const capLine = (level: Level, count: number): string => `${BLOCK_LABEL[level]} 목표가 ${count}개예요. 하나 내려놓을까요?`;
/** 하나 더 넣으면 상한을 넘나(확인 줄에서 미리) */
export const willOverCap = (ov: PlanOverview, level: Level): boolean => ov.levels[level].count + 1 > ov.levels[level].cap;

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

/** 위 목표 보기(바로 위 층의 진행 중 목표) */
export function parentChoices(ov: PlanOverview, level: Level): Goal[] {
  const p = PARENT_LEVEL[level];
  return p ? ov.levels[p].goals.filter((g) => g.status === "active") : [];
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
export function explainWithTarget(explain: string, target: number): string {
  const m = explain.match(/^(.*, )([\d,.]+)(만)?([^\d,]*?)( 이하면| ?이면) 달성$/);
  if (!m) return explain;
  const unit = m[4] ?? "";
  const num = unit === "원" && target >= 10_000 && target % 10_000 === 0 ? `${target / 10_000}만` : target.toLocaleString("ko-KR");
  return `${m[1]}${num}${unit}${m[5]} 달성`;
}

export const CHECK_EXPLAIN = "셀 수 있는 기록이 없어 완료 체크로 확인";

/** 확인 줄에서 목표 숫자 고치기(셀 수 있는 세는 법만) */
export function withTarget(s: AddState, target: number): AddState {
  if (s.step !== "confirm" || isCheck(s.measure) || !Number.isFinite(target) || target <= 0) return s;
  return { ...s, measure: { ...s.measure, target }, explain: explainWithTarget(s.explain, target) };
}

/** 확인 줄에서 「셀 수 없음(체크)」으로 바꾸기 · 다시 누르면 초안 세는 법으로 */
export function withCheck(s: AddState, check: boolean): AddState {
  if (s.step !== "confirm") return s;
  if (check) return { ...s, measure: { source: "check" }, explain: CHECK_EXPLAIN };
  return isCheck(s.drafted) ? s : { ...s, measure: s.drafted, explain: s.draftedExplain };
}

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
  return `최근 활동 ${k.getUTCMonth() + 1}/${k.getUTCDate()}`;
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
  if (level === "month") return `${Number(start.slice(5, 7))}월`;
  return `${start.slice(0, 4)}년`;
}
