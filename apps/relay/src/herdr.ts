// herdr 소켓 API 클라이언트 (줄 단위 JSON, protocol 17 에서 확인).
//   요청 연결: {id, method, params} → {id, result} | {id, error}
//   구독 연결: events.subscribe 후 {event, data} 가 계속 온다.
// pane_updated 는 탭 제목의 진행 표시가 돌 때마다 와서 아주 잦다 → 바뀐 것만 넘긴다.
//
// 워크스페이스 이름(2026-10-22, herdr 0.7.5·protocol 17 `herdr api schema --json` 과 실제 응답으로 확인):
//   workspace.list → {workspaces:[{workspace_id, label, …}]}, agent.list·pane_updated 의 pane 에 workspace_id.
//   이름 바뀜은 이벤트 workspace_renamed {workspace_id, label} 로 온다(구독 workspace.renamed). 그런데 구독을 시작하면
//   herdr 가 지난 workspace_created 를 몇 개 다시 보내고, 그 label 이 지금 목록과 달랐다(2026-10-22 실측, 4번 중 3번) —
//   그래서 workspace_* 이벤트의 값은 믿지 않고 "다시 읽으라"는 신호로만 쓴다(relay 가 workspace.list 를 새로 읽어 다시 보냄).
//   이벤트를 놓쳐도 1분마다 보내는 스냅숏이 workspace.list 를 다시 읽는다.
import { realpathSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { AGENT_ID_PATTERN, cleanHerdrTitle, HerdrStatus, type AgentPane, type HerdrPane } from "@otto/shared";
import { t as tr } from "./i18n.ts";

interface RawAgent {
  agent?: string | null;
  agent_session?: { value?: string } | null;
  agent_status?: string;
  cwd?: string | null;
  pane_id?: string;
  tab_id?: string | null;
  terminal_title_stripped?: string | null;
  terminal_title?: string | null;
  workspace_id?: string | null;
}

interface RawWorkspace {
  workspace_id?: string;
  label?: string | null;
  number?: number;
  /** git 저장소에서 연 워크스페이스면 그 작업 폴더(herdr 0.7.5) */
  worktree?: { checkout_path?: string | null } | null;
}

/** HerdrPane.workspace 최대 길이(shared 스키마와 같게) */
const MAX_WORKSPACE = 100;

/** 워크스페이스 이름 정리: 앞뒤 공백을 떼고, 빈 글이면 없음, 100자 넘으면 자른다 */
export function cleanWorkspaceLabel(label: unknown): string | undefined {
  if (typeof label !== "string") return undefined;
  const t = label.trim();
  return t ? t.slice(0, MAX_WORKSPACE).trim() : undefined;
}

/** workspace.list 결과 → workspace_id 별 이름 */
export function workspaceLabels(r: { workspaces?: RawWorkspace[] } | null | undefined): Map<string, string> {
  const m = new Map<string, string>();
  for (const w of r?.workspaces ?? []) {
    const label = cleanWorkspaceLabel(w.label);
    if (w.workspace_id && label) m.set(w.workspace_id, label);
  }
  return m;
}

/** 구독할 워크스페이스 이벤트(값은 쓰지 않고 다시 읽는 신호로만) */
const WORKSPACE_SUBS = ["workspace.created", "workspace.updated", "workspace.renamed", "workspace.closed"] as const;
const WORKSPACE_EVENTS = new Set(["workspace_created", "workspace_updated", "workspace_renamed", "workspace_closed"]);

/** 경로 끝의 / 를 뗀다(/ 자체는 그대로) */
const trimSlash = (p: string) => (p.length > 1 ? p.replace(/\/+$/, "") : p);

/**
 * 새 세션을 넣을 워크스페이스(2026-10-27 — 전에는 지정하지 않아 herdr 가 그때 보던 워크스페이스에 넣었다).
 * 1) 작업 폴더(worktree.checkout_path)가 그 폴더인 곳 2) 이름이 폴더 이름과 같은 곳(대소문자 무시)
 * 3) 작업 폴더가 그 폴더의 위 폴더인 곳(가장 깊은 것). 없으면 null(새 워크스페이스를 연다). 같은 조건이 여럿이면 번호가 앞인 것.
 * realpath: 작업 폴더 경로를 실제 경로로(바로가기 등). dir 은 이미 실제 경로.
 */
export function pickWorkspace(dir: string, workspaces: RawWorkspace[], realpath: (p: string) => string = (p) => p): string | null {
  const target = trimSlash(dir);
  const base = path.basename(target).toLowerCase();
  const ws = workspaces
    .filter((w): w is RawWorkspace & { workspace_id: string } => !!w.workspace_id)
    .sort((a, b) => (a.number ?? Number.MAX_SAFE_INTEGER) - (b.number ?? Number.MAX_SAFE_INTEGER));
  const checkout = (w: RawWorkspace) => {
    const c = w.worktree?.checkout_path;
    return c ? trimSlash(realpath(c)) : null;
  };
  const exact = ws.find((w) => checkout(w) === target);
  if (exact) return exact.workspace_id;
  const named = ws.find((w) => cleanWorkspaceLabel(w.label)?.toLowerCase() === base);
  if (named) return named.workspace_id;
  let best: { id: string; len: number } | null = null;
  for (const w of ws) {
    const c = checkout(w);
    if (c && c !== "/" && target.startsWith(`${c}/`) && (!best || c.length > best.len)) best = { id: w.workspace_id, len: c.length };
  }
  return best?.id ?? null;
}

/**
 * hook 이 실어 온 pane 을 지금 pane 으로(2026-10-27). Claude Code 의 HERDR_PANE_ID 는 뜰 때 정해져,
 * herdr 에서 창을 다른 워크스페이스로 옮기면(pane.move — pane ID 가 바뀜) 옛 pane 을 계속 싣는다.
 * 그 pane 이 herdr 에 없고 같은 세션이 다른 pane 에 있으면 그 pane. 그 밖엔 hook 값 그대로
 * (pane 이 살아 있으면 hook 을 믿는다 — /clear 직후 herdr 가 옛 세션 ID 를 보내는 때 등).
 */
export function currentPane(panes: Iterable<HerdrPane>, sessionId: string, hookPane: string | null): string | null {
  if (!hookPane || !sessionId) return hookPane;
  let moved: string | null = null;
  for (const p of panes) {
    if (p.pane === hookPane) return hookPane;
    if (p.sessionId === sessionId) moved ??= p.pane;
  }
  return moved ?? hookPane;
}

/** herdr 의 agent/pane 정보 → HerdrPane. Claude Code 가 아니면 null. labels: workspace_id 별 워크스페이스 이름 */
export function toPane(a: RawAgent, labels?: ReadonlyMap<string, string>): HerdrPane | null {
  if (a.agent !== "claude" || !a.pane_id) return null;
  const status = HerdrStatus.safeParse(a.agent_status);
  const workspace = a.workspace_id ? labels?.get(a.workspace_id) : undefined;
  return {
    pane: a.pane_id,
    tabId: a.tab_id ?? null,
    sessionId: a.agent_session?.value || null,
    status: status.success ? status.data : "unknown",
    cwd: a.cwd ?? null,
    title: cleanHerdrTitle(a.terminal_title_stripped ?? a.terminal_title ?? ""),
    ...(workspace ? { workspace } : {}),
  };
}

/**
 * herdr 의 agent/pane 정보 → Claude 가 아닌 에이전트 칸(O-55). Claude 칸·셸만 있는 칸·이름 모양이 이상한 칸은 null.
 * Claude 칸은 toPane 이 맡는다 — 둘이 같은 칸을 동시에 내지 않는다.
 */
export function toAgentPane(a: RawAgent, labels?: ReadonlyMap<string, string>): AgentPane | null {
  if (!a.agent || a.agent === "claude" || !a.pane_id || !AGENT_ID_PATTERN.test(a.agent)) return null;
  const status = HerdrStatus.safeParse(a.agent_status);
  const workspace = a.workspace_id ? labels?.get(a.workspace_id) : undefined;
  return {
    pane: a.pane_id,
    tabId: a.tab_id ?? null,
    agent: a.agent,
    status: status.success ? status.data : "unknown",
    cwd: a.cwd ?? null,
    title: cleanHerdrTitle(a.terminal_title_stripped ?? a.terminal_title ?? "").slice(0, 300),
    ...(workspace ? { workspace } : {}),
  };
}

export class HerdrError extends Error {}

/** pane.get 에서 필요한 것: 그 pane 의 agent(없으면 null — 셸만 있음)·상태·탭·작업공간 */
export interface PaneInfo {
  agent: string | null;
  status: HerdrStatus;
  tabId: string | null;
  workspaceId: string | null;
}

/**
 * workspaces: 워크스페이스가 생기거나 바뀌거나 닫힘 — 목록을 다시 읽어 보내면 된다.
 * agent: Claude 가 아닌 에이전트 칸(O-55) / plain: 에이전트가 없는 칸(에이전트가 끝났을 수 있음). 둘은 Claude 칸 소식(pane)과 따로 온다.
 */
export type HerdrUpdate = { kind: "pane"; pane: HerdrPane } | { kind: "closed"; pane: string } | { kind: "workspaces" } | { kind: "agent"; pane: AgentPane } | { kind: "plain"; pane: string };

export class HerdrClient {
  private readonly socketPath: string;
  private seq = 0;
  /** 마지막으로 읽은 워크스페이스 이름(workspace_id 별). pane_updated 에 붙인다. */
  private labels = new Map<string, string>();
  /** herdr 가 워크스페이스 이벤트 구독을 거절하면(옛 herdr) 빼고 구독한다 */
  private workspaceSubs = true;

  constructor(socketPath: string) {
    this.socketPath = socketPath;
  }

  /** 요청 하나 = 연결 하나(짧게 열고 닫는다) */
  request<T>(method: string, params: unknown, timeoutMs = 10_000): Promise<T> {
    const id = `otto-relay:${++this.seq}`;
    return new Promise((resolve, reject) => {
      const s = net.connect(this.socketPath);
      let buf = "";
      const timer = setTimeout(() => {
        s.destroy();
        reject(new HerdrError(tr("relay.herdrNoReply", { method })));
      }, timeoutMs);
      s.on("connect", () => s.write(`${JSON.stringify({ id, method, params })}\n`));
      s.on("data", (d) => {
        buf += d.toString("utf8");
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i);
          buf = buf.slice(i + 1);
          let msg: { id?: string; result?: T; error?: { code: string; message: string } };
          try {
            msg = JSON.parse(line);
          } catch {
            continue;
          }
          if (msg.id !== id) continue;
          clearTimeout(timer);
          s.end();
          if (msg.error) reject(new HerdrError(`${msg.error.code}: ${msg.error.message}`));
          else resolve(msg.result as T);
        }
      });
      s.on("error", (e) => {
        clearTimeout(timer);
        reject(new HerdrError(tr("relay.herdrConnectFailed", { error: e.message })));
      });
    });
  }

  /** Claude Code pane 목록. 워크스페이스 이름도 새로 읽어 붙인다(못 읽으면 전에 읽은 이름). */
  async list(): Promise<HerdrPane[]> {
    return (await this.listAll()).claude;
  }

  /** agent.list 한 번으로 Claude 칸과 다른 에이전트 칸(O-55)을 함께 */
  async listAll(): Promise<{ claude: HerdrPane[]; agents: AgentPane[] }> {
    const [r] = await Promise.all([this.request<{ agents?: RawAgent[] }>("agent.list", {}), this.refreshLabels()]);
    const raw = r.agents ?? [];
    return {
      claude: raw.map((a) => toPane(a, this.labels)).filter((p): p is HerdrPane => p !== null),
      agents: raw.map((a) => toAgentPane(a, this.labels)).filter((p): p is AgentPane => p !== null),
    };
  }

  /** workspace.list 를 다시 읽는다. 실패하면 전에 읽은 이름을 그대로 둔다. */
  async refreshLabels(): Promise<void> {
    try {
      this.labels = workspaceLabels(await this.request<{ workspaces?: RawWorkspace[] }>("workspace.list", {}));
    } catch {
      // 이름만 빠지거나 옛 이름으로 남을 뿐 — pane 목록은 그대로 보낸다
    }
  }

  async prompt(pane: string, text: string): Promise<void> {
    await this.request("agent.prompt", { target: pane, text });
  }

  /** 입력칸에 글자 그대로 넣는다(Enter 없음) */
  async sendText(pane: string, text: string): Promise<void> {
    await this.request("pane.send_text", { pane_id: pane, text });
  }

  async sendKeys(pane: string, keys: string[]): Promise<void> {
    await this.request("pane.send_keys", { pane_id: pane, keys });
  }

  /**
   * 그 폴더의 워크스페이스(pickWorkspace)에 새 탭(그 폴더에서 셸)을 연다. 맞는 워크스페이스가 없으면 새 워크스페이스를 연다
   * (newWorkspace — 띄우다 실패하면 그 워크스페이스를 닫는다). herdr 화면은 옮기지 않는다(focus: false).
   */
  async createTab(cwd: string, label: string): Promise<{ tabId: string; pane: string; newWorkspace?: string }> {
    type Created = { root_pane?: { pane_id?: string; tab_id?: string; workspace_id?: string }; tab?: { tab_id?: string }; workspace?: { workspace_id?: string } };
    const list = await this.request<{ workspaces?: RawWorkspace[] }>("workspace.list", {});
    const realpath = (p: string) => {
      try {
        return realpathSync(p);
      } catch {
        return p;
      }
    };
    const workspaceId = pickWorkspace(cwd, list.workspaces ?? [], realpath);
    const r = workspaceId
      ? await this.request<Created>("tab.create", { workspace_id: workspaceId, cwd, label, focus: false })
      : await this.request<Created>("workspace.create", { cwd, label, focus: false });
    const pane = r.root_pane?.pane_id;
    const tabId = r.tab?.tab_id ?? r.root_pane?.tab_id;
    if (!pane || !tabId) throw new HerdrError(tr("relay.herdrNoTabInfo"));
    const created = workspaceId ? undefined : (r.workspace?.workspace_id ?? r.root_pane?.workspace_id);
    return { tabId, pane, ...(created ? { newWorkspace: created } : {}) };
  }

  /** 워크스페이스를 닫는다(안의 프로세스도 끝남 — 막 열어 띄우다 실패한 것에만) */
  async closeWorkspace(workspaceId: string): Promise<void> {
    await this.request("workspace.close", { workspace_id: workspaceId });
  }

  /** 저장소에 새 브랜치 worktree 를 만들고 그 폴더에서 새 작업공간을 연다(화면은 옮기지 않음). 작업공간·첫 pane */
  async createWorktree(repo: string, branch: string, base: string | undefined, path: string, label: string): Promise<{ workspace: string; pane: string }> {
    const r = await this.request<{ root_pane?: { pane_id?: string; workspace_id?: string }; workspace?: { workspace_id?: string } }>("worktree.create", {
      cwd: repo,
      branch,
      ...(base ? { base } : {}),
      path,
      label,
      focus: false,
    });
    const pane = r.root_pane?.pane_id;
    const workspace = r.workspace?.workspace_id ?? r.root_pane?.workspace_id;
    if (!pane || !workspace) throw new HerdrError(tr("relay.herdrNoWorktreeInfo"));
    return { workspace, pane };
  }

  /** worktree 작업 폴더와 그 작업공간을 치운다(브랜치는 남는다) */
  async removeWorktree(workspace: string): Promise<void> {
    await this.request("worktree.remove", { workspace_id: workspace, force: true });
  }

  /** 그 pane(셸 프롬프트 상태)에서 Claude Code 를 띄운다 */
  async startClaude(pane: string, name: string, args?: string[]): Promise<void> {
    await this.request("agent.start", { name, kind: "claude", pane_id: pane, timeout_ms: 30_000, ...(args?.length ? { args } : {}) }, 40_000);
  }

  /** 그 pane(셸 프롬프트 상태)에서 Claude 가 아닌 에이전트를 띄운다(O-55). herdr 는 준비될 때까지 기다렸다가 돌아온다 */
  async startAgent(pane: string, name: string, kind: string): Promise<void> {
    await this.request("agent.start", { name, kind, pane_id: pane, timeout_ms: 30_000 }, 40_000);
  }

  /** 칸 하나를 닫는다(안의 프로세스도 끝남 — O-55 다른 에이전트 칸 닫기에만) */
  async closePane(pane: string): Promise<void> {
    await this.request("pane.close", { pane_id: pane });
  }

  /**
   * 그 칸의 에이전트 상태(O-55). agent.start 는 바로(launch_pending) 돌아오고 에이전트를 알아보는 데 조금 걸린다
   * (2026-12-15 실측: agy 를 띄우고 0.5초 뒤 pane.get 의 agent 가 아직 null, 조금 뒤 agent "agy" · interactive_ready · blocked).
   */
  async agentState(pane: string): Promise<{ agent: string | null; ready: boolean; status: string }> {
    const r = await this.request<{ agent?: { agent?: string | null; launch_pending?: boolean; interactive_ready?: boolean; agent_status?: string } }>("agent.get", { target: pane });
    const a = r.agent;
    return { agent: a?.agent ?? null, ready: a?.launch_pending !== true && a?.interactive_ready === true, status: a?.agent_status ?? "unknown" };
  }

  async agentReady(pane: string): Promise<boolean> {
    const r = await this.request<{ agent?: { agent?: string | null; launch_pending?: boolean; interactive_ready?: boolean } }>("agent.get", { target: pane });
    const a = r.agent;
    return a?.agent === "claude" && a.launch_pending !== true && a.interactive_ready === true;
  }

  async closeTab(tabId: string): Promise<void> {
    await this.request("tab.close", { tab_id: tabId });
  }

  /** pane 의 agent·상태·탭·작업공간. 없는 pane 이면 null */
  async paneInfo(pane: string): Promise<PaneInfo | null> {
    try {
      const r = await this.request<{ pane?: RawAgent & { workspace_id?: string | null } }>("pane.get", { pane_id: pane });
      const p = r.pane;
      if (!p) return null;
      const status = HerdrStatus.safeParse(p.agent_status);
      return { agent: p.agent ?? null, status: status.success ? status.data : "unknown", tabId: p.tab_id ?? null, workspaceId: p.workspace_id ?? null };
    } catch (e) {
      if (e instanceof HerdrError && /^pane_not_found\b/.test(e.message)) return null;
      throw e;
    }
  }

  /** pane 의 셸과 지금 앞에서 도는 프로세스들 */
  async paneProcesses(pane: string): Promise<{ shellPid: number | null; foreground: number[] }> {
    const r = await this.request<{ process_info?: { shell_pid?: number | null; foreground_processes?: { pid?: number }[] } }>("pane.process_info", { pane_id: pane });
    const info = r.process_info;
    return { shellPid: info?.shell_pid ?? null, foreground: (info?.foreground_processes ?? []).map((x) => x.pid).filter((x): x is number => typeof x === "number") };
  }

  /** 탭 안 pane 수 */
  /** 탭의 지금 이름과 pane 수(11-18 탭 이름 맞추기 — tab-names.ts) */
  async tabInfo(tabId: string): Promise<{ label: string; paneCount: number }> {
    const r = await this.request<{ tab?: { label?: string; pane_count?: number } }>("tab.get", { tab_id: tabId });
    return { label: r.tab?.label ?? "", paneCount: r.tab?.pane_count ?? 0 };
  }

  async renameTab(tabId: string, label: string): Promise<void> {
    await this.request("tab.rename", { tab_id: tabId, label });
  }

  async tabPaneCount(tabId: string): Promise<number> {
    const r = await this.request<{ tab?: { pane_count?: number } }>("tab.get", { tab_id: tabId });
    return r.tab?.pane_count ?? 0;
  }

  /** 작업공간 안 탭 수 */
  async workspaceTabCount(workspaceId: string): Promise<number> {
    const r = await this.request<{ workspace?: { tab_count?: number } }>("workspace.get", { workspace_id: workspaceId });
    return r.workspace?.tab_count ?? 0;
  }

  /** 지금 화면에 보이는 글(읽기만) */
  async readVisible(pane: string): Promise<string> {
    const r = await this.request<{ read?: { text?: string } }>("pane.read", { pane_id: pane, source: "visible" });
    return r.read?.text ?? "";
  }

  /**
   * 지금 화면을 ANSI(색·흐림)째 읽는다 — 진행 표시·추천 문구 해석용(live.ts). 결과를 밖으로 보내지 않는다.
   * herdr protocol 17: PaneReadParams.format text|ansi, strip_ansi 기본 true(ansi 에선 바이트 수가 같았다 — A-메모 2절)라 false 를 적는다.
   */
  async readVisibleAnsi(pane: string): Promise<string> {
    const r = await this.request<{ read?: { text?: string } }>("pane.read", { pane_id: pane, source: "visible", format: "ansi", strip_ansi: false }, 5000);
    return r.read?.text ?? "";
  }

  /**
   * 최근 줄(화면 위로 지나간 줄 포함, 글만)을 읽는다 — 질문·권한 창 위 답 글 풀기용(live.ts, 2026-10-30). 결과를 밖으로 보내지 않는다.
   * herdr protocol 17: PaneReadParams.source recent, lines.
   */
  async readRecentText(pane: string, lines: number): Promise<string> {
    const r = await this.request<{ read?: { text?: string } }>("pane.read", { pane_id: pane, source: "recent", lines }, 5000);
    return r.read?.text ?? "";
  }

  /**
   * 상태 구독. 끊기면 retryMs 뒤 다시 붙고, 붙을 때마다 onConnected 를 부른다(그때 목록을 다시 보내면 된다).
   * 돌려주는 함수로 멈춘다.
   */
  subscribe(handlers: { onUpdate(u: HerdrUpdate): void; onConnected(): void; onDisconnected(err: string): void }, retryMs = 5000): () => void {
    let stopped = false;
    let sock: net.Socket | undefined;
    let retry: NodeJS.Timeout | undefined;
    // pane 별 마지막으로 넘긴 값 — 같은 값이면 넘기지 않는다
    const last = new Map<string, string>();

    const connect = () => {
      if (stopped) return;
      let buf = "";
      let started = false;
      const s = net.connect(this.socketPath);
      sock = s;
      s.on("connect", () => {
        s.write(
          `${JSON.stringify({
            id: "otto-relay:sub",
            method: "events.subscribe",
            params: {
              subscriptions: [
                { type: "pane.updated" },
                { type: "pane.closed" },
                { type: "pane.exited" },
                ...(this.workspaceSubs ? WORKSPACE_SUBS.map((type) => ({ type })) : []),
              ],
            },
          })}\n`,
        );
      });
      s.on("data", (d) => {
        buf += d.toString("utf8");
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i);
          buf = buf.slice(i + 1);
          let msg: { id?: string; result?: unknown; error?: { message: string }; event?: string; data?: Record<string, unknown> };
          try {
            msg = JSON.parse(line);
          } catch {
            continue;
          }
          if (msg.id === "otto-relay:sub") {
            if (msg.error) {
              // 워크스페이스 이벤트를 모르는 herdr 면 다음 연결부터 빼고 구독(이름은 1분마다 스냅숏으로 맞춘다)
              this.workspaceSubs = false;
              s.destroy(new Error(msg.error.message));
              return;
            }
            started = true;
            last.clear();
            handlers.onConnected();
            continue;
          }
          if (!started || !msg.data) continue;
          if (msg.event === "pane_updated") {
            const raw = (msg.data.pane ?? {}) as RawAgent;
            const p = toPane(raw, this.labels);
            if (!p) {
              // Claude 가 아닌 칸(O-55): 에이전트 칸이면 agent, 에이전트가 없으면 plain(끝났을 수 있음). 같은 값이면 넘기지 않는다
              const ap = toAgentPane(raw, this.labels);
              const id = ap?.pane ?? (typeof raw.pane_id === "string" && !raw.agent ? raw.pane_id : null);
              if (!id) continue;
              const sig = ap ? JSON.stringify(ap) : "plain";
              if (last.get(id) === sig) continue;
              last.set(id, sig);
              handlers.onUpdate(ap ? { kind: "agent", pane: ap } : { kind: "plain", pane: id });
              continue;
            }
            const sig = JSON.stringify(p);
            if (last.get(p.pane) === sig) continue;
            last.set(p.pane, sig);
            handlers.onUpdate({ kind: "pane", pane: p });
          } else if ((msg.event === "pane_closed" || msg.event === "pane_exited") && typeof msg.data.pane_id === "string") {
            last.delete(msg.data.pane_id);
            handlers.onUpdate({ kind: "closed", pane: msg.data.pane_id });
          } else if (msg.event && WORKSPACE_EVENTS.has(msg.event)) {
            handlers.onUpdate({ kind: "workspaces" });
          }
        }
      });
      const onEnd = (err?: Error) => {
        if (sock !== s) return;
        sock = undefined;
        handlers.onDisconnected(err?.message ?? "연결 끊김"); // i18n-ignore — 로그로만 쓰임(main.ts)
        if (!stopped) retry = setTimeout(connect, retryMs);
      };
      s.on("error", (e) => onEnd(e));
      s.on("close", () => onEnd());
    };
    connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      sock?.destroy();
    };
  }
}
