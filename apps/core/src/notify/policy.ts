// 알림 정책 값(U30, docs/migration.md §3.8 · O-17·O-18): 브리핑·정리 시각, 조용 시간, 하루 권유 상한.
// 값은 kv 에 열쇠 하나씩 둔다(설정 화면 리듬 칸·PUT /api/settings/rhythm 이 고친다). 없거나 틀린 값이면 기본값.
// 시각은 모두 주인 시간대(@otto/shared/tz — 기본 Asia/Seoul 이면 옛 +09:00 고정 셈 그대로).
import type { Repo } from "../db/repo.ts";
import { isoOffset, localDay, wallClock, zonedMs } from "@otto/shared/tz";

const DAY_MS = 86_400_000;

/** kv 열쇠(docs/open-items/U30.md) */
export const RHYTHM_KV = {
  weekdayBriefing: "rhythm.weekday.briefing",
  weekdayWrap: "rhythm.weekday.wrap",
  weekendBriefing: "rhythm.weekend.briefing",
  weekendWrap: "rhythm.weekend.wrap",
  midweek: "rhythm.midweek",
  quietFrom: "notify.quiet.from",
  quietTo: "notify.quiet.to",
  suggestCap: "notify.suggest_cap",
} as const;

/** 그 리듬을 그날 이미 냈나(값 = 낸 한국 날짜) */
export const firedKey = (kind: RhythmKind) => `rhythm.fired.${kind}`;

export type RhythmKind = "briefing" | "wrap" | "midweek";

export interface RhythmSettings {
  weekday: { briefing: string; wrap: string };
  weekend: { briefing: string; wrap: string };
  /** 주 중반 점검(수요일) 시각 */
  midweek: string;
  /** 조용 시간 — from 이 to 보다 늦으면 자정을 넘는다(22:30~07:00) */
  quiet: { from: string; to: string };
  /** 브리핑·정리 밖 권유·동기부여(suggest·midweek) 하루 상한 */
  suggestCap: number;
}

export const DEFAULT_RHYTHM: RhythmSettings = {
  weekday: { briefing: "07:30", wrap: "21:30" },
  weekend: { briefing: "09:00", wrap: "21:30" },
  midweek: "12:00",
  quiet: { from: "22:30", to: "07:00" },
  suggestCap: 3,
};

export const SUGGEST_CAP_MAX = 20;

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
export const isHhmm = (s: unknown): s is string => typeof s === "string" && HHMM.test(s);
const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

const timeOr = (v: string | undefined, d: string) => (isHhmm(v) ? v : d);

export function readRhythm(repo: Pick<Repo, "getKv">): RhythmSettings {
  const k = (key: string) => repo.getKv(key);
  const D = DEFAULT_RHYTHM;
  const cap = Number(k(RHYTHM_KV.suggestCap));
  return {
    weekday: { briefing: timeOr(k(RHYTHM_KV.weekdayBriefing), D.weekday.briefing), wrap: timeOr(k(RHYTHM_KV.weekdayWrap), D.weekday.wrap) },
    weekend: { briefing: timeOr(k(RHYTHM_KV.weekendBriefing), D.weekend.briefing), wrap: timeOr(k(RHYTHM_KV.weekendWrap), D.weekend.wrap) },
    midweek: timeOr(k(RHYTHM_KV.midweek), D.midweek),
    quiet: { from: timeOr(k(RHYTHM_KV.quietFrom), D.quiet.from), to: timeOr(k(RHYTHM_KV.quietTo), D.quiet.to) },
    suggestCap: k(RHYTHM_KV.suggestCap) !== undefined && Number.isInteger(cap) && cap >= 0 && cap <= SUGGEST_CAP_MAX ? cap : D.suggestCap,
  };
}

export interface RhythmPatch {
  weekday?: { briefing?: string | undefined; wrap?: string | undefined } | undefined;
  weekend?: { briefing?: string | undefined; wrap?: string | undefined } | undefined;
  midweek?: string | undefined;
  quiet?: { from?: string | undefined; to?: string | undefined } | undefined;
  suggestCap?: number | undefined;
}

/** 고친 칸만 kv 에 쓴다. 값 검사는 부른 쪽(API zod)이 먼저 한다 — 여기서도 틀린 값은 던진다 */
export function writeRhythm(repo: Pick<Repo, "setKv" | "getKv">, p: RhythmPatch): RhythmSettings {
  const put = (key: string, v: string | undefined) => {
    if (v === undefined) return;
    if (!isHhmm(v)) throw new Error(`시각은 HH:MM: ${v}`); // i18n-ignore — API zod 가 먼저 거르는 개발자 글
    repo.setKv(key, v);
  };
  put(RHYTHM_KV.weekdayBriefing, p.weekday?.briefing);
  put(RHYTHM_KV.weekdayWrap, p.weekday?.wrap);
  put(RHYTHM_KV.weekendBriefing, p.weekend?.briefing);
  put(RHYTHM_KV.weekendWrap, p.weekend?.wrap);
  put(RHYTHM_KV.midweek, p.midweek);
  put(RHYTHM_KV.quietFrom, p.quiet?.from);
  put(RHYTHM_KV.quietTo, p.quiet?.to);
  if (p.suggestCap !== undefined) {
    if (!Number.isInteger(p.suggestCap) || p.suggestCap < 0 || p.suggestCap > SUGGEST_CAP_MAX) throw new Error(`하루 상한은 0~${SUGGEST_CAP_MAX}: ${p.suggestCap}`); // i18n-ignore — API zod 가 먼저 거르는 개발자 글
    repo.setKv(RHYTHM_KV.suggestCap, String(p.suggestCap));
  }
  return readRhythm(repo);
}

/** 한국 날짜(YYYY-MM-DD) */
export const kstDay = (ms: number) => localDay(ms);
/** 한국 시각의 하루 안 분(0~1439) */
const kstMinutes = (ms: number) => {
  const d = wallClock(ms);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};
/** 그 날짜의 요일(0 일요일 ~ 6 토요일) */
export const dowOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
/** 주인 시간대 날짜 + HH:MM → ms(이름은 옛 그대로) */
export const atKst = (day: string, hhmm: string) => (/^\d{2}:\d{2}$/.test(hhmm) ? zonedMs(day, hhmm) : Date.parse(`${day}T${hhmm}:00${isoOffset(zonedMs(day))}`));
export const isWeekend = (day: string) => {
  const d = dowOf(day);
  return d === 0 || d === 6;
};

/** 조용 시간 안인가. from == to 면 조용 시간 없음 */
export function isQuiet(ms: number, s: Pick<RhythmSettings, "quiet">): boolean {
  const from = minutesOf(s.quiet.from);
  const to = minutesOf(s.quiet.to);
  if (from === to) return false;
  const m = kstMinutes(ms);
  return from < to ? m >= from && m < to : m >= from || m < to;
}

/** 지금(조용 시간 안)부터 조용 시간이 끝나는 때(다음 quiet.to) */
export function quietEnd(ms: number, s: Pick<RhythmSettings, "quiet">): number {
  const today = kstDay(ms);
  const t = atKst(today, s.quiet.to);
  return t > ms ? t : atKst(addDays(today, 1), s.quiet.to);
}

/** 그 날짜의 리듬 예정 시각(ms). 주 중반 점검은 수요일만 — 다른 날은 null */
export function rhythmAt(kind: RhythmKind, day: string, s: RhythmSettings): number | null {
  if (kind === "midweek") return dowOf(day) === 3 ? atKst(day, s.midweek) : null;
  const set = isWeekend(day) ? s.weekend : s.weekday;
  return atKst(day, set[kind]);
}

/** now 뒤(같은 때 포함 안 함) 다음 예정 시각 */
export function nextRhythm(kind: RhythmKind, now: number, s: RhythmSettings): number {
  const today = kstDay(now);
  for (let i = 0; i <= 7; i++) {
    const t = rhythmAt(kind, addDays(today, i), s);
    if (t !== null && t > now) return t;
  }
  throw new Error(`다음 ${kind} 시각을 못 찾음`); // i18n-ignore — API zod 가 먼저 거르는 개발자 글
}
