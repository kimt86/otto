// OTTO U47: 모모 apps/web/src/nanalog/lib/store/schema.test.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
import { describe, expect, it } from 'vitest';
import { colLetter, keepSame, normalizeTime, parseRows, readCell, rowData, writeCell, type Col, type Row, type TabSpec } from './schema.ts';

const TAB: TabSpec = {
  sheetId: 0,
  title: '시험',
  cols: [
    { key: 'date', header: '날짜', kind: 'date', required: true },
    { key: 'n', header: '거리', kind: 'number' },
    { key: 't', header: '시간', kind: 'duration' },
    { key: 'tags', header: '태그', kind: 'list' },
    { key: 'ok', header: '고정', kind: 'check' },
    { key: 'doc', header: '본문', kind: 'doc' },
    { key: 'pics', header: '사진', kind: 'files' },
    { key: 'memo', header: '메모', kind: 'longtext' },
  ],
};
const DOC = '1AbCdEfGhIjKlMnOpQrStUvWxYz012345';
const PIC = '1ZyXwVuTsRqPoNmLkJiHgFeDcBa98765';

/** 시트가 돌려줄 값(UNFORMATTED_VALUE) 흉내 — 쓴 CellData 에서 값만. */
const echo = (cell: ReturnType<typeof writeCell>) => {
  const v = cell.userEnteredValue as { stringValue?: string; numberValue?: number; boolValue?: boolean } | undefined;
  return v?.numberValue ?? v?.boolValue ?? v?.stringValue ?? '';
};

describe('앱 시트 칸', () => {
  it('쓴 값을 그대로 다시 읽는다', () => {
    const values = {
      date: '2026-10-18',
      n: 5.27,
      t: 1658,
      tags: ['GZCL', '실내 달리기'],
      ok: true,
      doc: DOC,
      pics: [PIC, DOC],
      memo: '첫 줄\n둘째 줄',
    };
    const row = rowData(TAB, values, 'id-1').values.map(echo);
    const [parsed] = parseRows(TAB, [row]);
    expect(parsed.values).toEqual(values);
    expect(parsed.id).toBe('id-1');
    expect(parsed.problems).toEqual([]);
  });

  it('빈 칸은 null·빈 목록·false', () => {
    const row = rowData(TAB, { date: '2026-01-01' }, 'x').values.map(echo);
    const [p] = parseRows(TAB, [row]);
    expect(p.values).toMatchObject({ n: null, t: null, tags: [], ok: false, doc: null, pics: [], memo: '' });
  });

  it('사람이 시트에 적은 값도 읽고, 못 읽으면 알린다', () => {
    const col = (kind: Col['kind']): Col => ({ key: 'k', header: '칸', kind });
    expect(readCell(col('date'), '2026-03-05')).toEqual(['2026-03-05', null]);
    expect(readCell(col('date'), '어제')[1]).toMatch(/날짜/);
    expect(readCell(col('number'), '1,234.5')).toEqual([1234.5, null]);
    expect(readCell(col('duration'), '27:38')).toEqual([1658, null]);
    expect(readCell(col('duration'), '1:02:03')).toEqual([3723, null]);
    expect(readCell(col('check'), 'TRUE')).toEqual([true, null]);
    expect(readCell(col('list'), '가, 나，다')).toEqual([['가', '나', '다'], null]);
    expect(readCell(col('doc'), '그냥 글자')[1]).toMatch(/문서/);
  });

  it('빈 줄은 건너뛰고, ID 없음·겹침·필수 빈칸을 알린다', () => {
    const rows = parseRows(TAB, [
      ['', '', ''],
      [46000, 1, '', '', false, '', '', '', 'a'],
      [46001, 2, '', '', false, '', '', '', 'a'],
      ['', 3, '', '', false, '', '', '', ''],
    ]);
    expect(rows.map((r) => r.row)).toEqual([3, 4, 5]);
    expect(rows[0].problems).toContain('ID 가 다른 줄과 겹쳐요');
    expect(rows[2].problems.join()).toMatch(/ID 가 없어요/);
    expect(rows[2].problems.join()).toMatch(/날짜/);
  });

  it('체크박스·드롭다운은 칸마다 걸고, 체크 안 한 칸만 있는 줄은 빈 줄', () => {
    expect(writeCell({ key: 'p', header: '고정', kind: 'check' }, false).dataValidation).toMatchObject({ condition: { type: 'BOOLEAN' } });
    expect(writeCell({ key: 's', header: '색', kind: 'select', options: ['기본'] }, '').dataValidation).toMatchObject({ condition: { type: 'ONE_OF_LIST' } });
    expect(writeCell({ key: 't', header: '글', kind: 'text' }, 'x').dataValidation).toBeUndefined();
    expect(parseRows(TAB, [['', '', '', '', false, '', '', '', '']])).toEqual([]);
  });

  it('열 글자', () => {
    expect([0, 7, 25, 26, 27, 51, 52].map(colLetter)).toEqual(['A', 'H', 'Z', 'AA', 'AB', 'AZ', 'BA']);
  });
});

describe('시각 칸', () => {
  const col: Col = { key: 'at', header: '시각', kind: 'time' };
  it('시트의 하루 분수와 사람이 적은 글자를 HH:MM 으로', () => {
    expect(readCell(col, 0.625)).toEqual(['15:00', null]);
    expect(readCell(col, 0.0034722222)).toEqual(['00:05', null]);
    expect(readCell(col, '9:5')).toEqual(['09:05', null]);
    expect(readCell(col, '')).toEqual([null, null]);
    expect(readCell(col, '아침')[1]).toContain('시각');
  });
  it('쓰면 하루 분수, 다시 읽으면 같은 값', () => {
    const v = (writeCell(col, '15:30').userEnteredValue as { numberValue: number }).numberValue;
    expect(readCell(col, v)).toEqual(['15:30', null]);
  });
  it('한국어·오전오후', () => {
    expect(normalizeTime('오후 3시')).toBe('15:00');
    expect(normalizeTime('오전 12:10')).toBe('00:10');
    expect(normalizeTime('3:30 PM')).toBe('15:30');
    expect(normalizeTime('14시 5분')).toBe('14:05');
    expect(normalizeTime('25:00')).toBeNull();
  });
});

describe('다시 읽은 줄 맞추기', () => {
  const r = (id: string, title: string, row = 2): Row => ({ row, id, values: { title }, problems: [] });
  it('안 바뀐 줄은 앞의 객체 그대로, 하나도 안 바뀌었으면 앞의 배열 그대로', () => {
    const prev = [r('a', '아침'), r('b', '저녁', 3)];
    expect(keepSame(prev, [r('a', '아침'), r('b', '저녁', 3)])).toBe(prev);
    const next = keepSame(prev, [r('a', '아침'), r('b', '밤', 3), r('c', '새벽', 4)]);
    expect(next[0]).toBe(prev[0]);
    expect(next[1]).not.toBe(prev[1]);
    expect(next.map((x) => x.values.title)).toEqual(['아침', '밤', '새벽']);
  });
  it('지워진 줄은 빠지고, 처음이면 새것 그대로', () => {
    const prev = [r('a', '아침'), r('b', '저녁', 3)];
    expect(keepSame(prev, [r('a', '아침')])).toEqual([prev[0]]);
    const fresh = [r('a', '아침')];
    expect(keepSame(undefined, fresh)).toBe(fresh);
  });
});
