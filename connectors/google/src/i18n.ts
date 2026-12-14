// Google 연결의 영어판(O-51 ②-2b) — 사람이 보는 글만 `t("connectors.열쇠")`: 승인 카드 제목·본문, 실행 결과·되돌리기 한 줄,
// 승인 뒤 실행이 멈춘 까닭, 연결(OAuth) 오류. 언어는 core 가 주인 설정으로 정한 전역 언어(@otto/shared/i18n — 같은 프로세스).
// 모델이 읽는 글(도구 설명·입력 설명·읽기 도구 결과·준비 단계 오류)은 지시문 정책(decisions O-51 ②-2a)대로 한국어 그대로 — 줄마다 i18n-ignore.
import { language, makeI18n } from "@otto/shared/i18n";
import en from "@otto/shared/i18n/en/all-connectors";
import ko from "@otto/shared/i18n/ko/all-connectors";

const i18n = makeI18n(ko, { en });
export const t = i18n.t;
export const tIn = i18n.tIn;
export { language };
