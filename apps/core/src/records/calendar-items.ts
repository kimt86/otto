// 기록 캘린더(rec_calendar) 일정 → Google 일정 모양(CalItem) — 한 곳(G2-1).
// 오늘 탭 「오늘 일정」(today/service.ts)·아침 브리핑 재료(modules/briefings.ts)·일정 전 준비(modules/reviews.ts)가 같은 셈을 쓴다.
// 반복·기간 펼침은 @otto/shared/calendar-repeat(웹 기록 캘린더와 같은 셈) — 여기서 규칙을 다시 쓰지 않는다.
//   - 시각 있음: 시작 = 번 시작일 + 시작 시각(주인 시간대 오프셋, 서울 +09:00), 끝 = 번 종료일 + 종료 시각(없거나 시작보다 이르면 끝 없음).
//   - 종일: 시작 = 번 시작일, 끝 = 번 종료일 다음 날(Google 종일과 같은 「그날 뺌」).
//   - id = record-<기록 번호>-<번 시작일>(반복 번마다 다름). Google 일정 id 는 base32hex 라 「-」가 없어 겹치지 않는다.
import { zonedIso, zonedMs } from "@otto/shared/tz";
import { spanOn, spansIn } from "@otto/shared/calendar-repeat";
import { addDays, kstDate, type CalItem } from "../calendar-pick.ts";
import type { Services } from "../core.ts";
import { t } from "../i18n.ts";

/** 기록 캘린더 한 줄(core RecordRow 의 일정 칸) */
export interface RecordEventRow {
  id: number;
  title?: unknown;
  date?: unknown;
  startTime?: unknown;
  endDate?: unknown;
  endTime?: unknown;
  repeat?: unknown;
}

/** Google 일정 모양 + 출처(기록 일정만 붙음) — calendar-pick 거르기·차례를 Google 과 함께 쓴다 */
export type RecordCalItem = CalItem & { source?: "google" | "record"; recordId?: number };

const TIME = /^\d{2}:\d{2}$/;
const str = (v: unknown) => (typeof v === "string" ? v : "");

function itemOf(r: RecordEventRow, span: { start: string; end: string }): RecordCalItem {
  const base = { id: `record-${r.id}-${span.start}`, summary: str(r.title).trim() || t("coreWork.recordsNoTitle"), source: "record" as const, recordId: r.id };
  const st = str(r.startTime);
  if (TIME.test(st)) {
    const start = zonedIso(span.start, st);
    const et = str(r.endTime);
    const end = TIME.test(et) ? zonedIso(span.end, et) : null;
    return { ...base, start: { dateTime: start }, ...(end && Date.parse(end) > Date.parse(start) ? { end: { dateTime: end } } : {}) };
  }
  return { ...base, start: { date: span.start }, end: { date: addDays(span.end, 1) } };
}

const datesOf = (r: RecordEventRow) => ({ date: str(r.date), endDate: str(r.endDate) || null, repeat: r.repeat });

/** 그날(한국)의 번 — 일정마다 하나(오늘 탭 G1-2 그대로) */
export function recordCalItems(rows: RecordEventRow[], day: string): RecordCalItem[] {
  const out: RecordCalItem[] = [];
  for (const r of rows) {
    const span = spanOn(datesOf(r), day);
    if (span) out.push(itemOf(r, span));
  }
  return out;
}

/** [from, to](한국 날짜, 양 끝 포함)에 걸친 번 모두 — 일정 전 준비처럼 날을 넘는 창(자정 앞뒤·지난 90일)에 쓴다 */
export function recordCalItemsBetween(rows: RecordEventRow[], from: string, to: string): RecordCalItem[] {
  const out: RecordCalItem[] = [];
  for (const r of rows) for (const span of spansIn(datesOf(r), from, to)) out.push(itemOf(r, span));
  return out;
}

/** 시작 시각(ms) — 종일은 그날 한국 0시. 시작이 없으면 NaN */
export const startMs = (it: CalItem) =>
  it.start?.dateTime ? Date.parse(it.start.dateTime) : it.start?.date ? zonedMs(it.start.date) : NaN;

/** 시작 순으로 합치기(같으면 넣은 차례 그대로 — Google 먼저) */
export const byStart = <T extends CalItem>(items: T[]): T[] => items.map((it, i) => ({ it, i, s: startMs(it) })).sort((a, b) => a.s - b.s || a.i - b.i).map((x) => x.it);

/** 기록 캘린더에서 시작일이 to 이하인 줄(최근 5000) — 기록 모듈·캘린더 앱이 없으면 빈 목록. DB 라 받아 두지 않고 부를 때마다 */
export function recordEventRows(services: Services, to: string): RecordEventRow[] {
  const r = services.get("records");
  if (!r || !services.get("records.registry")?.get("calendar")) return [];
  return r.list("calendar", { to, limit: 5000 });
}

/** 그 사이(ms)에 걸칠 수 있는 기록 일정 — 한국 날짜로 펼친 뒤 고르기는 부르는 쪽이(시작이 창 안인지 등) */
export function recordItemsIn(services: Services, fromMs: number, toMs: number): RecordCalItem[] {
  const from = kstDate(fromMs);
  const to = kstDate(toMs);
  return recordCalItemsBetween(recordEventRows(services, to), from, to);
}
