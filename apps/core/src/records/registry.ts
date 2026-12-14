// 기록 앱 레지스트리(U22): 앱 이름·아이콘·칸 정의. 웹(기록 탭 U37)이 화면을 그리고, 계획 셈(U26)이 셀 칸을 고르고,
// 한 줄 갈라 넣기(U28)가 모델에 칸 정의를 줄 때 쓴다. 저장소(store.ts)도 이 정의로 SQL·검사를 만든다(칸 이름은 여기 상수만 — 사용자 값은 SQL 에 섞지 않음).
//
// 칸과 분류는 나날로그 lib(모모 apps/web/src/nanalog/lib 의 ledger·diary·calendar·meal·reading·travel·memo spec)를 같은 뜻으로 옮겼다.
//  - 가계부: 나날로그는 복식(어디로·어디서 계정). OTTO 는 한 줄 = 지출·수입·이체 하나로 단순하게 —
//    지출: 범주 = 「비용」 계정(어디로), 결제 수단 = 어디서 / 수입: 범주 = 「수입」 계정(어디서), 결제 수단 = 받은 곳(어디로) /
//    이체: 범주 = 어디로, 결제 수단 = 어디서(카드값 갚기 같은 자산·부채 사이 옮김 — 지출·수입 합계에서 빠진다).
//    기본 계정 이름(식비·교통 …, 현금·은행 통장·신용카드)은 나날로그 DEFAULT_ACCOUNTS 그대로. 나날로그 「내용」 → memo, 「메모」 → note.
//  - 일기: 날짜·제목·기분·날씨·장소·사람·태그·본문(구글 문서 → body_md).
//  - 캘린더: 일정·시작일·시작 시각·종료일·종료 시각·장소·반복(매주·매달·매년)·메모.
//  - 식사: 날짜·끼니·메뉴(food)·칼로리·단백질·영양 정보(추정·실측)·장소·만족도·메모 + 가계부 줄 잇기(ledger_id). 사진은 rec_photos(U24).
//  - 독서: 제목·저자·상태(읽는 중·읽고 싶음·완독·보류·방출)·별점·시작일·완독일·링크·한줄평.
//  - 여행: 여행·시작일·종료일·태그·비고 + 장소, 본문(구글 문서 → body_md).
//  - 메모: 제목·라벨(tags)·색·고정·날짜·내용(구글 문서 → body_md).
// 나날로그 할 일 앱은 OTTO 할 일(todos)로 합쳤으므로 여기 없다(O-15).
//
// 영어판(O-51 ②-2b): 앱·칸·고를 값의 화면 이름(label)·단위(unit)는 getter 로 지금 언어 글을 읽는다(labeled·withUnit).
// 값(value)·칸 이름(key)·범주 이름처럼 DB 에 들어가거나 한국어 말과 맞춰 보는 것은 한국어·영어 코드 그대로 둔다.
import { t, tIn } from "../i18n.ts";

export type FieldType = "text" | "longtext" | "markdown" | "date" | "time" | "number" | "int" | "rating" | "bool" | "select" | "list" | "url" | "ref" | "duration";

/** JSON 칸(json)에 넣을 수 있는 칸 종류 — 낱값만(목록·글 본문·잇기는 제 칸으로) */
export const JSON_FIELD_TYPES = new Set<FieldType>(["text", "number", "int", "rating", "bool", "select", "time", "duration", "url"]);

export interface FieldOption {
  /** DB 에 들어가는 값(영어 코드 또는 나날로그 값 그대로) */
  value: string;
  /** 화면 글(나날로그 말 그대로) */
  label: string;
}

export interface FieldDef {
  /** API·화면 칸 이름(camelCase) */
  key: string;
  /** DB 칸 이름 */
  col: string;
  type: FieldType;
  label: string;
  required?: boolean;
  /** select 의 값. 비어 있지 않으면 이 값만 받는다(strict). suggestions 는 고르기 도움만(다른 값도 받음) */
  options?: FieldOption[];
  suggestions?: string[];
  /** 숫자 단위(화면용) */
  unit?: string;
  /** ref 칸이 가리키는 기록 앱 */
  ref?: string;
  /** 비어 있을 때 넣을 값(만들기 때만) */
  default?: string | number | boolean;
  /** 계획 셈(U26)이 sum 할 수 있는 칸 */
  summable?: boolean;
  /** 숫자는 0보다 커야 한다 */
  positive?: boolean;
  /**
   * 제 DB 칸 대신 JSON 칸(이 이름의 DB 칸, 예: metrics_json) 안 열쇠 col 에 넣는다(U23 운동 — 종류마다 다른 숫자 칸).
   * 낱값 종류만(JSON_FIELD_TYPES). 목록·범위·셈은 json_extract 로 같이 돈다.
   */
  json?: string;
}

export interface RecordAppDef {
  /** 앱 이름(경로 /api/records/:app) */
  app: string;
  label: string;
  /** 아이콘 이름(웹 아이콘 세트의 이름 — 모모 icons 와 같은 낱말) */
  icon: string;
  /** 저장 표. 없으면 레지스트리에만 있는 앱(영상 글처럼 다른 저장소를 씀 — U25) */
  table?: string;
  fields: FieldDef[];
  /** 날짜 범위·정렬에 쓰는 칸(key). 끝 칸이 있으면 범위가 겹치는 것을 고른다 */
  dateField?: string;
  endDateField?: string;
  /** 날마다 쓰기를 기대하는 앱 — 없으면 「기록 빈 곳」(저녁 정리) */
  daily?: boolean;
  /** 목록 제목으로 보일 칸 */
  titleField?: string;
  /** 읽을 때 덧붙이는 계산 값(예: 러닝 페이스 — U23). 칸 정의에는 없고 DB 에도 없다 */
  derive?: (row: Readonly<Record<string, unknown>>) => Record<string, string | number | boolean | null>;
  /** 계산 값의 이름(화면 안내용 — derive 가 내는 열쇠) */
  derived?: string[];
}

/** 글 묶음 열쇠(core 모음) */
export type CoreKey = Parameters<typeof t>[0];
// 자리표 없는 열쇠만 넘긴다 — 열쇠 합집합으로는 t() 의 자리표 형을 못 가려 글자 함수로 부른다.
const tr = (lang: "ko" | null, key: CoreKey): string => (lang ? (tIn as unknown as (l: string, k: string) => string)(lang, key) : (t as unknown as (k: string) => string)(key));
const labelKeys = new WeakMap<object, CoreKey>();

/**
 * o.label 을 지금 언어 글을 읽는 getter 로 단다(core 는 켠 뒤에 언어를 정하므로 모듈 머리에서 t() 를 부르지 않는다).
 * enumerable 이라 JSON(GET /api/records/apps)에 그대로 실린다.
 */
export function labeled<T extends object>(o: T, key: CoreKey): T & { label: string } {
  Object.defineProperty(o, "label", { get: () => tr(null, key), enumerable: true, configurable: true });
  labelKeys.set(o, key);
  return o as T & { label: string };
}

/** labeled 로 단 이름의 한국어 글 — 사용자가 한국어 이름(「지출」)으로 값을 고를 때 언어와 상관없이 받으려고 */
export function koLabelOf(o: object): string | undefined {
  const k = labelKeys.get(o);
  return k ? tr("ko", k) : undefined;
}

/** o.unit 을 지금 언어 글을 읽는 getter 로 단다(화면용 단위) */
export function withUnit<T extends object>(o: T, key: CoreKey): T & { unit: string } {
  Object.defineProperty(o, "unit", { get: () => tr(null, key), enumerable: true, configurable: true });
  return o as T & { unit: string };
}

const opts = (pairs: [string, CoreKey][]): FieldOption[] => pairs.map(([value, key]) => labeled({ value }, key));
/** 칸 정의 + 화면 이름 열쇠 */
export const fld = (f: Omit<FieldDef, "label">, key: CoreKey): FieldDef => labeled(f, key);

// ── 가계부 ─────────────────────────────
export const LEDGER_KINDS = opts([
  ["expense", "coreWork.recordsOptExpense"],
  ["income", "coreWork.recordsOptIncome"],
  ["transfer", "coreWork.recordsOptTransfer"],
]);
/** 나날로그 DEFAULT_ACCOUNTS 의 「비용」 계정 */
// i18n-ignore — 저장 값(범주·결제 수단 이름)이고 한국어 말 맞추기(line-parse·measure)에 쓴다
export const EXPENSE_CATEGORIES = ["식비", "교통", "주거·통신", "생활", "문화·여가", "건강", "기타 지출"];
/** 나날로그 DEFAULT_ACCOUNTS 의 「수입」 계정 */
// i18n-ignore — 저장 값(범주·결제 수단 이름)이고 한국어 말 맞추기(line-parse·measure)에 쓴다
export const INCOME_CATEGORIES = ["월급", "기타 수입"];
/** 나날로그 DEFAULT_ACCOUNTS 의 「자산」·「부채」 계정 — 결제 수단(받은 곳) */
// i18n-ignore — 저장 값(범주·결제 수단 이름)이고 한국어 말 맞추기(line-parse·measure)에 쓴다
export const PAYMENT_METHODS = ["현금", "은행 통장", "신용카드"];

// ── 일기(나날로그 diary MOODS·WEATHERS 그대로) ─────────────────────────────
export const MOODS = ["🥰", "😊", "🙂", "😌", "😐", "😔", "😢", "😣", "😡", "😴", "🤩", "🤔"];
export const WEATHERS = ["☀️", "⛅", "☁️", "🌧️", "⛈️", "🌨️", "🌫️", "🌈"];

// ── 캘린더 ─────────────────────────────
export const REPEATS = opts([
  ["weekly", "coreWork.recordsOptWeekly"],
  ["monthly", "coreWork.recordsOptMonthly"],
  ["yearly", "coreWork.recordsOptYearly"],
]);

// ── 식사 ─────────────────────────────
export const MEAL_SLOTS = opts([
  ["breakfast", "coreWork.recordsOptBreakfast"],
  ["lunch", "coreWork.recordsOptLunch"],
  ["dinner", "coreWork.recordsOptDinner"],
  ["snack", "coreWork.recordsOptSnack"],
]);
export const NUTRI = opts([
  ["estimated", "coreWork.recordsOptEstimated"],
  ["measured", "coreWork.recordsOptMeasured"],
]);

// ── 독서 ─────────────────────────────
export const READING_STATUSES = opts([
  ["reading", "coreWork.recordsOptReading"],
  ["want", "coreWork.recordsOptWant"],
  ["done", "coreWork.recordsOptDone"],
  ["paused", "coreWork.recordsOptPaused"],
  ["dropped", "coreWork.recordsOptDropped"],
]);

// ── 메모(나날로그 COLORS 순서 그대로, 「기본」은 NULL) ─────────────────────────────
export const MEMO_COLORS = opts([
  ["yellow", "coreWork.recordsOptYellow"],
  ["green", "coreWork.recordsOptGreen"],
  ["blue", "coreWork.recordsOptBlue"],
  ["purple", "coreWork.recordsOptPurple"],
  ["red", "coreWork.recordsOptRed"],
  ["gray", "coreWork.recordsOptGray"],
]);

export const CORE_APPS: RecordAppDef[] = [
  labeled({
    app: "ledger",
    icon: "wallet",
    table: "rec_ledger",
    dateField: "date",
    daily: true,
    titleField: "memo",
    fields: [
      fld({ key: "date", col: "date", type: "date", required: true }, "coreWork.recordsFDate"),
      fld({ key: "kind", col: "kind", type: "select", required: true, options: LEDGER_KINDS, default: "expense" }, "coreWork.recordsFKind"),
      withUnit(fld({ key: "amount", col: "amount", type: "number", required: true, summable: true, positive: true }, "coreWork.recordsFAmount"), "coreWork.recordsUnitWon"),
      fld({ key: "currency", col: "currency", type: "text", default: "KRW" }, "coreWork.recordsFCurrency"),
      fld({ key: "category", col: "category", type: "text", suggestions: [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES] }, "coreWork.recordsFCategory"),
      fld({ key: "method", col: "method", type: "text", suggestions: PAYMENT_METHODS }, "coreWork.recordsFMethod"),
      fld({ key: "memo", col: "memo", type: "text" }, "coreWork.recordsFLedgerMemo"),
      fld({ key: "note", col: "note", type: "longtext" }, "coreWork.recordsFNote"),
    ],
  }, "coreWork.recordsAppLedger"),
  labeled({
    app: "diary",
    icon: "book-open",
    table: "rec_diary",
    dateField: "date",
    daily: true,
    titleField: "title",
    fields: [
      fld({ key: "date", col: "date", type: "date", required: true }, "coreWork.recordsFDate"),
      fld({ key: "title", col: "title", type: "text" }, "coreWork.recordsFTitle"),
      fld({ key: "mood", col: "mood", type: "select", options: MOODS.map((m) => ({ value: m, label: m })) }, "coreWork.recordsFMood"),
      fld({ key: "weather", col: "weather", type: "select", options: WEATHERS.map((w) => ({ value: w, label: w })) }, "coreWork.recordsFWeather"),
      fld({ key: "place", col: "place", type: "text" }, "coreWork.recordsFPlace"),
      fld({ key: "people", col: "people", type: "list" }, "coreWork.recordsFPeople"),
      fld({ key: "tags", col: "tags", type: "list" }, "coreWork.recordsFTags"),
      fld({ key: "bodyMd", col: "body_md", type: "markdown" }, "coreWork.recordsFBody"),
    ],
  }, "coreWork.recordsAppDiary"),
  labeled({
    app: "calendar",
    icon: "calendar",
    table: "rec_calendar",
    dateField: "date",
    endDateField: "endDate",
    titleField: "title",
    fields: [
      fld({ key: "title", col: "title", type: "text", required: true }, "coreWork.recordsFEvent"),
      fld({ key: "date", col: "date", type: "date", required: true }, "coreWork.recordsFStartDate"),
      fld({ key: "startTime", col: "start_time", type: "time" }, "coreWork.recordsFStartTime"),
      fld({ key: "endDate", col: "end_date", type: "date" }, "coreWork.recordsFEndDate"),
      fld({ key: "endTime", col: "end_time", type: "time" }, "coreWork.recordsFEndTime"),
      fld({ key: "place", col: "place", type: "text" }, "coreWork.recordsFPlace"),
      fld({ key: "repeat", col: "repeat", type: "select", options: REPEATS }, "coreWork.recordsFRepeat"),
      fld({ key: "note", col: "note", type: "longtext" }, "coreWork.recordsFNote"),
    ],
  }, "coreWork.recordsAppCalendar"),
  labeled({
    app: "meal",
    icon: "utensils",
    table: "rec_meal",
    dateField: "date",
    titleField: "food",
    fields: [
      fld({ key: "date", col: "date", type: "date", required: true }, "coreWork.recordsFDate"),
      fld({ key: "slot", col: "slot", type: "select", options: MEAL_SLOTS }, "coreWork.recordsFSlot"),
      fld({ key: "food", col: "food", type: "text" }, "coreWork.recordsFFood"),
      fld({ key: "kcal", col: "kcal", type: "number", unit: "kcal", summable: true }, "coreWork.recordsFKcal"),
      fld({ key: "proteinG", col: "protein_g", type: "number", unit: "g", summable: true }, "coreWork.recordsFProtein"),
      fld({ key: "nutri", col: "nutri", type: "select", options: NUTRI }, "coreWork.recordsFNutri"),
      fld({ key: "place", col: "place", type: "text" }, "coreWork.recordsFPlace"),
      fld({ key: "rating", col: "rating", type: "rating" }, "coreWork.recordsFSatisfaction"),
      fld({ key: "note", col: "note", type: "longtext" }, "coreWork.recordsFNote"),
      fld({ key: "ledgerId", col: "ledger_id", type: "ref", ref: "ledger" }, "coreWork.recordsAppLedger"),
    ],
  }, "coreWork.recordsAppMeal"),
  labeled({
    app: "reading",
    icon: "book",
    table: "rec_reading",
    dateField: "started",
    titleField: "title",
    fields: [
      fld({ key: "title", col: "title", type: "text", required: true }, "coreWork.recordsFTitle"),
      fld({ key: "author", col: "author", type: "text" }, "coreWork.recordsFAuthor"),
      fld({ key: "status", col: "status", type: "select", options: READING_STATUSES }, "coreWork.recordsFStatus"),
      fld({ key: "rating", col: "rating", type: "rating" }, "coreWork.recordsFStars"),
      fld({ key: "started", col: "started", type: "date" }, "coreWork.recordsFStartDate"),
      fld({ key: "finished", col: "finished", type: "date" }, "coreWork.recordsFFinished"),
      fld({ key: "link", col: "link", type: "url" }, "coreWork.recordsFLink"),
      fld({ key: "note", col: "note", type: "longtext" }, "coreWork.recordsFReview"),
    ],
  }, "coreWork.recordsAppReading"),
  labeled({
    app: "travel",
    icon: "plane",
    table: "rec_travel",
    dateField: "startDate",
    endDateField: "endDate",
    titleField: "title",
    fields: [
      fld({ key: "title", col: "title", type: "text", required: true }, "coreWork.recordsFTrip"),
      fld({ key: "startDate", col: "start_date", type: "date", required: true }, "coreWork.recordsFStartDate"),
      fld({ key: "endDate", col: "end_date", type: "date" }, "coreWork.recordsFEndDate"),
      fld({ key: "place", col: "place", type: "text" }, "coreWork.recordsFPlace"),
      fld({ key: "tags", col: "tags", type: "list" }, "coreWork.recordsFTags"),
      fld({ key: "note", col: "note", type: "text" }, "coreWork.recordsFRemarks"),
      fld({ key: "bodyMd", col: "body_md", type: "markdown" }, "coreWork.recordsFBody"),
    ],
  }, "coreWork.recordsAppTravel"),
  labeled({
    app: "memo",
    icon: "sticky-note",
    table: "rec_memo",
    dateField: "date",
    titleField: "title",
    fields: [
      fld({ key: "title", col: "title", type: "text" }, "coreWork.recordsFTitle"),
      fld({ key: "tags", col: "tags", type: "list" }, "coreWork.recordsFLabels"),
      fld({ key: "color", col: "color", type: "select", options: MEMO_COLORS }, "coreWork.recordsFColor"),
      fld({ key: "pinned", col: "pinned", type: "bool", default: false }, "coreWork.recordsFPinned"),
      fld({ key: "date", col: "date", type: "date" }, "coreWork.recordsFDate"),
      fld({ key: "bodyMd", col: "body_md", type: "markdown" }, "coreWork.recordsFMemoBody"),
    ],
  }, "coreWork.recordsAppMemo"),
];

/** 웹·계획 셈·갈라 넣기가 읽는 레지스트리. 뒤 단위(U23 운동, U24, U25 영상 글)가 register 로 더한다(직접 만드는 앱은 custom.ts — 정의가 DB 에 있어 따로) */
export class RecordRegistry {
  private readonly apps = new Map<string, RecordAppDef>();

  constructor(defs: RecordAppDef[] = CORE_APPS) {
    for (const d of defs) this.register(d);
  }

  register(def: RecordAppDef): void {
    // i18n-ignore — 개발자 오류(앱 정의 검사, 켤 때만)
    if (!/^[a-z][a-z0-9-]*$/.test(def.app)) throw new Error(`기록 앱 이름이 잘못됨: ${def.app}`);
    // i18n-ignore — 개발자 오류(앱 정의 검사, 켤 때만)
    if (RESERVED.has(def.app)) throw new Error(`기록 앱 이름이 경로와 겹침: ${def.app}`);
    // i18n-ignore — 개발자 오류(앱 정의 검사, 켤 때만)
    if (this.apps.has(def.app)) throw new Error(`기록 앱 중복: ${def.app}`);
    const keys = new Set<string>();
    for (const f of def.fields) {
      // i18n-ignore — 개발자 오류(앱 정의 검사, 켤 때만)
      if (!/^[a-z][a-zA-Z0-9]*$/.test(f.key) || !/^[a-z][a-z0-9_]*$/.test(f.col)) throw new Error(`칸 이름이 잘못됨: ${def.app}.${f.key}`);
      // i18n-ignore — 개발자 오류(앱 정의 검사, 켤 때만)
      if (f.json !== undefined && (!/^[a-z][a-z0-9_]*$/.test(f.json) || !JSON_FIELD_TYPES.has(f.type))) throw new Error(`JSON 칸이 잘못됨: ${def.app}.${f.key}`);
      // i18n-ignore — 개발자 오류(앱 정의 검사, 켤 때만)
      if (keys.has(f.key) || COMMON_KEYS.has(f.key)) throw new Error(`칸 이름 중복: ${def.app}.${f.key}`);
      keys.add(f.key);
    }
    // i18n-ignore — 개발자 오류(앱 정의 검사, 켤 때만)
    for (const k of [def.dateField, def.endDateField, def.titleField]) if (k && !keys.has(k)) throw new Error(`없는 칸: ${def.app}.${k}`);
    // i18n-ignore — 개발자 오류(앱 정의 검사, 켤 때만)
    for (const k of [def.dateField, def.endDateField]) if (k && def.fields.find((f) => f.key === k)?.json) throw new Error(`날짜 칸은 JSON 칸이 될 수 없음: ${def.app}.${k}`);
    this.apps.set(def.app, def);
  }

  get(app: string): RecordAppDef | undefined {
    return this.apps.get(app);
  }

  list(): RecordAppDef[] {
    return [...this.apps.values()];
  }
}

/** 모든 기록이 함께 갖는 칸(레지스트리 칸 정의에는 넣지 않음) */
export const COMMON_KEYS = new Set(["id", "sourceLineId", "extId", "createdAt", "updatedAt"]);
/** /api/records/ 아래 앱 이름으로 쓸 수 없는 낱말(다른 경로) */
export const RESERVED = new Set(["apps", "gaps", "line", "lines", "summary"]);
