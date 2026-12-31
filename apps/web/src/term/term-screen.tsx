// 터미널 칸 하나의 화면(O-120) — 셸·직접 적은 명령·다른 CLI. #/workshop/term/<기기>/<칸>. Claude 세션은 세션 화면(cc-screen/session-view.tsx)의 터미널 보기를 쓴다.
import { lazy, Suspense, useContext, useEffect, useRef, useState } from "react";
import { agentSpec, serviceShort } from "@otto/shared/agents";
import { AuthError } from "../api.ts";
import { checkSoon } from "../machines/detail.tsx";
import { MenuLine } from "../cc-screen/session-sheets.tsx";
import { PlaceIcon } from "../design/icon.tsx";
import { Button, Field, Icon, Sheet, WordLink } from "../design/index.ts";
import { useT } from "../i18n.ts";
import { StateWord } from "../projects/room.tsx";
import { SessionsContext, sessionHash, sessionKey, shortPath } from "../sessions.tsx";
import { openPlaces } from "../shell/line-events.ts";
import { toast } from "../ui/index.ts";
import { useAgentPanes } from "../workshop-agents.ts";
import { termsApi, type TermInfo } from "./api.ts";
import { findTerm, isSshTerm, rememberView, reopenHash, termState, termTitle } from "./model.ts";
import { openTerm } from "./open.ts";
import { TermRail } from "./rail.tsx";
import { SignalSheet } from "./signals.tsx";
import { ViewSwitch } from "./switch.tsx";
import { LoginStrip } from "./task-strip.tsx";
import type { TermHandle, TermPhase } from "./term-view.tsx";
import { TermWords } from "./words.tsx";
import { refreshTerms, useTerms } from "./use-terms.ts";

const TermView = lazy(() => import("./term-view.tsx").then((m) => ({ default: m.TermView })));

export function TermScreen({ host, pane, narrow, onBack, onNew, onError }: { host: string; pane: string; narrow: boolean; onBack: () => void; onNew: () => void; onError: (e: unknown) => void }) {
  const t = useT();
  const { hosts, loaded } = useTerms();
  const sessions = useContext(SessionsContext);
  const panes = useAgentPanes();
  const info = findTerm(hosts, host, pane);
  // 끝난 칸이 목록에서 빠져도 무엇이었는지 안다 — ssh 칸을 이 맥의 셸로 다시 열지 않게
  const last = useRef<{ at: string; info: TermInfo } | null>(null);
  const at = `${host}/${pane}`;
  if (info) last.current = { at, info };
  const known = info ?? (last.current?.at === at ? last.current.info : undefined);
  const agentPane = panes.find((p) => p.host === host && p.pane === pane);
  const term = useRef<TermHandle>(null);
  const [phase, setPhase] = useState<TermPhase>("connecting");
  const [sheet, setSheet] = useState<"more" | "rename" | "end" | "signalOn" | "signalOff" | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const many = hosts.length > 1;
  const agent = info?.agent ?? agentPane?.agent ?? null;
  const state = info ? termState(info, agentPane) : null;
  const session = info?.sessionId ? sessions.find((s) => s.host === host && s.sessionId === info.sessionId) : undefined;
  const hasSignal = !!agent && agent !== "claude" && !!agentSpec(agent)?.signal;
  const title = info ? termTitle(info, t("terminal.terminal")) : t("terminal.terminal");
  const sub = [many ? host : "", info?.kind === "command" ? info.title : agent ? serviceShort(agent) : "", info?.cwd ? shortPath(info.cwd) : ""].filter((x) => x && x !== title).join(" · ");

  useEffect(() => {
    if (phase === "exited" || phase === "gone") refreshTerms();
  }, [phase]);

  const run = async (f: () => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    try {
      await f();
      setSheet(null);
      refreshTerms();
      after?.();
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else toast(e instanceof Error ? e.message : String(e), { tone: "error" });
    } finally {
      setBusy(false);
    }
  };
  const end = () => run(() => termsApi.end(host, pane), onBack);
  const back = reopenHash(known);
  const again = () => (back ? void (location.hash = back) : void run(() => openTerm(host, known?.cwd ? { cwd: known.cwd } : {})));
  const againWord = back ? t("workshop.mcReopen") : t("terminal.again");
  // 살아 있는 ssh 칸을 다시 열면 core 가 같은 칸을 준다 — 끝났거나 이 맥의 셸로 되살아난 것만
  const canAgain = !known?.task && (!back || !info || !!info.exited || info.restored);

  // 로그인·설치·열쇠 등록으로 연 칸: 다시 여는 것이 아니라 누른 자리로 돌아간다
  const task = known?.task && !known.restored ? known.task : null;
  const [getTerm] = useState(() => () => term.current);
  const leave = () => {
    if (task?.startsWith("key:")) checkSoon(task.slice(4));
    if (window.history.length > 1) window.history.back();
    else onBack();
  };

  const tail = task ? (
    <WordLink label={t(task.startsWith("key:") ? "terminal.taskCheck" : "terminal.taskBack")} onClick={leave} />
  ) : (
    <>
      {hosts.some((h) => h.host === host && h.available) && <WordLink label={againWord} onClick={again} disabled={busy} />}
      <WordLink label={t("terminal.remove")} onClick={() => void (info ? end() : onBack())} disabled={busy} />
    </>
  );

  return (
    <section className="ccs-session ts" aria-label={title}>
      <header className="ts__head">
        {narrow && (
          <>
            <button type="button" className="ts__icon" onClick={onBack} aria-label={t("terminal.back")}>
              <Icon name="back" size={20} />
            </button>
            <button type="button" className="ts__icon" onClick={() => openPlaces()} aria-label={t("shell.placesMenuOpen")} aria-haspopup="dialog">
              <PlaceIcon name="menu" size={20} />
            </button>
          </>
        )}
        <div className="ts__names">
          <h1 className="ts__title" title={title}>
            {title}
          </h1>
          <p className="ts__meta">
            {state && <StateWord state={state} />}
            {state === "unknown" && hasSignal && <WordLink label={t("terminal.signalOn")} onClick={() => setSheet("signalOn")} />}
            {sub && <span className="ts__sub">{sub}</span>}
          </p>
        </div>
        {session && (
          <ViewSwitch
            value="term"
            onChange={(v) => {
              if (v !== "chat") return;
              rememberView(sessionKey(session), "chat");
              location.hash = sessionHash(session);
            }}
          />
        )}
        <button type="button" className="ts__icon" onClick={() => setSheet("more")} aria-label={t("terminal.more")} aria-haspopup="dialog">
          <Icon name="more" size={20} />
        </button>
      </header>
      <div className={narrow ? "tl tl--one" : "tl"}>
        {!narrow && <TermRail current={`term:${host}/${pane}`} onNew={onNew} />}
        <div className="tl__main">
          <Suspense fallback={<div className="tv" />}>
            <TermView key={`${host}/${pane}`} ref={term} host={host} pane={pane} onPhase={setPhase} onError={onError} ssh={isSshTerm(known)} tail={tail} />
          </Suspense>
          {task?.startsWith("login:") && phase === "open" && <LoginStrip term={getTerm} />}
        </div>
      </div>
      <Sheet open={sheet === "more"} onClose={() => setSheet(null)} title={title} within>
        <TermWords term={() => term.current} onClose={() => setSheet(null)} />
        <ul className="ccs-mlines">
          <MenuLine
            label={t("terminal.rename")}
            onClick={() => {
              setName(info?.label ?? "");
              setSheet("rename");
            }}
          />
          {canAgain && <MenuLine label={againWord} onClick={again} disabled={busy} />}
          {hasSignal && <MenuLine label={t("terminal.signalOn")} onClick={() => setSheet("signalOn")} />}
          {hasSignal && <MenuLine label={t("terminal.signalOff")} onClick={() => setSheet("signalOff")} />}
          <MenuLine label={info?.exited ? t("terminal.remove") : t("terminal.end")} seal onClick={() => (info?.exited ? void end() : setSheet("end"))} />
        </ul>
      </Sheet>
      <Sheet
        open={sheet === "rename"}
        onClose={() => setSheet(null)}
        title={t("terminal.rename")}
        within
        foot={
          <div className="tg__foot">
            <Button busy={busy} disabled={!name.trim()} onClick={() => void run(() => termsApi.rename(host, pane, name.trim()))}>
              {t("terminal.save")}
            </Button>
          </div>
        }
      >
        <Field label={t("terminal.name")} value={name} onChange={(v) => setName(v.replace(/[\r\n]/g, "").slice(0, 80))} onSubmit={() => name.trim() && void run(() => termsApi.rename(host, pane, name.trim()))} autoFocus />
      </Sheet>
      <Sheet
        open={sheet === "end"}
        onClose={() => setSheet(null)}
        title={t("terminal.end")}
        within
        foot={
          <div className="tg__foot">
            <WordLink label={t("terminal.cancel")} onClick={() => setSheet(null)} />
            <Button busy={busy} onClick={() => void end()}>
              {t("terminal.endYes")}
            </Button>
          </div>
        }
      >
        <p className="t-body tg__note">{t("terminal.endAsk")}</p>
      </Sheet>
      {agent && (sheet === "signalOn" || sheet === "signalOff") && <SignalSheet host={host} agent={agent} on={sheet === "signalOn"} onClose={() => setSheet(null)} onDone={refreshTerms} onError={onError} />}
    </section>
  );
}
