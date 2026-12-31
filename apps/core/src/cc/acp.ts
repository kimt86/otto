// ACP 세션(O-58 — Antigravity 등 Agent Client Protocol 에이전트) core 쪽. relay 의 ACP 호스트(apps/relay/src/acp-host.ts)가 보낸 세션 값·대화 칸·승인 요청을
// Claude Code 세션과 같은 모양으로 둔다: 세션은 cc_sessions(CcSession + agent·acp 칸), 대화 칸은 acp_items(v42), 승인은 같은 승인 카드(source cc).
// 그래서 웹의 세션 목록·세션 화면·승인 카드는 같은 API·같은 컴포넌트로 그린다. 보내기·멈추기·모델·모드는 CcService 가 agent 칸을 보고 이리로 넘긴다.
// Claude 세션 논리는 건드리지 않는다(이 파일은 agent 칸이 있는 세션만 다룬다).
import type { CcSession } from "@otto/connector-claude-code";
import { agentSpec, ccStateOfAcp, pickAcpOption, type AcpOption, type AcpPerm, type AcpSessionInfo, type CmdItem, type LiveState, type PromptImage, type RelayToCore, type TranscriptItem, type TranscriptPage } from "@otto/shared";
import type { ApprovalService } from "../approvals/service.ts";
import type { Repo } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";
import { t } from "../i18n.ts";
import type { AcpSink, Delivery, ExitReply, RelayHub, TranscriptReply } from "./hub.ts";

export const ACTION_ACP_PERMISSION = "claude_code.acp_permission";
/** ACP 승인 카드가 기다리는 시간 — 에이전트는 답이 올 때까지 기다리므로 길게(relay 가 끝나면 acp.perm.closed 로 닫힌다) */
export const ACP_PERM_TTL_MS = 7 * 24 * 3600_000;

export interface AcpPermPayload {
  host: string;
  reqId: string;
  sessionId: string;
  pane: null;
  toolName: string;
  danger: false;
  agent: string;
  options: AcpOption[];
}

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
const agentName = (id: string) => agentSpec(id)?.name ?? id;

type Hub = Pick<RelayHub, "setAcpSink" | "acpPrompt" | "acpCancel" | "acpSet" | "acpAnswer" | "acpClose">;

/** relay 세션 값 → CcSession(core 가 가진 칸 판 epoch·rev 는 앞 줄 것을 지킨다) */
export function acpToCc(host: string, info: AcpSessionInfo, prev: CcSession | undefined): CcSession {
  const state = ccStateOfAcp(info.state);
  const usage = info.usage;
  const updatedAt = [info.stateAt, info.lastPromptAt, info.lastMessageAt, prev?.updatedAt].filter((x): x is string => !!x).sort().at(-1)!;
  return {
    host,
    sessionId: info.sessionId,
    pane: null,
    tabId: null,
    title: info.title ?? "",
    ...(info.name ? { name: info.name } : {}),
    cwd: info.cwd,
    ...(info.repoRoot ? { repoRoot: info.repoRoot, ...(info.remote !== undefined ? { remote: info.remote } : {}) } : {}),
    state,
    stateAt: info.stateAt,
    lastPrompt: info.lastPrompt,
    lastPromptAt: info.lastPromptAt,
    lastMessage: info.lastMessage,
    lastMessageAt: info.lastMessageAt,
    lastError: info.error,
    viaHerdr: false,
    ...(usage ? { ctx: { percent: Math.min(100, Math.round((usage.used / usage.size) * 100)), tokens: usage.used, window: usage.size, at: info.stateAt } } : {}),
    agent: info.agent,
    acp: {
      models: info.models,
      modelId: info.modelId,
      modes: info.modes,
      modeId: info.modeId,
      commands: info.commands,
      ...(usage ? { usage } : {}),
      running: info.running,
      turnStartedAt: info.turnStartedAt,
      activity: info.activity,
      lastTurn: info.lastTurn,
      epoch: prev?.acp?.epoch ?? null,
      rev: prev?.acp?.rev ?? 0,
    },
    startedAt: info.startedAt,
    updatedAt,
    endedAt: state === "ended" ? info.stateAt : null,
  };
}

/** 세션 화면 진행 줄(LiveState) — Claude 는 화면을 읽고, ACP 는 세션 값으로 만든다 */
export function acpLive(s: CcSession, now = Date.now()): LiveState {
  const a = s.acp;
  const busy = s.state === "working" || s.state === "needs_attention";
  const verb = busy ? cut(a?.activity || (s.state === "needs_attention" ? t("coreWork.ccAcpVerbWaiting") : t("coreWork.ccAcpVerbWorking")), 60) : null;
  const elapsedSec = busy && a?.turnStartedAt ? Math.max(0, Math.floor((now - Date.parse(a.turnStartedAt)) / 1000)) : null;
  const done = !busy && a?.lastTurn ? { verb: t("coreWork.ccAcpVerbDone"), durationSec: a.lastTurn.durationSec, at: a.lastTurn.at } : null;
  return { busy, verb, elapsedSec, tokens: null, done, suggestion: null, tips: [], waitingAgents: null };
}

/** ACP 명령 → 세션 화면 / 명령 목록 모양 */
export function acpCommands(s: CcSession): CmdItem[] {
  return (s.acp?.commands ?? []).map((c) => ({ name: `/${c.name}`, description: c.description ?? null, argumentHint: c.hint ?? null, source: "project", kind: "command" }));
}

export class AcpService implements AcpSink {
  private readonly repo: Repo;
  private readonly bus: EventBus;
  private readonly hub: Hub;
  private readonly approvals: ApprovalService;

  constructor(deps: { repo: Repo; bus: EventBus; hub: Hub; approvals: ApprovalService }) {
    this.repo = deps.repo;
    this.bus = deps.bus;
    this.hub = deps.hub;
    this.approvals = deps.approvals;
    deps.hub.setAcpSink(this);

    this.approvals.register({
      id: ACTION_ACP_PERMISSION,
      kind: "write",
      get label() {
        return t("coreWork.ccActAcpPermission");
      },
      hidden: true,
      // 승인 입력: 없으면 한 번 허락, { optionId } 면 그 선택지(「늘 허락」 등)
      checkInput: (payload, input) => (this.optionFor(payload as AcpPermPayload, input, true) ? null : t("coreWork.ccAcpNoOption")),
      execute: async (payload, input) => {
        const p = payload as AcpPermPayload;
        const o = this.optionFor(p, input, true);
        if (!o) throw new Error(t("coreWork.ccAcpNoOption"));
        const d = await this.hub.acpAnswer(p.host, p.reqId, o.optionId);
        this.repo.audit("core", d.ok ? "acp.permission.delivered" : "acp.permission.delivery_failed", p.host, { reqId: p.reqId, option: o.kind, ...(d.ok ? {} : { error: d.error }) });
        if (!d.ok) throw new Error(d.error);
        return { text: t("coreWork.ccAcpAllowDelivered", { option: o.name }) };
      },
      onDeny: async (a) => {
        const p = a.payload as AcpPermPayload;
        const o = pickAcpOption(p.options, false);
        const d = await this.hub.acpAnswer(p.host, p.reqId, o?.optionId ?? null);
        this.repo.audit("core", d.ok ? "acp.permission.delivered" : "acp.permission.delivery_failed", p.host, { reqId: p.reqId, option: o?.kind ?? "cancelled", ...(d.ok ? {} : { error: d.error }) });
      },
    });
  }

  private optionFor(p: AcpPermPayload, input: unknown, allow: boolean): AcpOption | null {
    const want = input && typeof input === "object" ? (input as { optionId?: unknown }).optionId : undefined;
    if (typeof want === "string") {
      const o = p.options.find((x) => x.optionId === want);
      return o && (o.kind === "allow_once" || o.kind === "allow_always") === allow ? o : null;
    }
    return pickAcpOption(p.options, allow);
  }

  // ── relay → core ──
  private put(s: CcSession): void {
    const prev = this.repo.getCcSession(s.host, s.sessionId);
    this.repo.putCcSession(s);
    // 목록을 다시 읽게 하는 것은 보이는 값이 바뀔 때만(진행 줄·사용량은 세션 화면이 /live 로 읽는다)
    if (
      !prev ||
      prev.state !== s.state ||
      prev.title !== s.title ||
      prev.name !== s.name ||
      prev.lastMessageAt !== s.lastMessageAt ||
      prev.lastPromptAt !== s.lastPromptAt ||
      prev.lastError !== s.lastError ||
      prev.acp?.modelId !== s.acp?.modelId ||
      prev.acp?.modeId !== s.acp?.modeId ||
      prev.acp?.running !== s.acp?.running
    ) {
      this.bus.publish("cc.session_updated", { host: s.host, sessionId: s.sessionId, state: s.state, prevState: prev?.state ?? null });
    }
  }

  private upsert(host: string, info: AcpSessionInfo): void {
    const prev = this.repo.getCcSession(host, info.sessionId);
    // 같은 id 의 Claude 세션은 덮지 않는다(그럴 일은 없지만 — uuid 가 겹치면 Claude 쪽이 먼저)
    if (prev && !prev.agent) return;
    this.put(acpToCc(host, info, prev));
  }

  sessions(host: string, m: Extract<RelayToCore, { t: "acp.sessions" }>): { sessionId: string; epoch: string | null; rev: number }[] {
    const listed = new Set(m.sessions.map((s) => s.sessionId));
    for (const info of m.sessions) this.upsert(host, info);
    // relay 가 모르는 세션(닫혔거나 목록 파일이 사라짐)은 끝낸다
    const at = m.at;
    for (const s of this.repo.liveCcSessions(host)) {
      if (!s.agent || listed.has(s.sessionId)) continue;
      this.put({ ...s, state: "ended", stateAt: at, lastError: t("coreWork.ccAcpSessionGone"), endedAt: at, updatedAt: at, ...(s.acp ? { acp: { ...s.acp, running: false, turnStartedAt: null, activity: null } } : {}) });
    }
    // 기다리는 승인: relay 가 들고 있는 것만 남기고, 없는 카드는 만든다
    const live = new Set(m.perms.map((p) => p.reqId));
    for (const a of this.repo.listPendingCc(host)) {
      if (a.action !== ACTION_ACP_PERMISSION) continue;
      const reqId = (a.payload as Partial<AcpPermPayload>).reqId;
      if (!reqId || !live.has(reqId)) this.approvals.close(a.id, "withdrawn", "core", t("coreWork.ccCloseRelayDown"));
    }
    for (const p of m.perms) this.perm(host, p);
    return m.sessions.map((s) => {
      const have = this.repo.getCcSession(host, s.sessionId);
      return { sessionId: s.sessionId, epoch: have?.acp?.epoch ?? null, rev: have?.acp?.rev ?? 0 };
    });
  }

  session(host: string, m: Extract<RelayToCore, { t: "acp.session" }>): void {
    this.upsert(host, m.session);
  }

  items(host: string, m: Extract<RelayToCore, { t: "acp.items" }>): void {
    const s = this.repo.getCcSession(host, m.sessionId);
    if (!s?.agent || !s.acp) return;
    // 판이 다른데 처음부터가 아니면 버린다(relay 는 다시 붙을 때 acp.sync 로 맞춘다)
    if (!m.reset && s.acp.epoch !== m.epoch) return;
    this.repo.putAcpItems(host, m.sessionId, m.items, m.reset);
    const rev = m.reset ? m.rev : Math.max(s.acp.rev, m.rev);
    this.repo.putCcSession({ ...s, acp: { ...s.acp, epoch: m.epoch, rev } });
  }

  perm(host: string, perm: AcpPerm): void {
    if (this.repo.findPendingCcByReq(perm.reqId)) return;
    const s = this.repo.getCcSession(host, perm.sessionId);
    if (!s?.agent) return;
    const agent = agentName(s.agent);
    const label = s.name || s.title || (s.cwd ? s.cwd.split("/").filter(Boolean).at(-1) : "") || s.sessionId.slice(0, 8);
    const mode = s.acp?.modes.find((x) => x.id === s.acp?.modeId)?.name ?? s.acp?.modeId;
    const what = perm.what || perm.title;
    this.approvals.proposePending(
      {
        source: "cc",
        threadId: null,
        action: ACTION_ACP_PERMISSION,
        summary: cut(t("coreWork.ccAcpPermSummary", { agent, label, tool: perm.tool, what: oneLine(perm.title || what) }), 120),
        // 줄 모양은 Claude 권한 카드와 같다(웹 parseCcDetail 이 그대로 읽는다) + 에이전트 줄
        detail: [
          t("coreWork.ccLineHost", { host }),
          t("coreWork.ccLineSession", { name: label }),
          t("coreWork.ccLineFolder", { cwd: s.cwd ?? "-" }),
          t("coreWork.ccLineAgent", { agent }),
          ...(mode ? [t("coreWork.ccLineMode", { mode })] : []),
          t("coreWork.ccLineTool", { tool: perm.tool }),
          "",
          what,
        ].join("\n"),
        payload: { host, reqId: perm.reqId, sessionId: perm.sessionId, pane: null, toolName: perm.tool, danger: false, agent: s.agent, options: perm.options } satisfies AcpPermPayload,
      },
      ACP_PERM_TTL_MS,
      "cc",
    );
  }

  permClosed(host: string, reqId: string, reason: "answered" | "cancelled" | "ended"): void {
    const a = this.repo.findPendingCcByReq(reqId);
    if (!a || a.action !== ACTION_ACP_PERMISSION || (a.payload as AcpPermPayload).host !== host) return;
    // answered 는 보통 이미 결정된 카드(닫을 것 없음) — 다른 기기에서 답한 경우만 닫힌다
    this.approvals.close(a.id, "withdrawn", "terminal", reason === "ended" ? t("coreWork.ccWithdrawEnded") : t("coreWork.ccPermTerminal", { host }));
  }

  hostDown(_host: string): void {
    // 세션은 relay 에 그대로 산다(프로세스가 끊김을 견딘다) — hostConnected 로만 보인다. 승인 카드도 남긴다(relay 가 다시 붙으면 맞춘다)
  }

  // ── 웹 → relay(CcService 가 agent 칸을 보고 넘긴다) ──
  private target(host: string, sessionId: string): { ok: true; s: CcSession } | { ok: false; error: string } {
    const s = this.repo.getCcSession(host, sessionId);
    if (!s?.agent) return { ok: false, error: t("coreWork.ccSessionNotFound") };
    if (s.state === "ended") return { ok: false, error: t("coreWork.ccSessionEnded") };
    return { ok: true, s };
  }

  async sendPrompt(host: string, sessionId: string, text: string, actor: string, images: PromptImage[], files: number): Promise<Delivery> {
    const key = `${host}/${sessionId}`;
    const fail = (error: string): Delivery => {
      this.repo.audit(actor, "cc.prompt.failed", key, { text: cut(text, 500), agent: "acp", error });
      return { ok: false, error };
    };
    if (!text.trim() && images.length === 0) return fail(t("coreWork.ccNothingToSend"));
    if (files > 0) return fail(t("coreWork.ccAcpNoFiles"));
    const g = this.target(host, sessionId);
    if (!g.ok) return fail(g.error);
    const d = await this.hub.acpPrompt(host, sessionId, text, images);
    if (!d.ok) return fail(d.error);
    this.repo.audit(actor, "cc.prompt.sent", key, { title: g.s.name || g.s.title, agent: g.s.agent, text: cut(text, 2000), ...(images.length ? { images: images.length } : {}) });
    if (actor === "core") this.bus.publish("cc.managed", { host, sessionId, why: "prompt" });
    return d;
  }

  async interrupt(host: string, sessionId: string, actor: string): Promise<Delivery> {
    const g = this.target(host, sessionId);
    const d = g.ok ? await this.hub.acpCancel(host, sessionId) : g;
    this.repo.audit(actor, d.ok ? "cc.interrupt.sent" : "cc.interrupt.failed", `${host}/${sessionId}`, d.ok ? { agent: g.ok ? g.s.agent : null } : { error: d.error });
    return d;
  }

  async setModel(host: string, sessionId: string, modelId: string, actor: string): Promise<{ ok: true; model: string; changed: boolean } | { ok: false; error: string }> {
    const g = this.target(host, sessionId);
    if (!g.ok) return g;
    const m = g.s.acp?.models.find((x) => x.id === modelId);
    if (!m) return { ok: false, error: t("coreWork.ccAcpBadModel") };
    if (g.s.acp?.modelId === modelId) return { ok: true, model: m.name, changed: false };
    const d = await this.hub.acpSet(host, sessionId, { modelId });
    this.repo.audit(actor, d.ok ? "cc.model.set" : "cc.model.failed", `${host}/${sessionId}`, { agent: g.s.agent, model: modelId, ...(d.ok ? {} : { error: d.error }) });
    return d.ok ? { ok: true, model: m.name, changed: true } : d;
  }

  async setMode(host: string, sessionId: string, modeId: string, actor: string): Promise<{ ok: true; mode: string; changed: boolean } | { ok: false; error: string }> {
    const g = this.target(host, sessionId);
    if (!g.ok) return g;
    if (!g.s.acp?.modes.some((x) => x.id === modeId)) return { ok: false, error: t("coreWork.ccAcpBadMode") };
    if (g.s.acp.modeId === modeId) return { ok: true, mode: modeId, changed: false };
    const d = await this.hub.acpSet(host, sessionId, { modeId });
    this.repo.audit(actor, d.ok ? "cc.mode.set" : "cc.mode.failed", `${host}/${sessionId}`, { agent: g.s.agent, mode: modeId, ...(d.ok ? {} : { error: d.error }) });
    return d.ok ? { ok: true, mode: modeId, changed: true } : d;
  }

  async rename(host: string, sessionId: string, name: string, actor: string): Promise<Delivery> {
    const g = this.target(host, sessionId);
    const d = g.ok ? await this.hub.acpSet(host, sessionId, { name }) : g;
    this.repo.audit(actor, d.ok ? "cc.session.renamed" : "cc.session.rename_failed", `${host}/${sessionId}`, d.ok ? { from: g.ok ? g.s.name || g.s.title || null : null, to: name } : { name: cut(name, 100), error: d.error });
    return d;
  }

  closeCheck(host: string, sessionId: string): string | null {
    const s = this.repo.getCcSession(host, sessionId);
    if (!s?.agent) return t("coreWork.ccSessionNotFound");
    if (s.state === "ended") return t("coreWork.ccAlreadyEnded");
    if (s.state === "needs_attention") return t("coreWork.ccAcpCloseWaiting");
    return null;
  }

  async close(host: string, sessionId: string, actor: string): Promise<ExitReply> {
    const blocked = this.closeCheck(host, sessionId);
    const d: Delivery = blocked ? { ok: false, error: blocked } : await this.hub.acpClose(host, sessionId);
    this.repo.audit(actor, d.ok ? "cc.session.closed" : "cc.session.close_failed", `${host}/${sessionId}`, d.ok ? { agent: "acp" } : { error: d.error });
    if (!d.ok) return d;
    const s = this.repo.getCcSession(host, sessionId);
    const at = new Date().toISOString();
    if (s && s.state !== "ended") this.put({ ...s, state: "ended", stateAt: at, endedAt: at, updatedAt: at, ...(s.acp ? { acp: { ...s.acp, running: false, turnStartedAt: null, activity: null } } : {}) });
    return { ok: true, tabClosed: true };
  }

  /**
   * 대화 기록 한 쪽(Claude 는 relay 가 jsonl 을 읽고, ACP 는 core 가 쌓은 acp_items 에서).
   * start: 이 쪽 첫 칸의 차례(ord — 이전 쪽은 before=start), end: 이 세션의 마지막 바뀐 차례(rev — 바뀐 것은 after=end).
   * epoch: 칸 판(웹이 다르면 처음부터 다시 읽는다 — relay 가 세션을 되살려 칸을 새로 만듦).
   */
  transcript(host: string, sessionId: string, opts: { before?: number; after?: number; limit: number }): TranscriptReply & { page?: TranscriptPage & { epoch?: string | null } } {
    const s = this.repo.getCcSession(host, sessionId);
    if (!s?.agent) return { ok: false, error: t("coreWork.ccSessionNotFound") };
    const rows = this.repo.acpItems(host, sessionId, opts);
    const items: TranscriptItem[] = [];
    for (const r of rows) {
      try {
        items.push(JSON.parse(r.data) as TranscriptItem);
      } catch {
        // 깨진 줄은 건너뛴다
      }
    }
    const stat = this.repo.acpItemsStat(host, sessionId);
    const start = opts.after !== undefined ? 0 : (rows[0]?.ord ?? 0);
    return { ok: true, page: { items, start, end: stat.maxRev, epoch: s.acp?.epoch ?? null } };
  }
}
