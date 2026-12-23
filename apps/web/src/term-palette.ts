// 터미널 색판(xterm 셸·다른 에이전트 화면 보기 공용) — shell-view.tsx 에서 떼어 냄(O-55: 화면 보기가 xterm 묶음을 끌어오지 않게).
import { isDarkNow, tokenNow } from "./ui/daylight.ts";

export const ANSI_PAPER = {
  black: "#25272A", red: "#A93412", green: "#23563F", yellow: "#76540C", blue: "#3E5391", magenta: "#853556", cyan: "#17636A", white: "#54575B",
  brightBlack: "#54575B", brightRed: "#93401B", brightGreen: "#2F5B40", brightYellow: "#6B4C0A", brightBlue: "#364A84", brightMagenta: "#65477A", brightCyan: "#125A60", brightWhite: "#45484C",
};
export const ANSI_INK = {
  black: "#383C42", red: "#FF8560", green: "#8ECFAB", yellow: "#E0BC63", blue: "#A6B8F2", magenta: "#EA9DBC", cyan: "#76CCD0", white: "#EDEDE9",
  brightBlack: "#A6A9AE", brightRed: "#EDA379", brightGreen: "#97C9A7", brightYellow: "#E6C77A", brightBlue: "#B4C3F0", brightMagenta: "#CBAEE0", brightCyan: "#8FD3D6", brightWhite: "#FFFFFF",
};
/** xterm 색: 터미널은 세션 화면과 같은 종이 판 — 테마를 따라 --paper·--ink 토큰을 읽는다(2026-12-10 「세션 화면이 다크모드로 나와」로 늘 어두운 판을 걷음).
 *  xterm 은 CSS 변수를 못 읽어 값으로 넘긴다. 「시간 따라」(O-44)면 토큰이 color-mix 라 그 시각 값을 계산해 넣는다(ui/daylight.ts tokenNow).
 *  ANSI 16색은 낮 쪽·밤 쪽 두 벌 중 하나로 정한다(가운데에서 섞지 않는다). 못 읽을 때의 값만 여기 둔다(docs/open-items.md D2-9) */
export function termTheme(): { background: string; foreground: string; cursor: string; selectionBackground: string } & typeof ANSI_PAPER {
  const doc = typeof document === "undefined" ? null : document;
  const v = (name: string, fallback: string) => (doc ? tokenNow(name, fallback, doc) : fallback);
  const light = doc ? !isDarkNow(doc) : true;
  return {
    background: v("--paper", "#E6E7E2"),
    foreground: v("--ink", "#25272A"),
    cursor: v("--seal", "#A93412"),
    selectionBackground: light ? "rgba(27, 25, 21, 0.16)" : "rgba(236, 231, 219, 0.2)",
    ...(light ? ANSI_PAPER : ANSI_INK),
  };
}

