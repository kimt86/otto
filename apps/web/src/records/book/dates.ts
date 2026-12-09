// 기록장의 날짜 셈(순수). 날짜는 모두 이 기기 날짜 YYYY-MM-DD.
const pad = (n: number) => String(n).padStart(2, "0");

export const isoOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayIso = (now: number = Date.now()) => isoOf(new Date(now));

/** 날짜 + n 일 */
export function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  return isoOf(new Date(y, m - 1, d + n));
}

/** 두 날 사이 날 수(b - a) */
export function daysBetween(a: string, b: string): number {
  const t = (s: string) => {
    const [y, m, d] = s.split("-").map(Number) as [number, number, number];
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((t(b) - t(a)) / 86_400_000);
}

const WD = ["일", "월", "화", "수", "목", "금", "토"];
/** 요일 한 글자 */
export const weekdayKo = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  return WD[new Date(y, m - 1, d).getDay()]!;
};
/** 월요일 = 0 … 일요일 = 6 */
export const mondayIndex = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  return (new Date(y, m - 1, d).getDay() + 6) % 7;
};

/** 날 머리 글: 「12월 8일 화」 */
export const dayHeadText = (iso: string) => `${Number(iso.slice(5, 7))}월 ${Number(iso.slice(8, 10))}일 ${weekdayKo(iso)}`;

/** 「2026-12」 */
export const monthOf = (iso: string) => iso.slice(0, 7);
export const daysInMonth = (month: string) => new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
export const monthStart = (month: string) => `${month}-01`;
export const monthEnd = (month: string) => `${month}-${pad(daysInMonth(month))}`;
export function shiftMonth(month: string, n: number): string {
  const d = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}
/** 「12월」 · 해가 다르면 「2025 · 12월」 */
export const monthWord = (month: string, thisYear?: string) => (thisYear && month.slice(0, 4) !== thisYear ? `${month.slice(0, 4)} · ${Number(month.slice(5, 7))}월` : `${Number(month.slice(5, 7))}월`);

/** 달 한 장의 칸(월요일 시작, 앞뒤 빈 칸은 null) */
export function monthGrid(month: string): (string | null)[] {
  const first = monthStart(month);
  const lead = mondayIndex(first);
  const n = daysInMonth(month);
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let i = 1; i <= n; i++) cells.push(`${month}-${pad(i)}`);
  while (cells.length % 7) cells.push(null);
  return cells;
}

/** ISO 시각 → 이 기기 날짜·시각 */
export function localParts(isoTime: string): { date: string; time: string } | null {
  const t = Date.parse(isoTime);
  if (!Number.isFinite(t)) return null;
  const d = new Date(t);
  return { date: isoOf(d), time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
}

/** 12월 4일 – 6일 · 12.28 – 1.2 */
export function rangeText(from: string, to?: string | null): string {
  const a = `${Number(from.slice(5, 7))}.${Number(from.slice(8, 10))}`;
  if (!to || to === from) return a;
  return `${a} – ${Number(to.slice(5, 7))}.${Number(to.slice(8, 10))}`;
}
