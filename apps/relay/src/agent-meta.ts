// 서브 에이전트 hook 이벤트에 설명 붙이기(main.ts 에서 옮김 — 시험하려고. 동작은 그대로).
import path from "node:path";
import { readFile } from "node:fs/promises";
import { SUBAGENT_HOOKS, type HookEvent } from "@otto/shared";

/**
 * 서브 에이전트 설명: Claude Code 가 기록 폴더의 <세션 ID>/subagents/agent-<ID>.meta.json 에 남기는 description·agentType
 * (2.1.306 기록에서 확인 — hook 입력에는 설명이 없다). 못 읽으면 그대로.
 * core 는 시작을 못 본 SubagentStop 에 설명이 없으면 meta.json 이 없는 것(가짜)으로 보고 버린다(session-state.ts applySubagent).
 * SubagentStart 때는 meta.json 이 아직 없을 수 있다 — 그때는 SubagentStop 때 읽은 설명으로 core 가 채운다.
 */
export async function withAgentMeta(ev: HookEvent, transcript: string | null): Promise<HookEvent> {
  if (!SUBAGENT_HOOKS.includes(ev.hook) || !ev.agentId || !transcript || !/^[A-Za-z0-9_-]{1,100}$/.test(ev.agentId)) return ev;
  const id = ev.agentId.replace(/^agent-/, "");
  try {
    const meta = JSON.parse(await readFile(path.join(path.dirname(transcript), ev.sessionId, "subagents", `agent-${id}.meta.json`), "utf8")) as Record<string, unknown>;
    const desc = typeof meta.description === "string" ? meta.description.trim().slice(0, 300) : "";
    const type = typeof meta.agentType === "string" ? meta.agentType.slice(0, 100) : "";
    return { ...ev, ...(desc ? { agentDescription: desc } : {}), ...(!ev.agentType && type ? { agentType: type } : {}) };
  } catch {
    return ev;
  }
}
