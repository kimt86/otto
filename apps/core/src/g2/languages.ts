// 들릴 수 있는 언어(11-06 사용자 「플러그인 앱에서 들릴 수 있는 언어를 선택할 수 있게, 다중 선택, 후보는 국제적으로 많이 쓰는 10개쯤, 기본 한국어·영어」).
// 고른 언어를 Soniox language_hints 로 보낸다 — 힌트는 막는 게 아니라 그쪽으로 기울이기(Soniox 문서 language-hints, 11-06 확인).
// 후보는 모두 Soniox 지원 60개 안(docs.soniox.com/stt/concepts/supported-languages, 11-06): 한국어 + 많이 쓰는 언어.
// 사용자 수로는 벵골어·우르두어도 10위 안이지만 사용자가 들을 일이 적어 빼고, 11-05 실제로 들었던 일본어와 독일어를 넣었다.
// 값은 kv g2.langs(쉼표로 이은 코드). 플러그인 설정 시트가 settings.set {langs} 로 바꾼다.

import { t } from "../i18n.ts";

export interface ListenLang {
  code: string;
  name: string;
}

/** 이름은 주인 언어(getter — 설정 메시지를 보낼 때 읽는다) */
export const LISTEN_LANGS: readonly ListenLang[] = [
  {
    code: "ko",
    get name() {
      return t("coreG2.langKo");
    },
  },
  {
    code: "en",
    get name() {
      return t("coreG2.langEn");
    },
  },
  {
    code: "zh",
    get name() {
      return t("coreG2.langZh");
    },
  },
  {
    code: "ja",
    get name() {
      return t("coreG2.langJa");
    },
  },
  {
    code: "es",
    get name() {
      return t("coreG2.langEs");
    },
  },
  {
    code: "fr",
    get name() {
      return t("coreG2.langFr");
    },
  },
  {
    code: "de",
    get name() {
      return t("coreG2.langDe");
    },
  },
  {
    code: "ru",
    get name() {
      return t("coreG2.langRu");
    },
  },
  {
    code: "pt",
    get name() {
      return t("coreG2.langPt");
    },
  },
  {
    code: "ar",
    get name() {
      return t("coreG2.langAr");
    },
  },
  {
    code: "hi",
    get name() {
      return t("coreG2.langHi");
    },
  },
];

/** 기본: 한국어·영어(11-06 사용자). 11-05 의 ko·en·ja 를 바꿈 — 일본어는 설정에서 고르면 된다 */
export const DEFAULT_LANGS: readonly string[] = ["ko", "en"];

/** 고른 언어 읽기: 후보에 있는 코드만, 후보 차례로, 겹침 없이. 하나도 없으면 null */
export function normalizeLangs(v: unknown): string[] | null {
  const raw = typeof v === "string" ? v.split(",") : Array.isArray(v) ? v : null;
  if (!raw) return null;
  const want = new Set(raw.filter((x): x is string => typeof x === "string").map((x) => x.trim()));
  const out = LISTEN_LANGS.map((l) => l.code).filter((c) => want.has(c));
  return out.length ? out : null;
}
