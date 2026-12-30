// 세션 옆 판의 「셸」 — 세션 폴더에서 연 터미널 하나. 옛 OTTO 전용 셸을 대신한다(O-120): 여기서 연 것도 세션 목록에 서고 다른 화면에서 이어 본다.
import { lazy, Suspense, useState } from "react";
import { AuthError } from "../api.ts";
import { Button, WordLink } from "../design/index.ts";
import { useT } from "../i18n.ts";
import { findTerm, rememberSidePane, sidePane, termHash } from "./model.ts";
import { openTerm } from "./open.ts";
import { useTerms } from "./use-terms.ts";
import "./term.css";

const TermView = lazy(() => import("./term-view.tsx").then((m) => ({ default: m.TermView })));

export function SideTerm({ host, sessionId, onError }: { host: string; sessionId: string; onError: (e: unknown) => void }) {
  const t = useT();
  const key = `${host}/${sessionId}`;
  const { hosts, loaded } = useTerms();
  const [pane, setPane] = useState(() => sidePane(key));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [fresh, setFresh] = useState(false);
  const here = hosts.find((h) => h.host === host);
  const info = pane ? findTerm(hosts, host, pane) : undefined;
  // 목록에 없는 칸은 끝나서 치워진 것이다. 막 연 것은 목록에 늦게 올 수 있다
  const shown = pane && (fresh || (info && !info.exited)) ? pane : null;
  const open = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const p = await openTerm(host, { session: sessionId }, false);
      rememberSidePane(key, p);
      setFresh(true);
      setPane(p);
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  if (!loaded) return <div className="ccs-term ccs-term--empty" aria-busy="true" />;
  if (!shown)
    return (
      <div className="ccs-term ccs-term--empty">
        {here?.available ? (
          <Button onClick={() => void open()} busy={busy}>
            {t("terminal.openHere")}
          </Button>
        ) : (
          <p className="t-body ccs-term__note">{t("terminal.noKeeper")}</p>
        )}
        {problem && (
          <p className="t-caption t-seal ccs-term__note" role="alert">
            {problem}
          </p>
        )}
      </div>
    );
  return (
    <div className="ts-side">
      <p className="ts-side__bar">
        <WordLink label={t("terminal.large")} href={termHash(host, shown)} />
      </p>
      <Suspense fallback={<div className="tv" />}>
        <TermView
          key={shown}
          host={host}
          pane={shown}
          onError={onError}
          onPhase={(p) => {
            if (p === "open") return;
            if (p === "exited" || p === "gone") setFresh(false);
          }}
        />
      </Suspense>
    </div>
  );
}
