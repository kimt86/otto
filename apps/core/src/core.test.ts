// core 서버 틀(U03) 시험: 리스너 바인드·Access·안전 스위치·모듈 등록.
// 리스너는 포트 0(빈 포트를 OS 가 고름)으로 연다 — 운영 포트(8800~)·모모 포트(8780~)를 건드리지 않는다.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { buildCore, checkStartup, createSecrets, startCore, type CoreOptions, type OttoModule, type RunningCore } from "./core.ts";
import { loadConfig } from "./config.ts";
import { MemorySecrets } from "./memory-secrets.ts";
import { MODULES } from "./modules/index.ts";

const running: RunningCore[] = [];
afterEach(async () => {
  for (const c of running.splice(0)) await c.stop();
});

/** 시험 환경: 빈 포트·임시 데이터 폴더·메모리 비밀·Access 끔(시험 모드) */
function testEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    OTTO_DATA_DIR: mkdtempSync(path.join(tmpdir(), "otto-core-")),
    OTTO_WEB_PORT: "0",
    OTTO_MACHINE_PORT: "0",
    OTTO_RELAY_PORT: "0",
    OTTO_SECRETS: "memory",
    OTTO_TEST_MODE: "1",
    OTTO_ACCESS: "off",
    OTTO_BACKGROUND: "off",
    ...extra,
  };
}

async function start(o: CoreOptions): Promise<RunningCore> {
  const c = await startCore({ log: () => {}, ...o });
  running.push(c);
  return c;
}

const url = (port: number, p: string) => `http://127.0.0.1:${port}${p}`;

/** 가짜 모듈: 경로 하나씩 + background 부름 기록 */
function fakeModules() {
  const calls: string[] = [];
  const mk = (name: string): OttoModule => ({
    name,
    setup: () => void calls.push(`setup:${name}`),
    routes: {
      web: () => new Hono().get(`/${name}`, (c) => c.json({ module: name })),
      machine: () => new Hono().get(`/ingest/${name}`, (c) => c.text(name)),
    },
    background: () => {
      calls.push(`background:${name}`);
      return () => void calls.push(`stop:${name}`);
    },
  });
  return { calls, modules: [mk("fake-a"), mk("fake-b")] };
}

describe("리스너", () => {
  it("web·machine·relay 는 127.0.0.1 에만 바인드된다", async () => {
    const c = await start({ env: testEnv(), modules: MODULES });
    for (const s of Object.values(c.servers)) {
      const a = s.address();
      expect(typeof a === "object" && a?.address).toBe("127.0.0.1");
    }
    expect(await (await fetch(url(c.ports.web, "/healthz"))).json()).toEqual({ ok: true, listener: "web" });
    expect(await (await fetch(url(c.ports.machine, "/healthz"))).json()).toEqual({ ok: true, listener: "machine" });
    expect(await (await fetch(url(c.ports.relay, "/healthz"))).json()).toEqual({ ok: true, listener: "relay" });
  });

  it("machine 리스너에서 /api/today·/api/approvals 같은 앱 경로는 404", async () => {
    const today: OttoModule = { name: "today", routes: { web: () => new Hono().get("/today", (c) => c.json({ ok: true })) } };
    const c = await start({ env: testEnv(), modules: [...MODULES, today] });
    expect((await fetch(url(c.ports.web, "/api/today"))).status).toBe(200);
    for (const p of ["/api/today", "/api/approvals", "/api/events", "/api/status"]) expect((await fetch(url(c.ports.machine, p))).status).toBe(404);
    expect((await fetch(url(c.ports.relay, "/api/today"))).status).toBe(404);
  });

  it("바인드 주소가 127.0.0.1 이 아니면 시작을 거절한다", async () => {
    await expect(buildCore({ env: testEnv({ OTTO_BIND_HOST: "0.0.0.0" }), log: () => {} })).rejects.toThrow(/127\.0\.0\.1/);
  });
});

describe("Access", () => {
  const access = { CF_ACCESS_TEAM_DOMAIN: "team.example.com", CF_ACCESS_AUD: "aud-test", OTTO_OWNER_EMAIL: "owner@example.com" };
  let keys: ReturnType<typeof createLocalJWKSet>;
  let priv: CryptoKey;
  beforeAll(async () => {
    const kp = await generateKeyPair("RS256");
    priv = kp.privateKey;
    keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(kp.publicKey)), kid: "k1", alg: "RS256" }] });
  });

  it("enforce 에서 JWT 없는 /api/* 는 401, 맞는 JWT 는 통과", async () => {
    const env = testEnv({ ...access, OTTO_ACCESS: "enforce", OTTO_TEST_MODE: "" });
    const c = await start({ env, modules: MODULES, accessKeys: keys });
    for (const p of ["/api/approvals", "/api/status", "/api/events", "/api/nope"]) expect((await fetch(url(c.ports.web, p))).status).toBe(401);
    const jwt = await new SignJWT({ email: "owner@example.com" })
      .setProtectedHeader({ alg: "RS256", kid: "k1" })
      .setIssuer("https://team.example.com")
      .setAudience("aud-test")
      .setExpirationTime("5m")
      .sign(priv);
    expect((await fetch(url(c.ports.web, "/api/approvals"), { headers: { "cf-access-jwt-assertion": jwt } })).status).toBe(200);
    // /healthz 는 Access 밖(cloudflared 상태 확인용)
    expect((await fetch(url(c.ports.web, "/healthz"))).status).toBe(200);
  });

  it("Access 끔은 시험 모드가 아니면 시작을 거절한다", async () => {
    await expect(buildCore({ env: testEnv({ OTTO_TEST_MODE: "" }), log: () => {} })).rejects.toThrow(/시험 모드/);
    expect(() => checkStartup(loadConfig({ OTTO_ACCESS: "off", OTTO_BIND_HOST: "0.0.0.0", OTTO_TEST_MODE: "1" }))).toThrow();
    expect(() => checkStartup(loadConfig({ OTTO_ACCESS: "off", OTTO_TEST_MODE: "1" }))).not.toThrow();
    expect(() => checkStartup(loadConfig({}))).not.toThrow();
  });

  it("Access 끔에서도 Cloudflare 를 거친 요청(cf-ray)은 403", async () => {
    const c = await start({ env: testEnv(), modules: MODULES });
    expect((await fetch(url(c.ports.web, "/api/approvals"))).status).toBe(200);
    expect((await fetch(url(c.ports.web, "/api/approvals"), { headers: { "cf-ray": "x-ICN" } })).status).toBe(403);
  });
});

describe("모듈 등록", () => {
  it("가짜 모듈 둘을 목록에 넣으면 web /api·machine 경로가 붙는다", async () => {
    const { calls, modules } = fakeModules();
    const c = await start({ env: testEnv(), modules: [...MODULES, ...modules] });
    expect(await (await fetch(url(c.ports.web, "/api/fake-a"))).json()).toEqual({ module: "fake-a" });
    expect(await (await fetch(url(c.ports.web, "/api/fake-b"))).json()).toEqual({ module: "fake-b" });
    expect(await (await fetch(url(c.ports.machine, "/ingest/fake-b"))).text()).toBe("fake-b");
    expect(calls).toEqual(["setup:fake-a", "setup:fake-b"]);
    expect(await (await fetch(url(c.ports.web, "/api/status"))).json()).toMatchObject({ background: false, modules: ["base", "agent", "google", "cc", "projects", "accounts", "drafts", "asr", "retention", "talks", "g2", "records", "todos", "candidates", "workout", "custom-apps", "record-lines", "vault", "photos", "videos", "plan", "aside", "rhythm", "dispatch", "fake-a", "fake-b"] });
  });

  it("OTTO_BACKGROUND=off 면 background 가 한 번도 불리지 않는다", async () => {
    const { calls, modules } = fakeModules();
    const c = await start({ env: testEnv({ OTTO_BACKGROUND: "off" }), modules });
    await c.stop();
    expect(calls.filter((x) => x.startsWith("background:") || x.startsWith("stop:"))).toEqual([]);
  });

  it("켜져 있으면(기본) background 가 모듈마다 한 번 불리고, 끌 때 거꾸로 멈춘다", async () => {
    const { calls, modules } = fakeModules();
    const env = testEnv();
    delete env.OTTO_BACKGROUND;
    const c = await start({ env, modules });
    expect(calls.filter((x) => x.startsWith("background:"))).toEqual(["background:fake-a", "background:fake-b"]);
    await c.stop();
    expect(calls.filter((x) => x.startsWith("stop:"))).toEqual(["stop:fake-b", "stop:fake-a"]);
  });

  it("모듈 이름이 겹치면 시작하지 않는다", async () => {
    const m: OttoModule = { name: "dup" };
    await expect(buildCore({ env: testEnv(), modules: [m, m], log: () => {} })).rejects.toThrow(/중복/);
  });

  it("services: 앞 모듈이 provide 한 것을 뒤 모듈 routes 가 읽는다(google.approvals)", async () => {
    const google: OttoModule = {
      name: "google-fake",
      setup: (ctx) => ctx.services.provide("google.approvals", { execute: async () => ({ text: "ok" }), status: async () => ({ connected: false }) }),
    };
    const c = await buildCore({ env: testEnv(), modules: [...MODULES.filter((m) => m.name !== "google"), google], log: () => {} });
    expect(await (await c.web.request("/api/settings")).json()).toMatchObject({ google: { connected: false }, pendingApprovals: 0 });
    c.ctx.repo.db.close();
  });
});

describe("비밀 저장소 스위치", () => {
  it("OTTO_SECRETS=memory 면 keychain 구현을 부르지 않는다(가짜 실행기 기록)", async () => {
    const made: string[] = [];
    const keychain = () => {
      made.push("keychain");
      return new MemorySecrets();
    };
    const c = await start({ env: testEnv(), modules: MODULES, keychain });
    // 푸시 VAPID 열쇠 만들기(비밀 저장소 쓰기)까지 돌려도 keychain 은 안 불린다
    const r = await fetch(url(c.ports.web, "/api/push"));
    expect(r.status).toBe(200);
    expect(typeof ((await r.json()) as { publicKey: string }).publicKey).toBe("string");
    expect(made).toEqual([]);
    expect(createSecrets({ secrets: "memory" }, keychain)).toBeInstanceOf(MemorySecrets);
    expect(made).toEqual([]);
  });

  it("keychain 모드면 keychain 구현을 한 번 만든다", async () => {
    const made: string[] = [];
    const env = testEnv();
    delete env.OTTO_SECRETS;
    const c = await buildCore({ env, keychain: () => (made.push("keychain"), new MemorySecrets()), log: () => {} });
    expect(made).toEqual(["keychain"]);
    c.ctx.repo.db.close();
  });
});
