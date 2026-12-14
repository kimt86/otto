// 기록 캘린더 화면에 얹을 Google 캘린더 일정(G1-2 — 모모 web nanalog lib calendar/calendar.ts fromGoogle 을 core 로 옮김). 읽기만.
// GET /api/calendar/events?from&to(api/google.ts)가 기본 캘린더(primary — 오늘 탭·안경과 같은 곳)의 [from, to] 일정을 이 모양으로 준다.
//   - 날짜·시각은 주인 시간대(기본 KST, @otto/shared/tz)로 자른다(모모는 기기 시간대 — OTTO 는 오늘 탭·브리핑이 모두 주인 시간대 날짜라 맞춤).
//   - 종일 일정의 end.date 는 다음 날(그날 뺌)이라 하루 당긴다. 자정에 끝나는 시각 일정(23:00~00:00)은 다음 날로 넘기지 않는다.
//   - 취소·내가 거절한 일정은 뺀다(calendar-pick dropped — 오늘 탭과 같은 거르기).
// 받기 개수: Google 은 시작 순으로 주어 개수가 작으면 종일·긴 일정이 칸을 채워 뒤 날 일정이 빠진다(모모 NOTES 2026-10-20 · calendar-pick 머리 주석).
//   그래서 한 번에 RANGE_FETCH_MAX(Google 상한 2500)까지 받고, 꽉 차면 truncated 로 알린다.
import { localHm, zonedMs } from "@otto/shared/tz";
import { addDays, dropped, kstDate, type CalItem } from "../calendar-pick.ts";
import { t } from "../i18n.ts";

/** 한 번에 받는 일정 수 — Google events.list maxResults 상한 */
export const RANGE_FETCH_MAX = 2500;
/** 한 번에 볼 수 있는 날 수(달력 6주 + 여유) */
export const RANGE_MAX_DAYS = 62;

/** 달력에 놓일 Google 일정 하나. 날짜는 YYYY-MM-DD(끝은 그날 포함), 시각은 HH:MM(없으면 종일) */
export interface RangeEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  time?: string;
  endTime?: string;
  place?: string;
  /** Google 캘린더에서 열기 */
  href?: string;
}

export type GoogleRangeItem = CalItem & { location?: string; htmlLink?: string };

/** dateTime(시간대 포함) → 한국 [날짜, HH:MM] */
export function kstParts(dt: string): [string, string] {
  const ms = Date.parse(dt);
  return [kstDate(ms), localHm(ms)];
}

/** Google 일정 하나 → 달력 것(못 쓰는 것은 null) */
export function fromGoogle(ev: GoogleRangeItem): RangeEvent | null {
  if (dropped(ev) || !ev.start) return null;
  const base: Omit<RangeEvent, "start" | "end"> = {
    id: ev.id ?? "",
    title: ev.summary?.trim() || t("coreWork.recordsNoTitle"),
    ...(ev.location ? { place: ev.location } : {}),
    ...(ev.htmlLink && /^https:\/\//.test(ev.htmlLink) ? { href: ev.htmlLink } : {}),
  };
  if (ev.start.date) {
    const end = ev.end?.date ? addDays(ev.end.date, -1) : ev.start.date;
    return { ...base, start: ev.start.date, end: end < ev.start.date ? ev.start.date : end };
  }
  if (!ev.start.dateTime || Number.isNaN(Date.parse(ev.start.dateTime))) return null;
  const [sd, st] = kstParts(ev.start.dateTime);
  const [ed, et] = ev.end?.dateTime && !Number.isNaN(Date.parse(ev.end.dateTime)) ? kstParts(ev.end.dateTime) : [sd, st];
  const endDay = et === "00:00" && ed > sd ? addDays(ed, -1) : ed;
  return { ...base, start: sd, end: endDay < sd ? sd : endDay, time: st, endTime: et };
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** from·to(YYYY-MM-DD, 양 끝 포함) 확인 → Google timeMin·timeMax(한국 0시). 잘못이면 까닭 글 */
export function rangeOf(from: string | undefined, to: string | undefined): { timeMin: string; timeMax: string } | string {
  if (!from || !to || !ISO.test(from) || !ISO.test(to) || Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(to))) return t("coreWork.recordsRangeErrDay");
  if (to < from) return t("coreWork.recordsRangeErrOrder");
  if ((Date.parse(to) - Date.parse(from)) / 86_400_000 + 1 > RANGE_MAX_DAYS) return t("coreWork.recordsRangeErrMax", { max: RANGE_MAX_DAYS });
  return { timeMin: new Date(zonedMs(from)).toISOString(), timeMax: new Date(zonedMs(addDays(to, 1))).toISOString() };
}

/** 받은 목록 → 달력 것들(못 쓰는 것 뺌) */
export const rangeEvents = (items: GoogleRangeItem[]): RangeEvent[] => items.map(fromGoogle).filter((x): x is RangeEvent => x !== null);
