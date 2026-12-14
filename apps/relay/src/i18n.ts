// relay 의 영어판(O-51 ②-2b) — 앱으로 돌려보내는 사람 글(오류·안내·쪽지)과 설치 CLI 글은 `t("relay.열쇠", {값})` 로.
// 언어: 처음에는 OTTO_LANGUAGE(없거나 모르면 ko), core 가 welcome 에 lang 을 실어 보내면 그것(packages/shared/src/relay.ts welcome).
// 옛 core 는 lang 을 보내지 않으니 그대로 둔다(운영 ko — 같은 글). 주인이 언어를 바꾸면 다음 연결 때 바뀐다.
// 로그(log·console)는 이 맥의 기록이라 한국어 그대로 둔다. Claude Code 에 보내는 글(첨부 파일 표시 등)은 모델이 읽는 글이라 옮기지 않는다.
import { language, makeI18n, setLanguage } from "@otto/shared/i18n";
import en from "@otto/shared/i18n/en/all-relay";
import ko from "@otto/shared/i18n/ko/all-relay";

const i18n = makeI18n(ko, { en });
export const t = i18n.t;
export const tIn = i18n.tIn;
export { language, setLanguage };

/** 처음 언어: OTTO_LANGUAGE(모르는 값이면 그대로 ko) */
export function bootLanguage(env: NodeJS.ProcessEnv = process.env): void {
  setLanguage(env.OTTO_LANGUAGE?.trim().toLowerCase());
}
