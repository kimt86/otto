// 계정 전환(2026-11-01, research/2026-11-01-계정-전환/기준.md) 글자 만들기(순수 함수): 계정 표지 글자·짧은 이름·사용량 요약.
// 표지는 목록 순서대로 A·B·C…(config/accounts.json 순서 — A = acct-alpha, B = acct-beta). 색은 CSS acct-mark--0/1.
import type { AccountBrief } from "./api.ts";
import { moneyText } from "./usage.ts";
import { t } from "./i18n.ts";

/** 바꾸면 무엇이 따라오나 — 머리줄 메뉴·설정에 같은 글 */
export const switchNote = () => t("me.switchNote");
/** 다른 곳(사용량 줄·메뉴)에 계정이 바뀌었음을 알리는 창 이벤트 */
export const ACCOUNT_EVENT = "otto:account";

export const accountMark = (i: number) => String.fromCharCode(65 + (i % 26));
/** 「acct-alpha@example.com」 → 「acct-alpha」 */
export const shortName = (email: string) => email.split("@")[0] || email;

const pct = (w: AccountBrief["sevenDay"]) => (w ? `${Math.round(w.percent)}%` : t("me.unchecked"));

/** 메뉴·설정의 한 줄: 「5시간 37% · 7일 100% · 크레딧 $48.09」(5시간 제한이 없는 계정은 「7일 …」부터), 못 읽었으면 「사용량 확인 안 됨」 */
export function accountUsageLine(a: Pick<AccountBrief, "fiveHour" | "noFiveHour" | "sevenDay" | "credits" | "at">, now = Date.now()): string {
  if (!a.at) return t("me.usageUnchecked");
  const parts = [...(a.noFiveHour ? [] : [t("me.fiveHour", { value: pct(a.fiveHour) })]), t("me.sevenDay", { value: pct(a.sevenDay) })];
  const c = a.credits;
  if (c?.enabled && c.usedMinor !== null) parts.push(t("me.credits", { value: moneyText(c.usedMinor, c.currency) }));
  else if (c && !c.enabled) parts.push(t("me.creditsOff"));
  // 쉬는 계정 숫자는 cswap 이 드물게 읽어 오래될 수 있다(11-03 실측 43~50분)
  const age = Math.floor((now - Date.parse(a.at)) / 60_000);
  if (age >= 10) parts.push(age < 60 ? t("me.minutesAgo", { count: age }) : t("me.hoursAgo", { count: Math.floor(age / 60) }));
  return parts.join(", ");
}

/** 사용량 줄의 다른 계정 짧은 글: 「7일 0%」, 못 읽었으면 「확인 안 됨」 */
export const otherShort = (a: Pick<AccountBrief, "sevenDay" | "at">) => (a.at && a.sevenDay ? t("me.sevenDay", { value: `${Math.round(a.sevenDay.percent)}%` }) : t("me.unchecked"));

/** 사용량 줄 다른 계정 표지에 마우스를 올렸을 때: 「이메일 — 5시간 0% · 7일 3%」(5시간 제한이 없으면 5시간 없이) */
export const otherTitle = (a: Pick<AccountBrief, "email" | "fiveHour" | "noFiveHour" | "sevenDay" | "at">) =>
  `${a.email} — ${a.noFiveHour ? "" : `${t("me.fiveHour", { value: a.fiveHour ? `${Math.round(a.fiveHour.percent)}%` : t("me.unchecked") })}, `}${otherShort(a)}`;

/** 다 찼나(7일 100% 이상) */
export const weeklyFull = (a: Pick<AccountBrief, "sevenDay">) => (a.sevenDay?.percent ?? 0) >= 100;

/** 계정을 바꿨다고 사용량 줄·메뉴에 알린다 */
export const announceAccount = () => window.dispatchEvent(new Event(ACCOUNT_EVENT));
