// 렌즈 대표 자리가 보는 올해 목표(D2-5) — 「올해 17편 / 24」의 24. 계획(GET /api/plan)의 해 목표 중 그 기록을 세는 것.
import { planApi, type Goal, type PlanOverview, type SourceId } from "../../plan/plan-api.ts";
import { cached } from "./lens-kit.ts";

export interface YearGoal {
  text: string;
  current: number | null;
  target: number;
}

/** 해 목표 가운데 source 를 count 로 세는 첫 목표(진행 중인 것 먼저) */
export function yearGoalOf(plan: Pick<PlanOverview, "levels">, source: SourceId): YearGoal | null {
  const goals: Goal[] = plan.levels?.year?.goals ?? [];
  const hit = goals
    .filter((g) => g.measure.source === source && g.status !== "dropped")
    .sort((a, b) => Number(b.status === "active") - Number(a.status === "active"))[0];
  if (!hit || hit.progress.kind !== "count") return null;
  return { text: hit.text, current: hit.progress.current, target: hit.progress.target };
}

/** 계획을 읽어 올해 목표(없거나 못 읽으면 null) */
export async function loadYearGoal(source: SourceId): Promise<YearGoal | null> {
  try {
    const plan = await cached("plan:overview", 30_000, () => planApi.overview());
    return yearGoalOf(plan, source);
  } catch {
    return null;
  }
}
