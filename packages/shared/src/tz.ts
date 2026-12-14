// 주인의 시간대(O-51 ②-1). OTTO 는 한 사람당 하나라 시간대도 하나다 — 기본 Asia/Seoul(운영은 이 값 그대로).
// core 는 켤 때 설정(kv owner.settings → OTTO_TIME_ZONE → Asia/Seoul)을 setOwnerTimeZone 으로 넣고, 웹은 /api/auth/state 로 받아 넣는다.
// 하루 경계·「지금 몇 시」·시각 글을 셈하는 곳은 이 함수들을 부른다(옛 코드의 `+09:00`·`9 * 3600_000` 대신).
// Asia/Seoul 이면 옛 코드와 같은 셈(+9시간 고정, 서머타임 없음)을 그대로 해서 운영 결과가 한 글자도 바뀌지 않는다.

export const DEFAULT_TIME_ZONE = "Asia/Seoul";
const SEOUL_MS = 9 * 3600_000;

let current = DEFAULT_TIME_ZONE;

/** IANA 시간대 이름이 맞나(이 런타임의 Intl 이 아는 것) */
export function isTimeZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || !tz || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** 주인 시간대 바꾸기. 틀린 이름이면 바꾸지 않고 false */
export function setOwnerTimeZone(tz: string | null | undefined): boolean {
  const next = tz?.trim() || DEFAULT_TIME_ZONE;
  if (!isTimeZone(next)) return false;
  current = next;
  return true;
}

export function ownerTimeZone(): string {
  return current;
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function partsFmt(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    fmtCache.set(tz, f);
  }
  return f;
}

/** 그 순간 그 시간대의 UTC 와의 차이(ms). 서울은 늘 +9시간 */
export function tzOffsetMs(ms: number, tz: string = current): number {
  if (tz === DEFAULT_TIME_ZONE) return SEOUL_MS;
  const p: Record<string, number> = {};
  for (const x of partsFmt(tz).formatToParts(new Date(ms))) if (x.type !== "literal") p[x.type] = Number(x.value);
  const asUtc = Date.UTC(p.year!, p.month! - 1, p.day!, p.hour! % 24, p.minute!, p.second!);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/** 그 순간의 주인 시간대 날짜(YYYY-MM-DD) */
export function localDay(ms: number, tz: string = current): string {
  return new Date(ms + tzOffsetMs(ms, tz)).toISOString().slice(0, 10);
}

/** 그 순간의 주인 시간대 시각(HH:MM) */
export function localHm(ms: number, tz: string = current): string {
  return new Date(ms + tzOffsetMs(ms, tz)).toISOString().slice(11, 16);
}

/** 주인 시간대 「벽시계」 를 UTC 처럼 읽은 Date — getUTCHours()·getUTCDay() 로 그 시간대 시·요일을 본다(옛 `new Date(ms + KST)` 자리) */
export function wallClock(ms: number, tz: string = current): Date {
  return new Date(ms + tzOffsetMs(ms, tz));
}

/** 주인 시간대의 그 날 그 시각(day YYYY-MM-DD, hhmm HH:MM 또는 HH:MM:SS) → epoch ms. 서머타임 틈에 든 시각은 그 뒤로 민다 */
export function zonedMs(day: string, hhmm = "00:00", tz: string = current): number {
  const t = hhmm.length === 5 ? `${hhmm}:00` : hhmm;
  const guess = Date.parse(`${day}T${t}Z`);
  if (tz === DEFAULT_TIME_ZONE) return guess - SEOUL_MS;
  // 두 번 맞춤: 첫 차이로 옮긴 뒤 그 자리의 차이로 다시(서머타임 경계)
  let ms = guess - tzOffsetMs(guess, tz);
  ms = guess - tzOffsetMs(ms, tz);
  return ms;
}

/** 그 순간의 시간대 차이 글(+09:00) — ISO 시각 끝에 붙인다 */
export function isoOffset(ms: number, tz: string = current): string {
  const m = Math.round(tzOffsetMs(ms, tz) / 60_000);
  const s = m < 0 ? "-" : "+";
  const a = Math.abs(m);
  return `${s}${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`;
}

/** 주인 시간대의 그 날 0시 ~ 다음 날 0시(ms) */
export function dayBounds(day: string, tz: string = current): [number, number] {
  const next = new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  return [zonedMs(day, "00:00", tz), zonedMs(next, "00:00", tz)];
}

/** 그 순간의 주인 시간대 시각(HH:MM:SS) */
export function localHms(ms: number, tz: string = current): string {
  return new Date(ms + tzOffsetMs(ms, tz)).toISOString().slice(11, 19);
}

/** 그 순간의 주인 시간대 날 번호(1970-01-01 부터 며칠째) — 같은 날인가·며칠 차이를 셀 때(옛 `Math.floor((ms + KST) / 86_400_000)`) */
export function localDayNumber(ms: number, tz: string = current): number {
  return Math.floor((ms + tzOffsetMs(ms, tz)) / 86_400_000);
}

/** 그 순간을 주인 시간대 ISO 로(2026-12-14T09:30:00+09:00) — 옛 `${벽시계}+09:00` 자리 */
export function localIso(ms: number, tz: string = current): string {
  return `${new Date(ms + tzOffsetMs(ms, tz)).toISOString().slice(0, 19)}${isoOffset(ms, tz)}`;
}

/** 주인 시간대의 그 날 그 시각을 ISO 로(day YYYY-MM-DD, hhmm HH:MM 또는 HH:MM:SS → 2026-12-14T09:30:00+09:00) */
export function zonedIso(day: string, hhmm = "00:00", tz: string = current): string {
  return localIso(zonedMs(day, hhmm, tz), tz);
}

/** 사람·비서에게 보이는 시간대 이름. 서울은 옛 글 그대로 「KST」, 다른 곳은 IANA 이름(America/New_York) */
export function tzLabel(tz: string = current): string {
  return tz === DEFAULT_TIME_ZONE ? "KST" : tz;
}
