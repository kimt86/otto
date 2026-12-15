// 다른 회사 코딩 에이전트(O-55): 호스트마다 살핀 에이전트(설치·판·로그인)와 Claude 가 아닌 herdr 칸을 든다.
// Claude 세션(CcService)과 섞지 않는다 — 칸은 DB 에 넣지 않고 메모리에만(relay 가 1분마다·바뀔 때마다 전체를 다시 보낸다).
// 살핀 값은 kv(agents.probe:<호스트>)에 남겨 core 를 다시 켜도 설정 화면이 비지 않는다.
// 쓰기(띄우기·키·글·닫기)는 사용자가 앱에서 직접 누른 것만 — 기존 세션 API 와 같은 길(웹 리스너, 같은 인증)이고 감사 로그에 남는다(글 본문은 앞부분만).
import { agentSpec, CAP_ACP, canStartAgent, isAgentId, type AgentKey, type AgentPane, type AgentProbe, type RelayToCore } from "@otto/shared";
import type { Repo } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";
import type { AgentSink, AgentScreenReply, Delivery, RelayHub } from "./hub.ts";
import { t } from "../i18n.ts";

export const AGENTS_KEY = "agents.probe";

export interface HostAgents {
  host: string;
  connected: boolean;
  /** relay 가 다른 에이전트를 아는 판인가(이번 연결에서 agents.report 를 받음). false 면 「relay 업데이트 필요」 */
  ready: boolean;
  /** 살핀 시각(없으면 아직) */
  at: string | null;
  /** 표에 있는 에이전트만, 표 순서 */
  agents: AgentProbe[];
}

/** 목록에 보이는 다른 에이전트 칸 하나 */
export type AgentPaneView = AgentPane & { host: string; name: string; vendor: string };

/** ACP 로 띄우면(O-58) pane 대신 sessionId */
export type AgentStartReply = { ok: true; pane: string; agent: string; note?: string } | { ok: true; sessionId: string; agent: string; note?: string } | { ok: false; status: 400 | 409; error: string };

type HubPart = Pick<RelayHub, "isConnected" | "hasCap" | "startSession" | "acpStart" | "probeAgents" | "agentScreen" | "agentKeys" | "agentText" | "agentClose" | "setAgentSink">;

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

export class AgentService implements AgentSink {
  private readonly repo: Repo;
  private readonly bus: EventBus;
  private readonly hub: HubPart;
  private readonly probes = new Map<string, { at: string; agents: AgentProbe[] } | null>();
  private readonly panesBy = new Map<string, AgentPane[]>();

  constructor(deps: { repo: Repo; bus: EventBus; hub: HubPart }) {
    this.repo = deps.repo;
    this.bus = deps.bus;
    this.hub = deps.hub;
    deps.hub.setAgentSink(this);
  }

  // ── relay 소식 ──
  report(host: string, m: Extract<RelayToCore, { t: "agents.report" }>): void {
    const agents = m.agents.filter((a) => isAgentId(a.id));
    const next = { at: m.at, agents };
    const prev = this.probeOf(host);
    this.probes.set(host, next);
    this.repo.setKv(`${AGENTS_KEY}:${host}`, JSON.stringify(next));
    if (JSON.stringify(prev?.agents) !== JSON.stringify(agents)) this.bus.publish("cc.agents_updated", { host });
  }

  panes(host: string, m: Extract<RelayToCore, { t: "agents.panes" }>): void {
    // herdr 에 못 붙은 때(available=false)는 아는 칸을 지우지 않는다 — Claude 스냅숏과 같은 규칙
    if (!m.available) return;
    const prev = JSON.stringify(this.panesBy.get(host) ?? []);
    this.panesBy.set(host, m.panes);
    if (prev !== JSON.stringify(m.panes)) this.bus.publish("cc.agents_updated", { host });
  }

  hostDown(host: string): void {
    if (this.panesBy.delete(host)) this.bus.publish("cc.agents_updated", { host });
  }

  private probeOf(host: string): { at: string; agents: AgentProbe[] } | null {
    if (this.probes.has(host)) return this.probes.get(host)!;
    let v: { at: string; agents: AgentProbe[] } | null = null;
    try {
      const raw = this.repo.getKv(`${AGENTS_KEY}:${host}`);
      v = raw ? (JSON.parse(raw) as { at: string; agents: AgentProbe[] }) : null;
    } catch {
      v = null;
    }
    this.probes.set(host, v);
    return v;
  }

  // ── 읽기 ──
  /** 호스트마다(해제한 호스트 빼고) */
  view(hosts: readonly { name: string; revokedAt?: string | null }[]): HostAgents[] {
    return hosts
      .filter((h) => !h.revokedAt)
      .map((h) => {
        const p = this.probeOf(h.name);
        return { host: h.name, connected: this.hub.isConnected(h.name), ready: this.hub.hasCap(h.name, "agents"), at: p?.at ?? null, agents: p?.agents ?? [] };
      });
  }

  /** 지금 보이는 다른 에이전트 칸(표에 있는 에이전트만) */
  paneList(): AgentPaneView[] {
    const out: AgentPaneView[] = [];
    for (const [host, panes] of this.panesBy) {
      for (const p of panes) {
        const spec = agentSpec(p.agent);
        if (!spec || spec.id === "claude") continue;
        out.push({ ...p, host, name: spec.name, vendor: spec.vendor });
      }
    }
    return out;
  }

  private knownPane(host: string, pane: string): AgentPane | null {
    return this.panesBy.get(host)?.find((p) => p.pane === pane) ?? null;
  }

  // ── 쓰기(사용자가 앱에서 직접) ──
  /**
   * 새 세션(Claude 가 아닌 에이전트). 허용: 표에 있고, 띄울 줄 알고, 그 호스트에서 설치돼 있고 로그인이 「필요」가 아닐 것.
   * Claude 는 여기로 오지 않는다(api 가 CcService.startSession 으로 — 바이트 그대로).
   */
  async start(host: string, cwd: string, agent: string, o: { prompt?: string | undefined; name?: string | undefined }, actor: "me"): Promise<AgentStartReply> {
    const spec = agentSpec(agent);
    if (!spec || spec.id === "claude") return { ok: false, status: 400, error: t("coreWork.ccAgentUnknown", { agent }) };
    if (!spec.features.includes("start")) return { ok: false, status: 400, error: t("coreWork.ccAgentNotStartable", { agent: spec.name }) };
    const probe = this.probeOf(host)?.agents.find((a) => a.id === spec.id);
    if (!probe?.installed) return { ok: false, status: 409, error: t("coreWork.ccAgentNotInstalled", { host, agent: spec.name }) };
    if (!canStartAgent(probe)) return { ok: false, status: 409, error: t("coreWork.ccAgentNeedsLogin", { host, agent: spec.name }) };
    const detail = { cwd, agent: spec.id, ...(o.name ? { name: o.name } : {}), ...(o.prompt ? { prompt: cut(o.prompt, 2000) } : {}) };
    // ACP 를 하는 에이전트이고 relay 가 ACP 세션을 알면(O-58) herdr 탭이 아니라 ACP 세션으로 — Claude 세션과 같은 세션 화면에 나온다
    if (spec.acp && this.hub.hasCap(host, CAP_ACP)) {
      const a = await this.hub.acpStart(host, spec.id, cwd, o.prompt, o.name);
      if (!a.ok) {
        this.repo.audit(actor, "cc.agent.start_failed", host, { ...detail, acp: true, error: a.error });
        return { ok: false, status: 409, error: a.error };
      }
      this.repo.audit(actor, "cc.agent.started", `${host}/${a.sessionId}`, { ...detail, acp: true });
      return { ok: true, sessionId: a.sessionId, agent: spec.id, ...(a.note ? { note: a.note } : {}) };
    }
    const r = await this.hub.startSession(host, cwd, o.prompt, o.name, undefined, spec.id);
    if (!r.ok) {
      this.repo.audit(actor, "cc.agent.start_failed", host, { ...detail, error: r.error });
      return { ok: false, status: 409, error: r.error };
    }
    this.repo.audit(actor, "cc.agent.started", `${host}/${r.pane}`, detail);
    return { ok: true, pane: r.pane, agent: spec.id, ...(r.note ? { note: r.note } : {}) };
  }

  /** 그 칸이 이 호스트의 다른 에이전트 칸으로 알려져 있나(아니면 relay 에 묻지 않는다) */
  private check(host: string, pane: string): { ok: false; status: 404; error: string } | null {
    return this.knownPane(host, pane) ? null : { ok: false, status: 404, error: t("coreWork.ccAgentPaneUnknown") };
  }

  async screen(host: string, pane: string): Promise<AgentScreenReply | { ok: false; status: 404; error: string }> {
    return this.check(host, pane) ?? this.hub.agentScreen(host, pane);
  }

  async keys(host: string, pane: string, keys: AgentKey[], actor: "me"): Promise<Delivery | { ok: false; status: 404; error: string }> {
    const bad = this.check(host, pane);
    if (bad) return bad;
    const r = await this.hub.agentKeys(host, pane, keys);
    this.repo.audit(actor, r.ok ? "cc.agent.keys" : "cc.agent.keys_failed", `${host}/${pane}`, { keys, ...(r.ok ? {} : { error: r.error }) });
    return r;
  }

  async text(host: string, pane: string, text: string, actor: "me"): Promise<Delivery | { ok: false; status: 404; error: string }> {
    const bad = this.check(host, pane);
    if (bad) return bad;
    const r = await this.hub.agentText(host, pane, text);
    this.repo.audit(actor, r.ok ? "cc.agent.prompt" : "cc.agent.prompt_failed", `${host}/${pane}`, { text: cut(text, 300), ...(r.ok ? {} : { error: r.error }) });
    return r;
  }

  async close(host: string, pane: string, actor: "me"): Promise<Delivery | { ok: false; status: 404; error: string }> {
    const bad = this.check(host, pane);
    if (bad) return bad;
    const r = await this.hub.agentClose(host, pane);
    this.repo.audit(actor, r.ok ? "cc.agent.closed" : "cc.agent.close_failed", `${host}/${pane}`, r.ok ? {} : { error: r.error });
    if (r.ok) {
      this.panesBy.set(host, (this.panesBy.get(host) ?? []).filter((p) => p.pane !== pane));
      this.bus.publish("cc.agents_updated", { host });
    }
    return r;
  }

  /** 지금 다시 살피기(설정 화면 「다시 살피기」) */
  async refresh(host: string): Promise<{ ok: boolean; error?: string }> {
    const r = await this.hub.probeAgents(host);
    return r.ok ? { ok: true } : { ok: false, error: r.error };
  }
}
