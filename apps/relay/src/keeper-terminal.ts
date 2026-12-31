// 지킴이 칸을 herdr 칸과 같은 모양(terminal.ts)으로 다룬다(O-120).
//   - 칸의 Claude 는 앞 프로세스로 안다(pane-claude.ts). 상태는 Claude Code 가 적는 파일(session-states.ts)이고, 화면 글자로 짐작하지 않는다.
//   - 치기(prompt·sendText·sendKeys)는 그때마다 앞 프로세스를 다시 본다. 셸만 남았으면 아무것도 치지 않는다. 셸에 치는 길은 runInShell 하나다.
//   - 다시 열 명령(resume)은 세션 ID 나 권한 모드가 바뀔 때마다 고쳐 적고, 사용자가 끝낸 세션이면 비운다.
import { agentOfCommand, AGENTS, agentSpec, TermMachine, TermTask, cleanHerdrTitle, isAgentId, modeOfScreen, resumeCommand, type AgentPane, type CliState, type HerdrPane, type HerdrStatus, type PermissionMode, type TermInfo } from "@otto/shared";
import { paneOf, type KeeperEvent, type KeeperMeta, type KeeperProcs, type KeeperSession } from "@otto/shared/keeper";
import { KeeperError, type KeeperClient } from "./keeper-client.ts";
import { shellSplit, shellWords } from "./claude-args.ts";
import type { CliSignals } from "./cli-signals/index.ts";
import { claudeAmong, PaneRefused } from "./pane-claude.ts";
import { freshModel, modelFor, type ModelNow, type StatusModel } from "./session-model.ts";
import type { ClaudeProcess, SessionStates } from "./session-states.ts";
import type { OpenAgent, PaneInfo, PaneTerminal, TerminalHandlers } from "./terminal.ts";
import { t as tr } from "./i18n.ts";

export const PANE_COLS = 120;
export const PANE_ROWS = 40;
/** Claude 칸은 좁은 화면이 붙어도 이 아래로 줄이지 않는다(화면 풀이가 이 폭부터 맞다) */
export const CLAUDE_MIN_COLS = 80;
const POLL_MS = 5_000;
const LOGIN_KEEP_MS = 60_000;
/** Claude 가 사라지고 셸만 이만큼 남아 있으면 사용자가 끝낸 것 — 컴퓨터가 꺼지는 중이면 그 전에 relay 도 끝난다 */
export const ENDED_AFTER_MS = 20_000;

/** resume 에 싣는 권한 모드(--permission-mode 값). 권한을 건너뛰는 모드는 저절로 되살리지 않는다 */
const MODE_ARG: Partial<Record<PermissionMode, string>> = { auto: "auto", default: "manual", acceptEdits: "acceptEdits", plan: "plan" };

/** args 에서 모델·effort 를 뺀다(지금 값과 겹치지 않게). 읽지 못하는 모양이면 null */
function withoutModel(args: string): string | null {
  const w = shellSplit(args);
  if (!w) return null;
  const keep: string[] = [];
  for (let i = 0; i < w.length; i++) {
    if (w[i] === "--model" || w[i] === "--effort") i++;
    else if (!/^--(model|effort)=/.test(w[i]!)) keep.push(w[i]!);
  }
  return shellWords(keep);
}

/**
 * args: 그 세션을 처음 띄울 때 준 인자(셸에 칠 모양 — 옮겨 온 세션만, move-session.ts)
 * now: 지금 모델·effort. 없으면 싣지 않는다 — Claude Code 가 마지막 답의 모델로 연다
 */
export const resumeLine = (command: string, sessionId: string, mode: string | null, args: string | null = null, now: ModelNow | null = null): string => {
  const rest = now && args ? withoutModel(args) : args;
  const set = now && !(args && rest === null) ? shellWords(["--model", now.model, ...(now.effort ? ["--effort", now.effort] : [])]) : null;
  const arg = mode ? MODE_ARG[mode as PermissionMode] : undefined;
  return `${command} --resume ${sessionId}${arg ? ` --permission-mode ${arg}` : ""}${set ? ` ${set}` : ""}${(set ? rest : args) ? ` ${set ? rest : args}` : ""}`;
};

/** 띄우거나 이어 열 때 늘 붙이는 인자. agy: 여러 터미널이 한 서버를 나눠 쓰면 hook 이 남의 칸 이름을 싣는다(cli-signals/agy.ts) */
const FLAGS: Partial<Record<string, string>> = { agy: "--no-server" };
const withFlags = (agent: string, command: string) => (FLAGS[agent] ? `${command} ${FLAGS[agent]}` : command);

/** 지금 모델을 아는 길(session-model.ts) */
export interface ModelSource {
  status(sessionId: string): StatusModel | null;
  given(pid: number): Promise<string | null>;
}

/** CLI 가 스스로 알린 상태(cli-signals) */
export type SignalSource = Pick<CliSignals, "get" | "forget">;
const SIGNAL_STATUS: Record<CliState, HerdrStatus> = { working: "working", waiting: "blocked", idle: "idle", done: "done", error: "idle" };

interface Row {
  claude: ClaudeProcess | null;
  procs: KeeperProcs | null;
  /** 이 relay 가 도는 동안 여기서 CLI 를 본 적이 있다 */
  sawAgent: boolean;
  /** 셸만 남은 것을 처음 본 때 */
  bareSince: number | null;
  busy: Promise<void> | null;
  again: boolean;
  /** 프로세스를 마지막으로 읽기 시작한 때 */
  readAt: number;
  /** 이 프로세스에서 확인한 모델. seen: 그때의 상태줄 값(바뀌었는지 본다) */
  model: { pid: number; seen: string; now: ModelNow } | null;
  /** 띄울 때 준 --model(프로세스마다 한 번 읽는다) */
  given: { pid: number; model: string | null } | null;
  looking: boolean;
  /** 화면의 권한 모드를 마지막으로 읽기 시작한 때 */
  modeRead: { pid: number; at: number } | null;
  modeReading: boolean;
  /** 화면이 적어 둔 것보다 넓은 모드를 처음 보인 때 */
  wider: { mode: PermissionMode; at: number } | null;
}

/** 화면에서 따라 적는 모드와 그 넓이. 권한 건너뜀·묻지 않음은 hook 이 알린다 */
const WIDTH: Partial<Record<string, number>> = { plan: 0, default: 1, acceptEdits: 2, auto: 3, bypassPermissions: 4 };
/** 넓어진 모드는 이만큼 지나 다시 읽어도 그대로일 때 적는다(Shift+Tab 으로 지나가는 중일 수 있다) */
const WIDEN_AFTER_MS = 3_000;

/** 아무 낌새가 없어도 이만큼마다 한 번은 프로세스를 새로 읽는다 */
const FULL_READ_MS = 60_000;

const str = (m: KeeperMeta, k: string): string | null => (typeof m[k] === "string" ? (m[k] as string) : null);

const metaModel = (m: KeeperMeta): ModelNow | null => {
  const model = str(m, "model");
  return model ? { model, effort: str(m, "effort") } : null;
};
/** 기록에 적을 모델. 모르면 앞 대화의 것이 남아 있을 때만 비운다 */
const modelMeta = (m: KeeperMeta, now: ModelNow | null): KeeperMeta => (now ? { model: now.model, effort: now.effort } : m.model ? { model: null, effort: null } : {});

/** 상태 파일은 없지만 앞에서 claude 가 돈다: 신뢰 질문이 떠 있거나, 끝나는 중이다(파일을 먼저 지우고 조금 뒤에 끝난다) */
const claudeName = (r: Row | undefined): "claude" | null => (r?.procs?.foreground.some((p) => p.pid !== r.procs!.shellPid && /(^|\/)claude$/.test(p.name)) ? "claude" : null);

export class KeeperTerminal implements PaneTerminal {
  private readonly client: KeeperClient;
  private readonly states: Pick<SessionStates, "process" | "get" | "scan">;
  private readonly log: (m: string) => void;
  private readonly now: () => number;
  private readonly signals: SignalSource | undefined;
  private readonly models: ModelSource | undefined;
  /** Claude 를 띄우는 명령(OTTO_CLAUDE_COMMAND — 시험·다른 자리의 실행 파일) */
  readonly claudeCommand: string;
  private readonly rows = new Map<string, Row>();
  private readonly modes = new Map<string, string>();
  private readonly watchers = new Set<TerminalHandlers>();
  private readonly changed = new Set<() => void>();
  private readonly taskEnds = new Set<() => void>();
  private readonly dropping = new Set<string>();
  private readonly sigs = new Map<string, string>();

  constructor(client: KeeperClient, states: Pick<SessionStates, "process" | "get" | "scan">, o: { signals?: SignalSource | undefined; models?: ModelSource | undefined; log?: (m: string) => void; now?: () => number; claudeCommand?: string | undefined } = {}) {
    this.client = client;
    this.states = states;
    this.log = o.log ?? (() => {});
    this.now = o.now ?? Date.now;
    this.signals = o.signals;
    this.models = o.models;
    this.claudeCommand = o.claudeCommand || "claude";
  }

  get available(): boolean {
    return this.client.available;
  }

  // ── 짝짓기 ──

  private row(id: string): Row {
    let r = this.rows.get(id);
    if (!r) this.rows.set(id, (r = { claude: null, procs: null, sawAgent: false, bareSince: null, busy: null, again: false, readAt: 0, model: null, given: null, looking: false, modeRead: null, modeReading: false, wider: null }));
    return r;
  }

  /** 앞 프로세스를 다시 읽는다. 겹쳐 부르면 하나로 모으되, 부른 뒤의 것을 꼭 한 번 읽는다 */
  private refresh(id: string): Promise<void> {
    const r = this.row(id);
    if (r.busy) {
      r.again = true;
      return r.busy;
    }
    r.busy = (async () => {
      do {
        r.again = false;
        await this.read(id, r).catch(() => {}); // 못 읽으면 마지막으로 안 것
      } while (r.again);
    })().finally(() => {
      r.busy = null;
      this.notify(id);
    });
    return r.busy;
  }

  /**
   * 바뀌었을 만할 때만 프로세스를 다시 읽는다. ps 한 번이 CPU 0.2초라(프로세스 800개, 2026-12-30 실측) 세션마다 5초에 한 번이면 세션 열 개에 CPU 40% 를 쓴다.
   * 그대로인 것: 알던 Claude 가 아직 살아 있다(상태 파일로 안다) · 읽은 뒤로 글이 나오지 않은 셸. 치기 직전에는 늘 새로 읽는다(claudeIn).
   */
  private glance(id: string): void {
    const s = this.client.get(id);
    if (!s || s.exited) return;
    const r = this.row(id);
    if (r.procs && !r.busy && this.now() - r.readAt < FULL_READ_MS) {
      const c = claudeAmong(r.procs.foreground.map((x) => x.pid), this.states);
      if (c || (!r.claude && !s.busy && (s.lastOutputAt ?? 0) < r.readAt)) {
        r.claude = c;
        this.keepResume(id, r);
        return this.notify(id);
      }
    }
    void this.refresh(id);
  }

  /** 앞에서 도는 것이 셸뿐인가. 빈 목록은 모르는 것이고, argv 로 띄운 것은 첫 프로세스가 셸이 아니라 그 프로그램이다 */
  private bare(id: string, p: KeeperProcs): boolean {
    return !this.client.get(id)?.argv && p.foreground.length > 0 && p.foreground.every((x) => x.pid === p.shellPid);
  }

  private async read(id: string, r: Row): Promise<KeeperProcs> {
    const at = this.now();
    const p = await this.client.call("procs", { session: id });
    r.readAt = at;
    r.procs = p;
    const pids = p.foreground.map((x) => x.pid);
    let c = claudeAmong(pids, this.states);
    if (!c && pids.some((pid) => pid !== p.shellPid)) {
      this.states.scan();
      c = claudeAmong(pids, this.states);
    }
    r.claude = c;
    if (c) {
      r.bareSince = null;
    } else if (this.bare(id, p)) {
      r.bareSince ??= this.now();
      // 다음에 띄운 것이 앞 프로그램의 상태를 물려받지 않게
      this.signals?.forget(paneOf(id));
    } else r.bareSince = null;
    this.keepResume(id, r);
    return p;
  }

  private keepResume(id: string, r: Row): void {
    const s = this.client.get(id);
    if (!s || s.exited) return;
    const agent = this.agentOf(s, r);
    if (agent) r.sawAgent = true;
    if (r.claude) {
      const c = r.claude;
      const mode = this.modeOf(s, c);
      this.followMode(id, s, r, c);
      const model = this.modelOf(id, s, r, c, mode);
      this.setResume(s, resumeLine(this.claudeCommand, c.sessionId, mode, str(s.meta, "args"), model), { agent: "claude", sessionId: c.sessionId, ...(mode ? { mode } : {}), ...modelMeta(s.meta, model) });
    } else if (isAgentId(agent)) {
      const sessionId = this.signals?.get(s.pane)?.sessionId ?? (str(s.meta, "agent") === agent ? str(s.meta, "sessionId") : null);
      // 같은 폴더에 같은 CLI 가 또 있으면 「가장 최근」이 어느 것인지 알 수 없다
      const sameFolder = this.client.sessions().filter((o) => o.id !== id && o.cwd === s.cwd && (this.agentOf(o, this.rows.get(o.id)) ?? str(o.meta, "agent")) === agent).length;
      const command = resumeCommand({ agent }, { sessionId, sameFolder })?.command;
      if (command) this.setResume(s, withFlags(agent, command), { agent, ...(sessionId ? { sessionId } : {}) });
    } else if (s.resume && r.sawAgent && r.bareSince !== null && this.now() - r.bareSince >= ENDED_AFTER_MS) this.clearResume(id, s);
  }

  private modeOf(s: KeeperSession, c: ClaudeProcess): string | null {
    return this.modes.get(c.sessionId) ?? (str(s.meta, "sessionId") === c.sessionId ? str(s.meta, "mode") : null);
  }

  /** Shift+Tab 으로 바꾼 모드는 다음 hook 까지 아무도 알리지 않는다 → 화면에서 읽는다. 읽은 뒤로 글이 나온 칸만(한 번에 CPU 0.2ms) */
  private followMode(id: string, s: KeeperSession, r: Row, c: ClaudeProcess): void {
    const read = r.modeRead?.pid === c.pid ? r.modeRead : null;
    if (!read) r.wider = null;
    if (r.modeReading || (read && !r.wider && !s.busy && (s.lastOutputAt ?? 0) < read.at)) return;
    const at = this.now();
    r.modeRead = { pid: c.pid, at };
    r.modeReading = true;
    void this.readVisible(paneOf(id))
      .then((text) => this.sawMode(id, r, c, modeOfScreen(text), at), () => {})
      .finally(() => {
        r.modeReading = false;
      });
  }

  /** 좁아진 것은 바로, 넓어진 것은 두 번 같게 읽혔을 때만 적는다. 못 읽으면 그대로 둔다 */
  private sawMode(id: string, r: Row, c: ClaudeProcess, seen: PermissionMode | null, at: number): void {
    const s = this.client.get(id);
    if (!s || r.claude?.pid !== c.pid || r.claude.sessionId !== c.sessionId) return;
    const width = seen && seen !== "bypassPermissions" ? WIDTH[seen] : undefined;
    const cur = this.modeOf(s, c);
    if (!seen || width === undefined || seen === cur) return void (r.wider = null);
    // 적어 둔 것이 없으면 묻는 모드까지만 바로 적는다
    if (width > (WIDTH[cur ?? ""] ?? WIDTH.default!)) {
      if (r.wider?.mode !== seen) return void (r.wider = { mode: seen, at });
      if (at - r.wider.at < WIDEN_AFTER_MS) return;
    }
    r.wider = null;
    this.log(`권한 모드 ${cur ?? "모름"} → ${seen} ${paneOf(id)} (화면)`);
    this.putMode(c.sessionId, seen);
  }

  private putMode(sessionId: string, mode: string): void {
    this.modes.set(sessionId, mode);
    if (this.modes.size > 500) this.modes.delete(this.modes.keys().next().value!);
    for (const [id, r] of this.rows) if (r.claude?.sessionId === sessionId) this.keepResume(id, r);
  }

  /** 다시 열 명령에 실을 모델. 상태줄이 바뀌었으면 살펴보고(끝나면 고쳐 적는다), 그동안은 마지막으로 확인한 것 */
  private modelOf(id: string, s: KeeperSession, r: Row, c: ClaudeProcess, mode: string | null): ModelNow | null {
    const now = freshModel(this.models?.status(c.sessionId) ?? null, c.startedAt);
    const known = r.model?.pid === c.pid ? r.model : null;
    if (now && known?.seen !== JSON.stringify(now) && !r.looking) {
      r.looking = true;
      void this.lookModel(id, r, c, now, mode).catch(() => {}).finally(() => {
        r.looking = false;
      });
    }
    return known?.now ?? (str(s.meta, "sessionId") === c.sessionId ? metaModel(s.meta) : null);
  }

  /** 사용자가 터미널에서 계획 모드로 바꾼 것은 hook 이 바로 알리지 않는다 — 화면의 모드를 본다. 계획 모드면 적지 않고 다음에 다시 본다 */
  private async lookModel(id: string, r: Row, c: ClaudeProcess, now: ModelNow, mode: string | null): Promise<void> {
    const on = modeOfScreen(await this.readVisible(paneOf(id)).catch(() => "")) ?? mode;
    if (r.given?.pid !== c.pid) r.given = { pid: c.pid, model: await this.models!.given(c.pid).catch(() => null) };
    const got = modelFor(now, on, r.given.model);
    if (!got || r.claude?.pid !== c.pid) return;
    r.model = { pid: c.pid, seen: JSON.stringify(now), now: got };
    this.keepResume(id, r);
  }

  private setResume(s: KeeperSession, resume: string, meta: KeeperMeta): void {
    if (s.resume === resume && Object.entries(meta).every(([k, v]) => s.meta[k] === v)) return;
    this.set(s.id, { resume, ...(meta.agent === "claude" ? { minCols: CLAUDE_MIN_COLS } : {}), meta: { ...s.meta, ...meta } });
  }

  private clearResume(id: string, s: KeeperSession): void {
    const { sessionId: _s, mode: _m, args: _a, model: _o, effort: _e, ...meta } = s.meta;
    this.set(id, { resume: null, meta });
  }

  private set(id: string, o: { resume?: string | null; meta?: KeeperMeta; label?: string; minCols?: number }): void {
    this.client.call("set", { session: id, ...o }).catch((e: unknown) => this.log(`지킴이 기록 고치기 실패 ${paneOf(id)}: ${e instanceof Error ? e.message : String(e)}`));
  }

  /** 세션 상태 파일이 바뀜(SessionStates onChange) */
  statesChanged(): void {
    for (const s of this.client.sessions()) this.glance(s.id);
    this.dropLogins();
  }

  /**
   * 로그인하러 연 칸은 끝나고 1분 뒤 치운다. CLI 가 화면에 되비춘 코드가 지킴이의 화면 기록에 남지 않게.
   * 지킴이가 다시 켜져 화면만 되살아난 것은 로그인이 이미 끊긴 것이라 바로 치운다.
   */
  private dropLogins(): void {
    for (const s of this.client.sessions()) {
      if (!str(s.meta, "task")?.startsWith("login:") || this.dropping.has(s.id)) continue;
      if (!(s.exited ? this.now() - s.exited.at >= LOGIN_KEEP_MS : s.restored)) continue;
      this.dropping.add(s.id);
      void this.closePane(s.pane)
        .catch((e: unknown) => this.log(`로그인 칸 치우기 실패: ${e instanceof Error ? e.message : String(e)}`))
        .finally(() => this.dropping.delete(s.id));
    }
  }

  /** 권한 모드를 알게 됨(hook · 모드 바꾸기) */
  setMode(sessionId: string, mode: string | null | undefined): void {
    if (!sessionId || !mode || this.modes.get(sessionId) === mode) return;
    // 늦게 온 hook 이 방금 좁힌 것을 되돌렸을 수 있다 → 화면을 다시 읽는다
    for (const r of this.rows.values()) if (r.claude?.sessionId === sessionId) r.modeRead = null;
    this.putMode(sessionId, mode);
  }

  /** 그 폴더(아래 포함)에서 연 살아 있는 칸 */
  panesIn(dir: string): string[] {
    return this.client.sessions().filter((s) => !s.exited && (s.cwd === dir || s.cwd.startsWith(`${dir}/`))).map((s) => s.pane);
  }

  /** CLI 신호가 바뀜(CliSignals onChange) — 상태와 이어 열 명령이 함께 바뀐다 */
  signalChanged(pane: string): void {
    const s = this.client.get(pane);
    if (s && !s.exited) void this.refresh(s.id);
  }

  sessionOf(pane: string): string | null {
    const s = this.client.get(pane);
    return (s && this.rows.get(s.id)?.claude?.sessionId) ?? null;
  }

  // ── 목록 ──

  private agentOf(s: KeeperSession, r: Row | undefined): string | null {
    // 로그인·설치로 연 칸은 그 CLI 의 세션이 아니다. 이어 열기도 적지 않는다(재부팅 뒤 저절로 다시 돌면 안 된다)
    if (str(s.meta, "task")) return null;
    if (r?.claude) return "claude";
    // 못 읽었으면(지킴이와 끊김) 마지막으로 안 것
    if (!r?.procs || this.bare(s.id, r.procs)) return null;
    const names = new Set(r.procs.foreground.map((p) => p.name.replace(/^.*\//, "")));
    const byName = AGENTS.find((a) => a.id !== "claude" && a.bins.some((b) => names.has(b)))?.id;
    if (byName) return byName;
    const set = str(s.meta, "agent");
    return set && set !== "claude" ? set : null;
  }

  private statusOf(sessionId: string): HerdrStatus {
    const s = this.states.get(sessionId)?.status;
    return s === "busy" ? "working" : s === "waiting" ? "blocked" : s ? "idle" : "unknown";
  }

  private claudePane(s: KeeperSession, c: ClaudeProcess): HerdrPane {
    const workspace = str(s.meta, "workspace");
    return { pane: s.pane, tabId: s.pane, sessionId: c.sessionId, status: this.statusOf(c.sessionId), cwd: c.cwd ?? s.cwd, title: cleanHerdrTitle(s.title), ...(workspace ? { workspace: workspace.slice(0, 100) } : {}) };
  }

  private agentPane(s: KeeperSession, agent: string): AgentPane {
    const workspace = str(s.meta, "workspace");
    // 신호가 없는 CLI 는 모른다고 한다(own-terminal.md §5)
    const got = this.signals?.get(s.pane);
    const sig = got?.agent === agent ? got : null;
    return {
      pane: s.pane, tabId: s.pane, agent, status: sig ? SIGNAL_STATUS[sig.state] : "unknown",
      ...(sig ? { signal: { state: sig.state, at: sig.at, ...(sig.message ? { message: sig.message } : {}) } } : {}), cwd: s.cwd, title: cleanHerdrTitle(s.title).slice(0, 300), ...(workspace ? { workspace: workspace.slice(0, 100) } : {}) };
  }

  /** 마지막으로 안 것으로 바로 만든다 */
  current(): { claude: HerdrPane[]; agents: AgentPane[] } {
    const claude: HerdrPane[] = [];
    const agents: AgentPane[] = [];
    for (const s of this.client.sessions()) {
      if (s.exited) continue;
      const r = this.rows.get(s.id);
      const a = this.agentOf(s, r);
      if (a === "claude") claude.push(this.claudePane(s, r!.claude!));
      else if (a) agents.push(this.agentPane(s, a));
    }
    return { claude, agents };
  }

  async listAll(): Promise<{ claude: HerdrPane[]; agents: AgentPane[] }> {
    await Promise.all(this.client.sessions().filter((s) => !s.exited).map((s) => this.refresh(s.id)));
    return this.current();
  }

  async list(): Promise<HerdrPane[]> {
    return (await this.listAll()).claude;
  }

  /** 웹 목록(끝난 것도 — 마지막 화면을 볼 수 있다) */
  terms(locked: (pane: string) => boolean): TermInfo[] {
    const iso = (ms: number) => new Date(ms).toISOString();
    return this.client.sessions().map((s) => {
      const r = this.rows.get(s.id);
      const agent = s.exited ? str(s.meta, "agent") : (this.agentOf(s, r) ?? (str(s.meta, "task") ? null : claudeName(r)));
      const task = TermTask.safeParse(s.meta.task);
      const workspace = str(s.meta, "workspace");
      const machine = TermMachine.safeParse(s.meta.machine);
      return {
        pane: s.pane,
        kind: agent === "claude" ? "claude" : agent ? "agent" : s.argv || str(s.meta, "kind") === "command" ? "command" : "shell",
        agent,
        sessionId: r?.claude?.sessionId ?? (s.exited ? str(s.meta, "sessionId") : null),
        label: s.label,
        title: s.title.slice(0, 300),
        cwd: r?.claude?.cwd ?? s.cwd,
        ...(workspace ? { workspace: workspace.slice(0, 100) } : {}),
        ...(machine.success ? { machine: machine.data } : {}),
        ...(task.success ? { task: task.data } : {}),
        startedAt: iso(s.startedAt),
        cols: s.cols,
        rows: s.rows,
        busy: s.busy,
        lastOutputAt: s.lastOutputAt === null ? null : iso(s.lastOutputAt),
        exited: s.exited ? { at: iso(s.exited.at), code: s.exited.code, signal: s.exited.signal?.slice(0, 40) ?? null, ...(s.exited.closed ? { closed: true as const } : {}) } : null,
        restored: s.restored,
        locked: locked(s.pane),
      };
    });
  }

  /** 웹 목록이 바뀔 만한 일이 생김 */
  onChanged(cb: () => void): void {
    this.changed.add(cb);
  }

  /** 로그인·설치로 연 칸이 끝남 */
  onTaskEnd(cb: () => void): void {
    this.taskEnds.add(cb);
  }

  private notify(id: string): void {
    for (const cb of this.changed) cb();
    const s = this.client.get(id);
    if (!s || s.exited) return;
    const r = this.rows.get(id);
    const a = this.agentOf(s, r);
    const pane = a === "claude" ? this.claudePane(s, r!.claude!) : null;
    const ap = !pane && a ? this.agentPane(s, a) : null;
    const sig = pane ? JSON.stringify(pane) : ap ? JSON.stringify(ap) : "plain";
    const before = this.sigs.get(id);
    if (before === sig) return;
    this.sigs.set(id, sig);
    for (const w of this.watchers) {
      if (pane) w.onUpdate({ kind: "pane", pane });
      else if (ap) w.onUpdate({ kind: "agent", pane: ap });
      else w.onUpdate({ kind: "plain", pane: s.pane });
      // 칸은 남고 Claude 만 끝남 — 목록을 새로 보내야 core 가 안다
      if (!pane && before?.includes('"sessionId"')) w.onUpdate({ kind: "workspaces" });
    }
  }

  private closed(id: string): void {
    this.sigs.delete(id);
    this.rows.delete(id);
    this.signals?.forget(paneOf(id));
    for (const w of this.watchers) w.onUpdate({ kind: "closed", pane: paneOf(id) });
    for (const cb of this.changed) cb();
  }

  subscribe(handlers: TerminalHandlers): () => void {
    this.watchers.add(handlers);
    const off = this.client.listen({
      synced: () => {
        this.sigs.clear();
        void Promise.all(this.client.sessions().filter((s) => !s.exited).map((s) => this.refresh(s.id))).then(() => handlers.onConnected());
        for (const cb of this.changed) cb();
      },
      disconnected: (why) => {
        handlers.onDisconnected(why);
        for (const cb of this.changed) cb();
      },
      event: (e: KeeperEvent) => {
        if (e.ev === "created") void this.refresh(e.session.id);
        else if (e.ev === "changed") this.notify(e.session.id);
        else if (e.ev === "activity") this.glance(e.session);
        else if (e.ev === "removed" || e.ev === "exited") {
          this.closed(e.session);
          if (e.ev === "exited" && str(this.client.get(e.session)?.meta ?? {}, "task")) for (const cb of this.taskEnds) cb();
        }
      },
    });
    const timer = setInterval(() => this.statesChanged(), POLL_MS);
    return () => {
      clearInterval(timer);
      this.watchers.delete(handlers);
      off();
    };
  }

  // ── 치기 ──

  /** 치기 직전 확인: 셸만 남았거나, Claude 칸인데 앞에 Claude 가 없으면 거절 */
  private async guard(pane: string): Promise<string> {
    const s = this.alive(pane);
    const r = this.row(s.id);
    const p = await this.read(s.id, r);
    if (this.bare(s.id, p)) throw new PaneRefused(tr("relay.gateNoClaude"));
    // 신뢰 질문이 떠 있는 동안에는 상태 파일이 아직 없을 수 있다 — 이름으로 본다
    if (str(s.meta, "agent") === "claude" && !r.claude && !p.foreground.some((x) => /(^|\/)claude$/.test(x.name))) throw new PaneRefused(tr("relay.gateNoClaude"));
    return s.id;
  }

  private alive(pane: string): KeeperSession {
    const s = this.client.get(pane);
    if (!s || s.exited) throw new KeeperError("not_found", tr("relay.keeperGone"));
    return s;
  }

  async prompt(pane: string, text: string): Promise<void> {
    const session = await this.guard(pane);
    await this.client.call("text", { session, text, enter: true, paste: "required" });
  }

  async sendText(pane: string, text: string): Promise<void> {
    const session = await this.guard(pane);
    await this.client.call("text", { session, text });
  }

  async sendKeys(pane: string, keys: string[]): Promise<void> {
    const session = await this.guard(pane);
    await this.client.call("keys", { session, keys });
  }

  /** 셸만 있는 칸에 한 줄(세션 다시 띄우기). 앞에 무엇이든 돌고 있으면 거절 */
  async runInShell(pane: string, line: string): Promise<void> {
    const s = this.alive(pane);
    if (!this.bare(s.id, await this.read(s.id, this.row(s.id)))) throw new PaneRefused(tr("relay.gateShellBusy"));
    await this.client.call("text", { session: s.id, text: line, enter: true });
  }

  // ── 화면 ──

  private async screen(pane: string, format: "text" | "ansi", lines?: number): Promise<string> {
    return (await this.client.call("screen", { session: pane, format, ...(lines ? { lines } : {}) }, 5000)).text;
  }
  readVisible(pane: string): Promise<string> {
    return this.screen(pane, "text");
  }
  readVisibleAnsi(pane: string): Promise<string> {
    return this.screen(pane, "ansi");
  }
  readRecentText(pane: string, lines: number): Promise<string> {
    return this.screen(pane, "text", lines);
  }

  // ── 칸의 상태 ──

  async paneInfo(pane: string): Promise<PaneInfo | null> {
    const s = this.client.get(pane);
    if (!s || s.exited) return null;
    const r = this.row(s.id);
    await this.read(s.id, r);
    return this.infoOf(s, r);
  }

  /** 프로세스를 다시 보지 않고 마지막으로 안 것으로. ps 는 바쁜 기기에서 수백 ms 걸려 진행 화면이 늦는다(늦어도 5초 안에 새로 읽는다) */
  knownInfo(pane: string): PaneInfo | null {
    const s = this.client.get(pane);
    return !s || s.exited ? null : this.infoOf(s, this.row(s.id));
  }

  private infoOf(s: KeeperSession, r: Row): PaneInfo {
    const agent = this.agentOf(s, r) ?? claudeName(r);
    return { agent, status: r.claude ? this.statusOf(r.claude.sessionId) : "unknown", tabId: s.pane, workspaceId: s.pane };
  }

  async paneProcesses(pane: string): Promise<{ shellPid: number | null; foreground: number[] }> {
    const s = this.alive(pane);
    const p = await this.read(s.id, this.row(s.id));
    return { shellPid: p.shellPid, foreground: p.foreground.map((x) => x.pid) };
  }

  async agentState(pane: string): Promise<{ agent: string | null; ready: boolean; status: string }> {
    const i = await this.paneInfo(pane);
    return { agent: i?.agent ?? null, ready: !!i?.agent, status: i?.status ?? "unknown" };
  }

  async agentReady(pane: string): Promise<boolean> {
    const i = await this.paneInfo(pane);
    return i?.agent === "claude" && i.status === "idle";
  }

  /** since 뒤에 이 칸에서 그 세션의 Claude 가 떴나(세션 업데이트가 뜬 것을 아는 길). 떴으면 그 판 */
  async claudeUp(pane: string, sessionId: string, since: number): Promise<{ version: string | null } | null> {
    const s = this.alive(pane);
    const r = this.row(s.id);
    await this.read(s.id, r);
    const c = r.claude;
    return c && c.sessionId === sessionId && (c.startedAt ?? 0) >= since && this.states.get(sessionId) ? { version: c.version } : null;
  }

  // ── 열기·닫기 ──

  /** 로그인 셸에서 그 CLI 를 띄운다. 같은 key 로 다시 부르면 이미 연 칸을 돌려준다 */
  async openAgent(o: OpenAgent): Promise<{ pane: string }> {
    const claude = o.agent === "claude";
    const command = claude ? this.claudeCommand : withFlags(o.agent, agentSpec(o.agent)?.bins[0] ?? o.agent);
    const { session } = await this.client.create({
      cwd: o.cwd,
      command,
      cols: PANE_COLS,
      rows: PANE_ROWS,
      label: o.label.slice(0, 200),
      meta: { agent: o.agent, ...(o.workspace ? { workspace: o.workspace.slice(0, 100) } : {}) },
      ...(claude ? { minCols: CLAUDE_MIN_COLS } : {}),
      ...(o.key ? { key: o.key } : {}),
    });
    return { pane: session.pane };
  }

  /** 있는 대화를 정해진 인자로 이어 연다(세션 옮기기). args: 껐다 켜진 뒤에 다시 열 때도 붙일 인자 */
  async openConversation(o: { cwd: string; line: string; label: string; key: string; sessionId: string; mode: string; model: string; effort: string | null; args: string | null; workspace: string | null }): Promise<string> {
    const { session } = await this.client.create({
      cwd: o.cwd,
      command: `${this.claudeCommand} ${o.line}`,
      cols: PANE_COLS,
      rows: PANE_ROWS,
      label: o.label.slice(0, 200),
      meta: { agent: "claude", sessionId: o.sessionId, mode: o.mode, model: o.model, effort: o.effort, ...(o.args ? { args: o.args } : {}), ...(o.workspace ? { workspace: o.workspace.slice(0, 100) } : {}) },
      resume: resumeLine(this.claudeCommand, o.sessionId, o.mode, o.args, { model: o.model, effort: o.effort }),
      minCols: CLAUDE_MIN_COLS,
      key: o.key,
    });
    return session.pane;
  }

  /** 그 key 로 연 살아 있는 칸(relay 가 다시 켜져 칸 이름을 잃었을 때) */
  paneOfKey(key: string): string | null {
    return this.client.sessions().find((s) => s.key === key && !s.exited)?.pane ?? null;
  }

  /** 살아 있는 칸인가. 모르면(지킴이와 끊김) 마지막으로 안 것 */
  has(pane: string): boolean {
    const s = this.client.get(pane);
    return !!s && !s.exited;
  }

  /** 그 세션을 이 칸에서 다시 여는 줄. now 를 모르면(계획 모드 등) 적어 둔 모델로 */
  resumeFor(pane: string, sessionId: string, mode: string | null, now: ModelNow | null = null): string {
    const s = this.client.get(pane);
    return resumeLine(this.claudeCommand, sessionId, mode, s ? str(s.meta, "args") : null, now ?? (s && str(s.meta, "sessionId") === sessionId ? metaModel(s.meta) : null));
  }

  /** 터미널(셸 또는 직접 적은 명령) */
  async openTerm(o: { cwd: string; command?: string | undefined; label?: string | undefined; key?: string | undefined; cols: number; rows: number; meta?: KeeperMeta }): Promise<KeeperSession> {
    // 직접 적은 명령이 아는 CLI 면 그것으로 다룬다(상태·이어 열기)
    const agent = o.command && !o.meta?.task ? agentOfCommand(o.command)?.id : undefined;
    const r = await this.client.create({
      cwd: o.cwd,
      cols: o.cols,
      rows: o.rows,
      meta: { kind: o.command ? "command" : "shell", ...(agent ? { agent } : {}), ...o.meta },
      ...(o.command ? { command: o.command } : {}),
      ...(o.label ? { label: o.label } : {}),
      ...(o.key ? { key: o.key } : {}),
    });
    return r.session;
  }

  /** 칸을 닫는다(안의 프로그램도 끝난다). 끝난 칸이면 목록에서 뺀다 */
  async closePane(pane: string): Promise<void> {
    const s = this.client.get(pane);
    if (!s) throw new KeeperError("not_found", tr("relay.keeperGone"));
    if (!s.exited) {
      await this.client.call("kill", { session: s.id });
      const until = this.now() + 8_000;
      while (this.client.get(s.id) && !this.client.get(s.id)!.exited && this.now() < until) await new Promise((r) => setTimeout(r, 50));
    }
    await this.client.call("remove", { session: s.id }).catch((e: unknown) => {
      if (!(e instanceof KeeperError) || e.code !== "not_found") throw e;
    });
  }

  async setLabel(pane: string, label: string): Promise<void> {
    await this.client.call("set", { session: pane, label });
  }

  closeTab(tabId: string): Promise<void> {
    return this.closePane(tabId);
  }
  closeWorkspace(workspaceId: string): Promise<void> {
    return this.closePane(workspaceId);
  }
  async tabInfo(tabId: string): Promise<{ label: string; paneCount: number }> {
    return { label: this.alive(tabId).label ?? "", paneCount: 1 };
  }
  renameTab(tabId: string, label: string): Promise<void> {
    return this.setLabel(tabId, label);
  }
  async tabPaneCount(_tabId: string): Promise<number> {
    return 1;
  }
  /** 「마지막 탭이면 남긴다」는 herdr 의 사정이다. 지킴이 칸은 늘 닫아도 된다 */
  async workspaceTabCount(_workspaceId: string): Promise<number> {
    return 2;
  }
}
