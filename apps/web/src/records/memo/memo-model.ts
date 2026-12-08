// 메모 화면의 작은 셈(U37b — 모모 lib memo/memo.ts 를 OTTO 칸에 맞춰 다시 씀): 고정 먼저·최신순, 찾기, 라벨, 카드 색.
// OTTO 메모 칸: 제목·라벨(tags)·색(영어 코드, 기본은 빈 값)·고정·날짜·내용(bodyMd 마크다운).
import type { Row } from "../model.ts";

export const str = (r: Row, k: string) => String(r.values[k] ?? "");
export const list = (r: Row, k: string) => (r.values[k] as string[] | null) ?? [];

/** 색 코드(레지스트리 MEMO_COLORS 값) → 카드 바탕. 기본(빈 값)이나 모르는 색은 표면색 */
export const MEMO_COLOR_CODES = ["yellow", "green", "blue", "purple", "red", "gray"] as const;
export const cardColor = (code: string | null | undefined) => (code && (MEMO_COLOR_CODES as readonly string[]).includes(code) ? `var(--memo-${code})` : "var(--surface)");

/** 최신 먼저 — 날짜, 같으면 나중에 만든 것(번호 큰 것). 날짜 없는 줄은 맨 뒤 */
export function newestFirst(a: Row, b: Row): number {
  const [ad, bd] = [str(a, "date"), str(b, "date")];
  if (ad !== bd) return !ad ? 1 : !bd ? -1 : ad < bd ? 1 : -1;
  return Number(b.id) - Number(a.id);
}

/** 고정됨 / 나머지 — 둘 다 최신순 */
export function splitPinned(rows: Row[]): { pinned: Row[]; others: Row[] } {
  const sorted = [...rows].sort(newestFirst);
  return { pinned: sorted.filter((r) => r.values.pinned === true), others: sorted.filter((r) => r.values.pinned !== true) };
}

/** 제목·라벨·본문으로 찾고, 라벨 하나로 거른다 */
export function filterMemos(rows: Row[], q: string, label: string | null): Row[] {
  const needle = q.trim().toLowerCase();
  return rows.filter((r) => (!label || list(r, "tags").includes(label)) && (!needle || [str(r, "title"), str(r, "bodyMd"), ...list(r, "tags")].some((s) => s.toLowerCase().includes(needle))));
}

/** 쓴 라벨 — 많이 쓴 것 먼저 */
export function labelsOf(rows: Row[]): string[] {
  const n = new Map<string, number>();
  for (const r of rows) for (const t of list(r, "tags")) n.set(t, (n.get(t) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ko")).map(([t]) => t);
}
