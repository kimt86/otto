// OTTO 전용 셸 화면. 맥에서 relay 가 띄운 zsh 에 직접 명령을 친다. 터미널 창(shell-dock.tsx) 안에 뜬다.
// 셸 크기는 창에 맞춘다(폰이면 폰 폭). 창을 닫아도 셸은 맥에 남아서, 다시 열면 지난 출력과 함께 이어진다.
// 창을 내려 두는 동안(hidden)에도 연결은 유지한다 — 다시 올리면 바로 이어서 친다.
// 사용자가 직접 치는 것이라 승인 없이 바로 가고, 감사 로그에는 시작·끝·입력 횟수만 남는다(키 내용은 안 남김).
// 폰(터치)에서는 xterm 이 자판을 받지 않고 아래 입력줄에서 받는다 — 아이폰 한글 자판이 xterm 에 자모를 따로 넘겨서
// 글자가 갈라지기 때문(2026-10-18 아이폰에서 겪음). 입력줄은 다 쓴 글을 보내고, 키 버튼은 입력줄 글을 먼저 보낸 뒤 그 키를 보낸다.
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import "./shell-view.css";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { api, AuthError, ConflictError } from "./api.ts";
import { TermKeys } from "./term-keys.tsx";
import { isSwipeDown } from "./swipe.ts";
import { KEYS, withCtrl } from "./terminal-screen.ts";

const FONT_KEY = "otto.shell.font";
const FONT_MIN = 9;
const FONT_MAX = 22;
const INPUT_CHUNK = 30_000;

function loadFont(): number {
  try {
    const n = Number(localStorage.getItem(FONT_KEY));
    if (n >= FONT_MIN && n <= FONT_MAX) return n;
  } catch {
    // 저장소를 못 쓰는 환경
  }
  return window.matchMedia("(max-width: 600px)").matches ? 12 : 14;
}

function saveFont(n: number): void {
  try {
    localStorage.setItem(FONT_KEY, String(n));
  } catch {
    // 저장소를 못 쓰는 환경
  }
}

type Status = "connecting" | "open" | "closed" | "exited";

const isTouch = () => window.matchMedia("(pointer: coarse)").matches;

/**
 * 한글이 영문 두 칸 폭에 딱 맞는 코딩 글꼴(나눔고딕코딩). 시스템 고정폭 글꼴은 한글이 두 칸보다 좁아 "한 글"처럼 벌어져 보인다.
 * 셸 화면을 열 때만 불러온다(이 앱 안에 둔 글꼴 — 바깥 CDN 없음, SIL OFL 1.1). 다 받아지면 xterm 글꼴을 바꾼다(그 전엔 시스템 글꼴).
 */
const CODING_FONT = "Nanum Gothic Coding";
const FALLBACK_FONTS = 'ui-monospace, "SF Mono", Menlo, monospace';
let fontCss: Promise<void> | undefined;
function loadCodingFont(): Promise<boolean> {
  fontCss ??= Promise.all([import("@fontsource/nanum-gothic-coding/400.css"), import("@fontsource/nanum-gothic-coding/700.css")]).then(
    () => {},
    () => {},
  );
  return fontCss
    .then(() => document.fonts.load(`400 14px "${CODING_FONT}"`, "가a"))
    .then((faces) => faces.length > 0)
    .catch(() => false);
}

/** xterm 색: 터미널은 늘 어두운 판(Stage) — --stage·--on-stage 토큰을 읽는다. xterm 은 CSS 변수를 못 읽어 값으로 넘기고, 못 읽을 때의 값만 여기 둔다(docs/open-items.md D2-9) */
export function termTheme(): { background: string; foreground: string; selectionBackground: string } {
  const css = typeof document === "undefined" ? null : getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => css?.getPropertyValue(name).trim() || fallback;
  return { background: v("--stage", "#0E0D0B"), foreground: v("--on-stage", "#ECE7DB"), selectionBackground: "rgba(236, 231, 219, 0.2)" };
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
}: {
  host: string;
  shellId: string;
  /** 세션 상세에서 열었으면 그 세션 폴더에서 시작 */
  fromSession?: string | null;
  /** 창을 내려 둔 상태(연결은 유지) */
  hidden: boolean;
  /** "new" 로 연 셸의 진짜 ID 를 받았을 때 */
  onShellId: (id: string) => void;
  onMinimize: () => void;
  /** 머리줄 오른쪽 끝에 붙는 창 버튼(크게·닫기) */
  controls?: ReactNode;
  onError: (e: unknown) => void;
}) {
  const [touch] = useState(isTouch);
  const [line, setLine] = useState("");
  const [status, setStatus] = useState<Status>("connecting");
  const [reason, setReason] = useState<string | null>(null);
  const [font, setFont] = useState(loadFont);
  const [ctrl, setCtrl] = useState(false);
  const [gen, setGen] = useState(0);
  const [visible, setVisible] = useState(!document.hidden);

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

  const flush = useCallback(async () => {
    if (sending.current || !queue.current || !ready.current) return;
    sending.current = true;
    const data = queue.current.slice(0, INPUT_CHUNK);
    queue.current = queue.current.slice(data.length);
    try {
      await api.shellInput(host, shellId.current, data);
    } catch (e) {
      if (e instanceof ConflictError) setReason("셸 화면이 닫혔습니다. 다시 연결하세요.");
      else onError(e);
    } finally {
      sending.current = false;
      if (queue.current && ready.current) void flush();
    }
  }, [host, onError]);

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
      scrollback: 5000,
      cursorBlink: true,
      customGlyphs: true,
      theme: termTheme(),
      // 폰에서는 아래 입력줄로 받는다(자판이 xterm 에 붙지 않게)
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
      ready.current = false;
      setReason((JSON.parse((e as MessageEvent).data) as { reason: string }).reason);
      setStatus(kind === "exit" ? "exited" : "closed");
      es.close();
    };
    es.addEventListener("exit", finish("exit"));
    es.addEventListener("closed", finish("closed"));
    es.onerror = () => {
      ready.current = false;
      if (es.readyState === EventSource.CLOSED) {
        setStatus("closed");
        setReason((r) => r ?? "연결이 끊겼습니다");
        api.status().catch((err: unknown) => err instanceof AuthError && onError(err));
      } else setStatus("connecting");
    };
    return () => {
      ready.current = false;
      es.close();
    };
  }, [host, visible, gen, flush, onError, fromSession]);

  // 창을 다시 올리면 자판을 바로 받게(PC). 폰은 입력줄을 누를 때 자판이 뜬다.
  useEffect(() => {
    if (!hidden && !touch) term.current?.focus();
    if (hidden) lineInput.current?.blur();
  }, [hidden, touch]);

  // ── 폰 입력줄 ──
  const lineRef = useRef(line);
  lineRef.current = line;
  /** 입력줄 글을 먼저 보내고 그 뒤에 키(Tab 자동 완성·화살표 등이 셸에서 이어지게) */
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
    ready.current = false;
    api.shellKill(host, shellId.current).catch(onError);
  };

  const statusText = status === "open" ? "연결됨" : status === "connecting" ? "연결 중…" : status === "exited" ? "끝남" : "닫힘";

  return (
    <>
      <header
        className="topbar topbar--session topbar--term"
        // 폰: 머리줄을 아래로 밀면 내려 두기
        onTouchStart={(e) => {
          const t = e.touches[0];
          swipeFrom.current = t ? { x: t.clientX, y: t.clientY } : null;
        }}
        onTouchEnd={(e) => {
          const from = swipeFrom.current;
          const t = e.changedTouches[0];
          swipeFrom.current = null;
          if (from && t && isSwipeDown(t.clientX - from.x, t.clientY - from.y)) onMinimize();
        }}
      >
        <button className="btn btn--quiet" onClick={onMinimize} aria-label="터미널 내려 두기" title="내려 두기(셸은 계속 연결)">
          <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
            <path d="m5 8 5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <div className="topbar__title sd__heading">
          <h1 className="sd__title">터미널</h1>
          <p className={`sd__sub term__status term__status--${status === "exited" ? "closed" : status}`}>
            <span className="sd__state">{statusText}</span>
            <span>{host}</span>
          </p>
        </div>
        <div className="term__zoom">
          <button className="btn btn--quiet" onClick={() => zoom(-1)} aria-label="글자 작게">
            가−
          </button>
          <button className="btn btn--quiet" onClick={() => zoom(1)} aria-label="글자 크게">
            가+
          </button>
          {status !== "exited" && (
            <button className="btn btn--quiet term__kill" onClick={kill} aria-label="이 셸 끝내기">
              끝내기
            </button>
          )}
          {controls}
        </div>
      </header>

      <div className="conversation term term--shell" onClick={focusInput}>
        <div className="term__fill" ref={box} />
        {status !== "open" && (
          <div className="term__overlay" role="status">
            {status === "connecting" ? (
              <p>연결 중…</p>
            ) : (
              <>
                <p>{reason ?? "셸이 닫혔습니다"}</p>
                {status === "exited" ? (
                  <button
                    className="btn btn--send"
                    onClick={(e) => {
                      e.stopPropagation();
                      shellId.current = "new";
                      term.current?.reset();
                      setGen((g) => g + 1);
                    }}
                  >
                    새 셸 열기
                  </button>
                ) : (
                  <button
                    className="btn btn--send"
                    onClick={(e) => {
                      e.stopPropagation();
                      setGen((g) => g + 1);
                    }}
                  >
                    다시 연결
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>

      <div className="composer term__dock">
        {touch && (
          <input
            ref={lineInput}
            className="term__line"
            value={line}
            onChange={(e) => onLineChange(e.target.value)}
            onKeyDown={onLineKey}
            placeholder="명령 입력, ⏎ 로 실행"
            enterKeyHint="send"
            autoCapitalize="off"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            aria-label="셸에 보낼 명령"
          />
        )}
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
    </>
  );
}
