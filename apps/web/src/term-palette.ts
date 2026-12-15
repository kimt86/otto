// 터미널 색판(xterm 셸·다른 에이전트 화면 보기 공용) — shell-view.tsx 에서 떼어 냄(O-55: 화면 보기가 xterm 묶음을 끌어오지 않게).
import { isDarkNow, tokenNow } from "./ui/daylight.ts";

export const ANSI_PAPER = {
  black: "#1B1915", red: "#B4391E", green: "#2F5D4A", yellow: "#8A6414", blue: "#44568F", magenta: "#8C3B5E", cyan: "#1F6E73", white: "#6E685D",
  brightBlack: "#6E685D", brightRed: "#A14A24", brightGreen: "#3A6549", brightYellow: "#7A5A10", brightBlue: "#3B4C82", brightMagenta: "#6A4C7D", brightCyan: "#1A5F63", brightWhite: "#575249",
};
export const ANSI_INK = {
  black: "#34302A", red: "#EC7653", green: "#86BBA0", yellow: "#D9B45A", blue: "#9DB0EA", magenta: "#E594B6", cyan: "#6CC5C9", white: "#ECE7DB",
  brightBlack: "#958F82", brightRed: "#E59A6F", brightGreen: "#8FBF9F", brightYellow: "#E6C77A", brightBlue: "#B4C3F0", brightMagenta: "#C3A3D9", brightCyan: "#8FD3D6", brightWhite: "#FFFFFF",
};
/** xterm 색: 터미널은 세션 화면과 같은 종이 판 — 테마를 따라 --paper·--ink 토큰을 읽는다(2026-12-10 「세션 화면이 다크모드로 나와」로 늘 어두운 판을 걷음).
 *  xterm 은 CSS 변수를 못 읽어 값으로 넘긴다. 「시간 따라」(O-44)면 토큰이 color-mix 라 그 시각 값을 계산해 넣는다(ui/daylight.ts tokenNow).
 *  ANSI 16색은 낮 쪽·밤 쪽 두 벌 중 하나로 정한다(가운데에서 섞지 않는다). 못 읽을 때의 값만 여기 둔다(docs/open-items.md D2-9) */
export function termTheme(): { background: string; foreground: string; cursor: string; selectionBackground: string } & typeof ANSI_PAPER {
  const doc = typeof document === "undefined" ? null : document;
  const v = (name: string, fallback: string) => (doc ? tokenNow(name, fallback, doc) : fallback);
  const light = doc ? !isDarkNow(doc) : true;
  return {
    background: v("--paper", "#F5F2EA"),
    foreground: v("--ink", "#1B1915"),
    cursor: v("--seal", "#B4391E"),
    selectionBackground: light ? "rgba(27, 25, 21, 0.16)" : "rgba(236, 231, 219, 0.2)",
    ...(light ? ANSI_PAPER : ANSI_INK),
  };
}

