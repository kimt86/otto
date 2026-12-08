// OTTO U47: 모모 apps/web/src/nanalog/lib/meal/meal.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
// 식사 화면의 셈 — 순수 함수(구글 호출 없음). 하루로 묶기·달 통계·끼니 짐작.

import type { Row } from '../store/schema.ts';
import { MEAL_TYPES } from './spec.ts';

export const str = (r: Row, k: string) => String(r.values[k] ?? '');
export const numOf = (r: Row, k: string): number | null => {
  const v = r.values[k];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
};
export const photosOf = (r: Row): string[] => (Array.isArray(r.values.photos) ? (r.values.photos as string[]) : []);

/** 값이 하나라도 있으면 합, 없으면 null(0 과 "안 적음"을 가른다). */
function sumOf(rows: Row[], k: string): number | null {
  const vs = rows.map((r) => numOf(r, k)).filter((v): v is number => v != null);
  return vs.length ? vs.reduce((s, v) => s + v, 0) : null;
}

/** 끼니 순서(아침→간식), 목록 밖 값은 뒤로. 같으면 시트 순서. */
const typeRank = (r: Row) => {
  const i = MEAL_TYPES.indexOf(str(r, 'meal'));
  return i < 0 ? MEAL_TYPES.length : i;
};

export interface Day {
  date: string; // '' = 날짜 없음
  meals: Row[];
  kcal: number | null;
  protein: number | null;
}

/** 그 달의 끼니를 날마다 묶는다 — 최신 날 먼저, 날 안에선 끼니 순서. 날짜 없는 줄은 맨 위에. */
export function groupByDay(rows: Row[], month: string): Day[] {
  const m = new Map<string, Row[]>();
  for (const r of rows) {
    const d = str(r, 'date');
    if (d && !d.startsWith(month)) continue;
    m.set(d, [...(m.get(d) ?? []), r]);
  }
  return [...m]
    .sort(([a], [b]) => (a === b ? 0 : !a ? -1 : !b ? 1 : a < b ? 1 : -1))
    .map(([date, meals]) => {
      const sorted = [...meals].sort((a, b) => typeRank(a) - typeRank(b) || a.row - b.row);
      return { date, meals: sorted, kcal: sumOf(sorted, 'kcal'), protein: sumOf(sorted, 'protein') };
    });
}

export interface MonthStats {
  meals: number;
  days: number;
  /** 하루 평균 — 그 값을 적은 날들로만 나눈다(안 적은 날이 평균을 끌어내리지 않게). */
  avgKcal: number | null;
  avgProtein: number | null;
}

export function monthStats(rows: Row[], month: string): MonthStats {
  const days = groupByDay(rows, month).filter((d) => d.date);
  const avg = (vs: (number | null)[]) => {
    const xs = vs.filter((v): v is number => v != null);
    return xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null;
  };
  return {
    meals: days.reduce((s, d) => s + d.meals.length, 0),
    days: days.length,
    avgKcal: avg(days.map((d) => d.kcal)),
    avgProtein: avg(days.map((d) => d.protein)),
  };
}

/** 처음 보이는 달 — 이번 달에 기록이 있으면 이번 달, 없으면 가장 최근 기록의 달. */
export function defaultMonth(rows: Row[], today: string): string {
  const thisMonth = today.slice(0, 7);
  const dates = rows.map((r) => str(r, 'date')).filter(Boolean);
  if (!dates.length || dates.some((d) => d.startsWith(thisMonth))) return thisMonth;
  return dates.reduce((m, d) => (d > m ? d : m)).slice(0, 7);
}

/** 지금 시각으로 끼니를 짐작한다(새 끼니의 기본값). */
export function guessMealType(hour: number): string {
  if (hour >= 5 && hour < 11) return '아침';
  if (hour >= 11 && hour < 16) return '점심';
  if (hour >= 17 && hour < 22) return '저녁';
  return '간식';
}
