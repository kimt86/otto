// 오늘 자리(today)의 날짜 글 조각(O-51 ②-2b) — 요일·「12월 14일」 꼴을 주인 언어로.
// 한국어는 옮기기 전 글과 바이트가 같다(「{m}월 {d}일」·「일」·「일요일」). 영어는 m 자리에 달 이름(Dec)을 넣어 「Dec 14」.
import { language, t } from "../i18n.ts";

const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** 요일 짧게: 일·월… / Sun·Mon… (0 = 일요일) */
export function weekdayShort(i: number): string {
  return [t("today.wdSun"), t("today.wdMon"), t("today.wdTue"), t("today.wdWed"), t("today.wdThu"), t("today.wdFri"), t("today.wdSat")][i] ?? "";
}

/** 요일 길게: 일요일… / Sunday… */
export function weekdayLong(i: number): string {
  return [t("today.wdSunLong"), t("today.wdMonLong"), t("today.wdTueLong"), t("today.wdWedLong"), t("today.wdThuLong"), t("today.wdFriLong"), t("today.wdSatLong")][i] ?? "";
}

/** 달 자리 값: ko 는 숫자(12), en 은 달 이름(Dec) — {m} 자리에 넣는다 */
export function monthParam(month1: number): string | number {
  return language() === "en" ? (MONTHS_EN[month1 - 1] ?? String(month1)) : month1;
}

/** 「12월 14일」 / 「Dec 14」 */
export function monthDay(month1: number, day: number): string {
  return t("today.monthDay", { m: monthParam(month1), d: day });
}
