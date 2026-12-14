// Claude Code 연결의 영어판(O-51 ②-2b) — 사람이 보는 글만 `t("connectors.열쇠")`: 권한 판단 까닭(승인 카드)·세션 오류.
// 언어는 core 가 주인 설정으로 정한 전역 언어(@otto/shared/i18n — 같은 프로세스).
// 정책 파일 검사 오류(throw)는 개발자·설정 글이라 한국어 그대로.
import { language, makeI18n } from "@otto/shared/i18n";
import en from "@otto/shared/i18n/en/all-connectors";
import ko from "@otto/shared/i18n/ko/all-connectors";

const i18n = makeI18n(ko, { en });
export const t = i18n.t;
export const tIn = i18n.tIn;
export { language };
