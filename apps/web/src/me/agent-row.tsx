// 설정 「에이전트·계정」(O-55) — 에이전트마다 한 줄(이름 + 지금 상태), 펼치면 그 자리에서 안내:
// 기기마다 상태와 설치·로그인·올리기 단추(그 기기의 터미널에서 공식 명령이 열린다) · OTTO 에서 되는 것 · 공식 문서.
// Claude Code 줄은 계정(AccountsPanel)·사용량을, Antigravity 줄은 Google 구독 한도(O-53)를 안에 품는다(me.tsx 가 extra 로 넘김).
// 명령은 @otto/shared/agents 표에서만 — 표가 모르는(null) 칸은 그리지 않고 공식 문서로 보낸다.
import { useState, type ReactNode } from "react";
import type { AgentFeature, AgentSpec } from "@otto/shared/agents";
import { api, type AgentHost } from "../api.ts";
import { Button, WordLink } from "../design/words.tsx";
import { CliActs, useCcHosts } from "../machines/clis.tsx";
import { t as tr, useT } from "../i18n.ts";
import { toast } from "../ui/toast.tsx";
import { probeWord } from "../workshop-agents.ts";
import { RowSay } from "./setting-row.tsx";

const FEATURE_KEY = {
  start: "me.agentFeatStart",
  screen: "me.agentFeatScreen",
  chat: "me.agentFeatChat",
  approvals: "me.agentFeatApprovals",
  model: "me.agentFeatModel",
  usage: "me.agentFeatUsage",
  accounts: "me.agentFeatAccounts",
} as const satisfies Record<AgentFeature, string>;

function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="me-agent__step">
      <h3 className="me-agent__title t-caption">{title}</h3>
      {children}
    </section>
  );
}

export function AgentGuide({ spec, hosts, onHosts, extra, onError }: { spec: AgentSpec; hosts: AgentHost[] | null; onHosts: (h: AgentHost[]) => void; extra?: ReactNode; onError: (e: unknown) => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const live = (hosts ?? []).filter((h) => h.connected && h.ready);
  const refresh = () => {
    setBusy(true);
    void Promise.allSettled(live.map((h) => api.agentsRefresh(h.host)))
      .then((rs) => {
        const last = rs.filter((r): r is PromiseFulfilledResult<{ ok: true; hosts: AgentHost[] }> => r.status === "fulfilled").pop();
        if (last) onHosts(last.value.hosts);
        toast(last ? tr("me.agentRefreshed") : tr("me.agentRefreshFailed"), { tone: last ? "success" : "error" });
      })
      .finally(() => setBusy(false));
  };
  const { ccHosts, reload } = useCcHosts();
  const done = () => {
    refresh();
    reload();
  };
  const loginUnknown = (hosts ?? []).some((h) => h.agents.find((a) => a.id === spec.id)?.installed && h.agents.find((a) => a.id === spec.id)?.login === "unknown");
  return (
    <div className="me-agent">
      {hosts && hosts.length > 0 && (
        <ul className="me-agent__hosts" aria-label={t("me.agentHosts")}>
          {hosts.map((h) => {
            const w = probeWord(
              h.agents.find((a) => a.id === spec.id),
              h,
            );
            return (
              <li key={h.host} className="me-agent__host">
                <span className="t-ui">{h.host}</span>
                <span className="me-agent__state">
                  <span className={`t-ui me-row__value--${w.tone}`}>{w.word}</span>
                  <CliActs spec={spec} h={h} cc={ccHosts.find((x) => x.name === h.host)} onDone={done} onError={onError} />
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {extra}
      {(!spec.install?.length || !spec.loginCommand || spec.apiKeyEnv || loginUnknown) && (
        <Step title={t("me.agentStepLogin")}>
          {!spec.install?.length && <RowSay>{t("me.agentInstallNone")}</RowSay>}
          {!spec.loginCommand && <p className="t-caption">{t("me.agentLoginNone")}</p>}
          {spec.apiKeyEnv && <p className="t-caption">{t("me.agentApiKey", { env: spec.apiKeyEnv })}</p>}
          {loginUnknown && spec.login.kind === "none" && <p className="t-caption">{t("me.agentLoginUnknown")}</p>}
        </Step>
      )}
      {live.length > 0 && (
        <div className="me-agent__actions">
          <Button onClick={refresh} busy={busy}>
            {t("me.agentRefresh")}
          </Button>
        </div>
      )}
      <Step title={t("me.agentStepFeatures")}>
        <p className="t-body">{spec.features.map((f) => t(FEATURE_KEY[f])).join(" · ")}</p>
      </Step>
      <Step title={t("me.agentStepDocs")}>
        <WordLink label={t("me.agentDocs")} href={spec.docs} newTab />
      </Step>
    </div>
  );
}
