// herdr 칸과 지킴이 칸을 한 터미널로(O-120). 칸 이름 앞머리(wk)로 나눠 보내고 목록은 합친다.
//   - 새 칸은 지킴이에서 연다. 지킴이가 없으면(소켓 없음) 지금처럼 herdr 에서 연다.
//   - herdr 가 없는 것(소켓 없음·받는 쪽 없음)은 정상이다. 있다가 사라지면 GONE_MS 는 기다린다(herdr 를 다시 켜는 중일 수 있다).
//   - 한쪽을 못 읽으면 그쪽은 마지막으로 안 값을 싣는다. 「없음」으로 보내면 core 가 도는 세션을 끝난 것으로 바꾼다.
import type { ModelNow } from "./session-model.ts";
import type { AgentPane, HerdrPane } from "@otto/shared";
import { isKeeperPane } from "@otto/shared/keeper";
import { HerdrError } from "./herdr.ts";
import type { KeeperTerminal } from "./keeper-terminal.ts";
import type { OpenAgent, PaneInfo, PaneTerminal, Terminal, TerminalHandlers } from "./terminal.ts";
import { isWorktreeId, type Worktrees } from "./worktree.ts";
import { t as tr } from "./i18n.ts";

const GONE_MS = 60_000;
const ABSENT = new Set(["ENOENT", "ECONNREFUSED"]);
type Lists = { claude: HerdrPane[]; agents: AgentPane[] };

/** 둘 다 없음: herdr 를 쓰지 않는 기기에서 herdr 소켓 이야기를 해 봐야 소용없다 — 지킴이가 꺼졌다고 알린다 */
const neither = (e: unknown): never => {
  throw e instanceof HerdrError && e.connect === "ENOENT" ? new Error(tr("relay.keeperDown")) : e;
};

export class MixedTerminal implements Terminal {
  private readonly herdr: Terminal;
  private readonly keeper: KeeperTerminal;
  private readonly worktrees: Worktrees;
  private readonly now: () => number;
  private last: Lists | null = null;
  private lastAt = 0;

  constructor(herdr: Terminal, keeper: KeeperTerminal, worktrees: Worktrees, now: () => number = Date.now) {
    this.herdr = herdr;
    this.keeper = keeper;
    this.worktrees = worktrees;
    this.now = now;
  }

  private of(ref: string): PaneTerminal {
    return isKeeperPane(ref) ? this.keeper : this.herdr;
  }

  private async herdrLists(): Promise<Lists & { partial?: string }> {
    try {
      this.last = await this.herdr.listAll();
      this.lastAt = this.now();
      return this.last;
    } catch (e) {
      const absent = e instanceof HerdrError && e.connect !== undefined && ABSENT.has(e.connect);
      if (absent && (!this.last || this.now() - this.lastAt > GONE_MS)) {
        this.last = null;
        return { claude: [], agents: [] };
      }
      if (this.last) return this.last;
      return { claude: [], agents: [], partial: e instanceof Error ? e.message : String(e) };
    }
  }

  async listAll(): Promise<Lists & { partial?: string }> {
    const [h, k] = await Promise.all([this.herdrLists(), this.keeper.listAll()]);
    return { claude: [...h.claude, ...k.claude], agents: [...h.agents, ...k.agents], ...(h.partial ? { partial: h.partial } : {}) };
  }
  async list(): Promise<HerdrPane[]> {
    return (await this.listAll()).claude;
  }

  subscribe(handlers: TerminalHandlers): () => void {
    let herdrUp = true;
    const a = this.herdr.subscribe({
      onUpdate: (u) => handlers.onUpdate(u),
      onConnected: () => {
        herdrUp = true;
        handlers.onConnected();
      },
      // herdr 가 없으면 5초마다 다시 붙어 본다 — 같은 말을 되풀이하지 않는다
      onDisconnected: (err) => {
        if (herdrUp) handlers.onDisconnected(`herdr: ${err}`);
        herdrUp = false;
      },
    });
    const b = this.keeper.subscribe({
      onUpdate: (u) => handlers.onUpdate(u),
      onConnected: () => handlers.onConnected(),
      onDisconnected: (err) => handlers.onDisconnected(`keeper: ${err}`),
    });
    return () => {
      a();
      b();
    };
  }

  prompt(pane: string, text: string): Promise<void> {
    return this.of(pane).prompt(pane, text);
  }
  sendText(pane: string, text: string): Promise<void> {
    return this.of(pane).sendText(pane, text);
  }
  sendKeys(pane: string, keys: string[]): Promise<void> {
    return this.of(pane).sendKeys(pane, keys);
  }
  runInShell(pane: string, line: string): Promise<void> {
    return isKeeperPane(pane) ? this.keeper.runInShell(pane, line) : this.herdr.sendText(pane, `${line}\n`);
  }
  readVisible(pane: string): Promise<string> {
    return this.of(pane).readVisible(pane);
  }
  readVisibleAnsi(pane: string): Promise<string> {
    return this.of(pane).readVisibleAnsi(pane);
  }
  readRecentText(pane: string, lines: number): Promise<string> {
    return this.of(pane).readRecentText(pane, lines);
  }
  paneInfo(pane: string): Promise<PaneInfo | null> {
    return this.of(pane).paneInfo(pane);
  }
  paneProcesses(pane: string): Promise<{ shellPid: number | null; foreground: number[] }> {
    return this.of(pane).paneProcesses(pane);
  }
  agentReady(pane: string): Promise<boolean> {
    return this.of(pane).agentReady(pane);
  }
  agentState(pane: string): Promise<{ agent: string | null; ready: boolean; status: string }> {
    return this.of(pane).agentState(pane);
  }
  resumeCommand(pane: string, sessionId: string, mode: string | null, now: ModelNow | null = null): string | null {
    return isKeeperPane(pane) ? this.keeper.resumeFor(pane, sessionId, mode, now) : null;
  }
  async claudeUp(pane: string, sessionId: string, since: number): Promise<{ version: string | null } | null | undefined> {
    return isKeeperPane(pane) ? this.keeper.claudeUp(pane, sessionId, since) : undefined;
  }

  async openAgent(o: OpenAgent): Promise<{ pane: string } | null> {
    return this.keeper.available ? this.keeper.openAgent(o) : null;
  }
  createTab(cwd: string, label: string): Promise<{ tabId: string; pane: string; newWorkspace?: string }> {
    return this.herdr.createTab(cwd, label).catch(neither);
  }
  startClaude(pane: string, name: string, args?: string[]): Promise<void> {
    return this.herdr.startClaude(pane, name, args);
  }
  startAgent(pane: string, name: string, kind: string): Promise<void> {
    return this.herdr.startAgent(pane, name, kind);
  }
  closePane(pane: string): Promise<void> {
    return this.of(pane).closePane(pane);
  }
  closeTab(tabId: string): Promise<void> {
    return this.of(tabId).closeTab(tabId);
  }
  closeWorkspace(workspaceId: string): Promise<void> {
    return this.of(workspaceId).closeWorkspace(workspaceId);
  }

  /** 지킴이가 있으면 git 으로 작업 폴더만 만들고 칸은 openAgent 가 연다(pane 은 빈 글). 없으면 herdr */
  async createWorktree(repo: string, branch: string, base: string | undefined, path: string, label: string): Promise<{ workspace: string; pane: string }> {
    if (!this.keeper.available) return this.herdr.createWorktree(repo, branch, base, path, label).catch(neither);
    return { workspace: await this.worktrees.create(repo, branch, base, path), pane: "" };
  }
  async removeWorktree(workspace: string): Promise<void> {
    if (!isWorktreeId(workspace)) return this.herdr.removeWorktree(workspace);
    const dir = this.worktrees.pathOf(workspace);
    // 그 폴더에서 도는 칸을 먼저 닫는다(폴더만 지우면 없는 자리에서 돈다)
    if (dir) for (const pane of this.keeper.panesIn(dir)) await this.keeper.closePane(pane);
    await this.worktrees.remove(workspace);
  }

  tabInfo(tabId: string): Promise<{ label: string; paneCount: number }> {
    return this.of(tabId).tabInfo(tabId);
  }
  renameTab(tabId: string, label: string): Promise<void> {
    return this.of(tabId).renameTab(tabId, label);
  }
  tabPaneCount(tabId: string): Promise<number> {
    return this.of(tabId).tabPaneCount(tabId);
  }
  workspaceTabCount(workspaceId: string): Promise<number> {
    return this.of(workspaceId).workspaceTabCount(workspaceId);
  }
}
