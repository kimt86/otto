// 직접 만드는 앱 보기(views)의 셈(G1-4 — 모모 nanalog/lib/custom/aggregate.ts 의 기간·모으기·나누기 셈과 spec.ts 의 보기 모양을 옮김).
// 정의 검사는 core checkCustomSpec 그대로(views 는 모르는 열쇠로 그대로 둔다) — 그래서 화면은 views 를 너그럽게 읽는다:
// 그릴 수 있는 보기만 골라내고(모르는 종류·칸이 없는 보기·날짜 칸이 없는 막대는 조용히 뺀다) 나머지는 그대로 둔다.
// 그리는 보기(open-items G1-4):
//   막대·선 — 모모 그대로 {type:"chart", chart?:"bar"|"line", per:"day"|"week"|"month", value:Measure, goal?, by?, title?} (정의에 date 칸이 있어야)
//   도넛   — OTTO 가 더함 {type:"chart", chart:"donut", by:<칸>, value?:Measure(기본 줄 수), title?} · {type:"donut", …} 도 같은 뜻.
//            by 칸 값마다 몫(%). 날짜 칸이 없어도 된다(전체 줄로).
// 목록·통계·잔디·체크리스트·칸반·카드 보기는 그리지 않는다(지금 목록 화면이 목록을 맡는다).
// 줄은 화면 줄(model.ts Row — values 는 정의 칸 key) 그대로 받는다.
import type { CustomColDef, CustomSpecInfo } from "../extra-api.ts";
import type { Row, Value } from "../model.ts";

export const OPS = ["sum", "avg", "count", "min", "max", "last"] as const;
export const PERS = ["day", "week", "month"] as const;
export type Op = (typeof OPS)[number];
export type Per = (typeof PERS)[number];

/** 모으기 하나 — 칸(count 는 없어도 된다)·방법·거르기(칸 값 하나). 모모 Measure 그대로 */
export interface Measure {
  col?: string;
  op: Op;
  where?: { col: string; is: string | boolean };
}

export type ChartView =
  | { kind: "bar" | "line"; title?: string; per: Per; value: Measure; goal?: number; by?: string }
  | { kind: "donut"; title?: string; by: string; value: Measure };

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

/**
 * 정의의 views → 그릴 보기들(앞에서부터 MAX_VIEWS 개). views 가 없거나 그릴 것이 없으면 빈 목록 — 화면은 지금 그대로.
 * 탭 번호(tab)는 OTTO 가 앱 하나 = 탭 하나라 0(또는 없음)만 본다.
 */
export function chartViewsOf(spec: CustomSpecInfo): ChartView[] {
  const views = spec.views;
  if (!Array.isArray(views)) return [];
  const cols = spec.cols;
  const dateCol = spec.date && cols.some((c) => c.key === spec.date && c.kind === "date") ? spec.date : "";
  const out: ChartView[] = [];
  for (const v of views) {
    if (out.length >= MAX_VIEWS) break;
    if (!isObj(v) || (v.tab != null && v.tab !== 0)) continue;
    const title = text(v.title) || undefined;
    const t = { ...(title ? { title } : {}) };
    const donut = v.type === "donut" || (v.type === "chart" && v.chart === "donut");
    if (donut) {
      const by = text(v.by);
      const byCol = cols.find((c) => c.key === by);
      if (!byCol || !SPLIT_KINDS.has(byCol.kind)) continue;
      const value = v.value == null ? { op: "count" as const } : measureOf(v.value, cols);
      if (!value || value.op === "last") continue;
      out.push({ kind: "donut", by, value, ...t });
      continue;
    }
    if (v.type !== "chart" || !dateCol) continue;
    const kind = v.chart ?? "bar";
    if (kind !== "bar" && kind !== "line") continue;
    const per = v.per as Per;
    if (!PERS.includes(per)) continue;
    const value = measureOf(v.value, cols);
    if (!value) continue;
    const by = text(v.by);
    const byCol = by ? cols.find((c) => c.key === by) : undefined;
    if (by && (!byCol || !SPLIT_KINDS.has(byCol.kind))) continue;
    out.push({ kind, per, value, ...(typeof v.goal === "number" && Number.isFinite(v.goal) ? { goal: v.goal } : {}), ...(by ? { by } : {}), ...t });
  }
  return out;
}

// ---------- 기간(모모 aggregate 그대로) ----------

const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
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
  if (per === "month") return `${Number(key.slice(5, 7))}월`;
  const md = `${Number(key.slice(5, 7))}.${Number(key.slice(8, 10))}`;
  return per === "week" ? `${md}~` : `${md}(${WEEK[toDate(key).getUTCDay()]})`;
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
  if (col.kind === "check") return [v === true ? "예" : "아니요"];
  if (Array.isArray(v)) return [...new Set(v.map((x) => String(x).trim()).filter(Boolean))];
  const s = v == null ? "" : String(v).trim();
  return s ? [s] : [];
}

/** 칸 값으로 나눈 묶음 — 고를 값 순서대로(목록 밖 값은 나온 순서로 뒤에), 체크는 예·아니요, 빈 값은 맨 뒤 「(비어 있음)」. 줄이 없는 묶음은 뺀다. 모모 splitRows + 여러 값 칸 */
export function splitRows(rows: Row[], col: CustomColDef): { label: string; rows: Row[] }[] {
  const seen: string[] = [];
  for (const r of rows) for (const v of splitValues(r, col)) if (!seen.includes(v)) seen.push(v);
  const base = col.kind === "check" ? ["예", "아니요"] : (col.options ?? []);
  const order = [...base, ...seen.filter((v) => !base.includes(v))];
  const out = order.map((label) => ({ label, rows: rows.filter((r) => splitValues(r, col).includes(label)) }));
  const none = rows.filter((r) => splitValues(r, col).length === 0);
  return [...out, { label: "(비어 있음)", rows: none }].filter((g) => g.rows.length);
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
