// OTTO U47: 모모 apps/web/src/nanalog/lib/meal/meal.test.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
import { describe, expect, it } from 'vitest';
import type { Row, Values } from '../store/schema.ts';
import { defaultMonth, groupByDay, guessMealType, monthStats } from './meal.ts';

let n = 1;
const row = (v: Values): Row => ({
  row: ++n,
  id: `id${n}`,
  problems: [],
  values: { date: null, meal: '', menu: '', photos: [], kcal: null, protein: null, ...v },
});

const ROWS = [
  row({ date: '2026-10-17', meal: '저녁', kcal: 700, protein: 30 }),
  row({ date: '2026-10-17', meal: '아침', kcal: 300, protein: 10 }),
  row({ date: '2026-10-18', meal: '점심', kcal: 600 }),
  row({ date: '2026-10-18', meal: '간식' }),
  row({ date: '2026-09-30', meal: '점심', kcal: 900, protein: 40 }),
  row({ date: null, meal: '아침' }),
];

describe('groupByDay', () => {
  it('그 달만, 최신 날 먼저, 날짜 없는 줄은 맨 위', () => {
    const days = groupByDay(ROWS, '2026-10');
    expect(days.map((d) => d.date)).toEqual(['', '2026-10-18', '2026-10-17']);
  });
  it('날 안에선 끼니 순서, 합은 적은 값만', () => {
    const d17 = groupByDay(ROWS, '2026-10').find((d) => d.date === '2026-10-17')!;
    expect(d17.meals.map((r) => r.values.meal)).toEqual(['아침', '저녁']);
    expect(d17.kcal).toBe(1000);
    expect(d17.protein).toBe(40);
    const d18 = groupByDay(ROWS, '2026-10').find((d) => d.date === '2026-10-18')!;
    expect(d18.kcal).toBe(600);
    expect(d18.protein).toBeNull();
  });
});

describe('monthStats', () => {
  it('끼니 수는 날짜 있는 줄만, 평균은 값을 적은 날들로', () => {
    const s = monthStats(ROWS, '2026-10');
    expect(s.meals).toBe(4);
    expect(s.days).toBe(2);
    expect(s.avgKcal).toBe(800);
    expect(s.avgProtein).toBe(40);
  });
  it('기록 없는 달', () => {
    expect(monthStats(ROWS, '2026-01')).toEqual({ meals: 0, days: 0, avgKcal: null, avgProtein: null });
  });
});

describe('defaultMonth', () => {
  it('이번 달에 기록이 있으면 이번 달', () => expect(defaultMonth(ROWS, '2026-10-18')).toBe('2026-10'));
  it('없으면 가장 최근 기록의 달', () => expect(defaultMonth(ROWS, '2026-12-01')).toBe('2026-10'));
  it('기록이 아예 없으면 이번 달', () => expect(defaultMonth([], '2026-12-01')).toBe('2026-12'));
});

it('guessMealType', () => {
  expect(guessMealType(8)).toBe('아침');
  expect(guessMealType(12)).toBe('점심');
  expect(guessMealType(19)).toBe('저녁');
  expect(guessMealType(23)).toBe('간식');
  expect(guessMealType(16)).toBe('간식');
});
