// 터미널 — docs/design.md §5.4 「세션 화면」의 터미널 보기. 늘 어두운 판(Stage) 한 장.
// 판 위에 머리 한 줄(← 프로젝트 / 세션 / 터미널 · 상태 낱말)이 늘 있어서, 끊겨도 끝나도 돌아가는 길이 보인다.
// 그 아래 도구 한 줄(맥 이름 · 「글자 − · ＋」 · 「셸 끝내기」 · 창 낱말), 가운데 xterm, 폰이면 맨 아래 명령 줄과 열쇠 줄(term-keys.tsx).
// 세션 옆 판에 들어간 좁은 화면(터치 또는 폭 600px 이하)에서는 머리와 도구를 한 줄로 합친다(「← 터미널 · 상태」 + 「글자 − · ＋」).
// 이어지지 않은 동안(잇는 중·끊김·끝남)에는 「셸 끝내기」·명령 줄·열쇠 줄을 내놓지 않는다 — 누를 수 없는 것은 보이지 않는다.
//
// 쓰는 곳: 세션 옆 판 「터미널」(cc-screen/terminal-tab.tsx)과 떠 있는 터미널 창(shell-dock.tsx).
// 동작: 맥에서 relay 가 띄운 zsh 에 직접 친다. 창을 내려 두는 동안(hidden)에도 연결은 유지한다.
// 사용자가 직접 치는 것이라 승인 없이 바로 가고, 감사 로그에는 시작·끝·입력 횟수만 남는다(키 내용은 안 남김).
// 폰(터치)에서는 xterm 이 자판을 받지 않고 아래 명령 줄에서 받는다 — 아이폰 한글 자판이 xterm 에 자모를 따로 넘겨
// 글자가 갈라지기 때문(2026-10-18 아이폰에서 겪음). 명령 줄은 다 쓴 글을 보내고, 열쇠는 명령 줄 글을 먼저 보낸 뒤 그 키를 보낸다.
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import "./shell-view.css";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { sessionOwnName, workspaceName } from "@otto/shared/workspace";
import { api, AuthError, ConflictError } from "./api.ts";
import { Icon, OttoDot, WordLink, WordLinks, type WordLinkProps } from "./design/index.ts";
import { useSessionOf } from "./sessions.tsx";
import { TermKeys } from "./term-keys.tsx";
import { isSwipeDown } from "./swipe.ts";
import { KEYS, withCtrl } from "./terminal-screen.ts";

const FONT_KEY = "otto.shell.font";
const FONT_MIN = 9;
const FONT_MAX = 22;
const INPUT_CHUNK = 30_000;

const hasWindow = () => typeof window !== "undefined";

function loadFont(): number {
  try {
    const n = Number(localStorage.getItem(FONT_KEY));
    if (n >= FONT_MIN && n <= FONT_MAX) return n;
  } catch {
    // 저장소를 못 쓰는 환경
  }
  return hasWindow() && window.matchMedia("(max-width: 600px)").matches ? 12 : 14;
}

function saveFont(n: number): void {
  try {
    localStorage.setItem(FONT_KEY, String(n));
  } catch {
    // 저장소를 못 쓰는 환경
  }
}

export type ShellStatus = "connecting" | "open" | "closed" | "exited";

const isTouch = () => hasWindow() && window.matchMedia("(pointer: coarse)").matches;

/**
 * 한글이 영문 두 칸 폭에 딱 맞는 코딩 글꼴(나눔고딕코딩). 시스템 고정폭 글꼴은 한글이 두 칸보다 좁아 "한 글"처럼 벌어져 보인다.
 * 터미널을 열 때만 불러온다(이 앱 안에 둔 글꼴 — 바깥 CDN 없음, SIL OFL 1.1). 다 받아지면 xterm 글꼴을 바꾼다(그 전엔 시스템 글꼴).
 * 굵기는 400 한 벌만 받는다(앱 굵기는 400·500·600 — 굵은 글은 브라우저가 흉내 낸다).
 */
const CODING_FONT = "Nanum Gothic Coding";
const FALLBACK_FONTS = 'ui-monospace, "SF Mono", Menlo, monospace';
let fontCss: Promise<void> | undefined;
function loadCodingFont(): Promise<boolean> {
  fontCss ??= import("@fontsource/nanum-gothic-coding/400.css").then(
    () => {},
    () => {},
  );
  return fontCss
    .then(() => document.fonts.load(`400 14px "${CODING_FONT}"`, "가a"))
    .then((faces) => faces.length > 0)
    .catch(() => false);
}

/** ANSI 16색 — 종이 위(밝은 테마)는 먹·인주 계열로 눌러 종이(#F5F2EA)에서 읽히게, 먹지 위(어두운 테마)는 밝게.
 *  흰색(white·brightWhite)은 종이 위에서 사라지므로 밝은 쪽에서는 회색 먹으로 바꾼다 */
const ANSI_PAPER = {
  black: "#1B1915", red: "#B4391E", green: "#2F5D4A", yellow: "#8A6414", blue: "#44568F", magenta: "#8C3B5E", cyan: "#1F6E73", white: "#6E685D",
  brightBlack: "#6E685D", brightRed: "#A14A24", brightGreen: "#3A6549", brightYellow: "#7A5A10", brightBlue: "#3B4C82", brightMagenta: "#6A4C7D", brightCyan: "#1A5F63", brightWhite: "#575249",
};
const ANSI_INK = {
  black: "#34302A", red: "#EC7653", green: "#86BBA0", yellow: "#D9B45A", blue: "#9DB0EA", magenta: "#E594B6", cyan: "#6CC5C9", white: "#ECE7DB",
  brightBlack: "#958F82", brightRed: "#E59A6F", brightGreen: "#8FBF9F", brightYellow: "#E6C77A", brightBlue: "#B4C3F0", brightMagenta: "#C3A3D9", brightCyan: "#8FD3D6", brightWhite: "#FFFFFF",
};
/** #RRGGBB 의 밝기(0~1, 대략). 못 읽으면 밝은 종이로 본다 */
function lightness(hex: string): number {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex.trim());
  if (!m) return 1;
  const [r, g, b] = [m[1]!, m[2]!, m[3]!].map((x) => parseInt(x, 16) / 255);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** xterm 색: 터미널은 세션 화면과 같은 종이 판 — 테마를 따라 --paper·--ink 토큰을 읽는다(2026-12-10 「세션 화면이 다크모드로 나와」로 늘 어두운 판을 걷음).
 *  xterm 은 CSS 변수를 못 읽어 값으로 넘기고, 못 읽을 때의 값만 여기 둔다(docs/open-items.md D2-9). 테마가 바뀌면 ShellView 가 다시 읽어 넣는다 */
export function termTheme(): { background: string; foreground: string; cursor: string; selectionBackground: string } & typeof ANSI_PAPER {
  const css = typeof document === "undefined" ? null : getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => css?.getPropertyValue(name).trim() || fallback;
  const bg = v("--paper", "#F5F2EA");
  const fg = v("--ink", "#1B1915");
  const light = lightness(bg) > 0.5;
  return {
    background: bg,
    foreground: fg,
    cursor: v("--seal", "#B4391E"),
    selectionBackground: light ? "rgba(27, 25, 21, 0.16)" : "rgba(236, 231, 219, 0.2)",
    ...(light ? ANSI_PAPER : ANSI_INK),
  };
}

/** 머리 줄 오른쪽 상태 낱말(docs/design.md §4.1 — 이어짐 ink-3 · 끊김 인주) */
export const STATUS_WORD: Record<ShellStatus, string> = {
  connecting: "잇는 중",
  open: "이어짐",
  closed: "끊김",
  exited: "끝남",
};

/**
 * 끊긴·끝난 판의 한 문장과 덧말. core 가 보낸 까닭(「demo-studio relay 가 연결되어 있지 않습니다」 같은 구현 말투)을
 * 그대로 보이지 않고 사람 말로 옮긴다. 잇는 중·이어짐이면 null(판을 가리지 않는다).
 */
export function shellNotice(status: ShellStatus, reason: string | null, host: string): { sentence: string; sub: string | null } | null {
  if (status === "open" || status === "connecting") return null;
  if (status === "exited") return { sentence: "셸이 끝났어요.", sub: "새로 열면 같은 폴더에서 다시 시작해요." };
  const r = reason ?? "";
  if (/다른 창/.test(r)) return { sentence: "다른 창에서 이 셸을 이어 쓰고 있어요.", sub: "다시 이으면 이쪽으로 가져와요." };
  if (/relay/i.test(r) && /끊겼/.test(r)) return { sentence: `${host} 와 연결이 끊겼어요.`, sub: "맥이 다시 붙으면 쓰던 셸에 그대로 이어져요." };
  if (/relay/i.test(r)) return { sentence: `${host} 와 아직 이어지지 않았어요.`, sub: "맥이 깨어 있고 OTTO 가 붙어 있으면 바로 열려요." };
  if (/닫혔/.test(r)) return { sentence: "셸이 닫혔어요.", sub: "다시 이으면 새로 열어요." };
  return { sentence: "연결이 끊겼어요.", sub: "쓰던 셸은 맥에 남아 있어요." };
}

/** 머리 줄: ← 프로젝트 / 세션 / 터미널 + 상태 낱말. 이름을 누르면 돌아간다(대화로 · 창 내려 두기) */
export function ShellHead({
  project,
  session,
  status,
  backLabel,
  onBack,
}: {
  project: string | null;
  session: string | null;
  status: ShellStatus;
  /** 돌아가는 곳의 이름(화면 읽기용 — 「대화로」「내려 두기」) */
  backLabel: string;
  onBack: () => void;
}) {
  const down = backLabel === "내려 두기";
  return (
    <header className="shv__head">
      <button type="button" className="shv__back" onClick={onBack} aria-label={`${backLabel} — ${[project, session].filter(Boolean).join(" / ") || "터미널"}`}>
        {/* 떠 있는 창의 ← 는 「뒤로」가 아니라 「내려 두기」 — 같은 화살표를 아래로 돌려 뜻과 맞춘다(아이콘 열넷 밖은 만들지 않는다) */}
        <Icon name="back" size={20} className={down ? "shv__backicon shv__backicon--down" : "shv__backicon"} />
        <span className="shv__crumbs">
          {project && <span className="shv__project">{project}</span>}
          {project && session && (
            <span className="shv__sep" aria-hidden="true">
              /
            </span>
          )}
          {session && <span className="shv__session">{session}</span>}
          {(project || session) && (
            <span className="shv__sep" aria-hidden="true">
              /
            </span>
          )}
          <span className="shv__here">터미널</span>
        </span>
      </button>
      <span className={`t-label shv__state shv__state--${status}`} role="status">
        {STATUS_WORD[status]}
      </span>
    </header>
  );
}

/**
 * 도구 줄: 왼쪽 맥 이름, 오른쪽 낱말 묶음들.
 * 「글자 − · ＋」(글자 크기 한 묶음) │ 「셸 끝내기」(이어졌을 때만) │ 창 낱말(controls). 묶음 사이는 가운뎃점이 아니라 틈과 세로 괘선.
 */
export function ShellTools({
  host,
  status,
  onZoom,
  onKill,
  controls,
  compact = false,
}: {
  host: string;
  status: ShellStatus;
  onZoom: (d: number) => void;
  onKill: () => void;
  controls?: ReactNode;
  /** 좁은 세션 옆 판에서 머리와 한 줄로 합쳤을 때: 「셸 끝내기」를 「끝내기」로(합친 줄에는 「닫기」가 없어 헷갈리지 않는다) */
  compact?: boolean;
}) {
  const zoom: WordLinkProps[] = [
    { label: "−", ariaLabel: "글자 작게", onClick: () => onZoom(-1) },
    { label: "＋", ariaLabel: "글자 크게", onClick: () => onZoom(1) },
  ];
  return (
    <div className="shv__tools">
      <span className="t-caption shv__host">{host}</span>
      <div className="shv__words">
        <div className="shv__group shv__zoom">
          <span className="t-caption shv__zoomlabel" aria-hidden="true">
            글자
          </span>
          <WordLinks items={zoom} className="shv__wordlist" />
        </div>
        {status === "open" && (
          <div className="shv__group">
            <WordLink label={compact ? "끝내기" : "셸 끝내기"} ariaLabel="이 셸 끝내기" onClick={onKill} />
          </div>
        )}
        {controls && <div className="shv__group shv__controls">{controls}</div>}
      </div>
    </div>
  );
}

/** 판 위 안내: 잇는 중이면 OTTO 점 하나(글자 로딩 없음), 끊김·끝남이면 명조 한 문장 + 덧말 + 낱말 링크 */
export function ShellNotice({
  status,
  reason,
  host,
  backLabel,
  onRetry,
  onFresh,
  onBack,
}: {
  status: ShellStatus;
  reason: string | null;
  host: string;
  backLabel: string;
  onRetry: () => void;
  onFresh: () => void;
  onBack: () => void;
}) {
  if (status === "open") return null;
  if (status === "connecting")
    return (
      <div className="shv__notice shv__notice--wait">
        <OttoDot state="thinking" size={10} label="잇는 중" />
      </div>
    );
  const n = shellNotice(status, reason, host)!;
  const words: WordLinkProps[] = [
    status === "exited" ? { label: "새 셸 열기", seal: true, onClick: onFresh } : { label: "다시 잇기", seal: true, onClick: onRetry },
    { label: backLabel, onClick: onBack },
  ];
  return (
    <div className="shv__notice" role="status" onClick={(e) => e.stopPropagation()}>
      <p className="t-lead shv__sentence">{n.sentence}</p>
      {n.sub && <p className="t-caption shv__sub">{n.sub}</p>}
      <WordLinks items={words} className="shv__acts" />
    </div>
  );
}

export function ShellView({
  host,
  shellId: initialId,
  fromSession,
  hidden,
  onShellId,
  onMinimize,
  controls,
  onError,
  onStatus,
  backLabel = "대화로",
  place = "side",
}: {
  host: string;
  shellId: string;
  /** 세션에서 열었으면 그 세션 폴더에서 시작(머리 줄에 그 세션 이름) */
  fromSession?: string | null;
  /** 창을 내려 둔 상태(연결은 유지) */
  hidden: boolean;
  /** "new" 로 연 셸의 진짜 ID 를 받았을 때 */
  onShellId: (id: string) => void;
  /** 머리 줄 ← 와 「대화로」: 세션 보기로 돌아가기(떠 있는 창이면 내려 두기) */
  onMinimize: () => void;
  /** 도구 줄 오른쪽 끝에 붙는 창 낱말(창 크게·닫기 · 창으로). 함수면 상태를 받아 그린다(이어졌을 때만 보이는 낱말) */
  controls?: ReactNode | ((status: ShellStatus) => ReactNode);
  onError: (e: unknown) => void;
  /** 상태가 바뀔 때(떠 있는 창의 손잡이 점이 따라간다) */
  onStatus?: (s: ShellStatus) => void;
  /** 세션 옆 판(side)인지 떠 있는 창(dock)인지. 좁은 세션 옆 판은 머리·도구를 한 줄로 합친다 */
  place?: "side" | "dock";
  /** 돌아가는 곳의 이름. 세션 옆 판은 「대화로」, 떠 있는 창은 「내려 두기」 */
  backLabel?: string;
}) {
  const [touch] = useState(isTouch);
  const [line, setLine] = useState("");
  const [status, setStatus] = useState<ShellStatus>("connecting");
  const [reason, setReason] = useState<string | null>(null);
  const [font, setFont] = useState(loadFont);
  const [ctrl, setCtrl] = useState(false);
  const [gen, setGen] = useState(0);
  const [visible, setVisible] = useState(() => typeof document === "undefined" || !document.hidden);
  const [narrow, setNarrow] = useState(() => hasWindow() && window.matchMedia("(max-width: 600px)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 600px)");
    const on = () => setNarrow(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  const merged = place === "side" && (touch || narrow);
  const onStatusRef = useRef(onStatus);
  onStatusRef.current = onStatus;
  useEffect(() => onStatusRef.current?.(status), [status]);

  const session = useSessionOf(host, fromSession);
  const project = session ? workspaceName(session) || null : null;
  const own = session ? sessionOwnName(session) : "";
  const sessionName = session ? (own && own.toLowerCase() !== (project ?? "").toLowerCase() ? own : own || session.sessionId.slice(0, 8)) : null;

  const box = useRef<HTMLDivElement>(null);
  const lineInput = useRef<HTMLInputElement>(null);
  const term = useRef<Terminal | null>(null);
  const fit = useRef<FitAddon | null>(null);
  // "new" 로 연 셸은 ready 에서 받은 진짜 ID 로 바꾼다(다시 연결할 때 같은 셸로)
  const shellId = useRef(initialId);
  const ready = useRef(false);
  const ctrlRef = useRef(false);
  const queue = useRef("");
  const sending = useRef(false);
  const sentSize = useRef("");
  const swipeFrom = useRef<{ x: number; y: number } | null>(null);
  const onShellIdRef = useRef(onShellId);
  onShellIdRef.current = onShellId;

  /** 끊기거나 끝나면 쌓인 입력을 버린다 — 다시 이었을 때 한꺼번에 셸로 들어가 뜻하지 않은 명령이 돌지 않게 */
  const drop = useCallback(() => {
    ready.current = false;
    queue.current = "";
    setLine("");
  }, []);

  const flush = useCallback(async () => {
    if (sending.current || !queue.current || !ready.current) return;
    sending.current = true;
    const data = queue.current.slice(0, INPUT_CHUNK);
    queue.current = queue.current.slice(data.length);
    try {
      await api.shellInput(host, shellId.current, data);
    } catch (e) {
      if (e instanceof ConflictError) {
        drop();
        setReason("셸이 닫혔습니다");
        setStatus("closed");
      } else onError(e);
    } finally {
      sending.current = false;
      if (queue.current && ready.current) void flush();
    }
  }, [host, onError, drop]);

  const send = useCallback(
    (data: string) => {
      queue.current += data;
      void flush();
    },
    [flush],
  );

  /** 화면 크기에 맞춰 칸 수를 다시 세고, 바뀌었으면 셸에도 알린다 */
  const refit = useCallback(() => {
    const t = term.current;
    const f = fit.current;
    if (!t || !f || !box.current?.clientWidth) return;
    f.fit();
    const size = `${t.cols}x${t.rows}`;
    if (ready.current && size !== sentSize.current) {
      sentSize.current = size;
      api.shellResize(host, shellId.current, t.cols, t.rows).catch(() => {
        // 닫힌 셸 — 다시 연결할 때 맞춘다
      });
    }
  }, [host]);

  useEffect(() => {
    const t = new Terminal({
      fontSize: font,
      fontFamily: FALLBACK_FONTS,
      fontWeightBold: "600",
      lineHeight: 1.15,
      scrollback: 5000,
      cursorBlink: true,
      cursorStyle: "bar",
      customGlyphs: true,
      theme: termTheme(),
      // 폰에서는 아래 명령 줄로 받는다(자판이 xterm 에 붙지 않게)
      disableStdin: touch,
    });
    const f = new FitAddon();
    t.loadAddon(f);
    t.open(box.current!);
    if (touch) t.textarea?.setAttribute("inputmode", "none");
    f.fit();
    const sub = t.onData((d) => {
      if (ctrlRef.current) {
        ctrlRef.current = false;
        setCtrl(false);
        send(withCtrl(d));
      } else send(d);
    });
    term.current = t;
    // 테마(밝은·어두운·시스템)가 바뀌면 xterm 색도 다시 읽는다 — 종이 판은 테마를 따른다
    const retheme = () => {
      t.options.theme = termTheme();
    };
    const themeWatch = typeof MutationObserver === "undefined" ? null : new MutationObserver(retheme);
    themeWatch?.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const darkQuery = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-color-scheme: dark)") : null;
    darkQuery?.addEventListener?.("change", retheme);
    fit.current = f;
    const ro = new ResizeObserver(() => refit());
    ro.observe(box.current!);
    if (!touch) t.focus();
    let alive = true;
    void loadCodingFont().then((ok) => {
      if (!ok || !alive) return;
      t.options.fontFamily = `"${CODING_FONT}", ${FALLBACK_FONTS}`;
      refit();
    });
    return () => {
      alive = false;
      ro.disconnect();
      themeWatch?.disconnect();
      darkQuery?.removeEventListener?.("change", retheme);
      sub.dispose();
      t.dispose();
      term.current = null;
      fit.current = null;
    };
    // 글자 크기는 아래 효과에서 바꾼다(터미널을 다시 만들지 않게)
  }, [send, refit, touch]);

  useEffect(() => {
    const t = term.current;
    if (!t) return;
    t.options.fontSize = font;
    refit();
  }, [font, refit]);

  useEffect(() => {
    const onVis = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  useEffect(() => {
    if (!visible) return;
    const t = term.current;
    if (!t) return;
    setStatus("connecting");
    setReason(null);
    fit.current?.fit();
    const es = new EventSource(api.shellStreamUrl(host, shellId.current, t.cols, t.rows, shellId.current === "new" ? fromSession : null));
    es.addEventListener("ready", (e) => {
      const r = JSON.parse((e as MessageEvent).data) as { shellId: string; created: boolean };
      if (r.shellId !== shellId.current) {
        shellId.current = r.shellId;
        onShellIdRef.current(r.shellId);
      }
      ready.current = true;
      sentSize.current = `${t.cols}x${t.rows}`;
      setStatus("open");
      void flush();
    });
    es.addEventListener("out", (e) => {
      const r = JSON.parse((e as MessageEvent).data) as { data: string; replay: boolean };
      if (r.replay) t.reset();
      t.write(r.data);
    });
    const finish = (kind: "exit" | "closed") => (e: Event) => {
      drop();
      setReason((JSON.parse((e as MessageEvent).data) as { reason: string }).reason);
      setStatus(kind === "exit" ? "exited" : "closed");
      es.close();
    };
    es.addEventListener("exit", finish("exit"));
    es.addEventListener("closed", finish("closed"));
    es.onerror = () => {
      ready.current = false;
      if (es.readyState === EventSource.CLOSED) {
        drop();
        setStatus("closed");
        setReason((r) => r ?? "연결이 끊겼습니다");
        api.status().catch((err: unknown) => err instanceof AuthError && onError(err));
      } else setStatus("connecting");
    };
    return () => {
      ready.current = false;
      es.close();
    };
  }, [host, visible, gen, flush, onError, fromSession, drop]);

  // 창을 다시 올리면 자판을 바로 받게(PC). 폰은 명령 줄을 누를 때 자판이 뜬다.
  useEffect(() => {
    if (!hidden && !touch) term.current?.focus();
    if (hidden) lineInput.current?.blur();
  }, [hidden, touch]);

  // ── 폰 명령 줄 ──
  const lineRef = useRef(line);
  lineRef.current = line;
  /** 명령 줄 글을 먼저 보내고 그 뒤에 키(Tab 자동 완성·화살표 등이 셸에서 이어지게) */
  const sendKey = (data: string) => {
    const pending = lineRef.current;
    if (pending) setLine("");
    send(pending + data);
  };
  const onLineKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      sendKey(KEYS.enter);
    } else if (e.key === "Backspace" && !line) {
      e.preventDefault();
      send(KEYS.backspace);
    } else if (e.key === "Tab") {
      e.preventDefault();
      sendKey(KEYS.tab);
    }
  };
  const onLineChange = (v: string) => {
    // Ctrl 을 켠 뒤 친 한 글자는 제어 문자로 바로 보낸다(Ctrl+D 등)
    if (ctrlRef.current && v.length === line.length + 1) {
      ctrlRef.current = false;
      setCtrl(false);
      sendKey(withCtrl(v.slice(-1)));
      return;
    }
    setLine(v);
  };
  const focusInput = () => (touch ? lineInput.current?.focus() : term.current?.focus());

  const zoom = (d: number) =>
    setFont((f) => {
      const n = Math.max(FONT_MIN, Math.min(FONT_MAX, f + d));
      saveFont(n);
      return n;
    });

  const kill = () => {
    // 아직 진짜 ID 를 못 받았거나 이어지지 않았으면 core 에 묻지 않는다(「요청이 거절됨 (400)」 토스트가 뜨던 탓)
    if (shellId.current === "new" || !ready.current) return;
    drop();
    api.shellKill(host, shellId.current).catch(onError);
  };
  const retry = () => setGen((g) => g + 1);
  const fresh = () => {
    shellId.current = "new";
    term.current?.reset();
    setGen((g) => g + 1);
  };

  return (
    <section
      className={`d-stage d-stage--paper shv shv--${place}${touch ? " shv--touch" : ""}${merged ? " shv--merged" : ""}`}
      aria-label="터미널"
      // 폰: 머리 줄을 아래로 밀면 돌아가기(머리의 ← 와 같은 일)
      onTouchStart={(e) => {
        const t = e.touches[0];
        swipeFrom.current = t && (e.target as HTMLElement).closest?.(".shv__head") ? { x: t.clientX, y: t.clientY } : null;
      }}
      onTouchEnd={(e) => {
        const from = swipeFrom.current;
        const t = e.changedTouches[0];
        swipeFrom.current = null;
        if (from && t && isSwipeDown(t.clientX - from.x, t.clientY - from.y)) onMinimize();
      }}
    >
      <ShellHead project={project} session={sessionName} status={status} backLabel={backLabel} onBack={onMinimize} />
      <ShellTools host={host} status={status} onZoom={zoom} onKill={kill} compact={merged} controls={typeof controls === "function" ? controls(status) : controls} />

      <div className="shv__screen" onClick={focusInput}>
        <div className="shv__fill" ref={box} />
        <ShellNotice status={status} reason={reason} host={host} backLabel={backLabel} onRetry={retry} onFresh={fresh} onBack={onMinimize} />
      </div>

      {touch && status === "open" && (
        <div className="shv__foot">
          <label className="shv__line">
            <span className="shv__prompt" aria-hidden="true">
              $
            </span>
            <input
              ref={lineInput}
              className="shv__input"
              value={line}
              onChange={(e) => onLineChange(e.target.value)}
              onKeyDown={onLineKey}
              enterKeyHint="send"
              autoCapitalize="off"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
              aria-label="셸에 보낼 명령"
            />
          </label>
          <TermKeys
            onKey={sendKey}
            onFocus={focusInput}
            ctrl={ctrl}
            onCtrl={(on) => {
              ctrlRef.current = on;
              setCtrl(on);
            }}
          />
        </div>
      )}
    </section>
  );
}
