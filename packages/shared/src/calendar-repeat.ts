// 일정 기록(rec_calendar)의 반복·기간 펼치기 — 웹 기록 캘린더(records/calendar)와 core 오늘 탭 「오늘 일정」(today/service.ts)이 같은 셈을 쓴다(G1-2).
// 모모 나날로그 lib calendar/calendar.ts 의 occurrences·fromEvents 셈을 OTTO 반복 값(weekly·monthly·yearly)으로 옮겼다.
//   - 반복 없음: 시작일~종료일(종료일이 없거나 시작일보다 빠르면 그 하루).
//   - 반복: 시작일 뒤로 매주(같은 요일)·매달(같은 날짜 — 31일처럼 없는 달은 건너뜀)·매년(같은 월일 — 2월 29일은 윤년만). 한 번마다 첫 번과 같은 길이(종료일 - 시작일).
//   - 저장은 한 줄(예외·종료일 없음). 날짜는 모두 YYYY-MM-DD 글(시각대에 안 흔들리게 UTC 로 셈).

export type RepeatCode = "weekly" | "monthly" | "yearly";

/** 반복 값 → 코드. 화면 글(매주·매달·매년)도 받는다(옛 자료·가져오기). 모르는 값은 반복 없음 */
export function repeatCode(v: unknown): RepeatCode | null {
  switch (v) {
    case "weekly":
    case "매주":
      return "weekly";
    case "monthly":
    case "매달":
      return "monthly";
    case "yearly":
    case "매년":
      return "yearly";
    default:
      return null;
  }
}

const DAY_MS = 86_400_000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
export const isDay = (s: unknown): s is string => typeof s === "string" && ISO.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);

/** 반복이 [from, to] 안에서 시작하는 날들(차례대로). 반복이 없으면 시작일 하나(범위 안일 때) */
export function occurrences(start: string, repeat: unknown, from: string, to: string): string[] {
  const code = repeatCode(repeat);
  if (!code) return start >= from && start <= to ? [start] : [];
  if (start > to) return [];
  const out: string[] = [];
  const [y, m, d] = [Number(start.slice(0, 4)), Number(start.slice(5, 7)), Number(start.slice(8, 10))];
  // 매주는 from 근처로 바로 건너뛴다(오래된 매주 일정도 셈이 짧게)
  let i = code === "weekly" && from > start ? Math.max(0, Math.floor(daysBetween(start, from) / 7)) : 0;
  for (; i < 100_000; i++) {
    let day: string | null;
    if (code === "weekly") day = addDays(start, i * 7);
    else {
      const mm = code === "monthly" ? m - 1 + i : m - 1;
      const yy = code === "monthly" ? y + Math.floor(mm / 12) : y + i;
      const mon = ((mm % 12) + 12) % 12;
      const iso = `${String(yy).padStart(4, "0")}-${String(mon + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      day = new Date(`${iso}T00:00:00Z`).getUTCDate() === d ? iso : null; // 없는 날(2월 30일 등)은 건너뛴다
      if (!day && iso > to) break;
    }
    if (day && day > to) break;
    if (day && day >= from) out.push(day);
  }
  return out;
}

/** 일정 한 줄의 날짜 칸(웹 Row·core RecordRow 둘 다 이 모양으로 넘긴다) */
export interface EventDates {
  /** 시작일 */
  date: string;
  /** 종료일(없으면 하루) */
  endDate?: string | null;
  repeat?: unknown;
}

/** 한 번의 길이(종료일 - 시작일, 날 수). 종료일이 없거나 시작일보다 빠르면 0 */
export const spanOf = (e: EventDates) => (isDay(e.endDate) && e.endDate > e.date ? daysBetween(e.date, e.endDate) : 0);

/** 그 일정이 [from, to] 에 걸친 번들(번마다 시작·끝, 끝은 그날 포함). 앞에서 시작해 이 범위에 걸친 번도 든다 */
export function spansIn(e: EventDates, from: string, to: string): { start: string; end: string }[] {
  if (!isDay(e.date)) return [];
  const span = spanOf(e);
  return occurrences(e.date, e.repeat, addDays(from, -span), to).map((s) => ({ start: s, end: addDays(s, span) }));
}

/** 그날 이 일정의 번(없으면 null) — 기간 일정은 그 기간의 어느 날이든 */
export function spanOn(e: EventDates, day: string): { start: string; end: string } | null {
  return spansIn(e, day, day)[0] ?? null;
}
