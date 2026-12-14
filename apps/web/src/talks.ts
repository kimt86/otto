// 들은 것 하루 대화 기록(#/heard/talks · #/heard/talks/day/<날짜>)의 순수 계산 — 화면(talks-day.tsx)과 시험이 같이 쓴다.
// 자료는 core 하루 묶음 API(GET /api/insights/days · /api/insights/days/:date — 대화 정리 묶음 위, F1-4). 모모 talk-cards 카드(종류·보내기·치우기)는 걷었다.
import { wallClock } from "@otto/shared/tz";
import type { GlanceTalk } from "./api.ts";
import { span, talkLine, type SayPart } from "./talk-lines.ts";
import { t as tr } from "./i18n.ts";

/** 요일 이름(0 = 일요일) — 글 묶음의 빈칸으로 나눈 일곱 낱말 */
const wd = (key: "heard.weekdaysShort" | "heard.weekdaysLong", i: number) => tr(key).split(" ")[i] ?? "";
const kst = (ms: number) => wallClock(ms);
/** 한국 날짜 YYYY-MM-DD */
export const kstDay = (ms: number) => kst(ms).toISOString().slice(0, 10);
const hm = (ms: number) => kst(ms).toISOString().slice(11, 16);

/** "2026-10-28" → "10/28(수)" */
export function dayShort(ymd: string): string {
  const t = new Date(`${ymd}T00:00:00Z`);
  if (Number.isNaN(t.getTime())) return ymd;
  return tr("heard.dayShort", { m: t.getUTCMonth() + 1, d: t.getUTCDate(), w: wd("heard.weekdaysShort", t.getUTCDay()) });
}

/** "2026-10-26" → "10월 26일 월요일" */
export function dayTitle(ymd: string): string {
  const t = new Date(`${ymd}T00:00:00Z`);
  if (Number.isNaN(t.getTime())) return ymd;
  return tr("heard.dayTitle", { mon: tr("heard.months").split(" ")[t.getUTCMonth()] ?? "", d: t.getUTCDate(), w: wd("heard.weekdaysLong", t.getUTCDay()) });
}
export type DayRel = "today" | "yesterday";
/** 오늘·어제면 그 갈래, 아니면 null */
export function dayRel(ymd: string, now: number): DayRel | null {
  const today = kstDay(now);
  if (ymd === today) return "today";
  return ymd === kstDay(Date.parse(`${today}T12:00:00Z`) - 86_400_000) ? "yesterday" : null;
}
export const isDay = (s: string | null | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

/**
 * 들은 것 첫 문장(코드가 만든다). 「오늘 대화 5개를 들었습니다.」, 0개면 「오늘은 아직 들은 대화가 없습니다.」.
 * 오늘이 아닌 날은 「어제 …」·「10월 26일 월요일에 …」.
 */
export function talksSay(o: { date: string; rel: DayRel | null; count: number }): SayPart[] {
  const day = o.rel === "today" ? tr("heard.relToday") : o.rel === "yesterday" ? tr("heard.relYesterday") : tr("heard.dayOn", { date: dayTitle(o.date) });
  if (o.count <= 0) return [{ text: o.rel === "today" ? tr("heard.talksNoneToday") : tr("heard.talksNoneOn", { day }) }];
  return [{ text: tr("heard.talksHeardPre", { day }) }, { text: tr("heard.talksHeardCount", { count: o.count }), tone: "accent" }, { text: tr("heard.talksHeardPost") }];
}

/** 하루 대화 기록의 한 줄 = 대화 묶음 하나 */
export interface TalkLine {
  key: number;
  /** 시작 한국 시각 「09:12」 */
  at: string;
  /** 길이 「7분」, 이어지는 중이면 「지금」 */
  took: string;
  /** 한 줄 요약(없으면 상태 글 — talk-lines.ts talkLine) */
  text: string;
  /** 요약이 아직 없음(흐리게) */
  dim: boolean;
  /** 그 대화에서 안경에 띄운 힌트 수 */
  hints: number;
  /** 대화 상세 */
  href: string;
}

/** 그날 대화 묶음 → 줄(새 것부터) */
export function talkLines(talks: GlanceTalk[]): TalkLine[] {
  return [...talks]
    .sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0))
    .map((t) => ({
      key: t.id,
      at: hm(Date.parse(t.startedAt)),
      took: t.state === "live" ? tr("heard.now") : span(t.startedAt, t.endedAt),
      text: talkLine(t).replace(/\s+/g, " ").trim(),
      dim: !t.summary,
      hints: t.counts?.hints ?? 0,
      href: `#/heard/talks/${t.id}`,
    }));
}

/** 날짜별 모든 대화(#/heard/talks)에 처음 보이는 날 수(오늘 또는 가장 최근 날 + 그 앞 날) — 「앞 날 더 보기」로 하루씩 늘린다 */
export const TALK_DAYS_SHOWN = 2;
