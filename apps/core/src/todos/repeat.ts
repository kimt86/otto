// 할 일 반복 규칙(U21) — RRULE 부분집합. 표(todos.repeat_rule)에는 정규화한 RRULE 글자로 둔다.
//   매일      FREQ=DAILY
//   평일      FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR
//   매주 요일 FREQ=WEEKLY;BYDAY=MO,WE   (요일 하나 이상)
//   매월 날짜 FREQ=MONTHLY;BYMONTHDAY=15 (1~31, 그달에 그날이 없으면 말일 — docs/open-items.md U21)
// INTERVAL·COUNT·UNTIL 같은 다른 칸은 받지 않는다(오류). 입력은 RRULE 글자 또는 줄임말(daily·weekdays)도 받는다.
// 다음 날짜: 할 일 마감일(없으면 완료한 날) 다음 날부터, 완료한 날까지는 건너뛰고 규칙에 맞는 첫날(docs/open-items.md U21) —
//   밀린 할 일을 늦게 끝내도 다음 것이 이미 지난 날짜로 생기지 않는다.

import { t } from "../i18n.ts";

export type Weekday = "MO" | "TU" | "WE" | "TH" | "FR" | "SA" | "SU";
/** getUTCDay 순서(일=0) */
export const WEEKDAYS: Weekday[] = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
/** 요일 짧은 이름(「월」·「Mon」) */
const weekdayName = (w: Weekday): string => t("coreNotify.weekdaysShort").split(",")[WEEKDAYS.indexOf(w)] ?? w;
const ORDER: Weekday[] = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];

export type RepeatRule = { freq: "daily" } | { freq: "weekly"; days: Weekday[] } | { freq: "monthly"; day: number };

export class RepeatRuleError extends Error {}

/** RRULE 글자(또는 daily·weekdays 줄임말) → 규칙. 틀리면 RepeatRuleError */
export function parseRepeat(input: string): RepeatRule {
  const s = input.trim().replace(/^RRULE:/i, "");
  const low = s.toLowerCase();
  if (low === "daily") return { freq: "daily" };
  if (low === "weekdays") return { freq: "weekly", days: ["MO", "TU", "WE", "TH", "FR"] };
  const parts = new Map<string, string>();
  for (const p of s.split(";")) {
    if (!p.trim()) continue;
    const [k, v, ...more] = p.split("=");
    if (!k || v === undefined || more.length) throw new RepeatRuleError(t("coreNotify.repeatBadFormat", { input }));
    const key = k.trim().toUpperCase();
    if (parts.has(key)) throw new RepeatRuleError(t("coreNotify.repeatDupField", { key }));
    parts.set(key, v.trim().toUpperCase());
  }
  const freq = parts.get("FREQ");
  const allowed = freq === "DAILY" ? [] : freq === "WEEKLY" ? ["BYDAY"] : freq === "MONTHLY" ? ["BYMONTHDAY"] : null;
  if (!allowed) throw new RepeatRuleError(t("coreNotify.repeatBadFreq", { input }));
  for (const k of parts.keys()) if (k !== "FREQ" && !allowed.includes(k)) throw new RepeatRuleError(t("coreNotify.repeatBadField", { key: k }));
  if (freq === "DAILY") return { freq: "daily" };
  if (freq === "WEEKLY") {
    const raw = parts.get("BYDAY");
    if (!raw) throw new RepeatRuleError(t("coreNotify.repeatNeedDay"));
    const days = new Set<Weekday>();
    for (const d of raw.split(",")) {
      const w = d.trim() as Weekday;
      if (!ORDER.includes(w)) throw new RepeatRuleError(t("coreNotify.repeatBadDay", { day: d }));
      days.add(w);
    }
    return { freq: "weekly", days: ORDER.filter((d) => days.has(d)) };
  }
  const day = Number(parts.get("BYMONTHDAY"));
  if (!Number.isInteger(day) || day < 1 || day > 31) throw new RepeatRuleError(t("coreNotify.repeatNeedMonthDay"));
  return { freq: "monthly", day };
}

/** 규칙 → 정규화한 RRULE 글자(표에 넣는 값) */
export function formatRepeat(r: RepeatRule): string {
  if (r.freq === "daily") return "FREQ=DAILY";
  if (r.freq === "weekly") return `FREQ=WEEKLY;BYDAY=${r.days.join(",")}`;
  return `FREQ=MONTHLY;BYMONTHDAY=${r.day}`;
}

/** 입력 → 정규화 글자(null·빈 글자는 반복 없음) */
export function normalizeRepeat(input: string | null | undefined): string | null {
  if (input === null || input === undefined || !input.trim()) return null;
  return formatRepeat(parseRepeat(input));
}

/** 사람이 읽는 말(도구·화면 한 줄) */
export function describeRepeat(rule: string): string {
  const r = parseRepeat(rule);
  if (r.freq === "daily") return t("coreNotify.repeatDaily");
  if (r.freq === "monthly") return t("coreNotify.repeatMonthly", { day: r.day });
  if (r.days.join(",") === "MO,TU,WE,TH,FR") return t("coreNotify.repeatWeekdays");
  return t("coreNotify.repeatWeekly", { days: r.days.map(weekdayName).join(t("coreNotify.repeatDayJoin")) });
}

const DAY_MS = 86_400_000;
const toMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
const toDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => toDate(toMs(d) + n * DAY_MS);
const lastDay = (y: number, m0: number) => new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();

function matches(r: RepeatRule, date: string): boolean {
  const dt = new Date(toMs(date));
  if (r.freq === "daily") return true;
  if (r.freq === "weekly") return r.days.includes(WEEKDAYS[dt.getUTCDay()]!);
  const y = dt.getUTCFullYear();
  const m = dt.getUTCMonth();
  return dt.getUTCDate() === Math.min(r.day, lastDay(y, m));
}

/**
 * 다음 할 일 날짜: after 다음 날부터, notBefore 이전은 건너뛰고 규칙에 맞는 첫날(할 일은 notBefore = 완료한 날 다음 날).
 * 매일·매주는 7일, 매월은 62일 안에 반드시 있다(넉넉히 400일까지 본다).
 */
export function nextDate(rule: string | RepeatRule, after: string, notBefore?: string): string {
  const r = typeof rule === "string" ? parseRepeat(rule) : rule;
  let d = addDays(after, 1);
  if (notBefore && d < notBefore) d = notBefore;
  for (let i = 0; i < 400; i++, d = addDays(d, 1)) if (matches(r, d)) return d;
  throw new RepeatRuleError("다음 날짜를 찾지 못했어요"); // i18n-ignore — 일어날 수 없는 개발자 글
}
