// 두뇌 제공자(O-51 ①): openai-compatible(가짜 fetch)·cli(가짜 spawn). 바깥 서비스·진짜 CLI 를 부르지 않는다. 열쇠는 가짜 글.
import { describe, expect, it } from "vitest";
import { ModelError } from "../agent/ask.ts";
import { cliEnv, CliProvider, findOnPath, type SpawnFn } from "./cli.ts";
import { OpenAiCompatibleProvider, type FetchFn } from "./openai.ts";
import { cliPreset } from "./presets.ts";

const FAKE_KEY = "test-key-not-real";

function fakeFetch(reply: (body: Record<string, unknown>) => { status?: number; body: unknown }) {
  const calls: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
  const f: FetchFn = async (url, init) => {
    const body = JSON.parse(init.body) as Record<string, unknown>;
    calls.push({ url, headers: init.headers, body });
    const r = reply(body);
    return { ok: (r.status ?? 200) < 400, status: r.status ?? 200, text: async () => JSON.stringify(r.body) };
  };
  return { f, calls };
}

const answer = (content: string) => ({ choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }] });

describe("openai-compatible 제공자", () => {
  const make = (f: FetchFn, key: string | undefined = FAKE_KEY) =>
    new OpenAiCompatibleProvider({ label: "xAI Grok", baseUrl: "https://api.x.ai/v1/", model: "grok-test", apiKey: async () => key, fetch: f });

  it("ask: chat/completions 로 지시·묻는 글·모델·Bearer 열쇠를 보내고 답 글을 돌려준다", async () => {
    const { f, calls } = fakeFetch(() => ({ body: answer("안녕하세요") }));
    expect(await make(f).ask({ system: "지시", prompt: "물음" })).toBe("안녕하세요");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://api.x.ai/v1/chat/completions");
    expect(calls[0]!.headers.authorization).toBe(`Bearer ${FAKE_KEY}`);
    expect(calls[0]!.body).toMatchObject({ model: "grok-test", messages: [{ role: "system", content: "지시" }, { role: "user", content: "물음" }] });
    expect(calls[0]!.body).not.toHaveProperty("tools");
  });

  it("askJson: response_format json_schema 를 보내고 지시에 스키마를 적으며, 울타리 친 JSON 도 읽는다", async () => {
    const schema = { type: "object", properties: { ko: { type: "string" } }, required: ["ko"] };
    const { f, calls } = fakeFetch(() => ({ body: answer('```json\n{"ko":"번역"}\n```') }));
    expect(await make(f).askJson({ system: "지시", prompt: "물음", schema })).toEqual({ ko: "번역" });
    expect(calls[0]!.body.response_format).toEqual({ type: "json_schema", json_schema: { name: "answer", schema, strict: false } });
    expect(JSON.stringify(calls[0]!.body.messages)).toContain('\\"required\\":[\\"ko\\"]');
  });

  it("askJson: JSON 이 아니면 null", async () => {
    const { f } = fakeFetch(() => ({ body: answer("모르겠어요") }));
    expect(await make(f).askJson({ system: "s", prompt: "p", schema: { type: "object" } })).toBeNull();
  });

  it("열쇠가 없으면 부르지 않고 ModelError", async () => {
    const { f, calls } = fakeFetch(() => ({ body: answer("x") }));
    await expect(make(f, "").ask({ system: "s", prompt: "p" })).rejects.toThrow(/열쇠가 없어요/);
    expect(calls).toHaveLength(0);
  });

  it("HTTP 429 는 한도 ModelError, 오류 글에 열쇠가 실리지 않는다", async () => {
    const { f } = fakeFetch(() => ({ status: 429, body: { error: { message: "Rate limit exceeded" } } }));
    const e = await make(f)
      .ask({ system: "s", prompt: "p" })
      .catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ModelError);
    expect((e as ModelError).limit).toBe(true);
    expect((e as ModelError).message).not.toContain(FAKE_KEY);
  });

  it("도구 부름 답을 읽는다(complete)", async () => {
    const { f } = fakeFetch(() => ({
      body: { choices: [{ message: { content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "mcp__fake__fake_read", arguments: '{"q":"a"}' } }] }, finish_reason: "tool_calls" }] },
    }));
    const r = await make(f).complete({ messages: [{ role: "user", content: "x" }] });
    expect(r.content).toBe("");
    expect(r.toolCalls).toEqual([{ id: "c1", type: "function", function: { name: "mcp__fake__fake_read", arguments: '{"q":"a"}' } }]);
  });
});

function fakeSpawn(stdout: string, code = 0, stderr = "") {
  const calls: { bin: string; args: string[]; stdin: string; env: Record<string, string | undefined> }[] = [];
  const sp: SpawnFn = async (bin, args, o) => {
    calls.push({ bin, args, stdin: o.stdin, env: o.env });
    return { code, stdout, stderr };
  };
  return { sp, calls };
}

describe("cli 제공자", () => {
  it("claude 프리셋: SDK 와 같은 깃발(-p json · 도구 끔 · 설정 안 읽음)로 부르고, 묻는 글은 표준입력", async () => {
    const { sp, calls } = fakeSpawn(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "답" }));
    const p = new CliProvider({ preset: cliPreset("claude")!, model: "sonnet", cwd: "/tmp", spawn: sp, env: () => ({ PATH: "/bin" }) });
    expect(await p.ask({ system: "지시", prompt: "비밀 물음" })).toBe("답");
    const c = calls[0]!;
    expect(c.bin).toBe("claude");
    expect(c.args).toEqual(["-p", "--output-format", "json", "--system-prompt", "지시", "--tools", "", "--setting-sources", "", "--strict-mcp-config", "--no-session-persistence", "--model", "sonnet"]);
    expect(c.stdin).toBe("비밀 물음");
    expect(c.args.join(" ")).not.toContain("비밀 물음");
  });

  it("claude 프리셋 JSON: --json-schema 를 넘기고 structured_output 을 쓴다(없으면 result 글에서 꺼냄)", async () => {
    const schema = { type: "object", properties: { picks: { type: "array" } } };
    const a = fakeSpawn(JSON.stringify({ type: "result", is_error: false, result: "", structured_output: { picks: ["a"] } }));
    const p = new CliProvider({ preset: cliPreset("claude")!, cwd: "/tmp", spawn: a.sp, env: () => ({}) });
    expect(await p.askJson({ system: "s", prompt: "p", schema })).toEqual({ picks: ["a"] });
    expect(a.calls[0]!.args).toContain("--json-schema");
    expect(a.calls[0]!.args[a.calls[0]!.args.indexOf("--json-schema") + 1]).toBe(JSON.stringify(schema));
    const b = fakeSpawn(JSON.stringify({ type: "result", is_error: false, result: '여기요 {"picks":["b"]}' }));
    expect(await new CliProvider({ preset: cliPreset("claude")!, cwd: "/tmp", spawn: b.sp, env: () => ({}) }).askJson({ system: "s", prompt: "p", schema })).toEqual({ picks: ["b"] });
  });

  it("claude 프리셋: is_error 결과(한도 글)는 한도 ModelError", async () => {
    const { sp } = fakeSpawn(JSON.stringify({ type: "result", is_error: true, result: "You've hit your session limit · resets 6:30pm" }), 1);
    const e = await new CliProvider({ preset: cliPreset("claude")!, cwd: "/tmp", spawn: sp, env: () => ({}) })
      .ask({ system: "s", prompt: "p" })
      .catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ModelError);
    expect((e as ModelError).limit).toBe(true);
  });

  it("claude 프리셋 도구: withTools 면 MCP 설정 파일과 mcp__otto 허용을 붙인다(한 번 묻기에는 안 붙임)", async () => {
    const { sp, calls } = fakeSpawn(JSON.stringify({ result: "ok", is_error: false }));
    const p = new CliProvider({ preset: cliPreset("claude")!, cwd: "/tmp", spawn: sp, env: () => ({}), mcpConfig: async () => "/data/brain/mcp.json" });
    expect(p.tools).toBe(true);
    await p.ask({ system: "s", prompt: "p" });
    expect(calls[0]!.args).not.toContain("--mcp-config");
    await p.run({ system: "s", prompt: "p" }, undefined, { withTools: true });
    expect(calls[1]!.args.slice(-4)).toEqual(["--mcp-config", "/data/brain/mcp.json", "--allowedTools", "mcp__otto"]);
  });

  it("opencode 프리셋: run --format default · --model, 지시는 묻는 글 앞에, 도구 없음", async () => {
    const { sp, calls } = fakeSpawn("  답 글\n");
    const p = new CliProvider({ preset: cliPreset("opencode")!, model: "xai/grok-test", cwd: "/tmp", spawn: sp, env: () => ({}), mcpConfig: async () => "/x" });
    expect(p.tools).toBe(false);
    expect(await p.ask({ system: "지시", prompt: "물음" })).toBe("답 글");
    expect(calls[0]!.args.slice(0, 5)).toEqual(["run", "--format", "default", "--model", "xai/grok-test"]);
    expect(calls[0]!.args[5]).toBe("<system>\n지시\n</system>\n\n물음");
  });

  it("직접 명령: command 를 그대로, 지시+물음은 표준입력, JSON 은 글에서 꺼냄", async () => {
    const { sp, calls } = fakeSpawn('{"ok":true}');
    const p = new CliProvider({ preset: cliPreset("custom")!, command: ["/usr/local/bin/my-agent", "--quiet"], cwd: "/tmp", spawn: sp, env: () => ({}) });
    expect(await p.askJson({ system: "s", prompt: "p", schema: { type: "object" } })).toEqual({ ok: true });
    expect(calls[0]!.bin).toBe("/usr/local/bin/my-agent");
    expect(calls[0]!.args).toEqual(["--quiet"]);
    expect(calls[0]!.stdin).toContain("<system>\ns\n</system>\n\np");
    expect(calls[0]!.stdin).toContain("JSON Schema");
  });

  it("종료 코드가 0 이 아니면 stderr 로 ModelError", async () => {
    const { sp } = fakeSpawn("", 2, "not logged in");
    await expect(new CliProvider({ preset: cliPreset("custom")!, command: ["x"], cwd: "/tmp", spawn: sp, env: () => ({}) }).ask({ system: "", prompt: "p" })).rejects.toThrow(
      /not logged in/,
    );
  });

  it("cliEnv 는 OTTO 의 Claude 열쇠·설정 폴더·API 열쇠를 넘기지 않는다", () => {
    const e = cliEnv({ PATH: "/bin", HOME: "/h", CLAUDE_CODE_OAUTH_TOKEN: "t", CLAUDE_CONFIG_DIR: "/c", ANTHROPIC_API_KEY: "k" });
    expect(e).toEqual({ PATH: "/bin", HOME: "/h" });
  });

  it("findOnPath 는 프로세스를 띄우지 않고 PATH 칸을 차례로 본다", () => {
    const seen: string[] = [];
    const canExec = (p: string) => (seen.push(p), p === "/b/claude");
    expect(findOnPath("claude", "/a:/b", canExec)).toBe("/b/claude");
    expect(seen).toEqual(["/a/claude", "/b/claude"]);
    expect(findOnPath("codex", "/a:/b", () => false)).toBeNull();
    expect(findOnPath("/abs/tool", "/a", (p) => p === "/abs/tool")).toBe("/abs/tool");
  });
});
