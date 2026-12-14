// 두뇌 chat 길(O-51 ①): openai-compatible 도구 부르기 고리가 레지스트리 도구·문(tool-gate)·승인 서비스를 지나는지, cli 대화가 지난 턴을 붙이는지.
// 실제 runtime(AgentRuntime·ThreadSession)에 가짜 fetch·가짜 spawn 만 끼운다 — 바깥 서비스·CLI 를 부르지 않는다.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ottoTool, text, ToolRegistry } from "../agent/registry.ts";
import { AgentRuntime } from "../agent/runtime.ts";
import type { QueryFn, Turn, TurnEvent } from "../agent/session.ts";
import { ApprovalService } from "../approvals/service.ts";
import { loadConfig } from "../config.ts";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { MemoryStore } from "../memory/store.ts";
import { PolicyFile } from "../policy/policy.ts";
import { cliChatQuery, openAiChatQuery, registryToolDefs, type ChatBrainPort } from "./chat.ts";
import { CliProvider, type SpawnFn } from "./cli.ts";
import { OpenAiCompatibleProvider, type FetchFn } from "./openai.ts";
import { cliPreset } from "./presets.ts";
import { BrainService } from "./service.ts";
import { MemorySecrets } from "../memory-secrets.ts";

const finish = (turn: Turn) =>
  new Promise<TurnEvent>((resolve) =>
    turn.subscribe((e) => {
      if (e.type === "done" || e.type === "error") resolve(e);
    }),
  );

function registry(readCalls: string[]) {
  const r = new ToolRegistry();
  r.registerTools("fake", [
    ottoTool({ kind: "read", name: "fake_read", description: "읽기", input: { q: z.string() }, run: async ({ q }) => (readCalls.push(q), text(`읽음:${q}`)) }),
    ottoTool({
      kind: "write",
      name: "fake_write",
      description: "쓰기",
      action: "fake.write",
      input: { title: z.string() },
      propose: ({ title }) => ({ summary: `가짜 쓰기: ${title}`, detail: title, payload: { title } }),
    }),
  ]);
  return r;
}

/** 대본대로 답하는 가짜 chat/completions — 받은 몸을 남긴다 */
function scriptedFetch(script: unknown[]) {
  const bodies: Record<string, unknown>[] = [];
  const f: FetchFn = async (_url, init) => {
    bodies.push(JSON.parse(init.body) as Record<string, unknown>);
    const next = script.shift() ?? { choices: [{ message: { content: "(대본 끝)" } }] };
    return { ok: true, status: 200, text: async () => JSON.stringify(next) };
  };
  return { f, bodies };
}

const toolCall = (id: string, name: string, args: unknown) => ({
  choices: [{ message: { content: null, tool_calls: [{ id, type: "function", function: { name, arguments: JSON.stringify(args) } }] }, finish_reason: "tool_calls" }],
});
const say = (content: string) => ({ choices: [{ message: { content }, finish_reason: "stop" }] });

function setup(brain: (reg: ToolRegistry) => ChatBrainPort) {
  const dataDir = mkdtempSync(path.join(tmpdir(), "otto-brain-chat-"));
  const policyFile = path.join(dataDir, "policy.yaml");
  writeFileSync(policyFile, "");
  const cfg = loadConfig({ OTTO_DATA_DIR: dataDir });
  const repo = new Repo(openDb(":memory:"));
  const bus = new EventBus(repo);
  const approvals = new ApprovalService({ repo, bus, policy: new PolicyFile(policyFile) });
  const executed: unknown[] = [];
  approvals.register({ id: "fake.write", kind: "write", label: "가짜 쓰기", execute: async (p) => (executed.push(p), { text: "만들었어요" }) });
  const reads: string[] = [];
  const tools = registry(reads);
  const sdkCalls: unknown[] = [];
  const sdk: QueryFn = (p) => {
    sdkCalls.push(p);
    throw new Error("SDK 를 부르면 안 됨");
  };
  const runtime = new AgentRuntime({ cfg, repo, bus, memory: new MemoryStore(path.join(dataDir, "memory")), queryFn: sdk, tools, approvals, chatBrain: brain(tools) });
  return { repo, runtime, reads, executed, sdkCalls, dataDir };
}

describe("openai-compatible 대화(도구 부르기 고리)", () => {
  it("레지스트리 도구를 JSON Schema 로 넘기고, 읽기 도구는 바로·쓰기 도구는 승인 카드로 — SDK 는 안 부른다", async () => {
    const { f, bodies } = scriptedFetch([
      toolCall("c1", "mcp__fake__fake_read", { q: "일정" }),
      toolCall("c2", "mcp__fake__fake_write", { title: "회의 잡기" }),
      say("읽고 승인 카드를 올렸어요."),
    ]);
    const provider = new OpenAiCompatibleProvider({ label: "xAI Grok", baseUrl: "https://api.x.ai/v1", model: "grok-test", apiKey: async () => "test-key-not-real", fetch: f });
    const { repo, runtime, reads, executed, sdkCalls } = setup(() => ({ queryFor: (ctx) => openAiChatQuery(provider, ctx) }));
    const thread = repo.createThread("시험");
    const done = await finish(runtime.send(thread, "내일 회의 잡아 줘"));
    expect(done).toMatchObject({ type: "done", content: "읽고 승인 카드를 올렸어요.", model: "grok-test" });
    expect(done.type === "done" && done.tools?.map((t) => t.name)).toEqual(["mcp__fake__fake_read", "mcp__fake__fake_write"]);
    expect(reads).toEqual(["일정"]);
    // 쓰기는 실행되지 않고 승인 대기(정책 기본 ask)
    expect(executed).toEqual([]);
    expect(repo.listApprovals({ threadId: thread.id, status: "pending", limit: 10 }).map((a) => a.summary)).toEqual(["가짜 쓰기: 회의 잡기"]);
    expect(sdkCalls).toHaveLength(0);
    // 첫 요청: 도구 정의 둘(zod → JSON Schema), 시스템 지시 먼저
    const tools = bodies[0]!.tools as { function: { name: string; parameters: { properties: Record<string, unknown>; required?: string[] } } }[];
    expect(tools.map((t) => t.function.name)).toEqual(["mcp__fake__fake_read", "mcp__fake__fake_write"]);
    expect(tools[0]!.function.parameters.properties).toHaveProperty("q");
    expect(tools[0]!.function.parameters.required).toEqual(["q"]);
    expect((bodies[0]!.messages as { role: string }[])[0]!.role).toBe("system");
    // 셋째 요청에는 두 도구 결과가 tool 메시지로 들어 있다
    const third = bodies[2]!.messages as { role: string; content: string }[];
    expect(third.filter((m) => m.role === "tool").map((m) => m.content)).toEqual(["읽음:일정", "승인 요청을 올렸어요(아직 실행 안 됨): 가짜 쓰기: 회의 잡기"]);
    // 저장된 답 메시지
    expect(repo.messagesSince(thread.id, null).at(-1)).toMatchObject({ role: "assistant", content: "읽고 승인 카드를 올렸어요.", status: "complete", model: "grok-test" });
  });

  it("입력이 zod 검사에 걸리면 도구를 부르지 않고 오류 결과를 모델에 돌려준다", async () => {
    const { f, bodies } = scriptedFetch([toolCall("c1", "mcp__fake__fake_read", { q: 3 }), say("다시 할게요")]);
    const provider = new OpenAiCompatibleProvider({ label: "x", baseUrl: "https://example.invalid/v1", model: "m", apiKey: async () => "test-key-not-real", fetch: f });
    const { repo, runtime, reads } = setup(() => ({ queryFor: (ctx) => openAiChatQuery(provider, ctx) }));
    const done = await finish(runtime.send(repo.createThread("시험"), "읽어"));
    expect(done).toMatchObject({ type: "done", content: "다시 할게요" });
    expect(reads).toEqual([]);
    const toolMsg = (bodies[1]!.messages as { role: string; content: string }[]).find((m) => m.role === "tool")!;
    expect(toolMsg.content).toMatch(/도구 입력이 틀림/);
  });

  it("문(tool-gate)이 막는 이름(등록 안 된 도구)은 부르지 않는다", async () => {
    const { f, bodies } = scriptedFetch([toolCall("c1", "Bash", { command: "ls" }), say("못 했어요")]);
    const provider = new OpenAiCompatibleProvider({ label: "x", baseUrl: "https://example.invalid/v1", model: "m", apiKey: async () => "test-key-not-real", fetch: f });
    const { repo, runtime } = setup(() => ({ queryFor: (ctx) => openAiChatQuery(provider, ctx) }));
    await finish(runtime.send(repo.createThread("시험"), "ls 해"));
    const toolMsg = (bodies[1]!.messages as { role: string; content: string }[]).find((m) => m.role === "tool")!;
    expect(toolMsg.content).toMatch(/없는 도구: Bash/);
  });

  it("열쇠가 없으면 턴이 API 오류(done isError)로 끝나고 SDK 는 안 부른다", async () => {
    const { f } = scriptedFetch([]);
    const provider = new OpenAiCompatibleProvider({ label: "xAI Grok", baseUrl: "https://api.x.ai/v1", model: "m", apiKey: async () => undefined, fetch: f });
    const { repo, runtime, sdkCalls } = setup(() => ({ queryFor: (ctx) => openAiChatQuery(provider, ctx) }));
    const done = await finish(runtime.send(repo.createThread("시험"), "안녕"));
    expect(done).toMatchObject({ type: "done", isError: true });
    expect(done.type === "done" && done.content).toMatch(/열쇠가 없어요/);
    expect(sdkCalls).toHaveLength(0);
  });

  it("queryFor 가 null 이면(claude-sdk) 원래 queryFn 을 쓴다", async () => {
    const { repo, runtime, sdkCalls } = setup(() => ({ queryFor: () => null }));
    // 가짜 SDK 는 부르면 바로 던진다 — 던짐이 곧 SDK 길을 탔다는 뜻
    expect(() => runtime.send(repo.createThread("시험"), "안녕")).toThrow(/SDK 를 부르면 안 됨/);
    expect(sdkCalls).toHaveLength(1);
  });
});

describe("cli 대화", () => {
  it("턴마다 CLI 를 한 번 — 둘째 턴은 지난 턴을 붙이고 MCP 설정을 붙인다", async () => {
    const calls: { args: string[]; stdin: string }[] = [];
    const sp: SpawnFn = async (_bin, args, o) => {
      calls.push({ args, stdin: o.stdin });
      return { code: 0, stdout: JSON.stringify({ result: `답${calls.length}`, is_error: false }), stderr: "" };
    };
    const provider = new CliProvider({ preset: cliPreset("claude")!, cwd: "/tmp", spawn: sp, env: () => ({}), mcpConfig: async () => "/d/mcp.json" });
    const { repo, runtime } = setup(() => ({ queryFor: () => cliChatQuery(provider, "claude") }));
    const thread = repo.createThread("시험");
    expect(await finish(runtime.send(thread, "첫 말"))).toMatchObject({ type: "done", content: "답1" });
    expect(await finish(runtime.send(thread, "둘째 말"))).toMatchObject({ type: "done", content: "답2" });
    expect(calls[0]!.stdin).not.toContain("<earlier_turns>");
    expect(calls[1]!.stdin).toContain("<earlier_turns>");
    expect(calls[1]!.stdin).toContain("답1");
    expect(calls[1]!.args).toContain("--mcp-config");
  });
});

describe("registryToolDefs", () => {
  it("함수 이름 규칙(64자) 밖 도구는 빼고 이름 → 도구 표를 만든다", () => {
    const r = new ToolRegistry();
    r.registerTools("g", [ottoTool({ kind: "read", name: "a".repeat(64), description: "긴 이름", input: {}, run: async () => text("x") }), ottoTool({ kind: "read", name: "ok", description: "d", input: {}, run: async () => text("x") })]);
    const { defs, byName } = registryToolDefs(r);
    expect(defs.map((d) => d.function.name)).toEqual(["mcp__g__ok"]);
    expect(byName.has("mcp__g__ok")).toBe(true);
  });
});

describe("BrainService.queryFor", () => {
  it("chat 이 claude-sdk(기본)면 null, openai-compatible 이면 대화 QueryFn", () => {
    const repo = new Repo(openDb(":memory:"));
    const svc = new BrainService({ cfg: { dataDir: mkdtempSync(path.join(tmpdir(), "otto-brain-q-")), machinePort: 28801 }, repo, secrets: new MemorySecrets() });
    const ctx = { threadId: "t", tools: new ToolRegistry(), toolCtx: { threadId: "t" }, invokeDeps: {} };
    expect(svc.queryFor(ctx)).toBeNull();
    svc.update({ chat: { provider: "openai-compatible", preset: "xai", model: "grok-test" } });
    expect(typeof svc.queryFor(ctx)).toBe("function");
  });
});
