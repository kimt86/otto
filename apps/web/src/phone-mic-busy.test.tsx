// 폰 마이크 — 소리를 보내는 기기는 한 번에 하나(12-07): hello kind "phone", busy → 확인 시트(대체/취소), replaced·4004 → 꺼짐 + 안내, 마이크·Wake Lock 정리
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PhoneMicNote } from "./heard/heard.tsx";
import { busyTitle, phoneMic, REPLACED_CODE, replacedText } from "./phone-mic.ts";

vi.mock("./api.ts", () => ({ api: { g2WebMic: async () => ({ deviceId: "web-phone-mic", token: "tok", path: "/api/g2/web-mic/stream" }) } }));

class FakeWs {
  static all: FakeWs[] = [];
  readyState = 0;
  binaryType = "";
  bufferedAmount = 0;
  sent: unknown[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;
  url: string;
  constructor(url: string) {
    this.url = url;
    FakeWs.all.push(this);
  }
  send(d: unknown) {
    this.sent.push(typeof d === "string" ? JSON.parse(d) : d);
  }
  close() {
    this.readyState = 3;
  }
  // 시험이 부르는 것
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  msg(m: unknown) {
    this.onmessage?.({ data: JSON.stringify(m) });
  }
  drop(code: number) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
}

const track = { stop: vi.fn(), addEventListener: () => {} };
const release = vi.fn(async () => {});
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  FakeWs.all = [];
  track.stop.mockClear();
  release.mockClear();
  class Ctx {
    sampleRate = 16_000;
    destination = {};
    resume = async () => {};
    close = async () => {};
    createMediaStreamSource = () => ({ connect: () => {} });
    createScriptProcessor = () => ({ connect: () => {}, disconnect: () => {}, onaudioprocess: null });
    createGain = () => ({ gain: { value: 1 }, connect: () => {} });
  }
  vi.stubGlobal("window", { AudioContext: Ctx });
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [track], getAudioTracks: () => [track] }) }, wakeLock: { request: async () => ({ release }) } });
  vi.stubGlobal("document", { addEventListener: () => {}, removeEventListener: () => {}, visibilityState: "visible" });
  vi.stubGlobal("location", { protocol: "https:", host: "momo.test" });
  vi.stubGlobal("WebSocket", FakeWs);
});
afterEach(() => {
  phoneMic.stop();
  vi.unstubAllGlobals();
});

async function started(): Promise<FakeWs> {
  await phoneMic.start();
  await flush();
  const ws = FakeWs.all.at(-1)!;
  ws.open();
  return ws;
}

describe("폰 마이크 — 한 번에 하나", () => {
  it("hello 에 kind phone. 다른 기기가 듣는 중이면 busy → 대체를 누르면 takeover 를 보내고 ready 에 듣는 중", async () => {
    const ws = await started();
    // 「듣기」로 켠 첫 hello 는 takeover:true(= 이 마이크를 고름, O-25)
    expect(ws.sent[0]).toEqual({ t: "hello", deviceId: "web-phone-mic", token: "tok", kind: "phone", takeover: true });
    const active = { kind: "glasses", deviceId: "g2-glasses-0001", since: "2026-12-07T01:00:00.000Z" } as const;
    ws.msg({ t: "busy", active });
    expect(phoneMic.get()).toEqual({ kind: "busy", active });
    phoneMic.takeover();
    expect(ws.sent.at(-1)).toEqual({ t: "takeover" });
    expect(phoneMic.get()).toMatchObject({ kind: "on", link: "connecting" });
    ws.msg({ t: "ready" });
    expect(phoneMic.get()).toMatchObject({ kind: "on", link: "ready" });
  });

  it("busy 에서 취소하면 끄고 마이크·화면 켜 두기를 놓는다(bye 없이 닫기 = 모모가 취소로 봄)", async () => {
    const ws = await started();
    ws.msg({ t: "busy", active: { kind: "external", deviceId: "theo-0123456789ab", since: "" } });
    phoneMic.stop();
    expect(phoneMic.get()).toEqual({ kind: "off" });
    expect(ws.readyState).toBe(3);
    expect(ws.sent.some((m) => (m as { t?: string }).t === "bye")).toBe(false);
    expect(track.stop).toHaveBeenCalled();
    expect(release).toHaveBeenCalled();
  });

  it("busy 동안 연결이 끊겼다가 대체를 누르면 hello 에 takeover:true 로 다시 붙는다", async () => {
    const ws = await started();
    ws.msg({ t: "busy", active: { kind: "glasses", deviceId: "g2-glasses-0001", since: "" } });
    ws.drop(1006);
    expect(phoneMic.get().kind).toBe("busy");
    phoneMic.takeover();
    const ws2 = FakeWs.all.at(-1)!;
    expect(ws2).not.toBe(ws);
    ws2.open();
    expect(ws2.sent[0]).toMatchObject({ t: "hello", kind: "phone", takeover: true });
  });

  it("다른 기기로 넘어가면(replaced·4004) 꺼짐 + 안내, 다시 붙지 않고 마이크·화면 켜 두기를 놓는다", async () => {
    vi.useFakeTimers();
    try {
      const ws = await (async () => {
        const p = phoneMic.start();
        await vi.advanceTimersByTimeAsync(0);
        await p;
        const w = FakeWs.all.at(-1)!;
        w.open();
        return w;
      })();
      ws.msg({ t: "ready" });
      ws.msg({ t: "replaced", by: "glasses", deviceId: "g2-glasses-0001" });
      ws.drop(REPLACED_CODE);
      expect(phoneMic.get()).toEqual({ kind: "off", note: "G2 안경으로 넘어가 폰 마이크를 멈췄습니다." });
      expect(track.stop).toHaveBeenCalled();
      expect(release).toHaveBeenCalled();
      const n = FakeWs.all.length;
      await vi.advanceTimersByTimeAsync(60_000);
      expect(FakeWs.all.length).toBe(n);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("폰 마이크 알림 — busy·넘어감(heard/heard.tsx PhoneMicNote)", () => {
  const view = (st: Parameters<typeof PhoneMicNote>[0]["s"]) => renderToStaticMarkup(<PhoneMicNote s={st} onTakeover={() => {}} onCancel={() => {}} onRetry={() => {}} />);
  it("busy: 「안경이 이미 듣는 중입니다. 대체할까요?」 + 대체 · 취소", () => {
    const html = view({ kind: "busy", active: { kind: "glasses", deviceId: "g", since: "" } });
    expect(html).toContain("안경이 이미 듣는 중입니다.");
    expect(html).toContain("대체할까요?");
    expect(html).toContain(">취소<");
    expect(html).toContain(">대체<");
    expect(busyTitle({ kind: "external", deviceId: "t", since: "" })).toBe("다른 도구가 이미 듣는 중입니다");
  });
  it("꺼짐 + 까닭: 안내 한 줄(role status)", () => {
    const html = view({ kind: "off", note: replacedText("glasses") });
    expect(html).toContain("G2 안경으로 넘어가 폰 마이크를 멈췄습니다.");
    expect(html).toContain('role="status"');
    expect(replacedText(null)).toBe("다른 기기로 넘어가 폰 마이크를 멈췄습니다.");
  });
});
