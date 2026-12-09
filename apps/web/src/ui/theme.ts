// 테마: 시스템 · 밝은(종이) · 어두운(먹지) — docs/design.md §2.1. 고른 값은 이 기기 localStorage['otto.theme'](light|dark, 없으면 시스템).
// 첫 그리기 전에는 public/theme.js 가 같은 일을 한다(깜빡임 방지 — 인라인 script 는 CSP 에 걸려 파일로 둔다).
// <html data-theme> 와 theme-color meta 두 개(밝은·어두운)를 맞춘다. 색 테마 여러 벌은 없앴다(옛 색 테마 저장값은 읽지 않는다).

export type ThemeChoice = "system" | "light" | "dark";
export const THEME_KEY = "otto.theme";
/** 주소창·상태 막대 색 = 종이(--paper). design/tokens.css 와 같은 값(시험이 본다) */
export const THEME_COLOR = { light: "#F5F2EA", dark: "#151411" } as const;
export const THEME_CHOICES: { id: ThemeChoice; label: string; icon: "monitor" | "sun" | "moon" }[] = [
  { id: "system", label: "시스템", icon: "monitor" },
  { id: "light", label: "밝은", icon: "sun" },
  { id: "dark", label: "어두운", icon: "moon" },
];

export function readTheme(): ThemeChoice {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

/** theme-color meta 두 개에 넣을 값: 손으로 고르면 둘 다 그 색, 시스템이면 각자 */
export function themeColors(choice: ThemeChoice, base: { light: string; dark: string } = THEME_COLOR): { light: string; dark: string } {
  if (choice === "system") return { ...base };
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

export function setTheme(choice: ThemeChoice): void {
  try {
    if (choice === "system") localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, choice);
  } catch {
    // 개인 정보 보호 모드 등 — 이번 실행 동안만
  }
  applyTheme(choice, document);
}
