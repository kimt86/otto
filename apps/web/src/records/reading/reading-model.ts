// 독서 화면의 작은 셈(U38 — 모모 lib reading/reading.ts 를 OTTO 칸에 맞춰 다시 씀). 줄 세우기·상태별 개수·올해 완독·찾기·기간.
// OTTO 독서 상태는 영어 코드(reading·want·done·paused·dropped), 화면 글은 레지스트리 라벨.
import type { Row } from "../model.ts";
import { t } from "../../i18n.ts";

export const str = (r: Row, k: string) => String(r.values[k] ?? "");
export const numOf = (r: Row, k: string): number | null => {
  const v = r.values[k];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
};

export const STATUS_ORDER = ["reading", "want", "done", "paused", "dropped"];
export const STATUS_LABEL: Record<string, string> = {
  get reading() {
    return t("records.readingStatusReading");
  },
  get want() {
    return t("records.readingStatusWant");
  },
  get done() {
    return t("records.readingStatusDone");
  },
  get paused() {
    return t("records.readingStatusPaused");
  },
  get dropped() {
    return t("records.readingStatusDropped");
  },
};

/** 빈 날짜는 뒤로, 있으면 최근 먼저 */
const dateDesc = (a: string, b: string) => (a === b ? 0 : !a ? 1 : !b ? -1 : a < b ? 1 : -1);

/** 읽는 중 먼저 → 완독일 최근 순 → 시작일 최근 순 → 제목 */
export function sortBooks(rows: Row[]): Row[] {
  const reading = (r: Row) => (str(r, "status") === "reading" ? 0 : 1);
  return [...rows].sort((a, b) => reading(a) - reading(b) || dateDesc(str(a, "finished"), str(b, "finished")) || dateDesc(str(a, "started"), str(b, "started")) || str(a, "title").localeCompare(str(b, "title"), "ko"));
}

/** 상태마다 몇 권 — 목록의 상태는 0 이어도 키가 있다 */
export function statusCounts(rows: Row[]): Record<string, number> {
  const out: Record<string, number> = Object.fromEntries(STATUS_ORDER.map((s) => [s, 0]));
  for (const r of rows) {
    const s = str(r, "status");
    if (s) out[s] = (out[s] ?? 0) + 1;
  }
  return out;
}

/** 그 해에 다 읽은 책 — 완독일로 센다 */
export const finishedIn = (rows: Row[], year: string) => rows.filter((r) => str(r, "finished").startsWith(`${year}-`)).length;

/** 상태('' = 전체)와 찾는 말(제목·저자)로 거른다 */
export function filterBooks(rows: Row[], status: string, q: string): Row[] {
  const needle = q.trim().toLowerCase();
  return rows.filter((r) => (!status || str(r, "status") === status) && (!needle || [str(r, "title"), str(r, "author")].some((s) => s.toLowerCase().includes(needle))));
}

/** 2026-03-02 → 2026.3.2 */
export const dotDate = (iso: string) => (iso ? `${iso.slice(0, 4)}.${Number(iso.slice(5, 7))}.${Number(iso.slice(8, 10))}` : "");

/** 시작일 ~ 완독일. 둘 다 없으면 '' */
export function period(started: string, finished: string): string {
  if (!started && !finished) return "";
  if (started === finished) return dotDate(started);
  return `${dotDate(started)} ~ ${dotDate(finished)}`.trim();
}

/** 상태를 바꿀 때 날짜 채우기 — 완독이면 완독일을, 읽는 중이면 시작일을 오늘로(비어 있을 때만) */
export function pickStatus(s: string, dates: { started: string; finished: string }, today: string): { started: string; finished: string } {
  return { started: s === "reading" && !dates.started ? today : dates.started, finished: s === "done" && !dates.finished ? today : dates.finished };
}
