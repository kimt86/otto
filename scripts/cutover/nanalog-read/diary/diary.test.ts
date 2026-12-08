// OTTO U47: 모모 apps/web/src/nanalog/lib/diary/diary.test.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
import { describe, expect, it } from 'vitest';
import type { Row } from '../store/schema.ts';
import { calendarWeeks, filterEntries, foundInBodyOnly, inRange, monthRange, periodRange, photosOf, previewBlocks, tokensOf } from './diary.ts';
import { textBlock } from '../doc/blocks.ts';

const row = (n: number, v: Record<string, unknown>): Row => ({ row: n, id: `r${n}`, values: { title: '', place: '', mood: '', weather: '', people: [], tags: [], body: null, ...v } as Row['values'], problems: [] });

const ROWS = [
  row(2, { date: '2026-08-21', title: '한강 러닝', tags: ['러닝'], body: 'docA' }),
  row(3, { date: '2026-08-21', title: '저녁', people: ['수희'], body: 'docB' }),
  row(4, { date: '2026-01-05', title: '새해', place: '부산', body: 'docC' }),
  row(5, { date: '2025-12-31', title: '마지막 날', body: null }),
  row(6, { date: '', title: '날짜 빠진 일기' }),
];

describe('기간', () => {
  it('이번 달·올해·1년', () => {
    expect(periodRange('이번 달', '2026-02-10')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(periodRange('올해', '2026-02-10')).toEqual({ from: '2026-01-01', to: '2026-12-31' });
    expect(periodRange('1년', '2026-02-10')).toEqual({ from: '2025-02-11', to: '2026-02-10' });
    expect(periodRange('전체', '2026-02-10')).toEqual({ from: '', to: '' });
    expect(monthRange('2024-02')).toEqual({ from: '2024-02-01', to: '2024-02-29' });
  });
  it('날짜 없는 일기는 기간을 걸면 빠진다', () => {
    expect(inRange('', { from: '', to: '' })).toBe(true);
    expect(inRange('', { from: '2026-01-01', to: '' })).toBe(false);
    expect(inRange('2026-01-01', { from: '2026-01-01', to: '2026-01-01' })).toBe(true);
  });
});

describe('거르기', () => {
  const ids = (rs: Row[]) => rs.map((r) => r.id);
  it('기본은 최신 먼저(같은 날은 나중에 쓴 것 먼저), 날짜 없는 건 맨 뒤', () => {
    expect(ids(filterEntries(ROWS, { from: '', to: '' }, '', null))).toEqual(['r3', 'r2', 'r4', 'r5', 'r6']);
  });
  it('기간', () => {
    expect(ids(filterEntries(ROWS, monthRange('2026-08'), '', null))).toEqual(['r3', 'r2']);
  });
  it('낱말마다 칸이나 본문 — 모두 맞아야 한다, 태그는 #로도', () => {
    expect(ids(filterEntries(ROWS, { from: '', to: '' }, '#러닝', null))).toEqual(['r2']);
    expect(ids(filterEntries(ROWS, { from: '', to: '' }, '수희', null))).toEqual(['r3']);
    const body = new Map([
      ['바다', new Set(['docC', 'docA'])],
      ['부산', new Set<string>()],
    ]);
    expect(ids(filterEntries(ROWS, { from: '', to: '' }, '바다', body))).toEqual(['r2', 'r4']);
    expect(ids(filterEntries(ROWS, { from: '', to: '' }, '바다 부산', body))).toEqual(['r4']); // 바다는 본문, 부산은 장소
    expect(ids(filterEntries(ROWS, { from: '', to: '' }, '바다', null))).toEqual([]); // 본문 결과 전엔 칸만
  });
  it('낱말', () => {
    expect(tokensOf('  한강   러닝 한강 ')).toEqual(['한강', '러닝']);
    expect(foundInBodyOnly(ROWS[0], '한강')).toBe(false);
    expect(foundInBodyOnly(ROWS[0], '바다')).toBe(true);
  });
});

describe('달력', () => {
  it('일요일부터, 앞뒤 빈칸', () => {
    const w = calendarWeeks('2026-10'); // 10월 1일은 목요일
    expect(w[0]).toEqual([null, null, null, null, '2026-10-01', '2026-10-02', '2026-10-03']);
    expect(w.at(-1)).toEqual(['2026-10-25', '2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31']);
    expect(calendarWeeks('2026-02').flat().filter(Boolean)).toHaveLength(28);
  });
});

describe('카드 미리보기', () => {
  const blocks = [
    textBlock('첫 문단'),
    textBlock(''),
    { kind: 'image' as const, objectId: 'o1', uri: 'https://x/1' },
    textBlock('둘째\n줄'),
    { kind: 'locked' as const, sig: 't', label: '표' },
  ];
  const texts = (bs: { text: string }[]) => bs.map((b) => b.text);
  it('문단·줄바꿈·목록은 그대로, 사진·표는 빼고, 이어진 빈 문단은 하나로', () => {
    const p = previewBlocks([textBlock(''), ...blocks, textBlock(''), textBlock(''), textBlock('가', 'NORMAL_TEXT', true)]);
    expect(texts(p.blocks)).toEqual(['첫 문단', '', '둘째\n줄', '', '가']);
    expect(p.blocks[4]).toMatchObject({ bullet: true });
    expect(p.cut).toBe(false);
  });
  it('보이는 줄 수로 자르고 끝에 …', () => {
    const p = previewBlocks([textBlock('1\n2\n3'), textBlock('4\n5'), textBlock('6')], 4);
    expect(texts(p.blocks)).toEqual(['1\n2\n3', '4…']);
    expect(p.cut).toBe(true);
    // 긴 줄은 폭으로 여러 줄을 먹는다.
    const long = previewBlocks([textBlock('가'.repeat(100))], 2, 40);
    expect(long.blocks[0].text).toBe(`${'가'.repeat(79)}…`);
    // 문단 경계에서 끝나도 뒤에 글이 남았으면 …
    expect(texts(previewBlocks([textBlock('하나'), textBlock('둘')], 1).blocks)).toEqual(['하나…']);
  });
  it('사진 주소', () => {
    expect(photosOf(blocks)).toEqual(['https://x/1']);
  });
});
