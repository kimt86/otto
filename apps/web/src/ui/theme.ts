// 테마: 시스템 · 밝게 · 어둡게(설계서 §4.1·§5.0.6). 고른 값은 이 기기 localStorage['otto.theme'](light|dark, 없으면 시스템).
// 첫 그리기 전에는 public/theme.js 가 같은 일을 한다(깜빡임 방지 — 인라인 script 는 CSP 에 걸려 파일로 둔다).
// <html data-theme> 와 theme-color meta 두 개(라이트·다크)를 맞춘다.
// 색 테마(ui/color-theme.ts, 2026-12-03)는 <html data-color-theme> — 밝게·어둡게와 곱해지고, 주소창 색은 그 테마의 바탕을 따른다.
import { COLOR_THEME_KEY, colorThemeBg, readColorTheme, type ColorThemeId } from "./color-theme.ts";

export type ThemeChoice = "system" | "light" | "dark";
export const THEME_KEY = "otto.theme";
/** 주소창·상태 막대 색 = 앱 바탕(--bg) */
export const THEME_COLOR = { light: "#ebebeb", dark: "#2a2a2a" } as const;
export const THEME_CHOICES: { id: ThemeChoice; label: string; icon: "monitor" | "sun" | "moon" }[] = [
  { id: "system", label: "시스템", icon: "monitor" },
  { id: "light", label: "밝게", icon: "sun" },
  { id: "dark", label: "어둡게", icon: "moon" },
];

export function readTheme(): ThemeChoice {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

/** theme-color meta 두 개에 넣을 값: 손으로 고르면 둘 다 그 색, 시스템이면 각자. base 는 색 테마의 바탕(없으면 styles.css 기본) */
export function themeColors(choice: ThemeChoice, base: { light: string; dark: string } = THEME_COLOR): { light: string; dark: string } {
  if (choice === "system") return { ...base };
  return { light: base[choice], dark: base[choice] };
}

/** colorTheme 을 주면 <html data-color-theme> 도 맞추고 주소창 색을 그 테마의 바탕으로 */
export function applyTheme(choice: ThemeChoice, doc: Document = document, colorTheme?: ColorThemeId): void {
  const root = doc.documentElement;
  if (choice === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", choice);
  if (colorTheme) root.setAttribute("data-color-theme", colorTheme);
  const colors = themeColors(choice, colorTheme ? colorThemeBg(colorTheme) : THEME_COLOR);
  for (const m of doc.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    m.content = (m.media ?? "").includes("dark") ? colors.dark : colors.light;
  }
}

export function setTheme(choice: ThemeChoice): void {
  try {
    if (choice === "system") localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, choice);
  } catch {
    // 개인 정보 보호 모드 등 — 이번 실행 동안만
  }
  applyTheme(choice, document, readColorTheme());
}

/** 색 테마 고르기: 이 기기에 기억하고(기본값도 적어 둔다) 바로 바꾼다 */
export function setColorTheme(id: ColorThemeId): void {
  try {
    localStorage.setItem(COLOR_THEME_KEY, id);
  } catch {
    // 이번 실행 동안만
  }
  applyTheme(readTheme(), document, id);
}
