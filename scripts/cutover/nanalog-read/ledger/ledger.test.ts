// OTTO U47: 모모 apps/web/src/nanalog/lib/ledger/ledger.test.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
import { describe, expect, it } from 'vitest';
import {
  isIsoDate,
  isoToSerial,
  BALANCE_FORMULA,
  monthSummary,
  monthTransactions,
  monthlyBalances,
  openAccounts,
  parseAccounts,
  parseTransactions,
  serialToIso,
  shiftMonth,
  shortWon,
  txToRow,
  validateInput,
  worthFrom,
  worthSeries,
  type Account,
} from './ledger.ts';

const ACCOUNTS: Account[] = parseAccounts([
  ['현금', '자산', 10000],
  ['신용카드', '부채', 0],
  ['월급', '수입', 0],
  ['식비', '비용', 0],
  ['이상한', '없는유형', '#REF!'],
]);

describe('날짜 일련번호', () => {
  it('시트 일련번호와 ISO 를 오간다', () => {
    expect(serialToIso(1)).toBe('1899-12-31');
    expect(serialToIso(45000)).toBe('2023-03-15');
    expect(isoToSerial('2023-03-15')).toBe(45000);
    for (const iso of ['2000-02-29', '2026-10-15', '1999-12-31']) expect(serialToIso(isoToSerial(iso))).toBe(iso);
  });
  it('시각이 붙은 일련번호는 그날로 자른다', () => {
    expect(serialToIso(45000.75)).toBe('2023-03-15');
  });
  it('없는 날짜를 거른다', () => {
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(isIsoDate('2026-2-3')).toBe(false);
    expect(isIsoDate('2024-02-29')).toBe(true);
  });
});

describe('계정 읽기', () => {
  it('모르는 유형은 null, 수식 오류 잔액은 null', () => {
    expect(ACCOUNTS.at(-1)).toEqual({ row: 6, name: '이상한', type: null, balance: null, closed: false });
    expect(ACCOUNTS[0]).toEqual({ row: 2, name: '현금', type: '자산', balance: 10000, closed: false });
  });
  it('닫음 칸 — 체크박스와 사람이 적은 글자, 빈 줄을 건너도 행 번호는 시트 그대로', () => {
    const as = parseAccounts([
      ['가', '자산', 0, true],
      ['나', '자산', 0, false],
      [],
      ['다', '부채', 0, 'TRUE'],
      ['라', '비용', 0, '닫음'],
      ['마', '수입', 0, ''],
    ]);
    expect(as.map((a) => [a.row, a.name, a.closed])).toEqual([
      [2, '가', true],
      [3, '나', false],
      [5, '다', true],
      [6, '라', true],
      [7, '마', false],
    ]);
    expect(openAccounts(as).map((a) => a.name)).toEqual(['나', '마']);
  });
});

describe('거래 읽기', () => {
  const d = isoToSerial('2026-10-15');
  it('정상 행', () => {
    const [t] = parseTransactions([[d, '김밥', 4500, '식비', '현금', '', 'a1']], ACCOUNTS);
    expect(t).toMatchObject({ row: 2, date: '2026-10-15', memo: '김밥', amount: 4500, to: '식비', from: '현금', id: 'a1', problems: [] });
  });
  it('사람이 글자로 적은 날짜·금액도 읽는다', () => {
    const [t] = parseTransactions([['2026-10-15', '김밥', '4,500원', '식비', '현금', '', 'a1']], ACCOUNTS);
    expect(t.date).toBe('2026-10-15');
    expect(t.amount).toBe(4500);
    expect(t.problems).toEqual([]);
  });
  it('빈 행은 건너뛰되 행 번호는 시트 그대로', () => {
    const txs = parseTransactions([[d, 'a', 1, '식비', '현금', '', 'x'], [], ['', '', '', '', '', '', ''], [d, 'b', 1, '식비', '현금', '', 'y']], ACCOUNTS);
    expect(txs.map((t) => t.row)).toEqual([2, 5]);
  });
  it('규칙에 어긋난 행은 버리지 않고 확인 필요로 단다', () => {
    const txs = parseTransactions(
      [
        ['어제', '?', 'abc', '없는계정', '', '', ''],
        [d, '같은', 100, '현금', '현금', '', 'dup'],
        [d, '겹침', -5, '식비', '현금', '', 'dup'],
      ],
      ACCOUNTS,
    );
    expect(txs[0].problems).toEqual([
      '날짜를 읽을 수 없어요',
      '금액이 숫자가 아니에요',
      "'없는계정' 계정이 계정 탭에 없어요",
      '어디서가 비었어요',
      'ID 가 없어요(시트에서 직접 넣은 줄)',
    ]);
    expect(txs[1].problems).toEqual(['어디로와 어디서가 같아요']);
    expect(txs[2].problems).toEqual(['금액은 0보다 커야 해요', 'ID 가 다른 줄과 겹쳐요']);
  });
});

describe('쓰기 행', () => {
  it('날짜는 일련번호, 글자는 그대로(수식처럼 보여도)', () => {
    const row = txToRow({ date: '2026-10-15', memo: '=SUM(A1)', amount: 4500, to: '식비', from: '현금', note: '' }, 'id1');
    expect(row).toEqual([isoToSerial('2026-10-15'), '=SUM(A1)', 4500, '식비', '현금', '', 'id1']);
  });
  it('입력 검증', () => {
    expect(validateInput({ date: '2026-10-15', memo: '김밥', amount: 4500, to: '식비', from: '현금', note: '' }, ACCOUNTS)).toEqual([]);
    expect(validateInput({ date: '', memo: ' ', amount: 0, to: '현금', from: '현금', note: '' }, ACCOUNTS)).toEqual([
      '날짜를 골라 주세요',
      '내용을 적어 주세요',
      '금액은 0보다 커야 해요',
      '어디로와 어디서가 같아요',
    ]);
  });
});

describe('월 요약', () => {
  const s = (iso: string) => isoToSerial(iso);
  const txs = parseTransactions(
    [
      [s('2026-10-01'), '월급', 3000000, '현금', '월급', '', '1'],
      [s('2026-10-02'), '김밥', 4500, '식비', '현금', '', '2'],
      [s('2026-10-03'), '저녁', 20000, '식비', '신용카드', '', '3'],
      [s('2026-10-04'), '카드값', 20000, '신용카드', '현금', '', '4'], // 이체 — 수입도 지출도 아니다
      [s('2026-10-05'), '환불', 4500, '현금', '식비', '', '5'],
      [s('2026-09-30'), '지난달', 999, '식비', '현금', '', '6'],
    ],
    ACCOUNTS,
  );
  it('수입·지출·순수익(이체 제외, 환불은 지출을 줄인다)', () => {
    expect(monthSummary(txs, ACCOUNTS, '2026-10')).toEqual({ income: 3000000, expense: 20000, net: 2980000, count: 5 });
  });
  it('그 달 거래를 최신순으로', () => {
    expect(monthTransactions(txs, '2026-10').map((t) => t.id)).toEqual(['5', '4', '3', '2', '1']);
  });
  it('달 이동은 해를 넘는다', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
  });
});

describe('잔액 수식', () => {
  it('거래 탭은 열 전체로 본다 — 맨 위에 행이 끼어도 범위가 밀리지 않게', () => {
    expect(BALANCE_FORMULA).toContain("'거래'!D:D");
    expect(BALANCE_FORMULA).toContain("'거래'!E:E");
    expect(BALANCE_FORMULA).not.toMatch(/'거래'!\w2:/);
  });
});

describe('자산 추이', () => {
  const s = (iso: string) => isoToSerial(iso);
  const accounts = parseAccounts([
    ['현금', '자산', 0],
    ['통장', '자산', 0],
    ['신용카드', '부채', 0],
    ['옛 적금', '자산', 0, true],
    ['기초 잔액', '자본', 0],
    ['월급', '수입', 0],
    ['식비', '비용', 0],
  ]);
  const txs = parseTransactions(
    [
      [s('2026-01-01'), '기초', 1000000, '통장', '기초 잔액', '', '1'],
      [s('2026-01-01'), '적금 기초', 500000, '옛 적금', '기초 잔액', '', '2'],
      [s('2026-01-20'), '점심', 10000, '식비', '신용카드', '', '3'],
      [s('2026-03-25'), '월급', 3000000, '통장', '월급', '', '4'],
      [s('2026-03-26'), '카드값', 10000, '신용카드', '통장', '', '5'],
      [s('2026-03-27'), '적금 해지', 500000, '통장', '옛 적금', '', '6'],
      ['어제', '날짜 없음', 777, '현금', '월급', '', '7'],
    ],
    accounts,
  );
  const mb = monthlyBalances(txs, accounts, '2026-04');

  it('첫 거래 달부터 끝 달까지 빈 달 없이, 계정마다 달 끝 잔액', () => {
    expect(mb.months).toEqual(['2026-01', '2026-02', '2026-03', '2026-04']);
    expect(mb.byAccount.get('통장')).toEqual([1000000, 1000000, 4490000, 4490000]);
    expect(mb.byAccount.get('신용카드')).toEqual([10000, 10000, 0, 0]); // 부채는 갚을 돈이 + 다
    expect(mb.byAccount.get('옛 적금')).toEqual([500000, 500000, 0, 0]); // 닫은 계정도 지난 달엔 돈이 있었다
    expect(mb.byAccount.has('식비')).toBe(false); // 자산·부채만
    expect(mb.byAccount.get('현금')).toEqual([0, 0, 0, 0]); // 날짜를 못 읽는 줄은 어느 달에도 못 넣는다
  });
  it('순자산 = 자산 − 부채, 닫은 계정까지', () => {
    expect(worthSeries(mb, accounts).map((w) => [w.month, w.assets, w.debts, w.net])).toEqual([
      ['2026-01', 1500000, 10000, 1490000],
      ['2026-02', 1500000, 10000, 1490000],
      ['2026-03', 4490000, 0, 4490000],
      ['2026-04', 4490000, 0, 4490000],
    ]);
  });
  it('마지막 거래가 끝 달보다 뒤면 거기까지', () => {
    expect(monthlyBalances(txs, accounts, '2026-02').months.at(-1)).toBe('2026-03');
    expect(monthlyBalances([], accounts, '2026-02').months).toEqual([]);
  });
  it('기간', () => {
    expect(worthFrom('1년', '2026-10')).toBe('2025-11');
    expect(worthFrom('3년', '2026-10')).toBe('2023-11');
    expect(worthFrom('전체', '2026-10') <= '2000-01').toBe(true);
  });
});

describe('짧은 돈', () => {
  it('억·만·원', () => {
    expect(shortWon(719373556)).toBe('7.19억');
    expect(shortWon(1_500_000_000)).toBe('15억');
    expect(shortWon(12_000_000_000)).toBe('120억');
    expect(shortWon(100_000_000)).toBe('1억');
    expect(shortWon(5087884)).toBe('509만');
    expect(shortWon(-1676)).toBe('−1,676원');
    expect(shortWon(0)).toBe('0원');
  });
});
