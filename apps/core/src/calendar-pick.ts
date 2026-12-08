// 일정 고르기·거르기 공통 규칙: 모모 홈 「다가오는 일정」(today.ts)·한눈에 「일정」(glance.ts).
// 안경 상태 줄(g2/hud.ts pickNextEvent, 작업 #37)과 같은 규칙이다 — 같은지는 calendar-pick.test.ts 가 맞춰 본다.
//   - 뺄 것: 취소된 일정, 내가 거절한 일정(참석자 중 self 의 응답 declined). 끝난 일정은 끝 시각으로(ended).
//   - 차례: 날짜(진행 중이면 오늘) → 1 진행 중인 짧은 일정(3시간 이하) → 2 오늘 곧 시작할 시간 일정 → 3 진행 중인 긴 일정(9~18 근무)
//     → 4 오늘 종일 → 5 그 뒤 날의 시간 일정 → 6 그 뒤 날의 종일. 진행 중인 것은 늦게 시작한 것, 나머지는 이른 것 먼저,
//     시작이 같으면 끝 이른 것 → 제목 → id(늘 같은 차례).
//   - 받기: Google 은 시작 순으로 주는데 종일·진행 중 일정이 앞에 서서, 10개만 받으면 종일 10개가 다 채워 뒤 시간 일정을 못 받았다(#37) — 넉넉히.

export type CalItem = {
  id?: string;
  status?: string;
  summary?: string;
  start?: { date?: string | null; dateTime?: string | null };
  end?: { date?: string | null; dateTime?: string | null };
  attendees?: { self?: boolean; responseStatus?: string }[];
};

const KST = 9 * 3600_000;
/** 한국 날짜(YYYY-MM-DD) — 캘린더도 Asia/Seoul 로 받는다 */
export const kstDate = (ms: number) => new Date(ms + KST).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** 한 번에 받는 일정 수(안경 HUD_MAX_EVENTS 와 같음) */
export const EVENTS_FETCH_MAX = 100;
/** 이보다 긴 일정(9~18시 근무 등)은 진행 중이어도 오늘 곧 시작할 일정에 밀린다 */
const LONG_MS = 3 * 3600_000;

/** 취소됐거나 내가 거절한 일정 */
export const dropped = (it: CalItem) => it.status === "cancelled" || !!it.attendees?.some((a) => a.self && a.responseStatus === "declined");

export interface CalEvent<T extends CalItem = CalItem> {
  item: T;
  title: string;
  /** 시작(ISO). 종일이면 날짜(YYYY-MM-DD) */
  start: string;
  /** 끝(ISO). 종일이면 끝 날짜(그날은 빼고). 없으면 null */
  end: string | null;
  allDay: boolean;
  /** 지금 하는 중 */
  now: boolean;
  /** 끝남(시간 일정은 끝 시각, 종일은 끝 날짜가 오늘 이하) */
  ended: boolean;
  /** 시작·끝(ms) — 종일은 한국 0시 */
  s: number;
  e: number;
  /** 차례를 매기는 날(한국) — 진행 중이면 오늘 */
  day: string;
  /** 차례 1~6(머리 주석). 끝난 것은 0 */
  rank: number;
}

/** 거른 뒤 한 칸씩 읽기(차례는 아직 안 매김). 시작이 없는 것도 뺀다 */
export function calEvents<T extends CalItem>(items: T[], now: number): CalEvent<T>[] {
  const today = kstDate(now);
  const out: CalEvent<T>[] = [];
  for (const it of items) {
    if (dropped(it)) continue;
    const title = it.summary?.trim() || "(제목 없음)";
    if (it.start?.dateTime) {
      const s = Date.parse(it.start.dateTime);
      const e = Date.parse(it.end?.dateTime ?? it.start.dateTime);
      const ended = !(e > now);
      const started = s <= now;
      const day = started ? today : kstDate(s);
      const rank = ended ? 0 : started ? (e - s > LONG_MS ? 3 : 1) : day === today ? 2 : 5;
      out.push({ item: it, title, start: it.start.dateTime, end: it.end?.dateTime ?? null, allDay: false, now: started && !ended, ended, s, e, day, rank });
    } else if (it.start?.date) {
      const d = it.start.date;
      const end = it.end?.date ?? addDays(d, 1);
      const ended = end <= today;
      const started = d <= today;
      out.push({
        item: it,
        title,
        start: d,
        end: it.end?.date ?? null,
        allDay: true,
        now: started && !ended,
        ended,
        s: Date.parse(`${d}T00:00:00+09:00`),
        e: Date.parse(`${end}T00:00:00+09:00`),
        day: started ? today : d,
        rank: ended ? 0 : started ? 4 : 6,
      });
    }
  }
  return out;
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** 시작이 같을 때: 끝 이른 것 → 제목 → id */
const tie = (a: CalEvent, b: CalEvent) => a.e - b.e || cmp(a.title, b.title) || cmp(a.item.id ?? "", b.item.id ?? "");

/** 다가오는 차례(머리 주석) */
export function byPriority(a: CalEvent, b: CalEvent): number {
  if (a.day !== b.day) return cmp(a.day, b.day);
  if (a.rank !== b.rank) return a.rank - b.rank;
  // 진행 중인 것은 늦게 시작한 것(방금 시작한 것) 먼저
  const byStart = a.rank === 1 || a.rank === 3 ? b.s - a.s : a.s - b.s;
  return byStart || tie(a, b);
}

/** 시간순(지난 일정): 시작 → 끝 → 제목 → id */
export const byTime = (a: CalEvent, b: CalEvent) => a.s - b.s || tie(a, b);

/** 안 끝난 일정, 다가오는 차례로 */
export function upcomingEvents<T extends CalItem>(items: T[], now: number): CalEvent<T>[] {
  return calEvents(items, now)
    .filter((x) => !x.ended)
    .sort(byPriority);
}
