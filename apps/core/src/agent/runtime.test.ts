import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Options, Query, SDKMessage, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../config.ts";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { MemoryStore } from "../memory/store.ts";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { ottoTool, text, ToolRegistry } from "./registry.ts";
import { AgentRuntime } from "./runtime.ts";
import type { Turn, TurnEvent } from "./session.ts";

/** 가짜 SDK: 사용자 메시지마다 "echo:<본문>" 을 두 조각으로 스트리밍하고 result 로 끝낸다. */
/** 가짜 SDK 가 받은 사용자 메시지 원문(맥락 머리 포함) */
let prompts: string[] = [];
function fakeQuery(calls: Options[], opts: { failOn?: string; missing?: Set<string> } = {}) {
  return ({ prompt, options }: { prompt: AsyncIterable<SDKUserMessage>; options: Options }): Query => {
    calls.push(options);
    let closed = false;
    async function* gen(): AsyncGenerator<SDKMessage, void> {
      yield { type: "system", subtype: "init", model: "fake-model" } as unknown as SDKMessage;
      for await (const m of prompt) {
        if (closed) return;
        // 세션 기록 파일이 없는 resume(SDK 0.3.300 실제 모양: result error_during_execution → 던짐)
        if (options.resume && opts.missing?.has(options.resume)) {
          const err = `No conversation found with session ID: ${options.resume}`;
          yield { type: "result", subtype: "error_during_execution", is_error: true, errors: [err], total_cost_usd: 0 } as unknown as SDKMessage;
          throw new Error(`Claude Code returned an error result: ${err}`);
        }
        prompts.push(String(m.message.content));
        const body = String(m.message.content).split("\n\n").at(-1)!;
        if (opts.failOn && body === opts.failOn) throw new Error("boom");
        const ev = (event: unknown) =>
          ({ type: "stream_event", event, parent_tool_use_id: null, uuid: "u", session_id: "s" }) as unknown as SDKMessage;
        yield ev({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
        yield ev({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "echo:" } });
        yield ev({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: body } });
        yield { type: "result", subtype: "success", result: `echo:${body}`, total_cost_usd: 0 } as unknown as SDKMessage;
      }
    }
    const g = gen() as Query;
    g.close = () => {
      closed = true;
    };
    g.interrupt = async () => {};
    return g;
  };
}

const finish = (turn: Turn) =>
  new Promise<TurnEvent>((resolve) =>
    turn.subscribe((e) => {
      if (e.type === "done" || e.type === "error") resolve(e);
    }),
  );

let repo: Repo;
let runtime: AgentRuntime;
let calls: Options[];
let cfg: ReturnType<typeof loadConfig>;

function setup(env: Record<string, string> = {}, failOn?: string, tools?: ToolRegistry) {
  const dataDir = mkdtempSync(path.join(tmpdir(), "otto-rt-"));
  cfg = loadConfig({ OTTO_DATA_DIR: dataDir, ...env });
  repo = new Repo(openDb(":memory:"));
  calls = [];
  prompts = [];
  runtime = new AgentRuntime({
    ...(tools ? { tools } : {}),
    cfg,
    repo,
    bus: new EventBus(repo),
    memory: new MemoryStore(path.join(dataDir, "memory")),
    queryFn: fakeQuery(calls, failOn ? { failOn } : {}),
  });
}

beforeEach(() => setup());
afterEach(() => runtime.shutdown());

describe("thread ↔ SDK 세션 매핑", () => {
  it("첫 열기는 thread 의 sdkSessionId 로 새 세션, 첫 턴 후 started 로 표시", async () => {
    const t = repo.createThread();
    const done = await finish(runtime.send(t, "안녕"));
    expect(done).toMatchObject({ type: "done", content: "echo:안녕", model: "fake-model" });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.sessionId).toBe(t.sdkSessionId);
    expect(calls[0]!.resume).toBeUndefined();
    expect(repo.getThread(t.id)!.sdkSessionStarted).toBe(true);
  });

  it("같은 thread 의 두 번째 메시지는 프로세스를 재사용(warm)", async () => {
    const t = repo.createThread();
    await finish(runtime.send(t, "1"));
    const second = await finish(runtime.send(t, "2"));
    expect(calls).toHaveLength(1);
    expect(second.type === "done" && second.meta.warm).toBe(true);
  });

  it("세션이 닫힌 뒤(재시작 포함)에는 같은 ID 로 resume", async () => {
    const t = repo.createThread();
    await finish(runtime.send(t, "1"));
    runtime.shutdown();
    // core 재시작을 흉내: 새 runtime, 같은 DB
    const r2 = new AgentRuntime({
      cfg: loadConfig({ OTTO_DATA_DIR: mkdtempSync(path.join(tmpdir(), "otto-rt-")) }),
      repo,
      bus: new EventBus(repo),
      memory: new MemoryStore(mkdtempSync(path.join(tmpdir(), "otto-mem-"))),
      queryFn: fakeQuery(calls),
    });
    await finish(r2.send(repo.getThread(t.id)!, "2"));
    expect(calls).toHaveLength(2);
    expect(calls[1]!.resume).toBe(t.sdkSessionId);
    expect(calls[1]!.sessionId).toBeUndefined();
    r2.shutdown();
  });

  it("계정을 바꾸면 답하던 대화도 그 턴 뒤 다음 메시지에 새 열쇠로 다시 연다(resume) — 계정 전환 C2", async () => {
    const t = repo.createThread();
    cfg.claudeOauthToken = "key-A";
    const first = runtime.send(t, "1");
    cfg.claudeOauthToken = "key-B";
    expect(runtime.recycleIdle()).toBe(0); // 일하는 중이라 지금은 못 닫음(계정 전환 표시만)
    await finish(first);
    await finish(runtime.send(repo.getThread(t.id)!, "2"));
    expect(calls).toHaveLength(2);
    expect(calls[1]!.resume).toBe(t.sdkSessionId);
    expect(calls[1]!.env?.CLAUDE_CODE_OAUTH_TOKEN).toBe("key-B");
    // 그 뒤 계정을 안 바꾸면 다시 열지 않는다
    await finish(runtime.send(repo.getThread(t.id)!, "3"));
    expect(calls).toHaveLength(2);
  });

  it("assistant 메시지가 저장된다", async () => {
    const t = repo.createThread();
    await finish(runtime.send(t, "저장"));
    const msgs = repo.listMessages(t.id);
    expect(msgs.at(-1)).toMatchObject({ role: "assistant", content: "echo:저장", status: "complete", model: "fake-model" });
  });

  it("턴 진행 중 같은 thread 에 또 보내면 거부", () => {
    const t = repo.createThread();
    runtime.send(t, "느린 요청");
    expect(() => runtime.send(t, "또")).toThrow("thread_busy");
  });

  it("바깥 턴 도중 다른 말이 thread_busy 로 거절돼도 그 턴의 봉인(external)은 그대로(O-75)", async () => {
    const t = repo.createThread();
    const turn = runtime.send(t, "바깥 말", { external: { client: "Duet" } });
    expect(runtime.externalOf(t.id)).toEqual({ client: "Duet" });
    expect(() => runtime.send(t, "또")).toThrow("thread_busy");
    expect(runtime.externalOf(t.id)).toEqual({ client: "Duet" });
    await finish(turn);
    expect(runtime.externalOf(t.id)).toBeNull();
  });

  it("열린 세션 수 상한을 넘으면 가장 오래 쉰 세션을 닫는다", async () => {
    setup({ OTTO_AGENT_MAX_OPEN: "2" });
    for (const name of ["a", "b", "c"]) await finish(runtime.send(repo.createThread(), name));
    expect(runtime.openCount).toBe(2);
  });

  it("SDK 가 죽으면 턴은 error 로 끝나고 다음 메시지는 새 프로세스로 resume", async () => {
    setup({}, "죽어");
    const t = repo.createThread();
    await finish(runtime.send(t, "살아"));
    const err = await finish(runtime.send(repo.getThread(t.id)!, "죽어"));
    expect(err.type).toBe("error");
    expect(repo.listMessages(t.id).at(-1)!.status).toBe("error");
    await new Promise((r) => setTimeout(r, 10));
    await finish(runtime.send(repo.getThread(t.id)!, "다시"));
    expect(calls.at(-1)!.resume).toBe(t.sdkSessionId);
  });

  it("resume 할 세션 기록이 없으면(「No conversation found」) 같은 턴을 새 세션으로 다시 열어 답하고 sdk_session_id 가 바뀐다 — C2-1", async () => {
    const missing = new Set<string>();
    runtime.shutdown();
    const dataDir = mkdtempSync(path.join(tmpdir(), "otto-rt-"));
    runtime = new AgentRuntime({
      cfg: loadConfig({ OTTO_DATA_DIR: dataDir }),
      repo,
      bus: new EventBus(repo),
      memory: new MemoryStore(path.join(dataDir, "memory")),
      queryFn: fakeQuery(calls, { missing }),
    });
    const t = repo.createThread();
    repo.addMessage({ threadId: t.id, role: "user", content: "지난주 치과 얘기", status: "complete", model: null, meta: null });
    repo.addMessage({ threadId: t.id, role: "assistant", content: "목요일 3시로 잡았어요", status: "complete", model: null, meta: null });
    repo.markSessionStarted(t.id);
    missing.add(t.sdkSessionId);
    repo.addMessage({ threadId: t.id, role: "user", content: "그거 이어서", status: "complete", model: null, meta: null });
    const done = await finish(runtime.send(repo.getThread(t.id)!, "그거 이어서"));
    expect(done).toMatchObject({ type: "done", content: "echo:그거 이어서" });
    expect(calls).toHaveLength(2);
    expect(calls[0]!.resume).toBe(t.sdkSessionId);
    const now = repo.getThread(t.id)!;
    expect(now.sdkSessionId).not.toBe(t.sdkSessionId);
    expect(calls[1]!.resume).toBeUndefined();
    expect(calls[1]!.sessionId).toBe(now.sdkSessionId);
    expect(now.sdkSessionStarted).toBe(true);
    // 씨앗: 이 대화의 DB 최근 원문(이번 말은 빼고)
    const sys = String(calls[1]!.systemPrompt);
    expect(sys).toContain("<recent_conversation>");
    expect(sys).toContain("목요일 3시로 잡았어요");
    expect(sys).not.toContain("그거 이어서");
    // 오류 답은 저장되지 않고 다시 보낸 턴의 답만
    const msgs = repo.listMessages(t.id);
    expect(msgs.filter((m) => m.status === "error")).toHaveLength(0);
    expect(msgs.at(-1)).toMatchObject({ role: "assistant", content: "echo:그거 이어서", status: "complete" });
    // 다음 메시지는 새 세션을 그대로 이어 쓰고(warm), 씨앗은 한 번만
    await finish(runtime.send(repo.getThread(t.id)!, "또"));
    expect(calls).toHaveLength(2);
  });

  it("격리 옵션: 설정 소스·skills 끔, 지정 cwd(데이터 폴더 agent-workdir), 내장 도구는 웹 읽기 둘만(11-10), 하위 프로세스 CLAUDE_CONFIG_DIR 분리", () => {
    const o = runtime.buildOptions(repo.createThread());
    expect(o.settingSources).toEqual([]);
    expect(o.cwd).toBe(path.join(cfg.dataDir, "agent-workdir"));
    expect(runtime.workDir).toBe(o.cwd);
    expect(o.model).toBe(cfg.models.chat);
    expect(o.tools).toEqual(["WebSearch", "WebFetch"]);
    expect(o.skills).toEqual([]);
    expect(o.strictMcpConfig).toBe(true);
    expect(o.env!.CLAUDE_CONFIG_DIR).toMatch(/claude-config$/);
    expect(o.env!.ENABLE_CLAUDEAI_MCP_SERVERS).toBe("false");
    expect(o.env).not.toHaveProperty("ANTHROPIC_API_KEY");
  });
});

describe("도구 레지스트리(U04)", () => {
  it("도구 0개: 도구 서버 없이 턴이 돌고, 게이트는 웹 읽기 둘 말고 모두 거부", async () => {
    const t = repo.createThread();
    const done = await finish(runtime.send(t, "도구 없이"));
    expect(done).toMatchObject({ type: "done", content: "echo:도구 없이" });
    expect(calls[0]!.mcpServers).toEqual({});
    const gate = calls[0]!.canUseTool!;
    const sig = { signal: new AbortController().signal, suggestions: [], toolUseID: "x" } as never;
    expect((await gate("WebSearch", {}, sig))?.behavior).toBe("allow");
    expect((await gate("mcp__memory__memory_append", {}, sig))?.behavior).toBe("deny");
    expect((await gate("Bash", {}, sig))?.behavior).toBe("deny");
  });

  it("등록한 묶음은 그 대화의 도구 서버가 되고, 묶음 안내가 시스템 지시에 들어간다", async () => {
    runtime.shutdown();
    const tools = new ToolRegistry();
    tools.registerTools("fake", [ottoTool({ kind: "read", name: "fake_read", description: "읽기", input: { q: z.string() }, run: async () => text("ok") })], { guide: "가짜 묶음 안내 글" });
    setup({}, undefined, tools);
    const o = runtime.buildOptions(repo.createThread());
    expect(Object.keys(o.mcpServers ?? {})).toEqual(["fake"]);
    expect(String(o.systemPrompt)).toContain("가짜 묶음 안내 글");
    const sig = { signal: new AbortController().signal, suggestions: [], toolUseID: "x" } as never;
    expect((await o.canUseTool!("mcp__fake__fake_read", {}, sig))?.behavior).toBe("allow");
  });

  it("runtime.ts 는 cc·google·listen·projects·nanalog 를 import 하지 않는다(grep)", () => {
    const src = readFileSync(path.join(import.meta.dirname, "runtime.ts"), "utf8");
    const imports = src.split("\n").filter((l) => /^\s*import\b|from\s+["']/.test(l));
    expect(imports.length).toBeGreaterThan(5);
    for (const l of imports) expect(l).not.toMatch(/cc\/|google|listen|projects|nanalog|connector-claude-code/i);
  });
});

describe("「오토야」 턴(U29)", () => {
  it("wake 로 보낸 턴 동안만 wakeOf 가 그 말을 돌려주고(쓰기 도구의 ToolCtx.wake), 끝나거나 보통 턴이면 null", async () => {
    const t = repo.createThread();
    const wake = { utterance: "오토야 내일 15:00 치과 넣어", via: "input" as const };
    const turn = runtime.send(t, "내일 15:00 치과 넣어", { wake });
    expect(runtime.wakeOf(t.id)).toEqual(wake);
    await finish(turn);
    expect(runtime.wakeOf(t.id)).toBeNull();
    const plain = runtime.send(t, "고마워");
    expect(runtime.wakeOf(t.id)).toBeNull();
    await finish(plain);
  });

  it("레지스트리: ctx.wake 가 있으면 쓰기 도구는 wakeWrite 로(카드 대신), 없거나 wakeWrite 가 null 이면 보통 길", async () => {
    const tools = new ToolRegistry();
    tools.registerTools("fake", [
      ottoTool({ kind: "write", name: "fake_add", action: "fake.add", description: "쓰기", input: { q: z.string() }, propose: ({ q }) => ({ summary: `넣기: ${q}`, detail: "", payload: { q } }) }),
    ]);
    const seen: unknown[] = [];
    const wakeWrite = async (action: string, p: { summary: string }, c: { threadId: string; wake: unknown }) => (seen.push([action, p.summary, c]), text("바로 실행"));
    const wake = { utterance: "오토야 넣어", via: "glass" as const };
    expect((await tools.invoke("fake", "fake_add", { q: "a" }, { threadId: "t1", wake: () => wake }, { wakeWrite })).content[0]!.text).toBe("바로 실행");
    expect(seen).toEqual([["fake.add", "넣기: a", { threadId: "t1", wake }]]);
    // wake 없음 → 승인 서비스 길(여기선 서비스가 없어 오류 글)
    expect((await tools.invoke("fake", "fake_add", { q: "b" }, { threadId: "t1", wake: () => null }, { wakeWrite })).content[0]!.text).toContain("승인 서비스가 없어");
    expect(seen).toHaveLength(1);
    // wakeWrite 가 null(그 행동을 모름) → 보통 길
    expect((await tools.invoke("fake", "fake_add", { q: "c" }, { threadId: "t1", wake: () => wake }, { wakeWrite: async () => null })).content[0]!.text).toContain("승인 서비스가 없어");
  });
});

describe("턴 머리 맥락(U04)", () => {
  it("대화 시트의 탭·화면(view)이 첫 사용자 메시지 앞머리 <view> 에 들어간다(본문보다 앞)", async () => {
    const t = repo.createThread();
    await finish(runtime.send(t, "이거 언제까지야?", { view: { tab: "오늘", screen: "할 일 · 보고서 초안" } }));
    const first = prompts[0]!;
    expect(first.startsWith("<context>")).toBe(true);
    expect(first).toContain("<view>지금 보는 탭: 오늘 · 화면: 할 일 · 보고서 초안</view>");
    expect(first.indexOf("<view>")).toBeLessThan(first.indexOf("이거 언제까지야?"));
    // 저장되는 사용자 메시지·답에는 머리가 없다(본문만 돌려받음)
    await finish(runtime.send(repo.getThread(t.id)!, "보통 말"));
    expect(prompts[1]).not.toContain("<view>");
  });

  it("코치 자리 턴(briefing·review·midweek)만 <coach> 지시가 붙고 보통 턴·report 에는 없다", async () => {
    const t = repo.createThread();
    await finish(runtime.send(t, "보통"));
    await finish(runtime.send(repo.getThread(t.id)!, "소식", { kind: "report" }));
    await finish(runtime.send(repo.getThread(t.id)!, "아침", { kind: "briefing" }));
    await finish(runtime.send(repo.getThread(t.id)!, "주말", { kind: "review" }));
    await finish(runtime.send(repo.getThread(t.id)!, "수요일", { kind: "midweek" }));
    expect(prompts[0]).not.toContain("<coach");
    expect(prompts[1]).not.toContain("<coach");
    expect(prompts[2]).toContain('<coach seat="브리핑">');
    expect(prompts[3]).toContain('<coach seat="돌아보기">');
    expect(prompts[4]).toContain('<coach seat="주 중반 점검">');
    // 시스템 지시는 세션 하나 동안 그대로(코치 턴이어도 다시 열지 않음)
    expect(calls).toHaveLength(1);
    const metas = repo.listMessages(t.id).filter((m) => m.role === "assistant").map((m) => m.meta?.coach ?? null);
    expect(metas).toEqual([null, null, "briefing", "review", "midweek"]);
  });
});
