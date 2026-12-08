// 식사 화면의 작은 셈(U38 — 모모 lib meal/meal.ts 를 OTTO 칸에 맞춰 다시 씀). 하루로 묶기·달 통계·끼니 짐작. 화면에서 떼어 시험한다.
// OTTO 식사 칸: 날짜·끼니(slot 영어 코드)·메뉴(food)·칼로리(kcal)·단백질(proteinG)·영양 정보(nutri)·장소·만족도·메모. 사진 칸은 없다(U39 사진 화면).
import type { Row } from "../model.ts";

export const str = (r: Row, k: string) => String(r.values[k] ?? "");
export const numOf = (r: Row, k: string): number | null => {
  const v = r.values[k];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
};

/** 끼니 순서(아침→간식), 목록 밖 값은 뒤로 */
export const SLOT_ORDER = ["breakfast", "lunch", "dinner", "snack"];
export const SLOT_LABEL: Record<string, string> = { breakfast: "아침", lunch: "점심", dinner: "저녁", snack: "간식" };
const slotRank = (r: Row) => {
  const i = SLOT_ORDER.indexOf(str(r, "slot"));
  return i < 0 ? SLOT_ORDER.length : i;
};

/** 값이 하나라도 있으면 합, 없으면 null(0 과 「안 적음」을 가른다) */
function sumOf(rows: Row[], k: string): number | null {
  const vs = rows.map((r) => numOf(r, k)).filter((v): v is number => v != null);
  return vs.length ? vs.reduce((s, v) => s + v, 0) : null;
}

export interface Day {
  /** '' = 날짜 없음 */
  date: string;
  meals: Row[];
  kcal: number | null;
  protein: number | null;
}

/** 그 달의 끼니를 날마다 묶는다 — 최신 날 먼저, 날 안에선 끼니 순서. 날짜 없는 줄은 맨 위에 */
export function groupByDay(rows: Row[], month: string): Day[] {
  const m = new Map<string, Row[]>();
  for (const r of rows) {
    const d = str(r, "date");
    if (d && !d.startsWith(month)) continue;
    m.set(d, [...(m.get(d) ?? []), r]);
  }
  return [...m]
    .sort(([a], [b]) => (a === b ? 0 : !a ? -1 : !b ? 1 : a < b ? 1 : -1))
    .map(([date, meals]) => {
      const sorted = [...meals].sort((a, b) => slotRank(a) - slotRank(b) || Number(a.id) - Number(b.id));
      return { date, meals: sorted, kcal: sumOf(sorted, "kcal"), protein: sumOf(sorted, "proteinG") };
    });
}

export interface MonthStats {
  meals: number;
  days: number;
  /** 하루 평균 — 그 값을 적은 날들로만 나눈다(안 적은 날이 평균을 끌어내리지 않게) */
  avgKcal: number | null;
  avgProtein: number | null;
}

export function monthStats(rows: Row[], month: string): MonthStats {
  const days = groupByDay(rows, month).filter((d) => d.date);
  const avg = (vs: (number | null)[]) => {
    const xs = vs.filter((v): v is number => v != null);
    return xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null;
  };
  return { meals: days.reduce((s, d) => s + d.meals.length, 0), days: days.length, avgKcal: avg(days.map((d) => d.kcal)), avgProtein: avg(days.map((d) => d.protein)) };
}

/** 처음 보이는 달 — 이번 달에 기록이 있으면(또는 아무것도 없으면) 이번 달, 아니면 가장 최근 기록의 달 */
export function defaultMonth(rows: Row[], today: string): string {
  const thisMonth = today.slice(0, 7);
  const dates = rows.map((r) => str(r, "date")).filter(Boolean);
  if (!dates.length || dates.some((d) => d.startsWith(thisMonth))) return thisMonth;
  return dates.reduce((m, d) => (d > m ? d : m)).slice(0, 7);
}

/** 지금 시각으로 끼니를 짐작한다(새 끼니의 기본값 — 영어 코드) */
export function guessSlot(hour: number): string {
  if (hour >= 5 && hour < 11) return "breakfast";
  if (hour >= 11 && hour < 16) return "lunch";
  if (hour >= 17 && hour < 22) return "dinner";
  return "snack";
}

/** 2026-12 → 2026년 12월 · 달 넘기기 */
export const monthLabel = (m: string) => `${m.slice(0, 4)}년 ${Number(m.slice(5, 7))}월`;
export function shiftMonth(m: string, delta: number): string {
  const t = Number(m.slice(0, 4)) * 12 + (Number(m.slice(5, 7)) - 1) + delta;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

export const fmtNum = (n: number, digits: number) => n.toLocaleString("ko-KR", { maximumFractionDigits: digits });
