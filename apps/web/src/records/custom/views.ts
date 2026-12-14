// 직접 만드는 앱 보기(views)의 셈(G1-4·G2-2 — 모모 nanalog/lib/custom/aggregate.ts 의 기간·모으기·나누기·묶기·잔디 셈, spec.ts 의 보기 모양,
// custom/custom-app.tsx 의 checklistOrder·boardLanes·cardsOrder 를 옮김).
// 정의 검사는 core checkCustomSpec 그대로(views 는 모르는 열쇠로 그대로 둔다) — 그래서 화면은 views 를 너그럽게 읽는다:
// 그릴 수 있는 보기만 골라내고(모르는 종류·칸이 없는 보기·날짜 칸이 없는 막대는 조용히 뺀다) 나머지는 그대로 둔다. 앞에서 6개(모모 LIMITS.views)까지.
// 읽는 보기(open-items G1-4·G2-2):
//   막대·선 — 모모 그대로 {type:"chart", chart?:"bar"|"line", per:"day"|"week"|"month", value:Measure, goal?, by?, title?} (정의에 date 칸이 있어야)
//   도넛   — OTTO 가 더함 {type:"chart", chart:"donut", by:<칸>, value?:Measure(기본 줄 수), title?} · {type:"donut", …} 도 같은 뜻.
//            by 칸 값마다 몫(%). 날짜 칸이 없어도 된다(전체 줄로).
//   목록   — {type:"list", group?:"day"|"week"|"month"|"none", total?:Measure, title?} (날짜 칸이 없으면 묶지 않음)
//   통계   — {type:"stats", per, items:[{label, col?, op, where?}…1~6], by?, title?} (date 칸이 있어야)
//   잔디   — {type:"habit", weeks?:4~26(기본 12), where?, title?} (date 칸이 있어야)
//   체크리스트 — {type:"checklist", check:<check 칸>, title?} · 칸반 — {type:"board", by:<select 칸>, title?} · 카드 — {type:"cards", photo?, title?}
//            (OTTO 직접 만드는 앱에는 사진 칸이 없어 photo 는 읽기만 하고 그리지 않는다)
// 줄은 화면 줄(model.ts Row — values 는 정의 칸 key) 그대로 받는다. 시트 줄 번호 대신 줄 id(늘어나는 번호)를 넣은 차례로 쓴다.
import type { CustomColDef, CustomSpecInfo } from "../extra-api.ts";
import { fmtDuration, type Row, type Value } from "../model.ts";
import { language, t } from "../../i18n.ts";

export const OPS = ["sum", "avg", "count", "min", "max", "last"] as const;
export const PERS = ["day", "week", "month"] as const;
export const GROUPS = ["day", "week", "month", "none"] as const;
export type Op = (typeof OPS)[number];
export type Per = (typeof PERS)[number];
export type Group = (typeof GROUPS)[number];

/** 모으기 하나 — 칸(count 는 없어도 된다)·방법·거르기(칸 값 하나). 모모 Measure 그대로 */
export interface Measure {
  col?: string;
  op: Op;
  where?: { col: string; is: string | boolean };
}

export type ChartView =
  | { kind: "bar" | "line"; title?: string; per: Per; value: Measure; goal?: number; by?: string }
  | { kind: "donut"; title?: string; by: string; value: Measure };

/** 목록 밖에 그리는 보기 — 요약 칸(통계·잔디)과 몸 보기(목록·체크리스트·칸반·카드) */
export type StatItem = Measure & { label: string };
export type StatsView = { kind: "stats"; title?: string; per: Per; items: StatItem[]; by?: string };
export type HabitView = { kind: "habit"; title?: string; weeks: number; where?: Measure["where"] };
export type ListView = { kind: "list"; title?: string; group: Group; total?: Measure };
export type ChecklistView = { kind: "checklist"; title?: string; check: string };
export type BoardView = { kind: "board"; title?: string; by: string };
export type CardsView = { kind: "cards"; title?: string; photo?: string };
export type CustomView = ChartView | StatsView | HabitView | ListView | ChecklistView | BoardView | CardsView;
/** 목록 위 카드 칸에 그리는 보기(그림·통계·잔디) */
export type TopView = ChartView | StatsView | HabitView;
/** 목록 자리를 바꿔 그리는 보기(목록·체크리스트·칸반·카드) */
export type BodyView = ListView | ChecklistView | BoardView | CardsView;
const BODY_KINDS = new Set<CustomView["kind"]>(["list", "checklist", "board", "cards"]);
export const isBodyView = (v: CustomView): v is BodyView => BODY_KINDS.has(v.kind);
const isChartView = (v: CustomView): v is ChartView => v.kind === "bar" || v.kind === "line" || v.kind === "donut";

/** 모모 LIMITS.views — 한 앱 보기는 6개까지 */
export const MAX_VIEWS = 6;
/** 기간마다 몇 개를 그리나(모모 SPAN) */
export const SPAN: Record<Per, number> = { day: 14, week: 12, month: 12 };
/** 나눠 볼 수 있는 칸 — 값이 몇 개로 정해지거나 짧은 칸 */
const SPLIT_KINDS = new Set(["select", "check", "list", "rating", "text"]);
/** 숫자로 모을 수 있는 칸 */
const NUM_KINDS = new Set(["number", "duration", "rating"]);

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

function measureOf(raw: unknown, cols: CustomColDef[]): Measure | null {
  if (!isObj(raw)) return null;
  const op = raw.op as Op;
  if (!OPS.includes(op)) return null;
  const col = text(raw.col);
  const c = col ? cols.find((x) => x.key === col) : undefined;
  if (col && !c) return null;
  if (op !== "count" && (!c || (op !== "last" && !NUM_KINDS.has(c.kind)))) return null;
  const m: Measure = { op, ...(col ? { col } : {}) };
  if (isObj(raw.where)) {
    const wc = text(raw.where.col);
    const is = raw.where.is;
    if (!cols.some((x) => x.key === wc) || (typeof is !== "string" && typeof is !== "boolean")) return null;
    m.where = { col: wc, is };
  }
  return m;
}

/** 정의 칸 하나 — key 가 있고 종류가 맞으면 그 칸 */
const colOf = (cols: CustomColDef[], key: unknown, kinds?: Set<string>) => {
  const k = text(key);
  const c = k ? cols.find((x) => x.key === k) : undefined;
  return c && (!kinds || kinds.has(c.kind)) ? c : undefined;
};
const WHERE_KINDS = new Set(["select", "check"]);

/** 보기 하나 읽기 — 못 그리면 null(조용히 뺀다) */
function viewOf(v: Record<string, unknown>, cols: CustomColDef[], dateCol: string): CustomView | null {
  const title = text(v.title) || undefined;
  const t = { ...(title ? { title } : {}) };
  const donut = v.type === "donut" || (v.type === "chart" && v.chart === "donut");
  if (donut) {
    const by = text(v.by);
    if (!colOf(cols, by, SPLIT_KINDS)) return null;
    const value = v.value == null ? { op: "count" as const } : measureOf(v.value, cols);
    if (!value || value.op === "last") return null;
    return { kind: "donut", by, value, ...t };
  }
  switch (v.type) {
    case "chart": {
      if (!dateCol) return null;
      const kind = v.chart ?? "bar";
      if (kind !== "bar" && kind !== "line") return null;
      const per = v.per as Per;
      if (!PERS.includes(per)) return null;
      const value = measureOf(v.value, cols);
      if (!value) return null;
      const by = text(v.by);
      if (by && !colOf(cols, by, SPLIT_KINDS)) return null;
      return { kind, per, value, ...(typeof v.goal === "number" && Number.isFinite(v.goal) ? { goal: v.goal } : {}), ...(by ? { by } : {}), ...t };
    }
    case "stats": {
      if (!dateCol) return null;
      const per = v.per as Per;
      if (!PERS.includes(per) || !Array.isArray(v.items)) return null;
      const items: StatItem[] = [];
      for (const raw of v.items.slice(0, 6)) {
        const m = measureOf(raw, cols);
        const label = isObj(raw) ? text(raw.label) : "";
        if (!m || !label) return null;
        items.push({ ...m, label });
      }
      if (!items.length) return null;
      const by = text(v.by);
      if (by && !colOf(cols, by, SPLIT_KINDS)) return null;
      return { kind: "stats", per, items, ...(by ? { by } : {}), ...t };
    }
    case "habit": {
      if (!dateCol) return null;
      const w = typeof v.weeks === "number" && Number.isFinite(v.weeks) ? Math.round(v.weeks) : 12;
      const weeks = Math.min(26, Math.max(4, w));
      let where: Measure["where"];
      if (v.where != null) {
        const m = measureOf({ op: "count", where: v.where }, cols);
        if (!m?.where || !colOf(cols, m.where.col, WHERE_KINDS)) return null;
        where = m.where;
      }
      return { kind: "habit", weeks, ...(where ? { where } : {}), ...t };
    }
    case "list": {
      const raw = v.group ?? (dateCol ? "day" : "none");
      if (!GROUPS.includes(raw as Group)) return null;
      // 날짜 칸이 없으면 묶지 않는다(모모는 정의 오류였음 — 너그럽게 읽기)
      const group: Group = dateCol ? (raw as Group) : "none";
      let total: Measure | undefined;
      if (v.total != null) {
        const m = measureOf(v.total, cols);
        if (!m) return null;
        total = m;
      }
      return { kind: "list", group, ...(total ? { total } : {}), ...t };
    }
    case "checklist": {
      const check = text(v.check);
      if (!colOf(cols, check, new Set(["check"]))) return null;
      return { kind: "checklist", check, ...t };
    }
    case "board": {
      const by = text(v.by);
      if (!colOf(cols, by, new Set(["select"]))) return null;
      return { kind: "board", by, ...t };
    }
    case "cards": {
      const photo = text(v.photo);
      return { kind: "cards", ...(photo ? { photo } : {}), ...t };
    }
    default:
      return null;
  }
}

/**
 * 정의의 views → 그릴 보기들(앞에서부터 MAX_VIEWS 개). views 가 없거나 그릴 것이 없으면 빈 목록 — 화면은 지금 그대로.
 * 탭 번호(tab)는 OTTO 가 앱 하나 = 탭 하나라 0(또는 없음)만 본다.
 */
export function customViewsOf(spec: CustomSpecInfo): CustomView[] {
  const views = spec.views;
  if (!Array.isArray(views)) return [];
  const cols = spec.cols;
  const dateCol = spec.date && cols.some((c) => c.key === spec.date && c.kind === "date") ? spec.date : "";
  const out: CustomView[] = [];
  for (const v of views) {
    if (out.length >= MAX_VIEWS) break;
    if (!isObj(v) || (v.tab != null && v.tab !== 0)) continue;
    const got = viewOf(v, cols, dateCol);
    if (got) out.push(got);
  }
  return out;
}

/** 그림 보기(막대·선·도넛)만 */
export const chartViewsOf = (spec: CustomSpecInfo): ChartView[] => customViewsOf(spec).filter(isChartView);

// ---------- 기간(모모 aggregate 그대로) ----------

const week = (i: number) => t("records.customWeekdays").split(",")[i] ?? "";
const monthName = (m: number) => t("records.customMonths").split(",")[m - 1] ?? String(m);
const loc = () => (language() === "en" ? "en-US" : "ko-KR");
const toDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
const isoOf = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (iso: string, n: number) => isoOf(new Date(toDate(iso).getTime() + n * 864e5));

/** 날짜가 든 기간의 열쇠 — 일: 그날, 주: 그 주 월요일, 월: YYYY-MM. */
export function bucketOf(iso: string, per: Per): string {
  if (per === "month") return iso.slice(0, 7);
  if (per === "week") return addDays(iso, -((toDate(iso).getUTCDay() + 6) % 7));
  return iso;
}

/** 오늘이 든 기간부터 거슬러 n 개(오래된 것부터). */
export function lastBuckets(today: string, per: Per, n: number): string[] {
  const out: string[] = [];
  let cur = bucketOf(today, per);
  for (let i = 0; i < n; i++) {
    out.unshift(cur);
    if (per === "month") {
      const [y, m] = cur.split("-").map(Number) as [number, number];
      cur = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
    } else cur = addDays(cur, per === "week" ? -7 : -1);
  }
  return out;
}

/** 기간 열쇠 → 짧은 이름(차트 눈금). */
export function bucketLabel(key: string, per: Per): string {
  if (per === "month") return monthName(Number(key.slice(5, 7)));
  const md = `${Number(key.slice(5, 7))}.${Number(key.slice(8, 10))}`;
  return per === "week" ? `${md}~` : t("records.customDayTick", { md, w: week(toDate(key).getUTCDay()) });
}

// ---------- 모으기 ----------

const numOf = (v: Value | undefined) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const blank = (v: Value | undefined) => v == null || v === "" || (Array.isArray(v) && !v.length);
const dateOf = (r: Row, key?: string) => (key ? String(r.values[key] ?? "") : "");

/** 거르기(where)에 맞는 줄. */
export const matching = (rows: Row[], m: Measure) => (m.where ? rows.filter((r) => r.values[m.where!.col] === m.where!.is) : rows);

/** 줄들을 숫자 하나로. 모을 게 없으면 null(count·sum 은 0). `last` 는 날짜가 가장 늦은 줄의 숫자 값(같으면 나중 줄). */
export function measure(rows: Row[], m: Measure, dateKey?: string): number | null {
  const hit = matching(rows, m);
  if (m.op === "count") return m.col ? hit.filter((r) => !blank(r.values[m.col!])).length : hit.length;
  if (m.op === "last") {
    const has = hit.filter((r) => numOf(r.values[m.col!]) != null);
    if (!has.length) return null;
    return numOf(has.reduce((a, b) => (dateOf(b, dateKey) >= dateOf(a, dateKey) ? b : a)).values[m.col!]);
  }
  const ns = hit.map((r) => numOf(r.values[m.col!])).filter((n): n is number => n != null);
  if (!ns.length) return m.op === "sum" ? 0 : null;
  switch (m.op) {
    case "sum":
      return ns.reduce((a, b) => a + b, 0);
    case "avg":
      return ns.reduce((a, b) => a + b, 0) / ns.length;
    case "min":
      return Math.min(...ns);
    case "max":
      return Math.max(...ns);
  }
}

/** 기간마다 모은 값 — 열쇠는 `keys` 그대로(빈 기간은 sum·count 면 0, 그 밖엔 null). */
export function series(rows: Row[], m: Measure, dateKey: string, per: Per, keys: string[]): { key: string; value: number | null }[] {
  const by = new Map<string, Row[]>();
  for (const r of rows) {
    const d = dateOf(r, dateKey);
    if (!/^\d{4}-\d{2}-\d{2}/.test(d)) continue;
    const k = bucketOf(d.slice(0, 10), per);
    by.set(k, [...(by.get(k) ?? []), r]);
  }
  return keys.map((key) => ({ key, value: measure(by.get(key) ?? [], m, dateKey) }));
}

// ---------- 나누기(by) ----------

/** 줄의 나눌 값들 — 여러 값(list) 칸은 값마다 한 번씩, 체크는 예·아니요, 비면 [] */
function splitValues(r: Row, col: CustomColDef): string[] {
  const v = r.values[col.key];
  if (col.kind === "check") return [v === true ? t("records.customYes") : t("records.customNo")];
  if (Array.isArray(v)) return [...new Set(v.map((x) => String(x).trim()).filter(Boolean))];
  const s = v == null ? "" : String(v).trim();
  return s ? [s] : [];
}

/** 칸 값으로 나눈 묶음 — 고를 값 순서대로(목록 밖 값은 나온 순서로 뒤에), 체크는 예·아니요, 빈 값은 맨 뒤 「(비어 있음)」. 줄이 없는 묶음은 뺀다. 모모 splitRows + 여러 값 칸 */
export function splitRows(rows: Row[], col: CustomColDef): { label: string; rows: Row[] }[] {
  const seen: string[] = [];
  for (const r of rows) for (const v of splitValues(r, col)) if (!seen.includes(v)) seen.push(v);
  const base = col.kind === "check" ? [t("records.customYes"), t("records.customNo")] : (col.options ?? []);
  const order = [...base, ...seen.filter((v) => !base.includes(v))];
  const out = order.map((label) => ({ label, rows: rows.filter((r) => splitValues(r, col).includes(label)) }));
  const none = rows.filter((r) => splitValues(r, col).length === 0);
  return [...out, { label: blankLane(), rows: none }].filter((g) => g.rows.length);
}

export interface Share {
  label: string;
  value: number;
  /** 전체에서 몫(0~1) */
  share: number;
}

/** 도넛 — by 칸 값마다 모은 값과 몫. 0 이하·못 모은 묶음은 뺀다(몫은 남은 것끼리). */
export function sharesOf(rows: Row[], col: CustomColDef, m: Measure, dateKey?: string): Share[] {
  const got = splitRows(rows, col)
    .map((g) => ({ label: g.label, value: measure(g.rows, m, dateKey) ?? 0 }))
    .filter((g) => g.value > 0);
  const total = got.reduce((a, g) => a + g.value, 0);
  return got.map((g) => ({ ...g, share: total ? g.value / total : 0 }));
}

/** 몫 → 반올림한 % 글(합이 100 이 안 될 수 있다 — 값마다 반올림) */
export const pctText = (share: number) => `${Math.round(share * 100)}%`;

// ---------- 통계·목록 글(G2-2 — 모모 aggregate measure·measureText·groupRows·groupLabel) ----------

/** 줄 차례 — 시트 줄 번호 대신 줄 id(넣은 차례로 늘어난다) */
const seq = (r: Row) => Number(r.id) || 0;

/** 통계 칸 값 — measure 와 같되 `last` 는 숫자가 아닌 칸도 글로(모모 measure 그대로: 고르기·여러 값·체크) */
export function measureValue(rows: Row[], m: Measure, dateKey?: string): number | string | null {
  if (m.op !== "last") return measure(rows, m, dateKey);
  const has = matching(rows, m).filter((r) => !blank(r.values[m.col!]));
  if (!has.length) return null;
  const v = has.reduce((a, b) => (dateOf(b, dateKey) >= dateOf(a, dateKey) ? b : a)).values[m.col!];
  return typeof v === "number" ? v : Array.isArray(v) ? v.join(", ") : typeof v === "boolean" ? (v ? t("records.customYes") : t("records.customNo")) : String(v);
}

/** 모은 값 → 글(단위 포함). 줄 수는 「개」, 시간 칸은 시:분:초, 숫자는 칸 단위. 없으면 – */
export function measureText(v: number | string | null, m: Measure, cols: CustomColDef[]): string {
  if (v == null) return "–";
  if (typeof v === "string") return v;
  if (m.op === "count") return t("records.customCount", { n: v.toLocaleString(loc()) });
  const c = cols.find((x) => x.key === m.col);
  if (c?.kind === "duration") return fmtDuration(Math.round(v));
  const n = v.toLocaleString(loc(), { maximumFractionDigits: m.op === "avg" ? 1 : 2 });
  return c?.unit ? `${n}${c.unit}` : n;
}

const isoDay = (d: string) => (/^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10) : "");

/** 날짜 칸 값이 그 기간에 드는 줄 */
export const inBucket = (rows: Row[], dateKey: string, per: Per, key: string) =>
  rows.filter((r) => {
    const d = isoDay(dateOf(r, dateKey));
    return !!d && bucketOf(d, per) === key;
  });

/** 목록 묶음 — 날짜 늦은 것부터(날짜 없는 줄은 맨 뒤 「날짜 없음」). 묶지 않으면 최근에 넣은 것부터. */
export function groupRows(rows: Row[], dateKey: string | undefined, per: Group): { key: string; rows: Row[] }[] {
  if (per === "none" || !dateKey) return rows.length ? [{ key: "", rows: [...rows].sort((a, b) => seq(b) - seq(a)) }] : [];
  const sorted = [...rows].sort((a, b) => dateOf(b, dateKey).localeCompare(dateOf(a, dateKey)) || seq(b) - seq(a));
  const out: { key: string; rows: Row[] }[] = [];
  for (const r of sorted) {
    const d = isoDay(dateOf(r, dateKey));
    const k = d ? bucketOf(d, per) : NO_DATE;
    if (out.at(-1)?.key === k) out.at(-1)!.rows.push(r);
    else out.push({ key: k, rows: [r] });
  }
  return out;
}
/** 날짜 없는 묶음의 열쇠(화면 글은 groupLabel 이 언어대로) */
export const NO_DATE = "날짜 없음"; // i18n-ignore — 묶음 열쇠

/** 기간 열쇠 → 긴 이름(목록 묶음 머리). */
export function groupLabel(key: string, per: Group, today: string): string {
  if (key === NO_DATE) return t("records.customNoDate");
  if (per === "none") return key;
  const month = monthName(Number(key.slice(5, 7)));
  const d = Number(key.slice(8, 10));
  if (per === "month") return t("records.customYearMonth", { y: key.slice(0, 4), month });
  if (per === "week") return t("records.customWeekOf", { month, d });
  const rel = key === today ? t("records.customRelToday") : key === addDays(today, -1) ? t("records.customRelYesterday") : "";
  return t("records.customDayLong", { rel, month, d, w: week(toDate(key).getUTCDay()) });
}

// ---------- 잔디(habit — 모모 aggregate habit) ----------

export interface Habit {
  /** 주마다 월~일(오래된 주부터). 오늘 뒤의 날은 future. */
  weeks: { day: string; hit: boolean; future: boolean }[][];
  /** 오늘(오늘 아직 안 했으면 어제)까지 이어 한 날 수. */
  streak: number;
  /** 이번 달에 한 날 수. */
  month: number;
}

export function habit(rows: Row[], dateKey: string, where: Measure["where"], today: string, weeks: number): Habit {
  const days = new Set(
    matching(rows, { op: "count", ...(where ? { where } : {}) })
      .map((r) => isoDay(dateOf(r, dateKey)))
      .filter(Boolean),
  );
  const start = addDays(bucketOf(today, "week"), -7 * (weeks - 1));
  const grid = Array.from({ length: weeks }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => {
      const day = addDays(start, w * 7 + d);
      return { day, hit: days.has(day), future: day > today };
    }),
  );
  let streak = 0;
  for (let d = days.has(today) ? today : addDays(today, -1); days.has(d); d = addDays(d, -1)) streak++;
  const month = [...days].filter((d) => d.slice(0, 7) === today.slice(0, 7) && d <= today).length;
  return { weeks: grid, streak, month };
}

// ---------- 체크리스트·칸반·카드 차례(모모 custom-app.tsx checklistOrder·boardLanes·cardsOrder) ----------

/** 체크리스트 — 안 한 것 먼저(날짜 이른 것부터, 날짜 없는 것은 뒤), 한 것은 아래(늦은 것부터). 같으면 넣은 차례 */
export function checklistOrder(rows: Row[], check: string, dateKey?: string): { open: Row[]; done: Row[] } {
  const day = (r: Row) => dateOf(r, dateKey);
  const sorted = (rs: Row[], desc: boolean) => [...rs].sort((a, b) => (desc ? day(b).localeCompare(day(a)) : (day(a) || "9").localeCompare(day(b) || "9")) || seq(a) - seq(b));
  return { open: sorted(rows.filter((r) => r.values[check] !== true), false), done: sorted(rows.filter((r) => r.values[check] === true), true) };
}

/** 빈 값 묶음 이름(splitRows 와 같은 글 — 지금 언어) */
export const blankLane = () => t("records.customBlank");

/** 칸반 열 — 고를 값 순서(빈 열도), 목록 밖 값·빈 값은 뒤에 */
export function boardLanes(rows: Row[], col: CustomColDef): { label: string; rows: Row[] }[] {
  const groups = splitRows(rows, col);
  return [...(col.options ?? []).map((o) => ({ label: o, rows: groups.find((g) => g.label === o)?.rows ?? [] })), ...groups.filter((g) => !col.options?.includes(g.label))];
}

/** 카드 격자 차례 — 날짜 칸이 있으면 늦은 것부터, 없으면 최근에 넣은 것부터 */
export function cardsOrder(rows: Row[], dateKey?: string): Row[] {
  return [...rows].sort((a, b) => (dateKey ? dateOf(b, dateKey).localeCompare(dateOf(a, dateKey)) : 0) || seq(b) - seq(a));
}
