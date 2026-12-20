// 바깥 에이전트 OAuth·쓰기 범위(O-75) 시험: 실제 모듈 목록으로 core 를 만들고 machine(찾기·등록·토큰·/mcp)과 web(허락 화면·설정 API)을 부른다.
// 시험 자료는 모두 지어낸 것. 흐름: 등록 → 허락 화면 → PKCE 로 토큰 → MCP 부르기 → 갱신 회전 → 옛 갱신 토큰 재사용 감지 → 끊기.
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildCore, type Core } from "../core.ts";
import { ACCESS_TTL_MS, CLIENT_MAX, CODE_TTL_MS, knownRedirect, REFRESH_GRACE_MS } from "../mcp/oauth.ts";
import { MODULES } from "./index.ts";

let core: Core | null = null;
let clock = Date.parse("2026-12-20T03:00:00Z");
afterEach(async () => {
  await core?.modules.find((m) => m.name === "mcp")?.close?.();
  core?.ctx.repo.db.close();
  core = null;
});

async function make(): Promise<Core> {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-mcp-oauth-"));
  clock = Date.parse("2026-12-20T03:00:00Z");
  core = await buildCore({
    env: { OTTO_DATA_DIR: dir, OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off" },
    modules: MODULES,
    now: () => clock,
    log: () => {},
  });
  return core;
}

const CALLBACK = "https://claude.ai/api/mcp/auth_callback";
const pkce = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
};

const rpc = (c: Core, token: string | null, body: unknown) =>
  c.machine.request("/mcp", { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
const form = (c: Core, url: string, f: Record<string, string>) =>
  c.machine.request(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(f).toString() });

async function register(c: Core, uris = [CALLBACK]) {
  const r = await c.machine.request("/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Claude", redirect_uris: uris, token_endpoint_auth_method: "none" }) });
  return { status: r.status, body: (await r.json()) as { client_id: string; token_endpoint_auth_method: string; error?: string } };
}

/** 허락 화면을 열고(GET) 누른다(POST) → 돌아갈 주소 */
async function consent(c: Core, q: Record<string, string>, decision: "allow" | "deny" = "allow", write = true) {
  const page = await c.web.request(`/api/oauth/authorize?${new URLSearchParams(q)}`);
  const html = await page.text();
  if (page.status !== 200) return { page, html, location: null as string | null };
  const req = /name="request" value="([^"]+)"/.exec(html)![1]!;
  const r = await c.web.request("/api/oauth/authorize", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", origin: c.cfg.publicWebUrl },
    body: new URLSearchParams({ request: req, decision, ...(write ? { write: "1" } : {}) }).toString(),
  });
  return { page, html, location: r.headers.get("location") };
}

async function fullGrant(c: Core, o: { write?: boolean; scope?: string } = {}) {
  const { body } = await register(c);
  const p = pkce();
  const { location } = await consent(
    c,
    { response_type: "code", client_id: body.client_id, redirect_uri: CALLBACK, code_challenge: p.challenge, code_challenge_method: "S256", state: "st-1", scope: o.scope ?? "read write", resource: `${c.cfg.publicMachineUrl}/mcp` },
    "allow",
    o.write ?? true,
  );
  const code = new URL(location!).searchParams.get("code")!;
  const tok = await form(c, "/oauth/token", { grant_type: "authorization_code", code, redirect_uri: CALLBACK, client_id: body.client_id, code_verifier: p.verifier, resource: `${c.cfg.publicMachineUrl}/mcp` });
  return { client: body.client_id, tokens: (await tok.json()) as { access_token: string; refresh_token: string; scope: string; expires_in: number; token_type: string } };
}

describe("MCP OAuth(O-75)", () => {
  it("401 이 찾기 문서를 가리키고, 보호 자원·인가 서버 문서가 규격 칸을 갖는다(허락 화면은 web 주소)", async () => {
    const c = await make();
    const r = await rpc(c, null, { jsonrpc: "2.0", id: 1, method: "ping" });
    expect(r.status).toBe(401);
    expect(r.headers.get("www-authenticate")).toBe(`Bearer realm="otto", resource_metadata="${c.cfg.publicMachineUrl}/.well-known/oauth-protected-resource", scope="read write"`);
    for (const p of ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp"]) {
      const prm = (await (await c.machine.request(p)).json()) as Record<string, unknown>;
      expect(prm).toMatchObject({ resource: `${c.cfg.publicMachineUrl}/mcp`, authorization_servers: [c.cfg.publicMachineUrl], scopes_supported: ["read", "write"] });
    }
    const as = (await (await c.machine.request("/.well-known/oauth-authorization-server")).json()) as Record<string, unknown>;
    expect(as).toMatchObject({
      issuer: c.cfg.publicMachineUrl,
      authorization_endpoint: `${c.cfg.publicWebUrl}/api/oauth/authorize`,
      token_endpoint: `${c.cfg.publicMachineUrl}/oauth/token`,
      registration_endpoint: `${c.cfg.publicMachineUrl}/oauth/register`,
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      grant_types_supported: ["authorization_code", "refresh_token"],
    });
    // 허락 화면은 machine 리스너에 없다(Access 없는 곳에서 허락할 수 없게)
    expect((await c.machine.request("/api/oauth/authorize")).status).toBe(404);
  });

  it("등록 → 허락 → PKCE 토큰 → MCP(쓰기 도구 보임) → 갱신 회전 → 옛 갱신 토큰 재사용이면 허가를 끊음", async () => {
    const c = await make();
    const { client, tokens } = await fullGrant(c);
    expect(tokens).toMatchObject({ token_type: "Bearer", expires_in: ACCESS_TTL_MS / 1000, scope: "read write" });
    expect(tokens.access_token).toMatch(/^otto_oat_/);
    // 값은 DB 에 없다(해시만)
    const dump = JSON.stringify(c.ctx.repo.db.prepare("SELECT * FROM mcp_oauth_grants").all());
    expect(dump).not.toContain(tokens.access_token);
    expect(dump).not.toContain(tokens.refresh_token);

    const list = (await (await rpc(c, tokens.access_token, { jsonrpc: "2.0", id: 2, method: "tools/list" })).json()) as { result: { tools: { name: string; annotations: { readOnlyHint: boolean; destructiveHint: boolean } }[] } };
    const names = list.result.tools.map((x) => x.name);
    expect(names).toEqual(expect.arrayContaining(["otto_say", "session_send", "project_dispatch", "todo_add", "todo_done"]));
    expect(list.result.tools.find((x) => x.name === "todo_add")!.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });

    // 쓰기 한 번: 할 일 + 감사 로그(글 없음) + 알림 한 줄
    const add = (await (await rpc(c, tokens.access_token, { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "todo_add", arguments: { title: "가짜 우유 사기", due_date: "2026-12-21" } } })).json()) as { result: { isError: boolean; content: { text: string }[] } };
    expect(add.result.isError).toBe(false);
    const todo = JSON.parse(add.result.content[0]!.text) as { id: number };
    expect(c.ctx.services.get("todos")!.get(todo.id)!.title).toBe("가짜 우유 사기");
    const audit = c.ctx.repo.listAudit(50).filter((a) => a.action === "mcp.write");
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit)).not.toContain("우유");
    expect(JSON.stringify(audit)).toContain("Claude");
    const notes = c.ctx.notify.listDay("2026-12-20");
    expect(notes.some((n) => n.kind === "command" && n.title.includes("Claude") && n.title.includes("가짜 우유 사기"))).toBe(true);
    const done = (await (await rpc(c, tokens.access_token, { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "todo_done", arguments: { id: todo.id } } })).json()) as { result: { isError: boolean } };
    expect(done.result.isError).toBe(false);
    expect(c.ctx.services.get("todos")!.get(todo.id)!.status).toBe("done");

    // 갱신: 둘 다 바뀌고 옛 접근 토큰은 막힌다
    const r1 = (await (await form(c, "/oauth/token", { grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: client })).json()) as typeof tokens;
    expect(r1.refresh_token).not.toBe(tokens.refresh_token);
    expect((await rpc(c, tokens.access_token, { jsonrpc: "2.0", id: 5, method: "ping" })).status).toBe(401);
    expect((await rpc(c, r1.access_token, { jsonrpc: "2.0", id: 5, method: "ping" })).status).toBe(200);
    // 30초 넘어 옛 갱신 토큰을 다시 쓰면 invalid_grant + 그 허가가 끊겨 새 토큰도 막힌다
    clock += REFRESH_GRACE_MS + 1000;
    const again = await form(c, "/oauth/token", { grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: client });
    expect(again.status).toBe(400);
    expect(((await again.json()) as { error: string }).error).toBe("invalid_grant");
    expect((await rpc(c, r1.access_token, { jsonrpc: "2.0", id: 6, method: "ping" })).status).toBe(401);
    const r2 = await form(c, "/oauth/token", { grant_type: "refresh_token", refresh_token: r1.refresh_token, client_id: client });
    expect(((await r2.json()) as { error: string }).error).toBe("invalid_grant");
  });

  it("동시 갱신: 회전 30초 안에 같은 옛 갱신 토큰이 또 오면 끊지 않고 새 쌍을 하나 더 — 두 쌍 다 산다", async () => {
    const c = await make();
    const { client, tokens } = await fullGrant(c);
    const a = (await (await form(c, "/oauth/token", { grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: client })).json()) as typeof tokens;
    clock += 5_000;
    const bRes = await form(c, "/oauth/token", { grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: client });
    expect(bRes.status).toBe(200);
    const b = (await bRes.json()) as typeof tokens;
    expect(b.access_token).not.toBe(a.access_token);
    for (const x of [a, b]) expect((await rpc(c, x.access_token, { jsonrpc: "2.0", id: 1, method: "ping" })).status).toBe(200);
    // 다른 클라이언트 이름으로 온 옛 토큰은 유예 없이 거절
    expect(((await (await form(c, "/oauth/token", { grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: "otto-client-other" })).json()) as { error: string }).error).toBe("invalid_grant");
    // 둘 중 하나(a)로 갱신하면 그쪽이 이어 가고 허가는 살아 있다
    const a2 = (await (await form(c, "/oauth/token", { grant_type: "refresh_token", refresh_token: a.refresh_token, client_id: client })).json()) as typeof tokens;
    expect((await rpc(c, a2.access_token, { jsonrpc: "2.0", id: 1, method: "ping" })).status).toBe(200);
    expect(c.ctx.repo.db.prepare("SELECT revoked_at FROM mcp_oauth_grants").get()).toEqual({ revoked_at: null });
  });

  it("등록이 가득 차면 허가 없는 가장 오래된 등록부터 걷는다(아무나 등록으로 막지 못함)", async () => {
    const c = await make();
    const live = await fullGrant(c); // 허가가 있는 등록 — 걷히지 않는다
    const db = c.ctx.repo.db;
    const ins = db.prepare("INSERT INTO mcp_oauth_clients (id, name, redirect_uris, created_at) VALUES (?, 'spam', ?, ?)");
    for (let i = 1; i < CLIENT_MAX; i++) ins.run(`otto-client-spam-${String(i).padStart(3, "0")}`, JSON.stringify([CALLBACK]), new Date(clock - 3600_000 + i).toISOString());
    expect((db.prepare("SELECT count(*) AS n FROM mcp_oauth_clients").get() as { n: number }).n).toBe(CLIENT_MAX);
    const r = await register(c);
    expect(r.status).toBe(201);
    const ids = (db.prepare("SELECT id FROM mcp_oauth_clients").all() as { id: string }[]).map((x) => x.id);
    expect(ids).toHaveLength(CLIENT_MAX);
    expect(ids).not.toContain("otto-client-spam-001");
    expect(ids).toContain(live.client);
    expect((await rpc(c, live.tokens.access_token, { jsonrpc: "2.0", id: 1, method: "ping" })).status).toBe(200);
  });

  it("허락 화면: 쓰기 칸은 기본 꺼짐, 모르는 돌아갈 곳이면 강한 경고", async () => {
    const c = await make();
    const { body } = await register(c, ["https://agent.example.net/cb"]);
    const p = pkce();
    const page = await c.web.request(`/api/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: body.client_id, redirect_uri: "https://agent.example.net/cb", code_challenge: p.challenge, code_challenge_method: "S256", scope: "read write" })}`);
    const html = await page.text();
    expect(html).toContain('name="write" value="1">');
    expect(html).not.toMatch(/name="write"[^>]*checked/);
    expect(html).toContain('class="warn strong"');
    expect(html).toContain("agent.example.net");
    const claude = await consent(c, { response_type: "code", client_id: (await register(c)).body.client_id, redirect_uri: CALLBACK, code_challenge: p.challenge, code_challenge_method: "S256", scope: "read write" }, "allow", false);
    expect(claude.html).not.toContain('class="warn strong"');
    // 쓰기 칸을 안 누르고 허락하면 읽기
    const code = new URL(claude.location!).searchParams.get("code")!;
    expect(code).toBeTruthy();
    for (const u of ["https://claude.ai/api/mcp/auth_callback", "https://claude.com/x", "https://app.claude.ai/cb", "http://localhost:3000/cb", "http://127.0.0.1/cb"]) expect(knownRedirect(u), u).toBe(true);
    for (const u of ["https://claude.ai.evil.example/cb", "https://evilclaude.ai/cb", "https://example.com/cb"]) expect(knownRedirect(u), u).toBe(false);
  });

  it("접근 토큰은 1시간 뒤 401, 끊기 끝점·설정 화면 끊기로 바로 막힌다", async () => {
    const c = await make();
    const a = await fullGrant(c);
    clock += ACCESS_TTL_MS + 1000;
    expect((await rpc(c, a.tokens.access_token, { jsonrpc: "2.0", id: 1, method: "ping" })).status).toBe(401);
    const fresh = (await (await form(c, "/oauth/token", { grant_type: "refresh_token", refresh_token: a.tokens.refresh_token })).json()) as { access_token: string; refresh_token: string };
    expect((await rpc(c, fresh.access_token, { jsonrpc: "2.0", id: 1, method: "ping" })).status).toBe(200);
    expect((await form(c, "/oauth/revoke", { token: fresh.refresh_token })).status).toBe(200);
    expect((await rpc(c, fresh.access_token, { jsonrpc: "2.0", id: 1, method: "ping" })).status).toBe(401);

    const b = await fullGrant(c, { write: false });
    expect(b.tokens.scope).toBe("read");
    const web = (m: string, u: string) => c.web.request(`/api${u}`, { method: m });
    const listed = (await (await web("GET", "/mcp/tokens")).json()) as { grants: { id: string; clientName: string; scope: string; redirectHost: string }[] };
    expect(listed.grants).toEqual([expect.objectContaining({ clientName: "Claude", scope: "read", redirectHost: "claude.ai" })]);
    expect(JSON.stringify(listed)).not.toContain(b.tokens.access_token);
    expect((await web("DELETE", `/mcp/grants/${listed.grants[0]!.id}`)).status).toBe(200);
    expect((await rpc(c, b.tokens.access_token, { jsonrpc: "2.0", id: 1, method: "ping" })).status).toBe(401);
    expect((await web("DELETE", `/mcp/grants/${listed.grants[0]!.id}`)).status).toBe(404);
  });

  it("허락 화면에서 쓰기를 끄면 읽기 토큰 — 쓰기 도구는 403 insufficient_scope", async () => {
    const c = await make();
    const { tokens } = await fullGrant(c, { write: false });
    const r = await rpc(c, tokens.access_token, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "otto_say", arguments: { text: "안녕" } } });
    expect(r.status).toBe(403);
    expect(r.headers.get("www-authenticate")).toContain('error="insufficient_scope"');
    // 앱이 read 만 청하면 쓰기 칸 자체가 없고, 몰래 write=1 을 보내도 읽기
    const { body } = await register(c);
    const p = pkce();
    const { html, location } = await consent(c, { response_type: "code", client_id: body.client_id, redirect_uri: CALLBACK, code_challenge: p.challenge, code_challenge_method: "S256", scope: "read" }, "allow", true);
    expect(html).not.toContain('name="write"');
    const code = new URL(location!).searchParams.get("code")!;
    const tok = (await (await form(c, "/oauth/token", { grant_type: "authorization_code", code, redirect_uri: CALLBACK, client_id: body.client_id, code_verifier: p.verifier })).json()) as { scope: string };
    expect(tok.scope).toBe("read");
  });

  it("잘못된 요청: 등록 안 한 redirect·https 아닌 주소·PKCE 없음·틀린 verifier·코드 두 번·다른 클라이언트·거절", async () => {
    const c = await make();
    expect((await register(c, ["http://evil.example/cb"])).status).toBe(400);
    expect((await register(c, ["https://x.example/cb#frag"])).status).toBe(400);
    const { body } = await register(c);
    expect(body.token_endpoint_auth_method).toBe("none");
    const p = pkce();
    const base = { response_type: "code", client_id: body.client_id, code_challenge: p.challenge, code_challenge_method: "S256", state: "s" };
    // 등록과 다른 redirect → 화면에 오류만(돌려보내지 않음)
    const bad = await consent(c, { ...base, redirect_uri: "https://evil.example/cb" });
    expect(bad.page.status).toBe(400);
    expect(bad.location).toBeNull();
    // 모르는 client
    expect((await consent(c, { ...base, client_id: "otto-client-nope", redirect_uri: CALLBACK })).page.status).toBe(400);
    // PKCE 없음·plain → redirect 로 invalid_request
    const noPkce = await c.web.request(`/api/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: body.client_id, redirect_uri: CALLBACK, state: "s" })}`);
    expect(noPkce.status).toBe(302);
    const loc = new URL(noPkce.headers.get("location")!);
    expect(`${loc.origin}${loc.pathname}`).toBe(CALLBACK);
    expect(loc.searchParams.get("error")).toBe("invalid_request");
    expect(loc.searchParams.get("state")).toBe("s");
    const plain = await c.web.request(`/api/oauth/authorize?${new URLSearchParams({ ...base, redirect_uri: CALLBACK, code_challenge_method: "plain" })}`);
    expect(new URL(plain.headers.get("location")!).searchParams.get("error")).toBe("invalid_request");
    // 다른 자원 주소
    const other = await c.web.request(`/api/oauth/authorize?${new URLSearchParams({ ...base, redirect_uri: CALLBACK, resource: "https://other.example/mcp" })}`);
    expect(new URL(other.headers.get("location")!).searchParams.get("error")).toBe("invalid_target");
    // 거절 → access_denied
    const denied = await consent(c, { ...base, redirect_uri: CALLBACK }, "deny");
    expect(new URL(denied.location!).searchParams.get("error")).toBe("access_denied");
    // 허락했지만 틀린 verifier → invalid_grant, 그 코드는 쓴 것이 아니라 다시 맞는 verifier 로는? — 틀리면 쓰지 않은 채로 남지만 60초 뒤 만료
    const ok = await consent(c, { ...base, redirect_uri: CALLBACK });
    const code = new URL(ok.location!).searchParams.get("code")!;
    const wrong = await form(c, "/oauth/token", { grant_type: "authorization_code", code, redirect_uri: CALLBACK, client_id: body.client_id, code_verifier: pkce().verifier });
    expect(((await wrong.json()) as { error: string }).error).toBe("invalid_grant");
    const missing = await form(c, "/oauth/token", { grant_type: "authorization_code", code, redirect_uri: CALLBACK, client_id: body.client_id });
    expect(((await missing.json()) as { error: string }).error).toBe("invalid_request");
    const { body: other2 } = await register(c);
    const stolen = await form(c, "/oauth/token", { grant_type: "authorization_code", code, redirect_uri: CALLBACK, client_id: other2.client_id, code_verifier: p.verifier });
    expect(((await stolen.json()) as { error: string }).error).toBe("invalid_grant");
    const first = await form(c, "/oauth/token", { grant_type: "authorization_code", code, redirect_uri: CALLBACK, client_id: body.client_id, code_verifier: p.verifier });
    const t1 = (await first.json()) as { access_token: string };
    expect(t1.access_token).toMatch(/^otto_oat_/);
    // 같은 코드 두 번 → invalid_grant + 처음 낸 허가도 끊김
    const twice = await form(c, "/oauth/token", { grant_type: "authorization_code", code, redirect_uri: CALLBACK, client_id: body.client_id, code_verifier: p.verifier });
    expect(((await twice.json()) as { error: string }).error).toBe("invalid_grant");
    expect((await rpc(c, t1.access_token, { jsonrpc: "2.0", id: 1, method: "ping" })).status).toBe(401);
    // 만료된 코드
    const late = await consent(c, { ...base, redirect_uri: CALLBACK });
    clock += CODE_TTL_MS + 1000;
    const exp = await form(c, "/oauth/token", { grant_type: "authorization_code", code: new URL(late.location!).searchParams.get("code")!, redirect_uri: CALLBACK, client_id: body.client_id, code_verifier: p.verifier });
    expect(((await exp.json()) as { error: string }).error).toBe("invalid_grant");
    expect(((await (await form(c, "/oauth/token", { grant_type: "password", username: "x" })).json()) as { error: string }).error).toBe("unsupported_grant_type");
  });

  it("루프백 redirect 는 포트만 달라도 맞고(Claude Code), 허락 화면에 경고·돌아갈 호스트가 보인다", async () => {
    const c = await make();
    const { body } = await register(c, ["http://localhost/callback", "http://127.0.0.1/callback"]);
    const p = pkce();
    const { html, location } = await consent(c, { response_type: "code", client_id: body.client_id, redirect_uri: "http://localhost:53682/callback", code_challenge: p.challenge, code_challenge_method: "S256" });
    expect(html).toContain("localhost:53682");
    expect(html).toMatch(/localhost\)?로만|only returns to an address on this computer/);
    expect(location!.startsWith("http://localhost:53682/callback?")).toBe(true);
    // 다른 경로는 안 맞는다
    expect((await consent(c, { response_type: "code", client_id: body.client_id, redirect_uri: "http://localhost:53682/other", code_challenge: p.challenge, code_challenge_method: "S256" })).page.status).toBe(400);
    // 허락 화면은 틀에 못 넣고, 허락 뒤 돌아갈 출처만 form-action 에 들어간다
    const page = await c.web.request(`/api/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: body.client_id, redirect_uri: "http://127.0.0.1:9/callback", code_challenge: p.challenge, code_challenge_method: "S256" })}`);
    expect(page.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(page.headers.get("content-security-policy")).toContain("form-action 'self' http://127.0.0.1:9");
    // 다른 사이트에서 보낸 허락 POST 는 막힌다(같은 출처 검사)
    const req = /name="request" value="([^"]+)"/.exec(await page.text())![1]!;
    const cross = await c.web.request("/api/oauth/authorize", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", origin: "https://evil.example" }, body: `request=${req}&decision=allow` });
    expect(cross.status).toBe(403);
  });
});
