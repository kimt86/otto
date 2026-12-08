// OTTO U47: 모모 apps/web/src/nanalog/lib/custom/custom.test.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs (떼어 낸 자리는 그 스크립트의 PATCHES). 손으로 고치지 말 것.
import { describe, expect, it } from 'vitest';
import { checkSpec, toFileSpec } from './spec.ts';
import { planChange } from './evolve.ts';
import { bucketOf, fillTemplate, groupRows, habit, lastBuckets, measure, measureText, series, splitRows } from './aggregate.ts';
import { customCalItems, customTodayLines } from './feeds.ts';
import { CAMP, CHORES, EXAMPLES, MEDS, STUDY, WATER } from './examples.ts';
import { columnPlan, idAtOf, parseRows, readRanges, type Row } from '../store/schema.ts';

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const errorsOf = (raw: unknown) => checkSpec(raw).errors;
const row = (n: number, values: Row['values']): Row => ({ row: n, id: `r${n}`, values, problems: [] });

describe('정의서 검사', () => {
  it('손으로 쓴 정의서 셋은 통과한다(그대로 돌려준다)', () => {
    for (const s of EXAMPLES) {
      const got = checkSpec(s);
      expect(got.errors).toEqual([]);
      expect(got.spec).toEqual(s);
    }
  });

  it('부품 밖의 것은 거절한다 — 칸 종류·비밀 칸·보기 종류·식', () => {
    const a = clone(WATER) as unknown as { tabs: { cols: { kind: string }[]; record: { title: string } }[]; views: { type: string }[] };
    a.tabs[0].cols[2].kind = 'formula';
    expect(errorsOf(a).join()).toContain('kind 는 다음 중 하나');
    a.tabs[0].cols[2].kind = 'secret';
    expect(errorsOf(a).join()).toContain('kind 는 다음 중 하나');
    const b = clone(WATER) as unknown as { views: { type: string }[] };
    b.views[0].type = 'script';
    expect(errorsOf(b).join()).toContain('type 은 다음 중 하나');
    const c = clone(WATER);
    c.tabs[0].record.title = '{ml * 2}';
    expect(errorsOf(c).join()).toContain('그런 칸이 없어요');
  });

  it('드라이브에서 읽을 때(lenient)는 모르는 보기만 빼고 연다', () => {
    const b = clone(WATER) as unknown as { views: { type: string }[] };
    b.views[1].type = 'sparkline';
    const got = checkSpec(b, { lenient: true });
    expect(got.spec?.views.map((v) => v.type)).toEqual(['list', 'stats']);
    expect(got.errors.join()).toContain('모르는 보기');
    expect(checkSpec(b).spec).toBeNull();
  });

  it('기본 앱 이름·잘못된 key·겹친 칸·날짜 없는 차트를 잡는다', () => {
    const a = clone(WATER);
    a.name = '가계부';
    expect(checkSpec(a, { builtIn: ['가계부'] }).errors.join()).toContain('기본 앱 이름');
    const b = clone(WATER);
    b.tabs[0].cols[1].key = 'Time';
    expect(errorsOf(b).join()).toContain('key 는');
    const c = clone(WATER);
    c.tabs[0].cols[1].header = '날짜';
    expect(errorsOf(c).join()).toContain('머리글 "날짜" 이 겹쳐요');
    const d = clone(WATER);
    delete d.tabs[0].date;
    expect(errorsOf(d).join()).toContain('date(날짜 칸)가 있어야');
    const e = clone(WATER) as unknown as { views: { value?: { op: string; col: string } }[] };
    e.views[1].value = { op: 'sum', col: 'drink' };
    expect(errorsOf(e).join()).toContain('숫자·시간·별점 칸에만');
  });

  it('id·탭 이름에 시트 범위를 깨는 글자를 막는다', () => {
    const a = clone(WATER);
    a.id = 'ab';
    expect(errorsOf(a).join()).toContain('id 는');
    const b = clone(WATER);
    b.tabs[0].title = "a'b";
    expect(errorsOf(b).join()).toContain('탭 이름으로 못 써요');
  });

  it('FileSpec — 탭 순서대로 시트 id, ID 자리를 보는 탭', () => {
    const f = toFileSpec(STUDY);
    expect(f.prop).toBe('app:study0001');
    expect(f.tabs.map((t) => [t.sheetId, t.idCheck])).toEqual([[0, true]]);
    expect(toFileSpec(STUDY)).toBe(f);
  });
});

describe('고치기 규칙', () => {
  it('칸 더하기·이름 바꾸기·숨기기는 된다', () => {
    const n = clone(WATER);
    n.tabs[0].cols.push({ key: 'caffeine', header: '카페인', kind: 'number', unit: 'mg' });
    n.tabs[0].cols[4].header = '한 줄';
    n.tabs[0].cols[1].hidden = true;
    const p = planChange(WATER, n);
    expect(p.errors).toEqual([]);
    expect(p.changes).toEqual(['기록: 시각 칸 숨김', '기록: 칸 이름 메모 → 한 줄', '기록: 칸 더함 — 카페인(mg)(숫자)']);
  });

  it('지우기·순서 바꾸기·종류 바꾸기·탭 지우기는 안 된다(대안을 말한다)', () => {
    const del = clone(WATER);
    del.tabs[0].cols.splice(1, 1);
    expect(planChange(WATER, del).errors.join()).toContain('hidden');
    const swap = clone(WATER);
    [swap.tabs[0].cols[1], swap.tabs[0].cols[2]] = [swap.tabs[0].cols[2], swap.tabs[0].cols[1]];
    expect(planChange(WATER, swap).errors.join()).toContain('순서는 바꿀 수 없어요');
    const kind = clone(WATER);
    kind.tabs[0].cols[4].kind = 'longtext';
    expect(planChange(WATER, kind).errors.join()).toContain('종류(글 → 긴 글)');
    const tabs = clone(WATER);
    tabs.tabs = [];
    expect(planChange(WATER, tabs).errors.join()).toContain('탭은 지울 수 없어요');
  });

  it('ID 자리 — 머리글 줄에서 맨 오른쪽 ID, 정의서 칸 수와 맞댄다', () => {
    expect(idAtOf(['날짜', '양', 'ID'])).toBe(2);
    expect(idAtOf(['ID', '날짜', 'ID '])).toBe(2);
    expect(idAtOf([])).toBe(-1);
    expect(columnPlan(5, 5)).toEqual({ ok: true });
    expect(columnPlan(5, 6)).toEqual({ insert: 1 });
    expect(columnPlan(6, 5)).toEqual({ stale: true });
    expect(columnPlan(-1, 5)).toEqual({ missing: true });
  });
});

describe('모으기', () => {
  const tab = WATER.tabs[0];
  const rows = [
    row(2, { date: '2026-10-27', ml: 300, drink: '물' }),
    row(3, { date: '2026-10-27', ml: 200, drink: '커피' }),
    row(4, { date: '2026-10-29', ml: 500, drink: '물' }),
    row(5, { date: null, ml: 100, drink: '물' }),
  ];

  it('기간 열쇠 — 주는 월요일, 달은 YYYY-MM, 해를 넘긴다', () => {
    expect(bucketOf('2026-10-29', 'week')).toBe('2026-10-26');
    expect(bucketOf('2026-11-01', 'week')).toBe('2026-10-26');
    expect(bucketOf('2026-10-29', 'month')).toBe('2026-10');
    expect(lastBuckets('2026-02-10', 'month', 3)).toEqual(['2025-12', '2026-01', '2026-02']);
    expect(lastBuckets('2026-10-29', 'day', 2)).toEqual(['2026-10-28', '2026-10-29']);
  });

  it('sum·avg·count·where·last', () => {
    expect(measure(rows, { col: 'ml', op: 'sum' })).toBe(1100);
    expect(measure(rows, { col: 'ml', op: 'avg' })).toBe(275);
    expect(measure(rows, { op: 'count', where: { col: 'drink', is: '커피' } })).toBe(1);
    expect(measure(rows, { col: 'drink', op: 'last' }, 'date')).toBe('물');
    expect(measure([], { col: 'ml', op: 'max' })).toBeNull();
    expect(measure([], { col: 'ml', op: 'sum' })).toBe(0);
    expect(measure([row(2, { taken: true }), row(3, { taken: false })], { op: 'count', where: { col: 'taken', is: true } })).toBe(1);
  });

  it('기간마다 — 빈 기간도 자리를 지킨다', () => {
    expect(series(rows, { col: 'ml', op: 'sum' }, 'date', 'day', ['2026-10-27', '2026-10-28', '2026-10-29'])).toEqual([
      { key: '2026-10-27', value: 500 },
      { key: '2026-10-28', value: 0 },
      { key: '2026-10-29', value: 500 },
    ]);
  });

  it('목록 묶음 — 늦은 날부터, 날짜 없는 줄은 맨 뒤', () => {
    expect(groupRows(rows, 'date', 'day').map((g) => [g.key, g.rows.map((r) => r.row)])).toEqual([
      ['2026-10-29', [4]],
      ['2026-10-27', [3, 2]],
      ['날짜 없음', [5]],
    ]);
  });

  it('기록 이름 — 빈 칸은 지우고 구분점을 정리한다, 시간은 시:분:초', () => {
    expect(fillTemplate(tab.record.title, tab, rows[0].values)).toBe('물 300ml');
    expect(fillTemplate(tab.record.sub!, tab, { time: null, note: '' })).toBe('');
    expect(fillTemplate(tab.record.sub!, tab, { time: '09:30', note: '' })).toBe('09:30');
    expect(fillTemplate(STUDY.tabs[0].record.title, STUDY.tabs[0], { subject: '코딩', time: 5400 })).toBe('코딩 1:30:00');
    expect(measureText(5400, { col: 'time', op: 'sum' }, STUDY.tabs[0])).toBe('1:30:00');
    expect(measureText(3, { op: 'count' }, tab)).toBe('3개');
  });
});

describe('리뷰에서 나온 것', () => {
  it('숨긴 칸은 꼭 채울 칸이 아니다 — 검사기가 떼고, 시트 읽기·AI 제안도 묻지 않는다', () => {
    const s = clone(WATER);
    s.tabs[0].cols[2].hidden = true; // 양(required)
    const got = checkSpec(s).spec!;
    expect(got.tabs[0].cols[2]).toEqual({ key: 'ml', header: '양', kind: 'number', unit: 'ml', hidden: true });
    const tab = { ...toFileSpec(WATER).tabs[0], cols: toFileSpec(WATER).tabs[0].cols.map((c) => (c.key === 'ml' ? { ...c, hidden: true } : c)) };
    expect(parseRows(tab, [['2026-10-30', '', '', '물', '', 'id1']])[0].problems).toEqual([]);
  });
});

describe('시트 읽기 범위', () => {
  it('탭마다 2행부터 — 탭이 여럿이어도(번호가 시작 행으로 새지 않는다), idCheck 탭은 머리글 줄을 뒤에', () => {
    const t = (sheetId: number, title: string, n: number, idCheck?: boolean) => ({ sheetId, title, cols: Array.from({ length: n }, (_, i) => ({ key: `k${i}`, header: `h${i}`, kind: 'text' as const })), idCheck });
    expect(readRanges([t(0, '러닝', 12), t(1, '체성분', 7), t(2, '웨이트', 5)])).toEqual(["'러닝'!A2:M", "'체성분'!A2:H", "'웨이트'!A2:F"]);
    expect(readRanges([t(0, '기록', 5, true), t(1, '둘', 2, true)])).toEqual(["'기록'!A2:F", "'둘'!A2:C", "'기록'!1:1", "'둘'!1:1"]);
  });
});

describe('3단계 — 나눠 보기·잔디·오늘 요약·캘린더', () => {
  const rows = [
    row(2, { date: '2026-10-27', subject: '영어', time: 3600 }),
    row(3, { date: '2026-10-28', subject: '코딩', time: 1800 }),
    row(4, { date: '2026-10-29', subject: '영어', time: 600 }),
    row(5, { date: '2026-10-30', subject: '미술', time: 900 }),
    row(6, { date: '2026-10-30', subject: '', time: 60 }),
  ];
  const subject = STUDY.tabs[0].cols[1];

  it('by 는 select·check 칸만, habit 은 weeks 4~26', () => {
    const a = clone(STUDY) as unknown as { views: Record<string, unknown>[] };
    a.views[2].by = 'subject';
    a.views.push({ type: 'habit', tab: 0, weeks: 8 });
    const got = checkSpec(a).spec!;
    expect(got.views[2]).toMatchObject({ type: 'stats', by: 'subject' });
    expect(got.views[3]).toEqual({ type: 'habit', tab: 0, weeks: 8 });
    a.views[2].by = 'note';
    expect(errorsOf(a).join()).toContain('by 는');
    a.views[2].by = 'subject';
    a.views[3].weeks = 52;
    expect(errorsOf(a).join()).toContain('weeks 는 4~26');
  });

  it('나누기 — 고를 값 순서, 목록 밖 값은 뒤에, 빈 값은 맨 뒤, 줄 없는 값은 뺀다', () => {
    expect(splitRows(rows, subject).map((g) => [g.label, g.rows.length])).toEqual([
      ['영어', 2],
      ['코딩', 1],
      ['미술', 1],
      ['(비어 있음)', 1],
    ]);
    const taken = MEDS.tabs[0].cols[4];
    expect(splitRows([row(2, { taken: true }), row(3, { taken: false }), row(4, {})], taken).map((g) => [g.label, g.rows.length])).toEqual([
      ['예', 1],
      ['아니요', 2],
    ]);
  });

  it('잔디 — 월요일 시작 주, 오늘 안 했으면 어제까지의 연속, 이번 달 날 수', () => {
    const h = habit(rows, 'date', undefined, '2026-10-30', 4);
    expect(h.weeks).toHaveLength(4);
    expect(h.weeks[3][0].day).toBe('2026-10-26');
    expect(h.weeks[3].map((c) => c.hit)).toEqual([false, true, true, true, true, false, false]);
    expect(h.weeks[3][5].future).toBe(true);
    expect(h.streak).toBe(4);
    expect(h.month).toBe(4);
    expect(habit(rows.slice(0, 3), 'date', undefined, '2026-10-30', 4).streak).toBe(3); // 오늘 아직이면 어제부터
    expect(habit(rows.slice(0, 2), 'date', undefined, '2026-10-30', 4).streak).toBe(0);
    expect(habit(rows, 'date', { col: 'subject', is: '영어' }, '2026-10-30', 4).month).toBe(2);
  });

  it('오늘 요약 — 오늘 적은 게 있는 앱만, 목록 합계로', () => {
    const w = [row(2, { date: '2026-10-30', ml: 300, drink: '물' }), row(3, { date: '2026-10-30', ml: 200, drink: '커피' }), row(4, { date: '2026-10-29', ml: 500 })];
    expect(customTodayLines([{ spec: WATER, tab: 0, rows: w }, { spec: MEDS, tab: 0, rows: [] }], '2026-10-30')).toEqual([
      { app: 'u-water0001', title: '물 마시기 — 오늘 500ml', sub: '물 300ml · 커피 200ml', href: '#/u-water0001' },
    ]);
  });

  it('캘린더 — 날마다 하나로, 하나면 그 기록 이름', () => {
    const w = [row(2, { date: '2026-10-30', ml: 300, drink: '물' }), row(3, { date: '2026-10-30', ml: 200 }), row(4, { date: '2026-10-29', ml: 500, drink: '차' }), row(5, { date: '2026-09-01', ml: 1 })];
    const items = customCalItems([{ spec: WATER, tab: 0, rows: w }], '2026-10-01', '2026-10-31', (s) => s.hue);
    expect(items.map((i) => [i.start, i.title, i.source, i.color, i.calendar])).toEqual([
      ['2026-10-30', '물 마시기 500ml', 'custom', 'sky', '물 마시기'],
      ['2026-10-29', '차 500ml', 'custom', 'sky', '물 마시기'],
    ]);
  });
});

describe('4단계 — 사진·본문 칸, 체크리스트·칸반·카드', () => {
  it('본문 칸은 탭마다 하나, 사진·본문은 record 글에 못 쓴다, 보기는 맞는 칸 종류만', () => {
    const a = clone(CAMP);
    a.tabs[0].cols.push({ key: 'body2', header: '후기2', kind: 'doc' });
    expect(errorsOf(a).join()).toContain('본문(doc) 칸은 탭마다 하나');
    const b = clone(CAMP);
    b.tabs[0].record.sub = '{photos}';
    expect(errorsOf(b).join()).toContain('사진·본문 칸({photos})은 못 써요');
    const c = clone(CHORES) as unknown as { views: Record<string, unknown>[] };
    c.views[0].check = 'state';
    c.views[1].by = 'done';
    expect(errorsOf(c).join()).toContain('checklist 의 check 는 체크');
    expect(errorsOf(c).join()).toContain('board 의 by 는 드롭다운');
    const d = clone(CAMP) as unknown as { views: Record<string, unknown>[] };
    d.views[0].photo = 'site';
    expect(errorsOf(d).join()).toContain('cards 의 photo 는 사진');
  });

});
