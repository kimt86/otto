// 지시문 12(2026-10-22): 서브 에이전트 hook → 설명(meta.json). 입력은 실제 hook 입력 모양 그대로.
// 모양 근거: Claude Code 2.1.306 실행 파일의 SubagentStart/SubagentStop 입력 구성
//   SubagentStart = 공통 칸 + agent_id·agent_type
//   SubagentStop  = 공통 칸 + stop_hook_active·agent_id·agent_transcript_path·agent_type(없으면 "")·last_assistant_message·background_tasks·session_crons
// 와 운영 DB 사본(2026-10-22 00:36~00:40 KST — 가짜 끝은 종류 없음 = agent_type ""). 운영 relay 로그에는 hook 이름만 있고 본문은 없다.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { withAgentMeta } from "./agent-meta.ts";
import { toHookEvent } from "./hooks.ts";

const SID = "94f9ee7f-1d45-47c2-b3ca-8c4f9d3252c0";
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
/** 가짜 기록 폴더: <projects>/<프로젝트>/<세션>.jsonl, <세션>/subagents/ */
function projectDir() {
  const d = mkdtempSync(path.join(os.tmpdir(), "otto-agent-meta-"));
  dirs.push(d);
  const proj = path.join(d, "-Users-tkuser-Projects-momo");
  mkdirSync(path.join(proj, SID, "subagents"), { recursive: true });
  const transcript = path.join(proj, `${SID}.jsonl`);
  writeFileSync(transcript, "");
  const writeMeta = (id: string, meta: object) => writeFileSync(path.join(proj, SID, "subagents", `agent-${id}.meta.json`), JSON.stringify(meta));
  return { proj, transcript, writeMeta };
}
const common = (transcript: string) => ({ session_id: SID, transcript_path: transcript, cwd: "/Users/tkuser/Projects/momo", permission_mode: "auto" });
const start = (transcript: string, id: string, type: string) => ({ ...common(transcript), hook_event_name: "SubagentStart", agent_id: id, agent_type: type });
const stop = (transcript: string, proj: string, id: string, type: string) => ({
  ...common(transcript),
  hook_event_name: "SubagentStop",
  stop_hook_active: false,
  agent_id: id,
  agent_transcript_path: path.join(proj, SID, "subagents", `agent-${id}.jsonl`),
  agent_type: type,
  last_assistant_message: "끝",
  background_tasks: [],
  session_crons: [],
});

describe("서브 에이전트 hook → meta.json 설명", () => {
  it("시작 없는 가짜 끝(agent_type 빈 값, meta.json 없음) → 설명·종류 없이 간다(core 가 버림)", async () => {
    const { proj, transcript } = projectDir();
    const ev = toHookEvent(stop(transcript, proj, "afc12ebe2d71ad525", ""), "w1:pT")!;
    expect(await withAgentMeta(ev, transcript)).toEqual({ hook: "SubagentStop", sessionId: SID, pane: "w1:pT", cwd: "/Users/tkuser/Projects/momo", agentId: "afc12ebe2d71ad525" });
  });

  it("meta.json 이 있으면 끝에 설명이 붙는다(hook 의 agent_type 이 앞선다)", async () => {
    const { proj, transcript, writeMeta } = projectDir();
    writeMeta("ae459629a13ecbc78", { agentType: "general-purpose", description: "Deploy redesign to production", toolUseId: "toolu_x", spawnDepth: 1 });
    const ev = toHookEvent(stop(transcript, proj, "ae459629a13ecbc78", "general-purpose"), "w1:pT")!;
    expect(await withAgentMeta(ev, transcript)).toMatchObject({ agentId: "ae459629a13ecbc78", agentType: "general-purpose", agentDescription: "Deploy redesign to production" });
  });

  it("시작 때 meta.json 이 아직 없으면 설명 없음 → 끝 때는 읽어 붙인다", async () => {
    const { proj, transcript, writeMeta } = projectDir();
    const s = await withAgentMeta(toHookEvent(start(transcript, "aef58c21cb6190c70", "general-purpose"), "w1:pT")!, transcript);
    expect(s).toMatchObject({ hook: "SubagentStart", agentId: "aef58c21cb6190c70", agentType: "general-purpose" });
    expect(s.agentDescription).toBeUndefined();
    writeMeta("aef58c21cb6190c70", { agentType: "general-purpose", description: "Post-deploy verification" });
    const e = await withAgentMeta(toHookEvent(stop(transcript, proj, "aef58c21cb6190c70", "general-purpose"), "w1:pT")!, transcript);
    expect(e).toMatchObject({ hook: "SubagentStop", agentType: "general-purpose", agentDescription: "Post-deploy verification" });
  });

  it("기록 파일을 못 찾았거나 ID 가 이상하면 그대로", async () => {
    const { proj, transcript, writeMeta } = projectDir();
    writeMeta("a1", { description: "x" });
    const ev = toHookEvent(stop(transcript, proj, "a1", ""), null)!;
    expect(await withAgentMeta(ev, null)).toEqual(ev);
    expect(await withAgentMeta({ ...ev, agentId: "../a1" }, transcript)).toEqual({ ...ev, agentId: "../a1" });
  });
});
