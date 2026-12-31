// 터미널 칸을 다루는 모양(O-120). 구현: herdr.ts(HerdrClient) · keeper-terminal.ts(KeeperTerminal) · 둘을 합친 mixed-terminal.ts.
// 세션을 다루는 파일(prompt·new-session·close-session·restart-session·live·*-switch·remote-control·agent-screen)은 이 모양의 일부만 안다.
import type { ModelNow } from "./session-model.ts";
import type { AgentPane, HerdrPane, HerdrStatus } from "@otto/shared";

/** 그 칸의 에이전트(없으면 null — 셸만 있음)·상태·탭·작업공간 */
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
export type TerminalUpdate = { kind: "pane"; pane: HerdrPane } | { kind: "closed"; pane: string } | { kind: "workspaces" } | { kind: "agent"; pane: AgentPane } | { kind: "plain"; pane: string };

export interface TerminalHandlers {
  onUpdate(u: TerminalUpdate): void;
  onConnected(): void;
  onDisconnected(err: string): void;
}

/** 새 칸에서 CLI 하나를 띄운다(지킴이) */
export interface OpenAgent {
  cwd: string;
  /** agents.ts 의 id */
  agent: string;
  label: string;
  /** 같은 key 로 두 번 불러도 칸은 하나 */
  key?: string | undefined;
  /** 워크스페이스 이름(worktree) */
  workspace?: string | undefined;
}

export interface Terminal {
  // ── 목록·소식
  list(): Promise<HerdrPane[]>;
  /** partial: 한쪽을 못 읽었고 전에 안 값도 없다 — 여기 없는 세션을 끝난 것으로 보면 안 된다 */
  listAll(): Promise<{ claude: HerdrPane[]; agents: AgentPane[]; partial?: string }>;
  subscribe(handlers: TerminalHandlers): () => void;
  // ── 치기
  /** 글을 넣고 Enter */
  prompt(pane: string, text: string): Promise<void>;
  /** 글자 그대로(Enter 없음) */
  sendText(pane: string, text: string): Promise<void>;
  sendKeys(pane: string, keys: string[]): Promise<void>;
  // ── 화면
  readVisible(pane: string): Promise<string>;
  readVisibleAnsi(pane: string): Promise<string>;
  readRecentText(pane: string, lines: number): Promise<string>;
  // ── 칸의 상태
  paneInfo(pane: string): Promise<PaneInfo | null>;
  paneProcesses(pane: string): Promise<{ shellPid: number | null; foreground: number[] }>;
  agentReady(pane: string): Promise<boolean>;
  agentState(pane: string): Promise<{ agent: string | null; ready: boolean; status: string }>;
  // ── 열기·닫기
  createTab(cwd: string, label: string): Promise<{ tabId: string; pane: string; newWorkspace?: string }>;
  startClaude(pane: string, name: string, args?: string[]): Promise<void>;
  startAgent(pane: string, name: string, kind: string): Promise<void>;
  /** 지킴이에서 연다. 지킴이가 없으면 null — 그때는 createTab·startClaude(herdr) */
  openAgent?(o: OpenAgent): Promise<{ pane: string } | null>;
  /** 셸만 남은 칸에 한 줄 치고 Enter. 없으면 sendText 로 */
  runInShell?(pane: string, line: string): Promise<void>;
  /** 그 세션을 다시 여는 명령. herdr 칸이면 null */
  resumeCommand?(pane: string, sessionId: string, mode: string | null, now?: ModelNow | null): string | null;
  /** since 뒤에 그 칸에서 그 세션의 Claude 가 떴으면 판. 알 길이 없는 칸이면 undefined */
  claudeUp?(pane: string, sessionId: string, since: number): Promise<{ version: string | null } | null | undefined>;
  closePane(pane: string): Promise<void>;
  closeTab(tabId: string): Promise<void>;
  closeWorkspace(workspaceId: string): Promise<void>;
  createWorktree(repo: string, branch: string, base: string | undefined, path: string, label: string): Promise<{ workspace: string; pane: string }>;
  removeWorktree(workspace: string): Promise<void>;
  // ── 탭 이름
  tabInfo(tabId: string): Promise<{ label: string; paneCount: number }>;
  renameTab(tabId: string, label: string): Promise<void>;
  tabPaneCount(tabId: string): Promise<number>;
  workspaceTabCount(workspaceId: string): Promise<number>;
}

/** 칸을 만드는 것(herdr 의 탭·worktree)을 뺀 나머지 */
export type PaneTerminal = Omit<Terminal, "createTab" | "startClaude" | "startAgent" | "createWorktree" | "removeWorktree">;
