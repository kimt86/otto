// 여행 화면의 작은 셈(U38 — 모모 lib travel/travel.ts 를 OTTO 칸에 맞춰 다시 씀). 박·일·기간 글·연도 묶기·찾기·태그·검사.
// OTTO 여행 칸: 여행(title)·시작일(startDate)·종료일(endDate)·장소·태그·비고(note)·본문(bodyMd 마크다운).
import type { Row, Values } from "../model.ts";
import { t } from "../../i18n.ts";

export const str = (r: Row, k: string) => String(r.values[k] ?? "");
export const list = (r: Row, k: string) => (r.values[k] as string[] | null) ?? [];

export const isIsoDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const dayNo = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86_400_000;
/** 2025-05-21 → 2025.5.21 */
const ymd = (iso: string) => `${iso.slice(0, 4)}.${Number(iso.slice(5, 7))}.${Number(iso.slice(8, 10))}`;
const md = (iso: string) => `${Number(iso.slice(5, 7))}.${Number(iso.slice(8, 10))}`;

/** 묵은 밤 수 — 끝이 없거나 시작과 같으면 0, 끝이 시작보다 앞이면 null */
export function nights(start: string, end: string | null): number | null {
  if (!end || end === start) return 0;
  const n = dayNo(end) - dayNo(start);
  return n < 0 ? null : n;
}

/** 4박 5일 / 당일 — 끝이 시작보다 앞이면 null */
export function durationLabel(start: string, end: string | null): string | null {
  const n = nights(start, end);
  return n == null ? null : n === 0 ? t("records.travelDayTrip") : t("records.travelNights", { count: n, days: n + 1 });
}

/** 2025.5.21 – 5.25 · 4박 5일 / 2025.5.21 · 당일 / 해를 넘기면 끝에도 연도 */
export function rangeLabel(start: string | null, end: string | null): string {
  if (!start) return end ? `~ ${ymd(end)}` : t("records.customNoDate");
  const d = durationLabel(start, end);
  if (d === t("records.travelDayTrip")) return `${ymd(start)} · ${d}`;
  if (!end) return ymd(start);
  const to = end.slice(0, 4) === start.slice(0, 4) ? md(end) : ymd(end);
  return `${ymd(start)} – ${to}${d ? ` · ${d}` : ""}`;
}

/** 최신 여행 먼저 — 시작일, 같으면 종료일, 같으면 나중에 만든 것 */
export function newestFirst(a: Row, b: Row): number {
  const [as, bs] = [str(a, "startDate"), str(b, "startDate")];
  if (as !== bs) return as < bs ? 1 : -1;
  const [ae, be] = [str(a, "endDate"), str(b, "endDate")];
  if (ae !== be) return ae < be ? 1 : -1;
  return Number(b.id) - Number(a.id);
}

/** 시작 연도로 묶는다(최신 연도 먼저, 날짜 없는 줄은 맨 뒤) */
export function groupByYear(rows: Row[]): [string, Row[]][] {
  const m = new Map<string, Row[]>();
  for (const r of [...rows].sort(newestFirst)) {
    const y = str(r, "startDate").slice(0, 4) || "날짜 없음"; // i18n-ignore — 묶음 열쇠
    m.set(y, [...(m.get(y) ?? []), r]);
  }
  // i18n-ignore — 묶음 열쇠
  return [...m].sort(([a], [b]) => (a === "날짜 없음" ? 1 : b === "날짜 없음" ? -1 : a < b ? 1 : a > b ? -1 : 0));
}

/** 제목·장소·태그·비고로 찾고, 태그 하나로 거른다 */
export function filterTrips(rows: Row[], q: string, tag: string | null): Row[] {
  const needle = q.trim().toLowerCase();
  return rows.filter((r) => (!tag || list(r, "tags").includes(tag)) && (!needle || [str(r, "title"), str(r, "place"), str(r, "note"), ...list(r, "tags")].some((s) => s.toLowerCase().includes(needle))));
}

/** 쓴 태그 — 많이 쓴 것 먼저 */
export function tagsOf(rows: Row[]): string[] {
  const n = new Map<string, number>();
  for (const r of rows) for (const t of list(r, "tags")) n.set(t, (n.get(t) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ko")).map(([t]) => t);
}

export function validateTrip(v: Values): string[] {
  const errs: string[] = [];
  const start = String(v.startDate ?? "");
  const end = String(v.endDate ?? "");
  if (!String(v.title ?? "").trim()) errs.push(t("records.travelErrTitle"));
  if (!isIsoDate(start)) errs.push(t("records.travelErrStart"));
  if (end && !isIsoDate(end)) errs.push(t("records.travelErrEnd"));
  else if (end && isIsoDate(start) && end < start) errs.push(t("records.travelErrOrder"));
  return errs;
}
