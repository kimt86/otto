// docs/external-mic/otto-mic.mjs(바깥 도구가 마이크 소리를 보내는 예제)를 실제 G2Service 에 붙여 본다:
// 처음 → 연결 번호 → 허용 → 토큰 저장 → 소리 도착, 다시 실행하면 번호 없이 바로, 끝내면 bye(「녹음 끊김」 없음).
// 한 번에 하나(12-07): 다른 기기가 듣는 중이면 busy → OTTO_MIC_TAKEOVER(ask·yes·no), 안경으로 넘어가면 replaced → 종료 코드 4·다시 안 붙음.
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { G2Service, REPLACED_CODE, WEB_MIC_ID } from "./service.ts";
import { BYTES_PER_MS, decodeFrame } from "./stream.ts";

const SCRIPT = path.resolve(import.meta.dirname, "../../../../docs/external-mic/otto-mic.mjs");

let server: Server;
let g2: G2Service;
let repo: Repo;
let bus: EventBus;
let dir: string;
let port: number;
const kids: ChildProcess[] = [];

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "otto-extmic-"));
  repo = new Repo(openDb(":memory:"));
  bus = new EventBus(repo);
  g2 = new G2Service({ repo, bus, dataDir: dir, latestBuildFile: path.join(dir, "g2-version.json") });
  server = createServer((_q, s) => s.writeHead(404).end());
  g2.attach(server);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as { port: number }).port;
});
afterEach(() => {
  for (const k of kids.splice(0)) k.kill("SIGKILL");
  g2.close();
  server.close();
});

/** 조용한 사인파(진폭 0.02) s16le 16kHz — 자동 증폭이 키우는지 보려고 작게 */
function tone(ms: number): Buffer {
  const n = (16_000 * ms) / 1000;
  const b = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / 16_000) * 0.02 * 32767), i * 2);
  return b;
}

/** detached: 새 세션(조종 터미널 없음 — /dev/tty 를 못 연다) */
function run(state: string, env: Record<string, string> = {}, detached = false) {
  const k = spawn(process.execPath, [SCRIPT], {
    env: { ...process.env, OTTO_MIC_URL: `ws://127.0.0.1:${port}/g2/stream`, OTTO_MIC_STATE: state, OTTO_MIC_NAME: "test", ...env },
    stdio: ["pipe", "pipe", "pipe"],
    detached,
  });
  kids.push(k);
  let err = "";
  let outText = "";
  k.stderr!.on("data", (d) => (err += String(d)));
  k.stdout!.on("data", (d) => (outText += String(d)));
  /** 표준 출력의 { event } 줄 */
  const events = () =>
    outText
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as Record<string, unknown>)
      .filter((o) => "event" in o);
  const until = async (re: RegExp, ms = 5000) => {
    const t0 = Date.now();
    for (;;) {
      const m = re.exec(err);
      if (m) return m;
      if (Date.now() - t0 > ms) throw new Error(`기다림 초과: ${re} — ${err}`);
      await new Promise((r) => setTimeout(r, 20));
    }
  };
  const exited = new Promise<number | null>((r) => k.on("exit", (c) => r(c)));
  return { k, until, exited, err: () => err, events };
}

const waitFor = async (ok: () => boolean, ms = 3000) => {
  const t0 = Date.now();
  while (!ok()) {
    if (Date.now() - t0 > ms) throw new Error("기다림 초과");
    await new Promise((r) => setTimeout(r, 20));
  }
};

describe("바깥 마이크 예제(otto-mic.mjs)", () => {
  it("연결 번호 → 허용 → 토큰 저장(600) → 소리 도착 → 다시 실행은 번호 없이 → 끝내면 bye", async () => {
    const lost: unknown[] = [];
    bus.subscribe((e) => {
      if (e.type === "g2.stream_lost") lost.push(e);
    });
    const state = path.join(dir, "mic.json");
    const a = run(state);
    const [, code] = (await a.until(/연결 번호 (\d{4})/))!;
    expect(g2.approve(code!, "me")).toBe(true);
    await a.until(/연결됨/);
    const saved = JSON.parse(readFileSync(state, "utf8")) as { deviceId: string; token: string };
    expect(saved.deviceId).toMatch(/^test-[0-9a-f]{12}$/);
    expect(saved.token.length).toBeGreaterThan(20);
    expect(statSync(state).mode & 0o777).toBe(0o600);
    expect(a.err()).not.toContain(saved.token); // 토큰은 출력하지 않는다

    a.k.stdin!.write(tone(1000));
    await waitFor(() => (g2.status().live[0]?.audioMs ?? 0) >= 1000);
    expect(g2.status().live[0]!.deviceId).toBe(saved.deviceId);
    a.k.kill("SIGINT");
    expect(await a.exited).toBe(0);

    const b = run(state);
    await b.until(/연결됨/);
    expect(b.err()).not.toMatch(/연결 번호/);
    b.k.stdin!.end(tone(500));
    expect(await b.exited).toBe(0);
    await waitFor(() => g2.status().live.length === 0);
    expect(lost).toHaveLength(0);
  }, 20_000);

  it("프레임 모양: G2U1 + 녹음 시각 + μ-law, 작은 소리는 자동 증폭으로 커진다", async () => {
    const mod = (await import(SCRIPT)) as {
      frame: (at: number, pcm: Int16Array) => Uint8Array;
      AutoGain: new () => { push: (p: Int16Array) => Int16Array };
    };
    const g = new mod.AutoGain();
    const quiet = new Int16Array(tone(100).buffer.slice(0));
    const loud = g.push(quiet);
    const peak = (p: Int16Array) => Math.max(...Array.from(p, Math.abs));
    expect(peak(loud)).toBeGreaterThan(peak(quiet) * 10);
    const at = 1_800_000_000_000;
    const f = decodeFrame(Buffer.from(mod.frame(at, loud)));
    expect(f?.at).toBe(at);
    expect(f?.pcm.length).toBe(1600 * 2);
  });
});

/** 다른 기기 하나(ws 클라이언트): phone = 웹 마이크 토큰, glasses = 등록 + build */
async function device(kind: "phone" | "glasses") {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/g2/stream`);
  const got: Record<string, unknown>[] = [];
  ws.on("message", (d, bin) => void (!bin && got.push(JSON.parse(String(d)))));
  const closed = new Promise<number>((r) => ws.on("close", (c) => r(c)));
  ws.on("error", () => {});
  await new Promise<void>((r) => ws.on("open", () => r()));
  if (kind === "phone") ws.send(JSON.stringify({ t: "hello", deviceId: WEB_MIC_ID, token: g2.webMicToken("me").token }));
  else {
    ws.send(JSON.stringify({ t: "hello", deviceId: "g2-glasses-0001", build: { version: "0.5.9", sha: "abc1234", dirty: false, builtAt: "2026-12-01T00:00:00Z" } }));
    await waitFor(() => got.some((m) => m.t === "pair"));
    g2.approve((got.find((m) => m.t === "pair") as { code: string }).code, "me");
  }
  await waitFor(() => got.some((m) => m.t === "ready"));
  const sound = () => {
    const b = Buffer.alloc(8 + 100 * BYTES_PER_MS, 1);
    b.writeDoubleLE(Date.now(), 0);
    ws.send(b);
  };
  return { ws, got, closed, sound };
}

/** 예제의 기기를 미리 등록해 상태 파일에 */
async function registered(): Promise<string> {
  const deviceId = "test-0a1b2c3d4e5f";
  const ws = new WebSocket(`ws://127.0.0.1:${port}/g2/stream`);
  const got: Record<string, unknown>[] = [];
  ws.on("message", (d) => void got.push(JSON.parse(String(d))));
  await new Promise<void>((r) => ws.on("open", () => r()));
  ws.send(JSON.stringify({ t: "hello", deviceId }));
  await waitFor(() => got.some((m) => m.t === "pair"));
  g2.approve((got.find((m) => m.t === "pair") as { code: string }).code, "me");
  await waitFor(() => got.some((m) => m.t === "paired"));
  const token = (got.find((m) => m.t === "paired") as { token: string }).token;
  ws.send(JSON.stringify({ t: "bye" }));
  ws.close();
  await waitFor(() => g2.status().live.length === 0);
  const state = path.join(dir, "mic.json");
  writeFileSync(state, JSON.stringify({ deviceId, token }), { mode: 0o600 });
  return state;
}

describe("바깥 마이크 예제 — 소리를 보내는 기기는 한 번에 하나", () => {
  it("다른 기기가 듣는 중: OTTO_MIC_TAKEOVER=no 면 busy·declined 를 알리고 종료 코드 3, 보내던 기기는 그대로", async () => {
    const state = await registered();
    const p = await device("phone");
    p.sound();
    await waitFor(() => g2.status().live.some((l) => l.active));
    const a = run(state, { OTTO_MIC_TAKEOVER: "no" });
    expect(await a.exited).toBe(3);
    expect(a.events()).toEqual([
      { event: "busy", active: { kind: "phone", deviceId: WEB_MIC_ID, since: expect.any(String) }, takeover: "no" },
      { event: "declined" },
    ]);
    expect(a.err()).toContain("폰 마이크가 이미 듣는 중입니다");
    expect(p.ws.readyState).toBe(WebSocket.OPEN);
    expect(g2.status().live.map((l) => l.deviceId)).toEqual([WEB_MIC_ID]);
  }, 15_000);

  it("기본(ask)인데 터미널이 없으면 no 로 — 묻지 않고 종료 코드 3", async () => {
    const state = await registered();
    const p = await device("phone");
    p.sound();
    await waitFor(() => g2.status().live.some((l) => l.active));
    const a = run(state, {}, true);
    expect(await a.exited).toBe(3);
    expect(a.events().map((e) => e.event)).toEqual(["busy", "declined"]);
    expect(a.events()[0]).toMatchObject({ takeover: "ask" });
  }, 15_000);

  it("yes 면 대체: 보내던 폰은 4004 로 멈추고 예제가 보낸다. 그 뒤 안경 소리가 오면 예제는 replaced·종료 코드 4(다시 안 붙음)", async () => {
    const state = await registered();
    const p = await device("phone");
    p.sound();
    await waitFor(() => g2.status().live.some((l) => l.active));
    const a = run(state, { OTTO_MIC_TAKEOVER: "yes" });
    await a.until(/연결됨/);
    expect(await p.closed).toBe(REPLACED_CODE);
    expect(a.events().map((e) => e.event)).toEqual(["busy", "takeover"]);
    a.k.stdin!.write(tone(500));
    await waitFor(() => g2.status().live.some((l) => l.deviceId === "test-0a1b2c3d4e5f" && l.active));
    const g = await device("glasses");
    g.sound();
    expect(await a.exited).toBe(4);
    expect(a.events().at(-1)).toEqual({ event: "replaced", by: "glasses", deviceId: "g2-glasses-0001" });
    expect(a.err()).not.toMatch(/다시 붙습니다/);
    await new Promise((r) => setTimeout(r, 200));
    expect(g2.status().live.map((l) => l.deviceId)).toEqual(["g2-glasses-0001"]);
  }, 15_000);
});
