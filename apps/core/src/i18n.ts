// core 의 영어판(O-51 ②-2a) — 사람에게 보이는 글(푸시·브리핑 틀·API 오류·설정 상태 글)은 `t("자리.열쇠", {값})` 로.
// 언어는 주인 설정(owner/settings.ts apply → setLanguage). 기본 ko — 운영은 지금 글 그대로.
// 모델 지시문은 글 묶음에 넣지 않는다: 한국어 원문 그대로 두고 부르는 곳에서 withAnswerLanguage(지시문)으로 감싼다(ko 면 같은 글).
// 로그(this.log·console)는 서버 기록이라 한국어 그대로 둔다.
import { language, makeI18n, setLanguage, withAnswerLanguage } from "@otto/shared/i18n";
import en from "@otto/shared/i18n/en/all-core";
import ko from "@otto/shared/i18n/ko/all-core";

const i18n = makeI18n(ko, { en });
export const t = i18n.t;
export const tIn = i18n.tIn;
export { language, setLanguage, withAnswerLanguage };
