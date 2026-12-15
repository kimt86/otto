// herdr pane.read(format ansi)의 글을 줄·조각으로 — 다른 회사 에이전트 화면 보기(O-55). 순수 함수만(화면은 agent-pane.tsx).
// SGR(ESC [ … m)만 색·굵기로 읽고, 그 밖의 제어 문자열(커서 이동·OSC·화면 지우기)은 버린다. 화면은 읽기 전용이라 커서 위치는 그리지 않는다.
// 색: 16색은 termTheme() 의 ANSI 판(종이·먹 두 벌), 256색·24비트는 값 그대로.

export interface AnsiStyle {
  fg: string | null;
  bg: string | null;
  bold: boolean;
  dim: boolean;
  italic: boolean;
  underline: boolean;
  inverse: boolean;
}

export interface AnsiSpan {
  text: string;
  style: AnsiStyle;
}

/** 16색 이름 순서(xterm 테마 키와 같다) */
export const ANSI16 = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white", "brightBlack", "brightRed", "brightGreen", "brightYellow", "brightBlue", "brightMagenta", "brightCyan", "brightWhite"] as const;
export type Ansi16Palette = Record<(typeof ANSI16)[number], string>;

const PLAIN: AnsiStyle = { fg: null, bg: null, bold: false, dim: false, italic: false, underline: false, inverse: false };

const hex = (n: number) => n.toString(16).padStart(2, "0");

/** xterm 256색 → #rrggbb(16 아래는 판에서) */
export function color256(n: number, pal: Ansi16Palette): string | null {
  if (!Number.isInteger(n) || n < 0 || n > 255) return null;
  if (n < 16) return pal[ANSI16[n]!];
  if (n < 232) {
    const i = n - 16;
    const step = (v: number) => (v === 0 ? 0 : 55 + v * 40);
    return `#${hex(step(Math.floor(i / 36)))}${hex(step(Math.floor(i / 6) % 6))}${hex(step(i % 6))}`;
  }
  const g = 8 + (n - 232) * 10;
  return `#${hex(g)}${hex(g)}${hex(g)}`;
}

/** SGR 매개변수 한 묶음을 style 에 적용 */
export function applySgr(prev: AnsiStyle, params: number[], pal: Ansi16Palette): AnsiStyle {
  const s = { ...prev };
  if (params.length === 0) params = [0];
  for (let i = 0; i < params.length; i++) {
    const p = params[i]!;
    if (p === 0) Object.assign(s, PLAIN);
    else if (p === 1) s.bold = true;
    else if (p === 2) s.dim = true;
    else if (p === 3) s.italic = true;
    else if (p === 4) s.underline = true;
    else if (p === 7) s.inverse = true;
    else if (p === 22) s.bold = s.dim = false;
    else if (p === 23) s.italic = false;
    else if (p === 24) s.underline = false;
    else if (p === 27) s.inverse = false;
    else if (p >= 30 && p <= 37) s.fg = pal[ANSI16[p - 30]!];
    else if (p === 39) s.fg = null;
    else if (p >= 40 && p <= 47) s.bg = pal[ANSI16[p - 40]!];
    else if (p === 49) s.bg = null;
    else if (p >= 90 && p <= 97) s.fg = pal[ANSI16[p - 90 + 8]!];
    else if (p >= 100 && p <= 107) s.bg = pal[ANSI16[p - 100 + 8]!];
    else if (p === 38 || p === 48) {
      const mode = params[i + 1];
      let c: string | null = null;
      if (mode === 5) {
        c = color256(params[i + 2] ?? -1, pal);
        i += 2;
      } else if (mode === 2) {
        const [r, g, b] = [params[i + 2], params[i + 3], params[i + 4]].map((v) => Math.max(0, Math.min(255, v ?? 0)));
        c = `#${hex(r!)}${hex(g!)}${hex(b!)}`;
        i += 4;
      } else break;
      if (p === 38) s.fg = c;
      else s.bg = c;
    }
  }
  return s;
}

const same = (a: AnsiStyle, b: AnsiStyle) => a.fg === b.fg && a.bg === b.bg && a.bold === b.bold && a.dim === b.dim && a.italic === b.italic && a.underline === b.underline && a.inverse === b.inverse;

/**
 * ANSI 글 → 줄마다 조각. 끝의 빈 줄은 뺀다. 같은 꼴이 이어지면 한 조각으로 붙인다.
 * 버리는 것: CSI 의 m 아닌 끝 글자(커서·지우기), OSC(ESC ] … BEL/ST), 그 밖의 ESC 두 글자, \r, 그 밖의 C0 제어 문자(탭은 공백 두 칸).
 */
export function parseAnsi(raw: string, pal: Ansi16Palette): AnsiSpan[][] {
  const lines: AnsiSpan[][] = [[]];
  let style: AnsiStyle = PLAIN;
  let buf = "";
  const flush = () => {
    if (!buf) return;
    const line = lines[lines.length - 1]!;
    const last = line[line.length - 1];
    if (last && same(last.style, style)) last.text += buf;
    else line.push({ text: buf, style });
    buf = "";
  };
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!;
    if (ch === "\u001b") {
      const next = raw[i + 1];
      if (next === "[") {
        let j = i + 2;
        while (j < raw.length && !/[@-~]/.test(raw[j]!)) j++;
        const body = raw.slice(i + 2, j);
        if (raw[j] === "m" && /^[\d;:]*$/.test(body)) {
          flush();
          style = applySgr(
            style,
            body === "" ? [] : body.split(/[;:]/).map((v) => (v === "" ? 0 : Number(v))),
            pal,
          );
        }
        i = j;
      } else if (next === "]") {
        let j = i + 2;
        while (j < raw.length && raw[j] !== "\u0007" && !(raw[j] === "\u001b" && raw[j + 1] === "\\")) j++;
        i = raw[j] === "\u0007" ? j : j + 1;
      } else i += 1;
      continue;
    }
    if (ch === "\n") {
      flush();
      lines.push([]);
      continue;
    }
    if (ch === "\t") {
      buf += "  ";
      continue;
    }
    if (ch < " " || ch === "\u007f") continue;
    buf += ch;
  }
  flush();
  while (lines.length > 1 && lines[lines.length - 1]!.every((s) => !s.text.trim())) lines.pop();
  return lines;
}

/** 조각의 CSS(뒤집기·흐림 포함). fg·bg 가 없으면 화면 기본(먹·종이) */
export function spanCss(s: AnsiStyle, base: { fg: string; bg: string }): Record<string, string> {
  let fg = s.fg;
  let bg = s.bg;
  if (s.inverse) [fg, bg] = [bg ?? base.bg, fg ?? base.fg];
  const css: Record<string, string> = {};
  if (fg) css.color = fg;
  if (bg) css.backgroundColor = bg;
  if (s.bold) css.fontWeight = "600";
  if (s.dim) css.opacity = "0.62";
  if (s.italic) css.fontStyle = "italic";
  if (s.underline) css.textDecoration = "underline";
  return css;
}
