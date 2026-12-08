// OTTO U47: 모모 apps/web/src/nanalog/lib/calendar/calendar.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
// 캘린더 화면의 셈 — 순수 함수(구글 호출 없음). 달력 칸, 반복 일정 펼치기, 다른 앱 기록·구글 일정을 한 모양(CalItem)으로.

import type { Row } from '../store/schema.ts';

/** custom = 만든 앱(색·이름은 앱마다 — CalItem.color·calendar). */
export type Source = 'event' | 'gcal' | 'todo' | 'diary' | 'workout' | 'meal' | 'travel' | 'reading' | 'custom';

/** 달력에 놓이는 것 하나 — 나날로그 일정·구글 일정·다른 앱의 기록. 날짜는 YYYY-MM-DD, 끝은 그날 포함. */
export interface CalItem {
  key: string;
  source: Source;
  title: string;
  start: string;
  end: string;
  time?: string; // "HH:MM" — 없으면 종일
  endTime?: string;
  place?: string;
  note?: string;
  /** 누르면 갈 곳 — 앱 주소(#/…) 또는 바깥 주소(구글 캘린더). */
  href?: string;
  done?: boolean;
  /** 색 — 구글 캘린더마다 다르다. 없으면 출처 색. */
  color?: string;
  /** 나날로그 일정이면 그 줄(고치기), 구글 일정이면 캘린더 이름. */
  row?: Row;
  calendar?: string;
}

export const SOURCE_LABEL: Record<Source, string> = {
  event: '일정',
  gcal: '구글 캘린더',
  todo: '할 일',
  diary: '일기',
  workout: '운동',
  meal: '식사',
  travel: '여행',
  reading: '독서',
  custom: '만든 앱',
};
export const SOURCE_HUE: Record<Source, string> = {
  event: 'var(--hue-calendar)',
  gcal: 'var(--hue-calendar)',
  todo: 'var(--hue-todo)',
  diary: 'var(--hue-diary)',
  workout: 'var(--hue-workout)',
  meal: 'var(--hue-meal)',
  travel: 'var(--hue-travel)',
  reading: 'var(--hue-reading)',
  custom: 'var(--hue-ai)',
};

const s = (r: Row, k: string) => String(r.values[k] ?? '');
const n = (r: Row, k: string) => (typeof r.values[k] === 'number' ? (r.values[k] as number) : null);

export function addDays(iso: string, by: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
}
const dow = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

/** 달("2026-10")의 달력 칸 — 일요일부터, 앞뒤 달의 날로 주를 채운다(4~6주). */
export function monthGrid(month: string): string[][] {
  const first = `${month}-01`;
  const last = addDays(`${shiftMonthIso(month, 1)}-01`, -1);
  let day = addDays(first, -dow(first));
  const weeks: string[][] = [];
  while (day <= last) {
    const w: string[] = [];
    for (let i = 0; i < 7; i++) w.push((day = i ? addDays(day, 1) : day));
    weeks.push(w);
    day = addDays(day, 1);
  }
  return weeks;
}

export function shiftMonthIso(month: string, by: number): string {
  const y = +month.slice(0, 4);
  const m = +month.slice(5, 7) - 1 + by;
  const yy = y + Math.floor(m / 12);
  return `${yy}-${String(((m % 12) + 12) % 12 + 1).padStart(2, '0')}`;
}

// ---------- 나날로그 일정 ----------

/** 일정 줄 → 달력 것들. 반복이면 [from, to] 안에서 펼친다(매달 31일처럼 없는 날은 건너뛴다). */
export function fromEvents(rows: Row[], from: string, to: string): CalItem[] {
  const out: CalItem[] = [];
  for (const r of rows) {
    const start = s(r, 'start');
    if (!start) continue;
    const end = s(r, 'end') && s(r, 'end') >= start ? s(r, 'end') : start;
    const span = daysBetween(start, end);
    const base: Omit<CalItem, 'key' | 'start' | 'end'> = {
      source: 'event',
      title: s(r, 'title') || '(제목 없음)',
      time: s(r, 'startTime') || undefined,
      endTime: s(r, 'endTime') || undefined,
      place: s(r, 'place') || undefined,
      note: s(r, 'note') || undefined,
      row: r,
    };
    for (const d of occurrences(start, s(r, 'repeat'), addDays(from, -span), to))
      out.push({ ...base, key: `event-${r.id || r.row}-${d}`, start: d, end: addDays(d, span) });
  }
  return out;
}

/** 반복 일정이 [from, to] 에 시작하는 날들. 반복이 없으면 그 하루(범위와 겹칠 때). */
export function occurrences(start: string, repeat: string, from: string, to: string): string[] {
  if (!['매주', '매달', '매년'].includes(repeat)) return start >= from && start <= to ? [start] : [];
  const out: string[] = [];
  const [y, m, d] = [+start.slice(0, 4), +start.slice(5, 7), +start.slice(8, 10)];
  for (let i = 0; i < 2000; i++) {
    let day: string | null;
    if (repeat === '매주') day = addDays(start, i * 7);
    else {
      const mm = repeat === '매달' ? m - 1 + i : m - 1;
      const yy = repeat === '매달' ? y + Math.floor(mm / 12) : y + i;
      const mon = ((mm % 12) + 12) % 12;
      const iso = `${yy}-${String(mon + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      day = new Date(`${iso}T00:00:00Z`).getUTCDate() === d ? iso : null; // 없는 날(2월 30일 등)은 건너뛴다
    }
    if (day && day > to) break;
    if (day && day >= from) out.push(day);
  }
  return out;
}

// ---------- 다른 앱의 기록 ----------

export interface Sources {
  todo?: Row[];
  diary?: Row[];
  runs?: Row[];
  weights?: Row[];
  body?: Row[];
  meals?: Row[];
  trips?: Row[];
  books?: Row[];
}

const one = (source: Source, key: string, day: string, title: string, href: string, extra: Partial<CalItem> = {}): CalItem => ({
  key,
  source,
  title,
  start: day,
  end: day,
  href,
  ...extra,
});

/** 다른 앱의 기록 → 달력 것들(범위 안만). 식사는 하루에 하나로 묶는다. */
export function fromRecords(src: Sources, from: string, to: string): CalItem[] {
  const out: CalItem[] = [];
  const inRange = (d: string) => !!d && d >= from && d <= to;
  for (const r of src.todo ?? []) {
    const d = s(r, 'due');
    if (inRange(d)) out.push(one('todo', `todo-${r.id}`, d, s(r, 'title') || '(할 일)', '#/todo', { time: s(r, 'time') || undefined, done: r.values.done === true }));
  }
  for (const r of src.diary ?? []) {
    const d = s(r, 'date');
    if (inRange(d)) out.push(one('diary', `diary-${r.id}`, d, s(r, 'title') || '일기', r.id ? `#/diary/e/${encodeURIComponent(r.id)}` : '#/diary'));
  }
  for (const r of src.runs ?? []) {
    const d = s(r, 'date');
    const km = n(r, 'distance');
    if (inRange(d)) out.push(one('workout', `run-${r.id}`, d, km != null ? `러닝 ${Math.round(km * 100) / 100}km` : '러닝', '#/workout/run'));
  }
  for (const r of src.weights ?? []) {
    const d = s(r, 'date');
    // 옛 기록은 제목 칸에 날짜만 적힌 것이 많다 — 그러면 '웨이트'.
    const title = s(r, 'title') && !/^\d{4}-\d\d-\d\d$/.test(s(r, 'title')) ? s(r, 'title') : '웨이트';
    if (inRange(d)) out.push(one('workout', `weight-${r.id}`, d, title, r.id ? `#/workout/weight/e/${encodeURIComponent(r.id)}` : '#/workout/weight'));
  }
  for (const r of src.body ?? []) {
    const d = s(r, 'date');
    const kg = n(r, 'weight');
    if (inRange(d)) out.push(one('workout', `body-${r.id}`, d, kg != null ? `체중 ${kg}kg` : '체성분', '#/workout/body'));
  }
  const meals = new Map<string, { count: number; kcal: number }>();
  for (const r of src.meals ?? []) {
    const d = s(r, 'date');
    if (!inRange(d)) continue;
    const m = meals.get(d) ?? { count: 0, kcal: 0 };
    m.count += 1;
    m.kcal += n(r, 'kcal') ?? 0;
    meals.set(d, m);
  }
  for (const [d, m] of meals) out.push(one('meal', `meal-${d}`, d, `식사 ${m.count}번${m.kcal ? ` · ${Math.round(m.kcal).toLocaleString()}kcal` : ''}`, '#/meal'));
  for (const r of src.trips ?? []) {
    const start = s(r, 'start');
    const end = s(r, 'end') && s(r, 'end') >= start ? s(r, 'end') : start;
    if (start && start <= to && end >= from)
      out.push({ key: `trip-${r.id}`, source: 'travel', title: s(r, 'title') || '여행', start, end, href: r.id ? `#/travel/e/${encodeURIComponent(r.id)}` : '#/travel' });
  }
  for (const r of src.books ?? []) {
    const d = s(r, 'finished');
    if (inRange(d)) out.push(one('reading', `book-${r.id}`, d, `완독 · ${s(r, 'title') || '책'}`, '#/reading'));
  }
  return out;
}

// ---------- 구글 캘린더 ----------

/** 구글 일정(필요한 것만). 종일이면 date, 아니면 dateTime(시간대 포함). 종일의 end.date 는 다음 날(그날 미포함). */
export interface GEvent {
  id: string;
  summary?: string;
  location?: string;
  description?: string;
  htmlLink?: string;
  status?: string;
  start?: { date?: string; dateTime?: string };
  end?: { date?: string; dateTime?: string };
}

/** dateTime(ISO, 시간대 포함) → 이 기기 시간대의 [날짜, "HH:MM"]. */
export function localParts(dt: string): [string, string] {
  const d = new Date(dt);
  const p = (x: number) => String(x).padStart(2, '0');
  return [`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, `${p(d.getHours())}:${p(d.getMinutes())}`];
}

export function fromGoogle(ev: GEvent, cal: { id: string; name: string; color?: string }): CalItem | null {
  if (ev.status === 'cancelled' || !ev.start) return null;
  const base = {
    key: `gcal-${cal.id}-${ev.id}`,
    source: 'gcal' as const,
    title: ev.summary?.trim() || '(제목 없음)',
    place: ev.location || undefined,
    note: ev.description || undefined,
    href: ev.htmlLink,
    color: cal.color,
    calendar: cal.name,
  };
  if (ev.start.date) {
    const end = ev.end?.date ? addDays(ev.end.date, -1) : ev.start.date;
    return { ...base, start: ev.start.date, end: end < ev.start.date ? ev.start.date : end };
  }
  if (!ev.start.dateTime) return null;
  const [sd, st] = localParts(ev.start.dateTime);
  const [ed, et] = ev.end?.dateTime ? localParts(ev.end.dateTime) : [sd, st];
  // 자정에 끝나는 일정(23:00~00:00)은 다음 날로 넘기지 않는다.
  const endDay = et === '00:00' && ed > sd ? addDays(ed, -1) : ed;
  return { ...base, start: sd, end: endDay, time: st, endTime: et };
}

/** 나날로그 일정 입력 → 구글 일정 본문. 종일이면 end 는 다음 날. */
export function toGoogle(
  v: { title: string; start: string; end?: string | null; startTime?: string | null; endTime?: string | null; place?: string; note?: string; repeat?: string | null },
  timeZone: string,
): object {
  const end = v.end && v.end >= v.start ? v.end : v.start;
  const rule = { 매주: 'WEEKLY', 매달: 'MONTHLY', 매년: 'YEARLY' }[v.repeat ?? ''];
  const when = v.startTime
    ? (() => {
        // 끝 시각이 없으면 한 시간짜리.
        const endTime = v.endTime || plusHour(v.startTime);
        const endDay = !v.endTime && endTime < v.startTime ? addDays(end, 1) : end;
        return { start: { dateTime: `${v.start}T${v.startTime}:00`, timeZone }, end: { dateTime: `${endDay}T${endTime}:00`, timeZone } };
      })()
    : { start: { date: v.start }, end: { date: addDays(end, 1) } };
  return {
    summary: v.title,
    ...(v.place ? { location: v.place } : {}),
    ...(v.note ? { description: v.note } : {}),
    ...when,
    ...(rule ? { recurrence: [`RRULE:FREQ=${rule}`] } : {}),
  };
}

const plusHour = (t: string) => `${String((+t.slice(0, 2) + 1) % 24).padStart(2, '0')}:${t.slice(3, 5)}`;

// ---------- 하루 ----------

/** 그날에 걸친 것들 — 여러 날짜리·종일 먼저, 그다음 시각 순, 끝낸 할 일은 맨 뒤. */
export function itemsOn(items: CalItem[], day: string): CalItem[] {
  return items
    .filter((it) => it.start <= day && it.end >= day)
    .sort(
      (a, b) =>
        Number(!!a.done) - Number(!!b.done) ||
        Number(a.start === a.end) - Number(b.start === b.end) ||
        Number(!!a.time) - Number(!!b.time) ||
        (a.time ?? '').localeCompare(b.time ?? '') ||
        ORDER.indexOf(a.source) - ORDER.indexOf(b.source) ||
        a.title.localeCompare(b.title, 'ko'),
    );
}
const ORDER: Source[] = ['event', 'gcal', 'todo', 'travel', 'diary', 'workout', 'meal', 'reading'];

/** 시각 글자 — "15:00" · "15:00–16:30" · 여러 날이면 "10.19 15:00 ~ 10.21". */
export function timeLabel(it: CalItem): string {
  const md = (iso: string) => `${Number(iso.slice(5, 7))}.${Number(iso.slice(8))}`;
  if (it.start !== it.end) return `${md(it.start)}${it.time ? ` ${it.time}` : ''} ~ ${md(it.end)}${it.endTime ? ` ${it.endTime}` : ''}`;
  if (!it.time) return '종일';
  return it.endTime && it.endTime !== it.time ? `${it.time}–${it.endTime}` : it.time;
}
