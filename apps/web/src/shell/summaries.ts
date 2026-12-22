// 목차 단의 살아 있는 요약 — docs/design.md §4.3. 자리마다 caption 한 줄(「할 일 3 · 일정 2」「이번 주 2/4」…)과 프로젝트 이름 목록.
// GET /api/today 하나로 만든다(오늘 할 일·일정·사다리·작업실 보고판·안경 상태·기록 빈 곳). 자료가 바뀌면(otto:data) 다시 읽는다.
import { useCallback, useEffect, useState } from "react";
import { useLiveRefresh, type DataType } from "../live-data.ts";
import type { TabId } from "../nav.ts";
import { t } from "../i18n.ts";
import { todayApi, type TodayView } from "../today/today-api.ts";
import { askWords, todaySlots } from "../records/book/book-data.ts";
import { todayIso } from "../records/book/dates.ts";
import { recordsApi } from "../records/records-api.ts";

export interface ContentsProject {
  id: string;
  name: string;
  /** 승인·질문 카드를 기다리는 세션 수 */
  approvals: number;
  quiet: boolean;
  /** 프로젝트 세션(질문·승인 강조 판정 — asking.tsx). 옛 자료·시험은 없다 */
  sessions?: { host: string; sessionId: string; name: string; state: string }[];
}

export interface Summaries {
  lines: Record<TabId, string>;
  projects: ContentsProject[];
  listening: boolean;
  planDue: boolean;
  /** 오늘 남은 할 일·일정 한 줄(없으면 빈 글) — 왼쪽 단 추천(O-78) */
  todayLeft: string;
}

export const EMPTY_SUMMARIES: Summaries = {
  lines: { today: "", plan: "", records: "", errands: "", workshop: "", heard: "" },
  projects: [],
  listening: false,
  planDue: false,
  todayLeft: "",
};

/**
 * /api/today → 자리별 요약(순수). ask 는 기록장 리드 문장과 같은 셈(todaySlots → askWords)으로 낸 「아직 없는 것」 —
 * 주면 기록 줄은 그것으로 쓴다(기록장 「아침과 일기가 아직이에요.」와 어긋나지 않게). 없으면 /api/today 의 strip.gaps.
 */
export function summariesOf(v: TodayView, ask?: string[] | null): Summaries {
  const todos = v.ladder?.todos.length ?? 0;
  const events = (v.events ?? []).filter((e) => !e.ended).length;
  const today = todos || events ? [todos ? t("shell.sumTodos", { count: todos }) : "", events ? t("shell.sumEvents", { count: events }) : ""].filter(Boolean).join(" · ") : t("shell.sumTodayEmpty");
  const week = v.ladder?.levels.find((l) => l.level === "week");
  const month = v.ladder?.levels.find((l) => l.level === "month");
  const plan = week && week.count ? t("shell.sumWeek", { reached: week.reached, count: week.count }) : month && month.count ? t("shell.sumMonth", { reached: month.reached, count: month.count }) : t("shell.sumNoPlan");
  const gaps = ask ?? (v.strip?.gaps ?? []).map((g) => g.label);
  const records = gaps.length ? (gaps.length > 2 ? t("shell.sumGapsMore", { list: gaps.slice(0, 2).join(" · "), more: gaps.length - 2 }) : t("shell.sumGaps", { list: gaps.slice(0, 2).join(" · ") })) : ask || v.strip ? t("shell.sumAllWritten") : "";
  const projects = (v.board?.projects ?? []).map((p) => ({ id: p.id, name: p.name, approvals: p.approvals, quiet: p.folded, sessions: p.sessions ?? [] }));
  const asks = projects.reduce((n, p) => n + p.approvals, 0);
  const moving = projects.filter((p) => !p.quiet).length;
  const workshop = asks ? t("shell.workshopAsks", { count: asks }) : moving ? t("shell.sumMoving", { count: moving }) : projects.length ? t("shell.sumQuiet") : "";
  const g2 = v.g2;
  const listening = g2?.state === "listening";
  const heard = listening ? t("shell.listening") : g2 && g2.talksToday ? t("shell.sumTalksToday", { count: g2.talksToday }) : t("shell.sumResting");
  return {
    // 심부름 줄은 App 이 /api/aside/errands 수로 채운다(errandSummary)
    lines: { today, plan, records, errands: "", workshop, heard },
    projects: orderProjects(projects),
    listening,
    todayLeft: todos || events ? today : "",
    planDue: !!(v.strip?.review && (v.strip.review.week || v.strip.review.month)),
  };
}

/** 움직이는 것 → 조용한 것(각 묶음은 core 차례 — 최근 활동. O-30 「내 차례」 차례 없음) */
export function orderProjects(ps: ContentsProject[]): ContentsProject[] {
  const rank = (p: ContentsProject) => (p.quiet ? 1 : 0);
  return [...ps].sort((a, b) => rank(a) - rank(b));
}

// records/book todaySlots 가 한국어 끼니 낱말로 견준다(화면 낱말은 records 자리가 바꾼다)
const SLOT_WORD: Record<string, string> = { breakfast: "아침", lunch: "점심", dinner: "저녁", snack: "간식" }; // i18n-ignore

/** 기록장 리드와 같은 「아직 없는 것」 — 오늘 끼니(meal) + core 빈 곳(/api/records/gaps) + 지금 시각 */
export async function recordAsk(now: number = Date.now()): Promise<string[]> {
  const date = todayIso(now);
  const [g, m] = await Promise.all([recordsApi.gaps(date), recordsApi.list("meal", { from: date, to: date, limit: 50 })]);
  const meals = m.records.map((r) => ({ id: `meal:${r.id}`, lens: "food", date, title: "", raw: { word: SLOT_WORD[String(r.slot ?? "")] ?? "간식" } })); // i18n-ignore
  return askWords(todaySlots(meals, g.gaps, new Date(now).getHours()));
}

const LIVE: readonly DataType[] = ["todos.changed", "plan.changed", "records.changed", "records.line", "command.run"];

/** 들은 것 미리 보기(#/heard/live?demo)가 「듣는 중」인 동안 자리 줄도 듣는 중으로 보이게(가짜 — 서버에는 안 감) */
export const DEMO_LISTEN_EVENT = "otto:demo-listening";
export function setDemoListening(on: boolean): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(DEMO_LISTEN_EVENT, { detail: on }));
}

/** 목차 단 요약 읽기. on 이 false(폰)면 읽지 않는다. signal 이 바뀌면(프로젝트·세션 소식) 다시 */
export function useSummaries(on: boolean, signal: number): Summaries {
  const [s, setS] = useState<Summaries>(EMPTY_SUMMARIES);
  const load = useCallback(() => {
    if (!on) return;
    return Promise.all([todayApi.today(), recordAsk().catch(() => null)])
      .then(([v, ask]) => setS(summariesOf(v, ask)))
      .catch(() => {});
  }, [on]);
  useEffect(() => void load(), [load, signal]);
  useLiveRefresh(LIVE, () => load(), { onVisible: true, key: "shell-contents" });
  const [demo, setDemo] = useState(false);
  useEffect(() => {
    const on = (e: Event) => setDemo(!!(e as CustomEvent<boolean>).detail);
    window.addEventListener(DEMO_LISTEN_EVENT, on);
    return () => window.removeEventListener(DEMO_LISTEN_EVENT, on);
  }, []);
  return demo && !s.listening ? { ...s, listening: true, lines: { ...s.lines, heard: t("shell.listening") } } : s;
}
