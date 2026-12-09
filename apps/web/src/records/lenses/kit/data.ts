// 렌즈 A(돈·몸·먹은 것 — D2-4)가 같이 쓰는 데이터 셈. lens.tsx 가 없는 폴더라 렌즈 등록(glob ./lenses/*/lens.tsx)에 걸리지 않는다.
// 읽기는 GET /api/records/:app?from&to 한 곳(records-api.ts). 줄 → 화면 줄(Row)은 레지스트리 없이 받은 칸을 다 옮긴다
// (운동의 paceLabel 처럼 서버가 셈해 주는 칸도 쓰려고 — model.ts rowOf 는 레지스트리 칸만 옮긴다).
import type { Row, Values } from "../../model.ts";
import { recordsApi, type RecordData } from "../../records-api.ts";
import type { DateRange, Entry } from "../../lens-types.ts";

/** core 목록 한 번 최대 줄 수(app-flow PAGE_LIMIT 와 같다) */
export const PAGE_LIMIT = 5000;

const COMMON = new Set(["id", "sourceLineId", "extId", "createdAt", "updatedAt"]);

/** API 줄 → 화면 줄(공통 칸 빼고 다) */
export function rowFrom(d: RecordData): Row {
  const values: Values = {};
  for (const [k, v] of Object.entries(d)) if (!COMMON.has(k)) values[k] = v === undefined ? null : (v as Values[string]);
  return { id: String(d.id), values, problems: [], sourceLineId: d.sourceLineId ?? null, createdAt: d.createdAt ?? null, updatedAt: d.updatedAt ?? null };
}

export type ListApi = Pick<typeof recordsApi, "list">;

/** 날짜 구간의 줄 — 쪽이 꽉 차면 offset 으로 끝까지 */
export async function listRows(app: string, range: Partial<DateRange> = {}, api: ListApi = recordsApi): Promise<Row[]> {
  const out: Row[] = [];
  for (let offset = 0; ; ) {
    const r = await api.list(app, { ...range, limit: PAGE_LIMIT, ...(offset ? { offset } : {}) });
    for (const d of r.records) out.push(rowFrom(d));
    if (r.records.length < PAGE_LIMIT) return out;
    offset += r.records.length;
  }
}

/** ISO 시각 → 이 기기 시각 HH:MM(못 읽으면 undefined) */
export function localTime(iso: string | null | undefined): string | undefined {
  if (!iso) return undefined;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return undefined;
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** 만든 때의 시각 — 만든 날(이 기기 날짜)이 기록 날짜와 같을 때만. 가져온 줄(만든 때 = 가져온 때)은 시각이 없다 */
export function sameDayTime(date: string, iso: string | null | undefined): string | undefined {
  if (!iso || !date) return undefined;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return undefined;
  return todayStr(d) === date ? localTime(iso) : undefined;
}

/** 이 날까지(포함) 가장 늦은 기록 날짜 — 목록은 날짜 최신 먼저라 한 줄만 읽는다. 없으면 null */
export async function latestDate(app: string, to: string, api: ListApi = recordsApi): Promise<string | null> {
  const r = await api.list(app, { to, limit: 1 });
  const d = r.records[0]?.["date"];
  return typeof d === "string" && /^\d{4}-\d\d-\d\d$/.test(d) ? d : null;
}

export const str = (r: Row, k: string) => String(r.values[k] ?? "");
export const numOf = (r: Row, k: string): number | null => {
  const v = r.values[k];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
};

/** 줄 → 흐름 한 줄(렌즈 id + 원본 Row). 한 줄 입력에서 나온 기록은 pairId 가 그 입력 번호라 다른 렌즈 줄과 이어진다 */
export function entryOf(lens: string, r: Row, title: string, o: { time?: string | undefined; amount?: number | undefined } = {}): Entry {
  const e: Entry = { id: `${lens}:${r.id}`, lens, date: str(r, "date"), title, raw: r };
  if (o.time) e.time = o.time;
  if (o.amount !== undefined) e.amount = o.amount;
  if (r.sourceLineId != null) e.pairId = `line:${r.sourceLineId}`;
  return e;
}

/** 흐름 줄의 원본 Row(렌즈가 넣은 raw) */
export const rowOfEntry = (e: Entry): Row => e.raw as Row;

/** 이 기기 오늘(YYYY-MM-DD) */
export const todayStr = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** YYYY-MM-DD 에 날 더하기 */
export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 그 달의 날 수 */
export const daysInMonth = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();

/** 2026-12-08 → 12.8 */
export const shortDate = (d: string) => (d ? `${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}` : "");

/** 12,345(부호 없이) */
export const plain = (n: number) => Math.abs(Math.round(n)).toLocaleString("ko-KR");

/** 숫자 칸 글 → 값. 비면 null, 못 읽으면 NaN */
export function numText(t: string): number | null {
  const s = t.replace(/[,\s원]/g, "").trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : Number.NaN;
}

/** 바뀐 칸만(값을 JSON 으로 견줌 — null 과 빈 글은 같다고 본다) */
export function changedFields(before: Values, after: Values): Values {
  const norm = (v: Values[string] | undefined) => (v === "" || v === undefined ? null : v);
  const out: Values = {};
  for (const [k, v] of Object.entries(after)) if (JSON.stringify(norm(before[k])) !== JSON.stringify(norm(v))) out[k] = norm(v);
  return out;
}

/** 바뀐 칸만 PATCH — 바뀐 것이 없으면 서버에 가지 않는다 */
export async function patchChanged(app: string, row: Row, after: Values, api: Pick<typeof recordsApi, "patch"> = recordsApi): Promise<void> {
  const ch = changedFields(row.values, after);
  if (Object.keys(ch).length) await api.patch(app, row.id, ch);
}
