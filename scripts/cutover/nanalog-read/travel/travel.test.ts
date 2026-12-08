// OTTO U47: 모모 apps/web/src/nanalog/lib/travel/travel.test.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
import { describe, expect, it } from 'vitest';
import type { Row } from '../store/schema.ts';
import { durationLabel, filterTrips, groupByYear, nights, rangeLabel, tagsOf, validateTrip } from './travel.ts';

let n = 2;
const trip = (title: string, start: string | null, end: string | null = null, tags: string[] = [], note = ''): Row => ({
  row: n++,
  id: `id-${title}`,
  values: { title, start, end, tags, note, body: null },
  problems: [],
});

describe('기간', () => {
  it('박/일을 센다', () => {
    expect(nights('2025-05-21', '2025-05-25')).toBe(4);
    expect(nights('2025-05-21', null)).toBe(0);
    expect(nights('2025-05-21', '2025-05-21')).toBe(0);
    expect(nights('2025-05-21', '2025-05-20')).toBeNull();
    // 달·해를 넘겨도
    expect(nights('2024-12-30', '2025-01-02')).toBe(3);
    expect(nights('2024-02-28', '2024-03-01')).toBe(2);
    expect(durationLabel('2025-05-21', '2025-05-22')).toBe('1박 2일');
    expect(durationLabel('2025-05-21', null)).toBe('당일');
  });

  it('기간 글자', () => {
    expect(rangeLabel('2025-05-21', '2025-05-25')).toBe('2025.5.21 – 5.25 · 4박 5일');
    expect(rangeLabel('2025-05-30', '2025-06-02')).toBe('2025.5.30 – 6.2 · 3박 4일');
    expect(rangeLabel('2024-12-30', '2025-01-02')).toBe('2024.12.30 – 2025.1.2 · 3박 4일');
    expect(rangeLabel('2025-05-21', '2025-05-21')).toBe('2025.5.21 · 당일');
    expect(rangeLabel('2025-05-21', null)).toBe('2025.5.21 · 당일');
    expect(rangeLabel('2025-05-21', '2025-05-20')).toBe('2025.5.21 – 5.20');
    expect(rangeLabel(null, null)).toBe('날짜 없음');
  });
});

describe('묶기·찾기', () => {
  const rows = [
    trip('제주', '2024-07-01', '2024-07-03', ['가족', '바다']),
    trip('도쿄', '2025-05-21', '2025-05-25', ['해외'], '혼자'),
    trip('강릉', '2025-08-10', null, ['바다']),
    trip('어딘가', null),
    trip('부산', '2025-05-21', '2025-05-23'),
  ];

  it('연도별, 최신 먼저, 날짜 없는 줄은 맨 뒤', () => {
    const g = groupByYear(rows);
    expect(g.map(([y]) => y)).toEqual(['2025', '2024', '날짜 없음']);
    // 같은 시작일이면 늦게 끝난 쪽이 먼저
    expect(g[0][1].map((r) => r.values.title)).toEqual(['강릉', '도쿄', '부산']);
  });

  it('제목·태그·비고로 찾고 태그로 거른다', () => {
    expect(filterTrips(rows, '도쿄', null).map((r) => r.values.title)).toEqual(['도쿄']);
    expect(filterTrips(rows, '혼자', null).map((r) => r.values.title)).toEqual(['도쿄']);
    expect(filterTrips(rows, '', '바다').map((r) => r.values.title)).toEqual(['제주', '강릉']);
    expect(filterTrips(rows, '강', '바다').map((r) => r.values.title)).toEqual(['강릉']);
  });

  it('태그는 많이 쓴 것 먼저', () => {
    expect(tagsOf(rows)).toEqual(['바다', '가족', '해외']);
  });
});

describe('검사', () => {
  it('제목·시작일이 필요하고 종료일은 시작일 뒤', () => {
    expect(validateTrip({ title: '제주', start: '2025-01-01', end: null })).toEqual([]);
    expect(validateTrip({ title: '제주', start: '2025-01-01', end: '2025-01-01' })).toEqual([]);
    expect(validateTrip({ title: ' ', start: null, end: null })).toHaveLength(2);
    expect(validateTrip({ title: '제주', start: '2025-01-05', end: '2025-01-01' })).toEqual(['종료일이 시작일보다 앞이에요']);
  });
});
