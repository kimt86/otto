// 실제 터미널 화면(O-120) — 지킴이가 붙들고 있는 칸 하나에 붙는다. 약속은 docs/ref/own-terminal.md §3.
//  - xterm 의 크기는 늘 서버가 알려 준 값(state·snapshot)이다. 이 화면이 크기를 정하는 것은 「맞추기」 상태에서만이고, 보내기만 한 뒤 답을 기다린다.
//  - 스냅숏은 앞서 온 글을 다 그린 다음에 화면을 비우고 그린다. reset() 은 쓰기 줄을 앞질러서, 그냥 부르면 옛 글이 새 화면에 섞인다.
//  - 떨어지면 띠 한 줄을 두고 저절로 다시 붙는다(1초부터). 화면은 가리지 않는다. 창이 1분 넘게 숨으면 떼고, 돌아오면 다시 붙는다.
//  - 폰은 보기로 붙는다(PC 의 크기를 흔들지 않게). 자판은 아래 명령 줄에서 받는다 — 아이폰 한글 자판이 xterm 에 자모를 따로 넘긴다.
import { SearchAddon } from "@xterm/addon-search";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { WebglAddon } from "@xterm/addon-webgl";
import { Terminal } from "@xterm/xterm";
import { FlowControl } from "@otto/shared/shell-wire";
import "@xterm/xterm/css/xterm.css";
import "../shell-view.css";
import "./term.css";
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type KeyboardEvent, type ReactNode, type Ref, type TouchEvent } from "react";
import { AuthError, NotFoundError } from "../api.ts";
import { Icon, WordLink } from "../design/index.ts";
import { useT } from "../i18n.ts";
import { clipboardKey, copyText, isMacLike, joinWrapped } from "../shell-clipboard.ts";
import { ShellPick } from "../shell-view.tsx";
import { TermKeys } from "../term-keys.tsx";
import { termTheme } from "../term-palette.ts";
import { KEYS, withCtrl } from "../terminal-screen.ts";
import { DAYLIGHT_EVENT } from "../ui/daylight.ts";
import { REOPEN_EVENT } from "./events.ts";
import { BAR, fitSize, FONT_MAX, FONT_MIN, sameSize, shrinkFont, type Cell } from "./fit.ts";
import { exitNote, lastLinkIn, type ScreenLine } from "./model.ts";
import { axisOf, followX, splitY, type Axis } from "./pan.ts";
import { quiet } from "./quiet.ts";
import { retryWait, TermSocket, type TermSize } from "./socket.ts";

export type TermPhase = "connecting" | "open" | "waiting" | "exited" | "gone";

export interface TermHandle {
  find(): void;
  zoom(d: number): void;
  focus(): void;
  /** 화면에 마지막으로 나온 바깥 주소 */
  lastLink(): string | null;
  /** 글을 치고 Enter */
  enter(text: string): void;
}

const FONT_KEY = "otto.shell.font";
const CODING_FONT = "Nanum Gothic Coding";
const FALLBACK_FONTS = 'ui-monospace, "SF Mono", Menlo, monospace';
/** 글꼴을 이만큼만 기다린다. 늦으면 시스템 글꼴로 붙고, 받아지면 바꾼다 */
const FONT_WAIT_MS = 400;
const HIDE_MS = 60_000;
/** 친 뒤 이만큼은 커서를 가로로도 따라간다 */
const TYPING_MS = 1500;
const LONG_PRESS_MS = 450;
const PICK_BACK = 500;
const LINK_BACK = 200;
const CAN = Uint8Array.of(0x18);

const isTouch = () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

function loadFont(): number {
  try {
    const n = Number(localStorage.getItem(FONT_KEY));
    if (n >= FONT_MIN && n <= FONT_MAX) return n;
  } catch {
    // 저장소를 못 쓰는 환경
  }
  return typeof window !== "undefined" && window.matchMedia("(max-width: 600px)").matches ? 12 : 14;
}

/** 새 터미널을 처음 띄울 크기 — 아직 화면이 없을 때 쓰는 어림. 붙으면 진짜 크기로 맞춘다 */
export const guessSize = (): TermSize => ({ cols: 120, rows: 36 });

const openLink = (uri: string) => {
  if (/^https?:\/\//i.test(uri)) window.open(uri, "_blank", "noopener,noreferrer");
};

export function TermView({
  host,
  pane,
  onError,
  onPhase,
  autoFocus = true,
  ssh = false,
  tail,
  ref,
}: {
  host: string;
  pane: string;
  onError: (e: unknown) => void;
  onPhase?: (p: TermPhase) => void;
  autoFocus?: boolean;
  /** 다른 기기로 ssh 한 칸인가 — 끝난 코드를 읽는 법이 다르다(exitNote) */
  ssh?: boolean;
  /** 끝났거나 없어진 터미널의 띠 끝에 서는 낱말 */
  tail?: ReactNode;
  ref?: Ref<TermHandle>;
}) {
  const t = useT();
  const [touch] = useState(isTouch);
  const [phase, setPhase] = useState<TermPhase>("connecting");
  const [why, setWhy] = useState<string | null>(null);
  const [code, setCode] = useState<{ code: number | null; signal: string | null } | null>(null);
  const [locked, setLocked] = useState(false);
  /** 서버가 정한 크기와 이 화면에 맞는 크기 */
  const [size, setSize] = useState<TermSize | null>(null);
  const [mine, setMine] = useState<TermSize | null>(null);
  const [view, setView] = useState(touch);
  const [font, setFont] = useState(loadFont);
  const [gen, setGen] = useState(0);
  const [away, setAway] = useState(false);
  const [copied, setCopied] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [find, setFind] = useState<string | null>(null);
  const [hits, setHits] = useState<{ at: number; of: number } | null>(null);
  const [pick, setPick] = useState<{ lines: string[]; at: number } | null>(null);
  const [line, setLine] = useState("");
  const [ctrl, setCtrl] = useState(false);

  const wrap = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const term = useRef<Terminal | null>(null);
  const search = useRef<SearchAddon | null>(null);
  const sock = useRef<TermSocket | null>(null);
  const fontReady = useRef<Promise<void>>(Promise.resolve());
  const cell = useRef<Cell>({ width: 0, height: 0 });
  const fontRef = useRef(font);
  const sizeRef = useRef<TermSize | null>(null);
  const mineRef = useRef<TermSize | null>(null);
  const viewRef = useRef(touch);
  const lockedRef = useRef(false);
  const ctrlRef = useRef(false);
  const tries = useRef(0);
  const ended = useRef(false);
  /** 넘치는 화면을 사람이 밀어 두었다 — 다음에 칠 때까지 커서를 따라가지 않는다 */
  const dragged = useRef(false);
  /** 마지막으로 친 때 */
  const typedAt = useRef(0);
  /** 밀기를 휠로 넘기는 중 — 사람이 친 것이 아니니 커서를 따라가지 않는다 */
  const wheeling = useRef(false);
  /** 한 줄이 못 되어 남은 세로 밀기(px) */
  const rest = useRef(0);
  const lineInput = useRef<HTMLInputElement>(null);
  const findInput = useRef<HTMLInputElement>(null);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const onPhaseRef = useRef(onPhase);
  onPhaseRef.current = onPhase;
  useEffect(() => onPhaseRef.current?.(phase), [phase]);

  const flash = useCallback(() => {
    setCopied(true);
    window.setTimeout(() => setCopied(false), 900);
  }, []);
  const copy = useCallback((text: string) => void copyText(text).then((ok) => ok && flash()), [flash]);

  /** 고른 글자 크기로 한 칸의 크기를 잰다 */
  const measure = useCallback(() => {
    const x = term.current;
    const screen = box.current?.querySelector<HTMLElement>(".xterm-screen");
    if (!x || !screen) return;
    if (x.options.fontSize !== fontRef.current) x.options.fontSize = fontRef.current;
    const r = screen.getBoundingClientRect();
    if (r.width && r.height) cell.current = { width: r.width / x.cols, height: r.height / x.rows };
  }, []);

  /** 줄여도 넘치는 화면은 밀어서 본다. 사람이 밀기 전에는 커서가 있는 줄을 따라가고, 가로는 치는 동안에만 따라간다(나오는 글마다 좌우로 흔들리지 않게) */
  const follow = useCallback(() => {
    const x = term.current;
    const w = wrap.current;
    if (!x || !w || dragged.current) return;
    const b = x.buffer.active;
    if (w.scrollHeight > w.clientHeight + 1) {
      const row = w.scrollHeight / x.rows;
      // 커서 아래에 두 줄을 더 보인다(코딩 CLI 는 입력 줄 밑에 안내 줄을 둔다)
      w.scrollTop = Math.max(0, (b.cursorY + 3) * row - w.clientHeight);
    }
    if (w.scrollWidth > w.clientWidth + 1 && Date.now() - typedAt.current < TYPING_MS) w.scrollLeft = followX(b.cursorX, (w.scrollWidth - BAR) / x.cols, w.scrollLeft, w.clientWidth);
  }, []);

  /** 세로로 민다(아래로 +). 다 쓰지 못한 px 는 다음에 보탠다 */
  const panY = useCallback((dy: number) => {
    const x = term.current;
    const w = wrap.current;
    if (!x || !w) return;
    dragged.current = true;
    const row = (box.current?.querySelector(".xterm-screen")?.getBoundingClientRect().height ?? 0) / x.rows || 16;
    const b = x.buffer.active;
    const alt = b.type === "alternate";
    const max = w.scrollHeight - w.clientHeight;
    // 화면을 통째로 쓰는 프로그램은 지난 줄이 없으니 내릴 때도 화면이 먼저다
    const p = alt && dy > 0 ? { screen: Math.min(dy, Math.max(0, max - w.scrollTop)), history: Math.max(0, dy - Math.max(0, max - w.scrollTop)) } : splitY(dy, w.scrollTop, max, alt ? 0 : Math.max(0, (b.baseY - b.viewportY) * row - rest.current));
    w.scrollTop += p.screen;
    if (!p.history) return;
    rest.current += p.history;
    const lines = Math.trunc(rest.current / row);
    if (!lines) return;
    rest.current -= lines * row;
    // less·vim 에는 휠로 넘겨 그 프로그램이 스스로 넘기게 한다
    if (alt) {
      // 폰은 xterm 입력을 꺼 두었다(disableStdin). 휠이 만든 글자만 이 한 번 지나가게 한다
      const off = !!x.options.disableStdin;
      wheeling.current = true;
      x.options.disableStdin = false;
      const r = x.element!.querySelector(".xterm-screen")!;
      const at = w.getBoundingClientRect();
      r.dispatchEvent(new WheelEvent("wheel", { deltaY: lines, deltaMode: 1, bubbles: true, cancelable: true, clientX: at.left + at.width / 2, clientY: at.top + at.height / 2 }));
      x.options.disableStdin = off;
      wheeling.current = false;
    } else x.scrollLines(lines);
  }, []);

  /** 서버가 정한 크기가 이 화면보다 크면 글자를 줄인다 */
  const dress = useCallback(() => {
    const x = term.current;
    const w = wrap.current;
    if (!x || !w || !cell.current.width) return;
    const area = { width: w.clientWidth, height: w.clientHeight };
    const own = sameSize(sizeRef.current, mineRef.current);
    const to = own || !sizeRef.current ? fontRef.current : shrinkFont(area, cell.current, fontRef.current, sizeRef.current);
    if (x.options.fontSize !== to) x.options.fontSize = to;
    follow();
  }, [follow]);

  /** 이 화면에 들어갈 크기를 다시 센다. 바뀌었고 맞추기 상태면 알린다 */
  const refit = useCallback(() => {
    const w = wrap.current;
    if (!w || !w.clientWidth || !cell.current.width) return;
    // 띠가 서고 걷힐 때마다 크기를 바꾸면 도는 프로그램이 화면을 다시 그린다. 띠가 없을 때의 높이로 센다
    const band = w.parentElement?.querySelector<HTMLElement>(".tv__band")?.offsetHeight ?? 0;
    const next = fitSize({ width: w.clientWidth, height: w.clientHeight + band }, cell.current);
    if (next && !sameSize(next, mineRef.current)) {
      mineRef.current = next;
      setMine(next);
      if (!viewRef.current) sock.current?.resize(next);
    }
    dress();
  }, [dress]);

  const send = useCallback((data: string) => {
    if (lockedRef.current) return;
    if (wheeling.current) return void sock.current?.input(data);
    dragged.current = false;
    typedAt.current = Date.now();
    sock.current?.input(data);
  }, []);

  // ── xterm 한 벌: 이 칸을 보는 동안 하나만 있고, 다시 붙어도 그대로 쓴다 ──
  useEffect(() => {
    const el = box.current!;
    const x = new Terminal({
      fontSize: fontRef.current,
      fontFamily: FALLBACK_FONTS,
      fontWeightBold: "700",
      lineHeight: 1.15,
      scrollback: touch ? 1000 : 5000,
      cursorBlink: true,
      customGlyphs: true,
      theme: termTheme(),
      minimumContrastRatio: 4.5,
      macOptionClickForcesSelection: true,
      allowProposedApi: true,
      disableStdin: touch,
      linkHandler: {
        activate: (_e, uri) => openLink(uri),
        hover: (_e, uri) => setLink(uri),
        leave: () => setLink(null),
      },
    });
    x.loadAddon(new Unicode11Addon());
    x.unicode.activeVersion = "11";
    x.loadAddon(new WebLinksAddon((_e, uri) => openLink(uri), { hover: (_e, uri) => setLink(uri), leave: () => setLink(null) }));
    const s = new SearchAddon();
    x.loadAddon(s);
    s.onDidChangeResults((r) => setHits({ at: r.resultIndex + 1, of: r.resultCount }));
    quiet(x);
    x.open(el);
    let gl: WebglAddon | null = null;
    try {
      gl = new WebglAddon();
      gl.onContextLoss(() => {
        gl?.dispose();
        gl = null;
      });
      x.loadAddon(gl);
    } catch {
      gl?.dispose();
      gl = null;
    }
    // 시험이 버퍼를 읽는 손잡이. 화면 동작과는 상관없다
    Object.defineProperty(el, "ottoTerm", { value: x, configurable: true });
    if (touch) x.textarea?.setAttribute("inputmode", "none");
    term.current = x;
    search.current = s;

    const mac = isMacLike();
    x.attachCustomKeyEventHandler((e) => {
      if (e.isComposing || e.keyCode === 229) return true;
      if (e.type === "keydown" && e.key.toLowerCase() === "f" && !e.altKey && (mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && e.shiftKey)) {
        e.preventDefault();
        setFind((f) => f ?? "");
        findInput.current?.select();
        return false;
      }
      // Shift+Enter 는 줄만 바꾼다(ESC CR — Claude Code·Codex 가 아는 꼴). 안 가로채면 그냥 보내기가 된다
      if (e.key === "Enter" && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.type === "keydown") send("\x1b\r");
        e.preventDefault();
        return false;
      }
      const act = clipboardKey(e, mac, x.hasSelection());
      if (act === "copy") {
        copy(x.getSelection());
        e.preventDefault();
        return false;
      }
      return act !== "paste";
    });
    let selTimer = 0;
    x.onSelectionChange(() => {
      window.clearTimeout(selTimer);
      selTimer = window.setTimeout(() => {
        const text = x.getSelection();
        // 찾기가 고른 것은 복사하지 않는다
        if (text && document.activeElement !== findInput.current) copy(text);
      }, 120);
    });
    x.onData((d) => {
      if (ctrlRef.current) {
        ctrlRef.current = false;
        setCtrl(false);
        send(withCtrl(d));
      } else send(d);
    });
    // 옛 꼴의 마우스 보고(X10). 입력 프레임은 UTF-8 이라 128 이상은 실을 수 없다 — 그 칸 너머의 누름은 버린다
    x.onBinary((d) => {
      if (![...d].some((c) => c.charCodeAt(0) > 127)) send(d);
    });

    const retheme = () => {
      x.options.theme = termTheme();
    };
    const themeWatch = new MutationObserver(retheme);
    themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    dark.addEventListener("change", retheme);
    window.addEventListener(DAYLIGHT_EVENT, retheme);

    let followAt = 0;
    x.onCursorMove(() => {
      followAt ||= requestAnimationFrame(() => {
        followAt = 0;
        follow();
      });
    });

    let roTimer = 0;
    const ro = new ResizeObserver(() => {
      window.clearTimeout(roTimer);
      roTimer = window.setTimeout(refit, 60);
    });
    ro.observe(wrap.current!);

    let alive = true;
    const loaded = document.fonts
      .load(`400 14px "${CODING_FONT}"`, "가a") // i18n-ignore 한글 글꼴을 미리 받는 표본 글
      .then((faces) => {
        if (!alive || !faces.length) return;
        x.options.fontFamily = `"${CODING_FONT}", ${FALLBACK_FONTS}`;
        measure();
        refit();
      })
      .catch(() => {});
    fontReady.current = Promise.race([loaded, new Promise<void>((r) => setTimeout(r, FONT_WAIT_MS))]);
    measure();
    refit();
    if (!touch && autoFocus) x.focus();

    return () => {
      alive = false;
      window.clearTimeout(selTimer);
      window.clearTimeout(roTimer);
      cancelAnimationFrame(followAt);
      ro.disconnect();
      themeWatch.disconnect();
      dark.removeEventListener("change", retheme);
      window.removeEventListener(DAYLIGHT_EVENT, retheme);
      // WebGL 문맥은 브라우저가 열여섯 개쯤만 준다. 쓰레기 수거를 기다리지 않고 바로 돌려준다
      const canvases = [...el.querySelectorAll("canvas")];
      gl?.dispose();
      gl = null;
      for (const c of canvases) c.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
      x.dispose();
      term.current = null;
      search.current = null;
    };
    // autoFocus 는 처음 한 번만
  }, [touch, send, copy, measure, refit, follow]);

  // ── 넘치는 화면 밀기. 휠은 xterm 보다 먼저 받아, 가로거나 화면을 밀 것이 남았을 때만 가로챈다 ──
  useEffect(() => {
    const w = wrap.current!;
    let axis: Axis | null = null;
    let wheelAt = 0;
    const onWheel = (e: WheelEvent) => {
      if (!e.isTrusted || e.ctrlKey) return;
      const wide = w.scrollWidth > w.clientWidth + 1;
      const tall = w.scrollHeight > w.clientHeight + 1;
      if (!wide && !tall) return;
      const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
      const dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY;
      // 이어지는 한 번의 밀기는 처음 방향을 지킨다
      if (e.timeStamp - wheelAt > 150) axis = null;
      wheelAt = e.timeStamp;
      axis ??= axisOf(dx, dy, 1);
      if (!axis) return;
      const px = e.deltaMode === 1 ? 16 : 1;
      if (axis === "y") {
        if (!tall) return;
        panY(dy * px);
      } else {
        dragged.current = true;
        w.scrollLeft += dx * px;
      }
      e.preventDefault();
      e.stopPropagation();
    };
    w.addEventListener("wheel", onWheel, { capture: true, passive: false });

    let from: { x: number; y: number; axis: Axis | null; at: number; v: number } | null = null;
    let glide = 0;
    const move = (a: Axis, d: number) => {
      if (a === "y") panY(d);
      else {
        dragged.current = true;
        w.scrollLeft += d;
      }
    };
    const onStart = (e: globalThis.TouchEvent) => {
      cancelAnimationFrame(glide);
      const p = e.touches[0];
      rest.current = 0;
      from = p && e.touches.length === 1 ? { x: p.clientX, y: p.clientY, axis: null, at: e.timeStamp, v: 0 } : null;
    };
    const onMove = (e: globalThis.TouchEvent) => {
      const p = e.touches[0];
      if (!from || !p) return;
      const dx = from.x - p.clientX;
      const dy = from.y - p.clientY;
      from.axis ??= axisOf(dx, dy);
      if (!from.axis) return;
      const d = from.axis === "x" ? dx : dy;
      const ms = Math.max(1, e.timeStamp - from.at);
      from = { x: p.clientX, y: p.clientY, axis: from.axis, at: e.timeStamp, v: 0.6 * (d / ms) + 0.4 * from.v };
      move(from.axis!, d);
    };
    // 손을 떼면 하던 빠르기로 조금 더 간다
    const onEnd = (e: globalThis.TouchEvent) => {
      const f = from;
      from = null;
      if (!f?.axis || e.timeStamp - f.at > 80) return;
      let v = f.v;
      let last = performance.now();
      const step = (now: number) => {
        const ms = now - last;
        last = now;
        move(f.axis!, v * ms);
        v *= 0.996 ** ms;
        if (Math.abs(v) > 0.03) glide = requestAnimationFrame(step);
      };
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) glide = requestAnimationFrame(step);
    };
    w.addEventListener("touchstart", onStart, { passive: true });
    w.addEventListener("touchmove", onMove, { passive: true });
    w.addEventListener("touchend", onEnd, { passive: true });
    return () => {
      cancelAnimationFrame(glide);
      w.removeEventListener("wheel", onWheel, { capture: true });
      w.removeEventListener("touchstart", onStart);
      w.removeEventListener("touchmove", onMove);
      w.removeEventListener("touchend", onEnd);
    };
  }, [panY]);

  // 글자 크기
  useEffect(() => {
    if (fontRef.current === font) return;
    fontRef.current = font;
    try {
      localStorage.setItem(FONT_KEY, String(font));
    } catch {
      // 저장소를 못 쓰는 환경
    }
    measure();
    refit();
  }, [font, measure, refit]);

  // 1분 넘게 숨은 창은 떼어 둔다
  useEffect(() => {
    let timer = 0;
    const on = () => {
      window.clearTimeout(timer);
      if (document.hidden) timer = window.setTimeout(() => setAway(true), HIDE_MS);
      else setAway(false);
    };
    document.addEventListener("visibilitychange", on);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", on);
    };
  }, []);

  // ── 연결 ──
  useEffect(() => {
    const x = term.current;
    if (!x || away || ended.current) return;
    let timer = 0;
    let off = false;
    let waiting = false;
    const again = (reason: string | null) => {
      setLine("");
      setWhy(reason);
      setPhase("waiting");
      waiting = true;
      timer = window.setTimeout(() => setGen((g) => g + 1), retryWait(tries.current++));
    };
    const online = () => {
      // 붙어 있거나 붙는 중이면 그대로 둔다
      if (!waiting) return;
      waiting = false;
      window.clearTimeout(timer);
      setGen((g) => g + 1);
    };
    window.addEventListener("online", online);
    // 실시간 소식이 다시 이어졌다 = core 가 돌아왔다. 남은 기다림을 채우지 않는다
    window.addEventListener(REOPEN_EVENT, online);
    /** 앞서 온 글을 다 그린 다음에 부른다. CAN(0x18)은 버려진 글이 남긴 반쪽 제어열을 끊는다 */
    const after = (f: () => void) => x.write(CAN, () => !off && f());
    const applySize = (s: TermSize) => {
      if (x.cols !== s.cols || x.rows !== s.rows) x.resize(s.cols, s.rows);
      sizeRef.current = s;
      setSize(s);
      dress();
    };
    const c: TermSocket = new TermSocket({
      onReady: () => {
        tries.current = 0;
        setWhy(null);
        setPhase("open");
        // 표를 받는 사이 창 크기가 바뀌었을 수 있다
        if (!viewRef.current && mineRef.current && !sameSize(mineRef.current, hello)) c.resize(mineRef.current);
      },
      onState: (s) => {
        viewRef.current = s.view;
        lockedRef.current = s.locked;
        setView(s.view);
        setLocked(s.locked);
        // 크기는 글의 차례에 맞춰 바꾼다. 앞선 글은 앞선 크기로 그려야 한다
        if (x.cols !== s.cols || x.rows !== s.rows || !sizeRef.current) x.write("", () => !off && applySize({ cols: s.cols, rows: s.rows }));
        else applySize({ cols: s.cols, rows: s.rows });
      },
      onSnapshot: (s, data) => {
        after(() => {
          x.reset();
          applySize(s);
        });
        flow.push(data);
      },
      onOutput: (data) => flow.push(data),
      onExit: (exitCode, signal, closed) => {
        ended.current = true;
        setLine("");
        setCode(closed ? null : { code: exitCode, signal });
        setPhase("exited");
      },
      onClosed: (reason, retry) => {
        if (retry) return again(reason);
        ended.current = true;
        setLine("");
        setWhy(reason);
        setPhase("gone");
      },
    });
    const flow = new FlowControl((d, done) => x.write(d, done), (cmd) => c.flow(cmd));
    let hello: TermSize = guessSize();
    sock.current = c;
    c.connect(host, pane, async () => {
      await fontReady.current;
      hello = mineRef.current ?? guessSize();
      return { ...hello, view: viewRef.current, scrollback: touch ? 1000 : 5000 };
    }).catch((e: unknown) => {
      if (off) return;
      if (e instanceof AuthError) {
        setPhase("waiting");
        onErrorRef.current(e);
      } else if (e instanceof NotFoundError) {
        ended.current = true;
        setPhase("gone");
      } else again(e instanceof Error && !(e instanceof TypeError) ? e.message : null);
    });
    return () => {
      off = true;
      window.clearTimeout(timer);
      window.removeEventListener("online", online);
      window.removeEventListener(REOPEN_EVENT, online);
      c.close();
      if (sock.current === c) sock.current = null;
    };
  }, [host, pane, gen, away, touch, dress]);

  const zoom = useCallback((d: number) => setFont((f) => Math.max(FONT_MIN, Math.min(FONT_MAX, f + d))), []);
  const focus = useCallback(() => (touch ? lineInput.current?.focus() : term.current?.focus()), [touch]);
  const lastLink = useCallback(() => {
    const b = term.current?.buffer.active;
    if (!b) return null;
    const lines: ScreenLine[] = [];
    for (let i = Math.max(0, b.length - LINK_BACK); i < b.length; i++) {
      const l = b.getLine(i);
      if (l) lines.push({ text: l.translateToString(true), wrapped: l.isWrapped });
    }
    return lastLinkIn(lines, term.current!.cols);
  }, []);
  // 글과 Enter 를 한 덩어리로 보내면 붙여넣기로 본다(아래 sendLine 과 같은 까닭)
  const enter = useCallback(
    (text: string) => {
      send(text);
      window.setTimeout(() => send(KEYS.enter), 40);
    },
    [send],
  );
  useImperativeHandle(ref, () => ({ find: () => setFind((f) => f ?? ""), zoom, focus, lastLink, enter }), [zoom, focus, lastLink, enter]);

  const fitHere = () => {
    const m = mineRef.current;
    if (!m) return;
    viewRef.current = false;
    setView(false);
    sock.current?.mode(false, m);
    focus();
  };

  // ── 찾기 ──
  const look = (q: string, back = false, step = true) => {
    const s = search.current;
    if (!s) return;
    if (!q) {
      s.clearDecorations();
      setHits(null);
      return;
    }
    const css = getComputedStyle(document.documentElement);
    const color = css.getPropertyValue("--seal").trim();
    const hex = /^#[0-9a-f]{6}$/i.test(color) ? color : "#A93412";
    const o = { incremental: !step, decorations: { matchBorder: hex, matchOverviewRuler: hex, activeMatchBackground: hex, activeMatchColorOverviewRuler: hex } };
    if (back) s.findPrevious(q, o);
    else s.findNext(q, o);
  };
  const closeFind = () => {
    search.current?.clearDecorations();
    term.current?.clearSelection();
    setHits(null);
    setFind(null);
    focus();
  };
  const finding = find !== null;
  useEffect(() => {
    if (finding) findInput.current?.focus();
  }, [finding]);

  // ── 폰 명령 줄 ──
  const sendKey = (data: string) => {
    const before = line;
    if (before) setLine("");
    send(before + data);
  };
  /** 줄 하나를 보낸다. 글과 Enter 를 한 덩어리로 보내면 코딩 CLI 가 붙여넣기로 보고 줄만 바꾼다 — 나눠 보낸다 */
  const sendLine = () => {
    if (line) {
      send(line);
      setLine("");
      window.setTimeout(() => send(KEYS.enter), 40);
    } else send(KEYS.enter);
  };
  const onLineKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      sendLine();
    } else if (e.key === "Backspace" && !line) {
      e.preventDefault();
      send(KEYS.backspace);
    } else if (e.key === "Tab") {
      e.preventDefault();
      sendKey(KEYS.tab);
    }
  };
  const onLineChange = (v: string) => {
    if (ctrlRef.current && v.length === line.length + 1) {
      ctrlRef.current = false;
      setCtrl(false);
      sendKey(withCtrl(v.slice(-1)));
      return;
    }
    setLine(v);
  };

  // ── 폰: 길게 누르면 「글 고르기」 판(xterm 은 터치로 고를 수 없다) ──
  const press = useRef<{ x: number; y: number; timer: number; fired: boolean } | null>(null);
  const skipClick = useRef(false);
  const openPick = (clientY: number) => {
    const x = term.current;
    const el = box.current?.querySelector(".xterm-screen");
    if (!x || !el) return;
    const r = el.getBoundingClientRect();
    const row = Math.max(0, Math.min(x.rows - 1, Math.floor(((clientY - r.top) / Math.max(1, r.height)) * x.rows)));
    const b = x.buffer.active;
    const raw: { text: string; wrapped: boolean }[] = [];
    let at = -1;
    for (let i = Math.max(0, b.viewportY - PICK_BACK); i < b.length; i++) {
      const l = b.getLine(i);
      if (!l) continue;
      const wrapped = l.isWrapped && raw.length > 0;
      if (i <= b.viewportY + row && !wrapped) at++;
      raw.push({ text: l.translateToString(true), wrapped });
    }
    setPick({ lines: joinWrapped(raw), at: Math.max(0, at) });
  };
  const onPressStart = (e: TouchEvent) => {
    const p = e.touches[0];
    if (!touch || pick || !p || e.touches.length > 1) return;
    const y = p.clientY;
    const timer = window.setTimeout(() => {
      if (!press.current) return;
      press.current.fired = true;
      skipClick.current = true;
      openPick(y);
    }, LONG_PRESS_MS);
    press.current = { x: p.clientX, y, timer, fired: false };
  };
  const onPressMove = (e: TouchEvent) => {
    const p = e.touches[0];
    const c = press.current;
    if (c && p && Math.hypot(p.clientX - c.x, p.clientY - c.y) > 10) {
      window.clearTimeout(c.timer);
      press.current = null;
    }
  };
  const onPressEnd = (e: TouchEvent) => {
    const c = press.current;
    if (c) window.clearTimeout(c.timer);
    press.current = null;
    if (c?.fired && e.cancelable) e.preventDefault();
  };

  const foreign = phase === "open" && !!size && !!mine && !sameSize(size, mine);
  const note = code ? exitNote(code.code, code.signal, ssh) : null;
  const band = locked && phase === "open" ? "locked" : phase === "waiting" ? "waiting" : phase === "exited" ? "exited" : phase === "gone" ? "gone" : foreign ? "foreign" : null;

  return (
    <div className={`tv${touch ? " tv--touch" : ""}`} data-phase={phase} data-locked={locked || undefined} data-view={view || undefined}>
      {find !== null && (
        <div className="tv__find" role="search">
          <input
            ref={findInput}
            className="tv__findin"
            type="text"
            value={find}
            aria-label={t("terminal.find")}
            placeholder={t("terminal.find")}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => {
              setFind(e.target.value);
              look(e.target.value, false, false);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Enter") {
                e.preventDefault();
                look(find, e.shiftKey);
              } else if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                closeFind();
              }
            }}
          />
          <span className="t-caption tv__hits" role="status">
            {find && hits ? (hits.of ? t("terminal.hits", { at: hits.at || "–", of: hits.of }) : t("terminal.noHits")) : ""}
          </span>
          <WordLink label="↑" ariaLabel={t("terminal.findPrev")} onClick={() => look(find, true)} disabled={!find} />
          <WordLink label="↓" ariaLabel={t("terminal.findNext")} onClick={() => look(find)} disabled={!find} />
          <button type="button" className="tv__x" onClick={closeFind} aria-label={t("terminal.findClose")}>
            <Icon name="close" size={18} />
          </button>
        </div>
      )}
      <div
        className="tv__screen"
        ref={wrap}
        onClick={() => {
          if (skipClick.current) skipClick.current = false;
          else if (touch) focus();
        }}
        onTouchStart={onPressStart}
        onTouchMove={onPressMove}
        onTouchEnd={onPressEnd}
        onTouchCancel={onPressEnd}
      >
        <div className="tv__box" ref={box} />
      </div>
      {link && <span className="t-caption tv__link">{link}</span>}
      {copied && (
        <span className="t-caption tv__copied" role="status">
          {t("terminal.copied")}
        </span>
      )}
      {pick && (
        <div className="tv__pick">
          <ShellPick pick={pick} font={fontRef.current} onClose={() => setPick(null)} onCopied={flash} />
        </div>
      )}
      {band && (
        <div className={`tv__band tv__band--${band}`} role="status">
          <span className="tv__bandtext">
            {band === "locked"
              ? t("terminal.locked")
              : band === "waiting"
                ? (why ?? t("terminal.dropped"))
                : band === "exited"
                  ? !note
                    ? t("terminal.exited")
                    : "signal" in note
                      ? t("terminal.exitedSignal", { signal: note.signal })
                      : t("terminal.exitedCode", { code: note.code })
                  : band === "gone"
                    ? t("terminal.gone")
                    : t("terminal.foreign", { cols: size!.cols, rows: size!.rows })}
          </span>
          {band === "waiting" && (
            <WordLink
              label={t("terminal.reconnect")}
              onClick={() => {
                tries.current = 0;
                setGen((g) => g + 1);
              }}
            />
          )}
          {(band === "exited" || band === "gone") && tail && <span className="tv__tail">{tail}</span>}
          {band === "foreign" && <WordLink label={t("terminal.fitHere")} onClick={fitHere} />}
        </div>
      )}
      {touch && phase === "open" && !locked && (
        <div className="shv__foot">
          <label className="shv__line">
            <span className="shv__prompt" aria-hidden="true">
              ›
            </span>
            <input ref={lineInput} className="shv__input" value={line} onChange={(e) => onLineChange(e.target.value)} onKeyDown={onLineKey} enterKeyHint="send" autoCapitalize="off" autoCorrect="off" autoComplete="off" spellCheck={false} aria-label={t("terminal.lineAria")} />
          </label>
          <TermKeys
            onKey={(d) => (d === KEYS.enter ? sendLine() : sendKey(d))}
            onFocus={focus}
            ctrl={ctrl}
            onCtrl={(on) => {
              ctrlRef.current = on;
              setCtrl(on);
            }}
          />
        </div>
      )}
    </div>
  );
}
