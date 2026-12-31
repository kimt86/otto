// 기기 자세히의 「설치」 — 무엇을 어디에 넣는지 보고 허락 → 진행 → 실패 까닭, 새 판으로 올리기, 빼기(살아 있는 터미널 수를 본 뒤).
import { useEffect, useRef, useState } from "react";
import type { InstallFail, InstallPlan, MachineView } from "@otto/shared/machines";
import { Button, OttoDot, WordLink } from "../design/index.ts";
import { useT } from "../i18n.ts";
import { toast } from "../ui/toast.tsx";
import { machinesApi } from "./api.ts";
import { Copy } from "./detail.tsx";
import { blockCommand, blockText, installFailText } from "./model.ts";

type Ask = { at: "idle" } | { at: "plan" | "count" } | { at: "install" | "remove"; plan: InstallPlan } | { at: "fail"; fail: InstallFail };

/** 허락 화면(그리기만). 막힌 것이 있으면 할 일만 보인다 */
export function PlanAsk({ plan, upgrade, onYes, onNo, onAgain }: { plan: InstallPlan; upgrade: boolean; onYes: () => void; onNo: () => void; onAgain: () => void }) {
  const t = useT();
  if (plan.blocks.length)
    return (
      <>
        <h3 className="t-title">{t("workshop.mcIBlocked")}</h3>
        {plan.blocks.map((b) => {
          const line = blockCommand(b);
          return (
            <div key={b} className="mc-help">
              <p className="t-body mc-why">{blockText(b)}</p>
              {line && <Copy text={line} />}
            </div>
          );
        })}
        <div className="mc-acts">
          <Button onClick={onAgain}>{t("workshop.mcIAgain")}</Button>
          <WordLink label={t("workshop.mcCancel")} onClick={onNo} />
        </div>
      </>
    );
  return (
    <>
      <h3 className="t-title">{t(upgrade ? "workshop.mcIAskUp" : "workshop.mcIAsk")}</h3>
      {plan.takeover && <p className="t-body mc-why">{t("workshop.mcITake")}</p>}
      <dl className="mc-items">
        {plan.items.map((i) => (
          <div key={i.what}>
            <dt className="t-ui">{i.what === "node" ? t("workshop.mcIWhat_node", { version: i.version ?? "" }) : t(`workshop.mcIWhat_${i.what}`)}</dt>
            <dd>
              {i.where.map((w) => (
                <code key={w}>{w}</code>
              ))}
            </dd>
          </div>
        ))}
      </dl>
      {upgrade && plan.live !== null && plan.live > 0 && <p className="t-ui">{t("workshop.mcILiveUp", { n: plan.live })}</p>}
      {!upgrade && plan.after.length > 0 && (
        <div>
          <p className="t-label">{t("workshop.mcIAfter")}</p>
          <ul className="t-ui mc-todo">
            {plan.after.map((a) => (
              <li key={a}>{t(`workshop.mcIAfter_${a}`)}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="mc-acts">
        <Button onClick={onYes}>{t(upgrade ? "workshop.mcIUpYes" : "workshop.mcIYes")}</Button>
        <WordLink label={t("workshop.mcCancel")} onClick={onNo} />
      </div>
    </>
  );
}

/** 빼기 확인(그리기만) */
export function RemoveAsk({ live, onYes, onNo }: { live: number | null; onYes: (allow: number | "any") => void; onNo: () => void }) {
  const t = useT();
  return (
    <>
      <h3 className="t-title">{t("workshop.mcIRemoveAsk")}</h3>
      {live !== 0 && <p className="t-body mc-why">{live === null ? t("workshop.mcILiveUnknown") : t("workshop.mcILive", { n: live })}</p>}
      <p className="t-caption">{t("workshop.mcIRemoveWhat")}</p>
      <div className="mc-acts">
        <WordLink seal label={live === null ? t("workshop.mcIRemoveYesAny") : live ? t("workshop.mcIRemoveYesLive", { n: live }) : t("workshop.mcIRemoveYes")} onClick={() => onYes(live ?? "any")} />
        <WordLink label={t("workshop.mcCancel")} onClick={onNo} />
      </div>
    </>
  );
}

function Failed({ f, all }: { f: InstallFail; all: readonly MachineView[] }) {
  const t = useT();
  const line = blockCommand(f.reason);
  return (
    <div className="mc-help" role="status">
      <p className="t-body mc-why">{installFailText(f, all)}</p>
      {f.left && <p className="t-ui">{t("workshop.mcILeft")}</p>}
      {line && <Copy text={line} />}
      {f.detail && f.reason !== "sessions" && (
        <div className="mc-code">
          <code>{f.detail}</code>
        </div>
      )}
    </div>
  );
}

export function InstallSection({ m, all, installer, onAsk, onReload, onError }: { m: MachineView; all: readonly MachineView[]; installer: boolean; /** 허락을 묻는 동안 true — 그때는 그 단추가 이 화면의 주 단추다 */ onAsk?: (on: boolean) => void; onReload: () => void; onError: (e: unknown) => void }) {
  const t = useT();
  const [ask, setAsk] = useState<Ask>({ at: "idle" });
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => void (live.current = false);
  }, []);
  const failed = (e: unknown) => {
    if (live.current) setAsk({ at: "idle" });
    onError(e);
  };
  const look = (then: "install" | "remove") => {
    setAsk({ at: then === "install" ? "plan" : "count" });
    machinesApi.plan(m.id).then((r) => live.current && setAsk(r.ok ? { at: then, plan: r.plan } : { at: "fail", fail: r.fail }), failed);
  };
  const begin = (run: ReturnType<typeof machinesApi.install>) =>
    void run.then((r) => {
      if (live.current) setAsk({ at: "idle" });
      if (!r.ok) toast(t(r.error === "stale" ? "workshop.mcIStale" : "workshop.mcIw_other"));
      onReload();
    }, failed);

  const asking = !m.job && ask.at === "install";
  useEffect(() => onAsk?.(asking), [asking, onAsk]);

  const looking = ask.at === "plan" || ask.at === "count";
  const fail = ask.at === "fail" ? ask.fail : ask.at === "idle" ? m.installFail : null;
  const ready = installer && m.fingerprints.length > 0;
  let body;
  if (m.job)
    body = (
      <p className="t-ui mc-step" role="status">
        <OttoDot state="thinking" size={8} label="" /> {t(`workshop.mcIKind_${m.job.kind}`)} · {t(`workshop.mcIs_${m.job.step}`)}
      </p>
    );
  else if (ask.at === "install") body = <PlanAsk plan={ask.plan} upgrade={m.installed !== null} onYes={() => begin(machinesApi.install(m.id, ask.plan.version))} onNo={() => setAsk({ at: "idle" })} onAgain={() => look("install")} />;
  else if (ask.at === "remove") body = <RemoveAsk live={ask.plan.live} onYes={(allow) => begin(machinesApi.uninstall(m.id, allow))} onNo={() => setAsk({ at: "idle" })} />;
  else
    body = (
      <>
        {m.installed && <p className="t-ui">{t("workshop.mcInstalled", { version: m.installed.version })}</p>}
        {!m.installed && !ready && <p className="t-ui mc-dim">{t(installer ? "workshop.mcInstallFirst" : "workshop.mcInstallNo")}</p>}
        {fail && <Failed f={fail} all={all} />}
        {looking && (
          <p className="t-ui mc-step" role="status">
            <OttoDot state="thinking" size={8} label="" /> {t("workshop.mcIPlanning")}
          </p>
        )}
        {ready && (
          <div className="mc-acts">
            {!m.installed ? (
              <WordLink label={t(fail?.kind === "install" ? "workshop.mcIContinue" : "workshop.mcIStart")} onClick={() => look("install")} disabled={looking} />
            ) : m.upgrade ? (
              <WordLink label={t("workshop.mcIUp")} onClick={() => look("install")} disabled={looking} seal />
            ) : (
              <WordLink label={t("workshop.mcIRepair")} onClick={() => look("install")} disabled={looking} />
            )}
            {(m.installed || fail?.left) && <WordLink label={t("workshop.mcIRemove")} onClick={() => look("remove")} disabled={looking} />}
          </div>
        )}
      </>
    );
  return (
    <section className="mc-inst" aria-label={t("workshop.mcInstall")}>
      {!m.job && (ask.at === "install" || ask.at === "remove") ? null : <h3 className="t-label">{t("workshop.mcInstall")}</h3>}
      {body}
    </section>
  );
}
