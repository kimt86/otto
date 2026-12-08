import { describe, expect, it } from "vitest";
import { BYTES_PER_MS, encodeFrame, MomoLink, type AgendaItem, type G2Settings, type LinkState } from "./link.ts";
import type { Hint } from "./hint.ts";

class FakeWs {
  static all: FakeWs[] = [];
  readyState = 0;
  binaryType = "";
  bufferedAmount = 0;
  sent: (string | Uint8Array)[] = [];
  onopen: ((e: unknown) => void) | null = null;
  onclose: ((e: { code: number; reason: string }) => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  constructor() {
    FakeWs.all.push(this);
  }
  send(d: string | Uint8Array) {
    this.sent.push(d);
  }
  close(code = 1000) {
    this.readyState = 3;
    this.onclose?.({ code, reason: "" });
  }
  open() {
    this.readyState = 1;
    this.onopen?.({});
  }
  recv(m: unknown) {
    this.onmessage?.({ data: JSON.stringify(m) });
  }
}

const pcm = (ms: number) => new Uint8Array(ms * BYTES_PER_MS);

describe("OTTO 연결", () => {
  it('프레임 v2: "G2U1" + 녹음 시각(float64 LE) + μ-law(샘플당 1바이트 — 절반 크기)', () => {
    const f = encodeFrame(1792380000123, new Uint8Array(new Int16Array([0, 1000, -1000]).buffer));
    expect(new TextDecoder().decode(f.slice(0, 4))).toBe("G2U1");
    expect(new DataView(f.buffer).getFloat64(4, true)).toBe(1792380000123);
    expect(f.length).toBe(12 + 3);
    expect(f[12]).toBe(0xff); // 0 의 μ-law
  });

  it("올리기가 밀려 아직 못 나간 게 3초분을 넘으면 새 소리는 건너뛰고 센다(수십 초씩 밀리지 않게)", () => {
    FakeWs.all = [];
    const link = new MomoLink("wss://x", "dev-1234abcd", "tok", { state: () => {}, paired: () => {} }, () => new FakeWs() as never);
    link.start();
    const ws = FakeWs.all[0]!;
    ws.open();
    ws.recv({ t: "ready" });
    const before = ws.sent.length;
    link.pushPcm(pcm(100), 1000);
    expect(ws.sent.length).toBe(before + 1);
    ws.bufferedAmount = 60_000; // 약 3.75초분
    link.pushPcm(pcm(100), 1100);
    link.pushPcm(pcm(100), 1200);
    expect(ws.sent.length).toBe(before + 1);
    expect(link.skippedMs).toBe(200);
    ws.bufferedAmount = 0;
    link.pushPcm(pcm(100), 1300);
    expect(ws.sent.length).toBe(before + 2);
    link.stop();
  });

  it("연결 번호 → 토큰 저장 → ready 뒤 모아 둔 소리부터 보낸다. 끊기면 다시 붙을 때 토큰을 싣는다", () => {
    FakeWs.all = [];
    const states: LinkState[] = [];
    const tokens: string[] = [];
    const link = new MomoLink(
      "wss://x/g2/stream",
      "dev-1234abcd",
      null,
      { state: (s) => states.push(s), paired: (t) => tokens.push(t), layout: (l) => layouts.push(l), revision: (r) => revisions.push(r) },
      () => new FakeWs() as never,
    );
    const layouts: unknown[] = [];
    const revisions: unknown[] = [];
    link.start();
    link.pushPcm(pcm(100), 1000); // 연결 전 소리는 모아 둔다
    const a = FakeWs.all[0]!;
    a.open();
    expect(JSON.parse(a.sent[0] as string)).toEqual({ t: "hello", deviceId: "dev-1234abcd", kind: "glasses" });
    a.recv({ t: "pair", code: "0421" });
    expect(states.at(-1)).toEqual({ kind: "pair", code: "0421" });
    a.recv({ t: "paired", token: "tok" });
    a.recv({ t: "ready" });
    expect(tokens).toEqual(["tok"]);
    expect(a.sent).toHaveLength(3); // hello + 모아 둔 조각 + 연결 확인(ping)
    expect(a.sent[1]).toBeInstanceOf(Uint8Array);
    const ping = JSON.parse(a.sent[2] as string) as { t: string; n: number };
    expect(ping.t).toBe("ping");
    a.recv({ t: "pong", n: ping.n - 120 });
    expect(link.rttMs).toBeGreaterThanOrEqual(120);
    a.recv({ t: "layout", layout: { scale: 60 } });
    expect(layouts).toEqual([{ scale: 60 }]);
    a.recv({ t: "revision", id: 1_000_001, ids: [3, "x", 4], at: "2026-10-19T08:00:00.000Z", text: "다듬은 문단" });
    expect(revisions).toEqual([{ id: 1_000_001, ids: [3, 4], at: "2026-10-19T08:00:00.000Z", text: "다듬은 문단" }]);
    link.pushPcm(pcm(100), 1100);
    expect(a.sent).toHaveLength(4);
    a.close(1006);
    expect(states.at(-1)).toMatchObject({ kind: "down" });
    link.nudge();
    const b = FakeWs.all[1]!;
    b.open();
    expect(JSON.parse(b.sent[0] as string)).toEqual({ t: "hello", deviceId: "dev-1234abcd", kind: "glasses", token: "tok" });
    link.stop();
  });

  it("자막은 말 언어(lang)까지 넘긴다 — 0.2.0 은 이것으로 외국어만 글라스에 띄운다(측정 K5)", () => {
    FakeWs.all = [];
    const got: unknown[] = [];
    const link = new MomoLink("wss://x", "dev-1234abcd", "tok", { state: () => {}, paired: () => {}, caption: (c) => got.push(c) }, () => new FakeWs() as never);
    link.start();
    const ws = FakeWs.all[0]!;
    ws.open();
    ws.recv({ t: "ready" });
    ws.recv({ t: "caption", id: 3, at: "a", text: "Okay sounds good", final: true, speaker: "1", stream: 2, lang: "ko" });
    ws.recv({ t: "caption", id: 4, at: "b", text: "Where", final: false });
    expect(got).toEqual([
      { id: 3, at: "a", text: "Okay sounds good", final: true, speaker: "1", stream: 2, lang: "ko" },
      { id: 4, at: "b", text: "Where", final: false },
    ]);
  });

  it("translation: id·at·ko·stage 만 골라 넘기고(옛 좌우 칸 같은 다른 칸은 버림), 단계가 이상하거나 칸이 빠지면 버린다(0.3.6)", () => {
    FakeWs.all = [];
    const got: unknown[] = [];
    const link = new MomoLink("wss://x", "dev-1234abcd", "tok", { state: () => {}, paired: () => {}, translation: (t) => got.push(t) }, () => new FakeWs() as never);
    link.start();
    const ws = FakeWs.all[0]!;
    ws.open();
    ws.recv({ t: "ready" });
    ws.recv({ t: "translation", id: 5, at: "a", ko: "역이 어디예요?", stage: "partial", side: "right", text: "Where is" });
    ws.recv({ t: "translation", id: 5, at: "a", ko: "역이 어디인가요?", stage: "polished" });
    ws.recv({ t: "translation", id: 6, ko: "네", stage: "quick" });
    ws.recv({ t: "translation", id: 7, at: "c", ko: "버림", stage: "final" });
    ws.recv({ t: "translation", id: 8, at: "c", ko: "버림" });
    ws.recv({ t: "translation", at: "c", ko: "버림", stage: "quick" });
    ws.recv({ t: "translation", id: 9, at: "c", stage: "quick" });
    expect(got).toEqual([
      { id: 5, at: "a", ko: "역이 어디예요?", stage: "partial" },
      { id: 5, at: "a", ko: "역이 어디인가요?", stage: "polished" },
      { id: 6, at: "", ko: "네", stage: "quick" },
    ]);
  });

  it("힌트 카드(hint)를 받아 넘기고, 담기(hint.accept)를 보낸다. 모양이 틀린 힌트는 버린다", () => {
    FakeWs.all = [];
    const hints: unknown[] = [];
    const link = new MomoLink("wss://x", "dev-1234abcd", "tok", { state: () => {}, paired: () => {}, hint: (h) => hints.push(h) }, () => new FakeWs() as never);
    link.start();
    const ws = FakeWs.all[0]!;
    ws.open();
    ws.recv({ t: "ready" });
    ws.recv({ t: "hint", id: 7, scene: "commitment", kind: "task", title: "시안 보내기", due: "2026-10-22", time: null, showMs: 8000 });
    ws.recv({ t: "hint", id: 8, title: "" });
    ws.recv({ t: "hint", id: "9", title: "x" });
    // 0.2.7: 머리글(head)도 넘긴다(빈 글·글 아닌 것은 버림)
    ws.recv({ t: "hint", id: 10, scene: "keypoint", kind: "point", title: "견적 120만원", due: null, time: null, head: "요점" });
    ws.recv({ t: "hint", id: 11, scene: "keypoint", kind: "point", title: "x", due: null, time: null, head: 3 });
    expect(hints).toEqual([
      { id: 7, scene: "commitment", kind: "task", title: "시안 보내기", due: "2026-10-22", time: null, showMs: 8000 },
      { id: 10, scene: "keypoint", kind: "point", title: "견적 120만원", due: null, time: null, head: "요점" },
      { id: 11, scene: "keypoint", kind: "point", title: "x", due: null, time: null },
    ]);
    link.sendJson({ t: "hint.accept", id: 7 });
    expect(JSON.parse(ws.sent.at(-1) as string)).toEqual({ t: "hint.accept", id: 7 });
    link.stop();
  });

  it("못 보낸 소리는 3분까지만 모으고, 넘치면 오래된 것부터 버린다", () => {
    FakeWs.all = [];
    const link = new MomoLink("wss://x", "dev-1234abcd", "tok", { state: () => {}, paired: () => {} }, () => new FakeWs() as never);
    for (let i = 0; i < 190; i++) link.pushPcm(pcm(1000), i * 1000);
    expect(link.bufferedMs).toBe(180_000);
    expect(link.droppedMs).toBe(10_000);
  });
});

describe("다른 화면과 연결 다툼", () => {
  it("다른 화면이 연결을 가져가면(4003) 스스로 다시 붙지 않고, 앞으로 꺼내면(nudge) 다시 붙는다. 옛 버전(4009)은 그만", async () => {
    FakeWs.all = [];
    const link = new MomoLink("wss://x", "dev-1234abcd", "tok", { state: () => {}, paired: () => {} }, () => new FakeWs() as never);
    link.start();
    FakeWs.all[0]!.open();
    FakeWs.all[0]!.close(4003);
    await new Promise((r) => setTimeout(r, 1200));
    expect(FakeWs.all).toHaveLength(1);
    link.nudge();
    expect(FakeWs.all).toHaveLength(2);
    FakeWs.all[1]!.open();
    FakeWs.all[1]!.close(4009);
    link.nudge();
    await new Promise((r) => setTimeout(r, 1200));
    expect(FakeWs.all).toHaveLength(2);
  });
});

describe("다른 기기로 넘어감(4004 — 소리를 보내는 기기는 한 번에 하나, 12-07)", () => {
  it("replaced 를 받고 4004 로 닫히면 replaced 상태, 스스로 다시 붙지 않고 앞으로 꺼내도(nudge) 안 붙는다. 앱을 다시 열면(새 start) 붙는다", async () => {
    FakeWs.all = [];
    const states: LinkState[] = [];
    const link = new MomoLink("wss://x", "dev-1234abcd", "tok", { state: (s) => states.push(s), paired: () => {} }, () => new FakeWs() as never);
    link.start();
    const ws = FakeWs.all[0]!;
    ws.open();
    ws.recv({ t: "ready" });
    ws.recv({ t: "replaced", by: "phone", deviceId: "web-phone-mic" });
    ws.close(4004);
    expect(states.at(-1)).toEqual({ kind: "replaced", by: "phone" });
    link.nudge();
    await new Promise((r) => setTimeout(r, 1200));
    expect(FakeWs.all).toHaveLength(1);
    // 소리는 보내지 않는다(모아 두기만 — 앱을 다시 열면 새 연결)
    link.pushPcm(pcm(100), 1000);
    expect(ws.sent.filter((d) => typeof d !== "string")).toHaveLength(0);
    link.start();
    expect(FakeWs.all).toHaveLength(2);
    link.stop();
  });
  it("replaced 없이 4004 만 와도 replaced(by 모름)", () => {
    FakeWs.all = [];
    const states: LinkState[] = [];
    const link = new MomoLink("wss://x", "dev-1234abcd", "tok", { state: (s) => states.push(s), paired: () => {} }, () => new FakeWs() as never);
    link.start();
    FakeWs.all[0]!.open();
    FakeWs.all[0]!.close(4004);
    expect(states.at(-1)).toEqual({ kind: "replaced", by: null });
  });
});

describe("0.3.0 새 칸(settings·agenda·hint.detail) — 칸을 골라 넘긴다(NOTES 함정)", () => {
  function open() {
    FakeWs.all = [];
    const got = { settings: [] as G2Settings[], agenda: [] as AgendaItem[][], hints: [] as Hint[] };
    const link = new MomoLink(
      "wss://x",
      "dev-1234abcd",
      "tok",
      { state: () => {}, paired: () => {}, settings: (s) => got.settings.push(s), agenda: (a) => got.agenda.push(a), hint: (h) => got.hints.push(h) },
      () => new FakeWs() as never,
    );
    link.start();
    const ws = FakeWs.all[0]!;
    ws.open();
    ws.recv({ t: "ready" });
    return { ws, got, link };
  }

  it("settings: 다섯 칸을 넘기고, 모양이 이상하면 버린다", () => {
    const { ws, got, link } = open();
    ws.recv({ t: "settings", screenSec: 15, screenAlways: true, hints: { glasses: false, intervalMin: 5, showSec: 20 }, extra: 1 });
    ws.recv({ t: "settings", screenSec: "15", screenAlways: true, hints: { glasses: false, intervalMin: 5, showSec: 20 } });
    ws.recv({ t: "settings", screenSec: 15, screenAlways: true });
    ws.recv({ t: "settings", screenSec: 15, screenAlways: true, hints: { glasses: 1, intervalMin: 5, showSec: 20 } });
    expect(got.settings).toEqual([{ screenSec: 15, screenAlways: true, hints: { glasses: false, intervalMin: 5, showSec: 20 } }]);
    link.stop();
  });

  it("settings 언어(0.5.0): 후보·고른 것이 맞으면 넘기고(고른 것은 후보 안·후보 차례), 모양이 틀리면 그 칸만 뺀다", () => {
    const { ws, got, link } = open();
    const base = { t: "settings", screenSec: 15, screenAlways: true, hints: { glasses: false, intervalMin: 5, showSec: 20 } };
    const langOptions = [
      { code: "ko", name: "한국어" },
      { code: "en", name: "영어" },
      { code: "ja", name: "일본어" },
    ];
    ws.recv({ ...base, langs: ["ja", "ko", "xx"], langOptions });
    ws.recv({ ...base, langs: "ko", langOptions });
    ws.recv({ ...base, langs: ["ko"], langOptions: [{ code: "KO!", name: "x" }] });
    expect(got.settings[0]).toMatchObject({ langs: ["ko", "ja"], langOptions });
    expect(got.settings[1]!.langs).toBeUndefined();
    expect(got.settings[2]!.langOptions).toBeUndefined();
    link.stop();
  });

  it("situation(0.3.7): 글을 넘기고(공백 정리·60자), 글이 아니면 버린다", () => {
    FakeWs.all = [];
    const got: string[] = [];
    const link = new MomoLink("wss://x", "dev-1234abcd", "tok", { state: () => {}, paired: () => {}, situation: (t) => got.push(t) }, () => new FakeWs() as never);
    link.start();
    const ws = FakeWs.all[0]!;
    ws.open();
    ws.recv({ t: "ready" });
    ws.recv({ t: "situation", text: "  역삼동 카페 ·\n 이야기 중 ", at: "2026-10-29T05:00:00.000Z" });
    ws.recv({ t: "situation", text: "" });
    ws.recv({ t: "situation", text: 3 });
    ws.recv({ t: "situation", text: "가".repeat(80) });
    expect(got).toEqual(["역삼동 카페 · 이야기 중", "", "가".repeat(60)]);
    link.stop();
  });

  it("song(0.4.6): 지금 나오는 곡 글(공백 정리·80자), 빈 글도 넘김(지우기), 글이 아니면 버림", () => {
    FakeWs.all = [];
    const got: string[] = [];
    const link = new MomoLink("wss://x", "dev-1234abcd", "tok", { state: () => {}, paired: () => {}, song: (t) => got.push(t) }, () => new FakeWs() as never);
    link.start();
    const ws = FakeWs.all[0]!;
    ws.open();
    ws.recv({ t: "ready" });
    ws.recv({ t: "song", text: " 아이유  -  밤편지 " });
    ws.recv({ t: "song", text: "" });
    ws.recv({ t: "song", text: 3 });
    ws.recv({ t: "song", text: "가".repeat(100) });
    expect(got).toEqual(["아이유 - 밤편지", "", "가".repeat(80)]);
    link.stop();
  });

  it("stash(0.3.14~0.4.4)는 0.4.5 에 없앰: 와도 버리고 연결은 그대로", () => {
    FakeWs.all = [];
    const states: string[] = [];
    const link = new MomoLink("wss://x", "dev-1234abcd", "tok", { state: (s) => states.push(s.kind), paired: () => {} }, () => new FakeWs() as never);
    link.start();
    const ws = FakeWs.all[0]!;
    ws.open();
    ws.recv({ t: "ready" });
    ws.recv({ t: "stash", n: 2 });
    expect(states.at(-1)).toBe("ready");
    expect(FakeWs.all).toHaveLength(1);
    link.stop();
  });

  it("recap(0.3.11): 글만 골라 공백 정리·40자·3개까지, 빈 목록도 넘긴다(지우기), 목록이 아니면 버린다", () => {
    FakeWs.all = [];
    const got: string[][] = [];
    const link = new MomoLink("wss://x", "dev-1234abcd", "tok", { state: () => {}, paired: () => {}, recap: (l) => got.push(l) }, () => new FakeWs() as never);
    link.start();
    const ws = FakeWs.all[0]!;
    ws.open();
    ws.recv({ t: "ready" });
    ws.recv({ t: "recap", lines: [" 견적\n 320만 원 ", 3, "", "둘", "셋", "넷"], at: "2026-10-30T05:00:00.000Z" });
    ws.recv({ t: "recap", lines: [] });
    ws.recv({ t: "recap", lines: "x" });
    ws.recv({ t: "recap", lines: ["가".repeat(50)] });
    expect(got).toEqual([["견적 320만 원", "둘", "셋"], [], ["가".repeat(40)]]);
    link.stop();
  });

  it("agenda: start·end·title·allDay 를 넘기고, start 없는 칸은 빼고, 20개까지", () => {
    const { ws, got, link } = open();
    ws.recv({
      t: "agenda",
      items: [
        { start: "2026-10-28T10:00:00+09:00", end: "2026-10-28T11:00:00+09:00", title: "주간 회의", allDay: false, extra: 1 },
        { start: "2026-10-29", end: "2026-10-30", title: "휴가", allDay: true },
        { end: "2026-10-28T11:00:00+09:00", title: "시작 없음", allDay: false },
        { start: "2026-10-28T12:00:00+09:00", end: null, title: "  ", allDay: false },
      ],
    });
    ws.recv({ t: "agenda", items: Array.from({ length: 25 }, (_, i) => ({ start: `2026-10-28T${String(i % 24).padStart(2, "0")}:00:00+09:00`, end: null, title: `${i}`, allDay: false })) });
    ws.recv({ t: "agenda", items: "x" });
    ws.recv({ t: "agenda", items: [] });
    expect(got.agenda[0]).toEqual([
      { start: "2026-10-28T10:00:00+09:00", end: "2026-10-28T11:00:00+09:00", title: "주간 회의", allDay: false },
      { start: "2026-10-29", end: "2026-10-30", title: "휴가", allDay: true },
      { start: "2026-10-28T12:00:00+09:00", end: null, title: "(제목 없음)", allDay: false },
    ]);
    expect(got.agenda[1]).toHaveLength(20);
    expect(got.agenda[2]).toEqual([]);
    expect(got.agenda).toHaveLength(3);
    link.stop();
  });

  it("hint.detail 을 넘기고, 없거나 빈 글이면 칸이 없다(옛 core)", () => {
    const { ws, got, link } = open();
    ws.recv({ t: "hint", id: 1, scene: "curious", kind: "answer", title: "답", due: null, time: null, head: "찾아봄", detail: "출처 https://a.example/x · 문장" });
    ws.recv({ t: "hint", id: 2, scene: "curious", kind: "answer", title: "답", due: null, time: null });
    ws.recv({ t: "hint", id: 3, scene: "curious", kind: "answer", title: "답", due: null, time: null, detail: "  " });
    expect(got.hints[0]!.detail).toBe("출처 https://a.example/x · 문장");
    expect(got.hints[1]).not.toHaveProperty("detail");
    expect(got.hints[2]).not.toHaveProperty("detail");
    link.stop();
  });

  it("settings.set 은 연결됐을 때 그대로 보낸다", () => {
    const { ws, link } = open();
    link.sendJson({ t: "settings.set", hints: { showSec: 15 } });
    expect(JSON.parse(ws.sent.at(-1) as string)).toEqual({ t: "settings.set", hints: { showSec: 15 } });
    link.stop();
  });
});
