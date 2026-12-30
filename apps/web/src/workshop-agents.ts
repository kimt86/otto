// 다른 회사 코딩 에이전트(O-55) — 웹 쪽 모델(순수 함수)과 읽기 훅. 화면은 me/agent-row.tsx(설정 「에이전트·계정」),
// new-session.tsx(에이전트 고르기), cc-screen/agent-pane.tsx(화면 보기), projects/sessions-page.tsx·cc-screen/cc-list.tsx(목록).
import { useCallback, useEffect, useState } from "react";
import { AGENTS, agentSpec, canStartAgent, type AgentSpec } from "@otto/shared/agents";
import { api, type AgentHost, type AgentPaneView } from "./api.ts";
import { t as tt } from "./i18n.ts";
import { AGENTS_EVENT } from "./term/events.ts";

export type AgentProbeView = AgentHost["agents"][number];

/** 다른 에이전트 칸 화면 주소 */
export const agentPaneHash = (host: string, pane: string) => `#/workshop/agent/${encodeURIComponent(host)}/${encodeURIComponent(pane)}`;
/** 설정에서 그 에이전트 줄을 펼친 주소 */
export const agentGuideHash = (id: string) => `#/settings?row=agent-${id}`;

/** 줄 오른쪽 낱말의 꼴(me-model LinkTone 과 같은 값) */
export type AgentTone = "ink" | "seal" | "dim" | "plain";

/** 한 호스트에서 그 에이전트의 상태 글: 「v1.5.30 · 로그인됨」 / 「로그인 필요」 / 「설치 안 됨」 / 「v2.2.5」(로그인 모름) */
export function probeWord(p: AgentProbeView | undefined, h: Pick<AgentHost, "connected" | "ready" | "at">): { word: string; tone: AgentTone } {
  if (!h.ready && !h.at) return { word: h.connected ? tt("me.agentRelayOld") : tt("me.agentNotYet"), tone: "dim" };
  if (!p) return { word: tt("me.agentNotYet"), tone: "dim" };
  if (!p.installed) return { word: tt("me.agentNotInstalled"), tone: "dim" };
  const v = p.version ? `v${p.version}` : tt("me.agentInstalled");
  if (p.login === "no") return { word: `${v} · ${tt("me.agentNeedsLogin")}`, tone: "seal" };
  if (p.login === "yes") return { word: `${v} · ${tt("me.agentLoggedIn")}`, tone: "ink" };
  return { word: v, tone: "plain" };
}

/** 설정 줄 값: 호스트가 하나면 그 상태, 여럿이면 「설치 1/2곳」(로그인 필요가 하나라도 있으면 인주) */
export function agentRowValue(id: string, hosts: readonly AgentHost[] | null): { word: string; tone: AgentTone } {
  if (!hosts) return { word: "", tone: "plain" };
  if (!hosts.length) return { word: tt("me.agentNoMac"), tone: "dim" };
  if (hosts.length === 1) return probeWord(hosts[0]!.agents.find((a) => a.id === id), hosts[0]!);
  const ps = hosts.map((h) => h.agents.find((a) => a.id === id));
  const n = ps.filter((p) => p?.installed).length;
  if (!n) return { word: tt("me.agentNotInstalled"), tone: "dim" };
  return { word: tt("me.agentInstalledOn", { n, total: hosts.length }), tone: ps.some((p) => p?.installed && p.login === "no") ? "seal" : "plain" };
}

export interface AgentChoice {
  spec: AgentSpec;
  /** 지금 고를 수 있나 */
  ok: boolean;
  /** 못 고르는 까닭(설치 안 됨·로그인 필요) */
  why: "notInstalled" | "needsLogin" | null;
}

/**
 * 새 세션에서 고를 에이전트(그 호스트): Claude Code 는 늘 고를 수 있다(지금 길 그대로). 다른 에이전트는 relay 가 아는 판(ready)이고 띄울 줄 알 때만 줄에 오고,
 * 설치되고 로그인이 「필요」가 아니어야 고를 수 있다. ready 가 아니면 Claude 만(옛 relay — 고르는 줄을 그리지 않는다).
 */
export function agentChoices(h: AgentHost | null | undefined): AgentChoice[] {
  const claude = { spec: agentSpec("claude")!, ok: true, why: null };
  if (!h?.ready) return [claude];
  const out: AgentChoice[] = [claude];
  for (const spec of AGENTS) {
    if (spec.id === "claude" || !spec.features.includes("start")) continue;
    const p = h.agents.find((a) => a.id === spec.id);
    const ok = canStartAgent(p ?? null);
    out.push({ spec, ok, why: ok ? null : p?.installed ? "needsLogin" : "notInstalled" });
  }
  return out;
}

/** 칸의 상태 → 목록 줄 상태(projects/room.tsx LineState 와 같은 값) */
export function paneState(s: AgentPaneView["status"]): "ask" | "running" | "idle" | "done" | "unknown" {
  if (s === "blocked") return "ask";
  if (s === "working") return "running";
  if (s === "done") return "done";
  return s === "idle" ? "idle" : "unknown";
}

/** 칸의 보이는 이름: 「Antigravity CLI · otto」(폴더 이름) */
export function paneTitle(p: Pick<AgentPaneView, "name" | "cwd" | "workspace">): string {
  const folder = p.cwd?.split("/").filter(Boolean).pop() ?? p.workspace ?? "";
  return folder ? `${p.name} · ${folder}` : p.name;
}

/** 호스트마다 살핀 에이전트(설정) — 못 읽으면 빈 목록 */
export function useAgentHosts(refreshKey = 0): { hosts: AgentHost[] | null; reload: () => void; setHosts: (h: AgentHost[]) => void } {
  const [hosts, setHosts] = useState<AgentHost[] | null>(null);
  const reload = useCallback(() => {
    api
      .agents()
      .then((r) => setHosts(r.hosts))
      .catch(() => setHosts([]));
  }, []);
  useEffect(() => reload(), [reload, refreshKey]);
  return { hosts, reload, setHosts };
}

/** 다른 에이전트 칸 목록 — 바뀌었다는 소식(cc.agents_updated)이 오면 바로, 그리고 보이는 동안 8초마다(옛 core 면 404 → 빈 목록) */
export function useAgentPanes(everyMs = 8_000): AgentPaneView[] {
  const [panes, setPanes] = useState<AgentPaneView[]>([]);
  useEffect(() => {
    let alive = true;
    const load = () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      api
        .agentPanes()
        .then((r) => alive && setPanes(r.panes))
        .catch(() => alive && setPanes([]));
    };
    load();
    const timer = setInterval(load, everyMs);
    window.addEventListener(AGENTS_EVENT, load);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener(AGENTS_EVENT, load);
    };
  }, [everyMs]);
  return panes;
}
