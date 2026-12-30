// 터미널 칸을 다루는 모양(O-120). 구현: herdr.ts(HerdrClient) · keeper-terminal.ts(KeeperTerminal) · 둘을 합친 mixed-terminal.ts.
// 세션을 다루는 파일(prompt·new-session·close-session·restart-session·live·*-switch·remote-control·agent-screen)은 이 모양의 일부만 안다.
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

export interface Terminal {
  // ── 목록·소식
  list(): Promise<HerdrPane[]>;
  listAll(): Promise<{ claude: HerdrPane[]; agents: AgentPane[] }>;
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
