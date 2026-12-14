// 영어판(i18n, O-51 ②-2a) — 웹·core·안경(g2)이 함께 쓰는 작은 다국어 장치. 바깥 라이브러리 없음.
//
// 꼴:
// - 글 묶음(catalog)은 자리(area)마다 언어마다 한 파일: ko/<area>.ts(원본, `as const`) · en/<area>.ts(`satisfies Shape<typeof ko>`).
//   en 에 열쇠가 빠지거나 남으면 typecheck 가 깨지고, catalogs.test.ts 가 한 번 더 본다(열쇠·자리표 {이름} 짝).
// - 앱마다 묶음 모음(ko/web.ts·ko/core.ts·ko/g2.ts …)을 makeI18n 에 넣어 `t("자리.열쇠", { 이름: 값 })` 를 얻는다.
//   열쇠는 그 앱 모음의 열쇠만 받고(틀리면 typecheck), 자리표 {이름} 도 ko 글에서 읽어 꼭 넣게 한다.
// - 자리표: `{name}`. 셈 꼴(복수): 글 대신 { one, other }(Intl.PluralRules) — 값 count 로 고른다. 한국어는 보통 글 하나.
// - 언어는 이 모듈의 전역 하나(OTTO 는 한 사람당 하나 — 시간대와 같은 생각, tz.ts). core 는 주인 설정을, 웹은 /api/auth/state 를 넣는다.
// - 없는 열쇠: 그 언어 → ko → 열쇠 글 그대로(화면이 비지 않게).

export type Lang = "ko" | "en";
export const LANGS: readonly Lang[] = ["ko", "en"];
export const DEFAULT_LANG: Lang = "ko";

export const isLang = (v: unknown): v is Lang => v === "ko" || v === "en";

/** 셈 꼴 — Intl.PluralRules 의 갈래. other 는 꼭 */
export interface Plural {
  readonly zero?: string;
  readonly one?: string;
  readonly two?: string;
  readonly few?: string;
  readonly many?: string;
  readonly other: string;
}
export type Msg = string | Plural;
export type Catalog = { readonly [key: string]: Msg };
export type Catalogs = { readonly [area: string]: Catalog };

/** en 묶음이 맞춰야 할 꼴: ko 와 같은 열쇠, 값은 글 또는 셈 꼴 */
export type Shape<C> = { readonly [K in keyof C]: Msg };
/** 앱 모음의 en 꼴 */
export type BundleShape<T> = { readonly [A in keyof T]: Shape<T[A]> };

/** 모음의 모든 열쇠 「자리.열쇠」 */
export type KeyOf<T> = { [A in keyof T & string]: `${A}.${keyof T[A] & string}` }[keyof T & string];

type Lookup<T, K extends string> = K extends `${infer A}.${infer R}` ? (A extends keyof T ? (R extends keyof T[A] ? T[A][R] : never) : never) : never;

type NamesIn<S> = S extends `${string}{${infer N}}${infer Rest}` ? N | NamesIn<Rest> : never;
type NamesOf<M> = M extends string ? NamesIn<M> : M extends Plural ? NamesIn<M[keyof M] & string> | "count" : never;

export type Params = Readonly<Record<string, string | number>>;
/** 자리표가 없으면 값 없이, 있으면 그 이름들을 꼭 */
export type ArgsOf<M> = [NamesOf<M>] extends [never] ? [params?: Params] : [params: { readonly [P in NamesOf<M>]: string | number } & Params];

// ── 전역 언어 ─────────────────────────────

let current: Lang = DEFAULT_LANG;
const listeners = new Set<(l: Lang) => void>();

export function language(): Lang {
  return current;
}

/** 언어 바꾸기. 모르는 값이면 바꾸지 않고 false */
export function setLanguage(l: unknown): boolean {
  if (!isLang(l)) return false;
  if (l === current) return true;
  current = l;
  for (const f of listeners) f(l);
  return true;
}

/** 언어가 바뀌면 부른다. 끄개를 돌려준다(React useSyncExternalStore 꼴) */
export function onLanguage(f: (l: Lang) => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

// ── 글 만들기 ─────────────────────────────

/** {이름} 을 값으로. 없는 값은 {이름} 그대로 둔다(빈칸보다 찾기 쉽다) */
export function interpolate(s: string, p?: Params): string {
  if (!p || !s.includes("{")) return s;
  return s.replace(/\{([A-Za-z0-9_]+)\}/g, (all, name: string) => (Object.hasOwn(p, name) ? String(p[name]) : all));
}

const pluralCache = new Map<Lang, Intl.PluralRules>();
function pluralOf(lang: Lang, n: number): keyof Plural {
  let r = pluralCache.get(lang);
  if (!r) {
    r = new Intl.PluralRules(lang);
    pluralCache.set(lang, r);
  }
  return r.select(n) as keyof Plural;
}

/** 한 글(Msg)을 그 언어로 */
export function render(m: Msg, lang: Lang, p?: Params): string {
  if (typeof m === "string") return interpolate(m, p);
  const n = Number(p?.count ?? 0);
  const form = m[pluralOf(lang, n)] ?? m.other;
  return interpolate(form, p);
}

/** 글 속 자리표 이름(시험·짝 검사용) */
export function placeholders(m: Msg): string[] {
  const forms = typeof m === "string" ? [m] : Object.values(m).filter((x): x is string => typeof x === "string");
  const out = new Set<string>();
  for (const f of forms) for (const x of f.matchAll(/\{([A-Za-z0-9_]+)\}/g)) out.add(x[1]!);
  if (typeof m !== "string") out.add("count");
  return [...out].sort();
}

export interface I18n<T extends Catalogs> {
  /** 지금 언어로 */
  t<K extends KeyOf<T>>(key: K, ...args: ArgsOf<Lookup<T, K>>): string;
  /** 정한 언어로(시험·다른 사람에게 보낼 글) */
  tIn<K extends KeyOf<T>>(lang: Lang, key: K, ...args: ArgsOf<Lookup<T, K>>): string;
  /** 언어 묶음 넣기(웹은 en 을 고를 때 받아 넣는다) */
  add(lang: Lang, bundle: BundleShape<T>): void;
  has(lang: Lang): boolean;
}

export function makeI18n<T extends Catalogs>(ko: T, more: Partial<Record<Lang, BundleShape<T>>> = {}): I18n<T> {
  const bundles = new Map<Lang, { readonly [area: string]: Catalog }>([["ko", ko]]);
  for (const l of LANGS) if (more[l]) bundles.set(l, more[l] as { readonly [area: string]: Catalog });
  const find = (lang: Lang, key: string): Msg | undefined => {
    const dot = key.indexOf(".");
    if (dot < 0) return undefined;
    const area = key.slice(0, dot);
    const k = key.slice(dot + 1);
    return bundles.get(lang)?.[area]?.[k];
  };
  const tIn = (lang: Lang, key: string, p?: Params): string => {
    const own = find(lang, key);
    if (own !== undefined) return render(own, lang, p);
    const base = find("ko", key);
    return base !== undefined ? render(base, "ko", p) : key;
  };
  return {
    t: ((key: string, p?: Params) => tIn(current, key, p)) as I18n<T>["t"],
    tIn: tIn as I18n<T>["tIn"],
    add(lang, bundle) {
      bundles.set(lang, bundle as { readonly [area: string]: Catalog });
    },
    has: (lang) => bundles.has(lang),
  };
}

// ── 모델 지시문(O-51 ②-2a 정책) ─────────────────────────────
// 지시문(시스템 프롬프트)은 한국어 원문 그대로 둔다 — 한국어 주인의 운영 호출은 한 바이트도 바뀌지 않는다.
// 주인 언어가 ko 가 아니면 지시문 끝에 「그 언어로 답하라」 한 단락만 붙인다(모델은 한국어 지시를 읽고 영어로 답할 수 있다).
// 영어 지시문을 따로 두지 않은 까닭: 지시문 수십 개를 두 벌로 고치면 한쪽만 고쳐지는 틈이 생기고, 평가(eval-*)도 두 벌이 된다.

const ANSWER_IN: Record<Exclude<Lang, "ko">, string> = {
  en: "Language: the owner reads English. Write every reply, title, summary and any text meant for the owner in natural English, even though the instructions above are in Korean. Keep proper nouns, quotes and code as they are. When a JSON format is required, keep its keys exactly as specified and write only the human-readable values in English.",
};

/** 지시문 + (ko 가 아니면) 답 언어 한 단락. ko 면 받은 글 그대로(같은 문자열) */
export function withAnswerLanguage(system: string, lang: Lang = current): string {
  if (lang === "ko") return system;
  return `${system}\n\n${ANSWER_IN[lang]}`;
}
