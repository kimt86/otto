// 앱에서 안경 실시간 보기(2026-11-12): service.ts 가 안경으로 보내는 것을 liveFeed 에도 내고, liveSnapshot 이 지금 대화를 모아 준다.
// GET /api/g2/live(api/g2.ts) 가 SSE 로 snapshot → live 를 보내고, 닫으면 구독을 푼다.
import { mkdtempSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { g2Routes } from "../api/g2.ts";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import type { Caption } from "./captions.ts";
import type { LiveEvent } from "./live-feed.ts";
import { G2Service } from "./service.ts";

let server: Server;
let g2: G2Service;
let repo: Repo;
let port: number;

beforeEach(async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-g2live-"));
  repo = new Repo(openDb(":memory:"));
  g2 = new G2Service({
    repo,
    bus: new EventBus(repo),
    dataDir: dir,
    latestBuildFile: path.join(dir, "g2-version.json"),
    // 약속·기한 장면으로 힌트 한 개를 만든다(장면 공통 길 — service.test.ts 와 같은 방식)
    hintScenes: ["commitment"],
    ask: async () => '{"kind":"task","title":"시안 보내기","due":"2026-10-22","time":null,"quote":"목요일까지 시안 보내기로 했어","confidence":0.9}',
  });
  server = createServer((_q, s) => s.writeHead(404).end());
  g2.attach(server);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as { port: number }).port;
});
afterEach(() => {
  g2.close();
  server.close();
});

const sleep = (ms = 50) => new Promise((r) => setTimeout(r, ms));

/** 붙은 플러그인 하나(허용까지) */
async function plugin(deviceId: string) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/g2/stream`);
  const got: Record<string, unknown>[] = [];
  ws.on("message", (d, bin) => void (bin || got.push(JSON.parse(String(d)))));
  await new Promise<void>((r) => ws.on("open", () => r()));
  ws.send(JSON.stringify({ t: "hello", deviceId }));
  for (let i = 0; i < 100 && !got.some((m) => m.t === "pair"); i++) await sleep(10);
  g2.approve((got.find((m) => m.t === "pair") as { code: string }).code, "me");
  for (let i = 0; i < 100 && !got.some((m) => m.t === "ready"); i++) await sleep(10);
  return { ws, got };
}

const captionOf = (svc: G2Service) => (svc as unknown as { caption: (d: string, c: Caption) => void }).caption.bind(svc);
const translatedOf = (svc: G2Service) =>
  (svc as unknown as { translated: (d: string, t: { id: number; at: string; ko: string; stage: string }) => void }).translated.bind(svc);
const at = (ms: number) => new Date(Date.now() - ms).toISOString();

describe("앱 실시간 보기(service)", () => {
  it("자막·번역·힌트가 안경과 함께 liveFeed 로도 나가고, 스냅숏에 지금 대화 문장·힌트(근거 포함)·말하는 중 자막이 모인다", async () => {
    const p = await plugin("dev-livelive");
    const events: LiveEvent[] = [];
    const off = g2.liveFeed.subscribe((e) => events.push(e));
    const caption = captionOf(g2);
    caption("dev-livelive", { id: 1, at: at(9000), text: "오늘 날씨", final: false, speaker: "1", stream: 1, lang: "ko" });
    caption("dev-livelive", { id: 1, at: at(9000), endAt: at(7000), text: "오늘 날씨 진짜 좋다", final: true, speaker: "1", stream: 1, lang: "ko" });
    const at2 = at(6000); // 번역은 그 자막의 번호·시각 그대로 온다
    caption("dev-livelive", { id: 2, at: at2, endAt: at(5000), text: "Nice weather.", final: true, speaker: "2", stream: 1, lang: "en" });
    translatedOf(g2)("dev-livelive", { id: 2, at: at2, ko: "날씨 좋네요.", stage: "polished" });
    caption("dev-livelive", { id: 3, at: at(3000), endAt: at(1000), text: "목요일까지 시안 보내기로 했어", final: true, speaker: "1", stream: 1, lang: "ko" });
    for (let i = 0; i < 100 && !events.some((e) => e.t === "hint"); i++) await sleep(10);
    caption("dev-livelive", { id: 4, at: at(500), text: "그럼 다음", final: false, speaker: "2", stream: 1, lang: "ko" });
    await sleep(300); // 말하는 중 자막은 250ms 에 한 번(앞 것과 가까우면 미뤄 둠)

    // 안경으로 간 것과 같은 것이 liveFeed 에도(말하는 중 자막 포함, lagMs 같은 측정값은 뺌)
    expect(events.filter((e) => e.t === "caption").map((e) => (e.t === "caption" ? [e.c.id, e.c.final] : []))).toEqual([
      [1, false],
      [1, true],
      [2, true],
      [3, true],
      [4, false],
    ]);
    expect(events.find((e) => e.t === "translation")).toMatchObject({ id: 2, ko: "날씨 좋네요.", stage: "polished" });
    const hint = events.find((e) => e.t === "hint");
    expect(hint).toMatchObject({ deviceId: "dev-livelive", h: { scene: "commitment", title: "시안 보내기", quote: "목요일까지 시안 보내기로 했어", shown: "glasses" } });
    expect(p.got.some((m) => m.t === "hint")).toBe(true);

    const snap = g2.liveSnapshot();
    expect(snap.devices).toHaveLength(1);
    const d = snap.devices[0]!;
    expect(d.deviceId).toBe("dev-livelive");
    expect(d.conversation).not.toBeNull();
    // 확정 문장은 DB 대화에서, 자막 번호·번역은 기억에서 맞춰 붙인다
    expect(d.captions.map((c) => [c.id, c.text, c.ko ?? null])).toEqual([
      [1, "오늘 날씨 진짜 좋다", null],
      [2, "Nice weather.", "날씨 좋네요."],
      [3, "목요일까지 시안 보내기로 했어", null],
    ]);
    expect(d.captions[0]).toMatchObject({ speaker: "1", stream: 1, lang: "ko", final: true });
    expect(d.hints.map((h) => [h.title, h.quote])).toEqual([["시안 보내기", "목요일까지 시안 보내기로 했어"]]);
    expect(d.interim).toMatchObject({ id: 4, text: "그럼 다음" });
    expect(d).toMatchObject({ micOn: null, battery: null, translate: false });

    // 안경이 힌트를 그렸다고 알리면 그것도
    p.ws.send(JSON.stringify({ t: "hint.glass", id: d.hints[0]!.id, at: Date.now() }));
    for (let i = 0; i < 100 && !events.some((e) => e.t === "hint_glass"); i++) await sleep(10);
    expect(events.find((e) => e.t === "hint_glass")).toMatchObject({ id: d.hints[0]!.id });

    // 연결이 끊기면 스냅숏에서 빠진다
    off();
    p.ws.close();
    for (let i = 0; i < 100 && g2.liveSnapshot().devices.length; i++) await sleep(10);
    expect(g2.liveSnapshot().devices).toEqual([]);
  });

  it("GET /g2/live: 처음 snapshot, 그 뒤 live 로 새 자막 — 닫으면 구독이 풀린다(아무도 안 보면 내보내지 않음)", async () => {
    await plugin("dev-sseeeeee");
    const app = g2Routes(g2);
    const ctl = new AbortController();
    const res = await app.request("/g2/live", { signal: ctl.signal });
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    let text = "";
    const until = async (needle: string) => {
      for (let i = 0; i < 100 && !text.includes(needle); i++) {
        const r = await Promise.race([reader.read(), sleep(50).then(() => null)]);
        if (r && !r.done) text += dec.decode(r.value);
      }
      return text.includes(needle);
    };
    expect(await until("event: snapshot")).toBe(true);
    expect(text).toContain('"deviceId":"dev-sseeeeee"');
    expect(g2.liveFeed.size).toBe(1);
    // 끝내는 기준 L2: core 가 안경으로 보낸 때 → 웹이 받은 때 1초 안(줄 비우기 100ms 간격)
    const t0 = performance.now();
    captionOf(g2)("dev-sseeeeee", { id: 7, at: at(1000), text: "실시간 확인", final: true, speaker: "1", stream: 1, lang: "ko" });
    expect(await until("실시간 확인")).toBe(true);
    expect(performance.now() - t0).toBeLessThan(1000);
    expect(text).toContain("event: live");
    ctl.abort();
    await reader.cancel().catch(() => {});
    for (let i = 0; i < 100 && g2.liveFeed.size; i++) await sleep(10);
    expect(g2.liveFeed.size).toBe(0);
  });
});
