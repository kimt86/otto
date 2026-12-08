// Claude Code 세션에 들어온 지시 글을 사람이 읽을 모양으로(2026-11-01 사용자 「지금 카드에 <cross-session-message …> 가 그대로 나온다」).
// 다른 세션이 보낸 메시지는 `<cross-session-message from="uds:…" from-name="soom" …>본문</cross-session-message>`,
// 서브 에이전트 보고는 `<agent-message from="<id>">[Subagent hand-back] … The report follows:\n  본문</agent-message>` 로 감싸여 온다.
// 겉포장을 벗겨 본문과 보낸 쪽만 돌려준다. core(「~하는 중」 한 줄·흐름 기록)와 웹(지시 줄·말풍선)이 같이 쓴다.

export type PromptKind = "user" | "session" | "agent";

export interface PromptView {
  kind: PromptKind;
  /** 보낸 쪽 이름(다른 세션의 from-name). 모르면 null */
  from: string | null;
  /** 겉포장을 벗긴 본문 */
  text: string;
}

const attr = (attrs: string, name: string): string | null => attrs.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1] ?? null;
const pasted = (s: string) => s.replace(/<\/?pasted_content[^>]*>/g, "");

/** 서브 에이전트 보고 머리말(「[Subagent hand-back] … The report follows:」)을 떼고, 줄마다 붙은 들여쓰기를 걷는다 */
function handBack(body: string): string {
  const at = body.indexOf("The report follows:");
  if (!body.trimStart().startsWith("[Subagent hand-back]") || at < 0) return body;
  return body
    .slice(at + "The report follows:".length)
    .split("\n")
    .map((l) => l.replace(/^ {2}/, ""))
    .join("\n");
}

export function promptView(raw: string): PromptView {
  const t = pasted(raw).trim();
  const cross = t.match(/^<cross-session-message\b([^>]*)>([\s\S]*?)(?:<\/cross-session-message>|$)/);
  if (cross) return { kind: "session", from: attr(cross[1]!, "from-name"), text: cross[2]!.trim() };
  const agent = t.match(/^<agent-message\b([^>]*)>([\s\S]*?)(?:<\/agent-message>|$)/);
  if (agent) return { kind: "agent", from: null, text: handBack(agent[2]!).trim() };
  return { kind: "user", from: null, text: t };
}

/** 보낸 쪽 한마디(「soom 에서 온 메시지」·「서브 에이전트 보고」). 사람이 직접 쓴 지시면 null */
export function promptSourceLabel(v: PromptView): string | null {
  if (v.kind === "session") return v.from ? `${v.from} 에서 온 메시지` : "다른 세션에서 온 메시지";
  if (v.kind === "agent") return "서브 에이전트 보고";
  return null;
}
