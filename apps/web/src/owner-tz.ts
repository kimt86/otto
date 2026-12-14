// 웹의 주인 시간대(O-51 ②-1·②-2a) — /api/auth/state 의 timeZone 을 @otto/shared/tz 에 넣고 localStorage otto.tz 에 둔다.
// 해 자리(otto.sun)도 ui/daylight.ts rememberSunFor 로 함께 둔다. main.tsx 가 다음에 열 때 첫 그리기 전에 otto.tz 를 읽어 넣는다(상태를 기다리지 않게). 기본 Asia/Seoul — 운영은 그대로.
import { setOwnerTimeZone } from "@otto/shared/tz";
import { rememberSunFor } from "./ui/daylight.ts";

export const TZ_KEY = "otto.tz";

export function applyOwnerTimeZone(tz: string | null | undefined): void {
  if (!setOwnerTimeZone(tz)) return;
  // 「시간 따라」 해 자리도 그 시간대의 대표 도시로(theme.js 가 다음 첫 그리기 전에 otto.sun 을 읽는다)
  if (tz) rememberSunFor(tz);
  try {
    if (tz) localStorage.setItem(TZ_KEY, tz);
  } catch {
    /* 저장 못 해도 이번 화면은 맞다 */
  }
}
