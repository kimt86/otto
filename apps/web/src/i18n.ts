// 웹의 영어판(O-51 ②-2a) — @otto/shared/i18n 위의 얇은 층. 화면 글은 `t("자리.열쇠", {값})` 로만 낸다.
//
// 언어 정하기: 주인 설정(/api/auth/state 의 language — 받으면 localStorage otto.lang 에 둔다) → 처음이라 모르면 상태를 기다린다(root.tsx)
//   → 서버에 닿지 않으면 브라우저 언어(ko… 면 ko, 아니면 en) → ko. 한국어 운영은 늘 ko 라 지금과 같다.
// en 글 묶음은 en 을 고를 때만 따로 받는다(동적 import) — 한국어 운영의 첫 화면 묶음은 en 글만큼 커지지 않는다.
// React 화면은 `const t = useT()` 로 받아야 언어를 바꿀 때 다시 그려진다(다시 읽기 없이). 화면 밖(모듈 값·toast)은 `t` 를 바로.
// 모듈 머리의 표(TABS 등)는 label 을 getter 로 둔다 — 읽을 때마다 지금 언어(nav.ts).
import { useSyncExternalStore } from "react";
import { DEFAULT_LANG, isLang, language, makeI18n, onLanguage, setLanguage, type Lang } from "@otto/shared/i18n";
import ko from "@otto/shared/i18n/ko/all-web";

export type { Lang };
export const LANG_KEY = "otto.lang";

const i18n = makeI18n(ko);
export const t = i18n.t;
export const tIn = i18n.tIn;
export { language };

/** 브라우저 언어 → ko·en(모르는 말은 en) */
export function browserLang(nav: { languages?: readonly string[]; language?: string } | undefined = typeof navigator === "undefined" ? undefined : navigator): Lang {
  const first = nav?.languages?.[0] ?? nav?.language ?? "";
  if (!first) return DEFAULT_LANG;
  return first.toLowerCase().startsWith("ko") ? "ko" : "en";
}

export function cachedLang(): Lang | null {
  try {
    const v = localStorage.getItem(LANG_KEY);
    return isLang(v) ? v : null;
  } catch {
    return null;
  }
}

async function ensure(lang: Lang): Promise<void> {
  if (i18n.has(lang)) return;
  if (lang === "en") i18n.add("en", (await import("@otto/shared/i18n/en/all-web")).default);
}

/** 언어 바꾸기(글 묶음을 받은 뒤 바꾼다). remember 면 다음에 열 때도 */
export async function switchLanguage(lang: Lang, remember = true): Promise<void> {
  await ensure(lang);
  setLanguage(lang);
  if (typeof document !== "undefined") document.documentElement.lang = lang;
  if (remember) {
    try {
      localStorage.setItem(LANG_KEY, lang);
    } catch {
      /* 저장 못 해도 이번 화면은 바뀐다 */
    }
  }
}

/** 시험용: en 묶음을 바로 넣는다(동적 import 를 기다리지 않게) */
export function addBundle(lang: Lang, bundle: Parameters<typeof i18n.add>[1]): void {
  i18n.add(lang, bundle);
}

/** React: 언어가 바뀌면 다시 그린다 */
export function useT(): typeof t {
  useSyncExternalStore(onLanguage, language, language);
  return t;
}

/** React: 지금 언어 */
export function useLang(): Lang {
  return useSyncExternalStore(onLanguage, language, language);
}
