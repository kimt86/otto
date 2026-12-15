// 다른 회사 에이전트 칸의 화면 보기(O-55) — #/workshop/agent/<호스트>/<칸>.
// Claude 세션 화면(CcScreen)의 대화·승인·모델 탭은 없다: 그 에이전트의 터미널 화면(ANSI 색, 1.5초마다) + 키 단추(↑ ↓ Enter Esc 1 2 3) + 글 보내기 + 닫기.
// 화면은 읽기 전용 글(pre) — 긴 줄은 화면 칸 안에서만 가로로 밀린다(지면은 넘치지 않는다, 390 폭).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, AuthError, type AgentPaneView as Pane } from "../api.ts";
import { Button, WordLink, WordLinks } from "../design/words.tsx";
import { Field } from "../design/field.tsx";
import { t as tt, useT } from "../i18n.ts";
import { termTheme } from "../term-palette.ts";
import { toast } from "../ui/toast.tsx";
import { shortPath } from "../sessions.tsx";
import { paneTitle, paneState, useAgentPanes } from "../workshop-agents.ts";
import { STATE_WORD } from "../projects/room.tsx";
import { parseAnsi, spanCss, type Ansi16Palette } from "./ansi-screen.ts";
import "./agent-pane.css";

/** 키 단추(보이는 글 → 보낼 키) */
const KEY_BUTTONS: { label: () => string; key: string }[] = [
  { label: () => "↑", key: "up" },
  { label: () => "↓", key: "down" },
  { label: () => tt("workshop.agentPaneKeyEnter"), key: "enter" },
  { label: () => tt("workshop.agentPaneKeyEsc"), key: "esc" },
  { label: () => "1", key: "1" },
  { label: () => "2", key: "2" },
  { label: () => "3", key: "3" },
];
const KEY_ARIA: Record<string, () => string> = { up: () => tt("workshop.agentPaneKeyUp"), down: () => tt("workshop.agentPaneKeyDown") };

/** 화면 그리기(순수 — 시험이 본다) */
export function AgentScreenText({ screen, palette, base }: { screen: string; palette: Ansi16Palette; base: { fg: string; bg: string } }) {
  const lines = useMemo(() => parseAnsi(screen, palette), [screen, palette]);
  return (
    <>
      {lines.map((spans, i) => (
        <span key={i} className="agent-screen__line">
          {spans.map((s, j) => (
            <span key={j} style={spanCss(s.style, base)}>
              {s.text}
            </span>
          ))}
          {"\n"}
        </span>
      ))}
    </>
  );
}

export function AgentPaneScreen({ host, pane, onBack, onError, everyMs = 1500, initial }: { host: string; pane: string; onBack: () => void; onError: (e: unknown) => void; everyMs?: number; initial?: { screen: string; info?: Pane } }) {
  const t = useT();
  const panes = useAgentPanes();
  const info = panes.find((p) => p.host === host && p.pane === pane) ?? initial?.info ?? null;
  const [screen, setScreen] = useState<string | null>(initial?.screen ?? null);
  const [status, setStatus] = useState<string | null>(info?.status ?? null);
  const [gone, setGone] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const pre = useRef<HTMLPreElement>(null);
  const atBottom = useRef(true);

  const load = useCallback(() => {
    if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
    api
      .agentScreen(host, pane)
      .then((r) => {
        setScreen(r.screen);
        if (r.status) setStatus(r.status);
        setGone(false);
      })
      .catch((e: unknown) => {
        if (e instanceof AuthError) onError(e);
        else setGone(true);
      });
  }, [host, pane, onError]);

  useEffect(() => {
    if (initial) return;
    load();
    const timer = setInterval(load, everyMs);
    return () => clearInterval(timer);
  }, [load, everyMs, initial]);

  // 새 화면이 오면 아래(커서 쪽)로 — 사용자가 위로 올려 보는 중이면 그대로
  useEffect(() => {
    const el = pre.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [screen]);

  const theme = useMemo(() => termTheme(), []);
  const base = { fg: theme.foreground, bg: theme.background };

  const keys = (k: string) => {
    void api
      .agentKeys(host, pane, [k])
      .then(() => setTimeout(load, 250))
      .catch((e: unknown) => (e instanceof AuthError ? onError(e) : toast(e instanceof Error ? e.message : String(e), { tone: "error" })));
  };
  const send = () => {
    const v = text.trim();
    if (!v || busy) return;
    setBusy(true);
    void api
      .agentText(host, pane, v)
      .then(() => {
        setText("");
        toast(tt("workshop.agentPaneSent"), { tone: "success", timeout: 1500 });
        setTimeout(load, 400);
      })
      .catch((e: unknown) => (e instanceof AuthError ? onError(e) : toast(e instanceof Error ? e.message : String(e), { tone: "error" })))
      .finally(() => setBusy(false));
  };
  const close = () => {
    setBusy(true);
    void api
      .agentClose(host, pane)
      .then(() => {
        toast(tt("workshop.agentPaneClosed"), { tone: "success" });
        onBack();
      })
      .catch((e: unknown) => (e instanceof AuthError ? onError(e) : toast(e instanceof Error ? e.message : String(e), { tone: "error" })))
      .finally(() => {
        setBusy(false);
        setAsking(false);
      });
  };

  const st = status ? paneState(status as Pane["status"]) : null;
  const title = info ? paneTitle(info) : pane;
  return (
    <article className="agent-pane" aria-label={t("workshop.agentPaneAria")}>
      <header className="agent-pane__head">
        <WordLink label={`‹ ${t("workshop.agentPaneBack")}`} onClick={onBack} />
        <p className="t-label agent-pane__eyebrow">{info ? `${info.vendor} · ${info.name}` : host}</p>
        <h1 className="t-title agent-pane__title">{title}</h1>
        <p className="t-caption agent-pane__sub">
          {[host, info?.cwd ? shortPath(info.cwd) : "", st ? STATE_WORD[st] : ""].filter(Boolean).join(" · ")}
        </p>
      </header>
      {st === "ask" && <p className="t-caption t-seal agent-pane__ask">{t("workshop.agentPaneBlocked")}</p>}
      {gone ? (
        <p className="t-body agent-pane__gone">{t("workshop.agentPaneGone")}</p>
      ) : (
        <pre
          ref={pre}
          className="agent-screen"
          style={{ color: base.fg, backgroundColor: base.bg }}
          aria-label={t("workshop.agentPaneScreenAria")}
          aria-busy={screen === null || undefined}
          tabIndex={0}
          onScroll={(e) => {
            const el = e.currentTarget;
            atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
          }}
        >
          {screen === null ? t("workshop.agentPaneLoading") : <AgentScreenText screen={screen} palette={theme} base={base} />}
        </pre>
      )}
      {!gone && (
        <>
          <div className="agent-pane__keys" role="group" aria-label={t("workshop.agentPaneKeys")}>
            {KEY_BUTTONS.map((b) => (
              <button key={b.key} type="button" className="agent-pane__key t-ui" aria-label={KEY_ARIA[b.key]?.() ?? b.label()} onClick={() => keys(b.key)} disabled={busy}>
                {b.label()}
              </button>
            ))}
          </div>
          <div className="agent-pane__input">
            <Field label={t("workshop.agentPaneInput")} value={text} onChange={setText} onSubmit={send} multiline placeholder={t("workshop.agentPaneInputHint")} />
            <div className="agent-pane__send">
              <Button onClick={send} busy={busy} disabled={!text.trim()}>
                {t("workshop.agentPaneSend")}
              </Button>
            </div>
          </div>
          <footer className="agent-pane__foot">
            {asking ? (
              <div className="agent-pane__confirm" role="alert">
                <p className="t-body">{t("workshop.agentPaneCloseAsk")}</p>
                <WordLinks
                  items={[
                    { label: t("workshop.agentPaneCloseYes"), seal: true, onClick: close, disabled: busy },
                    { label: t("workshop.agentPaneCloseNo"), onClick: () => setAsking(false), disabled: busy },
                  ]}
                />
              </div>
            ) : (
              <WordLink label={t("workshop.agentPaneClose")} onClick={() => setAsking(true)} />
            )}
          </footer>
        </>
      )}
    </article>
  );
}
