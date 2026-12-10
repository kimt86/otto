// 안경 서비스 모듈(U14b) 시험: 실제 core(포트 0·임시 데이터·메모리 비밀·Access 끔 시험 모드) + 가짜 fetch(날씨 등 바깥에 닿지 않게).
// - 토큰 없는 hello → 4자리 연결 번호, 웹 /api/g2/pairings/:code/approve → 기기 토큰 한 번, kv g2.devices 에는 sha256 해시만
// - 모모 형식 kv g2.devices(합성)를 넣으면 그 토큰으로 ready(다시 짝 맺지 않음)
// - 마이크 고르기(O-25): 여러 기기가 붙어도 듣는 것은 하나(/api/g2/mics 목록·고르기·자동)
// - /g2/stream 은 machine 리스너에만 — web 리스너에서는 404, WebSocket 도 끊김
// - OTTO_BACKGROUND=off 면 G2Service 뒤 작업(start)이 안 돈다, 켜면 돈다. /g2/app/* 서버 판은 기기 토큰으로
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { startCore, type RunningCore } from "../core.ts";
import { BYTES_PER_MS } from "../g2/stream.ts";
import { createG2Module } from "./g2.ts";
import { MODULES } from "./index.ts";

const running: RunningCore[] = [];
afterEach(async () => {
  for (const c of running.splice(0)) await c.stop();
});

const tmp = (p: string) => mkdtempSync(path.join(tmpdir(), p));
const sha = (t: string) => createHash("sha256").update(t).digest("hex");

function testEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    OTTO_DATA_DIR: tmp("otto-g2-mod-"),
    OTTO_WEB_PORT: "0",
    OTTO_MACHINE_PORT: "0",
    OTTO_RELAY_PORT: "0",
    OTTO_SECRETS: "memory",
    OTTO_TEST_MODE: "1",
    OTTO_ACCESS: "off",
    OTTO_BACKGROUND: "off",
    OTTO_G2_SOUND: "off",
    OTTO_CC_POLICY_FILE: path.join(tmp("otto-cc-pol-"), "none.yaml"),
    OTTO_POLICY_FILE: path.join(tmp("otto-pol-"), "none.yaml"),
    ...extra,
  };
}

/** 바깥 HTTP 를 부른 기록만 남기는 가짜(날씨는 실패로) */
function fakeFetch() {
  const urls: string[] = [];
  const f = (async (u: string | URL | Request) => {
    urls.push(String(u));
    return new Response("{}", { status: 503 });
  }) as typeof fetch;
  return { urls, f };
}

async function start(env: NodeJS.ProcessEnv, remoteDir?: string): Promise<{ core: RunningCore; urls: string[] }> {
  const ff = fakeFetch();
  const modules = MODULES.map((m) => (m.name === "g2" ? createG2Module({ fetch: ff.f, ...(remoteDir ? { remoteDir } : {}) }) : m));
  const core = await startCore({ env, modules, log: () => {} });
  running.push(core);
  return { core, urls: ff.urls };
}

function client(url: string) {
  const ws = new WebSocket(url);
  const got: Record<string, unknown>[] = [];
  const waiters: (() => void)[] = [];
  ws.on("message", (d, bin) => {
    if (bin) return;
    got.push(JSON.parse(String(d)));
    waiters.splice(0).forEach((w) => w());
  });
  const next = async (...ts: string[]) => {
    for (;;) {
      const m = got.find((x) => ts.includes(x.t as string));
      if (m) return m;
      await new Promise<void>((r) => waiters.push(r));
    }
  };
  const open = new Promise<void>((r, j) => {
    ws.on("open", () => r());
    ws.on("error", j);
  });
  const closed = new Promise<number>((r) => ws.on("close", (code) => r(code)));
  /** 소리 100ms 한 조각(녹음 시각 + s16) */
  const sound = () => {
    const b = Buffer.alloc(8 + 100 * BYTES_PER_MS, 1);
    b.writeDoubleLE(Date.now(), 0);
    ws.send(b);
  };
  return { ws, got, next, open, closed, sound, json: (m: unknown) => ws.send(JSON.stringify(m)) };
}

const streamUrl = (c: RunningCore) => `ws://127.0.0.1:${c.ports.machine}/g2/stream`;
const api = (c: RunningCore, p: string, init?: RequestInit) => fetch(`http://127.0.0.1:${c.ports.web}/api${p}`, init);
const tick = (ms = 50) => new Promise((r) => setTimeout(r, ms));

describe("짝 맺기(연결 번호 → 웹 허용 → 기기 토큰)", () => {
  it("토큰 없는 hello 는 4자리 번호, 웹에서 허용하면 토큰이 한 번 내려오고 kv g2.devices 에는 해시만 남는다", async () => {
    const { core } = await start(testEnv());
    const a = client(streamUrl(core));
    await a.open;
    a.json({ t: "hello", deviceId: "g2-dev-aaaa1111" });
    const { code } = (await a.next("pair")) as { code: string };
    expect(code).toMatch(/^\d{4}$/);
    const st = (await (await api(core, "/g2")).json()) as { pending: { code: string; deviceId: string }[] };
    expect(st.pending).toMatchObject([{ code, deviceId: "g2-dev-aaaa1111" }]);
    // 없는 번호는 409
    expect((await api(core, "/g2/pairings/0000x/approve", { method: "POST" })).status).toBe(409);
    expect((await api(core, `/g2/pairings/${code}/approve`, { method: "POST" })).status).toBe(200);
    const { token } = (await a.next("paired")) as { token: string };
    await a.next("ready");
    expect(token.length).toBeGreaterThanOrEqual(32);
    expect(a.got.filter((m) => m.t === "paired")).toHaveLength(1);
    const kv = core.ctx.repo.getKv("g2.devices")!;
    expect(kv).not.toContain(token);
    expect(JSON.parse(kv)).toMatchObject([{ id: "g2-dev-aaaa1111", tokenHash: sha(token) }]);
    // 같은 번호를 다시 허용할 수 없다(한 번만)
    expect((await api(core, `/g2/pairings/${code}/approve`, { method: "POST" })).status).toBe(409);
    a.ws.close();
    await a.closed;

    // 그 토큰으로 다시 붙으면 번호 없이 ready, 토큰은 다시 안 내려온다
    const b = client(streamUrl(core));
    await b.open;
    b.json({ t: "hello", deviceId: "g2-dev-aaaa1111", token });
    await b.next("ready");
    expect(b.got.some((m) => m.t === "pair" || m.t === "paired")).toBe(false);
    b.ws.close();
  });

  it("모모 형식 kv g2.devices(합성)를 넣으면 그 토큰으로 바로 ready — 이어받기 뒤 다시 짝 맺지 않는다", async () => {
    const { core } = await start(testEnv());
    const token = "synthetic-token-for-test-0123456789abcdef";
    core.ctx.repo.setKv("g2.devices", JSON.stringify([{ id: "g2-momo-dev-0001", tokenHash: sha(token), createdAt: "2026-11-01T00:00:00.000Z", lastSeenAt: "2026-12-01T00:00:00.000Z" }]));
    const a = client(streamUrl(core));
    await a.open;
    a.json({ t: "hello", deviceId: "g2-momo-dev-0001", token });
    await a.next("ready");
    expect(a.got.some((m) => m.t === "pair")).toBe(false);
    // 틀린 토큰이면 다시 연결 번호
    const b = client(streamUrl(core));
    await b.open;
    b.json({ t: "hello", deviceId: "g2-momo-dev-0001", token: "wrong" });
    expect(((await b.next("pair")) as { code: string }).code).toMatch(/^\d{4}$/);
    a.ws.close();
    b.ws.close();
  });
});

describe("마이크 고르기(O-25) — 둘 다 붙고, 듣는 것은 하나", () => {
  it("다른 기기가 듣는 중이어도 ready. 자동은 나중에 켠 것, /api/g2/mics 로 목록·고르기·자동", async () => {
    const { core } = await start(testEnv());
    const tokens = new Map<string, string>();
    for (const id of ["ext-mic-aaaa0001", "ext-mic-bbbb0002"]) tokens.set(id, (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, ""));
    core.ctx.repo.setKv(
      "g2.devices",
      JSON.stringify([...tokens].map(([id, t]) => ({ id, tokenHash: sha(t), createdAt: "2026-12-01T00:00:00.000Z", lastSeenAt: null }))),
    );
    const a = client(streamUrl(core));
    await a.open;
    a.json({ t: "hello", deviceId: "ext-mic-aaaa0001", token: tokens.get("ext-mic-aaaa0001"), kind: "external", name: "회의실 마이크" });
    await a.next("ready");
    a.sound();
    await tick();
    const b = client(streamUrl(core));
    await b.open;
    b.json({ t: "hello", deviceId: "ext-mic-bbbb0002", token: tokens.get("ext-mic-bbbb0002"), kind: "external" });
    expect(await b.next("ready", "busy")).toMatchObject({ t: "ready" });
    b.sound();
    await tick();
    const api = `http://127.0.0.1:${core.ports.web}/api/g2/mics`;
    type Mics = { mics: { id: string; name: string; state: string; heard: boolean }[]; selection: { pinned: string | null; heard: string | null } };
    let r = (await (await fetch(api)).json()) as Mics;
    // 자동: 나중에 켠 b 가 듣는다, a 는 소리가 와도 대기
    expect(r.selection).toEqual({ pinned: null, heard: "ext-mic-bbbb0002" });
    expect(r.mics.map((m) => [m.id, m.state])).toEqual([
      ["ext-mic-bbbb0002", "heard"],
      ["ext-mic-aaaa0001", "standby"],
    ]);
    expect(r.mics.find((m) => m.id === "ext-mic-aaaa0001")!.name).toBe("회의실 마이크");
    // a 를 고른다
    const sel = await fetch(`${api}/select`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: "ext-mic-aaaa0001" }) });
    expect(sel.status).toBe(200);
    r = (await sel.json()) as Mics;
    expect(r.selection).toEqual({ pinned: "ext-mic-aaaa0001", heard: "ext-mic-aaaa0001" });
    expect(a.got.filter((m) => m.t === "mic").at(-1)).toEqual({ t: "mic", heard: true });
    expect(b.got.filter((m) => m.t === "mic").at(-1)).toMatchObject({ t: "mic", heard: false });
    // 아무도 끊기지 않았다
    const live = core.ctx.services.get("g2")!.status().live;
    expect(live.map((l) => [l.deviceId, l.heard]).sort()).toEqual([
      ["ext-mic-aaaa0001", true],
      ["ext-mic-bbbb0002", false],
    ]);
    // 모르는 기기는 404, 자동으로
    expect((await fetch(`${api}/select`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: "ext-nope-00000000" }) })).status).toBe(404);
    r = (await (await fetch(`${api}/select`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: null }) })).json()) as Mics;
    // 고른 a 가 자동 차례 맨 앞이 되어 자동으로 돌아가도 a 가 듣는다
    expect(r.selection).toEqual({ pinned: null, heard: "ext-mic-aaaa0001" });
    a.ws.close();
    b.ws.close();
  });
});

describe("/g2/stream 자리", () => {
  it("machine 리스너에만 있다 — web 리스너는 HTTP 404, WebSocket 도 끊는다", async () => {
    const { core } = await start(testEnv());
    expect((await fetch(`http://127.0.0.1:${core.ports.web}/g2/stream`)).status).toBe(404);
    const w = new WebSocket(`ws://127.0.0.1:${core.ports.web}/g2/stream`);
    const failed = await new Promise<boolean>((r) => {
      w.on("open", () => r(false));
      w.on("error", () => r(true));
    });
    expect(failed).toBe(true);
    // machine 은 받는다
    const a = client(streamUrl(core));
    await a.open;
    a.json({ t: "hello", deviceId: "g2-dev-cccc3333" });
    await a.next("pair");
    a.ws.close();
    // machine 리스너엔 앱 API 가 없다
    expect((await fetch(`http://127.0.0.1:${core.ports.machine}/api/g2`)).status).toBe(404);
    // 모르는 machine 업그레이드는 끊는다
    const x = new WebSocket(`ws://127.0.0.1:${core.ports.machine}/nope`);
    expect(await new Promise<boolean>((r) => (x.on("open", () => r(false)), x.on("error", () => r(true))))).toBe(true);
  });

  it("폰 마이크(WEB_MIC_PATH)는 web 리스너에서 웹 API 토큰으로 붙는다", async () => {
    const { core } = await start(testEnv());
    const r = (await (await api(core, "/g2/web-mic", { method: "POST" })).json()) as { deviceId: string; token: string; path: string };
    expect(r.path).toBe("/api/g2/web-mic/stream");
    const a = client(`ws://127.0.0.1:${core.ports.web}${r.path}`);
    await a.open;
    a.json({ t: "hello", deviceId: r.deviceId, token: r.token });
    await a.next("ready");
    a.ws.close();
  });
});

describe("뒤 작업 스위치·서버 판", () => {
  const started = (c: RunningCore) => (c.ctx.services.get("g2") as unknown as { started: boolean }).started;

  it("OTTO_BACKGROUND=off 면 G2Service 뒤 작업이 안 돈다, 켜면 돈다", async () => {
    const off = await start(testEnv());
    expect(started(off.core)).toBe(false);
    const on = await start(testEnv({ OTTO_BACKGROUND: "on" }));
    expect(started(on.core)).toBe(true);
  });

  it("machine /g2/app/* 는 짝 맺은 기기 토큰으로만, /g2/probe.js 는 열림", async () => {
    const dir = tmp("otto-g2remote-");
    writeFileSync(path.join(dir, "remote.json"), '{"sha":"abc"}');
    const { core } = await start(testEnv(), dir);
    const token = "synthetic-token-remote-0123456789abcdef";
    core.ctx.repo.setKv("g2.devices", JSON.stringify([{ id: "g2-dev-dddd4444", tokenHash: sha(token), createdAt: "2026-12-01T00:00:00.000Z", lastSeenAt: null }]));
    const m = (p: string, h: Record<string, string> = {}) => fetch(`http://127.0.0.1:${core.ports.machine}${p}`, { headers: h });
    expect((await m("/g2/app/remote.json", { authorization: `Bearer ${token}`, "x-momo-device": "g2-dev-dddd4444" })).status).toBe(200);
    expect((await m("/g2/app/remote.json", { authorization: `Bearer ${token}`, "x-otto-device": "g2-dev-dddd4444" })).status).toBe(200);
    expect((await m("/g2/app/remote.json", { authorization: "Bearer wrong", "x-momo-device": "g2-dev-dddd4444" })).status).toBe(401);
    expect((await m("/g2/probe.js?k=tag")).status).toBe(200);
    // web 리스너에는 없다
    expect((await fetch(`http://127.0.0.1:${core.ports.web}/g2/app/remote.json`)).status).toBe(404);
  });
});
