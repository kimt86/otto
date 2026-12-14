// 캘린더 화면의 셈(U37b — 모모 lib calendar/calendar.ts 의 달력 셈을 OTTO 일정 칸에 맞춰 다시 씀, G1-2 — 다른 기록·Google 일정 얹기를 되살림). 화면에서 떼어 시험한다.
// 일정 칸: 일정(title)·시작일(date)·시작 시각·종료일(endDate)·종료 시각·장소·반복(weekly·monthly·yearly)·메모.
// 한 달력에 놓이는 것(CalItem): 일정 기록(event — 반복·기간 펼침은 @otto/shared/calendar-repeat, core 오늘 탭과 같은 셈) +
//   날짜 있는 다른 기록(일기·운동·식사·여행·완독·직접 만든 앱 — 모모 fromRecords·customCalItems) + Google 캘린더 일정(gcal — 읽기만, core 가 한국 날짜로 잘라 줌).
// 종류 켜고 끄기는 이 기기에만(localStorage otto-cal-hidden). 일정 기록은 늘 보인다(모모와 같음).
// 모모와 다른 점: 할 일 마감은 얹지 않는다(OTTO 할 일은 오늘 탭 — 기록 앱이 아님), Google 은 기본 캘린더 하나(캘린더마다 켜고 끄기 없음 — open-items G1-2).
import { spanOn, spansIn } from "@otto/shared/calendar-repeat";
import { tabPathHash } from "../../nav.ts";
import { language, t } from "../../i18n.ts";
import type { Row } from "../model.ts";

export const str = (r: Row, k: string) => String(r.values[k] ?? "");
const num = (r: Row, k: string) => (typeof r.values[k] === "number" ? (r.values[k] as number) : null);

export const pad = (n: number) => String(n).padStart(2, "0");
export const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const parts = (s: string): [number, number, number] => [Number(s.slice(0, 4)), Number(s.slice(5, 7)), Number(s.slice(8, 10))];
/** 날짜 글 → 요일 번호(0=일) — 시각대에 안 흔들리게 UTC 로 */
export const weekdayOf = (s: string) => {
  const [y, m, d] = parts(s);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};

/** 「2026년 12월」 · en 「December 2026」 */
export const monthLabel = (m: string) =>
  t("records.calMonth", {
    y: m.slice(0, 4),
    m: language() === "en" ? new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(Date.UTC(2000, Number(m.slice(5, 7)) - 1, 1)) : Number(m.slice(5, 7)),
  });
export function shiftMonth(m: string, delta: number): string {
  const n = Number(m.slice(0, 4)) * 12 + (Number(m.slice(5, 7)) - 1) + delta;
  return `${Math.floor(n / 12)}-${pad((n % 12) + 1)}`;
}
export const daysIn = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();

/** 달력 칸 — 그 달 1일이 든 주의 일요일부터 마지막 날이 든 주의 토요일까지(날짜 글). 앞뒤 달 날짜도 들어간다 */
export function monthCells(m: string): { date: string; inMonth: boolean }[] {
  const first = `${m}-01`;
  const lead = weekdayOf(first);
  const total = Math.ceil((lead + daysIn(m)) / 7) * 7;
  const start = Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1, 1 - lead);
  return Array.from({ length: total }, (_, i) => {
    const d = new Date(start + i * 86_400_000);
    const date = iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
    return { date, inMonth: date.startsWith(m) };
  });
}

/** 달력이 보이는 범위(첫 칸 ~ 끝 칸) — 다른 기록·Google 을 이 범위로 받는다 */
export function monthRange(m: string): { from: string; to: string } {
  const cells = monthCells(m);
  return { from: cells[0]!.date, to: cells.at(-1)!.date };
}

const datesOf = (r: Row) => ({ date: str(r, "date"), endDate: str(r, "endDate") || null, repeat: str(r, "repeat") });

/** 그날에 이 일정이 있나 — 시작일~종료일(없으면 하루), 반복이면 시작일 뒤로 매주(같은 요일)·매달(같은 날짜)·매년(같은 월일), 번마다 같은 길이 */
export function occursOn(r: Row, day: string): boolean {
  return spanOn(datesOf(r), day) !== null;
}

/** 그날 일정들 — 종일(시각 없음)이 먼저, 그다음 시작 시각 순 */
export function eventsOn(rows: Row[], day: string): Row[] {
  return rows.filter((r) => occursOn(r, day)).sort((a, b) => (str(a, "startTime") || "").localeCompare(str(b, "startTime") || "") || Number(a.id) - Number(b.id));
}

/** 일정 시각 글 — 「09:00~10:30」 · 「09:00」 · 종일은 빈 글 */
export function timeText(r: Row): string {
  const [s, e] = [str(r, "startTime"), str(r, "endTime")];
  return s && e ? `${s}~${e}` : s || "";
}

// ── 한 달력에 얹기(G1-2) ─────────────────────────────

/** 종류 — event 일정 기록 · gcal Google 캘린더 · 기록 앱 이름 · custom 직접 만든 앱 */
export type Source = "event" | "gcal" | "diary" | "workout" | "meal" | "travel" | "reading" | "custom";

/** 달력에 놓이는 것 하나. 날짜는 YYYY-MM-DD, 끝은 그날 포함 */
export interface CalItem {
  key: string;
  source: Source;
  title: string;
  start: string;
  end: string;
  /** HH:MM — 없으면 종일 */
  time?: string;
  endTime?: string;
  place?: string;
  /** 누르면 갈 곳 — 기록 앱 주소(#/records/…) 또는 Google 캘린더(https) */
  href?: string;
  /** 색(직접 만든 앱은 앱마다). 없으면 종류 색 */
  color?: string;
  /** 일정 기록이면 그 줄(고치기·지우기) */
  row?: Row;
}

export const SOURCE_LABEL: Record<Source, string> = {
  get event() {
    return t("records.calSrcEvent");
  },
  get gcal() {
    return t("records.calSrcGcal");
  },
  get diary() {
    return t("records.calSrcDiary");
  },
  get workout() {
    return t("records.calSrcWorkout");
  },
  get meal() {
    return t("records.calSrcMeal");
  },
  get travel() {
    return t("records.calSrcTravel");
  },
  get reading() {
    return t("records.calSrcReading");
  },
  get custom() {
    return t("records.calSrcCustom");
  },
};
export const SOURCE_HUE: Record<Source, string> = {
  event: "var(--hue-calendar)",
  gcal: "var(--hue-calendar)",
  diary: "var(--hue-diary)",
  workout: "var(--hue-workout)",
  meal: "var(--hue-meal)",
  travel: "var(--hue-travel)",
  reading: "var(--hue-reading)",
  custom: "var(--seal)",
};

/** 켜고 끄는 종류(일정 기록은 늘 보인다) */
export const FILTERS: Source[] = ["gcal", "diary", "workout", "meal", "travel", "reading", "custom"];
/** 얹는 레지스트리 기록 앱(가계부·메모·영상 글은 얹지 않음 — 모모와 같음) */
export const OVERLAY_APPS = ["diary", "workout", "meal", "travel", "reading"] as const;
export type OverlayApp = (typeof OVERLAY_APPS)[number];
export type Overlay = Partial<Record<OverlayApp, Row[]>>;

/** 일정 기록 → 달력 것들. 반복이면 [from, to] 안에서 펼치고, 앞에서 시작해 이 범위에 걸친 기간 일정도 든다 */
export function fromEvents(rows: Row[], from: string, to: string): CalItem[] {
  const out: CalItem[] = [];
  for (const r of rows) {
    const base = {
      source: "event" as const,
      title: str(r, "title") || t("records.calUntitledEvent"),
      ...(str(r, "startTime") ? { time: str(r, "startTime") } : {}),
      ...(str(r, "endTime") ? { endTime: str(r, "endTime") } : {}),
      ...(str(r, "place") ? { place: str(r, "place") } : {}),
      row: r,
    };
    for (const s of spansIn(datesOf(r), from, to)) out.push({ ...base, key: `event-${r.id}-${s.start}`, start: s.start, end: s.end });
  }
  return out;
}

const one = (source: Source, key: string, day: string, title: string, href: string, extra: Partial<CalItem> = {}): CalItem => ({ key, source, title, start: day, end: day, href, ...extra });
const href = (app: string, id?: string) => (id ? tabPathHash("records", app, "e", id) : tabPathHash("records", app));
const round2 = (n: number) => Math.round(n * 100) / 100;

/** 다른 기록 → 달력 것들(범위 안만). 식사는 하루에 하나로 묶는다(모모 fromRecords 를 OTTO 칸으로) */
export function fromRecords(src: Overlay, from: string, to: string): CalItem[] {
  const out: CalItem[] = [];
  const inRange = (d: string) => !!d && d >= from && d <= to;
  for (const r of src.diary ?? []) {
    const d = str(r, "date");
    if (inRange(d)) out.push(one("diary", `diary-${r.id}`, d, str(r, "title") || t("records.calSrcDiary"), href("diary", r.id)));
  }
  for (const r of src.workout ?? []) {
    const d = str(r, "date");
    if (!inRange(d)) continue;
    const kind = str(r, "kind");
    const km = num(r, "distanceM");
    const kg = num(r, "weightKg");
    const title =
      kind === "run"
        ? km !== null
          ? t("records.calRunKm", { km: round2(km / 1000) })
          : t("records.calRun")
        : kind === "body"
          ? kg !== null
            ? t("records.calWeightKg", { kg })
            : t("records.calBody")
          : str(r, "title") || (kind === "weight" ? t("records.calWeights") : t("records.calSrcWorkout"));
    out.push(one("workout", `workout-${r.id}`, d, title, href("workout"), str(r, "startTime") ? { time: str(r, "startTime") } : {}));
  }
  const meals = new Map<string, { count: number; kcal: number }>();
  for (const r of src.meal ?? []) {
    const d = str(r, "date");
    if (!inRange(d)) continue;
    const m = meals.get(d) ?? { count: 0, kcal: 0 };
    m.count += 1;
    m.kcal += num(r, "kcal") ?? 0;
    meals.set(d, m);
  }
  for (const [d, m] of meals) out.push(one("meal", `meal-${d}`, d, t("records.calMeals", { count: m.count }) + (m.kcal ? ` · ${Math.round(m.kcal).toLocaleString(language() === "en" ? "en-US" : "ko-KR")}kcal` : ""), href("meal")));
  for (const r of src.travel ?? []) {
    const start = str(r, "startDate");
    const end = str(r, "endDate") && str(r, "endDate") >= start ? str(r, "endDate") : start;
    if (start && start <= to && end >= from) out.push({ key: `travel-${r.id}`, source: "travel", title: str(r, "title") || t("records.calSrcTravel"), start, end, href: href("travel", r.id) });
  }
  for (const r of src.reading ?? []) {
    const d = str(r, "finished");
    if (inRange(d)) out.push(one("reading", `reading-${r.id}`, d, t("records.calFinished", { title: str(r, "title") || t("records.calBook") }), href("reading")));
  }
  return out;
}

/** 직접 만든 앱 한 개의 날짜 있는 줄(core custom_rows.date) */
export interface CustomPart {
  id: number;
  name: string;
  color: string;
  dates: (string | null)[];
}

/** 직접 만든 앱 → 날마다 하나(「물 마시기」 · 「물 마시기 3개」) */
export function customItems(parts: CustomPart[], from: string, to: string): CalItem[] {
  const out: CalItem[] = [];
  for (const p of parts) {
    const by = new Map<string, number>();
    for (const d of p.dates) if (d && d >= from && d <= to) by.set(d, (by.get(d) ?? 0) + 1);
    for (const [d, n] of by) out.push(one("custom", `custom-${p.id}-${d}`, d, n === 1 ? p.name : t("records.calCustomN", { name: p.name, count: n }), tabPathHash("records", `u-${p.id}`), { color: p.color }));
  }
  return out;
}

/** core GET /api/calendar/events 의 일정 하나(core google/calendar-range.ts RangeEvent) */
export interface OutsideEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  time?: string;
  endTime?: string;
  place?: string;
  href?: string;
}

/** Google 일정 → 달력 것(링크는 https 만) */
export const fromGoogle = (events: OutsideEvent[]): CalItem[] =>
  events.map((e) => ({
    key: `gcal-${e.id}`,
    source: "gcal" as const,
    title: e.title || t("records.calNoTitle"),
    start: e.start,
    end: e.end >= e.start ? e.end : e.start,
    ...(e.time ? { time: e.time } : {}),
    ...(e.endTime ? { endTime: e.endTime } : {}),
    ...(e.place ? { place: e.place } : {}),
    ...(e.href && /^https:\/\//.test(e.href) ? { href: e.href } : {}),
  }));

/** 달력의 모든 것 — 일정 기록(늘) + 다른 기록·만든 앱·Google(끈 종류는 뺀다) */
export function buildItems(o: { events: Row[]; src: Overlay; custom: CustomPart[]; google: OutsideEvent[]; from: string; to: string; hidden: Source[] }): CalItem[] {
  const others = [...fromRecords(o.src, o.from, o.to), ...customItems(o.custom, o.from, o.to), ...fromGoogle(o.google)];
  return [...fromEvents(o.events, o.from, o.to), ...others.filter((i) => !o.hidden.includes(i.source))];
}

const ORDER: Source[] = ["event", "gcal", "travel", "diary", "workout", "meal", "reading", "custom"];

/** 그날에 걸친 것들 — 여러 날짜리·종일 먼저, 그다음 시각 순, 같으면 종류 차례 → 제목 */
export function itemsOn(items: CalItem[], day: string): CalItem[] {
  return items
    .filter((it) => it.start <= day && it.end >= day)
    .sort(
      (a, b) =>
        Number(a.start === a.end) - Number(b.start === b.end) ||
        Number(!!a.time) - Number(!!b.time) ||
        (a.time ?? "").localeCompare(b.time ?? "") ||
        ORDER.indexOf(a.source) - ORDER.indexOf(b.source) ||
        a.title.localeCompare(b.title, "ko"),
    );
}

/** 시각 글 — 「종일」 · 「15:00~16:30」 · 여러 날이면 「12.10 15:00 ~ 12.12」 */
export function timeLabel(it: CalItem): string {
  const md = (d: string) => `${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}`;
  if (it.start !== it.end) return `${md(it.start)}${it.time ? ` ${it.time}` : ""} ~ ${md(it.end)}${it.endTime ? ` ${it.endTime}` : ""}`;
  if (!it.time) return t("records.calAllDay");
  return it.endTime && it.endTime !== it.time ? `${it.time}~${it.endTime}` : it.time;
}

/** 달 칸마다 그날 것들(점·개수) */
export function itemsByDay(items: CalItem[], m: string): Map<string, CalItem[]> {
  const out = new Map<string, CalItem[]>();
  for (const c of monthCells(m)) {
    const list = itemsOn(items, c.date);
    if (list.length) out.set(c.date, list);
  }
  return out;
}

/** 칸에 찍을 종류 점(종류마다 하나, 차례대로, 넷까지) */
export function dotsOf(list: CalItem[]): { source: Source; color: string }[] {
  const seen = new Map<string, { source: Source; color: string }>();
  for (const it of list) {
    const color = it.color ?? SOURCE_HUE[it.source];
    const k = `${it.source}:${color}`;
    if (!seen.has(k)) seen.set(k, { source: it.source, color });
  }
  return [...seen.values()].slice(0, 4);
}

// ── 종류 끄기 — 이 기기에만 ─────────────────────────────

export const HIDDEN_KEY = "otto-cal-hidden";
export function readHidden(store: Pick<Storage, "getItem"> | undefined = globalThis.localStorage): Source[] {
  try {
    const v: unknown = JSON.parse(store?.getItem(HIDDEN_KEY) ?? "[]");
    return Array.isArray(v) ? (v.filter((x) => typeof x === "string" && (FILTERS as string[]).includes(x)) as Source[]) : [];
  } catch {
    return [];
  }
}
export function writeHidden(v: Source[], store: Pick<Storage, "setItem"> | undefined = globalThis.localStorage): void {
  try {
    store?.setItem(HIDDEN_KEY, JSON.stringify(v));
  } catch {
    /* 이번에만 */
  }
}
export const toggleHidden = (hidden: Source[], s: Source): Source[] => (hidden.includes(s) ? hidden.filter((x) => x !== s) : [...hidden, s]);
