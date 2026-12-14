// 안경 앱의 영어판(O-51 ②-2b) — 글라스 칸 글과 폰 화면 글은 `t("g2Hud.열쇠", {값})` 로.
// 언어는 core settings 메시지의 language(주인 설정 — core g2/service.ts). 옛 core 는 안 보낸다 → 기본 ko.
// 받은 언어는 localStorage otto.lang 에 두어 다음에 켤 때 처음부터 그 언어(연결 전 「OTTO · 연결 중」 같은 글).
import { isLang, language, makeI18n, onLanguage, setLanguage, type Lang } from "@otto/shared/i18n";
import en from "@otto/shared/i18n/en/all-g2";
import ko from "@otto/shared/i18n/ko/all-g2";

const i18n = makeI18n(ko, { en });
export const t = i18n.t;
export { language, onLanguage, setLanguage };

const KEY = "otto.lang";

/** 켤 때: 저장해 둔 언어로 */
export function bootLanguage(): void {
  try {
    const v = globalThis.localStorage?.getItem(KEY);
    if (isLang(v)) setLanguage(v);
  } catch {
    // 저장소를 못 쓰는 껍데기 — 기본 ko
  }
}

/** core 가 보낸 언어로 바꾸고 저장. 바뀌었으면 true */
export function applyLanguage(l: Lang): boolean {
  const changed = l !== language();
  setLanguage(l);
  try {
    globalThis.localStorage?.setItem(KEY, l);
  } catch {
    // 저장 못 해도 이번 실행은 그 언어
  }
  return changed;
}
