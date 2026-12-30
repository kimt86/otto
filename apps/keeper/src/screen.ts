// 세션 하나의 화면 기억. @xterm/headless 로 그려 두고, 붙는 화면에 줄 스냅숏(ANSI)을 만든다.
//
// 스냅숏은 @xterm/addon-serialize 를 쓰지 않고 여기서 만든다(2026-12-30). 무작위 출력으로 견주니 0.14 는 1,500번 가운데 444번 어긋났다:
//   스크롤 구역·문자 집합·저장된 커서·탭 자리·커서 숨김·마우스 좌표 꼴·줄 끝에 걸린 커서를 적지 않고, 아래쪽 바탕색 줄을 빠뜨린다.
//   그러면 붙은 뒤에 오는 출력이 다른 자리에 그려진다. screen.test.ts 가 같은 방법으로 지킨다.
// 그러려고 xterm 의 안쪽(_core)을 읽는다 → package.json 에 판을 못 박았다. 판을 올리면 screen.test.ts 를 돌린다.
//
// 쓰기는 writeSync 로 한다: 쓴 즉시 화면이 되므로 seq 와 스냅숏이 어긋날 틈이 없고, 비동기 버퍼의 50MB 한도에 걸려 출력을 잃는 일도 없다.
import { createRequire } from "node:module";
import type { Unicode11Addon as Unicode11AddonT } from "@xterm/addon-unicode11";
import type { Terminal as TerminalT } from "@xterm/headless";

const require = createRequire(import.meta.url);
const { Terminal } = require("@xterm/headless") as { Terminal: typeof TerminalT };
const { Unicode11Addon } = require("@xterm/addon-unicode11") as { Unicode11Addon: typeof Unicode11AddonT };

export const SCROLLBACK = 5000;

interface Attr {
  fg: number;
  bg: number;
  /** 밑줄 모양·색, 링크 */
  extended?: { underlineStyle: number; underlineColor: number; urlId: number };
}
type Cell = Attr & { getChars(): string; getWidth(): number };
interface Line {
  isWrapped: boolean;
  getCell(x: number, cell?: Cell): Cell | undefined;
}
interface Buf {
  baseY: number;
  getLine(y: number): Line | undefined;
  getNullCell(): Cell;
}
interface CoreBuffer {
  x: number;
  y: number;
  ybase: number;
  scrollTop: number;
  scrollBottom: number;
  savedX: number;
  savedY: number;
  savedCurAttrData: Attr;
  savedCharset: object | undefined;
  tabs: Record<number, boolean | undefined>;
}
interface Core {
  writeSync(d: string | Uint8Array): void;
  buffers: { active: CoreBuffer; normal: CoreBuffer; alt: CoreBuffer };
  coreService: { isCursorHidden: boolean; decPrivateModes: { cursorStyle?: string; cursorBlink?: boolean; origin: boolean } };
  coreMouseService: { activeEncoding: string };
  _charsetService: { glevel: number; charset: object | undefined; _charsets: (Record<string, string> | undefined)[] };
  _inputHandler: { _curAttrData: Attr; _eraseInBufferLine(y: number, from: number, to: number, clearWrap: boolean): void; _resetBufferLine(y: number): void; _parser: { reset(): void } };
  _writeBuffer: { _isSyncWriting: boolean; _syncCalls: number; _writeBuffer: unknown[]; _callbacks: unknown[] };
  _oscLinkService: { getLinkData(id: number): { uri: string; id?: string } | undefined };
}

export interface ScreenEvents {
  title?(t: string): void;
  bell?(): void;
  notify?(text: string): void;
  /** 되묻는 말에 대한 답 → pty 입력으로 */
  reply?(d: string): void;
}

/** 글 속의 제어 문자를 뺀다(제목·알림을 다시 제어 문자열에 넣을 때) */
// eslint-disable-next-line no-control-regex
const plain = (s: string, max: number): string => s.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").slice(0, max);

const HAS_EXT = 0x10000000;
/** 빈 칸이어도 보이는 것: 반전·밑줄·취소선 */
const VISIBLE = 0x94000000;

/** xterm AttributeData 의 fg·bg 비트 → SGR(0 부터 다시). 비트 자리는 common/buffer/Constants.ts */
export function sgrOf(a: Attr): string {
  const p: (string | number)[] = [0];
  if (a.fg & 0x8000000) p.push(1);
  if (a.bg & 0x8000000) p.push(2);
  if (a.bg & 0x4000000) p.push(3);
  // 링크가 걸린 칸은 xterm 이 밑줄 모양을 「점선」으로 답한다 — 프로그램이 준 것이 아니다
  const style = a.bg & HAS_EXT && !a.extended?.urlId ? (a.extended?.underlineStyle ?? 0) : 0;
  if (style > 1) p.push(`4:${style}`);
  else if (a.fg & 0x10000000) p.push(4);
  if (a.fg & 0x20000000) p.push(5);
  if (a.fg & 0x4000000) p.push(7);
  if (a.fg & 0x40000000) p.push(8);
  if (a.fg & 0x80000000) p.push(9);
  if (a.bg & 0x40000000) p.push(53);
  const color = (v: number, base: number): void => {
    const mode = v & 0x3000000;
    const c = v & 0xffffff;
    if (mode === 0x3000000) p.push(base + 8, 2, (c >> 16) & 255, (c >> 8) & 255, c & 255);
    else if (mode === 0x2000000) p.push(base + 8, 5, c & 255);
    else if (mode === 0x1000000) p.push((c & 255) < 8 ? base + (c & 255) : base + 60 + ((c & 255) - 8));
  };
  color(a.fg, 30);
  color(a.bg, 40);
  const u = style ? a.extended!.underlineColor : 0;
  if ((u & 0x3000000) === 0x3000000) p.push(`58:2::${(u >> 16) & 255}:${(u >> 8) & 255}:${u & 255}`);
  else if (u & 0x3000000) p.push(`58:5:${u & 255}`);
  return `\x1b[${p.join(";")}m`;
}

export class Screen {
  readonly term: TerminalT;
  private readonly core: Core;
  title = "";

  constructor(cols: number, rows: number, ev: ScreenEvents = {}, scrollback = SCROLLBACK) {
    this.term = new Terminal({ cols, rows, scrollback, allowProposedApi: true, logLevel: "off", windowOptions: { getWinSizeChars: true } });
    // 형은 @xterm/xterm 것이라 headless 와 이름만 다르다
    this.term.loadAddon(new Unicode11Addon() as never);
    // 웹 터미널(shell-view.tsx)과 같은 글자 폭
    this.term.unicode.activeVersion = "11";
    this.core = (this.term as unknown as { _core: Core })._core;
    this.term.onTitleChange((t) => {
      this.title = plain(t, 500);
      ev.title?.(this.title);
    });
    this.term.onBell(() => ev.bell?.());
    this.term.onData((d) => ev.reply?.(d));
    // xterm 6.0.0 의 흠: 커서가 맨 아랫줄 끝에 있을 때 CSI 1 J 가 없는 다음 줄을 건드려 던진다 → 그 자리만 같은 뜻으로 직접 지운다
    this.term.parser.registerCsiHandler({ final: "J" }, (p) => {
      const b = this.core.buffers.active;
      if (p[0] !== 1 || b.y !== this.term.rows - 1 || b.x + 1 < this.term.cols) return false;
      const h = this.core._inputHandler;
      h._eraseInBufferLine(b.y, 0, b.x + 1, true);
      for (let y = b.y - 1; y >= 0; y--) h._resetBufferLine(y);
      return true;
    });
    this.term.parser.registerOscHandler(9, (d) => {
      // OSC 9;<숫자>;… 는 진행률 같은 ConEmu 명령 — 알림이 아니다
      if (d && !/^\d+(;|$)/.test(d)) ev.notify?.(plain(d, 4000));
      return true;
    });
    this.term.parser.registerOscHandler(777, (d) => {
      const [kind, title, ...body] = d.split(";");
      if (kind === "notify") ev.notify?.(plain([title, body.join(";")].filter(Boolean).join(": "), 4000));
      return true;
    });
  }

  get cols(): number {
    return this.term.cols;
  }
  get rows(): number {
    return this.term.rows;
  }
  get appCursor(): boolean {
    return this.term.modes.applicationCursorKeysMode;
  }
  get bracketedPaste(): boolean {
    return this.term.modes.bracketedPasteMode;
  }

  /**
   * 화면에 쓴다. xterm 이 던져도 세션은 산다: 던진 채 두면 writeSync 가 「쓰는 중」에 갇혀 화면이 영영 멈추므로 풀어 준다.
   * 그 덩어리의 나머지는 화면 기억에서만 빠진다(화면들에 보내는 출력은 그대로). 다음 번 다시 그리기에 맞춰진다. 던졌으면 그 오류를 돌려준다.
   */
  write(d: string | Uint8Array): unknown {
    if (!d.length) return null;
    try {
      this.core.writeSync(d);
      return null;
    } catch (e) {
      const w = this.core._writeBuffer;
      w._writeBuffer.length = 0;
      w._callbacks.length = 0;
      w._isSyncWriting = false;
      w._syncCalls = 0;
      this.core._inputHandler._parser.reset();
      return e ?? new Error("screen write failed");
    }
  }

  resize(cols: number, rows: number): void {
    if (cols !== this.term.cols || rows !== this.term.rows) this.term.resize(cols, rows);
  }

  cursor(): { x: number; y: number } {
    const b = this.term.buffer.active;
    return { x: Math.min(b.cursorX, this.term.cols - 1), y: b.cursorY };
  }

  /** 빈 터미널에 쓰면 지금 화면이 되는 ANSI. scrollback: 담을 지난 줄 수(없으면 전부) */
  snapshot(scrollback = Infinity): string {
    const { core, term } = this;
    const { normal, active } = core.buffers;
    const nb = term.buffer.normal as unknown as Buf;
    let s = this.rowsOf(nb, Math.max(0, nb.baseY - scrollback), nb.baseY + term.rows);
    if (active !== normal) {
      // 앞 화면의 커서(1049h 가 저장하는 것)와 구역은 넘어가기 전에 되돌린다
      const cs = graphics(normal.savedCharset);
      s += `${this.bufferState(normal, false)}${sgrOf(normal.savedCurAttrData)}${cs ? "\x1b(0" : ""}\x1b[?1049h${cs ? "\x1b(B" : ""}\x1b[0m\x1b[2J\x1b[H`;
      s += this.rowsOf(term.buffer.alternate as unknown as Buf, 0, term.rows);
    }
    return s + this.bufferState(active, true) + this.modes();
  }

  private link(id: number): string {
    const l = id ? this.core._oscLinkService.getLinkData(id) : undefined;
    return l ? `\x1b]8;${l.id ? `id=${plain(l.id, 200)}` : ""};${plain(l.uri, 4000)}\x1b\\` : "\x1b]8;;\x1b\\";
  }

  /** 왼쪽 위에서 시작해 [from, to) 줄을 차례로 쓴다. 넘친 줄은 스크롤되어 지난 줄이 된다 */
  private rowsOf(buf: Buf, from: number, to: number): string {
    const { cols } = this.term;
    const cell = buf.getNullCell();
    const parts: string[] = [];
    for (let y = from; y < to; y++) {
      const line = buf.getLine(y);
      if (!line) break;
      let s = "";
      let sgr = "\x1b[0m";
      let url = 0;
      /** 지금 커서 칸. -1: 터미널마다 폭이 다를 수 있는 글자를 막 찍어 알 수 없다 */
      let px = 0;
      const style = (c: Attr): void => {
        const next = sgrOf(c);
        if (next !== sgr) s += sgr = next;
      };
      let last: { empty: boolean; bg: number } = { empty: true, bg: 0 };
      for (let x = 0; x < cols; ) {
        const c = line.getCell(x, cell);
        if (!c) break;
        let chars = c.getChars();
        let w = c.getWidth();
        if ((w === 0 || chars === "") && c.fg & VISIBLE) {
          // 글자는 없는데 반전·밑줄이 남은 칸은 눈에 보인다(두 칸 글자가 반만 지워진 자리, 두 칸 글자가 넘어가며 남긴 줄 끝)
          chars = " ";
          w = 1;
        }
        if (chars === "" || w === 0) {
          // 빈 칸: 바탕색이 같은 데까지 한 번에
          const bg = c.bg & 0x3ffffff;
          let n = 1;
          while (x + n < cols) {
            const d = line.getCell(x + n, cell)!;
            if (d.fg & VISIBLE || (d.getWidth() !== 0 && d.getChars() !== "") || (d.bg & 0x3ffffff) !== bg) break;
            n++;
          }
          if (bg) {
            if (px !== x) s += `\x1b[${x + 1}G`;
            px = x;
            style({ fg: 0, bg });
            s += `\x1b[${n}X`;
          }
          x += n;
          last = { empty: true, bg };
          continue;
        }
        if (px !== x) s += `\x1b[${x + 1}G`;
        style(c);
        const id = c.bg & HAS_EXT ? (c.extended?.urlId ?? 0) : 0;
        if (id !== url) s += this.link((url = id));
        s += chars;
        x += w;
        px = chars.length > 2 || chars.includes("\ufe0f") ? -1 : x;
        last = { empty: false, bg: 0 };
      }
      if (url) s += this.link(0);
      s += "\x1b[0m";
      if (y + 1 < to) {
        if (buf.getLine(y + 1)?.isWrapped) {
          // 접힌 줄: 줄 끝을 채워 저절로 넘어가게 해야 「한 줄이 접힌 것」으로 남는다. 넘기는 글자는 바탕색 없이(새 줄이 그 색으로 칠해진다)
          if (last.empty) s += `\x1b[${cols}G `;
          s += " \r\x1b[X";
          if (last.empty) s += `\x1b[A\x1b[${cols}G${last.bg ? sgrOf({ fg: 0, bg: last.bg }) : ""}\x1b[X\x1b[0m\x1b[B\r`;
        } else s += "\r\n";
      }
      parts.push(s);
    }
    return parts.join("");
  }

  /** 버퍼마다 따로인 것: 탭 자리·저장된 커서·스크롤 구역·커서 */
  private bufferState(b: CoreBuffer, active: boolean): string {
    const { rows, cols } = this.term;
    let s = "";
    const stops: number[] = [];
    for (let i = 0; i < cols; i++) if (b.tabs[i]) stops.push(i);
    const usual: number[] = [];
    for (let i = 0; i < cols; i += 8) usual.push(i);
    if (stops.join() !== usual.join()) {
      s += "\x1b[3g";
      for (const x of stops) s += `\x1b[${x + 1}G\x1bH`;
    }
    const savedRow = Math.min(Math.max(b.savedY - b.ybase, 0), rows - 1);
    const a = b.savedCurAttrData;
    if (active && (b.savedX || savedRow || a.fg || a.bg || b.savedCharset)) {
      const cs = graphics(b.savedCharset);
      s += `${cs ? "\x1b(0" : ""}${sgrOf(a)}\x1b[${savedRow + 1};${Math.min(b.savedX, cols - 1) + 1}H\x1b7${cs ? "\x1b(B" : ""}`;
    }
    if (b.scrollTop !== 0 || b.scrollBottom !== rows - 1) s += `\x1b[${b.scrollTop + 1};${b.scrollBottom + 1}r`;
    if (!active) s += this.cursorTo(b, false);
    return s;
  }

  private cursorTo(b: CoreBuffer, origin: boolean): string {
    const { cols } = this.term;
    const row = origin ? b.y - b.scrollTop : b.y;
    if (b.x < cols) return `\x1b[${row + 1};${b.x + 1}H`;
    // 줄 끝에 걸린 커서(다음 글자가 아랫줄로 넘어갈 차례): 마지막 글자를 다시 찍어야만 만들 수 있다
    const buf = b === this.core.buffers.normal ? this.term.buffer.normal : this.term.buffer.alternate;
    const line = buf.getLine(b.ybase + b.y);
    let x = cols - 1;
    if (line?.getCell(x)?.getWidth() === 0 && x > 0) x--;
    const cell = line?.getCell(x) as unknown as (Attr & { getChars(): string }) | undefined;
    return `\x1b[${row + 1};${x + 1}H${cell ? sgrOf(cell) : ""}${cell?.getChars() || " "}`;
  }

  /** 터미널 전체에 하나인 것. 커서 자리를 건드리는 것(원점 모드)이 있어 커서와 색을 맨 뒤에 둔다 */
  private modes(): string {
    const { core, term } = this;
    const m = term.modes;
    const b = core.buffers.active;
    const cs = core._charsetService;
    let s = "";
    if (m.applicationCursorKeysMode) s += "\x1b[?1h";
    if (m.applicationKeypadMode) s += "\x1b=";
    if (m.bracketedPasteMode) s += "\x1b[?2004h";
    if (m.reverseWraparoundMode) s += "\x1b[?45h";
    if (m.sendFocusMode) s += "\x1b[?1004h";
    const mouse = { none: "", x10: "\x1b[?9h", vt200: "\x1b[?1000h", drag: "\x1b[?1002h", any: "\x1b[?1003h" }[m.mouseTrackingMode];
    s += mouse;
    const e = core.coreMouseService.activeEncoding;
    if (e === "SGR") s += "\x1b[?1006h";
    else if (e === "SGR_PIXELS") s += "\x1b[?1016h";
    const { cursorStyle, cursorBlink, origin } = core.coreService.decPrivateModes;
    if (cursorStyle) s += `\x1b[${{ block: 1, underline: 3, bar: 5 }[cursorStyle as "block"] + (cursorBlink ? 0 : 1)} q`;
    if (core.coreService.isCursorHidden) s += "\x1b[?25l";
    if (this.title) s += `\x1b]2;${this.title}\x07`;
    if (origin) s += "\x1b[?6h";
    s += this.cursorTo(b, origin);
    if (m.wraparoundMode === false) s += "\x1b[?7l";
    if (m.insertMode) s += "\x1b[4h";
    s += sgrOf(core._inputHandler._curAttrData);
    // 문자 집합: 줄 긋기(DEC special graphics)만 쓰인다
    const slots = ["(", ")", "*", "+"];
    for (let g = 0; g < 4; g++) if (graphics(g === cs.glevel ? cs.charset : cs._charsets[g])) s += `\x1b${slots[g]}0`;
    if (cs.glevel === 1) s += "\x0e";
    else if (cs.glevel === 2) s += "\x1bn";
    else if (cs.glevel === 3) s += "\x1bo";
    return s;
  }

  /** 화면 글. lines 가 있으면 지난 줄까지 끝에서 그만큼 */
  text(lines?: number): string {
    const b = this.term.buffer.active;
    const end = b.baseY + this.term.rows;
    const start = lines === undefined ? b.baseY : Math.max(0, end - lines);
    const out: string[] = [];
    for (let i = start; i < end; i++) out.push(b.getLine(i)?.translateToString(true) ?? "");
    return out.join("\n");
  }

  /** 색이 든 화면 글: 줄마다 이어지는 ANSI. 커서를 옮기지 않고(빈 칸은 공백) 줄은 \n 으로 나눈다 */
  ansi(lines?: number): string {
    const b = this.term.buffer.active as unknown as Buf;
    const end = b.baseY + this.term.rows;
    const start = lines === undefined ? b.baseY : Math.max(0, end - lines);
    const cell = b.getNullCell();
    const out: string[] = [];
    for (let y = start; y < end; y++) {
      const line = b.getLine(y);
      let s = "";
      let keep = 0;
      let sgr = "\x1b[0m";
      for (let x = 0; line && x < this.term.cols; ) {
        const c = line.getCell(x, cell)!;
        const chars = c.getWidth() === 0 ? "" : c.getChars();
        const next = sgrOf(chars ? c : { fg: 0, bg: c.bg & 0x3ffffff });
        if (next !== sgr) s += sgr = next;
        s += chars || " ";
        if (chars.trim() || sgr !== "\x1b[0m") keep = s.length;
        x += Math.max(1, c.getWidth());
      }
      s = s.slice(0, keep);
      out.push(s.includes("\x1b") ? `${s}\x1b[0m` : s);
    }
    return out.join("\n");
  }

  dispose(): void {
    this.term.dispose();
  }
}

/** 줄 긋기 문자 집합인가(표에 ` → ◆ 가 있다) */
function graphics(c: object | undefined): boolean {
  return !!c && (c as Record<string, string>)["`"] === "◆";
}
