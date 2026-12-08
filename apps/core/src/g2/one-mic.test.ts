// 소리를 보내는 기기는 한 번에 하나(2026-12-07 사용자): 보내는 기기 판정(30초·micOn), 안경 최우선(소리가 오기 시작할 때),
// 안경 아닌 기기 busy → takeover / 취소, 대체당한 기기 4004·「녹음 끊김」 알림 없음·기록, 옛 hello(kind 없음) 판정.
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { ACTIVE_MS, G2Service, micKind, REPLACED_CODE, WEB_MIC_ID, WEB_MIC_PATH } from "./service.ts";
import { BYTES_PER_MS } from "./stream.ts";

let server: Server;
let web: Server;
let g2: G2Service;
let repo: Repo;
let dir: string;
let port: number;
let webPort: number;
let clock: number;
const lost: unknown[] = [];
/** 기기 등록(연결 번호 → 허용) 뒤 토큰 — DB 가 시험마다 새것이라 비운다 */
const tokens = new Map<string, string>();

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "otto-onemic-"));
  repo = new Repo(openDb(":memory:"));
  const bus = new EventBus(repo);
  lost.length = 0;
  tokens.clear();
  bus.subscribe((e) => {
    if (e.type === "g2.stream_lost") lost.push(e);
  });
  clock = Date.now();
  g2 = new G2Service({ repo, bus, dataDir: dir, latestBuildFile: path.join(dir, "g2-version.json"), now: () => clock });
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

const BUILD = { version: "0.5.9", sha: "abc1234", dirty: false, builtAt: "2026-12-01T00:00:00Z" };
const tick = (ms = 40) => new Promise((r) => setTimeout(r, ms));

function client(url: string) {
  const ws = new WebSocket(url);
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
  /** ready·busy 중 먼저 온 것 */
  const answer = async () => {
    for (;;) {
      const m = got.find((x) => x.t === "ready" || x.t === "busy");
      if (m) return m.t as "ready" | "busy";
      await new Promise<void>((r) => waiters.push(r));
    }
  };
  const open = new Promise<void>((r) => ws.on("open", () => r()));
  const closed = new Promise<number>((r) => ws.on("close", (code) => r(code)));
  ws.on("error", () => {});
  /** 소리 100ms 한 조각(옛 형식: 녹음 시각 + s16) */
  const sound = () => {
    const b = Buffer.alloc(8 + 100 * BYTES_PER_MS, 1);
    b.writeDoubleLE(clock, 0);
    ws.send(b);
  };
  return { ws, next, answer, open, closed, got, sound, json: (m: unknown) => ws.send(JSON.stringify(m)) };
}
type Client = ReturnType<typeof client>;

async function pair(deviceId: string, hello: Record<string, unknown> = {}): Promise<Client> {
  const c = client(`ws://127.0.0.1:${port}/g2/stream`);
  await c.open;
  c.json({ t: "hello", deviceId, ...hello });
  const { code } = (await c.next("pair")) as { code: string };
  g2.approve(code, "me");
  tokens.set(deviceId, ((await c.next("paired")) as { token: string }).token);
  await c.answer();
  return c;
}
/** 등록된 기기로 다시 hello */
async function hello(deviceId: string, extra: Record<string, unknown> = {}): Promise<Client> {
  const c = client(`ws://127.0.0.1:${port}/g2/stream`);
  await c.open;
  c.json({ t: "hello", deviceId, token: tokens.get(deviceId), ...extra });
  await c.answer();
  return c;
}
/** 웹 「폰 마이크로 듣기」 */
async function phone(extra: Record<string, unknown> = {}): Promise<Client> {
  const { token } = g2.webMicToken("me");
  const c = client(`ws://127.0.0.1:${webPort}${WEB_MIC_PATH}`);
  await c.open;
  c.json({ t: "hello", deviceId: WEB_MIC_ID, token, ...extra });
  await c.answer();
  return c;
}
/** 안경 플러그인(옛 hello — kind 없이 build·shell) */
const GLASSES = "g2-glasses-0001";
const glasses = async () => (tokens.has(GLASSES) ? hello(GLASSES, { build: BUILD }) : pair(GLASSES, { build: BUILD }));
/** 바깥 도구(오늘 예제 — kind 없음) */
const EXT = "ext-0123456789ab";
const ext = async (extra: Record<string, unknown> = {}) => (tokens.has(EXT) ? hello(EXT, extra) : pair(EXT, extra));

const live = () => g2.status().live.map((l) => ({ deviceId: l.deviceId, kind: l.kind, active: l.active }));
const logLines = () =>
  readFileSync(path.join(dir, "g2", "log.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as Record<string, unknown>);
const lostTimers = () => (g2 as unknown as { lostTimers: Map<string, unknown> }).lostTimers.size;

describe("기기 종류(hello kind, 없으면 옛 판정)", () => {
  it("kind 가 있으면 그대로, 없으면 build·shell → 안경, 웹 마이크 ID → 폰, 그 밖 → 바깥 도구", () => {
    expect(micKind({ kind: "external", build: BUILD }, "x-12345678")).toBe("external");
    expect(micKind({ kind: "phone" }, "x-12345678")).toBe("phone");
    expect(micKind({ build: BUILD }, "x-12345678")).toBe("glasses");
    expect(micKind({ shell: { build: BUILD, src: "remote" } }, "x-12345678")).toBe("glasses");
    expect(micKind({}, WEB_MIC_ID)).toBe("phone");
    expect(micKind({}, "ext-12345678")).toBe("external");
    expect(micKind({ kind: "tv" }, "ext-12345678")).toBe("external");
  });
});

describe("소리를 보내는 기기는 한 번에 하나", () => {
  it("보내는 기기 판정: 최근 30초 안에 소리 + micOn:false 아님. 연결만 된 기기는 막지 않는다", async () => {
    // 붙어만 있는 안경(케이스 안 — 소리 없음)은 막지 않는다
    const g = await glasses();
    expect(g.got.some((m) => m.t === "ready")).toBe(true);
    const p = await phone();
    expect(p.got.some((m) => m.t === "ready")).toBe(true);
    expect(live()).toEqual(expect.arrayContaining([{ deviceId: GLASSES, kind: "glasses", active: false }, { deviceId: WEB_MIC_ID, kind: "phone", active: false }]));
    p.sound();
    await tick();
    expect(live().find((l) => l.deviceId === WEB_MIC_ID)!.active).toBe(true);
    // 폰이 보내는 중 → 바깥 도구는 busy
    const t1 = await ext();
    expect(await t1.answer()).toBe("busy");
    expect(t1.got.find((m) => m.t === "busy")).toMatchObject({ active: { kind: "phone", deviceId: WEB_MIC_ID, since: new Date(clock).toISOString() } });
    t1.ws.close();
    await t1.closed;
    // 30초 지나면 보내는 기기가 아니다 → ready
    clock += ACTIVE_MS;
    expect(live().find((l) => l.deviceId === WEB_MIC_ID)!.active).toBe(false);
    const t2 = await ext();
    expect(await t2.answer()).toBe("ready");
    t2.json({ t: "bye" });
    t2.ws.close();
    await t2.closed;
    // 소리가 와도 마이크 꺼짐(micOn:false)이면 보내는 기기가 아니다
    p.sound();
    p.json({ t: "stat", micOn: false });
    await tick();
    expect(live().find((l) => l.deviceId === WEB_MIC_ID)!.active).toBe(false);
    const t3 = await ext();
    expect(await t3.answer()).toBe("ready");
  });

  it("안경 아닌 기기: busy → takeover 면 보내던 기기는 replaced·4004(「녹음 끊김」 알림 없음), 기록에 누가 누구를", async () => {
    const p = await phone();
    p.sound();
    await tick();
    const t = await ext({ kind: "external" });
    expect(await t.answer()).toBe("busy");
    // busy 동안은 소리를 받지 않는다
    t.sound();
    await tick();
    expect(live().map((l) => l.deviceId)).toEqual([WEB_MIC_ID]);
    t.json({ t: "takeover" });
    await t.next("ready");
    expect(await p.closed).toBe(REPLACED_CODE);
    expect(p.got.find((m) => m.t === "replaced")).toEqual({ t: "replaced", by: "external", deviceId: EXT });
    expect(live().map((l) => l.deviceId)).toEqual([EXT]);
    t.sound();
    await tick();
    expect(live()).toEqual([{ deviceId: EXT, kind: "external", active: true }]);
    expect(lostTimers()).toBe(0);
    expect(lost).toHaveLength(0);
    expect(logLines().find((l) => l.t === "mic_replaced")).toMatchObject({ deviceId: WEB_MIC_ID, kind: "phone", by: EXT, byKind: "external", reason: "takeover" });
    expect(logLines().find((l) => l.t === "disconnected" && l.deviceId === WEB_MIC_ID)).toMatchObject({ reason: "다른 기기로 넘어감" });
    expect(repo.listAudit().find((a) => a.action === "g2.mic_replaced")).toMatchObject({ actor: `g2:${EXT}`, target: WEB_MIC_ID });
  });

  it("busy 에서 닫으면 취소 — 보내던 기기는 그대로", async () => {
    const t = await ext();
    t.sound();
    await tick();
    const p = await phone();
    expect(await p.answer()).toBe("busy");
    expect(p.got.find((m) => m.t === "busy")).toMatchObject({ active: { kind: "external", deviceId: EXT } });
    p.ws.close();
    await p.closed;
    await tick();
    expect(live()).toEqual([{ deviceId: EXT, kind: "external", active: true }]);
    expect(t.ws.readyState).toBe(WebSocket.OPEN);
    expect(logLines().some((l) => l.t === "mic_busy_cancel" && l.deviceId === WEB_MIC_ID)).toBe(true);
    // 보내던 기기가 멈춰도 취소한 기기가 저절로 시작하지 않는다(다시 켜야 — 그때는 ready)
    t.json({ t: "bye" });
    t.ws.close();
    await t.closed;
    await tick();
    expect(live()).toEqual([]);
    const p2 = await phone();
    expect(await p2.answer()).toBe("ready");
  });

  it("hello 에 takeover:true 면 묻지 않고 바로 대체 — 보내던 안경도 멈춘다", async () => {
    const g = await glasses();
    g.sound();
    await tick();
    const p = await phone({ takeover: true });
    expect(await p.answer()).toBe("ready");
    expect(await g.closed).toBe(REPLACED_CODE);
    expect(g.got.find((m) => m.t === "replaced")).toMatchObject({ by: "phone" });
    expect(lostTimers()).toBe(0);
  });

  it("안경 최우선: 안경 hello 는 묻지 않고 ready, 안경 소리가 오기 시작하면 보내던 기기를 멈춘다", async () => {
    const p = await phone();
    p.sound();
    await tick();
    const g = await glasses();
    expect(g.got.some((m) => m.t === "busy")).toBe(false);
    expect(g.got.some((m) => m.t === "ready")).toBe(true);
    // 붙기만 하고 소리가 없는 동안(케이스 안)은 폰을 멈추지 않는다
    await tick();
    expect(p.ws.readyState).toBe(WebSocket.OPEN);
    g.sound();
    expect(await p.closed).toBe(REPLACED_CODE);
    expect(p.got.find((m) => m.t === "replaced")).toEqual({ t: "replaced", by: "glasses", deviceId: GLASSES });
    await tick();
    expect(live()).toEqual([{ deviceId: GLASSES, kind: "glasses", active: true }]);
    expect(logLines().find((l) => l.t === "mic_replaced")).toMatchObject({ deviceId: WEB_MIC_ID, by: GLASSES, reason: "glasses" });
    expect(lost).toHaveLength(0);
    expect(lostTimers()).toBe(0);
  });

  it("케이스 안에 붙어 있던 안경을 꺼내 소리가 오기 시작하면 그때 바깥 도구를 멈춘다(연결된 채)", async () => {
    const g = await glasses();
    const t = await ext();
    expect(await t.answer()).toBe("ready"); // 안경은 보내지 않는 중
    t.sound();
    await tick();
    clock += 5 * 60_000; // 몇 분 뒤 꺼냄
    t.sound();
    await tick();
    g.sound();
    expect(await t.closed).toBe(REPLACED_CODE);
    expect(t.got.find((m) => m.t === "replaced")).toMatchObject({ by: "glasses" });
  });

  it("붙어만 있던 안경 아닌 기기가 다시 소리를 보내기 시작해도 보내던 기기를 빼앗지 못한다(스스로 멈춤)", async () => {
    const p = await phone();
    p.sound(); // 폰이 잠깐 보냄
    await tick();
    clock += ACTIVE_MS; // 화면이 꺼져 30초 넘게 소리 없음
    const t = await ext();
    expect(await t.answer()).toBe("ready");
    t.sound();
    await tick();
    p.sound(); // 폰 화면이 다시 켜져 소리가 옴
    expect(await p.closed).toBe(REPLACED_CODE);
    expect(p.got.find((m) => m.t === "replaced")).toMatchObject({ by: "external", deviceId: EXT });
    expect(live()).toEqual([{ deviceId: EXT, kind: "external", active: true }]);
    expect(logLines().find((l) => l.t === "mic_replaced")).toMatchObject({ deviceId: WEB_MIC_ID, reason: "busy" });
  });

  it("처음 등록(허용)하는 바깥 도구도 다른 기기가 보내는 중이면 paired 뒤 busy", async () => {
    const g = await glasses();
    g.sound();
    await tick();
    const t = await pair("ext-newdevice01");
    expect(await t.answer()).toBe("busy");
    expect(t.got.some((m) => m.t === "paired")).toBe(true);
    expect(t.got.find((m) => m.t === "busy")).toMatchObject({ active: { kind: "glasses", deviceId: GLASSES } });
    t.json({ t: "takeover" });
    await t.next("ready");
    expect(await g.closed).toBe(REPLACED_CODE);
  });
});
