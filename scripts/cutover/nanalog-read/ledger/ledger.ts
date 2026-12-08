// OTTO U47: 모모 apps/web/src/nanalog/lib/ledger/ledger.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
// 복식 가계부의 순수 로직 — 시트의 행을 거래로 읽고, 규칙에 어긋난 행을 가려내고, 월 요약을 낸다.
// 구글도 화면도 모른다(그래서 vitest 로 전부 본다). 시트 모양의 단일 출처는 아래 상수들이다.

export const TX_SHEET = '거래';
export const ACCOUNT_SHEET = '계정';
export const SETTINGS_SHEET = '_설정';
/** 1 → 2(2026-10-19): 계정 탭에 `닫음` 열(D, 체크박스)을 더했다. 옛 시트는 열 때 `upgradeLedger` 가 올린다. */
export const SCHEMA_VERSION = 2;

/** `거래` 탭의 열 — 사람이 읽는 순서. ID 는 맨 오른쪽(정렬해도 행을 찾는 열쇠). */
export const TX_HEADERS = ['날짜', '내용', '금액', '어디로', '어디서', '메모', 'ID'] as const;
/** `계정` 탭의 열. 잔액은 시트 수식이 계산한다(계산의 단일 출처는 시트). 닫음 = 체크하면 앱 목록과 시트에서 숨는다. */
export const ACCOUNT_HEADERS = ['계정', '유형', '잔액', '닫음'] as const;

export const ACCOUNT_TYPES = ['자산', '부채', '자본', '수입', '비용'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

/** 새 가계부의 기본 계정. 사용자가 시트나 앱에서 늘리고 고친다. */
export const DEFAULT_ACCOUNTS: [string, AccountType][] = [
  ['현금', '자산'],
  ['은행 통장', '자산'],
  ['신용카드', '부채'],
  ['기초 잔액', '자본'],
  ['월급', '수입'],
  ['기타 수입', '수입'],
  ['식비', '비용'],
  ['교통', '비용'],
  ['주거·통신', '비용'],
  ['생활', '비용'],
  ['문화·여가', '비용'],
  ['건강', '비용'],
  ['기타 지출', '비용'],
];

export interface Account {
  row: number; // 계정 탭의 실제 행 번호(1 = 머리글)
  name: string;
  type: AccountType | null; // 시트에서 사람이 이상한 유형을 적으면 null
  balance: number | null; // 시트 수식 값(아직 계산 전이거나 오류면 null)
  closed: boolean; // 닫은 계정 — 목록·입력에서 빠지고 시트에서도 행이 숨는다. 잔액·옛 거래는 그대로 센다.
}

export interface Tx {
  row: number; // 시트의 실제 행 번호(1 = 머리글). 쓰기 직전에 ID 로 다시 찾는다 — 정렬되면 바뀐다.
  id: string;
  date: string | null; // YYYY-MM-DD
  memo: string;
  amount: number | null;
  to: string; // 어디로(차변)
  from: string; // 어디서(대변)
  note: string;
  problems: string[]; // 비어 있지 않으면 "확인 필요"
}

/** 거래 입력값 — 폼이 만들고 시트 한 행이 된다. */
export interface TxInput {
  date: string; // YYYY-MM-DD
  memo: string;
  amount: number;
  to: string;
  from: string;
  note: string;
}

// ---------- 날짜: 시트 일련번호 ↔ YYYY-MM-DD ----------
// 시트 날짜는 1899-12-30 부터의 일수다. 로캘·시간대와 무관하게 UTC 로만 셈한다.
const EPOCH_MS = Date.UTC(1899, 11, 30);
const DAY_MS = 86_400_000;

export function serialToIso(serial: number): string {
  return new Date(EPOCH_MS + Math.floor(serial) * DAY_MS).toISOString().slice(0, 10);
}

export function isoToSerial(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - EPOCH_MS) / DAY_MS);
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
export function isIsoDate(s: string): boolean {
  const m = ISO_DATE.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.toISOString().slice(0, 10) === s;
}

// ---------- 시트 행 → 도메인 ----------
type Cell = string | number | boolean | null | undefined;

const text = (c: Cell): string => (c == null ? '' : String(c)).trim();

/** 사람이 시트에 적은 날짜 칸: 일련번호(정상) · 'YYYY-MM-DD' 글자(서식 없이 적은 것)까지 받는다. */
function readDate(c: Cell): string | null {
  if (typeof c === 'number' && Number.isFinite(c) && c > 0) return serialToIso(c);
  const s = text(c);
  return isIsoDate(s) ? s : null;
}

/** 금액 칸: 숫자(정상) · '12,000' 같은 글자까지 받는다. */
function readAmount(c: Cell): number | null {
  if (typeof c === 'number' && Number.isFinite(c)) return c;
  const s = text(c).replace(/[,\s원₩]/g, '');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** 닫음 칸: 체크박스(TRUE)가 정상. 사람이 글자로 적은 'TRUE'·'닫음'·'o' 같은 것도 닫은 것으로 본다. */
const CLOSED_WORDS = new Set(['true', '닫음', 'o', 'v', 'x', 'y', '✓', '✔']);
function readClosed(c: Cell): boolean {
  if (typeof c === 'boolean') return c;
  return CLOSED_WORDS.has(text(c).toLowerCase());
}

export function parseAccounts(rows: Cell[][], firstRow = 2): Account[] {
  const out: Account[] = [];
  rows.forEach((r, i) => {
    const name = text(r?.[0]);
    if (!name) return;
    const t = text(r[1]);
    const bal = r[2];
    out.push({
      row: firstRow + i,
      name,
      type: (ACCOUNT_TYPES as readonly string[]).includes(t) ? (t as AccountType) : null,
      balance: typeof bal === 'number' && Number.isFinite(bal) ? bal : null,
      closed: readClosed(r[3]),
    });
  });
  return out;
}

/** 지금 쓰는 계정(닫지 않은 것). */
export const openAccounts = (accounts: Account[]) => accounts.filter((a) => !a.closed);

/**
 * `거래!A2:G` 의 값들 → 거래 목록. 빈 행은 건너뛰고, 규칙에 어긋난 행은 버리지 않고 `problems` 를 단다
 * (시트를 사람이 직접 고칠 수 있으니 앱은 깨지지 말고 "확인 필요"로 보여 준다).
 */
export function parseTransactions(rows: Cell[][], accounts: Account[], firstRow = 2): Tx[] {
  const known = new Set(accounts.map((a) => a.name));
  const seen = new Map<string, number>();
  const out: Tx[] = [];
  rows.forEach((r, i) => {
    if (!r || r.every((c) => text(c) === '')) return;
    const tx: Tx = {
      row: firstRow + i,
      date: readDate(r[0]),
      memo: text(r[1]),
      amount: readAmount(r[2]),
      to: text(r[3]),
      from: text(r[4]),
      note: text(r[5]),
      id: text(r[6]),
      problems: [],
    };
    const p = tx.problems;
    if (!tx.date) p.push(text(r[0]) ? '날짜를 읽을 수 없어요' : '날짜가 비었어요');
    if (tx.amount == null) p.push(text(r[2]) ? '금액이 숫자가 아니에요' : '금액이 비었어요');
    else if (tx.amount <= 0) p.push('금액은 0보다 커야 해요');
    if (!tx.to) p.push('어디로가 비었어요');
    else if (!known.has(tx.to)) p.push(`'${tx.to}' 계정이 계정 탭에 없어요`);
    if (!tx.from) p.push('어디서가 비었어요');
    else if (!known.has(tx.from)) p.push(`'${tx.from}' 계정이 계정 탭에 없어요`);
    if (tx.to && tx.to === tx.from) p.push('어디로와 어디서가 같아요');
    if (!tx.id) p.push('ID 가 없어요(시트에서 직접 넣은 줄)');
    else if (seen.has(tx.id)) p.push('ID 가 다른 줄과 겹쳐요');
    if (tx.id) seen.set(tx.id, tx.row);
    out.push(tx);
  });
  return out;
}

/** 거래 입력값 → 시트 한 행(RAW 로 쓴다: 날짜는 일련번호, 글자는 글자 그대로 — 수식으로 해석되지 않는다). */
export function txToRow(input: TxInput, id: string): (string | number)[] {
  return [isoToSerial(input.date), input.memo, input.amount, input.to, input.from, input.note, id];
}

export function validateInput(input: TxInput, accounts: Account[]): string[] {
  const names = new Set(accounts.map((a) => a.name));
  const errs: string[] = [];
  if (!isIsoDate(input.date)) errs.push('날짜를 골라 주세요');
  if (!input.memo.trim()) errs.push('내용을 적어 주세요');
  if (!(Number.isFinite(input.amount) && input.amount > 0)) errs.push('금액은 0보다 커야 해요');
  if (!names.has(input.to)) errs.push('어디로를 골라 주세요');
  if (!names.has(input.from)) errs.push('어디서를 골라 주세요');
  if (input.to && input.to === input.from) errs.push('어디로와 어디서가 같아요');
  return errs;
}

// ---------- 요약 ----------
export interface MonthSummary {
  income: number; // 수입 계정에서 나온 돈
  expense: number; // 비용 계정으로 간 돈
  net: number;
  count: number;
}

/** 한 달(YYYY-MM)의 수입·지출. 확인 필요 행 중 날짜·금액·계정 유형을 못 읽는 건 셈에서 빠진다. */
export function monthSummary(txs: Tx[], accounts: Account[], month: string): MonthSummary {
  const type = new Map(accounts.map((a) => [a.name, a.type]));
  let income = 0;
  let expense = 0;
  let count = 0;
  for (const t of txs) {
    if (!t.date?.startsWith(month)) continue;
    count++;
    if (t.amount == null || t.amount <= 0) continue;
    if (type.get(t.to) === '비용') expense += t.amount;
    if (type.get(t.to) === '수입') expense -= t.amount; // 수입을 되돌린 거래(환불받은 월급 등) — 드묾
    if (type.get(t.from) === '수입') income += t.amount;
    if (type.get(t.from) === '비용') expense -= t.amount; // 비용 환불
  }
  return { income, expense, net: income - expense, count };
}

/** 그 달의 거래, 최신 날짜 먼저(같은 날은 시트 아래쪽 = 나중에 적은 것 먼저). */
export function monthTransactions(txs: Tx[], month: string): Tx[] {
  return txs
    .filter((t) => t.date?.startsWith(month))
    .sort((a, b) => (b.date! < a.date! ? -1 : b.date! > a.date! ? 1 : b.row - a.row));
}

/** 날짜를 못 읽어 어느 달에도 안 잡히는 "확인 필요" 행 — 화면이 따로 모아 보여 준다. */
export function undatedProblems(txs: Tx[]): Tx[] {
  return txs.filter((t) => !t.date);
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

/**
 * `계정!C2` 의 잔액 수식 — 자산·비용은 들어온 돈 − 나간 돈, 부채·자본·수입은 반대(대변 잔액).
 * 거래 탭은 **열 전체**(`D:D`)로 본다: `D2:D` 는 2행 위에 행이 끼면(사람이 맨 위에 줄을 넣거나, 빈 시트에
 * INSERT_ROWS 로 붙이면) 구글이 `D3:D`… 로 밀어 새 줄이 잔액에서 빠진다. 머리글 글자는 SUMIF 가 무시한다.
 */
export const BALANCE_FORMULA =
  `=ARRAYFORMULA(IF(A2:A="",,IF((B2:B="자산")+(B2:B="비용"),1,-1)*` +
  `(SUMIF('${TX_SHEET}'!D:D,A2:A,'${TX_SHEET}'!C:C)-SUMIF('${TX_SHEET}'!E:E,A2:A,'${TX_SHEET}'!C:C))))`;

// ---------- 자산 추이 ----------
// 잔액의 단일 출처는 시트 수식이지만, 지난 달들의 잔액은 시트에 없다 — 거래를 날짜순으로 쌓아 달마다 끝 잔액을 낸다.
// 부호는 시트 수식과 같다(자산은 들어온 돈 − 나간 돈, 부채는 반대 = 갚을 돈). 마지막 달 값은 시트 잔액과 같아야 한다(시험).

export const BALANCE_TYPES = ['자산', '부채'] as const;

export interface MonthlyBalances {
  months: string[]; // YYYY-MM, 첫 거래 달부터 끝 달까지 빠짐없이
  byAccount: Map<string, number[]>; // 자산·부채 계정마다 months 와 같은 길이의 달 끝 잔액
}

/** 자산·부채 계정의 달 끝 잔액. 날짜·금액을 못 읽는 "확인 필요" 줄은 어느 달에도 못 넣어 뺀다 — 그런 줄이 있으면 시트 잔액과 어긋난다. */
export function monthlyBalances(txs: Tx[], accounts: Account[], lastMonth: string): MonthlyBalances {
  const sign = new Map<string, number>();
  for (const a of accounts) if (a.type === '자산') sign.set(a.name, 1);
  else if (a.type === '부채') sign.set(a.name, -1);
  const dated = txs.filter((t) => t.date && t.amount != null).sort((a, b) => (a.date! < b.date! ? -1 : a.date! > b.date! ? 1 : 0));
  const byAccount = new Map<string, number[]>([...sign.keys()].map((n) => [n, []]));
  if (!dated.length) return { months: [], byAccount };
  const months: string[] = [];
  const end = lastMonth > dated[dated.length - 1].date!.slice(0, 7) ? lastMonth : dated[dated.length - 1].date!.slice(0, 7);
  for (let m = dated[0].date!.slice(0, 7); m <= end; m = shiftMonth(m, 1)) months.push(m);
  const bal = new Map<string, number>([...sign.keys()].map((n) => [n, 0]));
  let i = 0;
  for (const m of months) {
    for (; i < dated.length && dated[i].date!.slice(0, 7) <= m; i++) {
      const t = dated[i];
      const to = sign.get(t.to);
      const from = sign.get(t.from);
      if (to) bal.set(t.to, bal.get(t.to)! + to * t.amount!);
      if (from) bal.set(t.from, bal.get(t.from)! - from * t.amount!);
    }
    for (const [n, v] of bal) byAccount.get(n)!.push(v);
  }
  return { months, byAccount };
}

export interface WorthPoint {
  month: string;
  assets: number;
  debts: number;
  net: number;
}

/** 달마다 자산 합·부채 합·순자산. 닫은 계정도 센다 — 지난 달엔 그 계정에 돈이 있었다. */
export function worthSeries(mb: MonthlyBalances, accounts: Account[]): WorthPoint[] {
  const type = new Map(accounts.map((a) => [a.name, a.type]));
  return mb.months.map((month, i) => {
    let assets = 0;
    let debts = 0;
    for (const [n, vs] of mb.byAccount) {
      if (type.get(n) === '자산') assets += vs[i];
      else debts += vs[i];
    }
    return { month, assets, debts, net: assets - debts };
  });
}

export const WORTH_RANGES = ['1년', '3년', '전체'] as const;
export type WorthRange = (typeof WORTH_RANGES)[number];

/** 차트에 그릴 첫 달(그 달 포함). */
export function worthFrom(range: WorthRange, lastMonth: string): string {
  return range === '1년' ? shiftMonth(lastMonth, -11) : range === '3년' ? shiftMonth(lastMonth, -35) : '0000-00';
}

/** 큰 돈을 짧게 — 7.19억 · 508만 · 9,000원. 차트 눈금·작은 칸에 쓴다. */
export function shortWon(n: number): string {
  const a = Math.abs(n);
  const sign = n < 0 ? '−' : '';
  if (a >= 1e8) return `${sign}${trim((a / 1e8).toFixed(a >= 1e10 ? 0 : a >= 1e9 ? 1 : 2))}억`;
  if (a >= 1e4) return `${sign}${Math.round(a / 1e4).toLocaleString('ko-KR')}만`;
  return `${sign}${Math.round(a).toLocaleString('ko-KR')}원`;
}
const trim = (s: string) => (s.includes('.') ? s.replace(/\.?0+$/, '') : s);
