// 기기 하나 — 상태와 까닭, 연결해 보기(지문 읽기 → 확인 → 들어가 살펴보기), 살펴본 것, 설치 자리, 고치기·지우기.
import { useCallback, useEffect, useRef, useState } from "react";
import type { MachineFacts, MachineFail, MachineFingerprint, MachineScan, MachineView } from "@otto/shared/machines";
import { agentSpec } from "@otto/shared/agents";
import { Button, OttoDot, WordLink } from "../design/index.ts";
import { useT } from "../i18n.ts";
import { copyText } from "../shell-clipboard.ts";
import { toast } from "../ui/toast.tsx";
import { machinesApi } from "./api.ts";
import { CliSection, OpenButton } from "./clis.tsx";
import { InstallSection } from "./install.tsx";
import { doorText, failText, machineHash, opensShell, stateWord, wantsKey } from "./model.ts";

/** 방금 넣은 기기 — 자세히가 열리면 바로 연결해 본다 */
let fresh: string | null = null;
export const checkSoon = (id: string): void => {
  fresh = id;
};

export type Step = { at: "idle" } | { at: "scan" } | { at: "ask"; scan: MachineScan } | { at: "test" } | { at: "ok" } | { at: "fail"; fail: MachineFail };

export function StateMark({ m }: { m: Pick<MachineView, "state"> }) {
  return (
    <span className="mc-state t-caption" data-state={m.state}>
      <span className="mc-state__dot" aria-hidden="true" />
      {stateWord(m.state)}
    </span>
  );
}

export function Copy({ text }: { text: string }) {
  const t = useT();
  return (
    <div className="mc-code">
      <code>{text}</code>
      <WordLink label={t("workshop.mcCopy")} onClick={() => void copyText(text).then((ok) => ok && toast(t("workshop.mcCopied")))} />
    </div>
  );
}

const Prints = ({ of }: { of: MachineFingerprint[] }) => (
  <ul className="mc-prints">
    {of.map((k) => (
      <li key={k.sha256}>
        <span className="t-caption">{k.type}</span>
        <code>{k.sha256}</code>
      </li>
    ))}
  </ul>
);

/** 지문 확인(그리기만) */
export function FingerprintAsk({ scan, known, onYes, onNo }: { scan: MachineScan; known: MachineFingerprint[]; onYes: () => void; onNo: () => void }) {
  const t = useT();
  const changed = scan.match === "changed";
  return (
    <section className={`mc-ask${changed ? " mc-ask--changed" : ""}`} aria-live="polite">
      <h3 className="t-title">{t(changed ? "workshop.mcFpChanged" : "workshop.mcFpAsk")}</h3>
      {changed && (
        <>
          <p className="t-label">{t("workshop.mcFpOld")}</p>
          <Prints of={known} />
          <p className="t-label">{t("workshop.mcFpNew")}</p>
        </>
      )}
      <Prints of={scan.fingerprints} />
      <p className="t-caption">{t(changed ? "workshop.mcFpChangedHow" : "workshop.mcFpHow")}</p>
      <Copy text="for f in /etc/ssh/ssh_host_*_key.pub; do ssh-keygen -lf $f; done" />
      <div className="mc-acts">
        {changed ? (
          <>
            <Button onClick={onNo}>{t("workshop.mcCancel")}</Button>
            <WordLink seal label={t("workshop.mcFpReplace")} onClick={onYes} />
          </>
        ) : (
          <>
            <Button onClick={onYes}>{t("workshop.mcFpYes")}</Button>
            <WordLink label={t("workshop.mcFpNo")} onClick={onNo} />
          </>
        )}
      </div>
    </section>
  );
}

export function Facts({ f }: { f: MachineFacts }) {
  const t = useT();
  const rows: [string, string][] = [
    [t("workshop.mcFactOs"), `${f.os} ${f.osVersion}`.trim()],
    [t("workshop.mcFactArch"), f.arch],
    [t("workshop.mcFactNode"), f.node ?? t("workshop.mcFactNone")],
    [t("workshop.mcFactClis"), f.clis.map((c) => agentSpec(c)?.short ?? c).join(" · ") || t("workshop.mcFactNone")],
    ...(f.linger === null ? [] : [[t("workshop.mcLinger"), t(f.linger ? "workshop.mcLingerOn" : "workshop.mcLingerOff")] as [string, string]]),
  ];
  return <Rows rows={rows} />;
}

const Rows = ({ rows }: { rows: [string, string][] }) => (
  <dl className="mc-facts">
    {rows.map(([k, v]) => (
      <div key={k}>
        <dt className="t-caption">{k}</dt>
        <dd className="t-ui">{v}</dd>
      </div>
    ))}
  </dl>
);

/** 열쇠 등록: 명령이 채워진 터미널이 열리고, 사용자는 그 기기의 비밀번호만 친다 */
function KeyHelp({ m, onError }: { m: MachineView; onError: (e: unknown) => void }) {
  const t = useT();
  return (
    <div className="mc-help">
      <p className="t-ui">{t("workshop.mcKeyHelpHow", { name: m.name })}</p>
      <OpenButton label={t("workshop.mcKeyHelp")} open={() => machinesApi.keyTerm(m.id)} onError={onError} />
    </div>
  );
}

export function MachineDetail({ m, all, installer, sessions, onReload, onRemoved, onError }: { m: MachineView; all: readonly MachineView[]; installer: boolean; sessions: number; onReload: () => void; onRemoved: () => void; onError: (e: unknown) => void }) {
  const t = useT();
  const [step, setStep] = useState<Step>({ at: "idle" });
  const [asking, setAsking] = useState(false);
  const [installAsk, setInstallAsk] = useState(false);
  const [used, setUsed] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => void (live.current = false);
  }, []);
  const put = (s: Step) => live.current && setStep(s);
  const failed = useCallback(
    (e: unknown) => {
      put({ at: "idle" });
      onError(e);
    },
    [onError],
  );
  const test = useCallback(async () => {
    put({ at: "test" });
    const r = await machinesApi.test(m.id);
    put(r.ok ? { at: "ok" } : { at: "fail", fail: r.fail });
    onReload();
  }, [m.id, onReload]);
  const check = useCallback(() => {
    void (async () => {
      put({ at: "scan" });
      const r = await machinesApi.scan(m.id);
      if (!r.ok) {
        put({ at: "fail", fail: r.fail });
        onReload();
      } else if (r.scan.match === "same") await test();
      else put({ at: "ask", scan: r.scan });
    })().catch(failed);
  }, [m.id, test, failed, onReload]);
  useEffect(() => {
    if (fresh !== m.id) return;
    fresh = null;
    check();
  }, [m.id, check]);
  const yes = (scan: MachineScan) =>
    void machinesApi
      .trust(m.id, scan.fingerprints.map((k) => k.sha256), scan.match === "changed")
      .then(async (r) => {
        if (r.ok) return test();
        toast(t("workshop.mcFpStale"));
        put({ at: "idle" });
      })
      .catch(failed);
  const remove = () =>
    void machinesApi.remove(m.id, m.installed !== null).then((r) => {
      if (r.ok) onRemoved();
      else setUsed(r.error === "used_as_jump" ? t("workshop.mcRemoveUsed", { names: (r.names ?? []).join(", ") }) : t("workshop.mcSaveFailed"));
    }, onError);

  const busy = step.at === "scan" || step.at === "test";
  const fail = step.at === "fail" ? step.fail : step.at === "idle" ? m.fail : null;
  const jump = m.jump ? all.find((x) => x.id === m.jump)?.name : undefined;
  const needsKey = wantsKey(fail) && m.auth.kind === "key";
  return (
    <div className="mc-detail">
      <header>
        <h2 className="t-title mc-name">{m.name}</h2>
        <p className="mc-line">
          <StateMark m={m} />
          {m.self && <span className="t-caption">{t("workshop.mcHere")}</span>}
          {m.cut && <span className="t-caption mc-cut">{t("workshop.mcCut")}</span>}
          {sessions > 0 && (
            <a className="t-caption" href="#/workshop/sessions">
              {t("workshop.mcSessions", { n: sessions })}
            </a>
          )}
        </p>
      </header>
      {busy && (
        <p className="t-ui mc-step" role="status">
          <OttoDot state="thinking" size={8} label="" /> {t(step.at === "scan" ? "workshop.mcStepScan" : "workshop.mcStepTest")}
        </p>
      )}
      {step.at === "ok" && (
        <p className="t-ui" role="status">
          {t("workshop.mcCheckOk")}
        </p>
      )}
      {fail && (
        <p className="t-body mc-why" role="status">
          {failText(fail, all)}
        </p>
      )}
      {step.at === "ask" ? (
        <FingerprintAsk scan={step.scan} known={m.fingerprints} onYes={() => yes(step.scan)} onNo={() => setStep({ at: "idle" })} />
      ) : (
        <div className="mc-acts">
          {opensShell(m) &&
            (installAsk ? (
              <WordLink label={t(m.cut ? "workshop.mcReopen" : "workshop.mcOpen")} href={machineHash(m.id, "ssh")} />
            ) : (
              <Button onClick={() => (location.hash = machineHash(m.id, "ssh"))}>{t(m.cut ? "workshop.mcReopen" : "workshop.mcOpen")}</Button>
            ))}
          {!m.self &&
            (opensShell(m) || needsKey ? (
              <WordLink label={t("workshop.mcCheck")} onClick={check} disabled={busy} />
            ) : (
              <Button onClick={check} busy={busy}>
                {t(step.at === "fail" ? "workshop.mcCheckAgain" : "workshop.mcCheck")}
              </Button>
            ))}
        </div>
      )}
      {needsKey && <KeyHelp m={m} onError={onError} />}
      {m.facts && (
        <section>
          <h3 className="t-label">{t("workshop.mcFacts")}</h3>
          <Facts f={m.facts} />
        </section>
      )}
      {(m.self ? m.hosts : m.installed ? [m.installed.host] : []).map((h, _, all) => (
        <CliSection key={h} host={h} named={all.length > 1} onError={onError} />
      ))}
      {!m.self && (
        <>
          <InstallSection m={m} all={all} installer={installer} onAsk={setInstallAsk} onReload={onReload} onError={onError} />
          <section>
            <h3 className="t-label">{t("workshop.mcInfo")}</h3>
            <p className="t-ui mc-door">{doorText(m)}</p>
            <p className="t-caption mc-door">{[m.auth.kind === "key" ? m.auth.path : m.auth.kind === "agent" ? t("workshop.mcAuthAgent") : t("workshop.mcAuthConfig"), jump ? t("workshop.mcVia", { name: jump }) : "", m.group].filter(Boolean).join(" · ")}</p>
          </section>
          {m.fingerprints.length > 0 && step.at !== "ask" && (
            <section>
              <h3 className="t-label">{t("workshop.mcFp")}</h3>
              <Prints of={m.fingerprints} />
            </section>
          )}
          {asking ? (
            <section role="group" aria-label={t("workshop.mcRemoveAsk")}>
              <p className="t-body">{t("workshop.mcRemoveAsk")}</p>
              {m.installed && <p className="t-caption">{t("workshop.mcRemoveKeep")}</p>}
              {used && (
                <p className="t-ui mc-bad" role="alert">
                  {used}
                </p>
              )}
              <div className="mc-acts">
                <WordLink seal label={t("workshop.mcRemoveYes")} onClick={remove} />
                <WordLink label={t("workshop.mcCancel")} onClick={() => (setAsking(false), setUsed(null))} />
              </div>
            </section>
          ) : m.job ? null : (
            <div className="mc-acts">
              <WordLink label={t("workshop.mcEdit")} href={machineHash(m.id, "edit")} />
              <WordLink label={t("workshop.mcRemove")} onClick={() => setAsking(true)} />
            </div>
          )}
        </>
      )}
    </div>
  );
}
