// 웹 앱 「폰 마이크로 듣기」(2026-11-14): 웹 API 가 내준 토큰으로 플러그인과 같은 길(/g2/stream)에 붙어 소리를 보낸다
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { g2Routes } from "../api/g2.ts";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { G2Service, WEB_MIC_ID, WEB_MIC_PATH } from "./service.ts";
import { BYTES_PER_MS } from "./stream.ts";

let server: Server;
let g2: G2Service;
let repo: Repo;
let dir: string;
let port: number;
let web: Server;
let webPort: number;

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "otto-webmic-"));
  repo = new Repo(openDb(":memory:"));
  g2 = new G2Service({ repo, bus: new EventBus(repo), dataDir: dir, latestBuildFile: path.join(dir, "g2-version.json") });
  server = createServer((_q, s) => s.writeHead(404).end());
  g2.attach(server);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as { port: number }).port;
  web = createServer((_q, s) => s.writeHead(404).end());
  g2.attachWeb(web);
  await new Promise<void>((r) => web.listen(0, "127.0.0.1", r));
  webPort = (web.address() as { port: number }).port;
});
afterEach(() => {
  g2.close();
  server.close();
  web.close();
});

/** 기본은 웹 리스너의 웹 마이크 길. machine: 플러그인 길(/g2/stream) */
function client(machine = false) {
  const ws = new WebSocket(machine ? `ws://127.0.0.1:${port}/g2/stream` : `ws://127.0.0.1:${webPort}${WEB_MIC_PATH}`);
  const got: Record<string, unknown>[] = [];
  const waiters: (() => void)[] = [];
  ws.on("message", (d, bin) => {
    if (bin) return;
    got.push(JSON.parse(String(d)));
    waiters.splice(0).forEach((w) => w());
  });
  const next = async (t: string) => {
    for (;;) {
      const m = got.find((x) => x.t === t);
      if (m) return m;
      await new Promise<void>((r) => waiters.push(r));
    }
  };
  const open = new Promise<void>((r) => ws.on("open", () => r()));
  const closed = new Promise<number>((r) => ws.on("close", (code) => r(code)));
  ws.on("error", () => {});
  return { ws, next, open, closed, got };
}
const frame = (at: number, ms: number) => {
  const b = Buffer.alloc(8 + ms * BYTES_PER_MS, 1);
  b.writeDoubleLE(at, 0);
  return b;
};
const logLines = () =>
  readFileSync(path.join(dir, "g2", "log.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as { t: string; deviceId?: string; reason?: string; audioMs?: number });
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));

describe("웹 앱 폰 마이크", () => {
  it("웹 API 가 새 토큰과 소리 보낼 경로(같은 출처)를 준다 — DB 에는 해시만", async () => {
    const res = await g2Routes(g2).request("/g2/web-mic", { method: "POST" });
    expect(res.status).toBe(200);
    const b = (await res.json()) as { deviceId: string; token: string; path: string };
    expect(b).toMatchObject({ deviceId: WEB_MIC_ID, path: WEB_MIC_PATH });
    expect(b.token.length).toBeGreaterThan(30);
    expect(g2.tokenOk(WEB_MIC_ID, b.token)).toBe(true);
    expect(JSON.stringify(g2.devices())).not.toContain(b.token);
  });

  it("그 토큰으로 hello 하면 연결 번호 없이 바로 ready, 보낸 소리가 받아진다", async () => {
    const { token } = g2.webMicToken("me");
    const c = client();
    await c.open;
    c.ws.send(JSON.stringify({ t: "hello", deviceId: WEB_MIC_ID, token }));
    await c.next("ready");
    expect(c.got.some((m) => m.t === "pair")).toBe(false);
    const at = Date.now();
    c.ws.send(frame(at, 200));
    c.ws.send(frame(at + 200, 200));
    await tick(60);
    c.ws.send(JSON.stringify({ t: "bye" }));
    c.ws.close();
    await c.closed;
    await tick();
    const d = logLines().find((l) => l.t === "disconnected" && l.deviceId === WEB_MIC_ID)!;
    expect(d.audioMs).toBe(400);
  });

  it("「멈추기」({ t: bye }) 뒤 끊기면 「녹음 끊김」 알림을 걸지 않는다. 그냥 끊기면 건다", async () => {
    const timers = (g2 as unknown as { lostTimers: Map<string, unknown> }).lostTimers;
    const { token } = g2.webMicToken("me");
    const a = client();
    await a.open;
    a.ws.send(JSON.stringify({ t: "hello", deviceId: WEB_MIC_ID, token }));
    await a.next("ready");
    a.ws.send(JSON.stringify({ t: "bye" }));
    a.ws.close();
    await a.closed;
    await tick();
    expect(timers.has(WEB_MIC_ID)).toBe(false);
    expect(logLines().findLast((l) => l.t === "disconnected")!.reason).toBe("멈춤");

    const b = client();
    await b.open;
    b.ws.send(JSON.stringify({ t: "hello", deviceId: WEB_MIC_ID, token }));
    await b.next("ready");
    b.ws.close();
    await b.closed;
    await tick();
    expect(timers.has(WEB_MIC_ID)).toBe(true);
    expect(logLines().findLast((l) => l.t === "disconnected")!.reason).toBe("연결 끊김");
  });

  it("다른 곳에서 다시 켜면 토큰이 바뀐다: 웹 길에서는 옛 토큰·다른 기기·토큰 없음을 연결 번호 없이 닫는다(4001)", async () => {
    const old = g2.webMicToken("me").token;
    const fresh = g2.webMicToken("me").token;
    expect(g2.tokenOk(WEB_MIC_ID, old)).toBe(false);
    expect(g2.tokenOk(WEB_MIC_ID, fresh)).toBe(true);
    expect(g2.devices().filter((d) => d.id === WEB_MIC_ID)).toHaveLength(1);
    for (const hello of [{ deviceId: WEB_MIC_ID, token: old }, { deviceId: WEB_MIC_ID }, { deviceId: "some-other-device", token: fresh }]) {
      const c = client();
      await c.open;
      c.ws.send(JSON.stringify({ t: "hello", ...hello }));
      expect(await c.closed).toBe(4001);
      expect(c.got).toEqual([]);
    }
    expect(g2.status().pending).toEqual([]);
  });

  it("웹 리스너는 그 경로 밖의 WebSocket 을 받지 않는다. 플러그인 길(/g2/stream)은 그대로 연결 번호를 묻는다", async () => {
    const bad = new WebSocket(`ws://127.0.0.1:${webPort}/g2/stream`);
    await new Promise<void>((r) => {
      bad.on("error", () => r());
      bad.on("close", () => r());
    });
    expect(bad.readyState).not.toBe(WebSocket.OPEN);
    const c = client(true);
    await c.open;
    c.ws.send(JSON.stringify({ t: "hello", deviceId: "plugin-device-1" }));
    await c.next("pair");
    c.ws.close();
  });
});
