// OTTO U47: 모모 apps/web/src/nanalog/lib/reading/reading.test.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
import { describe, expect, it } from 'vitest';
import type { Row, Values } from '../store/schema.ts';
import { filterBooks, finishedIn, normalizeUrl, period, sortBooks, statusCounts } from './reading.ts';

let n = 1;
const book = (v: Values): Row => ({
  row: ++n,
  id: `id${n}`,
  problems: [],
  values: { title: '', author: '', status: '', rating: null, started: null, finished: null, link: '', note: '', ...v },
});

const BOOKS = [
  book({ title: '다', status: '완독', started: '2025-12-01', finished: '2026-01-10' }),
  book({ title: '가', status: '읽고 싶음' }),
  book({ title: '나', status: '읽는 중', started: '2026-10-01' }),
  book({ title: '라', status: '완독', started: '2026-02-01', finished: '2026-03-01', author: '한강' }),
  book({ title: '마', status: '보류', started: '2026-05-01' }),
  book({ title: '바', status: '완독', finished: '2025-07-07' }),
  book({ title: '사', status: '읽는 중', started: '2026-09-01' }),
];
const titles = (rs: Row[]) => rs.map((r) => r.values.title);

describe('sortBooks', () => {
  it('읽는 중 먼저, 완독일 최근, 시작일 최근, 제목', () => {
    expect(titles(sortBooks(BOOKS))).toEqual(['나', '사', '라', '다', '바', '마', '가']);
  });
  it('원본을 건드리지 않는다', () => {
    sortBooks(BOOKS);
    expect(BOOKS[0].values.title).toBe('다');
  });
});

it('statusCounts — 없는 상태도 0, 목록 밖 값도 센다', () => {
  const c = statusCounts([...BOOKS, book({ title: '아', status: '다시 읽기' })]);
  expect(c).toEqual({ '읽는 중': 2, '읽고 싶음': 1, 완독: 3, 보류: 1, 방출: 0, '다시 읽기': 1 });
});

it('finishedIn — 완독일의 해로', () => {
  expect(finishedIn(BOOKS, '2026')).toBe(2);
  expect(finishedIn(BOOKS, '2025')).toBe(1);
});

describe('filterBooks', () => {
  it('상태로', () => expect(titles(filterBooks(BOOKS, '완독', ''))).toEqual(['다', '라', '바']));
  it('제목·저자로', () => {
    expect(titles(filterBooks(BOOKS, '', '한강'))).toEqual(['라']);
    expect(titles(filterBooks(BOOKS, '완독', '나'))).toEqual([]);
  });
});

it('period', () => {
  expect(period('2026-03-02', '2026-04-11')).toBe('2026.3.2 ~ 2026.4.11');
  expect(period('2026-03-02', '')).toBe('2026.3.2 ~');
  expect(period('', '')).toBe('');
  expect(period('2026-03-02', '2026-03-02')).toBe('2026.3.2');
});

it('normalizeUrl', () => {
  expect(normalizeUrl(' https://a.com/x ')).toBe('https://a.com/x');
  expect(normalizeUrl('books.example.com/1')).toBe('https://books.example.com/1');
  expect(normalizeUrl('그냥 글')).toBe('그냥 글');
  expect(normalizeUrl('')).toBe('');
});
