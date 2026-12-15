// 다른 회사 에이전트 칸 다루기(O-55): 보이는 화면 읽기(ANSI 그대로) · 허용 목록 키 · 글 보내기 · 닫기.
// 늘 먼저 그 칸을 herdr 에 다시 물어 Claude 가 아닌 에이전트 칸인지 본다 — Claude 칸은 기존 길(live·prompt·session.exit)만 쓰고
// 여기로는 읽지도 누르지도 않는다(Claude 화면 원문은 밖으로 보내지 않는다는 규칙 그대로). 에이전트가 끝난 빈 셸 칸도 거절.
import { AGENT_SCREEN_MAX, AGENT_SPECIAL_KEYS, type AgentKey, type HerdrStatus } from "@otto/shared";
import { t as tr } from "./i18n.ts";

export interface AgentScreenHerdr {
  paneInfo(pane: string): Promise<{ agent: string | null; status: HerdrStatus; tabId: string | null } | null>;
  readVisibleAnsi(pane: string): Promise<string>;
  sendKeys(pane: string, keys: string[]): Promise<void>;
  sendText(pane: string, text: string): Promise<void>;
  prompt(pane: string, text: string): Promise<void>;
  tabPaneCount(tabId: string): Promise<number>;
  closeTab(tabId: string): Promise<void>;
  closePane(pane: string): Promise<void>;
}

export class AgentPaneError extends Error {}

/** 그 칸이 Claude 가 아닌 에이전트 칸인가(아니면 까닭을 담아 던진다) */
async function agentPane(h: AgentScreenHerdr, pane: string): Promise<{ agent: string; status: HerdrStatus; tabId: string | null }> {
  const p = await h.paneInfo(pane);
  if (!p) throw new AgentPaneError(tr("relay.agentPaneGone"));
  if (p.agent === "claude") throw new AgentPaneError(tr("relay.agentPaneIsClaude"));
  if (!p.agent) throw new AgentPaneError(tr("relay.agentPaneNoAgent"));
  return { agent: p.agent, status: p.status, tabId: p.tabId };
}

/** 화면이 너무 길면 앞(오래된 줄)을 줄 단위로 자른다 */
export function clipScreen(s: string, max = AGENT_SCREEN_MAX): string {
  if (s.length <= max) return s;
  const cut = s.slice(s.length - max);
  const nl = cut.indexOf("\n");
  return nl >= 0 && nl < cut.length - 1 ? cut.slice(nl + 1) : cut;
}

export async function readAgentScreen(h: AgentScreenHerdr, pane: string): Promise<{ screen: string; status: HerdrStatus }> {
  const p = await agentPane(h, pane);
  return { screen: clipScreen(await h.readVisibleAnsi(pane)), status: p.status };
}

/**
 * 키 보내기: 이름 키(enter·esc·화살표·tab·backspace)는 pane.send_keys, 글자 키(숫자·y·n·space)는 pane.send_text — 차례대로 하나씩.
 * 허용 목록 밖 키는 스키마(CoreToRelay)가 이미 막는다. 여기서도 다시 본다.
 */
export async function sendAgentKeys(h: AgentScreenHerdr, pane: string, keys: readonly AgentKey[]): Promise<void> {
  await agentPane(h, pane);
  const special = AGENT_SPECIAL_KEYS as readonly string[];
  for (const k of keys) {
    if (special.includes(k)) await h.sendKeys(pane, [k]);
    else if (k === "space") await h.sendText(pane, " ");
    else if (/^[0-9yn]$/.test(k)) await h.sendText(pane, k);
    else throw new AgentPaneError(tr("relay.agentKeyNotAllowed", { key: String(k) }));
  }
}

/** 글 보내기(herdr agent.prompt — 글을 넣고 Enter). 질문 창이 떠 있으면(blocked) 글이 그 창으로 가므로 보내지 않는다 */
export async function sendAgentText(h: AgentScreenHerdr, pane: string, text: string): Promise<void> {
  const p = await agentPane(h, pane);
  if (p.status === "blocked") throw new AgentPaneError(tr("relay.agentBlocked"));
  try {
    await h.prompt(pane, text);
  } catch {
    // herdr 가 띄우지 않은(사람이 직접 켠) 에이전트는 「이름 붙은 에이전트」가 아니어서 agent.prompt 가 거절될 수 있다 — 글자 + Enter 로
    await h.sendText(pane, text);
    await h.sendKeys(pane, ["enter"]);
  }
}

/** 닫기: 탭에 그 칸뿐이면 탭을, 아니면 그 칸만(안의 에이전트도 끝난다) */
export async function closeAgentPane(h: AgentScreenHerdr, pane: string): Promise<{ tabClosed: boolean }> {
  const p = await agentPane(h, pane);
  if (p.tabId && (await h.tabPaneCount(p.tabId).catch(() => 0)) === 1) {
    await h.closeTab(p.tabId);
    return { tabClosed: true };
  }
  await h.closePane(pane);
  return { tabClosed: false };
}
