// 마이크 고르기(O-25, 2026-12-10 — 12-07 「한 번에 하나」의 busy·replaced 를 대신함): 여러 기기가 붙어도 듣는 것은 하나,
// 자동(나중에 켠 것·차례 지킴·마이크 꺼짐/소리 없음 빼기)·고르기(그것만)·옛 takeover, 연결 번호 요청 목록·알림·기기로 허용, 브라우저마다 따로.
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { ACTIVE_MS, G2Service, micKind, WEB_MIC_ID, WEB_MIC_PATH } from "./service.ts";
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
    expect(micKind({}, "g2-7a6e8263c548fc72")).toBe("glasses");
    expect(micKind({ kind: "tv" }, "ext-12345678")).toBe("external");
  });
});

/** 들은 소리 파일을 연 기기(log.jsonl file) */
const filed = () => logLines().filter((l) => l.t === "file").map((l) => l.deviceId);
const sel = () => g2.mics().selection;
/** 웹 브라우저 마이크(O-25 브라우저마다 따로) */
async function browser(deviceId: string, name?: string): Promise<Client> {
  const { token } = g2.webMicToken("me", { deviceId, name });
  const c = client(`ws://127.0.0.1:${webPort}${WEB_MIC_PATH}`);
  await c.open;
  c.json({ t: "hello", deviceId, token, kind: "phone" });
  await c.answer();
  return c;
}

describe("마이크 고르기(O-25) — 여러 기기가 붙어도 듣는 것은 하나", () => {
  it("다른 기기가 소리를 보내는 중이어도 묻지 않고 ready(busy·replaced 없음). 자동은 나중에 켠 기기를 듣고, 고르지 않은 소리는 버린다", async () => {
    const g = await glasses();
    g.sound();
    await tick();
    expect(sel()).toEqual({ pinned: null, heard: GLASSES });
    const p = await phone();
    expect(p.got.some((m) => m.t === "ready")).toBe(true);
    expect(p.got.some((m) => m.t === "busy")).toBe(false);
    p.sound();
    g.sound();
    await tick();
    // 자동: 나중에 켠 폰이 듣는다 — 안경은 붙은 채 대기(끊지 않음)
    expect(sel().heard).toBe(WEB_MIC_ID);
    expect(g.got.filter((m) => m.t === "mic").at(-1)).toEqual({ t: "mic", heard: false, by: "phone" });
    expect(g.got.some((m) => m.t === "replaced")).toBe(false);
    expect(g2.status().live.map((l) => [l.deviceId, l.heard]).sort()).toEqual([
      [GLASSES, false],
      [WEB_MIC_ID, true],
    ]);
    // 대기 중인 안경 소리는 파일로 안 쌓인다(파일은 듣는 동안만 — 안경 앞 것 하나·폰 하나)
    const files = filed();
    g.sound();
    await tick();
    expect(filed()).toEqual(files);
    expect(files).toEqual([GLASSES, WEB_MIC_ID]);
    expect(logLines().filter((l) => l.t === "mic_switch").map((l) => [l.from, l.to])).toEqual([
      [null, GLASSES],
      [GLASSES, WEB_MIC_ID],
    ]);
    // 목록: 듣는 것 → 대기
    expect(g2.mics().mics.map((m) => [m.id, m.kind, m.state])).toEqual([
      [WEB_MIC_ID, "phone", "heard"],
      [GLASSES, "glasses", "standby"],
    ]);
  });

  it("듣던 기기가 멈추면(bye) 자동은 남은 기기로. 마이크 꺼짐·30초 소리 없음은 자동 후보가 아니다", async () => {
    const g = await glasses();
    g.sound();
    const e = await ext({ kind: "external" });
    e.sound();
    await tick();
    expect(sel().heard).toBe(EXT);
    e.json({ t: "bye" });
    e.ws.close();
    await e.closed;
    await tick();
    expect(sel().heard).toBe(GLASSES);
    expect(lostTimers()).toBe(0);
    // 안경 마이크 꺼짐 → 아무도 안 듣는다
    g.json({ t: "stat", micOn: false });
    await tick();
    expect(sel().heard).toBe(null);
    g.json({ t: "stat", micOn: true });
    g.sound();
    await tick();
    expect(sel().heard).toBe(GLASSES);
    // 30초 넘게 소리 없음 → 후보 아님
    clock += ACTIVE_MS + 1;
    expect(sel().heard).toBe(null);
    expect(g2.mics().mics.find((m) => m.id === GLASSES)!.state).toBe("quiet");
  });

  it("잠깐 끊겼다 다시 붙은 기기는 자동 차례를 지킨다(안경이 다시 붙어도 듣던 폰을 빼앗지 않는다)", async () => {
    const g = await glasses();
    g.sound();
    await tick();
    clock += 1000;
    const p = await phone();
    p.sound();
    await tick();
    expect(sel().heard).toBe(WEB_MIC_ID);
    // 안경 연결이 그냥 끊겼다가(망 바뀜) 다시 붙는다
    g.ws.close();
    await g.closed;
    await tick();
    clock += 5000;
    const g2c = await glasses();
    g2c.sound();
    p.sound();
    await tick();
    expect(sel().heard).toBe(WEB_MIC_ID);
  });

  it("고르기: 고른 기기만 듣는다 — 꺼져 있으면 아무것도 안 듣고, 다시 붙으면 그것. 해제하면 자동으로", async () => {
    const g = await glasses();
    g.sound();
    const e = await ext({ kind: "external" });
    e.sound();
    await tick();
    expect(g2.select("ext-nope-12345678", "me")).toBe(false);
    expect(g2.select(GLASSES, "me")).toBe(true);
    g.sound();
    e.sound();
    await tick();
    expect(sel()).toEqual({ pinned: GLASSES, heard: GLASSES });
    expect(repo.getKv("g2.mic.selected")).toBe(GLASSES);
    // 고른 안경이 멈춤 → 바깥 마이크가 소리를 보내도 듣지 않는다
    g.json({ t: "bye" });
    g.ws.close();
    await g.closed;
    e.sound();
    await tick();
    expect(sel()).toEqual({ pinned: GLASSES, heard: null });
    // 다시 붙으면 그것
    const g3 = await glasses();
    g3.sound();
    await tick();
    expect(sel().heard).toBe(GLASSES);
    // 해제하면 고르기도 풀린다(자동)
    expect(g2.revoke(GLASSES, "me")).toBe(true);
    await g3.closed;
    e.sound();
    await tick();
    expect(sel()).toEqual({ pinned: null, heard: EXT });
  });

  it("옛 규약의 takeover(hello takeover:true · { t: takeover })는 고른 상태에서 「이 기기를 고름」", async () => {
    const first = await ext({ kind: "external" });
    first.json({ t: "bye" });
    first.ws.close();
    await first.closed;
    const g = await glasses();
    g.sound();
    await tick();
    g2.select(GLASSES, "me");
    const e = await hello(EXT, { kind: "external", takeover: true });
    e.sound();
    await tick();
    expect(sel()).toEqual({ pinned: EXT, heard: EXT });
    g.json({ t: "takeover" });
    await tick();
    expect(sel()).toEqual({ pinned: GLASSES, heard: GLASSES });
  });

  it("고르지 않은 기기는 소리를 보내는 한 「녹음 끊김」 알림을 걸지 않는다", async () => {
    const g = await glasses();
    const p = await phone();
    for (let i = 0; i < 3; i++) {
      clock += 50_000;
      g.sound();
      p.sound();
      await tick();
      g.json({ t: "stat", micOn: true });
      await tick();
    }
    expect(sel().heard).toBe(WEB_MIC_ID);
    expect(lost).toEqual([]);
    expect(logLines().some((l) => l.t === "silent")).toBe(false);
  });
});

describe("연결 번호 요청(O-25 — 어디서 허용하나)", () => {
  it("목록에 pending(번호·종류·이름)으로, 알림 이벤트는 기기마다 PAIR_NOTIFY_MS 에 한 번, 기기로 허용", async () => {
    const events: { type: string; data: unknown }[] = [];
    (g2 as unknown as { bus: EventBus }).bus.subscribe((e) => {
      if (e.type === "g2.pair_requested") events.push({ type: e.type, data: e.data });
    });
    const a = client(`ws://127.0.0.1:${port}/g2/stream`);
    await a.open;
    a.json({ t: "hello", deviceId: "theo-ABCDEFGH1234", name: "작업실 맥" });
    const { code } = (await a.next("pair")) as { code: string };
    const m = g2.mics().mics.find((x) => x.id === "theo-ABCDEFGH1234")!;
    expect(m).toMatchObject({ state: "pending", kind: "external", name: "작업실 맥", code });
    expect(events).toEqual([{ type: "g2.pair_requested", data: { deviceId: "theo-ABCDEFGH1234", code, kind: "external", name: "작업실 맥" } }]);
    // 몇 분 뒤 다시 요청 → 알림 이벤트는 다시 안 낸다(번호는 새로)
    a.ws.close();
    await a.closed;
    clock += 3 * 60_000;
    const b = client(`ws://127.0.0.1:${port}/g2/stream`);
    await b.open;
    b.json({ t: "hello", deviceId: "theo-ABCDEFGH1234" });
    await b.next("pair");
    await tick();
    expect(events.length).toBe(1);
    expect(g2.approveDevice("theo-nope-0000", "me")).toBe(false);
    expect(g2.approveDevice("theo-ABCDEFGH1234", "me")).toBe(true);
    await b.next("paired");
    await b.answer();
    const d = g2.devices().find((x) => x.id === "theo-ABCDEFGH1234")!;
    expect(d).toMatchObject({ kind: "external" });
    // 30분 지나 다시 요청하면 다시 알린다(해제 뒤)
    g2.revoke("theo-ABCDEFGH1234", "me");
    clock += 31 * 60_000;
    const c = client(`ws://127.0.0.1:${port}/g2/stream`);
    await c.open;
    c.json({ t: "hello", deviceId: "theo-ABCDEFGH1234" });
    await c.next("pair");
    expect(events.length).toBe(2);
  });

  it("브라우저 마이크는 브라우저마다 따로(web-…) — 둘 다 붙고, 이름이 남는다. web- 아닌 ID·틀린 토큰은 웹 길에서 닫는다", async () => {
    const mac = await browser("web-mac0000aaaa", "Mac · Chrome");
    const iphone = await browser("web-iph0000bbbb", "iPhone · Safari");
    expect(mac.got.some((m) => m.t === "ready")).toBe(true);
    expect(iphone.got.some((m) => m.t === "ready")).toBe(true);
    const list = g2.mics().mics;
    expect(list.map((m) => [m.id, m.kind, m.name]).sort()).toEqual([
      ["web-iph0000bbbb", "phone", "iPhone · Safari"],
      ["web-mac0000aaaa", "phone", "Mac · Chrome"],
    ]);
    // 이름 바꾸기 — 다시 켜도(hello 이름) 사용자가 바꾼 이름을 지킨다
    expect(g2.renameMic("web-mac0000aaaa", "  책상  맥 ", "me")).toBe(true);
    g2.webMicToken("me", { deviceId: "web-mac0000aaaa", name: "Mac · Chrome" });
    expect(g2.devices().find((d) => d.id === "web-mac0000aaaa")!.name).toBe("책상 맥");
    const bad = client(`ws://127.0.0.1:${webPort}${WEB_MIC_PATH}`);
    await bad.open;
    bad.json({ t: "hello", deviceId: EXT, token: "x" });
    expect(await bad.closed).toBe(4001);
  });
});
