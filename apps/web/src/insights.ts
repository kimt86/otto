// 대화 정리 #/now/talks(docs/insights.md)의 계산(순수 함수). 화면은 들은 것 대화 지면(heard/talk-page.tsx).
// 기간 칩 → 한국 날짜 범위, 목록을 날짜 머리로 묶기, 항목 수 글, 할 일 줄의 상태(올릴 수 있나·승인 기다림 등). 시각은 모두 한국 시각.
import { localDay, localHm } from "@otto/shared/tz";
import { t } from "./i18n.ts";
import { monthParam, weekdayLong, weekdayShort } from "./today/dates.ts";
import type { GlanceTalk, InsightCounts, InsightDetail, InsightTodo } from "./api.ts";

const DAY_MS = 86_400_000;
const kstDate = (ms: number) => localDay(ms);
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/** 들은 대화 주소(2026-10-28 G2 화면 대화 칸으로 옮김 — nav.ts) */
export { TALKS_HASH } from "./nav.ts";

export type RangeKey = "today" | "yesterday" | "7d" | "30d" | "day";
export const RANGES: { key: Exclude<RangeKey, "day">; label: string }[] = [
  { key: "today", get label() { return t("today.rangeToday"); } },
  { key: "yesterday", get label() { return t("today.rangeYesterday"); } },
  { key: "7d", get label() { return t("today.range7d"); } },
  { key: "30d", get label() { return t("today.range30d"); } },
];
export const DEFAULT_RANGE: RangeKey = "7d";

/** 기간 → from~to(한국 날짜, 둘 다 포함). day 는 그 하루. 30일 앞은 서버가 보관 기한에서 자른다 */
export function rangeDates(r: RangeKey, now: number, day?: string | null): { from: string; to: string } {
  const today = kstDate(now);
  switch (r) {
    case "today":
      return { from: today, to: today };
    case "yesterday":
      return { from: addDays(today, -1), to: addDays(today, -1) };
    case "7d":
      return { from: addDays(today, -6), to: today };
    case "30d":
      return { from: addDays(today, -29), to: today };
    case "day":
      return day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? { from: day, to: day } : { from: today, to: today };
  }
}

/** 2026-10-20 → "10월 20일 화요일"(오늘·어제면 앞에) */
export function dayLabel(d: string, now: number): string {
  const x = new Date(`${d}T00:00:00Z`);
  const base = t("today.dateLong", { m: monthParam(x.getUTCMonth() + 1), d: x.getUTCDate(), wd: weekdayLong(x.getUTCDay()) });
  const today = kstDate(now);
  return d === today ? t("today.todayComma", { date: base }) : d === addDays(today, -1) ? t("today.yesterdayComma", { date: base }) : base;
}

/** 목록(새 것부터)을 시작한 한국 날짜로 묶는다 — 순서는 그대로 */
export function byDay<T extends Pick<GlanceTalk, "startedAt">>(talks: T[]): { day: string; talks: T[] }[] {
  const out: { day: string; talks: T[] }[] = [];
  for (const t of talks) {
    const d = kstDate(Date.parse(t.startedAt));
    const last = out.at(-1);
    if (last?.day === d) last.talks.push(t);
    else out.push({ day: d, talks: [t] });
  }
  return out;
}

/** "결정 2 · 할 일 1 · 질문 1 · 힌트 2"(있는 것만). 핵심 내용은 세지 않는다(거의 늘 있음) */
export function countsText(c: InsightCounts | null | undefined): string {
  if (!c) return "";
  return [
    c.decisions && t("today.countDecisions", { count: c.decisions }),
    c.todos && t("today.countTodos", { count: c.todos }),
    c.questions && t("today.countQuestions", { count: c.questions }),
    c.hints && t("today.countHints", { count: c.hints }),
  ]
    .filter(Boolean)
    .join(", ");
}

export const WHO: Record<InsightTodo["who"], string> = {
  get me() {
    return t("today.whoMe");
  },
  get other() {
    return t("today.whoOther");
  },
  get unknown() {
    return t("today.whoUnknown");
  },
};

/** 2026-10-22 → 10/22(목) */
export function dueShort(d: string): string {
  const x = new Date(`${d}T00:00:00Z`);
  return `${x.getUTCMonth() + 1}/${x.getUTCDate()}(${weekdayShort(x.getUTCDay())})`;
}

/** 근거 시각 14:05 */
export const refTime = (iso: string) => localHm(Date.parse(iso));

/**
 * 상세의 항목 정리 상태 글 + "다시 정리" 버튼을 띄울지. "정리 중"은 서버가 실제로 줄에 세웠을 때(pending)만 —
 * 한 번 실패해 기다림(retry)·두 번 실패(failed)·정리할 것 없음(빈 항목)은 다른 글과 다시 정리. 끝나지 않은 묶음·짧은 묶음은 null(요약 자리 글로 충분).
 */
export function insightsNote(x: Pick<InsightDetail, "state" | "insightsState" | "retryAt" | "canRetry" | "insights">): { text: string; retry: boolean } | null {
  if (x.state !== "done") return null;
  const retry = x.canRetry;
  switch (x.insightsState) {
    case "pending":
      return { text: t("today.insPending"), retry: false };
    case "retry":
      return { text: x.retryAt ? t("today.insRetryAt", { time: refTime(x.retryAt) }) : t("today.insRetry"), retry };
    case "failed":
      return { text: retry ? t("today.insFailedRetry") : t("today.insFailed"), retry };
    case "ready": {
      const i = x.insights;
      return i && i.points.length + i.decisions.length + i.todos.length + i.questions.length === 0 ? { text: t("today.insEmpty"), retry } : null;
    }
    default:
      return null;
  }
}
