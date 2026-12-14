// 힌트 기록 화면(g2-hints.tsx)의 글·계산 — 순수 함수(시험: hints.test.ts).
import { t } from "./i18n.ts";
import { weekdayShort } from "./today/dates.ts";
import type { HintCounts, HintRecord, HintScene, HintScore, HintStats } from "./api.ts";

export const SCORES: readonly HintScore[] = ["good", "ok", "bad"];
export const SCORE_LABEL: Record<HintScore, string> = {
  get good() {
    return t("today.scoreGood");
  },
  get ok() {
    return t("today.scoreOk");
  },
  get bad() {
    return t("today.scoreBad");
  },
};
export const SCENE_LABEL: Record<string, string> = {
  get commitment() {
    return t("today.sceneCommitment");
  },
  get curious() {
    return t("today.sceneCurious");
  },
};
/** 장면(기록 거르기 순서 — 약속·기한은 2026-10-27 에 없앴지만 30일 동안 기록이 남는다) */
export const SCENES: readonly HintScene[] = ["commitment", "curious"];
export const SHOWN_LABEL: Record<NonNullable<HintRecord["shown"]>, string> = {
  get glasses() {
    return t("today.shownGlasses");
  },
  get off() {
    return t("today.shownOff");
  },
  get offline() {
    return t("today.shownOffline");
  },
  get late() {
    return t("today.shownLate");
  },
};
/** 빈도 고르기(0 = 제한 없음) */
export const INTERVALS = [0, 1, 2, 3, 5, 10, 15, 30, 60] as const;
/** 안경에 보이는 시간 고르기(초, core 3~60 · 기본 10) */
export const SHOW_SECS = [5, 8, 10, 15, 20, 30] as const;

/** 빈도 글: 0 → "제한 없음", n → "n분에 1개" */
export const intervalText = (min: number) => (min <= 0 ? t("today.intervalNone") : t("today.intervalEvery", { min }));


/** 2026-10-22 → 10/22 (목), 시각이 있으면 붙임 */
export function dueText(h: Pick<HintRecord, "due" | "dueTime">): string | null {
  if (!h.due) return h.dueTime ?? null;
  const d = new Date(`${h.due}T00:00:00Z`);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} (${weekdayShort(d.getUTCDay())})${h.dueTime ? ` ${h.dueTime}` : ""}`;
}

export const kindText = (h: Pick<HintRecord, "scene" | "kind">) =>
  h.scene === "commitment" ? (h.kind === "event" ? t("today.kindEvent") : t("today.kindTodo")) : (SCENE_LABEL[h.scene] ?? h.scene);

/** 머리 글: "안경에 바로 · 제한 없음" */
export function modeText(s: { glasses: boolean; intervalMin: number }): string {
  return s.glasses ? t("today.modeGlasses", { interval: intervalText(s.intervalMin) }) : t("today.modeLogOnly");
}

/** 며칠 뒤 지우나: 점수도 담음도 없으면 bare 일, 있으면 scored 일(core g2/suggestions.ts 와 같게) */
export function daysLeft(h: Pick<HintRecord, "createdAt" | "score" | "acceptedAt">, keep: { bare: number; scored: number }, now: number): number {
  const days = h.score || h.acceptedAt ? keep.scored : keep.bare;
  return Math.max(0, Math.ceil((Date.parse(h.createdAt) + days * 86_400_000 - now) / 86_400_000));
}

/** 2026-10-19 → 10/19 (월) */
const md = (d: string) => {
  const x = new Date(`${d}T00:00:00Z`);
  return `${x.getUTCMonth() + 1}/${x.getUTCDate()} (${weekdayShort(x.getUTCDay())})`;
};
export const periodText = (b: { start: string; end: string }, by: HintStats["by"]) => (by === "day" || b.start === b.end ? md(b.start) : `${md(b.start)} ~ ${md(b.end)}`);

/** 집계 표 줄: 최근 기간 먼저, 기록이 없는 기간은 뺀다 */
export function statRows(s: HintStats): (HintCounts & { start: string; end: string })[] {
  return s.buckets.filter((b) => b.total > 0).reverse();
}

/** 고른 것들 바꾸기: 다 골랐으면 다 풀고, 아니면 다 고른다 */
export function toggleAll(selected: ReadonlySet<number>, visible: readonly number[]): Set<number> {
  const all = visible.length > 0 && visible.every((id) => selected.has(id));
  const next = new Set(selected);
  for (const id of visible) {
    if (all) next.delete(id);
    else next.add(id);
  }
  return next;
}
