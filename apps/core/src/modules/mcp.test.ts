// MCP 모듈 시험(U45): 실제 모듈 목록으로 core 를 만들고 machine /mcp 와 web /api/mcp/tokens 를 부른다. 시험 자료는 모두 가짜.
import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildCore, type Core } from "../core.ts";
import { MCP_TOKENS_KEY } from "../mcp/tokens.ts";
import { MODULES } from "./index.ts";

let core: Core | null = null;
afterEach(async () => {
  await core?.modules.find((m) => m.name === "mcp")?.close?.();
  core?.ctx.repo.db.close();
  core = null;
});

async function make(): Promise<Core> {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-mcp-"));
  core = await buildCore({
    env: { OTTO_DATA_DIR: dir, OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off" },
    modules: MODULES,
    log: () => {},
  });
  return core;
}

const rpc = (c: Core, token: string | null, body: unknown) =>
  c.machine.request("/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });

const MOMO_TOOLS = ["live_status", "live_transcript", "live_wait", "live_notes", "conversations_list", "conversation_get"];

describe("MCP 모듈", () => {
  it("토큰 없는 POST 는 401, GET·DELETE 는 405", async () => {
    const c = await make();
    expect((await rpc(c, null, { jsonrpc: "2.0", id: 1, method: "ping" })).status).toBe(401);
    expect((await rpc(c, "otto_mcp_wrong", { jsonrpc: "2.0", id: 1, method: "ping" })).status).toBe(401);
    expect((await c.machine.request("/mcp")).status).toBe(405);
    expect((await c.machine.request("/mcp", { method: "DELETE" })).status).toBe(405);
    expect(c.modules.map((m) => m.name)).toContain("mcp");
  });

  it("모모 형식 kv mcp.tokens(합성)의 토큰으로 initialize 가 된다", async () => {
    const c = await make();
    const token = "momo_mcp_synthetic-token-for-test-only";
    c.ctx.repo.setKv(
      MCP_TOKENS_KEY,
      JSON.stringify([{ id: "t-1", name: "가짜 도구", tokenHash: createHash("sha256").update(token).digest("hex"), createdAt: "2026-12-01T00:00:00.000Z", lastUsedAt: null }]),
    );
    const r = await rpc(c, token, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } });
    expect(r.status).toBe(200);
    const j = (await r.json()) as { result: { protocolVersion: string; serverInfo: { name: string } } };
    expect(j.result).toMatchObject({ protocolVersion: "2025-06-18", serverInfo: { name: "otto-live" } });
  });

  it("tools/list 는 모모 도구 + todo_list·records_read·sources_search·pages_search·page_read·records_stats 만, 쓰기 도구는 없다", async () => {
    const c = await make();
    const token = c.ctx.services.get("mcp.tokens")!.create("가짜 도구", "me").token;
    const j = (await (await rpc(c, token, { jsonrpc: "2.0", id: 2, method: "tools/list" })).json()) as {
      result: { tools: { name: string; annotations: { readOnlyHint: boolean } }[] };
    };
    const names = j.result.tools.map((t) => t.name);
    expect(names).toEqual([...MOMO_TOOLS, "todo_list", "records_read", "sources_search", "pages_search", "page_read", "records_stats"]);
    expect(j.result.tools.every((t) => t.annotations.readOnlyHint === true)).toBe(true);
    expect(names.filter((n) => /add|done|link|create|write|update|delete|line/.test(n.replace("live_", "")))).toEqual([]);
    // 쓰기 도구 이름을 불러도 모르는 도구
    const w = (await (await rpc(c, token, { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "todo_add", arguments: { title: "x" } } })).json()) as { error: { code: number } };
    expect(w.error.code).toBe(-32602);
  });

  it("todo_list·records_read 가 OTTO 자료를 읽는다", async () => {
    const c = await make();
    const token = c.ctx.services.get("mcp.tokens")!.create("가짜 도구", "me").token;
    c.ctx.services.get("todos")!.create({ title: "가짜 할 일" }, { actor: "me" });
    c.ctx.services.get("records")!.create("memo", { title: "가짜 메모", bodyMd: "내용" }, { actor: "me" });
    const call = async (name: string, args: unknown) => {
      const j = (await (await rpc(c, token, { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name, arguments: args } })).json()) as {
        result: { isError: boolean; content: { text: string }[] };
      };
      return { error: j.result.isError, data: (j.result.isError ? j.result.content[0]!.text : JSON.parse(j.result.content[0]!.text)) as Record<string, any> | string };
    };
    const todos = await call("todo_list", {});
    expect(todos.error).toBe(false);
    expect((todos.data as any).todos.map((t: { title: string }) => t.title)).toEqual(["가짜 할 일"]);
    const apps = await call("records_read", {});
    expect((apps.data as any).apps.map((a: { app: string }) => a.app)).toContain("memo");
    const memos = await call("records_read", { app: "memo" });
    expect(JSON.stringify(memos.data)).toContain("가짜 메모");
    // 나쁜 입력은 도구 오류(isError)
    expect((await call("records_read", { app: "nope" })).error).toBe(true);
    expect((await call("records_read", { app: "memo", from: "내일" })).error).toBe(true);
    // 감사 로그에 내용 없음
    const audit = JSON.stringify(c.ctx.repo.listAudit(100));
    expect(audit).not.toContain("가짜 메모");
    expect(audit).not.toContain("가짜 할 일");
  });

  it("웹 설정 API 로 만든 토큰으로 /mcp 에 붙고, 지우면 막힌다(주소는 machine 공개 주소 + /mcp)", async () => {
    const c = await make();
    const web = (m: string, u: string, body?: unknown) =>
      c.web.request(`/api${u}`, { method: m, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const made = (await (await web("POST", "/mcp/tokens", { name: "테스트" })).json()) as { id: string; token: string; url: string };
    expect(made.url).toBe(`${c.cfg.publicMachineUrl}/mcp`);
    expect(made.token).toMatch(/^otto_mcp_/);
    const listed = await (await web("GET", "/mcp/tokens")).text();
    expect(listed).not.toContain(made.token);
    expect((await rpc(c, made.token, { jsonrpc: "2.0", id: 1, method: "ping" })).status).toBe(200);
    expect((await web("DELETE", `/mcp/tokens/${made.id}`)).status).toBe(200);
    expect((await rpc(c, made.token, { jsonrpc: "2.0", id: 1, method: "ping" })).status).toBe(401);
  });
});
