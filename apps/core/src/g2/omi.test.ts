// Omi 다리(O-56): Omi 앱 Custom STT 규약(바이너리 PCM16 · {"type":"CloseStream"} · 답 { segments })을 실제 G2Service 에 붙여 본다.
import { mkdtempSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { OMI_PATH, OmiBridge, OmiClock, omiSegments, omiSpeaker, omiToken, upsample2 } from "./omi.ts";
import { G2Service, OMI_MIC_ID } from "./service.ts";
import type { Caption } from "./captions.ts";

let server: Server;
let g2: G2Service;
let bridge: OmiBridge;
let repo: Repo;
let bus: EventBus;
let port: number;
const socks: WebSocket[] = [];

beforeEach(async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-omi-"));
  repo = new Repo(openDb(":memory:"));
  bus = new EventBus(repo);
  g2 = new G2Service({ repo, bus, dataDir: dir, latestBuildFile: path.join(dir, "g2-version.json") });
  bridge = new OmiBridge(g2);
  server = createServer((_q, s) => s.writeHead(404).end());
  server.on("upgrade", (req, socket, head) => {
    if (g2.upgradeMachine(req, socket, head)) return;
    if (bridge.upgrade(req, socket, head)) return;
    socket.destroy();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as { port: number }).port;
});
afterEach(() => {
  for (const s of socks.splice(0)) s.terminate();
  bridge.close();
  g2.close();
  server.close();
});

function tone(ms: number, rate = 16_000): Buffer {
  const n = (rate * ms) / 1000;
  const b = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 8000), i * 2);
  return b;
}

const waitFor = async (ok: () => boolean, ms = 3000) => {
  const t0 = Date.now();
  while (!ok()) {
    if (Date.now() - t0 > ms) throw new Error("기다림 초과");
    await new Promise((r) => setTimeout(r, 20));
  }
};

/** Omi 앱처럼 연다. 401 이면 status 를 돌려준다 */
function open(o: { token?: string; query?: string; header?: boolean } = {}): Promise<{ ws: WebSocket; got: string[] } | { status: number }> {
  const q = new URLSearchParams({ language: "ko" });
  if (o.token && o.header === false) q.set("token", o.token);
  const url = `ws://127.0.0.1:${port}${OMI_PATH}?${q}${o.query ?? ""}`;
  const ws = new WebSocket(url, { headers: o.token && o.header !== false ? { Authorization: `Bearer ${o.token}` } : {} });
  socks.push(ws);
  const got: string[] = [];
  ws.on("message", (d, bin) => {
    if (!bin) got.push(String(d));
  });
  return new Promise((r) => {
    ws.on("open", () => r({ ws, got }));
    ws.on("unexpected-response", (_q, res) => r({ status: res.statusCode ?? 0 }));
    ws.on("error", () => {});
  });
}

describe("Omi 다리 — 실제 G2Service", () => {
  it("토큰 없음·틀림은 401, 맞으면 마이크 「Omi」로 붙어 소리가 들어간다", async () => {
    expect(await open()).toEqual({ status: 401 });
    expect(await open({ token: "nope" })).toEqual({ status: 401 });
    const { token, deviceId } = g2.omiToken("me");
    expect(deviceId).toBe(OMI_MIC_ID);
    const c = await open({ token });
    if ("status" in c) throw new Error("열리지 않음");
    c.ws.send(tone(500));
    c.ws.send(tone(500));
    await waitFor(() => (g2.status().live.find((l) => l.deviceId === OMI_MIC_ID)?.audioMs ?? 0) >= 1000);
    const mic = g2.mics().mics.find((m) => m.id === OMI_MIC_ID);
    expect(mic?.name).toBe("Omi");
    expect(mic?.kind).toBe("external");
  });

  it("머리 칸이 없을 때 ?token= 도 받는다. 다시 만들면 옛 토큰은 401", async () => {
    const { token } = g2.omiToken("me");
    const c = await open({ token, header: false });
    expect("ws" in c).toBe(true);
    g2.omiToken("me");
    expect(await open({ token })).toEqual({ status: 401 });
  });

  it("앱 화면에 머리 칸이 없어 경로에 넣은 토큰(/omi/stt/<토큰>)으로 붙는다", async () => {
    const { token } = g2.omiToken("me");
    const ws = new WebSocket(`ws://127.0.0.1:${port}${OMI_PATH}/${token}?language=ko`);
    ws.on("error", () => {});
    socks.push(ws);
    await new Promise<void>((r, j) => {
      ws.on("open", () => r());
      ws.on("unexpected-response", (_q, res) => j(new Error(String(res.statusCode))));
    });
    ws.send(tone(300));
    await waitFor(() => g2.status().live.some((l) => l.deviceId === OMI_MIC_ID));
    const bad = new WebSocket(`ws://127.0.0.1:${port}${OMI_PATH}/nope`);
    bad.on("error", () => {});
    socks.push(bad);
    const code = await new Promise<number>((r) => bad.on("unexpected-response", (_q, res) => r(res.statusCode ?? 0)));
    expect(code).toBe(401);
  });

  it("모르는 표본율은 400, 8000 은 16000 으로 늘려 넣는다", async () => {
    const { token } = g2.omiToken("me");
    expect(await open({ token, query: "&sample_rate=44100" })).toEqual({ status: 400 });
    const c = await open({ token, query: "&sample_rate=8000" });
    if ("status" in c) throw new Error("열리지 않음");
    c.ws.send(tone(1000, 8_000));
    await waitFor(() => (g2.status().live.find((l) => l.deviceId === OMI_MIC_ID)?.audioMs ?? 0) >= 1000);
  });

  it("확정 자막을 { segments } 글 프레임으로 돌려준다(중간 자막은 안 보냄)", async () => {
    const { token } = g2.omiToken("me");
    const c = await open({ token });
    if ("status" in c) throw new Error("열리지 않음");
    c.ws.send(tone(200));
    await waitFor(() => (g2.status().live.find((l) => l.deviceId === OMI_MIC_ID)?.audioMs ?? 0) >= 200);
    const now = Date.now();
    const emit = (cap: Caption) => (g2 as unknown as { caption: (d: string, c: Caption) => void }).caption(OMI_MIC_ID, cap);
    emit({ id: 1, at: new Date(now).toISOString(), text: "안녕", final: false });
    emit({ id: 1, at: new Date(now).toISOString(), endAt: new Date(now + 1500).toISOString(), text: "안녕하세요", final: true, speaker: "2" });
    await waitFor(() => c.got.length >= 1);
    await new Promise((r) => setTimeout(r, 50));
    expect(c.got).toHaveLength(1);
    const seg = (JSON.parse(c.got[0]!) as { segments: { text: string; speaker: string; start: number; end: number }[] }).segments[0]!;
    expect(seg.text).toBe("안녕하세요");
    expect(seg.speaker).toBe("SPEAKER_01");
    expect(seg.end - seg.start).toBeCloseTo(1.5, 1);
  });

  it("CloseStream 뒤 닫으면 「녹음 끊김」 알림이 없다", async () => {
    const lost: unknown[] = [];
    bus.subscribe((e) => {
      if (e.type === "g2.stream_lost") lost.push(e);
    });
    const { token } = g2.omiToken("me");
    const c = await open({ token });
    if ("status" in c) throw new Error("열리지 않음");
    c.ws.send(tone(300));
    await waitFor(() => g2.status().live.some((l) => l.deviceId === OMI_MIC_ID));
    c.ws.send(JSON.stringify({ type: "CloseStream" }));
    await new Promise((r) => setTimeout(r, 50));
    c.ws.close();
    await waitFor(() => !g2.status().live.some((l) => l.deviceId === OMI_MIC_ID));
    expect(lost).toHaveLength(0);
  });

  it("다른 경로는 다리가 받지 않는다", () => {
    const fake = { headers: {}, url: "/g2/stream" } as never;
    expect(bridge.upgrade(fake, {} as never, Buffer.alloc(0))).toBe(false);
  });
});

describe("Omi 다리 — 작은 함수", () => {
  it("omiToken: Bearer → 경로 → ?token=", () => {
    expect(omiToken({ headers: { authorization: "Bearer abc" }, url: "/omi/stt?token=zzz" })).toBe("abc");
    expect(omiToken({ headers: {}, url: "/omi/stt/pathtok?language=ko&token=zzz" })).toBe("pathtok");
    expect(omiToken({ headers: {}, url: "/omi/stt?token=zzz" })).toBe("zzz");
    expect(omiToken({ headers: {}, url: "/omi/stt" })).toBeNull();
  });

  it("upsample2: 길이 두 배, 표본을 두 번씩", () => {
    const b = Buffer.alloc(4);
    b.writeInt16LE(100, 0);
    b.writeInt16LE(-5, 2);
    const u = upsample2(b);
    expect([u.readInt16LE(0), u.readInt16LE(2), u.readInt16LE(4), u.readInt16LE(6)]).toEqual([100, 100, -5, -5]);
  });

  it("omiSpeaker: Soniox 1 → SPEAKER_00, 없으면 SPEAKER_00", () => {
    expect(omiSpeaker("1")).toBe("SPEAKER_00");
    expect(omiSpeaker("3")).toBe("SPEAKER_02");
    expect(omiSpeaker(undefined)).toBe("SPEAKER_00");
  });

  it("OmiClock: 이어지는 조각은 붙이고, 1.5초 넘게 뒤처지면 지금으로 다시 맞춘다", () => {
    const c = new OmiClock();
    expect(c.next(10_000, 100)).toBe(9_900);
    expect(c.next(10_100, 100)).toBe(10_000);
    // 앱이 5초 멈췄다 다시 보냄
    expect(c.next(15_100, 100)).toBe(15_000);
    expect(c.first).toBe(9_900);
  });

  it("omiSegments: 연결 처음 기준 초, 빈 글은 null", () => {
    const first = Date.parse("2026-12-15T10:00:00.000Z");
    const s = omiSegments({ text: " 네 ", at: "2026-12-15T10:00:02.000Z", endAt: "2026-12-15T10:00:03.250Z" }, first);
    expect(JSON.parse(s!)).toEqual({ segments: [{ text: "네", speaker: "SPEAKER_00", start: 2, end: 3.25 }] });
    expect(omiSegments({ text: "  ", at: "2026-12-15T10:00:02.000Z" }, first)).toBeNull();
  });
});
