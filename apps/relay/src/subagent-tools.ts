// 서브 에이전트의 지금 도구(2026-11-01 G7): core 가 live 명령에 실행 중 서브 에이전트 id 를 실어 보내면,
// 그 세션 기록 폴더의 <세션 ID>/subagents/agent-<id>.jsonl 끝에서 마지막 tool_use 줄을 찾아 도구 이름·요약만 돌려준다
// (2.1.314 실측 — 서브 에이전트 기록에 tool_use 줄이 쌓인다). 요약은 대화 기록과 같은 규칙(transcript.ts toolSummary).
// 읽기만 한다. 도구 입력 원문·결과는 보내지 않는다. 못 읽은 서브 에이전트는 빠진다.
import { open } from "node:fs/promises";
import path from "node:path";
import { AGENT_ID_RE, LIVE_SUBAGENTS_MAX, LIVE_TOOL_NAME_MAX, type LiveSubagent } from "@otto/shared";
import { toolSummary } from "./transcript.ts";

/** 끝에서 처음 읽는 크기 — 못 찾으면 한 번 더 넓혀 읽는다 */
const TAIL_FIRST = 256 * 1024;
const TAIL_MAX = 2 * 1024 * 1024;

type Json = Record<string, unknown>;

/** 기록 줄 하나에서 마지막 tool_use(없으면 null) */
export function lastToolInLine(line: string): { tool: string; summary: string; at: string } | null {
  if (!line.includes('"tool_use"')) return null;
  let o: Json;
  try {
    o = JSON.parse(line) as Json;
  } catch {
    return null;
  }
  const msg = o.message as Json | undefined;
  const content = Array.isArray(msg?.content) ? (msg!.content as Json[]) : [];
  for (let i = content.length - 1; i >= 0; i--) {
    const b = content[i];
    if (b?.type !== "tool_use" || typeof b.name !== "string" || !b.name) continue;
    const input = b.input && typeof b.input === "object" && !Array.isArray(b.input) ? (b.input as Json) : {};
    return { tool: b.name.slice(0, LIVE_TOOL_NAME_MAX), summary: toolSummary(b.name, input), at: typeof o.timestamp === "string" ? o.timestamp.slice(0, 40) : "" };
  }
  return null;
}

/** 파일 끝에서 거꾸로 마지막 tool_use 를 찾는다. 처음엔 256KB, 못 찾으면 2MB 까지 */
export async function lastToolOf(file: string): Promise<{ tool: string; summary: string; at: string } | null> {
  const fh = await open(file, "r");
  try {
    const size = (await fh.stat()).size;
    for (const want of [TAIL_FIRST, TAIL_MAX]) {
      const len = Math.min(size, want);
      const b = Buffer.alloc(len);
      const { bytesRead } = await fh.read(b, 0, len, size - len);
      const lines = b.toString("utf8", 0, bytesRead).split("\n");
      // 맨 앞 줄은 잘렸을 수 있다(파일 처음부터 읽은 때만 온전)
      const from = len === size ? 0 : 1;
      for (let i = lines.length - 1; i >= from; i--) {
        const hit = lastToolInLine(lines[i]!);
        if (hit) return hit;
      }
      if (len === size) break;
    }
    return null;
  } finally {
    await fh.close();
  }
}

/**
 * 세션 기록 파일(<프로젝트>/<세션 ID>.jsonl) 옆 <세션 ID>/subagents/agent-<id>.jsonl 들에서 지금 도구를 읽는다.
 * id 모양이 틀리거나 파일이 없거나 tool_use 가 아직 없으면 그 서브 에이전트는 뺀다.
 */
export async function readSubagentTools(transcript: string, sessionId: string, agents: readonly string[]): Promise<LiveSubagent[]> {
  const dir = path.join(path.dirname(transcript), sessionId, "subagents");
  const ids = [...new Set(agents)].filter((a) => AGENT_ID_RE.test(a)).slice(0, LIVE_SUBAGENTS_MAX);
  const out = await Promise.all(
    ids.map(async (id): Promise<LiveSubagent | null> => {
      const bare = id.replace(/^agent-/, "");
      try {
        const t = await lastToolOf(path.join(dir, `agent-${bare}.jsonl`));
        return t ? { id, ...t } : null;
      } catch {
        return null;
      }
    }),
  );
  return out.filter((x): x is LiveSubagent => x !== null);
}
