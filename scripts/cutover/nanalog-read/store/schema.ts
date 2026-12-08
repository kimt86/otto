// OTTO U47: 모모 apps/web/src/nanalog/lib/store/schema.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
// 앱 시트의 모양 — 순수 함수(구글 호출 없음). 앱 하나 = 사용자 드라이브의 스프레드시트 하나, 그 안의 탭 하나 = 기록 하나.
// 탭의 열은 앱이 정한 고정 구조이고(사람이 읽는 순서), 맨 오른쪽 `ID` 열이 줄을 찾는 열쇠다(정렬해도 따라간다).
// 사람이 시트를 직접 고쳐도 되므로, 읽을 때는 못 읽는 칸을 버리지 않고 `problems` 로 알린다.

import { isIsoDate, isoToSerial, serialToIso } from '../ledger/ledger.ts';

export type ColKind =
  | 'date' // 시트 날짜(일련번호) ↔ YYYY-MM-DD
  | 'text'
  | 'longtext'
  | 'number'
  | 'duration' // 시트 시간(하루의 분수, [h]:mm:ss) ↔ 초
  | 'time' // 하루 중 시각(하루의 분수, hh:mm) ↔ "HH:MM"
  | 'select' // 드롭다운(목록 밖 값도 받는다 — 사람이 시트에서 새 값을 적을 수 있다)
  | 'list' // 쉼표로 나눈 여러 값(태그·사람)
  | 'rating' // 0..max 정수
  | 'check' // 체크박스
  | 'url'
  | 'doc' // 구글 문서 링크 — 본문
  | 'files' // 드라이브 파일 링크 여러 개(줄바꿈으로 나눔) — 사진
  | 'secret'; // 글자 그대로(화면에서만 가린다)

export interface Col {
  key: string;
  header: string;
  kind: ColKind;
  options?: string[];
  unit?: string;
  max?: number; // rating
  width?: number; // 시트 열 너비(px)
  required?: boolean;
  /** 만든 앱에서 지운 칸 — 시트엔 남고(열 순서를 지킨다) 화면·AI 에서만 빠진다. */
  hidden?: boolean;
}

export interface TabSpec {
  sheetId: number; // 시트 안 탭 id — 첫 탭은 0(새 시트의 첫 탭), 나머지는 만들 때 정한다. 이름이 바뀌어도 이걸로 찾는다
  title: string;
  cols: Col[];
  /**
   * 읽고 쓸 때마다 ID 머리글이 제자리(맨 오른쪽 = cols.length 번째)인지 본다 — 만든 앱처럼 칸이 늘어 ID 열이 옮겨 갈 수 있는 탭.
   * 다른 기기가 옛 정의서로 쓰면 새 칸 자리에 ID 를 적게 되므로, 어긋나면 쓰지 않는다(store/table.ts).
   */
  idCheck?: boolean;
}

export interface FileSpec {
  /** 드라이브 파일 표시(appProperties.nanalog) — 기기가 바뀌어도 이걸로 찾는다. */
  prop: string;
  name: string;
  app: string; // _설정 탭에 적는 앱 이름
  version: number;
  tabs: TabSpec[];
  /** 이 기기에 받아 두지 않는다(비밀 보관함) — 열 때마다 구글에서 읽는다. */
  secret?: boolean;
}

export type Value = string | number | boolean | string[] | null;
export type Values = Record<string, Value>;

export interface Row {
  row: number; // 시트의 실제 행(1 = 머리글). 쓰기 직전엔 ID 로 다시 찾는다.
  id: string;
  values: Values;
  problems: string[];
}

export const SETTINGS_SHEET_ID = 999;
export const SETTINGS_SHEET = '_설정';
export const ID_HEADER = 'ID';

export const headersOf = (tab: TabSpec) => [...tab.cols.map((c) => c.header), ID_HEADER];
/** 0 → A, 26 → AA */
export const colLetter = (i: number): string =>
  (i >= 26 ? colLetter(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
export const lastLetter = (tab: TabSpec) => colLetter(tab.cols.length);
export const rangeOf = (tab: TabSpec, from = 2) => `'${tab.title}'!A${from}:${lastLetter(tab)}`;

export const docUrl = (id: string) => `https://docs.google.com/document/d/${id}/edit`;
export const fileUrl = (id: string) => `https://drive.google.com/file/d/${id}/view`;
export const docIdOf = (s: string): string | null => /\/document\/d\/([\w-]{20,})/.exec(s)?.[1] ?? null;
export const fileIdOf = (s: string): string | null =>
  /\/file\/d\/([\w-]{20,})/.exec(s)?.[1] ?? /[?&]id=([\w-]{20,})/.exec(s)?.[1] ?? null;

type Cell = string | number | boolean | null | undefined;
const str = (v: Cell) => String(v ?? '').trim();
export const splitList = (v: Cell) =>
  String(v ?? '')
    .split(/[,，、]/)
    .map((s) => s.trim())
    .filter(Boolean);

/** "9:5" · "09:05" · "9시 5분" · "오후 3:30" → "HH:MM". 못 읽으면 null. */
export function normalizeTime(s: string): string | null {
  const m = /^(오전|오후|AM|PM)?\s*(\d{1,2})\s*(?::|시)\s*(\d{1,2})?\s*분?\s*(AM|PM)?$/i.exec(s.trim());
  if (!m) return null;
  let h = +m[2];
  const min = m[3] ? +m[3] : 0;
  const pm = /^(오후|PM)$/i.test(m[1] ?? m[4] ?? '');
  const am = /^(오전|AM)$/i.test(m[1] ?? m[4] ?? '');
  if (pm && h < 12) h += 12;
  if (am && h === 12) h = 0;
  return h < 24 && min < 60 ? `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}` : null;
}

/** 칸 하나 읽기. 못 읽으면 [null, 이유]. */
export function readCell(col: Col, raw: Cell): [Value, string | null] {
  const empty = raw === '' || raw == null;
  switch (col.kind) {
    case 'date': {
      if (empty) return [null, null];
      if (typeof raw === 'number') return [serialToIso(raw), null];
      const s = str(raw);
      return isIsoDate(s) ? [s, null] : [null, `${col.header}: 날짜를 읽을 수 없어요`];
    }
    case 'number':
    case 'rating': {
      if (empty) return [null, null];
      const n = typeof raw === 'number' ? raw : Number(str(raw).replace(/,/g, ''));
      return Number.isFinite(n) ? [n, null] : [null, `${col.header}: 숫자가 아니에요`];
    }
    case 'duration': {
      if (empty) return [null, null];
      if (typeof raw === 'number') return [Math.round(raw * 86400), null];
      const m = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})$/.exec(str(raw));
      return m ? [+(m[1] ?? 0) * 3600 + +m[2] * 60 + +m[3], null] : [null, `${col.header}: 시간(시:분:초)을 읽을 수 없어요`];
    }
    case 'time': {
      if (empty) return [null, null];
      if (typeof raw === 'number') {
        const min = Math.round((raw % 1) * 1440) % 1440;
        return [`${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`, null];
      }
      const t = normalizeTime(str(raw));
      return t ? [t, null] : [null, `${col.header}: 시각(시:분)을 읽을 수 없어요`];
    }
    case 'check':
      return [raw === true || str(raw).toUpperCase() === 'TRUE', null];
    case 'list':
      return [splitList(raw), null];
    case 'doc': {
      if (empty) return [null, null];
      const id = docIdOf(str(raw));
      return id ? [id, null] : [null, `${col.header}: 구글 문서 링크가 아니에요`];
    }
    case 'files': {
      const parts = String(raw ?? '')
        .split(/\s+/)
        .filter(Boolean);
      const ids = parts.map(fileIdOf);
      return [ids.filter((x): x is string => !!x), ids.some((x) => !x) ? `${col.header}: 드라이브 링크가 아닌 글자가 있어요` : null];
    }
    default:
      return [empty ? '' : String(raw ?? '').replace(/\s+$/, ''), null];
  }
}

export function parseRows(tab: TabSpec, rows: Cell[][]): Row[] {
  const out: Row[] = [];
  const seen = new Map<string, number>();
  rows.forEach((r, i) => {
    // 체크 안 한 체크박스(FALSE)만 있는 줄도 빈 줄이다(체크박스 칸은 값이 없어도 FALSE 로 읽힌다).
    if (!r || r.every((c) => c === '' || c == null || c === false)) return;
    const values: Values = {};
    const problems: string[] = [];
    tab.cols.forEach((c, j) => {
      const [v, p] = readCell(c, r[j]);
      values[c.key] = v;
      if (p) problems.push(p);
      if (c.required && !c.hidden && (v == null || v === '')) problems.push(`${c.header}이(가) 비었어요`);
    });
    const id = str(r[tab.cols.length]);
    if (!id) problems.push('ID 가 없어요(시트에서 직접 넣은 줄)');
    else seen.set(id, (seen.get(id) ?? 0) + 1);
    out.push({ row: i + 2, id, values, problems });
  });
  for (const x of out) if (x.id && (seen.get(x.id) ?? 0) > 1) x.problems.push('ID 가 다른 줄과 겹쳐요');
  return out;
}

/**
 * 다시 읽은 줄들에서 안 바뀐 줄은 앞의 것을 그대로 쓴다(같은 객체) — 받아 둔 것을 먼저 그리고 새로 받아 바꿀 때,
 * 안 바뀐 기록의 화면(열어 둔 본문 등)이 다시 받거나 처음으로 돌아가지 않게. 하나도 안 바뀌었으면 앞의 배열 그대로.
 */
export function keepSame(prev: Row[] | undefined, next: Row[]): Row[] {
  if (!prev?.length) return next;
  const key = (r: Row) => r.id || `#${r.row}`;
  const sig = (r: Row) => JSON.stringify([r.row, r.values, r.problems]);
  const old = new Map(prev.map((r) => [key(r), r]));
  let same = prev.length === next.length;
  const out = next.map((r, i) => {
    const o = old.get(key(r));
    const hit = o && sig(o) === sig(r) ? o : r;
    if (hit !== prev[i]) same = false;
    return hit;
  });
  return same ? prev : out;
}

// ---------- 쓰기: 칸 → 시트 CellData ----------
// 글자는 stringValue 라 수식이 되지 않는다(사람이 적은 '=…' 가 시트에서 실행되지 않게).

type CellData = { userEnteredValue?: object; userEnteredFormat?: object; dataValidation?: object };
const s = (v: string): CellData => ({ userEnteredValue: { stringValue: v } });
const blank: CellData = { userEnteredValue: { stringValue: '' } };

// 체크박스·드롭다운은 칸마다 건다 — 열 전체에 체크박스를 걸면 빈 1000줄이 FALSE 로 읽혀 새 줄이 그 밑에 붙는다(실측 2026-10-18).
const validation = (col: Col): object | undefined =>
  col.kind === 'check'
    ? { condition: { type: 'BOOLEAN' }, showCustomUi: true }
    : col.kind === 'select' && col.options?.length
      ? { condition: { type: 'ONE_OF_LIST', values: col.options.map((v) => ({ userEnteredValue: v })) }, strict: false, showCustomUi: true }
      : undefined;

export function writeCell(col: Col, v: Value): CellData {
  const rule = validation(col);
  const cell = valueCell(col, v);
  return rule ? { ...cell, dataValidation: rule } : cell;
}

function valueCell(col: Col, v: Value): CellData {
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return col.kind === 'check' ? { userEnteredValue: { boolValue: false } } : blank;
  switch (col.kind) {
    case 'date':
      return { userEnteredValue: { numberValue: isoToSerial(String(v)) } };
    case 'number':
    case 'rating':
      return { userEnteredValue: { numberValue: Number(v) } };
    case 'duration':
      return { userEnteredValue: { numberValue: Number(v) / 86400 } };
    case 'time': {
      const [h, m] = String(v).split(':').map(Number);
      return { userEnteredValue: { numberValue: (h * 60 + m) / 1440 } };
    }
    case 'check':
      return { userEnteredValue: { boolValue: !!v } };
    case 'list':
      return s((v as string[]).join(', '));
    case 'doc':
      return { ...s(docUrl(String(v))), userEnteredFormat: { textFormat: { link: { uri: docUrl(String(v)) } } } };
    case 'files':
      return s((v as string[]).map(fileUrl).join('\n'));
    default:
      return s(String(v));
  }
}

export const ROW_FIELDS = 'userEnteredValue,userEnteredFormat.textFormat.link,dataValidation';

export const rowData = (tab: TabSpec, values: Values, id: string) => ({
  values: [...tab.cols.map((c) => writeCell(c, values[c.key] ?? null)), s(id)],
});

// ---------- ID 열 자리(idCheck 탭) ----------

export const headRange = (t: TabSpec) => `'${t.title}'!1:1`;
/**
 * 탭들을 한 번에 읽는 범위 — 탭마다 2행부터, 그 뒤에 idCheck 탭의 머리글 줄. (2026-10-30: `tabs.map(rangeOf)` 로 썼다가
 * map 의 번호가 rangeOf 의 시작 행으로 들어가 모든 앱의 읽기가 어긋났다 — 이 함수와 시험으로 막는다.)
 */
export const readRanges = (tabs: TabSpec[]) => [...tabs.map((t) => rangeOf(t)), ...tabs.filter((t) => t.idCheck).map(headRange)];

/** 머리글 줄에서 ID 열의 자리(0부터, 없으면 -1). 맨 오른쪽 것을 본다. */
export const idAtOf = (header: Cell[] | undefined) => (header ?? []).map((c) => str(c)).lastIndexOf(ID_HEADER);

/**
 * 시트의 ID 자리와 탭의 칸 수를 맞댄다 — ok: 맞다 · insert: 정의서에 칸이 늘었는데 시트가 아직이다(ID 앞에 n 칸을 끼우면 맞는다) ·
 * stale: 시트가 이 정의서보다 새것이다(다른 기기가 칸을 더했다 — 정의서를 다시 받아야 한다) · missing: ID 머리글이 없다.
 */
export function columnPlan(idAt: number, cols: number): { ok: true } | { insert: number } | { stale: true } | { missing: true } {
  if (idAt === cols) return { ok: true };
  if (idAt < 0) return { missing: true };
  return idAt < cols ? { insert: cols - idAt } : { stale: true };
}

// ---------- 지우기 ----------

/**
 * 지울 줄 번호 — 쓰기 직전에 읽은 ID 열(2행부터)에서 찾는다. 앱이 들고 있던 줄 번호는 믿지 않는다(사람이 정렬·끼워 넣었을 수 있다).
 * 아래 줄부터 돌려준다(위 줄을 먼저 지우면 아래 번호가 밀린다). 없는 ID 는 이미 지워진 것(두 번 누름·다른 기기)이라 건너뛰고,
 * ID 가 여러 줄에 있으면 어느 줄인지 몰라 아무것도 지우지 않는다.
 */
export function planRowDeletes(idCells: Cell[], ids: string[]): { rows: number[]; missing: string[] } {
  const want = new Set(ids.map((x) => x.trim()).filter(Boolean));
  const at = new Map<string, number[]>();
  idCells.forEach((c, i) => {
    const k = str(c);
    if (want.has(k)) at.set(k, [...(at.get(k) ?? []), i + 2]);
  });
  if ([...at.values()].some((r) => r.length > 1)) throw new Error(`같은 ${ID_HEADER} 가 여러 줄에 있어요 — 시트에서 겹친 줄을 정리해 주세요.`);
  return { rows: [...at.values()].map((r) => r[0]).sort((a, b) => b - a), missing: [...want].filter((k) => !at.has(k)) };
}

// ---------- 보이기 ----------

export const fmtDuration = (sec: number | null) => {
  if (sec == null) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const ss = Math.round(sec % 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${m}:${String(ss).padStart(2, '0')}`;
};
