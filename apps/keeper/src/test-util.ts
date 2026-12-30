// 시험·측정이 함께 쓰는 것(운영 코드는 쓰지 않는다)
import { Screen } from "./screen.ts";

/** 씨앗이 같으면 같은 수열(mulberry32) */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 색 비트에서 뜻 없는 것을 뺀다(16·256색일 때 앞 RGB 값의 찌꺼기가 위쪽 비트에 남는다) */
const color = (v: number) => ((v & 0x3000000) === 0x3000000 ? v & 0x3ffffff : (v & 0x3000000) === 0 ? 0 : v & 0x30000ff);
const norm = (v: number, flags: number) => ((color(v) | (v & flags)) >>> 0).toString(16);

/** 두 화면이 같은지 견줄 꼴: 글자·폭·색·커서·모드. history: 지난 줄까지 */
export function dump(s: Screen, history = false, wraps = true): string {
  const core = (s.term as unknown as { _core: any })._core;
  const b = s.term.buffer.active;
  const lines: string[] = [];
  for (let y = history ? 0 : b.baseY; y < b.baseY + s.rows; y++) {
    const line = b.getLine(y)!;
    // 버퍼 맨 윗줄의 접힘 표시는 이어지는 앞줄이 없어 뜻이 없다(스크롤 구역이 앞줄만 지운 자리). 그 줄이 밀려 내려간 뒤를 견줄 때는 wraps 를 끈다
    let row = wraps && line.isWrapped && y > 0 ? "~" : " ";
    for (let x = 0; x < s.cols; x++) {
      // 두 칸 글자의 뒤쪽 칸
      if (x > 0 && line.getCell(x - 1)!.getWidth() === 2) continue;
      const c = line.getCell(x) as any;
      const chars = c.getChars();
      // 빈 칸의 글자색은 보이지 않는다. 빈 칸과 공백도 눈에는 같다
      const fg = norm(c.fg, 0xfc000000);
      const bg = norm(c.bg, 0x4c000000);
      const blank = (chars === "" || chars === " ") && !(c.fg & 0x94000000) && !(c.bg & 0x40000000);
      row += blank ? ` ${color(c.bg) ? `{${color(c.bg).toString(16)}}` : ""}` : `${chars || " "}{${fg},${bg}}`;
    }
    lines.push(row);
  }
  const ab = core.buffers.active;
  const m = { ...s.term.modes } as Record<string, unknown>;
  const attr = core._inputHandler._curAttrData;
  return `${lines.join("\n")}\n${JSON.stringify({
    type: b.type,
    x: b.cursorX,
    y: b.cursorY,
    top: ab.scrollTop,
    bottom: ab.scrollBottom,
    tabs: Object.keys(ab.tabs).filter((k) => ab.tabs[k] && Number(k) < s.cols).join(),
    modes: Object.fromEntries(["applicationCursorKeysMode", "applicationKeypadMode", "bracketedPasteMode", "insertMode", "mouseTrackingMode", "originMode", "sendFocusMode", "wraparoundMode"].map((k) => [k, m[k]])),
    mouse: core.coreMouseService.activeEncoding,
    hidden: core.coreService.isCursorHidden,
    attr: [norm(attr.fg, 0xfc000000), norm(attr.bg, 0x4c000000)],
    gl: core._charsetService.glevel,
  })}`;
}

/** 여러 CLI 가 내는 것을 흉내 낸 무작위 출력 */
export function noise(r: () => number, n: number, cols = 40, rows = 12, marks = true): string {
  const pick = <T>(a: readonly T[]): T => a[Math.floor(r() * a.length)]!;
  const int = (max: number) => Math.floor(r() * max);
  const words = ["hello", "한글 출력", "日本語", "🙂", "👩‍💻", "❤️", "e\u0301", "\u1112\u1161\u11ab", "가나다라마바사아자차카타파하".repeat(3), "─│┌┐", "x".repeat(cols), " ", "tab\there", "🇰🇷"].filter((w) => marks || !/[\u0300-\u036f\u1160-\u11ff\u200d\ufe0f]/.test(w));
  let s = "";
  for (let i = 0; i < n; i++) {
    s += pick([
      () => pick(words),
      () => pick(words),
      () => pick(words),
      () => "\r\n",
      () => "\n",
      () => "\r",
      () => "\b",
      () => `\x1b[${pick([0, 1, 2, 3, 4, 7, 9, 22, 24, 27, 31, 42, 90, 105, 39, 49])}m`,
      () => `\x1b[38;5;${int(256)};48;2;${int(256)};${int(256)};${int(256)}m`,
      () => `\x1b[${int(rows) + 1};${int(cols) + 1}H`,
      () => `\x1b[${int(4)}${pick(["A", "B", "C", "D", "L", "M", "P", "@", "X", "S", "T", "K"])}`,
      // 3J(지난 줄 비우기)는 뺐다: xterm 이 저장된 커서를 새 자리로 옮기지 않는 흠이 있어 원본 쪽이 어긋난다
      () => `\x1b[${int(3)}J`,
      () => (r() < 0.3 ? pick(["\x1b[?1049h", "\x1b[?1049l"]) : ""),
      () => (r() < 0.3 ? `\x1b[${int(rows - 2) + 1};${rows - int(2)}r` : r() < 0.4 ? "\x1b[r" : ""),
      () => (r() < 0.3 ? pick(["\x1b7", "\x1b8"]) : ""),
      () => (r() < 0.3 ? pick(["\x1b(0", "\x1b(B", "\x1b(B"]) : ""),
      () => (r() < 0.2 ? pick(["\x1b[?25l", "\x1b[?25h", "\x1b[?1h", "\x1b[?1l", "\x1b[?2004h", "\x1b[?2004l", "\x1b[?1002h\x1b[?1006h", "\x1b[?1002l\x1b[?1006l", "\x1b[?7l", "\x1b[?7h", "\x1b[4h", "\x1b[4l", "\x1b[?6h", "\x1b[?6l", "\x1b[3g", "\x1bH"]) : ""),
      () => `\x1b]0;제목 ${int(100)}\x07`,
      () => (r() < 0.3 ? pick(["\x1b[6n", "\x1b[c", "\x1b]11;?\x1b\\", "\x1b[>q", "\x1bP$qm\x1b\\"]) : ""),
      () => pick(["\x1bM", "\x1bD", "\x1bE"]),
    ])();
  }
  return s;
}

/** 바이트를 아무 데서나 자른다(글자·제어 문자열 가운데도) */
export function* cut(r: () => number, b: Buffer, max = 40): Generator<Buffer> {
  for (let i = 0; i < b.length; ) {
    const n = 1 + Math.floor(r() * max);
    yield b.subarray(i, i + n);
    i += n;
  }
}
