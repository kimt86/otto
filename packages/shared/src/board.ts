// 대시보드(O-81)의 꼴과 셈 — core(정의 검사·모델에게 줄 숫자)와 web(그리기)이 같이 쓴다. 순수 함수만.
// 대시보드는 「부품 + 물음」만 저장한다. 숫자는 열 때마다 기록에서 다시 센다.
//   core 는 부품마다 날짜별 줄(SeriesRow)을 한 번 주고, 기간·갈래·기준을 바꾸는 셈은 여기서 한다(누를 때마다 서버에 묻지 않는다).

export const BOARD_UNITS = ["day", "week", "month", "year"] as const;
export type BoardUnit = (typeof BOARD_UNITS)[number];
export const BOARD_SPLITS = ["category", "method", "kind", "exercise", "slot", "place"] as const;
export type BoardSplit = (typeof BOARD_SPLITS)[number];
export const BOARD_OPS = ["sum", "avg", "count", "max", "min"] as const;
export type BoardOp = (typeof BOARD_OPS)[number];

/** 무엇을 셀까(records_stats 와 같은 낱말) */
export interface BoardQuery {
  app: string;
  field?: string | undefined;
  op?: BoardOp | undefined;
  kind?: string | undefined;
  category?: string | undefined;
  slot?: string | undefined;
  terms?: string[] | undefined;
  /** 화면에 보일 이름(「달린 거리」) */
  label?: string | undefined;
}

export type BoardPart =
  /** 큰 숫자 하나(고른 기간). compare: 앞 기간의 같은 날수와 견줌 */
  | { kind: "number"; q: BoardQuery; compare?: boolean | undefined }
  /** 기간마다 막대. split: 갈래로 쌓기 */
  | { kind: "bars"; q: BoardQuery; split?: BoardSplit | undefined }
  /** 두 가지를 같은 기간 위에 위아래로. at: a 의 기준 — 넘은 기간과 아닌 기간의 b 평균을 견준다 */
  | { kind: "pair"; a: BoardQuery; b: BoardQuery; at?: number | undefined; step?: number | undefined }
  /** 고른 기간을 갈래로 나눈 순위 */
  | { kind: "rank"; q: BoardQuery; by: BoardSplit }
  /** 날마다 칸 하나(농담) */
  | { kind: "days"; q: BoardQuery }
  /** 최근 줄 */
  | { kind: "list"; q: BoardQuery; limit?: number | undefined }
  /** 누르는 확인 목록 */
  | { kind: "checks"; label?: string | undefined; items: string[] }
  /** 그 자리에서 한 줄 적기(기록 한 줄 넣기) */
  | { kind: "add"; hint?: string | undefined }
  | { kind: "text"; text: string };
export type BoardPartKind = BoardPart["kind"];

export interface BoardSpec {
  unit: BoardUnit;
  /** 고를 수 있는 기간 수(「4주 · 8주 · 12주」) */
  spans: number[];
  span: number;
  parts: BoardPart[];
}

/** [날(YYYY-MM-DD), 갈래, 값, 줄 수] — avg 의 값은 그날 평균 */
export type SeriesRow = [string, string, number, number];
export type ValueUnit = "won" | "km" | "min" | "kg" | "pct" | "kcal" | "g" | "bpm" | "reps" | "count" | "";
export interface Series {
  op: BoardOp;
  unit: ValueUnit;
  /** 기록 앱 이름(「가계부」) */
  app: string;
  rows: SeriesRow[];
  /** 이 물음에 맞는 가장 늦은 기록의 날(기간 밖도) */
  last: string | null;
}
export interface BoardLine {
  date: string;
  key: string;
  line: string;
}
export type PartData = { kind: "series"; s: Series } | { kind: "pair"; a: Series; b: Series } | { kind: "list"; app: string; lines: BoardLine[]; last: string | null } | { kind: "none" } | { kind: "error" };

/** 사용자가 고른 것 — 다시 열어도, 다른 기기에서도 그대로 */
export interface BoardState {
  span?: number;
  /** 끈 갈래 */
  off?: string[];
  /** 부품 번호 → 기준 */
  at?: Record<string, number>;
  /** 확인한 것(글 그대로) */
  checks?: string[];
}

// ── 날짜 ─────────────────────────────

const DAY_MS = 86_400_000;
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
const iso = (n: number) => new Date(n).toISOString().slice(0, 10);
export const plusDays = (d: string, n: number): string => iso(ms(d) + n * DAY_MS);
const pad = (n: number) => String(n).padStart(2, "0");

/** 그 날이 든 기간의 첫날(주는 월요일) */
export function bucketOf(day: string, unit: BoardUnit): string {
  if (unit === "day") return day;
  if (unit === "month") return `${day.slice(0, 7)}-01`;
  if (unit === "year") return `${day.slice(0, 4)}-01-01`;
  return plusDays(day, -((new Date(ms(day)).getUTCDay() + 6) % 7));
}
/** 기간을 n 칸 옮긴 첫날 */
export function shiftBucket(start: string, unit: BoardUnit, n: number): string {
  if (unit === "day") return plusDays(start, n);
  if (unit === "week") return plusDays(start, n * 7);
  if (unit === "year") return `${String(Number(start.slice(0, 4)) + n).padStart(4, "0")}-01-01`;
  const m = Number(start.slice(0, 4)) * 12 + Number(start.slice(5, 7)) - 1 + n;
  return `${String(Math.floor(m / 12)).padStart(4, "0")}-${pad((m % 12) + 1)}-01`;
}
export const bucketEnd = (start: string, unit: BoardUnit): string => plusDays(shiftBucket(start, unit, 1), -1);
/** end 가 든 기간까지 n 칸(옛것부터) */
export function buckets(end: string, unit: BoardUnit, n: number): string[] {
  const last = bucketOf(end, unit);
  return Array.from({ length: n }, (_, i) => shiftBucket(last, unit, i - n + 1));
}
/** 앞 기간에서 견줄 구간: 지금 기간이면 같은 날수만큼만(12월 22일까지 ↔ 11월 22일까지) */
export function prevRange(start: string, unit: BoardUnit, today: string): { from: string; to: string } {
  const from = shiftBucket(start, unit, -1);
  const full = bucketEnd(from, unit);
  if (today >= bucketEnd(start, unit)) return { from, to: full };
  const to = plusDays(from, Math.round((ms(today) - ms(start)) / DAY_MS));
  return { from, to: to < full ? to : full };
}

// ── 셈 ─────────────────────────────

export const within = (rows: readonly SeriesRow[], from: string, to: string): SeriesRow[] => rows.filter((r) => r[0] >= from && r[0] <= to);

/** 줄들을 하나로. 줄이 없으면 합·수는 0, 평균·최고·최저는 null */
export function fold(rows: readonly SeriesRow[], op: BoardOp): number | null {
  if (op === "sum" || op === "count") return rows.reduce((a, r) => a + r[2], 0);
  if (!rows.length) return null;
  if (op === "max") return Math.max(...rows.map((r) => r[2]));
  if (op === "min") return Math.min(...rows.map((r) => r[2]));
  const n = rows.reduce((a, r) => a + r[3], 0);
  return n ? rows.reduce((a, r) => a + r[2] * r[3], 0) / n : null;
}

/** 갈래 순서: 전체 기간의 큰 것부터. 끄고 켜도 순서(=색)가 바뀌지 않게 늘 모든 줄로 정한다 */
export function keyOrder(rows: readonly SeriesRow[]): string[] {
  const by = new Map<string, number>();
  for (const r of rows) by.set(r[1], (by.get(r[1]) ?? 0) + Math.abs(r[2]));
  return [...by].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map((x) => x[0]);
}
/** 갈래로 나눈 값(큰 것부터) */
export function byKey(rows: readonly SeriesRow[], op: BoardOp): { key: string; value: number }[] {
  const m = new Map<string, SeriesRow[]>();
  for (const r of rows) m.set(r[1], [...(m.get(r[1]) ?? []), r]);
  return [...m].map(([key, rs]) => ({ key, value: fold(rs, op) ?? 0 })).sort((a, b) => b.value - a.value || (a.key < b.key ? -1 : 1));
}

export interface PairSplit {
  over: { n: number; avg: number | null };
  under: { n: number; avg: number | null };
}
/** 두 기록이 모두 있는 기간만 남긴다 — 적지 않은 때를 0 으로 세지 않게 */
export function commonBuckets(bs: readonly string[], unit: BoardUnit, a: Series, b: Series): string[] {
  if (!a.rows.length || !b.rows.length) return [];
  const span = (s: Series) => s.rows.reduce(([lo, hi], r) => [r[0] < lo ? r[0] : lo, r[0] > hi ? r[0] : hi] as [string, string], [s.rows[0]![0], s.rows[0]![0]] as [string, string]);
  const [x, y] = [span(a), span(b)];
  const from = bucketOf(x[0] > y[0] ? x[0] : y[0], unit);
  const to = x[1] < y[1] ? x[1] : y[1];
  return bs.filter((k) => k >= from && k <= to);
}
export const foldIn = (s: Series, start: string, unit: BoardUnit): number | null => fold(within(s.rows, start, bucketEnd(start, unit)), s.op);
/** a 가 기준을 넘은 기간과 아닌 기간의 b 평균 */
export function splitPair(bs: readonly string[], unit: BoardUnit, a: Series, b: Series, at: number): PairSplit {
  const over: number[] = [];
  const under: number[] = [];
  for (const k of commonBuckets(bs, unit, a, b)) {
    const y = foldIn(b, k, unit);
    if (y !== null) ((foldIn(a, k, unit) ?? 0) >= at ? over : under).push(y);
  }
  const avg = (xs: number[]) => (xs.length ? xs.reduce((p, c) => p + c, 0) / xs.length : null);
  return { over: { n: over.length, avg: avg(over) }, under: { n: under.length, avg: avg(under) } };
}
/** 1·2·5 곱하기 10의 거듭제곱 중 n 을 넘지 않는 가장 큰 것 */
export function niceStep(n: number): number {
  if (!(n > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(n));
  const m = n / p;
  return (m >= 5 ? 5 : m >= 2 ? 2 : 1) * p;
}
/** 기준과 한 걸음: 정의에 없으면 가운데값과 최고의 여덟째 */
export function thresholdOf(part: { at?: number | undefined; step?: number | undefined }, values: readonly number[]): { at: number; step: number } {
  const xs = values.filter((v) => v > 0).sort((a, b) => a - b);
  const step = part.step ?? niceStep((xs.at(-1) ?? 8) / 8);
  const mid = xs[Math.floor(xs.length / 2)] ?? step;
  return { at: part.at ?? Math.max(step, Math.round(mid / step) * step), step };
}
/** 소수 셋째 자리에서 끊기(0.1 을 거듭 더한 찌꺼기) */
export const tidy = (n: number): number => Math.round(n * 1000) / 1000;

/** 저장한 고른 것을 다듬는다(모르는 칸·너무 큰 것은 버린다) */
export function cleanState(v: unknown): BoardState {
  if (typeof v !== "object" || v === null) return {};
  const o = v as Record<string, unknown>;
  const words = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string" && s.length <= 200).slice(0, 60) : undefined);
  const at = typeof o.at === "object" && o.at !== null ? Object.fromEntries(Object.entries(o.at).filter(([k, n]) => /^\d{1,2}$/.test(k) && typeof n === "number" && Number.isFinite(n))) : undefined;
  const off = words(o.off);
  const checks = words(o.checks);
  return {
    ...(typeof o.span === "number" && Number.isInteger(o.span) && o.span > 0 && o.span <= 400 ? { span: o.span } : {}),
    ...(off ? { off } : {}),
    ...(at ? { at: at as Record<string, number> } : {}),
    ...(checks ? { checks } : {}),
  };
}
