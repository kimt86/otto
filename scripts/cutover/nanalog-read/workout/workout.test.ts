// OTTO U47: 모모 apps/web/src/nanalog/lib/workout/workout.test.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
import { describe, expect, it } from 'vitest';
import type { Row, Values } from '../store/schema.ts';
import {
  defaultMonth,
  fmtDelta,
  fmtPace,
  latestPair,
  monthRows,
  monthlySums,
  newestFirst,
  parseDurationText,
  rangeStart,
  runPace,
  runStats,
  seriesOf,
} from './workout.ts';

let n = 1;
const row = (values: Values): Row => ({ row: ++n, id: `r${n}`, values, problems: [] });

describe('시간 글자', () => {
  it('mm:ss · h:mm:ss · 분만', () => {
    expect(parseDurationText('30:15')).toBe(1815);
    expect(parseDurationText('1:02:30')).toBe(3750);
    expect(parseDurationText('75:00')).toBe(4500);
    expect(parseDurationText('45')).toBe(2700);
    expect(parseDurationText(' ')).toBeNull();
  });
  it('못 읽는 글자는 false', () => {
    expect(parseDurationText('30:75')).toBe(false);
    expect(parseDurationText('1:75:00')).toBe(false);
    expect(parseDurationText('30분')).toBe(false);
  });
});

describe('페이스', () => {
  it('초 → 분\'초"', () => {
    expect(fmtPace(365)).toBe('6\'05"/km');
    expect(fmtPace(299.6, false)).toBe('5\'00"');
    expect(fmtPace(null)).toBe('–');
  });
  it('적힌 글자가 먼저, 없으면 시간÷거리', () => {
    expect(runPace(row({ pace: '5\'30"', time: 1800, distance: 5 }))).toBe('5\'30"');
    expect(runPace(row({ pace: '', time: 1825, distance: 5 }))).toBe('6\'05"/km');
    expect(runPace(row({ pace: '', time: null, distance: 5 }))).toBe('');
  });
});

describe('달', () => {
  const runs = [row({ date: '2026-08-02' }), row({ date: '2026-09-20' }), row({ date: '2025-12-31' })];
  it('이번 달에 없으면 최근 기록의 달', () => {
    expect(defaultMonth(runs, '2026-10-18')).toBe('2026-09');
    expect(defaultMonth([...runs, row({ date: '2026-10-01' })], '2026-10-18')).toBe('2026-10');
    expect(defaultMonth([], '2026-10-18')).toBe('2026-10');
  });
  it('그 달의 줄은 최신 먼저, 날짜 없는 줄은 맨 앞', () => {
    const a = row({ date: '2026-09-01' });
    const b = row({ date: '2026-09-20' });
    const none = row({ date: null });
    expect(monthRows([a, none, b, runs[0]], '2026-09')).toEqual([none, b, a]);
    const c = row({ date: '2026-09-20' });
    expect([b, c].sort(newestFirst)).toEqual([c, b]);
  });
  it('월별 합 — 끝 달까지 12달, 해를 넘는다', () => {
    const s = monthlySums(
      [row({ date: '2026-01-03', distance: 5.2 }), row({ date: '2026-01-09', distance: 3.1 }), row({ date: '2025-02-01', distance: 10 })],
      'distance',
      '2026-01',
    );
    expect(s).toHaveLength(12);
    expect(s[0]).toEqual({ month: '2025-02', value: 10 });
    expect(s[11]).toEqual({ month: '2026-01', value: 8.3 });
    expect(s[5].value).toBe(0);
  });
});

describe('러닝 통계', () => {
  it('평균 페이스는 총 시간 ÷ 총 거리(둘 다 있는 기록만)', () => {
    const s = runStats([
      row({ distance: 5, time: 1800, hr: 150 }),
      row({ distance: 10, time: 3300, hr: null }),
      row({ distance: 2, time: null, hr: 160 }),
    ]);
    expect(s.count).toBe(3);
    expect(s.distance).toBe(17);
    expect(s.pace).toBe(340);
    expect(s.hr).toBe(155);
  });
  it('빈 달', () => {
    expect(runStats([])).toEqual({ count: 0, distance: 0, time: 0, pace: null, hr: null });
  });
});

describe('체성분', () => {
  const body = [
    row({ date: '2026-09-01', weight: 72.8, fatpct: null }),
    row({ date: '2026-10-01', weight: 72.4, fatpct: 18.2 }),
    row({ date: '2026-08-01', weight: 73.5, fatpct: 18.9 }),
  ];
  it('그 칸이 적힌 최근 두 측정', () => {
    expect(latestPair(body, 'weight')).toEqual([72.4, 72.8]);
    expect(latestPair(body, 'fatpct')).toEqual([18.2, 18.9]);
    expect(latestPair(body, 'muscle')).toEqual([null, null]);
  });
  it('변화 글자', () => {
    expect(fmtDelta(72.4, 72.8, 'kg')).toBe('−0.4kg');
    expect(fmtDelta(33.1, 32, 'kg')).toBe('+1.1kg');
    expect(fmtDelta(7, 7)).toBe('±0');
    expect(fmtDelta(7, null)).toBe('');
  });
  it('기간과 차트 점', () => {
    expect(rangeStart('3개월', '2026-10-18')).toBe('2026-07-18');
    expect(rangeStart('1년', '2026-10-18')).toBe('2025-10-18');
    expect(rangeStart('전체', '2026-10-18')).toBe('');
    expect(seriesOf(body, 'weight', '2026-08-15')).toEqual([
      { x: '2026-09-01', y: 72.8 },
      { x: '2026-10-01', y: 72.4 },
    ]);
    expect(seriesOf(body, 'fatpct', '')).toHaveLength(2);
  });
});
