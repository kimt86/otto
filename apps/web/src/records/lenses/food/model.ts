// 먹은 것 렌즈의 셈(U38 식사 셈을 D2-4 에서 렌즈 폴더로 옮김 — 화면부는 버리고 셈만). 하루로 묶기·달 통계·끼니 짐작·끼니 칸.
// OTTO 식사 칸: 날짜·끼니(slot 영어 코드)·메뉴(food)·칼로리(kcal)·단백질(proteinG)·영양 정보(nutri)·장소·만족도·메모. 사진 칸은 없다(U39 사진 화면).
import type { Row } from "../../model.ts";
import { t } from "../../../i18n.ts";
import { monthName } from "../money/model.ts";

export const str = (r: Row, k: string) => String(r.values[k] ?? "");
export const numOf = (r: Row, k: string): number | null => {
  const v = r.values[k];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
};

/** 끼니 순서(아침→간식), 목록 밖 값은 뒤로 */
export const SLOT_ORDER = ["breakfast", "lunch", "dinner", "snack"];
export const SLOT_LABEL: Record<string, string> = {
  get breakfast() {
    return t("records.foodBreakfast");
  },
  get lunch() {
    return t("records.foodLunch");
  },
  get dinner() {
    return t("records.foodDinner");
  },
  get snack() {
    return t("records.foodSnack");
  },
};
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
export const monthLabel = (m: string) => t("records.moneyMonthLabel", { y: m.slice(0, 4), m: monthName(m) });
export function shiftMonth(m: string, delta: number): string {
  const t = Number(m.slice(0, 4)) * 12 + (Number(m.slice(5, 7)) - 1) + delta;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

export const fmtNum = (n: number, digits: number) => n.toLocaleString("ko-KR", { maximumFractionDigits: digits });

// ── 먹은 것 렌즈(D2-4) ──

/** 오늘 장에 늘 보이는 끼니 셋(간식은 있을 때만) */
export const MAIN_SLOTS = ["breakfast", "lunch", "dinner"] as const;

/** 그날 끼니 칸 — 세 끼는 비어도 자리를 지키고(빈 칸 = SlotLine), 간식·모르는 끼니는 있을 때만 */
export function daySlots(rows: Row[], date: string): { slot: string; label: string; meals: Row[] }[] {
  const that = rows.filter((r) => str(r, "date") === date);
  const of = (s: string) => that.filter((r) => (str(r, "slot") || "snack") === s).sort((a, b) => Number(a.id) - Number(b.id));
  const out = MAIN_SLOTS.map((s) => ({ slot: s as string, label: SLOT_LABEL[s]!, meals: of(s) }));
  const extra = [...new Set(that.map((r) => str(r, "slot") || "snack"))].filter((s) => !(MAIN_SLOTS as readonly string[]).includes(s));
  for (const s of extra.sort((a, b) => SLOT_ORDER.indexOf(a) - SLOT_ORDER.indexOf(b))) out.push({ slot: s, label: SLOT_LABEL[s] ?? s, meals: of(s) });
  return out;
}

/** 그 주(월~일) 날마다 세 끼를 먹었나 — [날][아침·점심·저녁] */
export function weekMeals(rows: Row[], monday: string): boolean[][] {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(new Date(`${monday}T00:00:00Z`).getTime() + i * 86_400_000).toISOString().slice(0, 10);
    return MAIN_SLOTS.map((s) => rows.some((r) => str(r, "date") === d && str(r, "slot") === s));
  });
}

/** 하루 합 — 칼로리·단백질(적은 것만) */
export function dayTotals(rows: Row[], date: string): { kcal: number | null; protein: number | null } {
  const d = groupByDay(rows, date.slice(0, 7)).find((x) => x.date === date);
  return { kcal: d?.kcal ?? null, protein: d?.protein ?? null };
}

/** 줄 아래 글 — 칼로리 · 단백질 · 곳 */
export function mealSub(r: Row): string {
  const k = numOf(r, "kcal");
  const p = numOf(r, "proteinG");
  return [k != null ? `${fmtNum(k, 0)}kcal` : "", p != null ? t("records.foodProteinG", { g: fmtNum(p, 0) }) : "", str(r, "place")].filter(Boolean).join(" · ");
}
