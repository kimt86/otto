// 기록장의 날짜 셈(순수). 날짜는 모두 이 기기 날짜 YYYY-MM-DD.
// 날짜 글: 한국어는 「12월 8일 화」 꼴 그대로(i18n-ignore — 한국어 날짜 글), 영어는 Intl en-US(O-51 ②-2b).
import { language } from "../../i18n.ts";

const isEn = () => language() === "en";
const enFmt = (iso: string, o: Intl.DateTimeFormatOptions) => {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d || 1).toLocaleDateString("en-US", o);
};
/** 달 이름: 「12월」 · en 「December」(short 면 「Dec」) */
export const monthName = (n: number, short = false) => (isEn() ? new Date(2000, n - 1, 1).toLocaleDateString("en-US", { month: short ? "short" : "long" }) : `${n}월`); // i18n-ignore — 한국어 날짜 글
/** 「2026년 12월」 · en 「December 2026」 */
export const yearMonthText = (month: string) => (isEn() ? enFmt(`${month}-01`, { month: "long", year: "numeric" }) : `${month.slice(0, 4)}년 ${Number(month.slice(5, 7))}월`); // i18n-ignore — 한국어 날짜 글
/** 「2026년」 · en 「2026」 */
export const yearText = (year: string | number) => (isEn() ? String(year) : `${year}년`); // i18n-ignore — 한국어 날짜 글
/** 「12월 8일」 · en 「Dec 8」 */
export const monthDayText = (iso: string) => (isEn() ? enFmt(iso, { month: "short", day: "numeric" }) : `${Number(iso.slice(5, 7))}월 ${Number(iso.slice(8, 10))}일`); // i18n-ignore — 한국어 날짜 글
/** 「8일」 · en 「8」 */
export const dayNumText = (iso: string) => (isEn() ? String(Number(iso.slice(8, 10))) : `${Number(iso.slice(8, 10))}일`); // i18n-ignore — 한국어 날짜 글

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

const WD = ["일", "월", "화", "수", "목", "금", "토"]; // i18n-ignore — 한국어 요일 한 글자
/** 달 격자 머리(월요일 시작) — en 은 두 글자(칸이 좁다, 열쇠가 겹치지 않게) */
export const weekHeads = (): string[] => (isEn() ? ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"] : ["월", "화", "수", "목", "금", "토", "일"]); // i18n-ignore — 한국어 요일 한 글자
/** 요일 한 글자(en 「Tue」) */
export const weekdayKo = (iso: string) => {
  if (isEn()) return enFmt(iso, { weekday: "short" });
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  return WD[new Date(y, m - 1, d).getDay()]!;
};
/** 월요일 = 0 … 일요일 = 6 */
export const mondayIndex = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  return (new Date(y, m - 1, d).getDay() + 6) % 7;
};

/** 날 머리 글: 「12월 8일 화」 */
export const dayHeadText = (iso: string) => (isEn() ? enFmt(iso, { weekday: "short", month: "short", day: "numeric" }) : `${monthDayText(iso)} ${weekdayKo(iso)}`);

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
export const monthWord = (month: string, thisYear?: string) => (thisYear && month.slice(0, 4) !== thisYear ? `${month.slice(0, 4)} · ${monthName(Number(month.slice(5, 7)))}` : monthName(Number(month.slice(5, 7))));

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
