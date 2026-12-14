// 기록 화면의 칸·줄 모양(U37a) — 모모 나날로그 공간은 lib store/schema.ts(시트 칸 Col·줄 Row·값 Value)를 썼다.
// OTTO 는 같은 모양을 레지스트리 칸 정의(records-api.ts FieldInfo)에서 만든다. 화면 부품(kit·col-form·record-list·doc-entry)은 이 모양만 안다.
// 바뀐 것: 줄 Row 에 시트 행 번호가 없고 id 는 DB 번호(글자로), select 칸은 값(영어 코드)과 화면 글(label) 짝, 문서 칸(doc)은 구글 문서 id 대신 마크다운 본문.
// 사진 칸(files)은 없다(사진은 rec_photos 에 따로 — U24·U39). 비밀 값(secret)은 보관함 화면(U39)이 쓸 칸 종류로만 남긴다.
import type { FieldInfo, RecordAppInfo, RecordData } from "./records-api.ts";
import { language, t } from "../i18n.ts";

export type ColKind =
  | "date" // YYYY-MM-DD
  | "text"
  | "longtext"
  | "number"
  | "duration" // 초
  | "time" // "HH:MM"
  | "select" // 고르기(값은 영어 코드, 화면은 label)
  | "list" // 여러 값(태그·사람)
  | "rating" // 1..max 정수
  | "check" // 참·거짓
  | "url"
  | "doc" // 마크다운 본문(문서 기록 화면 doc-entry.tsx 가 맡는다)
  | "ref" // 다른 기록 번호(식사 → 가계부). 입력 판에는 안 보인다
  | "secret"; // 글자 그대로(화면에서만 가린다 — 보관함 U39)

/** 고르기 값 하나 — 글자만 주면 값 = 화면 글 */
export type Opt = string | { value: string; label: string };
export const optValue = (o: Opt) => (typeof o === "string" ? o : o.value);
export const optLabel = (o: Opt) => (typeof o === "string" ? o : o.label);

export interface Col {
  key: string;
  header: string;
  kind: ColKind;
  options?: Opt[];
  /** 고르기 도움(다른 값도 받음 — 가계부 범주 등) */
  suggestions?: string[];
  unit?: string;
  /** rating 최대(기본 5) */
  max?: number;
  required?: boolean;
  /** 정수만(int) */
  int?: boolean;
  /** 입력 판·보기 판에서 빠지는 칸(값은 그대로 둔다) */
  hidden?: boolean;
  /** 비어 있을 때 새 기록에 넣을 값 */
  default?: string | number | boolean;
}

export type Value = string | number | boolean | string[] | null;
export type Values = Record<string, Value>;

export interface Row {
  /** DB 번호(글자) — 새 기록은 없음 */
  id: string;
  values: Values;
  /** 확인이 필요한 까닭(OTTO DB 는 쓸 때 검사하므로 보통 빈 목록 — 나날로그 시트 「확인 필요」 자리) */
  problems: string[];
  sourceLineId: number | null;
  createdAt: string | null;
  updatedAt: string | null;
}

const KIND: Record<FieldInfo["type"], ColKind> = {
  text: "text",
  longtext: "longtext",
  markdown: "doc",
  date: "date",
  time: "time",
  number: "number",
  int: "number",
  rating: "rating",
  bool: "check",
  select: "select",
  list: "list",
  url: "url",
  ref: "ref",
  duration: "duration",
};

/** 레지스트리 칸 하나 → 화면 칸 */
export function colOf(f: FieldInfo): Col {
  const c: Col = { key: f.key, header: f.label, kind: KIND[f.type] ?? "text" };
  if (f.options?.length) c.options = f.options.map((o) => (o.value === o.label ? o.value : { value: o.value, label: o.label }));
  if (f.suggestions?.length) c.suggestions = f.suggestions;
  if (f.unit) c.unit = f.unit;
  if (f.required) c.required = true;
  if (f.type === "int") c.int = true;
  if (f.type === "rating") c.max = 5;
  if (f.type === "ref") c.hidden = true;
  if (f.default !== undefined) c.default = f.default;
  return c;
}

export const colsOf = (app: RecordAppInfo): Col[] => app.fields.map(colOf);

/** API 줄 → 화면 줄(칸 정의에 있는 값만) */
export function rowOf(app: RecordAppInfo, d: RecordData): Row {
  const values: Values = {};
  for (const f of app.fields) {
    const v = d[f.key];
    values[f.key] = v === undefined ? null : v;
  }
  return { id: String(d.id), values, problems: [], sourceLineId: d.sourceLineId ?? null, createdAt: d.createdAt ?? null, updatedAt: d.updatedAt ?? null };
}

/** 이 기기 날짜(YYYY-MM-DD) */
export const localToday = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** 새 기록의 처음 값: 기본값 칸 + 날짜 칸(dateField)은 오늘 */
export function initialValues(app: RecordAppInfo, today = localToday()): Values {
  const v: Values = {};
  for (const f of app.fields) if (f.default !== undefined) v[f.key] = f.default;
  if (app.dateField) v[app.dateField] = today;
  return v;
}

/** 고르기 칸 값 → 화면 글(목록 밖 값은 그대로) */
export function selectLabel(c: Col, v: string): string {
  const o = c.options?.find((x) => optValue(x) === v);
  return o ? optLabel(o) : v;
}

export const fmtDuration = (sec: number | null) => {
  if (sec == null) return "";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const ss = Math.round(sec % 60);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}` : `${m}:${String(ss).padStart(2, "0")}`;
};

/** 시간 글(1:30:00 · 30:00) → 초. 비었으면 [null, null], 못 읽으면 [null, 까닭] — 나날로그 readCell(duration) 과 같은 규칙 */
export function parseDuration(header: string, text: string): [number | null, string | null] {
  const v = text.trim();
  if (!v) return [null, null];
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})$/.exec(v);
  return m ? [Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]), null] : [null, t("records.durationUnreadable", { header })];
}

/** 오류 → 글 */
export const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

const WEEK_KO = ["일", "월", "화", "수", "목", "금", "토"]; // i18n-ignore — 한국어 요일(영어는 Intl)
/** 2026년 11월 9일 월요일 · en 「Monday, November 9, 2026」 — 날짜가 아니면 null */
export const fullDay = (d: unknown) =>
  typeof d === "string" && /^\d{4}-\d\d-\d\d$/.test(d)
    ? language() === "en"
      ? new Date(`${d}T00:00:00`).toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" })
      : `${d.slice(0, 4)}년 ${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일 ${WEEK_KO[new Date(`${d}T00:00:00`).getDay()]}요일` // i18n-ignore — 한국어 날짜 글
    : null;

/** 칸 값 → 보일 글(빈 값이면 null). 비밀 값은 가린다(낡은 record-list.tsx 에서 옮김 — 화면부는 지웠다) */
export function cellText(c: Col, v: Value | undefined): string | null {
  if (v == null || v === "" || (Array.isArray(v) && !v.length)) return null;
  switch (c.kind) {
    case "date":
      return fullDay(v) ?? String(v);
    case "duration":
      return typeof v === "number" ? fmtDuration(v) : String(v);
    case "check":
      return v === true ? "✓" : null;
    case "list":
      return Array.isArray(v) ? v.join(", ") : String(v);
    case "number":
      return typeof v === "number" ? `${v.toLocaleString(language() === "en" ? "en-US" : "ko-KR")}${c.unit ? ` ${c.unit}` : ""}` : String(v);
    case "select":
      return selectLabel(c, String(v));
    case "doc":
      return t("records.cellDoc");
    case "ref":
      return t("records.cellRef", { n: String(v) });
    case "secret":
      return "••••••••";
    default:
      return String(v);
  }
}
