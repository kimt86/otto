// 자체 로그인·첫 실행 마법사 API(O-51 ②-1) 시험. 바깥 서비스는 부르지 않는다(Access 열쇠는 jose 로 만든 가짜, 비밀은 메모리).
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { setOwnerTimeZone } from "@otto/shared/tz";
import { buildCore, type Core, type CoreOptions } from "../core.ts";
import { loadConfig } from "../config.ts";
import { setupModule } from "../modules/setup.ts";
import { hashPassword, LoginLimiter, SESSION_GRACE_MS, SESSION_ROTATE_MS, SESSION_TTL_MS, SETUP_CODE_FILE, verifyPassword } from "./builtin.ts";
import { resetPassword } from "./reset-cli.ts";

const built: Core[] = [];
afterEach(async () => {
  for (const c of built.splice(0)) {
    for (const m of c.modules) await m.close?.();
    c.ctx.repo.db.close();
  }
  setOwnerTimeZone(null);
});

const PW = "correct horse battery";
const WRONG = "wrong password 123";

function baseEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    OTTO_DATA_DIR: mkdtempSync(path.join(tmpdir(), "otto-auth-")),
    OTTO_WEB_PORT: "0",
    OTTO_MACHINE_PORT: "0",
    OTTO_RELAY_PORT: "0",
    OTTO_SECRETS: "memory",
    OTTO_BACKGROUND: "off",
    ...extra,
  };
}

/** 시계를 움직일 수 있는 core(자체 로그인 — 아무 Access 설정 없음) */
async function builtin(o: Partial<CoreOptions> & { env?: Record<string, string> } = {}) {
  let t = Date.parse("2026-12-14T03:00:00Z");
  const env = baseEnv(o.env);
  const core = await buildCore({ log: () => {}, modules: [ping(), setupModule, ...(o.modules ?? [])], env, now: () => t });
  built.push(core);
  return { core, env, advance: (ms: number) => void (t += ms) };
}

function ping() {
  return { name: "ping", routes: { web: () => new Hono().get("/ping", (c) => c.json({ ok: true })) } };
}

/** 요청(쿠키 단지 하나를 들고 다님). host 기본은 이 맥 localhost */
function client(core: Core, host = "localhost:8800", extra: Record<string, string> = {}) {
  let cookie = "";
  const req = async (method: string, p: string, body?: unknown) => {
    const headers: Record<string, string> = { host, ...extra };
    if (cookie) headers.cookie = cookie;
    if (body !== undefined) headers["content-type"] = "application/json";
    const res = await core.web.request(`http://${host}${p}`, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    const set = res.headers.get("set-cookie");
    if (set) {
      const v = /otto_session=([^;]*)/.exec(set)?.[1] ?? "";
      cookie = v ? `otto_session=${v}` : "";
    }
    const text = await res.text();
    return { status: res.status, setCookie: set, text, json: text.startsWith("{") ? (JSON.parse(text) as Record<string, unknown>) : null };
  };
  return {
    req,
    get cookie() {
      return cookie;
    },
    set cookie(v: string) {
      cookie = v;
    },
  };
}

describe("로그인 길 고르기(config)", () => {
  it("운영 .env 꼴(OTTO_ACCESS_MODE=enforce + CF_ACCESS_*)은 아무것도 고치지 않아도 access", () => {
    const prod = loadConfig({ OTTO_ACCESS_MODE: "enforce", OTTO_OWNER_EMAIL: "me@gmail.com", CF_ACCESS_TEAM_DOMAIN: "team.example.com", CF_ACCESS_AUD: "aud" });
    expect(prod.auth.mode).toBe("access");
    expect(prod.access.mode).toBe("enforce");
    // 둘 중 하나만 있어도 access
    expect(loadConfig({ OTTO_ACCESS_MODE: "enforce" }).auth.mode).toBe("access");
    expect(loadConfig({ CF_ACCESS_TEAM_DOMAIN: "team.example.com" }).auth.mode).toBe("access");
  });
  it("새 설치(아무 Access 설정 없음)는 builtin, 시험 끔은 off, OTTO_AUTH 가 먼저", () => {
    expect(loadConfig({}).auth.mode).toBe("builtin");
    expect(loadConfig({ OTTO_ACCESS: "off" }).auth.mode).toBe("off");
    expect(loadConfig({ OTTO_AUTH: "builtin", CF_ACCESS_TEAM_DOMAIN: "x" }).auth.mode).toBe("builtin");
    expect(() => loadConfig({ OTTO_AUTH: "magic" })).toThrow();
  });
  it("시간대·언어 기본은 Asia/Seoul·ko", () => {
    const c = loadConfig({});
    expect([c.timeZone, c.language]).toEqual(["Asia/Seoul", "ko"]);
  });
});

describe("Access 운영 꼴은 그대로", () => {
  let jwks: ReturnType<typeof createLocalJWKSet>;
  let sign: (email: string) => Promise<string>;
  beforeAll(async () => {
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256" };
    jwks = createLocalJWKSet({ keys: [jwk] });
    sign = (email) =>
      new SignJWT({ email }).setProtectedHeader({ alg: "RS256", kid: "k1" }).setIssuer("https://team.example.com").setAudience("aud").setIssuedAt().setExpirationTime("1h").sign(privateKey);
  });

  it("JWT 없으면 401, 맞으면 통과 — /api/auth/* 도 Access 뒤, 설정 코드 파일·주인 표를 만들지 않는다", async () => {
    const env = baseEnv({ OTTO_ACCESS_MODE: "enforce", OTTO_OWNER_EMAIL: "me@gmail.com", CF_ACCESS_TEAM_DOMAIN: "team.example.com", CF_ACCESS_AUD: "aud" });
    const core = await buildCore({ log: () => {}, modules: [ping(), setupModule], env, accessKeys: jwks });
    built.push(core);
    expect(core.cfg.auth.mode).toBe("access");
    expect(core.ctx.auth).toBeNull();
    const h = { host: "otto.example.com" };
    expect((await core.web.request("/api/ping", { headers: h })).status).toBe(401);
    expect((await core.web.request("/api/auth/state", { headers: h })).status).toBe(401);
    expect((await core.web.request("/api/auth/setup", { method: "POST", headers: h, body: "{}" })).status).toBe(401);
    expect((await core.web.request("/api/setup", { headers: h })).status).toBe(401);
    const ok = { ...h, "cf-access-jwt-assertion": await sign("me@gmail.com") };
    expect((await core.web.request("/api/ping", { headers: ok })).status).toBe(200);
    const st = (await (await core.web.request("/api/auth/state", { headers: ok })).json()) as Record<string, unknown>;
    expect(st).toMatchObject({ mode: "access", owner: true, loggedIn: true, timeZone: "Asia/Seoul" });
    expect((await core.web.request("/api/ping", { headers: { ...h, "cf-access-jwt-assertion": await sign("other@gmail.com") } })).status).toBe(401);
    expect(existsSync(path.join(env.OTTO_DATA_DIR!, SETUP_CODE_FILE))).toBe(false);
    expect((core.ctx.repo.db.prepare("SELECT COUNT(*) AS n FROM auth_owner").get() as { n: number }).n).toBe(0);
    // 주인 이름은 env 그대로, 시간대는 서울 그대로
    expect(core.cfg.ownerName).toBe("사용자");
    expect(core.cfg.timeZone).toBe("Asia/Seoul");
  });
});

describe("자체 로그인", () => {
  it("주인이 없으면 설정 코드 파일(0600)을 만들고, 이 맥 localhost 는 코드 없이 한 번만 만든다", async () => {
    const { core, env } = await builtin();
    const file = path.join(env.OTTO_DATA_DIR!, SETUP_CODE_FILE);
    expect(existsSync(file)).toBe(true);
    const a = client(core);
    expect((await a.req("GET", "/api/auth/state")).json).toMatchObject({ mode: "builtin", owner: false, loggedIn: false, setupCodeNeeded: false });
    expect((await a.req("GET", "/api/ping")).status).toBe(401);
    const made = await a.req("POST", "/api/auth/setup", { name: "가짜민준", password: PW });
    expect(made.status).toBe(200);
    expect(made.setCookie).toMatch(/otto_session=[\w-]{20,}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=\d+$/); // localhost 는 Secure 없음
    expect((await a.req("GET", "/api/ping")).status).toBe(200);
    expect(existsSync(file)).toBe(false);
    expect(core.cfg.ownerName).toBe("가짜민준");
    // 두 번째 설정은 거절(로그인했든 안 했든)
    expect((await a.req("POST", "/api/auth/setup", { name: "누군가", password: PW })).status).toBe(409);
    expect((await client(core).req("POST", "/api/auth/setup", { name: "누군가", password: PW })).status).toBe(409);
    // 비밀번호는 표에 날 값이 아니라 scrypt 글로
    const row = core.ctx.repo.db.prepare("SELECT password_hash FROM auth_owner").get() as { password_hash: string };
    expect(row.password_hash).toMatch(/^scrypt\$32768\$8\$1\$/);
    expect(row.password_hash).not.toContain(PW);
  });

  it("바깥 주소로 온 첫 설정은 코드가 있어야 한다 — 틀리면 403, 맞으면 Secure 쿠키", async () => {
    const { core, env } = await builtin();
    const code = readFileSync(path.join(env.OTTO_DATA_DIR!, SETUP_CODE_FILE), "utf8").trim();
    const far = client(core, "otto.example.com", { "cf-connecting-ip": "203.0.113.9", "cf-ray": "x" });
    expect((await far.req("GET", "/api/auth/state")).json).toMatchObject({ setupCodeNeeded: true });
    expect((await far.req("POST", "/api/auth/setup", { name: "가짜민준", password: PW })).status).toBe(403);
    expect((await far.req("POST", "/api/auth/setup", { name: "가짜민준", password: PW, code: "AAAA-BBBB" })).status).toBe(403);
    const ok = await far.req("POST", "/api/auth/setup", { name: "가짜민준", password: PW, code: code.toLowerCase() });
    expect(ok.status).toBe(200);
    expect(ok.setCookie).toMatch(/; Secure$/);
  });

  it("비밀번호 로그인: 맞음·틀림·로그아웃", async () => {
    const { core } = await builtin();
    await client(core).req("POST", "/api/auth/setup", { name: "가짜민준", password: PW });
    const b = client(core);
    const bad = await b.req("POST", "/api/auth/login", { password: WRONG });
    expect(bad.status).toBe(401);
    expect(bad.setCookie).toBeNull();
    const good = await b.req("POST", "/api/auth/login", { password: PW });
    expect(good.status).toBe(200);
    expect((await b.req("GET", "/api/ping")).status).toBe(200);
    expect((await b.req("GET", "/api/auth/state")).json).toMatchObject({ loggedIn: true, name: "가짜민준", hasPassword: true, passkeys: 0 });
    const saved = b.cookie;
    const out = await b.req("POST", "/api/auth/logout");
    expect(out.setCookie).toMatch(/otto_session=; .*Max-Age=0/);
    b.cookie = saved; // 옛 쿠키를 다시 들고 와도 서버 표에서 지워졌다
    expect((await b.req("GET", "/api/ping")).status).toBe(401);
    // 감사 기록에 비밀번호가 없다
    const audit = JSON.stringify(core.ctx.repo.db.prepare("SELECT * FROM audit_log").all());
    expect(audit).not.toContain(PW);
    expect(audit).not.toContain(WRONG);
    expect(audit).toContain("auth.login_failed");
  });

  it("너무 많이 틀리면 429 — 맞는 비밀번호도 기다려야, 시간이 지나면 다시", async () => {
    const { core, advance } = await builtin();
    await client(core).req("POST", "/api/auth/setup", { name: "가짜민준", password: PW });
    const b = client(core, "otto.example.com", { "cf-connecting-ip": "198.51.100.7" });
    for (let i = 0; i < 6; i++) expect((await b.req("POST", "/api/auth/login", { password: WRONG })).status).toBe(401);
    const locked = await b.req("POST", "/api/auth/login", { password: PW });
    expect(locked.status).toBe(429);
    expect(locked.json?.retryAfterMs).toBeGreaterThan(0);
    // 다른 곳(주소)은 막히지 않는다
    expect((await client(core, "otto.example.com", { "cf-connecting-ip": "198.51.100.8" }).req("POST", "/api/auth/login", { password: PW })).status).toBe(200);
    advance(31_000);
    expect((await b.req("POST", "/api/auth/login", { password: PW })).status).toBe(200);
  });

  it("세션: 30일 쓰지 않으면 끝, 하루 지나면 새 값으로 바뀌고 옛 값은 2분 뒤 끝", async () => {
    const { core, advance } = await builtin();
    const a = client(core);
    await a.req("POST", "/api/auth/setup", { name: "가짜민준", password: PW });
    const first = a.cookie;
    advance(SESSION_ROTATE_MS + 60_000);
    const r = await a.req("GET", "/api/ping");
    expect(r.status).toBe(200);
    expect(r.setCookie).toMatch(/otto_session=/);
    expect(a.cookie).not.toBe(first);
    const second = a.cookie;
    // 옛 값: 틈 안에서는 되고, 지나면 안 된다
    a.cookie = first;
    expect((await a.req("GET", "/api/ping")).status).toBe(200);
    advance(SESSION_GRACE_MS + 1000);
    a.cookie = first;
    expect((await a.req("GET", "/api/ping")).status).toBe(401);
    a.cookie = second;
    expect((await a.req("GET", "/api/ping")).status).toBe(200);
    advance(SESSION_TTL_MS + 1000);
    a.cookie = second;
    expect((await a.req("GET", "/api/ping")).status).toBe(401);
  });

  it("비밀번호 바꾸기는 지금 비밀번호가 있어야 하고 다른 세션을 모두 끝낸다", async () => {
    const { core } = await builtin();
    const a = client(core);
    await a.req("POST", "/api/auth/setup", { name: "가짜민준", password: PW });
    const other = client(core);
    await other.req("POST", "/api/auth/login", { password: PW });
    expect((await a.req("POST", "/api/auth/password", { current: WRONG, next: "new password 456" })).status).toBe(401);
    expect((await a.req("POST", "/api/auth/password", { current: PW, next: "short" })).status).toBe(400);
    expect((await a.req("POST", "/api/auth/password", { current: PW, next: "new password 456" })).status).toBe(200);
    expect((await a.req("GET", "/api/ping")).status).toBe(200);
    expect((await other.req("GET", "/api/ping")).status).toBe(401);
    expect((await client(core).req("POST", "/api/auth/login", { password: "new password 456" })).status).toBe(200);
  });

  it("다른 사이트발 쓰기는 막고, 이 맥에서 연 같은 출처는 받는다", async () => {
    const { core } = await builtin();
    const res = await core.web.request("http://localhost:8800/api/auth/setup", {
      method: "POST",
      headers: { host: "localhost:8800", origin: "http://localhost:3000", "content-type": "application/json" },
      body: JSON.stringify({ name: "가짜민준", password: PW }),
    });
    expect(res.status).toBe(403);
    const ok = await core.web.request("http://localhost:8800/api/auth/setup", {
      method: "POST",
      headers: { host: "localhost:8800", origin: "http://localhost:8800", "content-type": "application/json" },
      body: JSON.stringify({ name: "가짜민준", password: PW }),
    });
    expect(ok.status).toBe(200);
  });

  it("패스키: 로그인 전 더하기는 401, 이 맥 localhost 에서 옵션을 받는다(rpID localhost)", async () => {
    const { core } = await builtin();
    const a = client(core);
    expect((await a.req("POST", "/api/auth/passkey/register-options")).status).toBe(401);
    await a.req("POST", "/api/auth/setup", { name: "가짜민준" }); // 비밀번호 없이(패스키만 쓸 사람)
    const opts = await a.req("POST", "/api/auth/passkey/register-options");
    expect(opts.status).toBe(200);
    expect(opts.json).toMatchObject({ rp: { id: "localhost", name: "OTTO" } });
    // 엉터리 응답은 거절
    expect((await a.req("POST", "/api/auth/passkey/register", { response: { id: "x", rawId: "x", type: "public-key", response: {} } })).status).toBe(400);
    // 비밀번호도 패스키도 없는 주인은 마지막 길을 지우지 못한다 — 지울 패스키가 없어 404 가 아니라 409
    expect((await a.req("DELETE", "/api/auth/passkeys/none")).status).toBe(409);
    // 낯선 주소 이름에서는 패스키를 만들지 않는다
    expect((await client(core, "evil.example.net").req("POST", "/api/auth/passkey/login-options")).status).toBe(400);
  });
});

describe("첫 실행 마법사 API", () => {
  it("로그인 없이 /api/setup 은 401, 주인을 만든 뒤에는 열린다", async () => {
    const { core } = await builtin();
    const a = client(core);
    expect((await a.req("GET", "/api/setup")).status).toBe(401);
    expect((await a.req("PUT", "/api/setup/owner", { timeZone: "Europe/Berlin" })).status).toBe(401);
    await a.req("POST", "/api/auth/setup", { name: "가짜민준", password: PW });
    const s = await a.req("GET", "/api/setup");
    expect(s.status).toBe(200);
    expect(s.json).toMatchObject({ auth: { mode: "builtin" }, owner: { name: "가짜민준", language: "ko", timeZone: "Asia/Seoul", setupDoneAt: null }, brain: { chat: false, light: false } });
    expect((await a.req("GET", "/api/auth/state")).json).toMatchObject({ setupDone: false });
    expect((await a.req("POST", "/api/setup/done")).status).toBe(200);
    expect((await a.req("GET", "/api/auth/state")).json).toMatchObject({ setupDone: true });
  });

  it("언어·시간대·이름을 바꾸면 cfg 와 주인 시간대에 바로 들어간다 — 틀린 값은 400", async () => {
    const { core } = await builtin();
    const a = client(core);
    await a.req("POST", "/api/auth/setup", { name: "가짜민준", password: PW });
    expect((await a.req("PUT", "/api/setup/owner", { timeZone: "Mars/Base" })).status).toBe(400);
    expect((await a.req("PUT", "/api/setup/owner", { language: "fr" })).status).toBe(400);
    const r = await a.req("PUT", "/api/setup/owner", { timeZone: "Europe/Berlin", language: "en", name: "가짜지수" });
    expect(r.json).toMatchObject({ timeZone: "Europe/Berlin", language: "en", name: "가짜지수" });
    expect([core.cfg.timeZone, core.cfg.language, core.cfg.ownerName]).toEqual(["Europe/Berlin", "en", "가짜지수"]);
    const { ownerTimeZone } = await import("@otto/shared/tz");
    expect(ownerTimeZone()).toBe("Europe/Berlin");
    expect((await a.req("GET", "/api/auth/state")).json).toMatchObject({ name: "가짜지수", timeZone: "Europe/Berlin", language: "en" });
  });

  it("열쇠는 넣기만 — 어떤 응답에도 값이 없고, env 로 들어오는 것은 409", async () => {
    const SECRET = ["sk", "soniox", "fake", "0123456789"].join("-");
    const { core } = await builtin({ env: { CLAUDE_CODE_OAUTH_TOKEN: ["tok", "fake", "env"].join("-") } });
    const a = client(core);
    await a.req("POST", "/api/auth/setup", { name: "가짜민준", password: PW });
    const put = await a.req("PUT", "/api/setup/secrets/soniox", { value: SECRET });
    expect(put.status).toBe(200);
    expect(put.text).not.toContain(SECRET);
    const s = await a.req("GET", "/api/setup");
    expect(s.text).not.toContain(SECRET);
    expect(s.json).toMatchObject({ secrets: { soniox: { set: true, fromEnv: false }, claude: { set: true, fromEnv: true } }, restartNeeded: true });
    expect(await core.ctx.secrets.get("otto-app-soniox-api-key")).toBe(SECRET);
    expect(core.cfg.listen.sonioxApiKey).toBe(SECRET);
    const env = await a.req("PUT", "/api/setup/secrets/claude", { value: "other-token" });
    expect(env.status).toBe(409);
    expect(env.json?.error).toBe("env_managed");
    expect((await a.req("PUT", "/api/setup/secrets/nope", { value: "x" })).status).toBe(404);
    const audit = JSON.stringify(core.ctx.repo.db.prepare("SELECT * FROM audit_log").all());
    expect(audit).not.toContain(SECRET);
    const del = await a.req("DELETE", "/api/setup/secrets/soniox");
    expect(del.json).toEqual({ ok: true, set: false });
    expect(core.cfg.listen.sonioxApiKey).toBe("");
  });

  it("앱에서 넣은 열쇠는 다시 켤 때 비밀 저장소에서 읽는다 — 넣은 적 없으면 비밀 저장소를 부르지 않는다", async () => {
    const calls: string[] = [];
    const store = new Map<string, string>();
    const keychain = () => ({
      get: async (n: string) => (calls.push(`get:${n}`), store.get(n)),
      set: async (n: string, v: string) => void store.set(n, v),
      delete: async (n: string) => void store.delete(n),
    });
    const env = baseEnv({ OTTO_SECRETS: "keychain" });
    const c1 = await buildCore({ log: () => {}, modules: [setupModule], env, keychain });
    built.push(c1);
    expect(calls).toEqual([]);
    await c1.ctx.appSecrets.set("soniox", "abc123");
    for (const m of c1.modules) await m.close?.();
    c1.ctx.repo.db.close();
    built.splice(built.indexOf(c1), 1);
    const c2 = await buildCore({ log: () => {}, modules: [setupModule], env, keychain });
    built.push(c2);
    expect(calls).toEqual(["get:otto-app-soniox-api-key"]);
    expect(c2.cfg.listen.sonioxApiKey).toBe("abc123");
  });
});

describe("비밀번호", () => {
  it("scrypt: 주인마다 소금, 맞음·틀림, 모양이 틀린 저장 글은 false", async () => {
    const cost = { N: 1024, r: 8, p: 1 };
    const a = await hashPassword(PW, cost);
    const b = await hashPassword(PW, cost);
    expect(a).not.toBe(b);
    expect(await verifyPassword(PW, a)).toBe(true);
    expect(await verifyPassword(WRONG, a)).toBe(false);
    expect(await verifyPassword(PW, "plain")).toBe(false);
    expect(await verifyPassword(PW, null)).toBe(false);
  });

  it("막기: 15분 안 5번까지는 그냥, 그다음부터 30초·1분…, 모두 합 30번이면 모두 잠금", () => {
    let t = 0;
    const l = new LoginLimiter({ now: () => t });
    for (let i = 0; i < 5; i++) l.fail("a");
    expect(l.check("a").ok).toBe(true);
    l.fail("a");
    expect(l.check("a")).toEqual({ ok: false, retryAfterMs: 30_000 });
    t += 30_001;
    l.fail("a");
    expect(l.check("a")).toEqual({ ok: false, retryAfterMs: 60_000 });
    l.succeed("a");
    expect(l.check("a").ok).toBe(true);
    for (let i = 0; i < 30; i++) l.fail(`ip${i}`);
    expect(l.check("someone-new").ok).toBe(false);
  });

  it("서버에서 다시 정하기(CLI 본체): 비밀번호를 바꾸고 세션을 모두 끝낸다", async () => {
    const { core, env } = await builtin();
    const a = client(core);
    await a.req("POST", "/api/auth/setup", { name: "가짜민준", password: PW });
    const file = path.join(env.OTTO_DATA_DIR!, "otto.db");
    expect((await resetPassword({ dbFile: file, password: "short" })).ok).toBe(false);
    const r = await resetPassword({ dbFile: file, password: "reset password 789", removePasskeys: true, cost: { N: 1024, r: 8, p: 1 } });
    expect(r).toMatchObject({ ok: true, sessionsEnded: 1, passkeysRemoved: 0 });
    expect((await a.req("GET", "/api/ping")).status).toBe(401);
    expect((await client(core).req("POST", "/api/auth/login", { password: "reset password 789" })).status).toBe(200);
    expect((await client(core).req("POST", "/api/auth/login", { password: PW })).status).toBe(401);
  });

  it("주인이 없는 DB 에는 CLI 가 아무것도 하지 않는다", async () => {
    const { env } = await builtin();
    const r = await resetPassword({ dbFile: path.join(env.OTTO_DATA_DIR!, "otto.db"), password: "reset password 789" });
    expect(r.ok).toBe(false);
  });
});
