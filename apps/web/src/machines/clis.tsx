// 그 기기의 코딩 CLI — 설치됐나·로그인됐나를 보이고 설치·로그인·올리기를 누른다. 「기기」와 설정 「에이전트·계정」이 함께 쓴다.
// 누르면 그 기기의 터미널에서 공식 명령이 열린다(core cc/agents.ts task). 로그인은 사용자가 그 터미널에서 한다(term/task-strip.tsx).
import { useCallback, useEffect, useRef, useState } from "react";
import { AGENTS, type AgentSpec } from "@otto/shared/agents";
import { isOlder } from "@otto/shared/cc-version";
import { api, AuthError, type AgentHost, type CcHost } from "../api.ts";
import { Button, WordLink } from "../design/index.ts";
import { useT } from "../i18n.ts";
import { AGENTS_EVENT } from "../term/events.ts";
import { termHash } from "../term/model.ts";
import { refreshTerms } from "../term/use-terms.ts";
import { toast } from "../ui/toast.tsx";
import { probeWord, useAgentHosts } from "../workshop-agents.ts";
import { openWhy } from "./open.tsx";
import "./machines.css";

/** 터미널을 열고 그 화면으로 가는 단추. 뒤로 오면 누른 자리다 */
export function OpenButton({ label, ariaLabel, open, onError, seal, plain }: { label: string; ariaLabel?: string; open: () => Promise<{ host: string; pane: string }>; onError: (e: unknown) => void; seal?: boolean; plain?: boolean }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => void (live.current = false);
  }, []);
  const go = () => {
    setBusy(true);
    open()
      .then(({ host, pane }) => {
        refreshTerms();
        if (live.current) location.hash = termHash(host, pane);
      })
      .catch((e: unknown) => (e instanceof AuthError ? onError(e) : toast(openWhy(e, t), { tone: "error" })))
      .finally(() => live.current && setBusy(false));
  };
  return plain ? <WordLink label={label} {...(ariaLabel ? { ariaLabel } : {})} seal={!!seal} disabled={busy} onClick={go} /> : <Button onClick={go} busy={busy}>{label}</Button>;
}

/** 할 수 있는 일. 설치 → 로그인 → 올리기 차례로 하나만 앞세운다 */
export type CliAct = "install" | "login" | "update";
export function cliActs(spec: AgentSpec, h: Pick<AgentHost, "connected" | "ready" | "agents">, cc: Pick<CcHost, "claude"> | undefined): CliAct[] {
  const p = h.agents.find((a) => a.id === spec.id);
  if (!h.connected || !h.ready || !p) return [];
  if (!p.installed) return spec.install?.length ? ["install"] : [];
  const c = spec.id === "claude" ? cc?.claude : null;
  return [...(p.login !== "yes" && spec.loginCommand ? (["login"] as const) : []), ...(c?.way && isOlder(c.installed, c.latest) ? (["update"] as const) : [])];
}

export function CliActs({ spec, h, cc, onDone, onError }: { spec: AgentSpec; h: AgentHost; cc: CcHost | undefined; onDone: () => void; onError: (e: unknown) => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const update = () => {
    setBusy(true);
    api
      .ccClaudeUpdate(h.host)
      .then(
        (r) => (toast(t("session.updateInstalledToast", { host: h.host, version: r.installed ?? t("session.updateNewVersion") }), { tone: "success", body: t("session.updateInstalledToastBody"), timeout: 7000 }), onDone()),
        (e: unknown) => (e instanceof AuthError ? onError(e) : toast(e instanceof Error ? e.message : String(e), { tone: "error" })),
      )
      .finally(() => setBusy(false));
  };
  const p = h.agents.find((a) => a.id === spec.id);
  return (
    <>
      {cliActs(spec, h, cc).map((a) =>
        a === "update" ? (
          <WordLink key={a} label={busy ? t("session.updateUpgrading") : t("workshop.mcCliUpdate", { version: cc?.claude?.latest ?? "" })} ariaLabel={`${spec.name} — ${t("workshop.mcCliUpdate", { version: cc?.claude?.latest ?? "" })}`} disabled={busy} onClick={update} />
        ) : (
          <OpenButton key={a} plain seal={a === "login" && p?.login === "no"} label={t(a === "login" ? "workshop.mcCliLogin" : "workshop.mcCliInstall")} ariaLabel={`${spec.name} — ${t(a === "login" ? "workshop.mcCliLogin" : "workshop.mcCliInstall")}`} open={() => api.agentTask(h.host, spec.id, a)} onError={onError} />
        ),
      )}
    </>
  );
}

/** 설치 판(Claude Code)을 아는 호스트 줄 */
export function useCcHosts(): { ccHosts: CcHost[]; reload: () => void } {
  const [ccHosts, set] = useState<CcHost[]>([]);
  const reload = useCallback(() => void api.ccHosts().then(set, () => {}), []);
  useEffect(reload, [reload]);
  return { ccHosts, reload };
}

/** 표의 CLI 를 모두: 깔린 것 먼저. 설치 명령을 모르는 것은 공식 문서로 보낸다 */
export const cliRows = (h: Pick<AgentHost, "agents">): AgentSpec[] => {
  const has = (s: AgentSpec) => h.agents.some((a) => a.id === s.id && a.installed);
  return [...AGENTS.filter(has), ...AGENTS.filter((s) => !has(s))];
};

/** 기기 자세히의 「코딩 CLI」 */
export function CliSection({ host, named, onError }: { host: string; /** 한 화면에 여럿이면 어느 기기인지 적는다 */ named: boolean; onError: (e: unknown) => void }) {
  const t = useT();
  const { hosts, reload } = useAgentHosts();
  const { ccHosts, reload: reloadCc } = useCcHosts();
  const again = useCallback(() => (reload(), reloadCc()), [reload, reloadCc]);
  useEffect(() => {
    window.addEventListener(AGENTS_EVENT, again);
    return () => window.removeEventListener(AGENTS_EVENT, again);
  }, [again]);
  const h = hosts?.find((x) => x.host === host);
  if (!h) return null;
  const known = h.connected && h.ready;
  return (
    <section>
      <h3 className="t-label">{named ? `${t("workshop.mcFactClis")} · ${host}` : t("workshop.mcFactClis")}</h3>
      <ul className="mc-clis">
        {cliRows(h).map((s) => {
          const installed = h.agents.some((a) => a.id === s.id && a.installed);
          const w = probeWord(h.agents.find((a) => a.id === s.id), h);
          return (
            <li key={s.id}>
              <span className="t-ui mc-clis__name">{s.name}</span>
              <span className={`t-caption mc-clis__state mc-clis__state--${w.tone}`}>{w.word}</span>
              <span className="mc-clis__acts">
                <CliActs spec={s} h={h} cc={ccHosts.find((x) => x.name === host)} onDone={again} onError={onError} />
                {known && !installed && !s.install?.length && <WordLink label={t("me.agentDocs")} ariaLabel={`${s.name} — ${t("me.agentDocs")}`} href={s.docs} newTab />}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
