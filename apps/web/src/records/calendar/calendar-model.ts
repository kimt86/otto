// 캘린더 화면의 작은 셈(U37b — 모모 lib calendar/calendar.ts 의 달력 셈을 OTTO 일정 칸에 맞춰 다시 씀). 화면에서 떼어 시험한다.
// 일정 칸: 일정(title)·시작일(date)·시작 시각·종료일(endDate)·종료 시각·장소·반복(weekly·monthly·yearly)·메모.
// 모모 캘린더는 다른 앱 기록(할 일·일기·운동 …)과 구글 캘린더 일정을 한 달력에 얹었다. OTTO 는 일정 기록만 보인다(다른 앱 얹기·구글 캘린더는 옮기지 않음 — open-items U37b).
import type { Row } from "../model.ts";

export const str = (r: Row, k: string) => String(r.values[k] ?? "");

export const pad = (n: number) => String(n).padStart(2, "0");
export const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const parts = (s: string): [number, number, number] => [Number(s.slice(0, 4)), Number(s.slice(5, 7)), Number(s.slice(8, 10))];
/** 날짜 글 → 요일 번호(0=일) — 시각대에 안 흔들리게 UTC 로 */
export const weekdayOf = (s: string) => {
  const [y, m, d] = parts(s);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};

export const monthLabel = (m: string) => `${m.slice(0, 4)}년 ${Number(m.slice(5, 7))}월`;
export function shiftMonth(m: string, delta: number): string {
  const t = Number(m.slice(0, 4)) * 12 + (Number(m.slice(5, 7)) - 1) + delta;
  return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`;
}
export const daysIn = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();

/** 달력 칸 — 그 달 1일이 든 주의 일요일부터 마지막 날이 든 주의 토요일까지(날짜 글). 앞뒤 달 날짜도 들어간다 */
export function monthCells(m: string): { date: string; inMonth: boolean }[] {
  const first = `${m}-01`;
  const lead = weekdayOf(first);
  const total = Math.ceil((lead + daysIn(m)) / 7) * 7;
  const start = Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1, 1 - lead);
  return Array.from({ length: total }, (_, i) => {
    const d = new Date(start + i * 86_400_000);
    const date = iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
    return { date, inMonth: date.startsWith(m) };
  });
}

/** 그날에 이 일정이 있나 — 시작일~종료일(없으면 하루), 반복이면 시작일 뒤로 매주(같은 요일)·매달(같은 날짜)·매년(같은 월일) */
export function occursOn(r: Row, day: string): boolean {
  const start = str(r, "date");
  if (!start || day < start) return false;
  const end = str(r, "endDate");
  if (day <= (end && end > start ? end : start)) return true;
  switch (str(r, "repeat")) {
    case "weekly":
      return weekdayOf(day) === weekdayOf(start);
    case "monthly":
      return day.slice(8, 10) === start.slice(8, 10);
    case "yearly":
      return day.slice(5, 10) === start.slice(5, 10);
    default:
      return false;
  }
}

/** 그날 일정들 — 종일(시각 없음)이 먼저, 그다음 시작 시각 순 */
export function eventsOn(rows: Row[], day: string): Row[] {
  return rows.filter((r) => occursOn(r, day)).sort((a, b) => (str(a, "startTime") || "").localeCompare(str(b, "startTime") || "") || Number(a.id) - Number(b.id));
}

/** 일정 시각 글 — 「09:00~10:30」 · 「09:00」 · 종일은 빈 글 */
export function timeText(r: Row): string {
  const [s, e] = [str(r, "startTime"), str(r, "endTime")];
  return s && e ? `${s}~${e}` : s || "";
}

/** 달 안 날짜별 일정 수 — 달력 점 표시용 */
export function countsByDay(rows: Row[], m: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const c of monthCells(m)) {
    const n = rows.filter((r) => occursOn(r, c.date)).length;
    if (n) out.set(c.date, n);
  }
  return out;
}
