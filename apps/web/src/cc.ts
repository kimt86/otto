// Claude Code 세션 이름 규칙(순수 함수). 예전 한 목록 거르기·팀장 작업 섞기(cc-view.tsx)는 10-28 팀장 체계 코드와 함께 없앰.
import { t } from "./i18n.ts";

/** 세션 이름 최대 길이(core SessionName 과 같다) */
export const SESSION_NAME_MAX = 60;

/**
 * 세션 이름(Claude Code /rename 의 인자) 검사 — core 의 SessionName(packages/shared relay.ts)과 같은 규칙:
 * 앞뒤 공백을 떼고 한 줄, 1~60자, / 로 시작하지 않게(다른 명령으로 읽히지 않게). 맞으면 null.
 */
export function sessionNameError(name: string): string | null {
  const n = name.trim();
  if (!n) return t("workshop.ccNameEmpty");
  if (/[\r\n]/.test(n)) return t("workshop.ccNameOneLine");
  if (n.length > SESSION_NAME_MAX) return t("workshop.ccNameTooLong", { max: SESSION_NAME_MAX, n: n.length });
  if (n.startsWith("/")) return t("workshop.ccNameSlash");
  return null;
}
