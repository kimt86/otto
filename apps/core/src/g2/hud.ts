// G2 글라스 HUD 에 띄울 "지금 상태 한 장": 날씨, 다음 일정, 기다리는 승인(ARCHITECTURE: GET /api/hud 의 G2 판).
// 시각은 플러그인이 폰 시계로 그린다. 바뀔 때만 플러그인으로 보낸다(글라스 그림은 블루투스로 0.5~2초씩 걸린다).
// 날씨: Open-Meteo(키 없음, 비상업 무료, CC BY 4.0 — 위치만 보낸다). 15분마다. 위치는 설정(기본 부산).
// 비 소식(플러그인 0.2.0~, 2026-10-27 사용자): 같은 응답의 시간별 강수확률(8일 치)에서 7일 안 50% 이상인 가장 가까운 시간대(pickRain).
// 일정: 5분마다 7일 뒤 날 끝까지 받아 메모리에 둔다 — 상태 줄(다음 일정)과 일정 확인 힌트(schedule.ts, calendar())가 함께 쓴다.
import { localDay, localIso, ownerTimeZone, zonedMs } from "@otto/shared/tz";
import { t } from "../i18n.ts";
import { SCHEDULE_DAYS, SCHEDULE_STALE_MS } from "./schedule.ts";

export interface Weather {
  /** 지금 기온(°C, 반올림) */
  temp: number;
  feels?: number;
  /** 오늘 최고·최저 */
  hi?: number;
  lo?: number;
  /** 오늘 비 올 확률 최대(%) */
  rain?: number;
  /** 날씨 글(맑음·흐림…) */
  text: string;
  /** 그림 종류 */
  icon: WeatherIcon;
  place: string;
  at: string;
}

export type WeatherIcon = "sun" | "partly" | "cloud" | "fog" | "drizzle" | "rain" | "snow" | "storm";

/** WMO 날씨 코드(Open-Meteo 문서 표) → 한국어·그림 */
export function wmo(code: number): { text: string; icon: WeatherIcon } {
  if (code === 0) return { text: t("coreG2.weatherClear"), icon: "sun" };
  if (code === 1) return { text: t("coreG2.weatherMostlyClear"), icon: "sun" };
  if (code === 2) return { text: t("coreG2.weatherPartlyCloudy"), icon: "partly" };
  if (code === 3) return { text: t("coreG2.weatherCloudy"), icon: "cloud" };
  if (code === 45 || code === 48) return { text: t("coreG2.weatherFog"), icon: "fog" };
  if (code >= 51 && code <= 57) return { text: t("coreG2.weatherDrizzle"), icon: "drizzle" };
  if (code >= 61 && code <= 67) return { text: code === 65 || code === 67 ? t("coreG2.weatherHeavyRain") : t("coreG2.weatherRain"), icon: "rain" };
  if (code >= 71 && code <= 77) return { text: t("coreG2.weatherSnow"), icon: "snow" };
  if (code >= 80 && code <= 82) return { text: code === 82 ? t("coreG2.weatherHeavyShowers") : t("coreG2.weatherShowers"), icon: "rain" };
  if (code === 85 || code === 86) return { text: t("coreG2.weatherSnow"), icon: "snow" };
  if (code >= 95) return { text: t("coreG2.weatherStorm"), icon: "storm" };
  return { text: t("coreG2.weatherUnknown"), icon: "cloud" };
}

/** 비 소식: 강수확률이 이 % 이상인 시간 */
export const RAIN_MIN_PROB = 50;
/** 비 소식을 찾는 기간 */
export const RAIN_DAYS = 7;

/** 가장 가까운 비 시간대: start 부터 end 앞까지(한 시간 단위), max = 그 안 가장 높은 강수확률 */
export interface RainSpell {
  /** 첫 시간 시작(ISO, 주인 시간대 오프셋 — 서울 +09:00) */
  start: string;
  /** 마지막 시간 끝(ISO, 주인 시간대 오프셋) — 이 시각 앞까지 */
  end: string;
  max: number;
  /** 그 시간대에 눈이 오는 시간이 있음(시간별 snowfall > 0) — 플러그인이 雨 대신 雪 */
  snow?: boolean;
}

/**
 * Open-Meteo 시간별 강수확률(hourly.time 은 주인 시간대 벽시계 「YYYY-MM-DDTHH:00」 — weatherUrl 이 timezone 으로 넘긴다) → 지금 이후 7일 안 첫 50% 이상 연속 시간대.
 * 지금 그 시간대 안이면 그 시간대(start 가 지금보다 앞일 수 있다). 비어 있는 값(null)은 50% 아래로 친다. 없거나 모양이 이상하면 null.
 */
export function pickRain(j: unknown, now: number): RainSpell | null {
  const h = (j as { hourly?: { time?: unknown; precipitation_probability?: unknown; snowfall?: unknown } } | null)?.hourly;
  const times = h?.time;
  const probs = h?.precipitation_probability;
  const snows = Array.isArray(h?.snowfall) ? (h.snowfall as unknown[]) : [];
  if (!Array.isArray(times) || !Array.isArray(probs) || times.length !== probs.length) return null;
  const until = now + RAIN_DAYS * 86_400_000;
  let spell: { s: number; e: number; max: number; snow: boolean } | null = null;
  for (let i = 0; i < times.length; i++) {
    const t = times[i];
    const p = probs[i];
    if (typeof t !== "string") return null;
    const wall = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(t);
    const s = wall ? zonedMs(wall[1]!, wall[2]!) : NaN;
    if (Number.isNaN(s)) return null;
    const e = s + 3_600_000;
    const wet = typeof p === "number" && Number.isFinite(p) && p >= RAIN_MIN_PROB;
    const sn = typeof snows[i] === "number" && (snows[i] as number) > 0;
    if (spell) {
      if (!wet || s !== spell.e) break;
      spell.e = e;
      spell.max = Math.max(spell.max, Math.round(p as number));
      spell.snow ||= sn;
    } else if (wet && e > now && s < until) spell = { s, e, max: Math.round(p as number), snow: sn };
  }
  if (!spell) return null;
  const iso = (ms: number) => localIso(ms - (((ms % 60_000) + 60_000) % 60_000));
  return { start: iso(spell.s), end: iso(spell.e), max: spell.max, ...(spell.snow ? { snow: true } : {}) };
}


/** Open-Meteo forecast 응답 → Weather (모양이 이상하면 null) */
export function parseWeather(j: unknown, place: string, at: string): Weather | null {
  const d = j as {
    current?: { temperature_2m?: number; apparent_temperature?: number; weather_code?: number };
    daily?: { temperature_2m_max?: number[]; temperature_2m_min?: number[]; precipitation_probability_max?: (number | null)[] };
  } | null;
  const t = d?.current?.temperature_2m;
  const code = d?.current?.weather_code;
  if (typeof t !== "number" || typeof code !== "number") return null;
  const { text, icon } = wmo(code);
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : undefined);
  const w: Weather = { temp: Math.round(t), text, icon, place, at };
  const feels = num(d?.current?.apparent_temperature);
  const hi = num(d?.daily?.temperature_2m_max?.[0]);
  const lo = num(d?.daily?.temperature_2m_min?.[0]);
  const rain = num(d?.daily?.precipitation_probability_max?.[0]);
  if (feels !== undefined) w.feels = feels;
  if (hi !== undefined) w.hi = hi;
  if (lo !== undefined) w.lo = lo;
  if (rain !== undefined) w.rain = rain;
  return w;
}

export function weatherUrl(lat: number, lon: number): string {
  const q = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    current: "temperature_2m,apparent_temperature,weather_code",
    daily: "temperature_2m_max,temperature_2m_min,precipitation_probability_max",
    hourly: "precipitation_probability,snowfall",
    timezone: ownerTimeZone(),
    // 오늘 + 7일 — 비 소식(pickRain)이 지금부터 7일 뒤까지 본다
    forecast_days: String(RAIN_DAYS + 1),
  });
  return `https://api.open-meteo.com/v1/forecast?${q}`;
}

export interface NextEvent {
  /** 보일 글: 제목 + 「외 N건」(0.1.22 이하 플러그인은 이것을 그대로 쓴다) */
  title: string;
  /** 시작 시각(ISO). 하루 종일 일정이면 날짜(YYYY-MM-DD) */
  start: string;
  allDay: boolean;
  /** title 끝에 붙인 「외 N건」 — 0.1.23~ 플러그인은 이것을 떼어 제목만 줄인다(뒤 칸이 안 잘리게). 남은 일정이 없으면 없음 */
  more?: string;
}

export type CalItem = {
  id?: string;
  status?: string;
  summary?: string;
  start?: { date?: string | null; dateTime?: string | null };
  end?: { date?: string | null; dateTime?: string | null };
  attendees?: { self?: boolean; responseStatus?: string }[];
};

/** 주인 시간대 날짜(YYYY-MM-DD) — 캘린더도 주인 시간대로 받는다 */
const kstDate = (ms: number) => localDay(ms);
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** 상태 줄 일정은 내일 끝(한국 자정)까지에서 고른다 — 오늘 일정이 다 끝나면 내일 것을 보이고, 「외 N건」도 그날 끝까지 센다 */
export const hudEventsUntil = (now: number) => zonedMs(addDays(kstDate(now), 2));
/**
 * 받기는 일정 확인 힌트(schedule.ts — 오늘부터 7일 뒤 날까지)를 위해 7일 뒤 날 끝까지 한 번에 받는다(2026-10-24).
 * 상태 줄은 그중 hudEventsUntil 앞에 시작하는 것만 본다.
 */
export const calendarEventsUntil = (now: number) => zonedMs(addDays(kstDate(now), SCHEDULE_DAYS + 1));
/**
 * 받는 개수. 캘린더는 시작 순으로 주는데 종일·진행 중 일정이 앞에 서서, 10개만 받으면 종일 10개가 다 채워
 * 뒤 시간 일정(14시 회의)을 못 받았다(#37) — 넉넉히(8일 치라 Google 한 쪽 기본값 250).
 */
export const HUD_MAX_EVENTS = 250;
/** 시작이 그 시각 앞인 일정(종일은 그날 한국 0시) */
const startsBefore = (until: number) => (it: CalItem) =>
  it.start?.dateTime ? Date.parse(it.start.dateTime) < until : it.start?.date ? zonedMs(it.start.date) < until : false;
/** 이보다 긴 일정(9~18시 근무 등)은 진행 중이어도 오늘 곧 시작할 일정에 밀린다 */
const LONG_MS = 3 * 3600_000;

type Pick = { title: string; start: string; allDay: boolean; rank: number; s: number; e: number; day: string; id: string };

/**
 * 상태 줄에 보일 일정 하나 + 「외 N건」. 취소·거절한 일정, 끝난 일정(끝 시각 기준)은 뺀다. 고르는 차례:
 *   1 진행 중인 짧은 일정(3시간 이하, 늦게 시작한 것 먼저) → 2 오늘 곧 시작할 시간 일정(이른 것 먼저)
 *   → 3 진행 중인 긴 일정 → 4 오늘 종일 일정 → 5 내일 시간 일정 → 6 내일 종일 일정.
 * 그래서 길게 진행 중인 일정 때문에 곧 시작할 일정이 가려지지 않고, 남은 게 하나라도 있으면 늘 하나는 보인다.
 * 시작이 같으면 끝이 이른 것 → 제목 → id 순(늘 같은 것).
 * 「외 N건」: 보이는 일정과 같은 날의 아직 시작 안 한 일정 수(종일 일정을 보일 땐 그날 다른 종일 일정도).
 */
export function pickNextEvent(items: CalItem[], now: number): NextEvent | null {
  const today = kstDate(now);
  const picks: Pick[] = [];
  for (const it of items) {
    if (it.status === "cancelled") continue;
    if (it.attendees?.some((a) => a.self && a.responseStatus === "declined")) continue;
    const title = it.summary?.trim() || t("coreG2.untitled");
    const id = it.id ?? "";
    if (it.start?.dateTime) {
      const s = Date.parse(it.start.dateTime);
      const e = Date.parse(it.end?.dateTime ?? it.start.dateTime);
      if (!(e > now)) continue;
      const started = s <= now;
      const day = started ? today : kstDate(s);
      const rank = started ? (e - s > LONG_MS ? 3 : 1) : day === today ? 2 : 5;
      picks.push({ title, start: it.start.dateTime, allDay: false, rank, s, e, day, id });
    } else if (it.start?.date) {
      const d = it.start.date;
      const end = it.end?.date ?? addDays(d, 1);
      if (end <= today) continue;
      const s = zonedMs(d);
      picks.push({ title, start: d, allDay: true, rank: d <= today ? 4 : 6, s, e: zonedMs(end), day: d <= today ? today : d, id });
    }
  }
  if (!picks.length) return null;
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  picks.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    // 진행 중인 것은 늦게 시작한 것(방금 시작한 것) 먼저
    const byStart = a.rank === 1 || a.rank === 3 ? b.s - a.s : a.s - b.s;
    return byStart || a.e - b.e || cmp(a.title, b.title) || cmp(a.id, b.id);
  });
  const [p, ...rest] = picks as [Pick, ...Pick[]];
  const notStarted = (x: Pick) => x.rank === 2 || x.rank >= 5;
  const n = rest.filter((x) => x.day === p.day && (notStarted(x) || (p.allDay && x.allDay))).length;
  if (!n) return { title: p.title, start: p.start, allDay: p.allDay };
  const more = t("coreG2.moreEvents", { count: n });
  return { title: `${p.title} ${more}`, start: p.start, allDay: p.allDay, more };
}

export interface Hud {
  weather: Weather | null;
  /** 7일 안 가장 가까운 비 시간대(0.2.0~ 플러그인이 위쪽 줄 가운데에) — 옛 플러그인은 모르는 칸이라 안 쓴다 */
  rain: RainSpell | null;
  next: NextEvent | null;
  /** 기다리는 승인 수 */
  approvals: number;
}

/** 보낼 만큼 바뀌었나(날씨 받은 시각만 바뀐 건 무시) */
export function hudKey(h: Hud): string {
  const { at: _at, ...w } = h.weather ?? { at: "" };
  return JSON.stringify([w, h.rain, h.next, h.approvals]);
}

export interface HudSources {
  /** 날씨 위치 */
  place: { lat: number; lon: number; name: string };
  /** 지금부터 내일 끝까지의 일정(구글 연결이 없으면 없음) */
  events?: (timeMin: string, timeMax: string, max: number) => Promise<CalItem[]>;
  approvals: () => number;
  fetch?: typeof fetch;
  log?: (m: string) => void;
}

/** HUD 를 모아 둔다: 날씨 15분, 일정 5분마다 새로. 나머지는 부를 때마다. */
export class HudService {
  private weather: Weather | null = null;
  /** 받은 시간별 강수확률(지금 시각으로 부를 때마다 다시 고른다 — 비 시간대가 지나면 받기를 기다리지 않고 빠진다) */
  private hourly: unknown = null;
  /** 마지막으로 받은 일정 — 부를 때마다 이것으로 다시 고른다(끝난 일정은 받기를 기다리지 않고 바로 빠진다) */
  private items: CalItem[] = [];
  private weatherAt = 0;
  private eventsAt = 0;
  /** 마지막으로 일정을 제대로 받은 시각(실패하면 0 — 일정 확인 힌트가 「비어 있음」을 잘못 말하지 않게) */
  private eventsOkAt = 0;
  private readonly s: HudSources;

  constructor(s: HudSources) {
    this.s = s;
  }

  async refresh(now = Date.now()): Promise<Hud> {
    const f = this.s.fetch ?? fetch;
    if (now - this.weatherAt > 15 * 60_000) {
      this.weatherAt = now;
      try {
        const r = await f(weatherUrl(this.s.place.lat, this.s.place.lon), { signal: AbortSignal.timeout(10_000) });
        const j: unknown = r.ok ? await r.json() : null;
        const w = j ? parseWeather(j, this.s.place.name, new Date(now).toISOString()) : null;
        if (w) {
          this.weather = w;
          this.hourly = j;
        }
      } catch (e) {
        this.s.log?.(`날씨 못 가져옴: ${e instanceof Error ? e.message : String(e)}`);
        this.weatherAt = now - 10 * 60_000; // 5분 뒤 다시
      }
    }
    if (this.s.events && now - this.eventsAt > 5 * 60_000) {
      this.eventsAt = now;
      try {
        this.items = await this.s.events(new Date(now).toISOString(), new Date(calendarEventsUntil(now)).toISOString(), HUD_MAX_EVENTS);
        this.eventsOkAt = now;
      } catch {
        // 구글 연결이 끊김 — 일정 없이
        this.items = [];
        this.eventsOkAt = 0;
      }
    }
    return { weather: this.weather, rain: pickRain(this.hourly, now), next: pickNextEvent(this.items.filter(startsBefore(hudEventsUntil(now))), now), approvals: this.s.approvals() };
  }

  /**
   * 받아 둔 가까운 일정(오늘 ~ 7일 뒤 날 끝) — 기다리지 않고 메모리에서 바로. 일정 연결이 없거나, 받기에 실패했거나,
   * SCHEDULE_STALE_MS 넘게 못 받았으면 null(일정 확인 힌트를 띄우지 않는다).
   */
  calendar(now = Date.now()): { items: CalItem[]; at: number } | null {
    if (!this.s.events || !this.eventsOkAt || now - this.eventsOkAt > SCHEDULE_STALE_MS) return null;
    return { items: this.items, at: this.eventsOkAt };
  }
}
