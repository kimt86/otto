// OTTO U47: 모모 apps/web/src/nanalog/lib/memo/memo.test.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
import { describe, expect, it } from 'vitest';
import { textBlock, type Block } from '../doc/blocks.ts';
import type { Row } from '../store/schema.ts';
import { cardColor, docName, filterMemos, labelsOf, previewLines, splitPinned } from './memo.ts';

let n = 2;
const memo = (title: string, date: string | null, pinned = false, labels: string[] = [], color = ''): Row => ({
  row: n++,
  id: `id-${title}`,
  values: { title, labels, color, pinned, date, body: null },
  problems: [],
});

describe('정렬', () => {
  it('고정 먼저 나누고, 둘 다 최신순 · 날짜 없는 건 뒤', () => {
    const rows = [memo('a', '2025-01-01'), memo('b', '2025-03-01', true), memo('c', null), memo('d', '2025-02-01'), memo('e', '2024-01-01', true)];
    const { pinned, others } = splitPinned(rows);
    expect(pinned.map((r) => r.values.title)).toEqual(['b', 'e']);
    expect(others.map((r) => r.values.title)).toEqual(['d', 'a', 'c']);
  });

  it('같은 날이면 시트 아래 줄(나중에 적은 것) 먼저', () => {
    const rows = [memo('먼저', '2025-01-01'), memo('나중', '2025-01-01')];
    expect(splitPinned(rows).others.map((r) => r.values.title)).toEqual(['나중', '먼저']);
  });
});

describe('찾기', () => {
  const rows = [memo('장보기', '2025-01-01', false, ['할 일']), memo('책 제목', '2025-01-02', false, ['아이디어', '할 일']), memo('', null)];
  it('제목·라벨로 찾고 라벨로 거른다', () => {
    expect(filterMemos(rows, '장보', null).map((r) => r.values.title)).toEqual(['장보기']);
    expect(filterMemos(rows, '아이디', null).map((r) => r.values.title)).toEqual(['책 제목']);
    expect(filterMemos(rows, '', '할 일')).toHaveLength(2);
    expect(filterMemos(rows, '', null)).toHaveLength(3);
  });
  it('라벨은 많이 쓴 것 먼저', () => {
    expect(labelsOf(rows)).toEqual(['할 일', '아이디어']);
  });
});

describe('미리보기', () => {
  it('글 문단만, 빈 줄은 건너뛰고 글머리는 •, 여섯 줄까지', () => {
    const blocks: Block[] = [
      textBlock('첫 줄'),
      textBlock(''),
      { kind: 'image', objectId: 'x', uri: '' },
      textBlock('우유', 'NORMAL_TEXT', true),
      textBlock('둘째\n셋째'),
      { kind: 'locked', sig: 't', label: '표' },
      textBlock('4'),
      textBlock('5'),
      textBlock('6'),
      textBlock('7'),
    ];
    expect(previewLines(blocks)).toEqual(['첫 줄', '• 우유', '둘째', '셋째', '4', '5']);
  });
  it('긴 줄은 자른다', () => {
    expect(previewLines([textBlock('가'.repeat(200))], 6, 10)).toEqual(['가'.repeat(9) + '…']);
  });
});

describe('기타', () => {
  it('카드 색 — 기본·빈칸·모르는 색은 표면색', () => {
    expect(cardColor('노랑')).toBe('var(--memo-yellow)');
    expect(cardColor('기본')).toBe('var(--surface)');
    expect(cardColor('')).toBe('var(--surface)');
    expect(cardColor('주황')).toBe('var(--surface)');
  });
  it('문서 이름 — 제목, 없으면 날짜', () => {
    expect(docName({ title: ' 장보기 ', date: '2025-01-01' }, '2025-09-09')).toBe('장보기');
    expect(docName({ title: '', date: '2025-01-01' }, '2025-09-09')).toBe('메모 2025-01-01');
    expect(docName({ title: '', date: null }, '2025-09-09')).toBe('메모 2025-09-09');
  });
});
