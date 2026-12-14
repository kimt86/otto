import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import type { Caption } from "./captions.ts";
import { HudService } from "./hud.ts";
import { G2Service, installedBuild, parseShell, probeFields } from "./service.ts";
import { CARD_GAP_MS } from "./suggestions.ts";
import { BYTES_PER_MS } from "./stream.ts";
import { LISTEN_LANGS } from "./languages.ts";
import { DEFAULT_LAYOUT, normalizeLayout, toLegacy } from "@otto/shared/g2-layout";

let server: Server;
let g2: G2Service;
let repo: Repo;
let dir: string;
let port: number;

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "otto-g2-"));
  repo = new Repo(openDb(":memory:"));
  g2 = new G2Service({ repo, bus: new EventBus(repo), dataDir: dir, latestBuildFile: path.join(dir, "g2-version.json") });
  server = createServer((_q, s) => s.writeHead(404).end());
  g2.attach(server);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as { port: number }).port;
});
afterEach(() => {
  g2.close();
  server.close();
});

function client() {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/g2/stream`);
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
  return { ws, next, open, got };
}
const frame = (at: number, ms: number) => {
  const b = Buffer.alloc(8 + ms * BYTES_PER_MS, 1);
  b.writeDoubleLE(at, 0);
  return b;
};
const sleep = (ms = 50) => new Promise((r) => setTimeout(r, ms));

describe("G2 소리 받기", () => {
  it("도착이 흔들린 조각(블루투스가 몰아 보냄)도 버리지 않고 이어 붙인다 — 2초 넘게 비면 그때만 끊김", async () => {
    const a = client();
    await a.open;
    a.ws.send(JSON.stringify({ t: "hello", deviceId: "dev-jjjjjjjj" }));
    const { code } = (await a.next("pair")) as { code: string };
    g2.approve(code, "me");
    await a.next("ready");
    const t0 = Date.now() - 30_000;
    // 100ms 조각 10개: 도착 시각 기준이라 몇 개는 앞 조각과 겹치고(몰아 옴) 하나는 0.7초 늦게 찍힘
    const ats = [0, 100, 150, 150, 400, 500, 1300, 1400, 1450, 1600].map((d) => t0 + d);
    for (const at of ats) a.ws.send(frame(at, 100));
    a.ws.send(frame(t0 + 5000, 100)); // 3.6초 빔 → 진짜 끊김
    await sleep();
    const live = g2.status().live[0]!;
    expect(live.audioMs).toBe(1100); // 하나도 안 버림
    expect(live.gaps).toHaveLength(1);
    expect(live.jitter).toBeGreaterThan(0);
    a.ws.close();
  });

  it("연결은 살아 있는데 소리가 2분 넘게 없으면 한 번 알리고(글라스↔폰 상태 포함), 글라스 연결이 바뀌면 적는다", async () => {
    g2.close();
    server.close();
    let clock = Date.now();
    const bus = new EventBus(repo);
    const events: { type: string; data: Record<string, unknown> }[] = [];
    bus.subscribe((e) => void events.push(e as never));
    g2 = new G2Service({ repo, bus, dataDir: dir, latestBuildFile: path.join(dir, "g2-version.json"), now: () => clock });
    server = createServer((_q, s) => s.writeHead(404).end());
    g2.attach(server);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    port = (server.address() as { port: number }).port;

    const a = client();
    await a.open;
    a.ws.send(JSON.stringify({ t: "hello", deviceId: "dev-ssssssss" }));
    const { code } = (await a.next("pair")) as { code: string };
    g2.approve(code, "me");
    await a.next("ready");
    a.ws.send(frame(clock, 100));
    a.ws.send(JSON.stringify({ t: "stat", micOn: true, glasses: "connected", battery: 70 }));
    await sleep();
    clock += 60_000;
    a.ws.send(JSON.stringify({ t: "stat", micOn: true, glasses: "disconnected", battery: 0, wearing: false }));
    await sleep();
    expect(events.filter((e) => e.type === "g2.stream_lost")).toHaveLength(0);
    clock += 70_000;
    a.ws.send(JSON.stringify({ t: "stat", micOn: true, glasses: "disconnected", battery: 0 }));
    a.ws.send(JSON.stringify({ t: "stat", micOn: true, glasses: "disconnected", battery: 0 }));
    await sleep();
    const lost = events.filter((e) => e.type === "g2.stream_lost");
    expect(lost).toHaveLength(1); // 한 번만
    expect(lost[0]!.data).toMatchObject({ reason: "silent", glasses: "disconnected" });
    // 소리가 다시 오면 풀리고, 기록엔 글라스 끊김·되돌아옴이 남는다(끊긴 동안의 배터리 0 은 안 적음)
    a.ws.send(JSON.stringify({ t: "stat", micOn: true, glasses: "connected", battery: 69 }));
    a.ws.send(frame(clock, 100));
    await sleep();
    const log = readFileSync(path.join(dir, "g2", "log.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
    expect(log.filter((e) => e.t === "glasses").map((e) => e.to)).toEqual(["connected", "disconnected", "connected"]);
    expect(log.map((e) => e.t)).toEqual(expect.arrayContaining(["silent", "audio_back"]));
    expect(log.filter((e) => e.t === "battery").map((e) => e.battery)).toEqual([70, 69]);
    a.ws.close();
  });

  it("마이크 자동 끔(착용·케이스): 켜짐·끔이 바뀔 때만 log.jsonl 에 적고, 꺼져 있으면 소리 없음 알림을 안 보낸다", async () => {
    g2.close();
    server.close();
    let clock = Date.now();
    const bus = new EventBus(repo);
    const events: { type: string }[] = [];
    bus.subscribe((e) => void events.push(e as never));
    g2 = new G2Service({ repo, bus, dataDir: dir, latestBuildFile: path.join(dir, "g2-version.json"), now: () => clock });
    server = createServer((_q, s) => s.writeHead(404).end());
    g2.attach(server);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    port = (server.address() as { port: number }).port;

    const a = client();
    await a.open;
    a.ws.send(JSON.stringify({ t: "hello", deviceId: "dev-mmmmmmmm" }));
    const { code } = (await a.next("pair")) as { code: string };
    g2.approve(code, "me");
    await a.next("ready");
    const stat = (o: Record<string, unknown>) => a.ws.send(JSON.stringify({ t: "stat", glasses: "connected", battery: 70, micAuto: true, ...o }));
    stat({ micOn: true, wearing: true, micHold: null }); // 첫 보고 — 켜짐은 안 적음
    stat({ micOn: true, wearing: true, micHold: null }); // 그대로 — 안 적음
    await sleep();
    stat({ micOn: false, inCase: true, micHold: "case" });
    await sleep();
    clock += 5 * 60_000; // 케이스 안에서 5분 소리 없음
    stat({ micOn: false, inCase: true, micHold: "case" });
    stat({ micOn: false, inCase: true, micHold: "bogus" }); // 모르는 값은 없음으로
    await sleep();
    stat({ micOn: true, wearing: true, micHold: null });
    await sleep();
    // 꺼내서 다시 켠 직후: 마지막 소리가 5분 전이어도 알리지 않는다(켠 때부터 잰다)
    expect(events.filter((e) => e.type === "g2.stream_lost")).toHaveLength(0);
    expect(g2.status().live[0]!.stat).toMatchObject({ micOn: true, micAuto: true });
    // 켠 뒤로도 2분 넘게 소리가 없으면 그때는 알린다
    clock += 130_000;
    stat({ micOn: true, wearing: true, micHold: null });
    await sleep();
    expect(events.filter((e) => e.type === "g2.stream_lost")).toHaveLength(1);
    const log = readFileSync(path.join(dir, "g2", "log.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l))
      .filter((e) => e.t === "mic" && e.deviceId === "dev-mmmmmmmm");
    expect(log.map((e) => [e.on, e.hold])).toEqual([
      [false, "case"],
      [false, null], // bogus → 없음(바뀜으로 적힘)
      [true, null],
    ]);
    expect(log[0]).toMatchObject({ inCase: true });
    a.ws.close();
  });

  it("글라스 화면 배치: 붙으면 보내고, 바꾸면 바로 보낸다(잘못된 값은 고쳐서). 연결 확인 ping → pong", async () => {
    const a = client();
    await a.open;
    a.ws.send(JSON.stringify({ t: "hello", deviceId: "dev-llllllll" }));
    const { code } = (await a.next("pair")) as { code: string };
    a.ws.send(JSON.stringify({ t: "ping", n: 1 })); // 허용 전엔 답하지 않는다
    await sleep();
    g2.approve(code, "me");
    // v2 는 layout2, 옛 플러그인은 layout(예전 모양)을 읽는다
    expect(await a.next("layout")).toEqual({ t: "layout", layout: toLegacy(DEFAULT_LAYOUT), layout2: DEFAULT_LAYOUT });
    a.ws.send(JSON.stringify({ t: "ping", n: 42 }));
    expect(await a.next("pong")).toEqual({ t: "pong", n: 42 });
    expect(a.got.filter((m) => m.t === "pong")).toHaveLength(1);
    // 옛 모양으로 와도 같은 화면의 v2 로 고쳐서
    const l = g2.setLayout({ scale: 52, info: "bottom", lines: 7 }, "me");
    expect(l).toEqual(normalizeLayout({ scale: 50, info: "bottom", lines: 4 }));
    expect(l.captions.lines).toBe(4);
    await sleep();
    expect(a.got.filter((m) => m.t === "layout").at(-1)).toEqual({ t: "layout", layout: toLegacy(l), layout2: l });
    expect(g2.status().layout).toEqual(l);
    // 플러그인 화면에서 바꾸면 저장하고 돌려준다
    a.ws.send(JSON.stringify({ t: "layout.set", layout: { ...l, captions: { ...l.captions, lines: 3 } } }));
    await sleep();
    expect(g2.status().layout.captions.lines).toBe(3);
    expect(a.got.filter((m) => m.t === "layout").at(-1)).toMatchObject({ layout2: { captions: { lines: 3 } } });
    expect(repo.listAudit()[0]).toMatchObject({ actor: "g2:dev-llllllll", action: "g2.layout" });
    a.ws.close();
  });

  it("플러그인 설정 화면(0.3.0~): 붙으면 settings·agenda, settings.set 으로 바꾸면 저장하고 다시 보냄, 범위 밖은 무시", async () => {
    g2.close();
    server.close();
    const kst = (ms: number) => new Date(ms + 9 * 3600_000).toISOString().slice(0, 10);
    const later = new Date(Date.now() + 3600_000).toISOString();
    const items = [
      { summary: "주간 회의", start: { dateTime: later }, end: { dateTime: new Date(Date.now() + 7200_000).toISOString() } },
      { summary: "지난 일정", start: { dateTime: new Date(Date.now() - 7200_000).toISOString() }, end: { dateTime: new Date(Date.now() - 3600_000).toISOString() } },
      { summary: "취소", status: "cancelled", start: { dateTime: later }, end: { dateTime: later } },
      { summary: "모레 일", start: { date: kst(Date.now() + 2 * 86_400_000 + 60_000) }, end: { date: kst(Date.now() + 3 * 86_400_000) } },
    ];
    const hud = { calendar: () => ({ items, at: Date.now() }), refresh: async () => ({}) } as unknown as HudService;
    g2 = new G2Service({ repo, bus: new EventBus(repo), dataDir: dir, latestBuildFile: path.join(dir, "g2-version.json"), hud });
    server = createServer((_q, r) => r.writeHead(404).end());
    g2.attach(server);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    port = (server.address() as { port: number }).port;
    const a = client();
    await a.open;
    a.ws.send(JSON.stringify({ t: "hello", deviceId: "dev-settsett" }));
    const { code } = (await a.next("pair")) as { code: string };
    g2.approve(code, "me");
    expect(await a.next("settings")).toEqual({ t: "settings", screenSec: 10, screenAlways: false, hints: { glasses: true, intervalMin: 0, showSec: 10 }, langs: ["ko", "en"], langOptions: LISTEN_LANGS, timeZone: "Asia/Seoul", language: "ko" });
    const agenda = (await a.next("agenda")) as { items: { title: string }[] };
    expect(agenda.items.map((x) => x.title)).toEqual(["주간 회의"]);
    a.got.length = 0;
    a.ws.send(JSON.stringify({ t: "settings.set", screenSec: 20, screenAlways: true, hints: { glasses: false, intervalMin: 3, showSec: 99 } }));
    await sleep();
    expect(a.got.filter((m) => m.t === "settings").at(-1)).toMatchObject({ t: "settings", screenSec: 20, screenAlways: true, hints: { glasses: false, intervalMin: 3, showSec: 10 } });
    expect(a.got.filter((m) => m.t === "screen").at(-1)).toEqual({ t: "screen", litSec: 20, always: true });
    expect(g2.screenSec()).toBe(20);
    expect(g2.suggestions.settings()).toMatchObject({ glasses: false, intervalMin: 3, showSec: 10 });
    expect(repo.listAudit().some((x) => x.actor === "g2:dev-settsett" && x.action === "g2.screen_sec")).toBe(true);
    // 범위 밖·모양이 틀린 값은 무시하고 지금 값만 다시
    a.got.length = 0;
    a.ws.send(JSON.stringify({ t: "settings.set", screenSec: 999, screenAlways: "yes", hints: { intervalMin: -1 } }));
    await sleep();
    expect(a.got.filter((m) => m.t === "settings")).toMatchObject([{ t: "settings", screenSec: 20, screenAlways: true, hints: { glasses: false, intervalMin: 3, showSec: 10 } }]);
    // 들릴 수 있는 언어(11-06): 후보에 있는 것만 후보 차례로 저장, 빈 것·모르는 것만이면 그대로
    a.got.length = 0;
    a.ws.send(JSON.stringify({ t: "settings.set", langs: ["ja", "ko", "xx", "ja"] }));
    await sleep();
    expect(g2.langs()).toEqual(["ko", "ja"]);
    expect(a.got.filter((m) => m.t === "settings").at(-1)).toMatchObject({ langs: ["ko", "ja"] });
    expect(repo.listAudit().some((x) => x.actor === "g2:dev-settsett" && x.action === "g2.langs" && x.target === "ko,ja")).toBe(true);
    a.ws.send(JSON.stringify({ t: "settings.set", langs: [] }));
    a.ws.send(JSON.stringify({ t: "settings.set", langs: ["xx"] }));
    await sleep();
    expect(g2.langs()).toEqual(["ko", "ja"]);
    // 웹 API 쪽(힌트 설정)도 붙은 글라스에 바로
    a.got.length = 0;
    // 힌트 칸만 바꿔도 screen·settings 둘 다 다시 간다(측정 M1 P3)
    a.ws.send(JSON.stringify({ t: "settings.set", hints: { showSec: 12 } }));
    await sleep();
    expect(a.got.filter((m) => m.t === "screen")).toHaveLength(1);
    expect(a.got.filter((m) => m.t === "settings").at(-1)).toMatchObject({ hints: { showSec: 12 } });
    a.got.length = 0;
    g2.setHintSettings({ glasses: true }, "me");
    await sleep();
    expect(a.got.filter((m) => m.t === "settings").at(-1)).toMatchObject({ hints: { glasses: true } });
    a.ws.close();
  });

  it("누른 뒤 화면 보이는 초(0.2.2~): 붙으면 screen 을 보내고(기본 10초), 바꾸면 붙은 글라스에 바로", async () => {
    const a = client();
    await a.open;
    a.ws.send(JSON.stringify({ t: "hello", deviceId: "dev-scrnscrn" }));
    const { code } = (await a.next("pair")) as { code: string };
    g2.approve(code, "me");
    expect(await a.next("screen")).toEqual({ t: "screen", litSec: 10, always: false });
    expect(g2.status().screenSec).toBe(10);
    g2.setScreenSec(20, "me");
    await sleep();
    expect(a.got.filter((m) => m.t === "screen").at(-1)).toEqual({ t: "screen", litSec: 20, always: false });
    // 위쪽 줄 늘 켜 두기도 같은 메시지로
    g2.setScreenAlways(true, "me");
    await sleep();
    expect(a.got.filter((m) => m.t === "screen").at(-1)).toEqual({ t: "screen", litSec: 20, always: true });
    expect(g2.status().screenAlways).toBe(true);
    expect(g2.screenSec()).toBe(20);
    expect(repo.listAudit()[0]).toMatchObject({ actor: "me", action: "g2.screen_always", target: "on" });
    // 위치 받기 상태(stat.loc)는 고쳐 담는다
    a.ws.send(JSON.stringify({ t: "stat", micOn: true, loc: { start: "ok", fixes: 3.4, empty: -1, sent: 2, buffered: 1, lastFixAt: 1_800_000_000_000, err: "x".repeat(300) } }));
    await sleep();
    expect(g2.status().live[0]!.stat!.loc).toEqual({ start: "ok", fixes: 3, empty: 0, sent: 2, buffered: 1, lastFixAt: new Date(1_800_000_000_000).toISOString(), err: "x".repeat(120) });
    // 저장된 값이 이상하면 기본
    repo.setKv("g2.screenSec", "999");
    expect(g2.screenSec()).toBe(10);
    a.ws.close();
  });

  it("내 배치: 지금 배치를 이름과 함께 저장·비우기, 칸은 3개", () => {
    g2.setLayout({ scale: 100 }, "me");
    let slots = g2.setLayoutSlot(1, { name: "  회의  " }, "me");
    expect(slots).toHaveLength(3);
    expect(slots[0]).toBeNull();
    expect(slots[1]).toMatchObject({ name: "회의", layout: { clock: { scale: 100 } } });
    slots = g2.setLayoutSlot(0, { layout: { v: 2, captions: { lines: 5 } } }, "me");
    expect(slots[0]).toMatchObject({ name: "내 배치 1", layout: { captions: { lines: 5 } } });
    expect(g2.setLayoutSlot(7, { name: "x" }, "me")).toEqual(slots);
    expect(g2.setLayoutSlot(1, null, "me")[1]).toBeNull();
    expect(g2.status().layoutSlots[0]).toMatchObject({ name: "내 배치 1" });
  });

  it("처음엔 연결 번호 → 사용자가 허용하면 토큰 → 소리를 쌓고 끊긴 구간을 센다 → 토큰으로 다시 붙는다", async () => {
    const a = client();
    await a.open;
    a.ws.send(JSON.stringify({ t: "hello", deviceId: "dev-aaaaaaaa" }));
    const { code } = (await a.next("pair")) as { code: string };
    expect(g2.status().pending).toMatchObject([{ code, deviceId: "dev-aaaaaaaa" }]);
    // 토큰 없이 보낸 소리는 버린다
    a.ws.send(frame(Date.now(), 100));
    await sleep();
    expect(g2.approve("9999x", "me")).toBe(false);
    expect(g2.approve(code, "me")).toBe(true);
    const { token } = (await a.next("paired")) as { token: string };
    await a.next("ready");
    expect(repo.getKv("g2.devices")).not.toContain(token); // 해시만

    const t0 = Date.now() - 20_000;
    a.ws.send(frame(t0, 1000));
    a.ws.send(frame(t0 + 1000, 1000));
    a.ws.send(frame(t0 + 10_000, 1000)); // 8초 끊김
    a.ws.send(JSON.stringify({ t: "stat", battery: 81, wearing: true, micOn: true }));
    await sleep();
    const live = g2.status().live[0]!;
    expect(live).toMatchObject({ deviceId: "dev-aaaaaaaa", audioMs: 3000, stat: { battery: 81, wearing: true, micOn: true } });
    expect(live.gaps).toHaveLength(1);
    a.ws.close();
    await sleep();
    expect(g2.status().live).toHaveLength(0);

    const b = client();
    await b.open;
    b.ws.send(JSON.stringify({ t: "hello", deviceId: "dev-aaaaaaaa", token }));
    await b.next("ready");
    b.ws.close();
    await sleep();

    // 소리 파일(PCM 그대로)과 기록
    const days = readdirSync(path.join(dir, "g2")).filter((d) => /^\d{4}-/.test(d));
    const files = days.flatMap((d) => readdirSync(path.join(dir, "g2", d)));
    expect(files.length).toBe(1);
    const pcmBytes = days.reduce(
      (n, d) => n + readdirSync(path.join(dir, "g2", d)).reduce((m, f) => m + readFileSync(path.join(dir, "g2", d, f)).length, 0),
      0,
    );
    expect(pcmBytes).toBe(3000 * BYTES_PER_MS);
    const log = readFileSync(path.join(dir, "g2", "log.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l).t);
    expect(log).toEqual(expect.arrayContaining(["pair_requested", "connected", "gap", "battery", "disconnected"]));
    expect(repo.listAudit()[0]).toMatchObject({ action: "g2.device_paired" });
  });

  it("틀린 토큰이면 다시 연결 번호, 해제한 기기는 끊긴다", async () => {
    const a = client();
    await a.open;
    a.ws.send(JSON.stringify({ t: "hello", deviceId: "dev-bbbbbbbb" }));
    const { code } = (await a.next("pair")) as { code: string };
    g2.approve(code, "me");
    await a.next("ready");
    const b = client();
    await b.open;
    b.ws.send(JSON.stringify({ t: "hello", deviceId: "dev-bbbbbbbb", token: "wrong" }));
    await b.next("pair");
    const closed = new Promise<number>((r) => a.ws.on("close", (c) => r(c)));
    expect(g2.revoke("dev-bbbbbbbb", "me")).toBe(true);
    expect(await closed).toBe(4001);
    b.ws.close();
    expect(existsSync(path.join(dir, "g2", "log.jsonl"))).toBe(true);
  });

  it("플러그인 버전을 기억하고, 더 새 설치 파일이 있으면 ready 에 실어 알린다", async () => {
    const old = { version: "0.1.0", sha: "aaaaaaa", dirty: false, builtAt: "2026-10-19T03:00:00.000Z" };
    const fresh = { version: "0.1.1", sha: "bbbbbbb", dirty: false, builtAt: "2026-10-19T04:00:00.000Z" };
    writeFileSync(path.join(dir, "g2-version.json"), JSON.stringify(fresh));
    const a = client();
    await a.open;
    a.ws.send(JSON.stringify({ t: "hello", deviceId: "dev-cccccccc", build: old }));
    const { code } = (await a.next("pair")) as { code: string };
    g2.approve(code, "me");
    expect(await a.next("ready")).toEqual({ t: "ready", newer: fresh });
    const st = g2.status();
    expect(st.latest).toEqual(fresh);
    expect(st.live[0]).toMatchObject({ build: old, outdated: true });
    a.ws.close();
  });

  it("같은 기기에서 옛 버전 플러그인이 붙으려 하면, 더 새 버전이 붙어 있는 동안은 받지 않는다(서로 밀어내기 방지)", async () => {
    const old = { version: "0.1.0", sha: "aaaaaaa", dirty: false, builtAt: "2026-10-19T03:00:00.000Z" };
    const fresh = { version: "0.1.1", sha: "bbbbbbb", dirty: false, builtAt: "2026-10-19T04:00:00.000Z" };
    const a = client();
    await a.open;
    a.ws.send(JSON.stringify({ t: "hello", deviceId: "dev-dddddddd", build: fresh }));
    const { code } = (await a.next("pair")) as { code: string };
    g2.approve(code, "me");
    const { token } = (await a.next("paired")) as { token: string };
    await a.next("ready");
    const b = client();
    await b.open;
    const closed = new Promise<number>((r) => b.ws.on("close", (c) => r(c)));
    b.ws.send(JSON.stringify({ t: "hello", deviceId: "dev-dddddddd", token, build: old }));
    expect(await closed).toBe(4009);
    expect(g2.status().live[0]).toMatchObject({ build: fresh });
    a.ws.close();
  });

  it("다른 경로·이상한 기기 ID 는 받지 않는다", async () => {
    const bad = new WebSocket(`ws://127.0.0.1:${port}/other`);
    await new Promise((r) => bad.on("error", r));
    const a = client();
    await a.open;
    const closed = new Promise<number>((r) => a.ws.on("close", (c) => r(c)));
    a.ws.send(JSON.stringify({ t: "hello", deviceId: "../x" }));
    expect(await closed).toBe(4000);
  });
});

describe("소리 받기 1분 합·무음 채움 기록(2026-10-29 끊김 원인 가리기)", () => {
  /** 시계를 시험이 쥔 서비스로 바꿔 끼운다 */
  async function restart(extra: Partial<ConstructorParameters<typeof G2Service>[0]> = {}) {
    g2.close();
    server.close();
    const clock = { now: Date.now() };
    g2 = new G2Service({ repo, bus: new EventBus(repo), dataDir: dir, latestBuildFile: path.join(dir, "g2-version.json"), now: () => clock.now, ...extra });
    server = createServer((_q, s) => s.writeHead(404).end());
    g2.attach(server);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    port = (server.address() as { port: number }).port;
    return clock;
  }
  async function join(deviceId: string) {
    const a = client();
    await a.open;
    a.ws.send(JSON.stringify({ t: "hello", deviceId }));
    const { code } = (await a.next("pair")) as { code: string };
    g2.approve(code, "me");
    await a.next("ready");
    return a;
  }
  const readLog = () =>
    readFileSync(path.join(dir, "g2", "log.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as Record<string, unknown>);

  it("audio_min: 1분마다 받은 소리·겹쳐 버린 소리·늦게 온 조각(최대·중앙)·끊김, 폰이 SDK 에서 받은 소리(stat.audioMs 차이) — 숫자만", async () => {
    const clock = await restart();
    const a = await join("dev-tallytal");
    const t0 = clock.now - 30_000;
    a.ws.send(JSON.stringify({ t: "stat", micOn: true, audioMs: 10_000, frames: 100 })); // 처음 본 값 = 기준만
    // 플러그인이 찍은 시각(폰에 닿은 때 − 길이): 이어짐 3개 → 2.1초 늦게 옴(끊김) → 이어짐 → 이미 받은 자리(겹쳐 버림) → 이어짐
    for (const d of [0, 100, 200, 2400, 2420, 500, 2650]) a.ws.send(frame(t0 + d, 100));
    a.ws.send(JSON.stringify({ t: "stat", micOn: true, audioMs: 10_700, frames: 107 }));
    await sleep();
    clock.now += 60_000;
    a.ws.send(JSON.stringify({ t: "stat", micOn: true, audioMs: 10_700, frames: 107 })); // 1분 지남 → 앞 1분을 적는다
    await sleep();
    const mins = readLog().filter((e) => e.t === "audio_min");
    expect(mins).toHaveLength(1);
    const { at, ...m } = mins[0]!;
    expect(typeof at).toBe("string");
    expect(m).toEqual({
      t: "audio_min",
      deviceId: "dev-tallytal",
      from: new Date(clock.now - 60_000).toISOString(),
      frames: 7,
      ms: 600,
      dupMs: 100,
      dups: 1,
      late: 1,
      lateMaxMs: 2100,
      lateMedMs: 2100,
      early: 1,
      gaps: 1,
      gapMs: 2100,
      phoneMs: 700,
      phoneFrames: 7,
    });
    // 연결이 끊기면 남은 것도 적는다(폰 차이 0 인 1분)
    a.ws.close();
    await sleep();
    const after = readLog().filter((e) => e.t === "audio_min");
    expect(after).toHaveLength(2);
    expect(after[1]).toMatchObject({ frames: 0, phoneMs: 0, phoneFrames: 0 });
  });

  it("옛 플러그인(stat 에 audioMs 없음)이면 phone 칸 없이, 플러그인을 다시 켜 누적이 줄면 새 값 전부를 더한다", async () => {
    const clock = await restart();
    const a = await join("dev-oldplugn");
    a.ws.send(frame(clock.now - 1000, 100));
    a.ws.send(JSON.stringify({ t: "stat", micOn: true }));
    await sleep();
    clock.now += 60_000;
    a.ws.send(JSON.stringify({ t: "stat", micOn: true, audioMs: 50_000, frames: 500 }));
    a.ws.send(JSON.stringify({ t: "stat", micOn: true, audioMs: 1_200, frames: 12 })); // 다시 켬
    await sleep();
    a.ws.close();
    await sleep();
    const mins = readLog().filter((e) => e.t === "audio_min");
    expect(mins).toHaveLength(2);
    expect(mins[0]).not.toHaveProperty("phoneMs");
    expect(mins[0]).toMatchObject({ frames: 1, ms: 100 });
    expect(mins[1]).toMatchObject({ frames: 0, phoneMs: 1200, phoneFrames: 12 });
  });

  it("stt 줄에 채운 무음(fillMs): 3초 끊김은 연결 하나로 이어 보내고 그 3초를 따로 적는다", async () => {
    const sent: number[] = [];
    const soniox = (cb: { onClose: () => void }) => ({
      open: async () => {},
      send: (b: Buffer) => void sent.push(b.length),
      end: () => cb.onClose(),
      close() {},
    });
    const clock = await restart({ engines: { partial: async () => ({ text: "" }), final: async () => ({ text: "" }), soniox } });
    const a = await join("dev-fillfill");
    const loud = (at: number, ms: number) => {
      const n = (16_000 * ms) / 1000;
      const b = Buffer.alloc(8 + n * 2);
      b.writeDoubleLE(at, 0);
      for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(9000 * Math.sin(i / 3)), 8 + i * 2);
      return b;
    };
    const t0 = clock.now - 60_000;
    for (let i = 0; i < 20; i++) a.ws.send(loud(t0 + i * 100, 100)); // 말 2초
    for (let i = 0; i < 10; i++) a.ws.send(loud(t0 + 5000 + i * 100, 100)); // 3초 끊김 뒤 말 1초
    await sleep(100);
    a.ws.close();
    await sleep();
    const stt = readLog().filter((e) => e.t === "stt");
    expect(stt).toHaveLength(1);
    const { at, ...line } = stt[0]!;
    expect(typeof at).toBe("string");
    // 링 앞 0.5초 + 말 2초 + 무음 3초 + 말 1초 — 채운 무음은 링 앞 0.5초 + 끊김 3초
    expect(line).toEqual({ t: "stt", deviceId: "dev-fillfill", provider: "soniox", ms: 6500, fillMs: 3500 });
    expect(sent.reduce((x, y) => x + y, 0) / 32).toBe(6500);
    expect(readLog().filter((e) => e.t === "gap")).toHaveLength(1);
  });
});

describe("힌트(실시간 비서 2단계 — 안경에 바로, 나중에 점수)", () => {
  it("확정 자막에서 약속을 찾으면 그 글라스에 한 줄 카드(종류·제목·날짜만)를 보내고, 누르면 담는다", async () => {
    // 이 시험만 모델(모의)을 단 서비스로
    g2.close();
    server.close();
    // 약속·기한 장면은 운영에서 없앴다(2026-10-27) — 장면 공통 길(카드·담기·기록)을 재려고 이 시험만 켠다
    const prompts: string[] = [];
    const events: string[] = [];
    const bus = new EventBus(repo);
    const orig = bus.publish.bind(bus);
    bus.publish = (type, data) => (events.push(type), orig(type, data));
    /** 시계를 앞으로 돌려 빈도 한도를 넘기려고 */
    const shift = { ms: 0 };
    g2 = new G2Service({
      repo,
      bus,
      dataDir: dir,
      latestBuildFile: path.join(dir, "g2-version.json"),
      now: () => Date.now() + shift.ms,
      hintScenes: ["commitment", "curious"],
      ask: async (_s, p) => (
        prompts.push(p),
        p.includes("<question>")
          ? '{"kind":"answer","question":"광합성 뜻","answer":"식물이 빛으로 양분을 만드는 일","confidence":0.95}'
          : '{"kind":"task","title":"시안 보내기","due":"2026-10-22","time":null,"quote":"목요일까지 시안 보내기로 했어","confidence":0.9}'
      ),
    });
    server = createServer((_q, s) => s.writeHead(404).end());
    g2.attach(server);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    port = (server.address() as { port: number }).port;

    const a = client();
    await a.open;
    a.ws.send(JSON.stringify({ t: "hello", deviceId: "dev-ssssssss" }));
    const { code } = (await a.next("pair")) as { code: string };
    g2.approve(code, "me");
    await a.next("ready");
    await sleep();
    const before = a.got.length;
    const caption = (g2 as unknown as { caption: (d: string, c: Caption) => void }).caption.bind(g2);
    const at = (ms: number) => new Date(Date.now() + shift.ms - ms).toISOString();
    caption("dev-ssssssss", { id: 1, at: at(6000), endAt: at(4000), text: "오늘 날씨 진짜 좋다", final: true, speaker: "1", stream: 1, lang: "ko" });
    caption("dev-ssssssss", { id: 2, at: at(3000), endAt: at(1000), text: "목요일까지 시안 보내기로 했어", final: true, speaker: "1", stream: 1, lang: "ko" });
    const hint = (await a.next("hint")) as Record<string, unknown>;

    expect(prompts).toHaveLength(1);
    expect(a.got.slice(before).map((m) => m.t)).toEqual(["caption", "caption", "hint"]);
    const [s] = g2.suggestions.list();
    expect(s).toMatchObject({ scene: "commitment", kind: "task", title: "시안 보내기", quote: "목요일까지 시안 보내기로 했어", shown: "glasses" });
    // detail(근거 문장)은 플러그인 폰 화면용(0.3.0~, 계획 research/2026-10-28-g2-앱-다시) — 같은 연결로 자막이 이미 오므로 새로 나가는 글은 없다. 안경 그림엔 안 쓴다
    expect(hint).toEqual({ t: "hint", id: s!.id, scene: "commitment", kind: "task", title: "시안 보내기", due: "2026-10-22", time: null, showMs: 6_000, detail: "목요일까지 시안 보내기로 했어" }); // 한 줄짜리는 설정 10초의 60%(11-04)
    expect(events).toContain("g2.suggestion");

    // 안경에서 누름 → 담음
    a.ws.send(JSON.stringify({ t: "hint.accept", id: s!.id }));
    for (let i = 0; i < 20 && !g2.suggestions.list()[0]!.acceptedAt; i++) await sleep(20);
    expect(g2.suggestions.list()[0]!.acceptedAt).not.toBeNull();

    // 기록(log.jsonl)엔 번호·종류·표시 결과만 — 글은 없다
    const log = readFileSync(path.join(dir, "g2", "log.jsonl"), "utf8");
    const recs = log.split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(recs.find((e) => e.t === "suggestion")).toMatchObject({ kind: "task", rule: "v1:deadline+promise+todo", shown: "glasses" });
    expect(recs.find((e) => e.t === "hint_accept")).toMatchObject({ id: s!.id, ok: true });
    expect(log).not.toContain("시안");

    // 기본은 빈도 제한 없음: 이어 들은 약속도 안경에 간다(앞 카드 간격 CARD_GAP_MS 뒤). 같은 문장이 또 오면 다시 띄우지 않는다
    shift.ms = CARD_GAP_MS;
    const next = a.got.length;
    caption("dev-ssssssss", { id: 3, at: at(2000), endAt: at(500), text: "그리고 내일 3시에 미팅 잡기로 했어", final: true, speaker: "1", stream: 1, lang: "ko" });
    for (let i = 0; i < 40 && !a.got.slice(next).some((m) => m.t === "hint"); i++) await sleep(20);
    const hint2 = a.got.slice(next).find((m) => m.t === "hint")!;
    caption("dev-ssssssss", { id: 4, at: at(1500), endAt: at(0), text: "목요일까지 시안 보내기로 했어.", final: true, speaker: "1", stream: 1, lang: "ko" });
    await sleep(50);
    expect(prompts).toHaveLength(2);
    expect(a.got.slice(next).map((m) => m.t)).toEqual(["caption", "hint", "caption"]);
    expect(hint2.id).toBe(g2.suggestions.list()[0]!.id);
    expect(g2.suggestions.list().map((x) => x.shown)).toEqual(["glasses", "glasses"]);

    // 궁금증 답: 같은 hint 메시지(장면 curious, 제목 = 답). 물음(받아쓴 글)은 안 보낸다
    // 보이는 시간은 설정 showSec 기준 — 15초로 바꾸면 그다음 힌트부터. 궁금증 답은 물은 것이라 1.5배(11-04 showMsFor)
    g2.suggestions.setSettings({ showSec: 15 }, "me");
    shift.ms = 2 * CARD_GAP_MS;
    const q = a.got.length;
    caption("dev-ssssssss", { id: 6, at: at(1200), endAt: at(200), text: "아 그 광합성이 뭐더라?", final: true, speaker: "1", stream: 1, lang: "ko" });
    for (let i = 0; i < 40 && !a.got.slice(q).some((m) => m.t === "hint"); i++) await sleep(20);
    const answer = a.got.slice(q).find((m) => m.t === "hint")!;
    const [c] = g2.suggestions.list({ scene: "curious" });
    expect(answer).toEqual({ t: "hint", id: c!.id, scene: "curious", kind: "answer", title: "식물이 빛으로 양분을 만드는 일", due: null, time: null, showMs: 22_500, head: "궁금증 답", detail: "아 그 광합성이 뭐더라?" });
    expect(c).toMatchObject({ quote: "아 그 광합성이 뭐더라?", shown: "glasses" });
    expect(readFileSync(path.join(dir, "g2", "log.jsonl"), "utf8")).not.toContain("광합성");

    // 설정에서 끄면 안경엔 안 보낸다(기록만)
    g2.suggestions.setSettings({ glasses: false, intervalMin: 1 }, "me");
    shift.ms = 2 * CARD_GAP_MS + 61_000;
    const after = a.got.length;
    const later = (ms: number) => new Date(Date.now() + shift.ms - ms).toISOString();
    caption("dev-ssssssss", { id: 5, at: later(3000), endAt: later(1000), text: "금요일까지 보고서 내기로 했어", final: true, speaker: "1", stream: 1, lang: "ko" });
    for (let i = 0; i < 20 && g2.suggestions.list().length < 4; i++) await sleep(20);
    await sleep();
    expect(g2.suggestions.list()[0]).toMatchObject({ shown: "off" });
    expect(a.got.slice(after).map((m) => m.t)).toEqual(["caption"]);
    a.ws.close();
  });

  it("영어 답 표현(11-17): 영어 물음이 들리면 앱 실시간 보기에 phrases 를 내고, 안경엔 머리글 「영어 답」 카드 하나를 보낸다", async () => {
    g2.close();
    server.close();
    const prompts: string[] = [];
    g2 = new G2Service({
      repo,
      bus: new EventBus(repo),
      dataDir: dir,
      latestBuildFile: path.join(dir, "g2-version.json"),
      hintScenes: [],
      situation: false,
      recap: false,
      liveNotes: false,
      ask: async (_s, p) => (
        prompts.push(p),
        '{"show":true,"ko":"화요일까지 납품할 수 있나요?","phrases":[{"en":"Yes, we can ___ by ___.","ko":"네, ~ 까지 ~ 할 수 있습니다.","example":""},{"en":"Let me check and get back to you.","ko":"확인하고 알려 드리겠습니다.","example":""}]}'
      ),
    });
    server = createServer((_q, s) => s.writeHead(404).end());
    g2.attach(server);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    port = (server.address() as { port: number }).port;
    const a = client();
    await a.open;
    a.ws.send(JSON.stringify({ t: "hello", deviceId: "dev-pppppppp" }));
    const { code } = (await a.next("pair")) as { code: string };
    g2.approve(code, "me");
    await a.next("ready");
    await sleep();
    const live: { t: string; phrases?: { question: string; phrases: unknown[] } | null }[] = [];
    g2.liveFeed.subscribe((e) => void live.push(e as never));
    const caption = (g2 as unknown as { caption: (d: string, c: Caption) => void }).caption.bind(g2);
    const at = (ms: number) => new Date(Date.now() - ms).toISOString();
    caption("dev-pppppppp", { id: 1, at: at(6000), endAt: at(4000), text: "납품은 금요일입니다", final: true, speaker: "1", stream: 1, lang: "ko" });
    expect(prompts).toHaveLength(0);
    caption("dev-pppppppp", { id: 2, at: at(3000), endAt: at(1000), text: "Can you deliver by next Tuesday?", final: true, speaker: "2", stream: 1, lang: "en" });
    const hint = (await a.next("hint")) as Record<string, unknown>;
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain("납품은 금요일입니다");
    expect(hint).toMatchObject({ t: "hint", scene: "phrase", kind: "phrase", head: "영어 답", title: "Yes, we can ___ by ___. / Let me check and get back to you.", detail: "Can you deliver by next Tuesday?" });
    const ph = live.find((e) => e.t === "phrases");
    expect(ph?.phrases).toMatchObject({ question: "Can you deliver by next Tuesday?", questionKo: "화요일까지 납품할 수 있나요?" });
    expect(ph?.phrases?.phrases).toHaveLength(2);
    // 기록(log.jsonl)엔 수만 — 글은 없다
    const log = readFileSync(path.join(dir, "g2", "log.jsonl"), "utf8");
    expect(log).toContain('"t":"phrases"');
    expect(log).not.toContain("deliver");
  });

  it("일정 확인 힌트: 0.1.25~ 플러그인엔 확정 자막 받은 자리에서 보내고, 옛 플러그인(0.1.23)·빌드 정보 없는 플러그인엔 안 보낸다", async () => {
    g2.close();
    server.close();
    // 가짜 일정: 내일 15:00~16:00 회의(한국 날짜)
    const kstDay = (ms: number) => new Date(ms + 9 * 3600_000).toISOString().slice(0, 10);
    const tomorrow = kstDay(Date.now() + 86_400_000);
    const hud = new HudService({
      place: { lat: 35.18, lon: 129.08, name: "부산" },
      approvals: () => 0,
      fetch: (async () => new Response("{}")) as typeof fetch,
      events: async () => [{ summary: "회의", start: { dateTime: `${tomorrow}T15:00:00+09:00` }, end: { dateTime: `${tomorrow}T16:00:00+09:00` } }],
    });
    // 모델 없음 — 일정 확인은 모델 없이 돈다
    g2 = new G2Service({ repo, bus: new EventBus(repo), dataDir: dir, latestBuildFile: path.join(dir, "g2-version.json"), hud });
    server = createServer((_q, s) => s.writeHead(404).end());
    g2.attach(server);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    port = (server.address() as { port: number }).port;
    const build = (version: string) => ({ version, sha: "abc1234", dirty: false, builtAt: "2026-10-24T00:00:00.000Z" });
    const join = async (deviceId: string, b: ReturnType<typeof build> | null) => {
      const c = client();
      await c.open;
      c.ws.send(JSON.stringify({ t: "hello", deviceId, ...(b ? { build: b } : {}) }));
      const { code } = (await c.next("pair")) as { code: string };
      g2.approve(code, "me");
      await c.next("ready");
      await c.next("hud"); // 붙을 때 HUD 를 모으며 일정도 받아 둔다
      return c;
    };
    const fresh = await join("dev-nnnnnnnn", build("0.1.25"));
    const old = await join("dev-oooooooo", build("0.1.23"));
    const bare = await join("dev-bbbbbbbb", null);
    const caption = (g2 as unknown as { caption: (d: string, c: Caption) => void }).caption.bind(g2);
    const at = (ms: number) => new Date(Date.now() - ms).toISOString();
    for (const [d, c] of [["dev-nnnnnnnn", fresh], ["dev-oooooooo", old], ["dev-bbbbbbbb", bare]] as const) {
      const before = c.got.length;
      caption(d, { id: 1, at: at(3000), endAt: at(1000), text: "내일 3시에 보자", final: true, speaker: "1", stream: 1, lang: "ko" });
      // 동기: caption 이 돌아온 뒤 바로 보낸 메시지가 소켓에 들어가 있다 — 받는 쪽은 조금 기다린다
      await sleep(80);
      const ts = c.got.slice(before).map((m) => m.t);
      if (d === "dev-nnnnnnnn") {
        expect(ts).toEqual(["caption", "hint"]);
        const [h] = g2.suggestions.list({ scene: "schedule" });
        const [, mo, dd] = tomorrow.split("-").map(Number);
        expect(c.got.at(-1)).toMatchObject({ t: "hint", id: h!.id, scene: "schedule", kind: "busy", due: tomorrow, time: "15:00", showMs: 10_000 });
        expect(String(c.got.at(-1)!.title)).toMatch(new RegExp(`^. ${mo}/${dd} 15:00에 15:00 회의 일정이 겹칩니다\\.$`));
      } else expect(ts).toEqual(["caption"]);
    }
    expect(g2.suggestions.list({ scene: "schedule" })).toHaveLength(1);
    const recs = readFileSync(path.join(dir, "g2", "log.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(recs.filter((e) => e.t === "suggestion_skipped").map((e) => e.reason)).toEqual(["old", "old"]);
    for (const c of [fresh, old, bare]) c.ws.close();
  });
});

describe("probeFields — 원격 코드 시험 결과 거르기", () => {
  it("소문자 이름 12자·값 160자·12칸, 객체·이상한 이름은 버림", () => {
    const r: Record<string, unknown> = { tag: "ok ran 30ms", fn: "x".repeat(300), Bad: "y", "a-b": "z", n: 3, b: true, o: { x: 1 } };
    for (let i = 0; i < 20; i++) r[`k${"a".repeat(i % 5)}`] = "v";
    const out = probeFields(r);
    expect(out.tag).toBe("ok ran 30ms");
    expect((out.fn as string).length).toBe(160);
    expect(out.Bad).toBeUndefined();
    expect(out["a-b"]).toBeUndefined();
    expect(out.n).toBe(3);
    expect(out.b).toBe(true);
    expect(out.o).toBeUndefined();
    expect(Object.keys(out).length).toBeLessThanOrEqual(12);
  });
});

describe("껍데기(플러그인 0.4.0~) — hello 의 shell·토큰 확인(기준 K6·K8)", () => {
  const B = (sha: string, builtAt: string) => ({ version: "0.4.0", sha, dirty: false, builtAt });

  it("parseShell: 판·출처를 거르고 notes 는 6개·80자, 이상하면 null", () => {
    expect(parseShell(null)).toBeNull();
    expect(parseShell({ build: B("a", "t"), src: "weird" })).toBeNull();
    expect(parseShell({ src: "remote" })).toBeNull();
    const s = parseShell({ build: B("a", "t"), src: "cache", waitMs: 12.6, notes: [..."abcdefgh"].map((c) => c.repeat(100)), x: 1 })!;
    expect(s.src).toBe("cache");
    expect(s.waitMs).toBe(13);
    expect(s.notes.length).toBe(6);
    expect(s.notes[0]!.length).toBe(80);
  });

  it("installedBuild: 껍데기가 있으면 껍데기 판으로 설치 안내를 가른다", () => {
    const app = B("app", "2026-11-04T06:00:00Z");
    const shell = { build: B("shell", "2026-11-04T05:00:00Z"), src: "remote" as const, waitMs: 0, notes: [] };
    expect(installedBuild(app, shell)).toBe(shell.build);
    expect(installedBuild(app, null)).toBe(app);
  });

  it("페어링 뒤 tokenOk 가 맞는 토큰만 받고, hello 의 shell 이 connected 기록·상태에 남으며 설치 안내는 껍데기가 옛것일 때만", async () => {
    writeFileSync(path.join(dir, "g2-version.json"), JSON.stringify(B("shellnew", "2026-11-04T05:30:00.000Z")));
    const a = client();
    await a.open;
    a.ws.send(JSON.stringify({ t: "hello", deviceId: "dev-shellaaa" }));
    const { code } = (await a.next("pair")) as { code: string };
    g2.approve(code, "me");
    const { token } = (await a.next("paired")) as { token: string };
    await a.next("ready");
    a.ws.close();
    expect(g2.tokenOk("dev-shellaaa", token)).toBe(true);
    expect(g2.tokenOk("dev-shellaaa", `${token}x`)).toBe(false);
    expect(g2.tokenOk("dev-otherxxx", token)).toBe(false);
    expect(g2.tokenOk("bad id", token)).toBe(false);
    // 시각 증명(0.4.1): p = sha256(sha256(토큰) + ":" + ts), 10분 안
    const sha = (x: string) => createHash("sha256").update(x).digest("hex");
    const ts = Date.now();
    const p = sha(`${sha(token)}:${ts}`);
    expect(g2.proofOk("dev-shellaaa", ts, p)).toBe(true);
    expect(g2.proofOk("dev-shellaaa", ts + 1, p)).toBe(false);
    expect(g2.proofOk("dev-otherxxx", ts, p)).toBe(false);
    const old = ts - 11 * 60_000;
    expect(g2.proofOk("dev-shellaaa", old, sha(`${sha(token)}:${old}`))).toBe(false);
    await sleep();

    // 서버 판은 새것(설치 파일보다 나중), 껍데기는 설치 파일과 같음 → 안내 없음
    const appNew = B("appnew", "2026-11-04T07:00:00.000Z");
    const shellSame = { build: B("shellnew", "2026-11-04T05:30:00.000Z"), src: "remote", waitMs: 420, notes: ["remote ok"] };
    const b = client();
    await b.open;
    b.ws.send(JSON.stringify({ t: "hello", deviceId: "dev-shellaaa", token, build: appNew, shell: shellSame }));
    const r1 = (await b.next("ready")) as { newer?: unknown };
    expect(r1.newer).toBeUndefined();
    const live = g2.status().live.find((l) => l.deviceId === "dev-shellaaa")!;
    expect(live.shell?.src).toBe("remote");
    expect(live.outdated).toBe(false);
    b.ws.close();
    await sleep();

    // 껍데기가 설치 파일보다 옛것 → 안내
    const c = client();
    await c.open;
    c.ws.send(JSON.stringify({ t: "hello", deviceId: "dev-shellaaa", token, build: appNew, shell: { ...shellSame, build: B("shellold", "2026-11-04T04:00:00.000Z") } }));
    const r2 = (await c.next("ready")) as { newer?: { sha: string } };
    expect(r2.newer?.sha).toBe("shellnew");
    c.ws.close();
    await sleep();

    const conns = readFileSync(path.join(dir, "g2", "log.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l))
      .filter((e) => e.t === "connected" && e.shell);
    expect(conns.map((e) => [e.build.sha, e.shell.build.sha, e.shell.src, e.shell.waitMs])).toEqual([
      ["appnew", "shellnew", "remote", 420],
      ["appnew", "shellold", "remote", 420],
    ]);
  });
});

describe("모델 한도 알림(11-05)", () => {
  it("limitNotice: log.jsonl 에 model_limit, 붙어 있는 안경에 오토 힌트 한 번(같은 한도는 한 번)", async () => {
    const a = client();
    await a.open;
    a.ws.send(JSON.stringify({ t: "hello", deviceId: "dev-limitaaa" }));
    const { code } = (await a.next("pair")) as { code: string };
    g2.approve(code, "me");
    await a.next("ready");
    const until = Date.parse("2026-11-04T09:30:00Z");
    g2.limitNotice("모델 한도 · fake-acct-b 계정으로 힌트", "fake-acct-a", until);
    g2.limitNotice("모델 한도 · fake-acct-b 계정으로 힌트", "fake-acct-a", until);
    const h = (await a.next("hint")) as { title?: string; text?: string };
    expect(JSON.stringify(h)).toContain("모델 한도");
    await sleep();
    expect(a.got.filter((m) => m.t === "hint").length).toBe(1);
    const recs = readFileSync(path.join(dir, "g2", "log.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l))
      .filter((e) => e.t === "model_limit");
    expect(recs.length).toBe(2);
    expect(recs[0]).toMatchObject({ account: "fake-acct-a", until: "2026-11-04T09:30:00.000Z", text: "모델 한도 · fake-acct-b 계정으로 힌트" });
    a.ws.close();
  });
});

describe("지금 나오는 곡(11-05 — 안경 오른쪽 아래)", () => {
  it("곡이 확정되면 {t:song, text:「가수 - 제목」}, 바뀔 때만, 음악이 끝나면 빈 글 — 힌트 카드는 안 띄움, 새로 붙으면 지금 곡만", async () => {
    g2.close();
    server.close();
    let playing: { artist: string; title: string } | null = null;
    g2 = new G2Service({ repo, bus: new EventBus(repo), dataDir: dir, latestBuildFile: path.join(dir, "g2-version.json"), nowPlaying: () => playing });
    server = createServer((_q, s) => s.writeHead(404).end());
    g2.attach(server);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    port = (server.address() as { port: number }).port;
    const tick = (d: string) => (g2 as unknown as { pushSong: (d: string) => void }).pushSong(d);

    const a = client();
    await a.open;
    a.ws.send(JSON.stringify({ t: "hello", deviceId: "dev-songsong" }));
    const { code } = (await a.next("pair")) as { code: string };
    const { token } = (await (async () => {
      g2.approve(code, "me");
      return (await a.next("paired")) as { token: string };
    })()) as { token: string };
    await a.next("ready");
    await sleep();
    // 붙을 때 곡이 없으면 아무것도 안 보낸다
    expect(a.got.filter((m) => m.t === "song")).toEqual([]);
    playing = { artist: "아이유", title: "밤편지" };
    g2.songFound({ deviceId: "dev-songsong", at: new Date().toISOString(), artist: "아이유", title: "밤편지", album: null, link: null } as never);
    await sleep();
    tick("dev-songsong"); // 같은 곡이면 다시 안 보냄
    await sleep();
    playing = null;
    tick("dev-songsong");
    await sleep();
    expect(a.got.filter((m) => m.t === "song").map((m) => m.text)).toEqual(["아이유 - 밤편지", ""]);
    expect(a.got.filter((m) => m.t === "hint")).toEqual([]);
    a.ws.close();
    await sleep();

    // 다시 붙을 때 곡이 나오는 중이면 그 곡
    playing = { artist: "NewJeans", title: "Ditto" };
    const b = client();
    await b.open;
    b.ws.send(JSON.stringify({ t: "hello", deviceId: "dev-songsong", token }));
    await b.next("ready");
    expect(((await b.next("song")) as { text: string }).text).toBe("NewJeans - Ditto");
    b.ws.close();
  });
});
