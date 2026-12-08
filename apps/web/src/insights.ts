// 대화 정리 #/now/talks(docs/insights.md)의 계산(순수 함수). 화면은 insights-view.tsx.
// 기간 칩 → 한국 날짜 범위, 목록을 날짜 머리로 묶기, 항목 수 글, 할 일 줄의 상태(올릴 수 있나·승인 기다림 등). 시각은 모두 한국 시각.
import type { GlanceTalk, InsightCounts, InsightDetail, InsightTodo } from "./api.ts";

const KST = 9 * 3600_000;
const DAY_MS = 86_400_000;
const DAYS = ["일", "월", "화", "수", "목", "금", "토"];
const kstDate = (ms: number) => new Date(ms + KST).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/** 들은 대화 주소(2026-10-28 G2 화면 대화 칸으로 옮김 — nav.ts) */
export { TALKS_HASH } from "./nav.ts";

export type RangeKey = "today" | "yesterday" | "7d" | "30d" | "day";
export const RANGES: { key: Exclude<RangeKey, "day">; label: string }[] = [
  { key: "today", label: "오늘" },
  { key: "yesterday", label: "어제" },
  { key: "7d", label: "7일" },
  { key: "30d", label: "30일" },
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
  const t = new Date(`${d}T00:00:00Z`);
  const base = `${t.getUTCMonth() + 1}월 ${t.getUTCDate()}일 ${DAYS[t.getUTCDay()]}요일`;
  const today = kstDate(now);
  return d === today ? `오늘, ${base}` : d === addDays(today, -1) ? `어제, ${base}` : base;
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
    c.decisions && `결정 ${c.decisions}`,
    c.todos && `할 일 ${c.todos}`,
    c.questions && `질문 ${c.questions}`,
    c.hints && `힌트 ${c.hints}`,
  ]
    .filter(Boolean)
    .join(", ");
}

export const WHO: Record<InsightTodo["who"], string> = { me: "나", other: "다른 사람", unknown: "누가 할지 모름" };

/** 2026-10-22 → 10/22(목) */
export function dueShort(d: string): string {
  const t = new Date(`${d}T00:00:00Z`);
  return `${t.getUTCMonth() + 1}/${t.getUTCDate()}(${DAYS[t.getUTCDay()]})`;
}

/**
 * 할 일 줄 오른쪽: 올릴 수 있나(버튼) + 상태 글.
 * 다른 사람 할 일은 못 올림. 올린 카드가 기다림·실행 중·추가됨이면 버튼 없음, 거절·만료·실패면 다시 올릴 수 있음.
 */
export function todoAction(t: Pick<InsightTodo, "who" | "approval">): { can: boolean; label: string | null; tone: "wait" | "done" | "bad" | null } {
  if (t.who === "other") return { can: false, label: null, tone: null };
  const a = t.approval;
  if (!a) return { can: true, label: null, tone: null };
  if (a.status === "pending") return { can: false, label: "승인 기다림, 한눈에 맨 위", tone: "wait" };
  if (a.status === "approved" || a.status === "auto_approved") {
    if (a.execStatus === "failed") return { can: true, label: "추가 실패", tone: "bad" };
    if (a.execStatus === "succeeded") return { can: false, label: "Google 할 일에 추가됨", tone: "done" };
    return { can: false, label: "추가하는 중", tone: "wait" };
  }
  return { can: true, label: a.status === "denied" ? "거절함" : a.status === "expired" ? "만료됨" : "닫힘", tone: null };
}

/** 근거 시각 14:05 */
export const refTime = (iso: string) => new Date(Date.parse(iso) + KST).toISOString().slice(11, 16);

/**
 * 상세의 항목 정리 상태 글 + "다시 정리" 버튼을 띄울지. "정리 중"은 서버가 실제로 줄에 세웠을 때(pending)만 —
 * 한 번 실패해 기다림(retry)·두 번 실패(failed)·정리할 것 없음(빈 항목)은 다른 글과 다시 정리. 끝나지 않은 묶음·짧은 묶음은 null(요약 자리 글로 충분).
 */
export function insightsNote(t: Pick<InsightDetail, "state" | "insightsState" | "retryAt" | "canRetry" | "insights">): { text: string; retry: boolean } | null {
  if (t.state !== "done") return null;
  const retry = t.canRetry;
  switch (t.insightsState) {
    case "pending":
      return { text: "AI 가 항목을 정리하는 중… (잠시 뒤 채워집니다)", retry: false };
    case "retry":
      return { text: `항목 정리에 실패했습니다 — ${t.retryAt ? `${refTime(t.retryAt)}쯤 ` : ""}저절로 다시 해 봅니다.`, retry };
    case "failed":
      return { text: retry ? "항목 정리에 두 번 실패했습니다 — 원문을 보거나 다시 정리해 보세요." : "항목을 정리하지 못했습니다(AI 연결 없음) — 원문을 보세요.", retry };
    case "ready": {
      const i = t.insights;
      return i && i.points.length + i.decisions.length + i.todos.length + i.questions.length === 0 ? { text: "결정·할 일·질문으로 정리할 것이 없는 대화입니다.", retry } : null;
    }
    default:
      return null;
  }
}
