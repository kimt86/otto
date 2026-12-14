// Google Sheets v4 — https://developers.google.com/workspace/sheets/api/reference/rest
// 범위는 drive(작업 #28) 그대로 쓴다: spreadsheets.get·values.get 은 drive·drive.readonly·spreadsheets(.readonly) 중 하나,
// values.append·values.update 는 drive·drive.file·spreadsheets 중 하나면 된다(각 메서드 문서의 Authorization scopes). 새 범위는 받지 않는다.
// 쓰기는 줄 더하기(append)와 칸 고치기(update)뿐이다. 지우기(clear)·탭/열 구조 바꾸기(batchUpdate)는 만들지 않는다.
//
// 수식 처리: 쓸 때는 늘 valueInputOption=RAW — 넣은 글이 수식·날짜·숫자로 해석되지 않는다("=1+2" 는 글자 그대로 들어간다).
// 그래도 '=' 로 시작하는 값은 받지 않는다(checkCells). RAW 로 넣은 "=…" 는 시트에선 글이지만 CSV 로 내보내 Excel 로 열면 수식이 되고,
// 메일·문서에 숨은 지시문이 IMPORTXML·HYPERLINK 같은 바깥으로 새는 수식을 넣으려 할 수 있어서다. 앞에 ' 를 붙이는 방법은 RAW 에선
// ' 까지 글로 들어가 값이 바뀌므로 쓰지 않는다. 수식이 필요하면 사용자이 직접 넣는다.
import type { GoogleApi } from "./http.ts";
import { t as tr } from "./i18n.ts";

const BASE = "https://sheets.googleapis.com/v4/spreadsheets";
const enc = encodeURIComponent;

export type Cell = string | number | boolean;

export interface TabProps {
  sheetId: number;
  title: string;
  index?: number;
  /** GRID(칸 있는 탭) · OBJECT(차트만 있는 탭) */
  sheetType?: string;
  hidden?: boolean;
  gridProperties?: { rowCount?: number; columnCount?: number };
}

export interface Spreadsheet {
  spreadsheetId: string;
  properties?: { title?: string };
  sheets?: { properties: TabProps }[];
}

export interface ValueRange {
  range?: string;
  majorDimension?: string;
  values?: Cell[][];
}

export interface UpdateResult {
  updatedRange?: string;
  updatedRows?: number;
  updatedColumns?: number;
  updatedCells?: number;
}

/** 한 번에 쓸 수 있는 양. 카드에 써질 내용을 전부 보여야 하므로 작게 둔다. */
export const LIMITS = { rows: 50, cols: 26, appendCells: 500, updateCells: 200, cellChars: 2000, totalChars: 20_000 } as const;

const META_FIELDS = "spreadsheetId,properties(title),sheets(properties(sheetId,title,index,sheetType,hidden,gridProperties(rowCount,columnCount)))";

export function getSpreadsheet(api: GoogleApi, id: string) {
  return api.get<Spreadsheet>(`${BASE}/${enc(id)}`, { query: { fields: META_FIELDS } });
}

export const tabsOf = (s: Spreadsheet): TabProps[] => (s.sheets ?? []).map((x) => x.properties).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));

/**
 * render: FORMATTED_VALUE = 화면에 보이는 값(읽기 도구), FORMULA = 수식은 수식 글로(쓰기 전후 비교·카드). FORMULA 일 때 날짜는 보이는 글로 받는다
 * (기본은 일련번호라 카드에 46000 처럼 나온다). API 는 끝쪽 빈 줄·빈 칸을 빼고 준다.
 */
export function getValues(api: GoogleApi, id: string, range: string, render: "FORMATTED_VALUE" | "FORMULA" = "FORMATTED_VALUE") {
  return api.get<ValueRange>(`${BASE}/${enc(id)}/values/${enc(range)}`, {
    query: { majorDimension: "ROWS", valueRenderOption: render, ...(render === "FORMULA" ? { dateTimeRenderOption: "FORMATTED_STRING" } : {}) },
  });
}

/**
 * range 칸부터 줄을 끼워 넣는다. INSERT_ROWS — 새 줄을 만들어 넣으므로 아래에 있던 줄은 밀려 내려가고 덮이지 않는다.
 * range 가 어느 "표"에도 속하지 않는 빈 칸이면 바로 그 칸부터 쓴다(값 가이드의 append 예: "E4 … not in any table").
 */
export function appendRows(api: GoogleApi, id: string, range: string, values: Cell[][]) {
  return api.request<{ tableRange?: string; updates?: UpdateResult }>("POST", `${BASE}/${enc(id)}/values/${enc(range)}:append`, {
    query: { valueInputOption: "RAW", insertDataOption: "INSERT_ROWS", includeValuesInResponse: false },
    json: { range, majorDimension: "ROWS", values },
  });
}

export function updateValues(api: GoogleApi, id: string, range: string, values: Cell[][]) {
  return api.request<UpdateResult>("PUT", `${BASE}/${enc(id)}/values/${enc(range)}`, {
    query: { valueInputOption: "RAW", includeValuesInResponse: false },
    json: { range, majorDimension: "ROWS", values },
  });
}

export const sheetLink = (id: string, sheetId: number) => `https://docs.google.com/spreadsheets/d/${id}/edit#gid=${sheetId}`;

/** 주소(…/spreadsheets/d/<id>/…)나 ID 처럼 생긴 글이면 ID, 아니면 null(이름으로 찾는다) */
export function spreadsheetIdOf(ref: string): string | null {
  const s = ref.trim();
  const m = /\/spreadsheets\/d\/([A-Za-z0-9_-]+)/.exec(s);
  if (m) return m[1]!;
  return /^[A-Za-z0-9_-]{25,}$/.test(s) ? s : null;
}

// ── A1 표기 ─────────────────────────────

export function colLetter(n: number): string {
  let s = "";
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
}

export function colNumber(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

/** 탭 이름은 늘 따옴표로 감싼다(공백·한글·숫자로 시작하는 이름). 안의 ' 는 '' 로. */
export const quoteTab = (title: string) => `'${title.replace(/'/g, "''")}'`;

/** 크기가 정해진 칸 상자. col·row 는 1부터. */
export interface Box {
  col: number;
  row: number;
  cols: number;
  rows: number;
}

/** "B2:C3"·"B2"·"$B$2" → 상자. 열 전체(A:A)·줄 전체(2:2)·탭 이름이 붙은 것은 받지 않는다(전·후를 칸마다 맞추려면 크기를 알아야 한다). */
export function parseBox(range: string): Box | null {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d{1,7})(?::\$?([A-Za-z]{1,3})\$?(\d{1,7}))?$/.exec(range.trim());
  if (!m) return null;
  const c1 = colNumber(m[1]!);
  const r1 = Number(m[2]);
  const c2 = m[3] ? colNumber(m[3]) : c1;
  const r2 = m[4] ? Number(m[4]) : r1;
  if (r1 < 1 || r2 < 1) return null;
  return { col: Math.min(c1, c2), row: Math.min(r1, r2), cols: Math.abs(c2 - c1) + 1, rows: Math.abs(r2 - r1) + 1 };
}

export const cellA1 = (col: number, row: number) => `${colLetter(col)}${row}`;

export function boxA1(b: Box): string {
  const tl = cellA1(b.col, b.row);
  return b.cols === 1 && b.rows === 1 ? tl : `${tl}:${cellA1(b.col + b.cols - 1, b.row + b.rows - 1)}`;
}

/** 읽기 도구의 범위: 탭 이름 없이 A1 글자만("A1:D20", "B:C", "3:10") */
export const isPlainRange = (s: string) => /^\$?[A-Za-z]{0,3}\$?\d{0,7}(:\$?[A-Za-z]{0,3}\$?\d{0,7})?$/.test(s.trim()) && /[A-Za-z0-9]/.test(s);

/** 응답 range("'매출'!B3:D40")의 왼쪽 위 칸. 열만·줄만이면 1. */
export function rangeStart(a1: string): { col: number; row: number } {
  const part = a1.slice(a1.lastIndexOf("!") + 1).split(":")[0] ?? "";
  const m = /^\$?([A-Za-z]*)\$?(\d*)$/.exec(part);
  return { col: m?.[1] ? colNumber(m[1]) : 1, row: m?.[2] ? Number(m[2]) : 1 };
}

// ── 값 ─────────────────────────────

/** 끝쪽 빈 칸을 뺀 줄(API 가 주는 모양과 같게) */
export function trimRow(row: Cell[] | undefined): Cell[] {
  const r = [...(row ?? [])];
  while (r.length && r[r.length - 1] === "") r.pop();
  return r;
}

/** 빈 칸을 "" 로 채운 rows × cols 사각형 */
export function rect(values: Cell[][] | undefined, rows: number, cols: number): Cell[][] {
  return Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => values?.[i]?.[j] ?? ""));
}

export const sameCells = (a: Cell[][], b: Cell[][]) => JSON.stringify(a) === JSON.stringify(b);

const isBlank = (c: Cell) => typeof c === "string" && c.trim() === "";

/**
 * 쓸 값 검사. 틀리면 까닭 한 줄, 괜찮으면 null.
 * - 줄·칸·전체 칸 수 상한, 한 칸 글자 수·전체 글자 수 상한, 유한한 숫자만
 * - '=' 로 시작하는 값(앞 공백 무시)은 거절 — 위 머리 주석
 * - 빈 줄은 늘 거절. emptyCell=false(칸 고치기)면 빈 칸도 거절 — 빈 값으로 바꾸는 것은 지우기다.
 */
export function checkCells(rows: Cell[][], o: { emptyCell: boolean; maxCells: number; at: (i: number, j: number) => string }): string | null {
  if (!rows.length) return "쓸 줄이 없음"; // i18n-ignore 모델 글
  if (rows.length > LIMITS.rows) return `한 번에 ${LIMITS.rows}줄까지(${rows.length}줄)`; // i18n-ignore 모델 글
  let cells = 0;
  let chars = 0;
  for (const [i, row] of rows.entries()) {
    // 칸 고치기는 아래 칸 검사가 "지우기"라고 더 정확히 알려 준다
    if (!row.length || (o.emptyCell && row.every(isBlank))) return `빈 줄은 쓰지 않음(${i + 1}번째 줄)`; // i18n-ignore 모델 글
    if (row.length > LIMITS.cols) return `한 줄에 ${LIMITS.cols}칸까지(${i + 1}번째 줄 ${row.length}칸)`; // i18n-ignore 모델 글
    cells += row.length;
    for (const [j, c] of row.entries()) {
      if (typeof c === "number" && !Number.isFinite(c)) return `숫자가 아님(${o.at(i, j)})`; // i18n-ignore 모델 글
      if (typeof c !== "string") continue;
      if (!o.emptyCell && isBlank(c)) return `빈 값으로 바꾸지 않음 — 지우기는 하지 않는다(${o.at(i, j)})`; // i18n-ignore 모델 글
      if (c.length > LIMITS.cellChars) return `한 칸에 ${LIMITS.cellChars}자까지(${o.at(i, j)} ${c.length}자)`; // i18n-ignore 모델 글
      if (c.trimStart().startsWith("=")) return `'=' 로 시작하는 값(수식)은 쓰지 않음 — 수식은 사용자이 직접 넣는다(${o.at(i, j)})`; // i18n-ignore 모델 글
      chars += c.length;
    }
  }
  if (cells > o.maxCells) return `한 번에 ${o.maxCells}칸까지(${cells}칸)`; // i18n-ignore 모델 글
  if (chars > LIMITS.totalChars) return `한 번에 ${LIMITS.totalChars}자까지(${chars}자)`; // i18n-ignore 모델 글
  return null;
}

/** 카드·읽기 결과의 칸 하나 */
export function showCell(c: Cell | undefined): string {
  if (c === undefined || c === "") return tr("connectors.sheetEmptyCell");
  if (typeof c !== "string") return String(c);
  return c.replace(/\r?\n/g, "⏎").replace(/\|/g, "¦");
}

/** 줄 번호·열 글자가 붙은 표. labels 를 주면 열 글자 옆에 헤더 이름. */
export function formatGrid(values: Cell[][], startRow: number, startCol: number, labels?: Cell[]): string {
  const width = Math.max(0, ...values.map((r) => r.length));
  const head = Array.from({ length: width }, (_, j) => {
    const label = labels?.[startCol - 1 + j];
    return label === undefined || label === "" ? colLetter(startCol + j) : `${colLetter(startCol + j)}(${showCell(label)})`;
  });
  const body = values.map((r, i) => [String(startRow + i), ...Array.from({ length: width }, (_, j) => (r[j] === undefined || r[j] === "" ? "" : showCell(r[j])))].join(" | "));
  return [[tr("connectors.sheetRowHead"), ...head].join(" | "), ...body].join("\n");
}
