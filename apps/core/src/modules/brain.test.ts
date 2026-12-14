// 두뇌 모듈 시험(O-51 ①): /api/brain 읽기·고르기·열쇠 넣기(값은 어디에도 안 돌아옴), 기본값은 claude-sdk(길잡이 null),
// 고르면 한 번 묻기 부르는 곳(askOnce·sdkLineModel·번역기)이 그 제공자로 가는지. 가짜 fetch·가짜 spawn·가짜 실행 파일 찾기만 쓴다.
import { mkdtempSync, statSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { askOnce } from "../agent/ask.ts";
import { brainFor, setBrainRouter } from "../brain/router.ts";
import { BrainService, cleanSelection } from "../brain/service.ts";
import type { FetchFn } from "../brain/openai.ts";
import type { SpawnFn } from "../brain/cli.ts";
import { buildCore, type Core } from "../core.ts";
import { KEYCHAIN_NAMES } from "../config.ts";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { ClaudeTranslator } from "../g2/translate.ts";
import { McpTokenStore } from "../mcp/tokens.ts";
import { MemorySecrets } from "../memory-secrets.ts";
import { sdkLineModel } from "../records/line-model.ts";
import { baseModule } from "./base.ts";
import { createBrainModule } from "./brain.ts";

const FAKE_KEY = "test-key-not-real-0123456789";

let core: Core | null = null;
afterEach(async () => {
  for (const m of core?.modules ?? []) await m.close?.();
  core?.ctx.repo.db.close();
  core = null;
  setBrainRouter(null);
});

function fakeFetch(content: string) {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  const f: FetchFn = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) as Record<string, unknown> });
    return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content } }] }) };
  };
  return { f, calls };
}

async function make(o: { fetch?: FetchFn; spawn?: SpawnFn } = {}): Promise<Core> {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-brain-"));
  core = await buildCore({
    env: { OTTO_DATA_DIR: dir, OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off" },
    modules: [baseModule, createBrainModule({ findBin: (b) => (b === "claude" ? "/fake/bin/claude" : null), ...o })],
    log: () => {},
  });
  return core;
}

const api = (c: Core, p: string, init?: { method: string; body?: unknown }) =>
  c.web.request(`/api${p}`, init ? { method: init.method, headers: { "content-type": "application/json" }, ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}) } : undefined);

describe("두뇌 설정 API", () => {
  it("GET: 기본은 두 역할 모두 claude-sdk, 프리셋·열쇠 있음·CLI 설치가 보이고 길잡이는 null", async () => {
    const c = await make();
    const r = await api(c, "/brain");
    expect(r.status).toBe(200);
    const j = (await r.json()) as {
      selection: Record<string, { provider: string }>;
      providers: { id: string }[];
      presets: { "openai-compatible": { id: string; keySet: boolean; baseUrl: string }[]; cli: { id: string; installed: boolean; tools: string }[] };
      keys: Record<string, boolean>;
    };
    expect(j.selection).toEqual({ chat: { provider: "claude-sdk" }, light: { provider: "claude-sdk" } });
    expect(j.providers.map((p) => p.id)).toEqual(["claude-sdk", "openai-compatible", "cli"]);
    expect(j.presets["openai-compatible"].map((p) => p.id)).toEqual(["xai", "openai", "openrouter", "custom"]);
    expect(j.presets["openai-compatible"][0]).toMatchObject({ id: "xai", baseUrl: "https://api.x.ai/v1", keySet: false });
    expect(j.presets.cli.map((p) => [p.id, p.installed, p.tools])).toEqual([
      ["claude", true, "mcp"],
      ["opencode", false, "none"],
      ["custom", false, "none"],
    ]);
    expect(j.keys).toEqual({ xai: false, openai: false, openrouter: false, custom: false });
    expect(brainFor("chat")).toBeNull();
    expect(brainFor("light")).toBeNull();
  });

  it("열쇠 넣기: 비밀 저장소에 들어가고 응답·GET·감사 로그 어디에도 값이 없다", async () => {
    const c = await make();
    const r = await api(c, "/brain/keys/xai", { method: "PUT", body: { value: FAKE_KEY } });
    expect(r.status).toBe(200);
    const putText = await r.text();
    expect(putText).not.toContain(FAKE_KEY);
    expect(JSON.parse(putText)).toEqual({ ok: true, keySet: true });
    expect(await c.ctx.secrets.get(KEYCHAIN_NAMES.xaiApiKey)).toBe(FAKE_KEY);
    const getText = await (await api(c, "/brain")).text();
    expect(getText).not.toContain(FAKE_KEY);
    expect((JSON.parse(getText) as { keys: Record<string, boolean> }).keys.xai).toBe(true);
    expect(JSON.stringify(c.ctx.repo.db.prepare("SELECT * FROM audit_log").all())).not.toContain(FAKE_KEY);
    expect((await api(c, "/brain/keys/nope", { method: "PUT", body: { value: FAKE_KEY } })).status).toBe(400);
    expect((await api(c, "/brain/keys/xai", { method: "PUT", body: { value: "빈 칸 있음" } })).status).toBe(400);
    expect(await (await api(c, "/brain/keys/xai", { method: "DELETE" })).json()).toEqual({ ok: true, keySet: false });
    expect(await c.ctx.secrets.get(KEYCHAIN_NAMES.xaiApiKey)).toBeUndefined();
  });

  it("PUT: 고르면 kv 에 남고 길잡이가 그 제공자를 낸다 — light 를 Grok 으로 고르면 askOnce 가 SDK 대신 xAI 로", async () => {
    const { f, calls } = fakeFetch("그록 답");
    const c = await make({ fetch: f });
    await c.ctx.secrets.set(KEYCHAIN_NAMES.xaiApiKey, FAKE_KEY);
    const r = await api(c, "/brain", { method: "PUT", body: { light: { provider: "openai-compatible", preset: "xai", model: "grok-test" } } });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ selection: { chat: { provider: "claude-sdk" }, light: { provider: "openai-compatible", preset: "xai", model: "grok-test" } } });
    expect(JSON.parse(c.ctx.repo.getKv("brain.settings")!)).toMatchObject({ roles: { light: { provider: "openai-compatible" } } });
    expect(brainFor("chat")).toBeNull();
    expect(brainFor("light")?.label).toBe("xAI Grok · grok-test");
    // askOnce 는 SDK 를 부르지 않고 xAI 로(모델은 고름의 것 — 넘긴 haiku 는 안 씀)
    expect(await askOnce({ model: "haiku", cwd: "/nonexistent", env: {} }, "지시", "물음")).toBe("그록 답");
    expect(calls[0]!.url).toBe("https://api.x.ai/v1/chat/completions");
    expect(calls[0]!.body.model).toBe("grok-test");
  });

  it("PUT: 틀린 고름은 400 이고 저장하지 않는다", async () => {
    const c = await make();
    const bad = [
      { light: { provider: "openai-compatible", preset: "xai" } },
      { light: { provider: "openai-compatible", preset: "nope", model: "m" } },
      { light: { provider: "openai-compatible", preset: "custom", model: "m", baseUrl: "http://example.com/v1" } },
      { chat: { provider: "cli", preset: "codex" } },
      { chat: { provider: "cli", preset: "custom" } },
      { heavy: { provider: "claude-sdk" } },
      { chat: { provider: "claude-sdk", extra: 1 } },
    ];
    for (const b of bad) expect((await api(c, "/brain", { method: "PUT", body: b })).status, JSON.stringify(b)).toBe(400);
    expect(c.ctx.repo.getKv("brain.settings")).toBeUndefined();
  });
});

describe("cleanSelection", () => {
  it("쓰지 않는 칸은 뺀다·직접 주소는 https 또는 이 맥 http 만", () => {
    expect(cleanSelection({ provider: "claude-sdk" })).toEqual({ provider: "claude-sdk" });
    expect(cleanSelection({ provider: "openai-compatible", preset: "custom", model: "llama", baseUrl: "http://127.0.0.1:11434/v1/" })).toEqual({
      provider: "openai-compatible",
      preset: "custom",
      model: "llama",
      baseUrl: "http://127.0.0.1:11434/v1",
    });
    expect(cleanSelection({ provider: "openai-compatible", preset: "xai", model: "grok-test", baseUrl: "https://evil.example/v1" })).toEqual({ provider: "openai-compatible", preset: "xai", model: "grok-test" });
    expect(cleanSelection({ provider: "cli", preset: "claude" })).toEqual({ provider: "cli", preset: "claude" });
    expect(() => cleanSelection({ provider: "openai-compatible", preset: "xai", model: "a b" })).toThrow(/모델 이름/);
  });

  it("kv 가 깨졌으면 그 역할만 claude-sdk", () => {
    const repo = new Repo(openDb(":memory:"));
    repo.setKv("brain.settings", JSON.stringify({ roles: { chat: { provider: "cli", preset: "nope" }, light: { provider: "cli", preset: "claude" } } }));
    const svc = new BrainService({ cfg: { dataDir: mkdtempSync(path.join(tmpdir(), "otto-brain-kv-")), machinePort: 28801 }, repo, secrets: new MemorySecrets() });
    expect(svc.settings().roles).toEqual({ chat: { provider: "claude-sdk" }, light: { provider: "cli", preset: "claude" } });
  });
});

describe("한 번 묻기 부르는 곳이 두뇌를 따른다", () => {
  const fakeProvider = (answers: string[]) => {
    const asks: { system: string; prompt: string }[] = [];
    const p = {
      id: "openai-compatible" as const,
      label: "가짜",
      ask: async (r: { system: string; prompt: string }) => (asks.push(r), answers.shift() ?? ""),
      askJson: async (r: { system: string; prompt: string }) => (asks.push(r), JSON.parse(answers.shift() ?? "null") as unknown),
    };
    return { p, asks };
  };

  it("sdkLineModel(queryFn 없음)은 askJson 으로, 번역기는 문장마다 ask 로", async () => {
    const { p, asks } = fakeProvider(['{"records":[{"app":"meal","fields":{"menu":"김밥"}}]}', '{"ko":"안녕하세요"}']);
    setBrainRouter({ provider: () => p });
    const line = sdkLineModel({ model: "haiku", cwd: "/nonexistent", env: () => ({}) });
    expect(await line.parse({ text: "점심 김밥", today: "2026-12-14", apps: [] })).toEqual({ records: [{ app: "meal", fields: { menu: "김밥" } }] });
    const tr = new ClaudeTranslator({ model: "haiku", cwd: "/nonexistent", env: {} });
    expect(await tr.ask("<source>hello</source>")).toBe('{"ko":"안녕하세요"}');
    expect(asks.map((a) => a.prompt)).toEqual([expect.stringContaining("<line>"), "<source>hello</source>"]);
  });

  it("queryFn 을 넣은 시험 길은 두뇌가 있어도 가짜 SDK 를 쓴다", async () => {
    const { p, asks } = fakeProvider([]);
    setBrainRouter({ provider: () => p });
    const queryFn = (() => {
      async function* g() {
        yield { type: "result", subtype: "success", is_error: false, result: "", structured_output: { records: [] } };
      }
      return Object.assign(g(), { close() {} });
    }) as never;
    expect(await sdkLineModel({ model: "haiku", cwd: "/x", env: () => ({}), queryFn }).parse({ text: "x", today: "2026-12-14", apps: [] })).toEqual({ records: [] });
    expect(asks).toHaveLength(0);
  });
});

describe("cli MCP 설정", () => {
  it("처음 부르면 MCP 토큰을 만들어 비밀 저장소에 두고, 0600 설정 파일에 이 맥 /mcp 주소를 적는다", async () => {
    const repo = new Repo(openDb(":memory:"));
    const secrets = new MemorySecrets();
    const tokens = new McpTokenStore(repo);
    const dataDir = mkdtempSync(path.join(tmpdir(), "otto-brain-mcp-"));
    const svc = new BrainService({ cfg: { dataDir, machinePort: 28801 }, repo, secrets, mcpTokens: () => tokens });
    const file = await svc.mcpConfigFile();
    expect(file).toBe(path.join(dataDir, "brain", "mcp.json"));
    expect(statSync(file!).mode & 0o777).toBe(0o600);
    const token = await secrets.get(KEYCHAIN_NAMES.brainMcpToken);
    expect(token).toMatch(/^otto_mcp_/);
    expect(JSON.parse(readFileSync(file!, "utf8"))).toEqual({ mcpServers: { otto: { type: "http", url: "http://127.0.0.1:28801/mcp", headers: { Authorization: `Bearer ${token}` } } } });
    expect(tokens.list().map((t) => t.name)).toEqual(["OTTO 두뇌(CLI)"]);
    // 두 번째는 새로 만들지 않는다
    await svc.mcpConfigFile();
    expect(tokens.list()).toHaveLength(1);
  });

  it("chat 을 cli claude 로 고르면 대화 길이 생긴다(가짜 spawn)", async () => {
    const spawned: string[][] = [];
    const sp: SpawnFn = async (_b, args) => (spawned.push(args), { code: 0, stdout: JSON.stringify({ result: "ok", is_error: false }), stderr: "" });
    const c = await make({ spawn: sp });
    expect((await api(c, "/brain", { method: "PUT", body: { chat: { provider: "cli", preset: "claude", model: "sonnet" } } })).status).toBe(200);
    expect(brainFor("chat")?.label).toBe("Claude Code(claude -p) · sonnet");
    expect(await brainFor("chat")!.ask({ system: "s", prompt: "p" })).toBe("ok");
    expect(spawned[0]).toContain("--model");
  });
});
