// 서브 에이전트의 지금 도구(2026-11-01 G7): 기록 폴더 <세션>/subagents/agent-<id>.jsonl 끝의 마지막 tool_use → {id, tool, summary, at}.
// 요약은 대화 기록 규칙(toolSummary)과 같고, 도구 입력 원문·결과는 싣지 않는다. 못 읽은 것은 빠진다. live 명령 → onLive 에 세션·id 가 넘어간다.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { EMPTY_LIVE, LiveState, RelayToCore } from "@otto/shared";
import { EventBuffer } from "./buffer.ts";
import { CoreLink } from "./core-link.ts";
import { readLive, type LiveHerdr } from "./live.ts";
import { lastToolInLine, lastToolOf, readSubagentTools } from "./subagent-tools.ts";
import { toolSummary } from "./transcript.ts";

const SID = "0b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const SECRET_INPUT = "OLD-STRING-원문-9c1";
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const line = (o: unknown) => JSON.stringify(o);
const toolUse = (name: string, input: Record<string, unknown>, at: string) =>
  line({ type: "assistant", isSidechain: true, timestamp: at, message: { role: "assistant", content: [{ type: "text", text: "보겠습니다" }, { type: "tool_use", id: "tu1", name, input }] } });
const toolResult = (at: string) => line({ type: "user", isSidechain: true, timestamp: at, message: { role: "user", content: [{ type: "tool_result", tool_use_id: "tu1", content: "결과 원문" }] } });

function project() {
  const root = mkdtempSync(path.join(os.tmpdir(), "otto-subtools-"));
  dirs.push(root);
  const transcript = path.join(root, `${SID}.jsonl`);
  writeFileSync(transcript, "");
  const sub = path.join(root, SID, "subagents");
  mkdirSync(sub, { recursive: true });
  return { transcript, sub };
}

describe("서브 에이전트 기록에서 마지막 도구", () => {
  it("줄 하나: 마지막 tool_use 의 이름·요약(toolSummary 와 같음)·시각, 도구가 없거나 깨진 줄은 null", () => {
    const input = { file_path: "/Users/me/momo/apps/core/src/cc/service.ts", old_string: SECRET_INPUT, new_string: "x" };
    expect(lastToolInLine(toolUse("Edit", input, "2026-11-01T03:00:01.000Z"))).toEqual({ tool: "Edit", summary: toolSummary("Edit", input), at: "2026-11-01T03:00:01.000Z" });
    expect(lastToolInLine(toolUse("Edit", input, "t"))!.summary).toBe("~/momo/apps/core/src/cc/service.ts");
    expect(lastToolInLine(toolResult("t"))).toBeNull();
    expect(lastToolInLine('{"tool_use": 깨짐')).toBeNull();
  });

  it("파일 끝에서 거꾸로: 결과 줄 뒤에 있어도 마지막 tool_use, 끝줄이 덜 쓰였어도 괜찮다. 256KB 뒤에 묻혀도 2MB 까지 찾는다", async () => {
    const { sub } = project();
    const f = path.join(sub, "agent-a1.jsonl");
    writeFileSync(f, [toolUse("Read", { file_path: "/a/b.ts" }, "t1"), toolUse("Grep", { pattern: "toolSummary", path: "/Users/me/momo" }, "t2"), toolResult("t3"), '{"type":"assis'].join("\n"));
    expect(await lastToolOf(f)).toEqual({ tool: "Grep", summary: "toolSummary ~/momo", at: "t2" });
    const big = path.join(sub, "agent-b2.jsonl");
    writeFileSync(big, [toolUse("Bash", { command: "pnpm test", description: "시험" }, "t1"), ...Array.from({ length: 400 }, () => toolResult("t").padEnd(1000, " "))].join("\n"));
    expect(await lastToolOf(big)).toEqual({ tool: "Bash", summary: "시험 — pnpm test", at: "t1" });
  });

  it("세션 기록 옆 subagents 폴더에서 id 마다(agent- 앞붙이 있어도), 없는 파일·도구 없는 파일·모양이 틀린 id 는 뺀다. 입력 원문은 싣지 않는다", async () => {
    const { transcript, sub } = project();
    writeFileSync(path.join(sub, "agent-a1.jsonl"), toolUse("Edit", { file_path: "/x/y.ts", old_string: SECRET_INPUT, new_string: "z" }, "t1"));
    writeFileSync(path.join(sub, "agent-c3.jsonl"), toolResult("t"));
    writeFileSync(path.join(path.dirname(sub), "..", "secret.jsonl"), toolUse("Bash", { command: "cat" }, "t"));
    const out = await readSubagentTools(transcript, SID, ["a1", "agent-a1", "b2", "c3", "../../secret", "a1"]);
    expect(out).toEqual([
      { id: "a1", tool: "Edit", summary: "/x/y.ts", at: "t1" },
      { id: "agent-a1", tool: "Edit", summary: "/x/y.ts", at: "t1" },
    ]);
    expect(JSON.stringify(out)).not.toContain(SECRET_INPUT);
    for (const s of out) expect(LiveState.shape.subagents.unwrap().element.safeParse(s).success).toBe(true);
  });
});

describe("readLive + subagents", () => {
  const herdr: LiveHerdr = {
    paneInfo: async () => ({ agent: "claude", status: "working", tabId: null, workspaceId: null }),
    readVisibleAnsi: async () => "",
    readRecentText: async () => "",
  };
  it("읽는 함수를 주면 subagents 를 붙이고, 비었거나 실패하면 그 칸만 없다", async () => {
    const subs = [{ id: "a1", tool: "Read", summary: "/a", at: "t" }];
    expect(await readLive(herdr, "w1:p1", { subagents: async () => subs })).toEqual({ ok: true, live: { ...EMPTY_LIVE, subagents: subs } });
    expect(await readLive(herdr, "w1:p1", { subagents: async () => [] })).toEqual({ ok: true, live: EMPTY_LIVE });
    expect(
      await readLive(herdr, "w1:p1", {
        subagents: async () => {
          throw new Error("x");
        },
      }),
    ).toEqual({ ok: true, live: EMPTY_LIVE });
    expect(await readLive(herdr, "w1:p1")).toEqual({ ok: true, live: EMPTY_LIVE });
  });
});

describe("CoreLink: live 명령의 sessionId·agents → onLive", () => {
  class FakeWS extends EventTarget {
    static last: FakeWS;
    readyState = 1;
    sent: string[] = [];
    constructor(_url: string) {
      super();
      FakeWS.last = this;
      queueMicrotask(() => this.dispatchEvent(new Event("open")));
    }
    send(s: string) {
      this.sent.push(s);
    }
    close() {}
    receive(m: unknown) {
      this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(m) }));
    }
  }
  const noop = () => {};

  it("둘 다 있으면 넘기고, 없으면 예전처럼 pane 만. id 모양이 틀린 명령은 버린다", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "otto-subtools-buf-"));
    dirs.push(dir);
    const got: unknown[][] = [];
    const link = new CoreLink({
      url: "ws://x",
      host: "mbp",
      token: "t".repeat(40),
      version: "0",
      buffer: new EventBuffer(dir),
      WebSocketImpl: FakeWS as unknown as typeof WebSocket,
      handlers: {
        onReady: noop,
        onDown: noop,
        onDecision: noop,
        onPrompt: noop,
        onInterrupt: noop,
        onWorktreeRemove: noop,
        onSessionExit: noop,
        onTranscript: noop,
        onShell: noop,
        onSession: noop,
        onTrust: noop,
        onStatusDoc: noop,
        onRefresh: noop,
        onCommands: noop,
        onDocs: noop,
        onLive: (...a) => void got.push(a),
      },
    });
    link.start();
    await new Promise((r) => setTimeout(r, 0));
    FakeWS.last.receive({ t: "welcome", lastSeq: 0 });
    FakeWS.last.receive({ t: "live", cmdId: "c1", pane: "w1:p1", sessionId: SID, agents: ["a1", "b2"] });
    FakeWS.last.receive({ t: "live", cmdId: "c2", pane: "w1:p1" });
    FakeWS.last.receive({ t: "live", cmdId: "c3", pane: "w1:p1", sessionId: SID, agents: ["../x"] });
    await new Promise((r) => setTimeout(r, 0));
    expect(got).toEqual([
      ["c1", "w1:p1", { sessionId: SID, agents: ["a1", "b2"] }],
      ["c2", "w1:p1", undefined],
    ]);
    // 답 모양(live.result + subagents)은 core 스키마에 맞는다
    const ok = RelayToCore.safeParse({ t: "live.result", cmdId: "c1", ok: true, live: { ...EMPTY_LIVE, subagents: [{ id: "a1", tool: "Read", summary: "", at: "" }] } });
    expect(ok.success).toBe(true);
    link.stop();
  });
});
