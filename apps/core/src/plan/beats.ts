// 계획 진척의 결(D2-2 「고도」 화면): 목표 기간을 눈금 칸으로 나눈다 — 주 = 요일 7칸, 달 = 주 4~6칸(월~일, 달 안으로 자름), 해 = 열두 달.
// 칸마다 그 목표의 세는 법으로 센 값을 화면이 점 줄·진척 선 눈금·열두 달 띠로 그린다. 순수 셈(날짜 글 YYYY-MM-DD 만).
import type { Level, Period } from "./period.ts";

const DAY_MS = 86_400_000;
const toMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
const fromMs = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (d: string, n: number): string => fromMs(toMs(d) + n * DAY_MS);
/** 0 = 월요일 … 6 = 일요일 */
const weekday = (d: string): number => (new Date(toMs(d)).getUTCDay() + 6) % 7;

/** 목표 기간의 눈금 칸 */
export function beatPeriods(level: Level, period: Period): Period[] {
  const out: Period[] = [];
  if (level === "week") {
    for (let i = 0; i < 7; i++) {
      const d = addDays(period.start, i);
      if (d > period.end) break;
      out.push({ start: d, end: d });
    }
    return out;
  }
  if (level === "month") {
    let s = period.start;
    while (s <= period.end) {
      const sunday = addDays(s, 6 - weekday(s));
      const e = sunday < period.end ? sunday : period.end;
      out.push({ start: s, end: e });
      s = addDays(e, 1);
    }
    return out;
  }
  const y = Number(period.start.slice(0, 4));
  for (let m = 1; m <= 12; m++) {
    const mm = String(m).padStart(2, "0");
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    out.push({ start: `${y}-${mm}-01`, end: `${y}-${mm}-${String(last).padStart(2, "0")}` });
  }
  return out;
}

/** 칸마다 센 값. 아직 오지 않은 칸(시작일 > 오늘)과 셀 수 없는 칸은 null */
export function beatsOf(level: Level, period: Period, today: string, count: (p: Period) => number | null): (number | null)[] {
  return beatPeriods(level, period).map((p) => (p.start > today ? null : count(p)));
}
