// 터미널 — docs/design.md §5.4 「세션 화면」의 터미널 보기. 종이 판(Stage tone paper — 테마를 따름) 한 장.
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
//
// ttyd 식(2026-12-10 「ssh.akadia.app 에서 구현된 기술로 — 거기가 빠르고 복사도 잘되더라」):
//  - 그리기는 WebGL(안 되거나 문맥을 잃으면 xterm 기본 DOM). 글자 폭은 Unicode 11(ttyd 와 같음).
//  - 연결은 WebSocket 하나에 이진 프레임(shell-socket.ts) — 출력 바이트를 그대로 xterm.write, 키는 바로 보낸다(줄 세우지 않음).
//  - 흐름 제어: 화면이 못 따라가면 PAUSE, 따라잡으면 RESUME(ttyd 값 limit 100000 · highWater 10 · lowWater 4).
//  - 복사: 고르면 바로 복사, 맥 Option+끌기로 고르기, ⌘C·⌘V, 맥이 아니면 Ctrl+V·Ctrl+Shift+C·V, OSC 52, 오른쪽 클릭 메뉴(shell-clipboard.ts).
//    폰은 화면을 길게 누르면 「글 고르기」 판이 떠서 글자를 브라우저 고르기로 골라 복사한다(xterm 은 터치 고르기가 없다).
import { FitAddon } from "@xterm/addon-fit";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { WebglAddon } from "@xterm/addon-webgl";
import { Terminal } from "@xterm/xterm";
import { FlowControl } from "@otto/shared/shell-wire";
import "@xterm/xterm/css/xterm.css";
import "./shell-view.css";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type TouchEvent } from "react";
import { sessionOwnName, workspaceName } from "@otto/shared/workspace";
import { api, AuthError } from "./api.ts";
import { DAYLIGHT_EVENT, isDarkNow, tokenNow } from "./ui/daylight.ts";
import { clipboardKey, copyText, isMacLike, joinWrapped, osc52Text } from "./shell-clipboard.ts";
import { ShellSocket } from "./shell-socket.ts";
import { Icon, OttoDot, WordLink, WordLinks, type WordLinkProps } from "./design/index.ts";
import { useSessionOf } from "./sessions.tsx";
import { TermKeys } from "./term-keys.tsx";
import { isSwipeDown } from "./swipe.ts";
import { KEYS, withCtrl } from "./terminal-screen.ts";
import { t as tr, useT } from "./i18n.ts";

const FONT_KEY = "otto.shell.font";
const FONT_MIN = 9;
const FONT_MAX = 22;
/** 까닭 없이 끊기면 이만큼 기다렸다 다시 잇는다(EventSource 가 저절로 하던 일). 다 쓰면 「끊김」 */
const RETRY_MS = [1000, 2000, 4000];
/** 폰 길게 누르기 */
const LONG_PRESS_MS = 450;
/** 「글 고르기」 판에 펼칠 지난 줄 수(지금 보이는 곳 위로) */
const PICK_BACK = 500;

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
    .then(() => document.fonts.load(`400 14px "${CODING_FONT}"`, "가a")) // i18n-ignore 한글 글꼴을 미리 받는 표본 글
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

/** 머리 줄 오른쪽 상태 낱말(docs/design.md §4.1 — 이어짐 ink-3 · 끊김 인주) */
export const STATUS_WORD: Record<ShellStatus, string> = {
  get connecting() { return tr("session.shellViewConnecting"); },
  get open() { return tr("session.shellViewOpen"); },
  get closed() { return tr("session.shellViewClosed"); },
  get exited() { return tr("session.shellViewExited"); },
};

/**
 * 끊긴·끝난 판의 한 문장과 덧말. core 가 보낸 까닭(「demo-studio relay 가 연결되어 있지 않습니다」 같은 구현 말투)을
 * 그대로 보이지 않고 사람 말로 옮긴다. 잇는 중·이어짐이면 null(판을 가리지 않는다).
 */
export function shellNotice(status: ShellStatus, reason: string | null, host: string): { sentence: string; sub: string | null } | null {
  if (status === "open" || status === "connecting") return null;
  if (status === "exited") return { sentence: tr("session.shellViewExitedSentence"), sub: tr("session.shellViewExitedSub") };
  const r = reason ?? "";
  // core 가 보낸 까닭 글(한국어)을 가른다
  if (/다른 창/.test(r)) return { sentence: tr("session.shellViewElsewhereSentence"), sub: tr("session.shellViewElsewhereSub") };
  if (/relay/i.test(r) && /끊겼/.test(r)) return { sentence: tr("session.shellViewRelayLostSentence", { host }), sub: tr("session.shellViewRelayLostSub") };
  if (/relay/i.test(r)) return { sentence: tr("session.shellViewRelayWaitSentence", { host }), sub: tr("session.shellViewRelayWaitSub") };
  if (/닫혔/.test(r)) return { sentence: tr("session.shellViewShutSentence"), sub: tr("session.shellViewShutSub") };
  return { sentence: tr("session.shellViewDropSentence"), sub: tr("session.shellViewDropSub") };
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
  const t = useT();
  const down = backLabel === t("session.shellDockMinimize");
  return (
    <header className="shv__head">
      <button type="button" className="shv__back" onClick={onBack} aria-label={`${backLabel} — ${[project, session].filter(Boolean).join(" / ") || t("session.shellViewTerminal")}`}>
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
          <span className="shv__here">{t("session.shellViewTerminal")}</span>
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
  const t = useT();
  const zoom: WordLinkProps[] = [
    { label: "−", ariaLabel: t("session.shellViewFontSmaller"), onClick: () => onZoom(-1) },
    { label: "＋", ariaLabel: t("session.shellViewFontLarger"), onClick: () => onZoom(1) },
  ];
  return (
    <div className="shv__tools">
      <span className="t-caption shv__host">{host}</span>
      <div className="shv__words">
        <div className="shv__group shv__zoom">
          <span className="t-caption shv__zoomlabel" aria-hidden="true">
            {t("session.shellViewFont")}
          </span>
          <WordLinks items={zoom} className="shv__wordlist" />
        </div>
        {status === "open" && (
          <div className="shv__group">
            <WordLink label={compact ? t("session.shellViewEnd") : t("session.shellViewEndShell")} ariaLabel={t("session.shellViewEndShellAria")} onClick={onKill} />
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
  useT(); // 언어가 바뀌면 다시 그림
  if (status === "open") return null;
  if (status === "connecting")
    return (
      <div className="shv__notice shv__notice--wait">
        <OttoDot state="thinking" size={10} label={tr("session.shellViewConnecting")} />
      </div>
    );
  const n = shellNotice(status, reason, host)!;
  const words: WordLinkProps[] = [
    status === "exited" ? { label: tr("session.shellViewNewShell"), seal: true, onClick: onFresh } : { label: tr("session.shellViewReconnect"), seal: true, onClick: onRetry },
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

/** 폰 「글 고르기」 판에 펼친 글(접힌 줄은 합침)과 누른 줄 */
interface Pick {
  lines: string[];
  at: number;
}

/**
 * 폰 「글 고르기」 판: 터미널 글을 브라우저가 고를 수 있는 글로 펼친다. 누른 줄을 골라 두고, 사용자가 손잡이로 넓혀 「복사」.
 * 단추를 누르는 순간 고른 것이 풀릴 수 있어(iOS) 고른 글은 selectionchange 때마다 적어 둔다.
 */
export function ShellPick({ pick, font, onClose, onCopied }: { pick: Pick; font: number; onClose: () => void; onCopied: () => void }) {
  useT();
  const body = useRef<HTMLDivElement>(null);
  const chosen = useRef("");
  useEffect(() => {
    const el = body.current;
    const line = el?.children[Math.min(pick.at, pick.lines.length - 1)];
    if (!el || !line) return;
    line.scrollIntoView?.({ block: "center" });
    const sel = window.getSelection();
    const r = document.createRange();
    r.selectNodeContents(line);
    sel?.removeAllRanges();
    sel?.addRange(r);
    chosen.current = sel?.toString() ?? "";
    const onSel = () => {
      const s = window.getSelection();
      if (s && s.rangeCount && el.contains(s.anchorNode) && s.toString()) chosen.current = s.toString();
    };
    document.addEventListener("selectionchange", onSel);
    return () => document.removeEventListener("selectionchange", onSel);
  }, [pick]);
  const copy = (all: boolean) => {
    const text = all ? pick.lines.join("\n") : chosen.current;
    if (!text) return;
    void copyText(text).then((ok) => {
      if (!ok) return;
      onCopied();
      onClose();
    });
  };
  const words: WordLinkProps[] = [
    { label: tr("session.shellViewCopy"), seal: true, ariaLabel: tr("session.shellViewCopyAria"), onClick: () => copy(false) },
    { label: tr("session.shellViewCopyAll"), onClick: () => copy(true) },
    { label: tr("session.shellViewClose"), onClick: onClose },
  ];
  return (
    <div className="shv__pick" role="dialog" aria-label={tr("session.shellViewPick")} onClick={(e) => e.stopPropagation()} onTouchStart={(e) => e.stopPropagation()}>
      <div className="shv__pickbar">
        <span className="t-caption shv__pickhint">{tr("session.shellViewPickHint")}</span>
        <WordLinks items={words} className="shv__wordlist" />
      </div>
      <div className="shv__picktext" ref={body} style={{ fontSize: `${font}px` }}>
        {pick.lines.map((l, i) => (
          <div key={i} className="shv__pickline">
            {l}
          </div>
        ))}
      </div>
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
  backLabel = tr("session.shellViewBackToChat"),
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
  useT();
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
  const socket = useRef<ShellSocket | null>(null);
  // "new" 로 연 셸은 ready 에서 받은 진짜 ID 로 바꾼다(다시 연결할 때 같은 셸로)
  const shellId = useRef(initialId);
  const ready = useRef(false);
  const ctrlRef = useRef(false);
  const sentSize = useRef("");
  const retries = useRef(0);
  const swipeFrom = useRef<{ x: number; y: number } | null>(null);
  const onShellIdRef = useRef(onShellId);
  onShellIdRef.current = onShellId;
  const [copied, setCopied] = useState(false);
  const [pick, setPick] = useState<Pick | null>(null);

  /** 끊기거나 끝나면 명령 줄 글을 버린다 — 다시 이었을 때 뜻하지 않은 명령이 돌지 않게(입력은 이어지지 않은 동안 소켓이 버린다) */
  const drop = useCallback(() => {
    ready.current = false;
    setLine("");
  }, []);

  /** 키 바이트를 바로 보낸다(전에는 POST 하나씩 줄을 세웠다) */
  const send = useCallback((data: string) => {
    if (ready.current) socket.current?.input(data);
  }, []);

  const flashCopied = useCallback(() => {
    setCopied(true);
    window.setTimeout(() => setCopied(false), 900);
  }, []);

  /** 화면 크기에 맞춰 칸 수를 다시 세고, 바뀌었으면 셸에도 알린다 */
  const refit = useCallback(() => {
    const t = term.current;
    const f = fit.current;
    if (!t || !f || !box.current?.clientWidth) return;
    f.fit();
    const size = `${t.cols}x${t.rows}`;
    if (ready.current && size !== sentSize.current) {
      sentSize.current = size;
      socket.current?.resize(t.cols, t.rows);
    }
  }, []);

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
      // 맥: Option+끌기는 셸 안 프로그램(Claude Code·vim)이 마우스를 잡고 있어도 글을 고른다(ttyd -t macOptionClickForcesSelection=true)
      macOptionClickForcesSelection: true,
      // Unicode 11 글자 폭(addon-unicode11 — 아직 제안 API)
      allowProposedApi: true,
      // 폰에서는 아래 명령 줄로 받는다(자판이 xterm 에 붙지 않게)
      disableStdin: touch,
    });
    const f = new FitAddon();
    t.loadAddon(f);
    const uni = new Unicode11Addon();
    t.loadAddon(uni);
    t.unicode.activeVersion = "11";
    t.loadAddon(new WebLinksAddon());
    t.open(box.current!);
    // WebGL 로 그린다(ttyd 기본). 못 띄우거나 문맥을 잃으면 걷어 내고 xterm 기본 DOM 그리기로
    let webgl: WebglAddon | null = null;
    try {
      webgl = new WebglAddon();
      webgl.onContextLoss(() => {
        webgl?.dispose();
        webgl = null;
      });
      t.loadAddon(webgl);
    } catch {
      webgl?.dispose();
      webgl = null;
    }
    // 측정용 손잡이(NOTES.md 「터미널 측정」 — 시험 브라우저가 버퍼를 읽는다). 화면 동작과는 상관없다
    Object.defineProperty(box.current!, "ottoTerm", { value: t, configurable: true });
    if (touch) t.textarea?.setAttribute("inputmode", "none");
    f.fit();
    const mac = isMacLike();
    t.attachCustomKeyEventHandler((e) => {
      const act = clipboardKey(e, mac, t.hasSelection());
      if (act === "copy") {
        void copyText(t.getSelection()).then((ok) => ok && flashCopied());
        e.preventDefault();
        return false;
      }
      // 붙여넣기는 브라우저에 맡긴다 → 숨은 입력칸의 paste 를 xterm 이 받아 붙여넣는다(괄호 붙여넣기 포함)
      return act !== "paste";
    });
    // 고르면 바로 복사(ttyd 와 같음). 끄는 동안 여러 번 바뀌므로 멈춘 뒤 한 번
    let selTimer = 0;
    const selSub = t.onSelectionChange(() => {
      window.clearTimeout(selTimer);
      selTimer = window.setTimeout(() => {
        const text = t.getSelection();
        if (text) void copyText(text).then((ok) => ok && flashCopied());
      }, 120);
    });
    // OSC 52: 셸 안 프로그램이 「클립보드에 넣어 줘」 하면 넣는다(읽기 요청은 무시)
    const osc = t.parser.registerOscHandler(52, (data) => {
      const text = osc52Text(data);
      if (text) void copyText(text).then((ok) => ok && flashCopied());
      return true;
    });
    const sub = t.onData((d) => {
      if (ctrlRef.current) {
        ctrlRef.current = false;
        setCtrl(false);
        send(withCtrl(d));
      } else send(d);
    });
    term.current = t;
    // 테마(시간 따라·밝은·어두운·기기)가 바뀌거나 시간 따라 빛이 옮겨 가면 xterm 색도 다시 읽는다 — 종이 판은 테마를 따른다
    const retheme = () => {
      t.options.theme = termTheme();
    };
    const themeWatch = typeof MutationObserver === "undefined" ? null : new MutationObserver(retheme);
    themeWatch?.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const darkQuery = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-color-scheme: dark)") : null;
    darkQuery?.addEventListener?.("change", retheme);
    window.addEventListener(DAYLIGHT_EVENT, retheme);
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
      window.clearTimeout(selTimer);
      ro.disconnect();
      themeWatch?.disconnect();
      darkQuery?.removeEventListener?.("change", retheme);
      window.removeEventListener(DAYLIGHT_EVENT, retheme);
      selSub.dispose();
      osc.dispose();
      sub.dispose();
      webgl?.dispose();
      t.dispose();
      term.current = null;
      fit.current = null;
    };
    // 글자 크기는 아래 효과에서 바꾼다(터미널을 다시 만들지 않게)
  }, [send, refit, touch, flashCopied]);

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
    let retryTimer = 0;
    // 셸은 이 크기로 열린다. 붙는 사이에 화면이 바뀌었으면(글꼴이 늦게 받아지는 등) ready 뒤 refit 이 맞춘다
    const opened = { cols: t.cols, rows: t.rows };
    const sock: ShellSocket = new ShellSocket({
      onReady: (id) => {
        if (id !== shellId.current) {
          shellId.current = id;
          onShellIdRef.current(id);
        }
        retries.current = 0;
        ready.current = true;
        sentSize.current = `${opened.cols}x${opened.rows}`;
        refit();
        setStatus("open");
      },
      onOutput: (data, replay) => {
        if (replay) {
          t.reset();
          flow.reset();
        }
        flow.push(data);
      },
      onEnd: (kind, why) => {
        drop();
        setReason(why);
        setStatus(kind === "exit" ? "exited" : "closed");
      },
      onDrop: (why) => {
        drop();
        const wait = RETRY_MS[retries.current];
        if (wait !== undefined) {
          // 망이 잠깐 끊긴 것일 수 있다 — 같은 셸에 다시 붙는다(셸은 맥에 남아 있다)
          retries.current++;
          setStatus("connecting");
          retryTimer = window.setTimeout(() => setGen((g) => g + 1), wait);
          return;
        }
        setStatus("closed");
        setReason((r) => r ?? why);
        api.status().catch((err: unknown) => err instanceof AuthError && onError(err));
      },
    });
    // 흐름 제어: xterm 이 다 그린 뒤 부르는 콜백을 세어 PAUSE·RESUME(ttyd writeData)
    const flow = new FlowControl(
      (d, done) => t.write(d, done),
      (cmd) => sock.flow(cmd),
    );
    socket.current = sock;
    sock.connect(host, shellId.current, opened, shellId.current === "new" ? fromSession : null).catch((e: unknown) => {
      drop();
      if (e instanceof AuthError) onError(e);
      setReason(e instanceof Error ? e.message : String(e));
      setStatus("closed");
    });
    return () => {
      window.clearTimeout(retryTimer);
      ready.current = false;
      sock.close();
      if (socket.current === sock) socket.current = null;
    };
  }, [host, visible, gen, onError, fromSession, drop, refit]);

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

  // ── 폰: 길게 누르면 「글 고르기」 판 ── xterm 은 터치로 글을 고를 수 없다(WebGL 이면 화면에 글자 노드도 없다).
  // 버퍼의 글을 브라우저가 고를 수 있는 글로 펼쳐, 누른 줄을 골라 둔다. 손잡이로 넓혀 「복사」.
  const press = useRef<{ x: number; y: number; timer: number; fired: boolean } | null>(null);
  const skipClick = useRef(false);
  const openPick = (clientY: number) => {
    const t = term.current;
    const el = box.current;
    if (!t || !el) return;
    const rect = el.getBoundingClientRect();
    const row = Math.max(0, Math.min(t.rows - 1, Math.floor(((clientY - rect.top) / Math.max(1, rect.height)) * t.rows)));
    const b = t.buffer.active;
    const start = Math.max(0, b.viewportY - PICK_BACK);
    const target = b.viewportY + row;
    const raw: { text: string; wrapped: boolean }[] = [];
    let at = -1;
    for (let i = start; i < b.length; i++) {
      const l = b.getLine(i);
      if (!l) continue;
      const wrapped = l.isWrapped && raw.length > 0;
      if (i <= target && !wrapped) at++;
      raw.push({ text: l.translateToString(true), wrapped });
    }
    setPick({ lines: joinWrapped(raw), at: Math.max(0, at) });
  };
  const onPressStart = (e: TouchEvent<HTMLDivElement>) => {
    const p = e.touches[0];
    if (!touch || pick || status === "connecting" || !p || e.touches.length > 1) return;
    const y = p.clientY;
    const timer = window.setTimeout(() => {
      if (!press.current) return;
      press.current.fired = true;
      skipClick.current = true;
      openPick(y);
    }, LONG_PRESS_MS);
    press.current = { x: p.clientX, y, timer, fired: false };
  };
  const onPressMove = (e: TouchEvent<HTMLDivElement>) => {
    const p = e.touches[0];
    const c = press.current;
    if (c && p && Math.hypot(p.clientX - c.x, p.clientY - c.y) > 10) {
      window.clearTimeout(c.timer);
      press.current = null;
    }
  };
  const onPressEnd = (e: TouchEvent<HTMLDivElement>) => {
    const c = press.current;
    if (c) window.clearTimeout(c.timer);
    press.current = null;
    // 길게 누른 손을 뗄 때 따라오는 click 이 막 펼친 판의 고른 줄을 풀지 않게(명령 줄도 띄우지 않게)
    if (c?.fired && e.cancelable) e.preventDefault();
  };
  const onScreenClick = () => {
    // 길게 누른 뒤 따라오는 click 은 명령 줄을 띄우지 않는다
    if (skipClick.current) {
      skipClick.current = false;
      return;
    }
    focusInput();
  };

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
  const retry = () => {
    retries.current = 0;
    setGen((g) => g + 1);
  };
  const fresh = () => {
    retries.current = 0;
    shellId.current = "new";
    term.current?.reset();
    setGen((g) => g + 1);
  };

  return (
    <section
      className={`d-stage d-stage--paper shv shv--${place}${touch ? " shv--touch" : ""}${merged ? " shv--merged" : ""}`}
      aria-label={tr("session.shellViewTerminal")}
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

      <div className="shv__screen" onClick={onScreenClick} onTouchStart={onPressStart} onTouchMove={onPressMove} onTouchEnd={onPressEnd} onTouchCancel={onPressEnd}>
        <div className="shv__fill" ref={box} />
        {copied && (
          <span className="t-caption shv__copied" role="status">
            {tr("session.shellViewCopied")}
          </span>
        )}
        {pick && <ShellPick pick={pick} font={font} onClose={() => setPick(null)} onCopied={flashCopied} />}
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
              aria-label={tr("session.shellViewCommandAria")}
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
