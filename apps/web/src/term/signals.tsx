// CLI 신호 켜기·끄기(O-120): 그 CLI 의 설정 파일에 들어갈 줄을 먼저 보여 주고, 눌러야 쓴다. 약속은 docs/ref/own-terminal.md §3.
import { useEffect, useState } from "react";
import { agentSpec } from "@otto/shared/agents";
import { AuthError } from "../api.ts";
import { Button, Sheet, WordLink } from "../design/index.ts";
import { useT } from "../i18n.ts";
import { copyText } from "../shell-clipboard.ts";
import { toast } from "../ui/index.ts";
import { termsApi, type SignalPlan } from "./api.ts";

/** 바뀔 내용(그리기만) */
export function SignalChanges({ plan }: { plan: SignalPlan }) {
  const t = useT();
  if (plan.state === "broken") return <p className="t-body tg__note">{t("terminal.signalBroken")}</p>;
  if (!plan.changes.length) return <p className="t-body tg__note">{t("terminal.signalNone")}</p>;
  return (
    <>
      {plan.changes.map((c) => (
        <section key={c.file} className="tg__file">
          <p className="tg__path">
            {c.file}
            {(c.created || c.deleted) && <span className="t-caption"> {c.created ? t("terminal.signalNewFile") : t("terminal.signalDeletedFile")}</span>}
          </p>
          {c.removed.length > 0 && (
            <>
              <p className="t-label tg__label">{t("terminal.signalRemoves")}</p>
              <pre className="tg__lines tg__lines--out">{c.removed.map((l) => `− ${l}`).join("\n")}</pre>
            </>
          )}
          {c.added.length > 0 && (
            <>
              <p className="t-label tg__label">{t("terminal.signalAdds")}</p>
              <pre className="tg__lines">{c.added.map((l) => `+ ${l}`).join("\n")}</pre>
            </>
          )}
        </section>
      ))}
    </>
  );
}

export function SignalSheet({ host, agent, on, onClose, onDone, onError }: { host: string; agent: string; on: boolean; onClose: () => void; onDone: () => void; onError: (e: unknown) => void }) {
  const t = useT();
  const spec = agentSpec(agent);
  const name = spec?.short ?? agent;
  const [plan, setPlan] = useState<SignalPlan | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let alive = true;
    termsApi
      .signalPlan(host, agent, on)
      .then((p) => alive && setPlan(p))
      .catch((e: unknown) => {
        if (!alive) return;
        if (e instanceof AuthError) onError(e);
        else setProblem(e instanceof Error ? e.message : String(e));
      });
    return () => {
      alive = false;
    };
  }, [host, agent, on, onError, round]);
  const apply = async () => {
    if (!plan || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await termsApi.setSignal(host, agent, on, plan.token);
      setDone(true);
      onDone();
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else {
        // 그 사이 파일이 바뀌었으면 쓰지 않고 거절한다 — 바뀔 내용을 다시 보여 준다
        setProblem(e instanceof Error ? e.message : String(e));
        setRound((n) => n + 1);
      }
    } finally {
      setBusy(false);
    }
  };
  const approve = spec?.signal.approve;
  const can = !!plan && plan.state !== "broken" && plan.changes.length > 0;
  return (
    <Sheet
      open
      onClose={() => !busy && onClose()}
      title={t("terminal.signalTitle", { agent: name })}
      eyebrow={host}
      foot={
        !done && can ? (
          <div className="tg__foot">
            <Button busy={busy} onClick={() => void apply()}>
              {on ? t("terminal.signalOn") : t("terminal.signalOff")}
            </Button>
          </div>
        ) : undefined
      }
    >
      <div className="tg" aria-busy={(!plan && !problem) || undefined}>
        {done ? (
          <>
            <p className="t-body-strong tg__note">{on ? t("terminal.signalDone") : t("terminal.signalDoneOff")}</p>
            {on && approve && (
              <>
                <p className="t-body tg__note">{t("terminal.signalApprove", { agent: name })}</p>
                <p className="tg__cmd">
                  <code>{approve}</code>
                  <WordLink label={t("terminal.copy")} onClick={() => void copyText(approve).then((ok) => ok && toast(t("terminal.copied"), { tone: "success", timeout: 1500 }))} />
                </p>
              </>
            )}
            {on && <p className="t-caption tg__note">{t("terminal.signalNext", { agent: name })}</p>}
          </>
        ) : (
          plan && <SignalChanges plan={plan} />
        )}
        {problem && (
          <p className="t-caption t-seal tg__note" role="alert">
            {problem}
          </p>
        )}
      </div>
    </Sheet>
  );
}
