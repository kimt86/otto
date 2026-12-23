// 테마: 시간 따라(기본, O-44) · 밝은(종이) · 어두운(먹지) · 기기 따라 — docs/design.md §2.1.
// 고른 값은 이 기기 localStorage['otto.theme'](light|dark|system, 없으면 시간 따라). 밝은·어두운·기기 따라는 시간 따라를 덮는다.
// 첫 그리기 전에는 public/theme.js 가 같은 일을 한다(깜빡임 방지 — 인라인 script 는 CSP 에 걸려 파일로 둔다).
// <html data-theme> 와 theme-color meta 두 개(밝은·어두운)를 맞춘다. 색 테마 여러 벌은 없앴다(옛 색 테마 저장값은 읽지 않는다).
import { paintDaylight } from "./daylight.ts";
import { t } from "../i18n.ts";

export type ThemeChoice = "time" | "system" | "light" | "dark";
export const THEME_KEY = "otto.theme";
/** 주소창·상태 막대 색 = 종이(--paper). design/tokens.css 와 같은 값(시험이 본다) */
export const THEME_COLOR = { light: "#E6E7E2", dark: "#212428" } as const;
export const THEME_CHOICES: { id: ThemeChoice; label: string; icon: "clock" | "monitor" | "sun" | "moon" }[] = [
  { id: "time", get label() { return t("common.themeTime"); }, icon: "clock" },
  { id: "light", get label() { return t("common.themeLight"); }, icon: "sun" },
  { id: "dark", get label() { return t("common.themeDark"); }, icon: "moon" },
  { id: "system", get label() { return t("common.themeSystem"); }, icon: "monitor" },
];

/** 저장값 → 고른 것. 없거나 모르는 값이면 시간 따라(기본) */
export function themeOf(v: string | null): ThemeChoice {
  return v === "light" || v === "dark" || v === "system" ? v : "time";
}

export function readTheme(): ThemeChoice {
  try {
    return themeOf(localStorage.getItem(THEME_KEY));
  } catch {
    return "time";
  }
}

/** theme-color meta 두 개에 넣을 값: 손으로 고르면 둘 다 그 색, 기기 따라면 각자. 시간 따라는 paintDaylight 가 그 시각 종이 색을 넣는다 */
export function themeColors(choice: ThemeChoice, base: { light: string; dark: string } = THEME_COLOR): { light: string; dark: string } {
  if (choice === "system" || choice === "time") return { ...base };
  return { light: base[choice], dark: base[choice] };
}

export function applyTheme(choice: ThemeChoice, doc: Document = document): void {
  const root = doc.documentElement;
  if (choice === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", choice);
  const colors = themeColors(choice);
  for (const m of doc.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    m.content = (m.media ?? "").includes("dark") ? colors.dark : colors.light;
  }
  paintDaylight(doc);
}

// ── 글자 크기(보통/크게) — docs/design.md §2.2: html font-size 16/18, 글자 단계는 rem ──
export type TextSize = "normal" | "large";
export const TEXT_SIZE_KEY = "otto.textSize";

export function readTextSize(): TextSize {
  try {
    return localStorage.getItem(TEXT_SIZE_KEY) === "large" ? "large" : "normal";
  } catch {
    return "normal";
  }
}

export function applyTextSize(size: TextSize, doc: Document = document): void {
  if (size === "large") doc.documentElement.setAttribute("data-text-size", "large");
  else doc.documentElement.removeAttribute("data-text-size");
}

export function setTextSize(size: TextSize): void {
  try {
    if (size === "normal") localStorage.removeItem(TEXT_SIZE_KEY);
    else localStorage.setItem(TEXT_SIZE_KEY, size);
  } catch {
    // 이번 실행 동안만
  }
  applyTextSize(size, document);
}

// ── 테마가 바뀌는 그 순간에는 색 전이를 멈춘다(J3-5) ──
// 까닭: .shell 은 저녁판 turn 때문에 background-color 를 --m-turn(700ms)으로 옮긴다. 테마(시스템·손으로)가 바뀌면 토큰은 한 번에
// 바뀌는데 .shell 바탕만 700ms 동안 옛 색에 남아, --paper 를 직접 칠한 sticky 머리·줄(.book-lenses·.book-day__head·.d-swipe__top)과
// 줄무늬가 졌다. 테마가 바뀌는 프레임에만 <html data-theme-flip> 을 달아 base.css 가 모든 transition 을 끄고, 두 프레임 뒤 뗀다.
// 시간 따라의 낮 ↔ 밤 넘어감(--side 1.2s)도 테마를 손으로 바꾸는 그 순간에는 멈춘다(:root[data-theme-flip] 가 :root 의 transition 도 끈다).
export const THEME_FLIP_ATTR = "data-theme-flip";

/** 이번 테마 변경을 전이 없이 한 번에 칠한다. 다음다음 프레임에 표지를 뗀다 */
export function holdThemeFlip(doc: Document = document): void {
  const root = doc.documentElement;
  root.setAttribute(THEME_FLIP_ATTR, "");
  const win = doc.defaultView;
  if (!win || typeof win.requestAnimationFrame !== "function") {
    root.removeAttribute(THEME_FLIP_ATTR);
    return;
  }
  // 표지가 달린 채로 새 색을 계산해 두게 한다(이 계산에서 transition 이 시작되지 않는다)
  void win.getComputedStyle(root).backgroundColor;
  win.requestAnimationFrame(() => win.requestAnimationFrame(() => root.removeAttribute(THEME_FLIP_ATTR)));
}

/** 앱이 열린 채 시스템 밝은·어두운이 바뀔 때도 같은 처리를 한다. 떼는 함수를 돌려준다 */
export function watchSystemTheme(win: Window = window): () => void {
  if (typeof win.matchMedia !== "function") return () => {};
  const mq = win.matchMedia("(prefers-color-scheme: dark)");
  const onChange = () => holdThemeFlip(win.document);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

export function setTheme(choice: ThemeChoice): void {
  holdThemeFlip(document);
  try {
    if (choice === "time") localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, choice);
  } catch {
    // 개인 정보 보호 모드 등 — 이번 실행 동안만
  }
  applyTheme(choice, document);
}
