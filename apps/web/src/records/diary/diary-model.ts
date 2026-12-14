// 일기 피드의 작은 셈(U37b — 모모 diary/feed.ts·lib diary/diary.ts 의 화면 쪽 셈을 OTTO 칸에 맞춰 다시 씀). 화면에서 떼어 시험한다.
// 일기 칸: 날짜·제목·기분·날씨·장소·사람·태그·본문(bodyMd 마크다운). 본문 찾기는 목록 응답의 마크다운을 바로 본다(모모는 드라이브 전문 검색을 따로 불렀다).
import type { Row } from "../model.ts";
import { t } from "../../i18n.ts";

export const str = (r: Row, k: string) => String(r.values[k] ?? "");
export const list = (r: Row, k: string) => (r.values[k] as string[] | null) ?? [];

/** 2026-11 → 2026년 11월 */
export const monthLabel = (m: string) => t("records.customYearMonth", { y: m.slice(0, 4), month: t("records.customMonths").split(",")[Number(m.slice(5, 7)) - 1] ?? String(Number(m.slice(5, 7))) });

/** 최신 먼저 — 날짜, 같으면 나중에 만든 것(번호 큰 것). 날짜 없는 일기는 맨 뒤 */
export function newestFirst(a: Row, b: Row): number {
  const [ad, bd] = [str(a, "date"), str(b, "date")];
  if (ad !== bd) return !ad ? 1 : !bd ? -1 : ad < bd ? 1 : -1;
  return Number(b.id) - Number(a.id);
}

/** 달마다 묶기(들어온 순서 그대로 — 먼저 newestFirst 로 정렬). 날짜 없는 일기는 「날짜 없음」 */
export function byMonth(rows: Row[]): [string, Row[]][] {
  const m = new Map<string, Row[]>();
  for (const r of rows) {
    const k = str(r, "date").slice(0, 7) || "날짜 없음"; // i18n-ignore — 묶음 열쇠
    m.set(k, [...(m.get(k) ?? []), r]);
  }
  return [...m];
}

/** 찾는 글을 낱말로 — 「#태그」는 태그 칸만 본다 */
export const tokensOf = (q: string) => q.trim().toLowerCase().split(/\s+/).filter(Boolean);

/** 칸(제목·장소·사람·태그)에서 맞나, 본문에서만 맞나 — 모든 낱말이 맞아야 한다 */
export function matchEntry(r: Row, q: string): "none" | "fields" | "body" {
  const words = tokensOf(q);
  if (!words.length) return "fields";
  const tags = list(r, "tags").map((t) => t.toLowerCase());
  const field = [str(r, "title"), str(r, "place"), str(r, "date"), ...list(r, "people"), ...list(r, "tags")].map((s) => s.toLowerCase());
  const body = str(r, "bodyMd").toLowerCase();
  let viaBody = false;
  for (const w of words) {
    if (w.startsWith("#")) {
      if (!tags.includes(w.slice(1))) return "none";
    } else if (field.some((s) => s.includes(w))) continue;
    else if (body.includes(w)) viaBody = true;
    else return "none";
  }
  return viaBody ? "body" : "fields";
}

/** 달(2026-11)·찾는 글로 거르고 최신순 */
export function filterEntries(rows: Row[], month: string | null, q: string): Row[] {
  return [...rows].filter((r) => (!month || str(r, "date").startsWith(month)) && matchEntry(r, q) !== "none").sort(newestFirst);
}

/** 달마다 편수(최신 달 먼저) */
// i18n-ignore — 「날짜 없음」은 묶음 열쇠
export const monthCounts = (rows: Row[]): [string, number][] => byMonth([...rows].sort(newestFirst)).filter(([k]) => k !== "날짜 없음").map(([k, rs]) => [k, rs.length]);

/** 자주 쓴 태그 n개 — 많이 쓴 것 먼저, 같으면 이름순 */
export function topTags(rows: Row[], n: number): [string, number][] {
  const m = new Map<string, number>();
  for (const r of rows) for (const t of list(r, "tags")) m.set(t, (m.get(t) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ko")).slice(0, n);
}

/** 쓴 값 모음(제안용) — 이름순 */
export const usedValues = (rows: Row[], k: string) => [...new Set(rows.flatMap((r) => list(r, k)))].sort();
