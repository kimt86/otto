// OTTO U47: 모모 apps/web/src/nanalog/lib/calendar/calendar.test.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
import { describe, expect, it } from 'vitest';
import type { Row } from '../store/schema.ts';
import { fromEvents, fromGoogle, fromRecords, itemsOn, monthGrid, occurrences, shiftMonthIso, timeLabel, toGoogle } from './calendar.ts';

let n = 0;
const row = (values: Row['values']): Row => ({ row: ++n + 1, id: `r${n}`, values, problems: [] });

describe('달력 칸', () => {
  it('일요일부터, 앞뒤 달로 주를 채운다', () => {
    const w = monthGrid('2026-10'); // 10/1 목요일
    expect(w[0][0]).toBe('2026-09-27');
    expect(w[0][4]).toBe('2026-10-01');
    expect(w.at(-1)!.at(-1)).toBe('2026-10-31');
    expect(w.length).toBe(5);
    expect(monthGrid('2026-02').length).toBe(4); // 2026-02-01 은 일요일, 28일
    expect(shiftMonthIso('2026-12', 1)).toBe('2027-01');
    expect(shiftMonthIso('2026-01', -1)).toBe('2025-12');
  });
});

describe('반복', () => {
  it('매주·매달·매년, 없는 날은 건너뛴다', () => {
    expect(occurrences('2026-10-05', '매주', '2026-10-01', '2026-10-31')).toEqual(['2026-10-05', '2026-10-12', '2026-10-19', '2026-10-26']);
    expect(occurrences('2026-01-31', '매달', '2026-01-01', '2026-05-31')).toEqual(['2026-01-31', '2026-03-31', '2026-05-31']);
    expect(occurrences('2000-03-15', '매년', '2026-01-01', '2026-12-31')).toEqual(['2026-03-15']);
    expect(occurrences('2026-10-05', '', '2026-10-01', '2026-10-31')).toEqual(['2026-10-05']);
    expect(occurrences('2026-12-05', '매주', '2026-10-01', '2026-10-31')).toEqual([]);
  });
  it('여러 날 일정은 앞 달에서 시작해도 이 달에 걸치면 보인다', () => {
    const items = fromEvents([row({ title: '출장', start: '2026-09-29', end: '2026-10-02' })], '2026-10-01', '2026-10-31');
    expect(items).toHaveLength(1);
    expect(itemsOn(items, '2026-10-02')).toHaveLength(1);
    expect(timeLabel(items[0])).toBe('9.29 ~ 10.2');
  });
});

describe('다른 앱 기록', () => {
  it('할 일·일기·러닝·식사(하루 하나로)·여행·완독', () => {
    const items = fromRecords(
      {
        todo: [row({ title: '치과', due: '2026-10-20', time: '15:00', done: false })],
        diary: [row({ date: '2026-10-19', title: '좋은 날' })],
        runs: [row({ date: '2026-10-19', distance: 5.234 })],
        weights: [row({ date: '2026-10-18', title: '2026-10-18' })],
        meals: [row({ date: '2026-10-19', kcal: 600 }), row({ date: '2026-10-19', kcal: 700 }), row({ date: '2026-09-01', kcal: 1 })],
        trips: [row({ title: '구마모토', start: '2026-10-30', end: '2026-11-02' })],
        books: [row({ title: '책', finished: '2026-10-03' })],
      },
      '2026-10-01',
      '2026-10-31',
    );
    const on19 = itemsOn(items, '2026-10-19').map((i) => i.title);
    expect(on19).toEqual(['좋은 날', '러닝 5.23km', '식사 2번 · 1,300kcal']);
    expect(itemsOn(items, '2026-10-20')[0]).toMatchObject({ source: 'todo', time: '15:00', href: '#/todo' });
    expect(itemsOn(items, '2026-10-31')[0].title).toBe('구마모토');
    expect(itemsOn(items, '2026-10-18')[0].title).toBe('웨이트');
    expect(items.find((i) => i.source === 'diary')!.href).toMatch(/^#\/diary\/e\//);
  });
  it('하루 안 순서 — 여러 날·종일 먼저, 시각 순, 끝낸 할 일은 뒤', () => {
    const items = [
      { key: 'a', source: 'event' as const, title: '회의', start: 'd', end: 'd', time: '15:00' },
      { key: 'b', source: 'todo' as const, title: '끝낸 일', start: 'd', end: 'd', done: true },
      { key: 'c', source: 'event' as const, title: '아침', start: 'd', end: 'd', time: '09:00' },
      { key: 'd', source: 'diary' as const, title: '일기', start: 'd', end: 'd' },
      { key: 'e', source: 'travel' as const, title: '여행', start: 'c', end: 'e' },
    ];
    expect(itemsOn(items, 'd').map((i) => i.key)).toEqual(['e', 'd', 'c', 'a', 'b']);
  });
});

describe('구글 캘린더', () => {
  const cal = { id: 'primary', name: '내 캘린더', color: '#039be5' };
  it('종일 일정의 끝(다음 날)을 그날로', () => {
    expect(fromGoogle({ id: '1', summary: '휴가', start: { date: '2026-10-20' }, end: { date: '2026-10-23' } }, cal)).toMatchObject({ start: '2026-10-20', end: '2026-10-22' });
    expect(fromGoogle({ id: '2', status: 'cancelled', start: { date: '2026-10-20' } }, cal)).toBeNull();
  });
  it('시각 일정은 이 기기 시간대로', () => {
    const it = fromGoogle({ id: '3', summary: '회의', start: { dateTime: '2026-10-20T15:00:00+09:00' }, end: { dateTime: '2026-10-20T16:30:00+09:00' } }, cal)!;
    expect(it.time).toMatch(/^\d\d:\d\d$/);
    expect(it.color).toBe('#039be5');
  });
  it('보낼 때 — 종일은 다음 날까지, 끝 시각이 없으면 한 시간, 반복은 RRULE', () => {
    expect(toGoogle({ title: '휴가', start: '2026-10-20', end: '2026-10-22' }, 'Asia/Seoul')).toMatchObject({ start: { date: '2026-10-20' }, end: { date: '2026-10-23' } });
    expect(toGoogle({ title: '회의', start: '2026-10-20', startTime: '23:30', repeat: '매주' }, 'Asia/Seoul')).toMatchObject({
      start: { dateTime: '2026-10-20T23:30:00', timeZone: 'Asia/Seoul' },
      end: { dateTime: '2026-10-21T00:30:00' },
      recurrence: ['RRULE:FREQ=WEEKLY'],
    });
  });
});
