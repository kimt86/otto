import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
// 모모 apps.test.ts 에서 복사(U03). G2 서버 판(/g2/app/*·/g2/probe) 시험은 그 경로와 함께 g2 모듈(U14b)로 간다.
import { tmpdir } from "node:os";
import path from "node:path";
import type { MiddlewareHandler } from "hono";
import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import { createMachineApp, createRelayApp, createWebApp, sameOriginWrites, type WebDeps } from "./apps.ts";

describe("리스너 분리", () => {
  it("web/machine 은 서로 다른 앱이다", async () => {
    const web = await createWebApp().request("/healthz");
    const machine = await createMachineApp().request("/healthz");
    expect(await web.json()).toEqual({ ok: true, listener: "web" });
    expect(await machine.json()).toEqual({ ok: true, listener: "machine" });
    expect(await (await createRelayApp().request("/healthz")).json()).toEqual({ ok: true, listener: "relay" });
  });

  it("다시 로그인(/api/login)은 인증을 거친 뒤 첫 화면으로 — 인증이 없으면 막힌다", async () => {
    const pass: MiddlewareHandler = async (_c, next) => next();
    const deny: MiddlewareHandler = async (c) => c.json({ error: "unauthorized" }, 401);
    const ok = await createWebApp({ guard: pass } as unknown as WebDeps).request("/api/login");
    expect(ok.status).toBe(302);
    expect(ok.headers.get("location")).toBe("/");
    expect((await createWebApp({ guard: deny } as unknown as WebDeps).request("/api/login")).status).toBe(401);
  });

  it("machine 은 공개 정적 페이지(홈·개인정보처리방침)와 /healthz 만 — 앱 API 없음", async () => {
    const m = createMachineApp();
    expect((await m.request("/")).status).toBe(200);
    const privacy = await m.request("/privacy");
    expect(privacy.status).toBe(200);
    expect(await privacy.text()).toContain("Anthropic");
    expect(await (await m.request("/")).text()).toContain("OTTO");
    for (const p of ["/api/threads", "/api/approvals", "/api/today", "/api/google/connect", "/api/google/callback?code=x&state=y"]) {
      expect((await m.request(p)).status).toBe(404);
    }
  });

  it("모듈이 machine 에 /api 경로를 내도 막힌다 — 앱 API 는 web 에만", async () => {
    const leak = new Hono();
    leak.get("/api/today", (c) => c.json({ leaked: true }));
    leak.get("/ingest/ping", (c) => c.text("ok"));
    const m = createMachineApp({ routes: [leak] });
    expect((await m.request("/api/today")).status).toBe(404);
    expect((await m.request("/ingest/ping")).status).toBe(200);
    const r = createRelayApp({ routes: [leak] });
    expect((await r.request("/api/today")).status).toBe(404);
  });

  it("web /api 라우터는 guard 를 거친다 — 없는 /api 경로는 404 JSON", async () => {
    const api = new Hono();
    api.get("/today", (c) => c.json({ ok: true }));
    const deny: MiddlewareHandler = async (c) => c.json({ error: "unauthorized" }, 401);
    const pass: MiddlewareHandler = async (_c, next) => next();
    expect((await createWebApp({ guard: deny, api: [api] }).request("/api/today")).status).toBe(401);
    const ok = createWebApp({ guard: pass, api: [api], status: () => ({ pendingApprovals: 0 }) });
    expect(await (await ok.request("/api/today")).json()).toEqual({ ok: true });
    expect(await (await ok.request("/api/status")).json()).toEqual({ pendingApprovals: 0 });
    expect((await ok.request("/api/nope")).status).toBe(404);
  });
});

describe("정적 파일 캐시", () => {
  it("해시가 붙은 assets 만 오래 캐시하고 sw.js·index.html·SPA 경로는 매번 확인", async () => {
    const dist = mkdtempSync(path.join(tmpdir(), "otto-dist-"));
    mkdirSync(path.join(dist, "assets"));
    writeFileSync(path.join(dist, "index.html"), "<!doctype html>");
    writeFileSync(path.join(dist, "sw.js"), "self");
    writeFileSync(path.join(dist, "assets", "index-BC9lH4Vq.js"), "x");
    const pass: MiddlewareHandler = async (_c, next) => next();
    const app = createWebApp({ guard: pass, webDistDir: dist } as unknown as WebDeps);
    const cc = async (p: string) => {
      const r = await app.request(p);
      expect(r.status).toBe(200);
      return r.headers.get("cache-control");
    };
    expect(await cc("/assets/index-BC9lH4Vq.js")).toBe("public, max-age=31536000, immutable");
    expect(await cc("/sw.js")).toBe("no-cache");
    expect(await cc("/")).toBe("no-cache");
    expect(await cc("/t/abc")).toBe("no-cache");
    // 지난 배포의 해시 주소 → index.html 대체 → 오래 캐시하면 안 된다
    expect(await cc("/assets/index-OldHash12.js")).toBe("no-cache");
    rmSync(dist, { recursive: true });
  });
});

describe("다른 사이트발 쓰기 요청 막기", () => {
  const app = new Hono();
  app.use("/api/*", sameOriginWrites(["https://otto.akadia.app"], false));
  app.post("/api/x", (c) => c.json({ ok: true }));
  app.get("/api/x", (c) => c.json({ ok: true }));
  const local = new Hono();
  local.use("/api/*", sameOriginWrites(["https://otto.akadia.app"], true));
  local.post("/api/x", (c) => c.json({ ok: true }));
  const post = (a: Hono, headers: Record<string, string>) => a.request("/api/x", { method: "POST", headers });

  it("우리 Origin·Origin 없는 요청만 받고, 다른 Origin·cross-site 는 403. 읽기(GET)는 그대로", async () => {
    expect((await post(app, { origin: "https://otto.akadia.app" })).status).toBe(200);
    expect((await post(app, {})).status).toBe(200);
    expect((await post(app, { origin: "https://evil.example" })).status).toBe(403);
    expect((await post(app, { origin: "http://localhost:5173" })).status).toBe(403);
    expect((await post(app, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await app.request("/api/x", { headers: { origin: "https://evil.example" } })).status).toBe(200);
  });

  it("로컬 개발(Access 끔)에서는 localhost Origin 도 받는다", async () => {
    expect((await post(local, { origin: "http://localhost:5173" })).status).toBe(200);
    expect((await post(local, { origin: "http://127.0.0.1:28801" })).status).toBe(200);
    expect((await post(local, { origin: "http://localhost.evil.example" })).status).toBe(403);
  });
});
