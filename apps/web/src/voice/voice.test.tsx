// 음성 조작 모드 V1(O-37): 듣기 상태·쪽지·칩, 받아쓰기 계속 듣기(한 마디 받기·한도와 끊김에서 다시 붙기·조용하면 끔)
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../phone-mic.ts", async (orig) => ({ ...(await orig<typeof import("../phone-mic.ts")>()), micSupported: () => true }));
const dictateApi = vi.fn(async () => ({ token: "tok", path: "/api/dictate/stream" }));
vi.mock("../api.ts", async (orig) => ({ ...(await orig<typeof import("../api.ts")>()), api: { dictate: () => dictateApi() } }));

const { liveText, phaseOf, pushRecent, VOICE_OWNER } = await import("./voice-mode.ts");
const { slipLine, VoiceSlipView } = await import("./voice-slip.tsx");

const base = { phase: "listening" as const, live: "", recent: [], ended: null };

describe("음성 조작 상태(순수)", () => {
  it("받아쓰기 주인이 음성 조작일 때만 단계가 켜진다", () => {
    expect(phaseOf({ kind: "off" })).toBe("off");
    expect(phaseOf({ kind: "on", owner: "다른 입력창", since: 0 })).toBe("off");
    expect(phaseOf({ kind: "starting", owner: VOICE_OWNER })).toBe("starting");
    expect(phaseOf({ kind: "on", owner: VOICE_OWNER, since: 0 })).toBe("listening");
    expect(phaseOf({ kind: "finishing", owner: VOICE_OWNER })).toBe("stopping");
  });

  it("지금 말하는 글은 마디로 받은 앞부분을 뺀다 — 새 연결로 final 이 짧아지면 처음부터", () => {
    expect(liveText("오늘 탭", " 열", 0)).toEqual({ live: "오늘 탭 열", cut: 0 });
    expect(liveText("오늘 탭 위로", "", 4)).toEqual({ live: "위로", cut: 4 });
    expect(liveText("뒤", "로", 7)).toEqual({ live: "뒤로", cut: 0 });
  });

  it("최근 마디는 새것이 앞, 셋까지", () => {
    let l = pushRecent([], { id: 1, text: "a", at: 1 });
    l = pushRecent(l, { id: 2, text: "b", at: 2 });
    l = pushRecent(l, { id: 3, text: "c", at: 3 });
    l = pushRecent(l, { id: 4, text: "d", at: 4 });
    expect(l.map((h) => h.text)).toEqual(["d", "c", "b"]);
  });
});

describe("쪽지", () => {
  it("꺼져 있으면 아무것도 그리지 않는다", () => {
    expect(renderToStaticMarkup(<VoiceSlipView state={{ ...base, phase: "off" }} onStop={() => {}} />)).toBe("");
  });

  it("말하는 중이면 그 글, 아니면 마지막 마디(한 일이 있으면 → 한 일), 처음엔 안내", () => {
    expect(slipLine({ ...base, phase: "starting" })).toEqual({ text: "마이크 켜는 중", kind: "hint" });
    expect(slipLine(base)).toEqual({ text: "말해 보세요", kind: "hint" });
    expect(slipLine({ ...base, live: "오늘 탭" })).toEqual({ text: "오늘 탭", kind: "live" });
    expect(slipLine({ ...base, recent: [{ id: 1, text: "위로", at: 1 }] })).toEqual({ text: "「위로」", kind: "heard" });
    expect(slipLine({ ...base, recent: [{ id: 1, text: "오늘 탭", at: 1, did: "오늘로 옮김" }] }).text).toBe("「오늘 탭」 → 오늘로 옮김");
  });

  it("켜져 있으면 「말로 조작」과 끄기 단추", () => {
    const h = renderToStaticMarkup(<VoiceSlipView state={{ ...base, live: "심부름 눌러" }} onStop={() => {}} />);
    expect(h).toContain('role="status"');
    expect(h).toContain('data-phase="listening"');
    expect(h).toContain(">말로 조작<");
    expect(h).toContain("심부름 눌러");
    expect(h).toContain('aria-label="말로 조작 끄기"');
  });
});

describe("OTTO 줄 점", () => {
  it("줄 왼쪽 OTTO 점이 「말로 조작」 단추(꺼짐)", async () => {
    const { OttoLine } = await import("../shell/desk.tsx");
    const line = { text: "", intent: "note", inputRef: { current: null }, setText: () => {}, pickIntent: () => {}, attach: async () => {}, fail: () => {}, busy: false, dispatch: null, token: null, setFocused: () => {}, send: async () => {}, dropToken: () => {} };
    const h = renderToStaticMarkup(<OttoLine line={line as never} placeholder="OTTO 에게" state="idle" micId="m" onFail={() => {}} />);
    expect(h).toMatch(/<button type="button" class="shell-line__dot shell-line__dot--voice" aria-label="말로 조작 — [^"]+" title="[^"]+" aria-pressed="false">/);
    expect(h.indexOf("shell-line__dot")).toBeLessThan(h.indexOf("shell-line__input"));
  });
});

// ── 받아쓰기 계속 듣기: 가짜 마이크·WebSocket ──
class FakeWs {
  static OPEN = 1;
  static all: FakeWs[] = [];
  readyState = 0;
  sent: unknown[] = [];
  closedWith: number | null = null;
  binaryType = "";
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: { code: number }) => void) | null = null;
  readonly url: string;
  constructor(url: string) {
    this.url = url;
    FakeWs.all.push(this);
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  msg(m: object) {
    this.onmessage?.({ data: JSON.stringify(m) });
  }
  send(d: unknown) {
    this.sent.push(d);
  }
  close(code = 1000) {
    if (this.readyState === 3) return;
    this.closedWith = code;
    this.readyState = 3;
    this.onclose?.({ code });
  }
  /** 서버 쪽에서 끊김 */
  drop(code: number) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
}

const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

describe("받아쓰기 계속 듣기(keep)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeWs.all = [];
    dictateApi.mockClear();
    const track = { stop: () => {}, addEventListener: () => {} };
    const node = { onaudioprocess: null, connect: () => {}, disconnect: () => {} };
    class Ctx {
      sampleRate = 16000;
      destination = {};
      resume = async () => {};
      close = async () => {};
      createMediaStreamSource = () => ({ connect: () => {} });
      createScriptProcessor = () => node;
      createGain = () => ({ gain: { value: 1 }, connect: () => {} });
    }
    vi.stubGlobal("WebSocket", FakeWs);
    vi.stubGlobal("location", { protocol: "https:", host: "otto.test" });
    vi.stubGlobal("document", { addEventListener: () => {}, removeEventListener: () => {}, visibilityState: "visible" });
    vi.stubGlobal("window", { AudioContext: Ctx });
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [track], getAudioTracks: () => [track] }) } });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const begin = async (keep: boolean) => {
    vi.resetModules();
    const { dictation } = await import("../dictate.ts");
    const said: string[] = [];
    const errors: string[] = [];
    let idle = 0;
    await dictation.start("voice-mode", { onText: () => {}, onUtterance: (t) => said.push(t), onError: (m) => errors.push(m), onIdle: () => idle++ }, keep ? { keep: true, idleMs: 60_000 } : {});
    await flush();
    return { dictation, said, errors, idle: () => idle };
  };

  it("한 마디씩 넘기고, 한도(limit)에서 마이크를 켠 채 새 연결로 다시 붙는다 — 옛 연결의 남은 마디도 받는다", async () => {
    const { dictation, said } = await begin(true);
    expect(FakeWs.all).toHaveLength(1);
    const ws1 = FakeWs.all[0]!;
    ws1.open();
    expect(JSON.parse(ws1.sent[0] as string)).toEqual({ t: "hello", token: "tok" });
    ws1.msg({ t: "ready" });
    ws1.msg({ t: "utterance", text: "오늘 탭" });
    ws1.msg({ t: "limit", ms: 300000 });
    await flush();
    expect(dictateApi).toHaveBeenCalledTimes(2);
    expect(FakeWs.all).toHaveLength(2);
    // 옛 연결: 남은 마디는 넘기고 done 이면 닫는다. 받아쓰기는 그대로 켜짐
    ws1.msg({ t: "utterance", text: "위로" });
    ws1.msg({ t: "done", final: "오늘 탭위로" });
    expect(ws1.closedWith).toBe(1000);
    expect(dictation.get().kind).toBe("on");
    const ws2 = FakeWs.all[1]!;
    ws2.open();
    ws2.msg({ t: "ready" });
    ws2.msg({ t: "utterance", text: "뒤로" });
    expect(said).toEqual(["오늘 탭", "위로", "뒤로"]);
    dictation.cancel();
    expect(dictation.get().kind).toBe("off");
  });

  it("끊기면 다시 붙고, ready 없이 잇달아 MAX_RENEW 번 넘게 끊기면 멈추고 알린다", async () => {
    const { dictation, errors } = await begin(true);
    const { MAX_RENEW } = await import("../dictate.ts");
    for (let i = 0; i <= MAX_RENEW; i++) {
      const ws = FakeWs.all.at(-1)!;
      ws.open();
      ws.drop(1006);
      await flush();
    }
    expect(FakeWs.all).toHaveLength(MAX_RENEW + 1);
    expect(dictation.get().kind).toBe("off");
    expect(errors[0]).toContain("자꾸 끊깁니다");
  });

  it("4029(너무 많음)는 다시 붙지 않는다", async () => {
    const { dictation, errors } = await begin(true);
    FakeWs.all[0]!.open();
    FakeWs.all[0]!.drop(4029);
    await flush();
    expect(FakeWs.all).toHaveLength(1);
    expect(dictation.get().kind).toBe("off");
    expect(errors[0]).toContain("끊겼습니다");
  });

  it("조용히 idleMs 가 지나면 onIdle 뒤 멈춘다(계속 듣기라도)", async () => {
    const { dictation, idle } = await begin(true);
    FakeWs.all[0]!.open();
    vi.advanceTimersByTime(61_000);
    expect(idle()).toBe(1);
    expect(dictation.get().kind).toBe("finishing");
    // 멈춘 뒤 온 done 은 다시 붙지 않고 끝낸다
    FakeWs.all[0]!.msg({ t: "done", final: "" });
    expect(dictation.get().kind).toBe("off");
    expect(FakeWs.all).toHaveLength(1);
  });

  it("계속 듣기가 아니면 limit·done 에서 그대로 끝난다(입력창 받아쓰기 동작 그대로)", async () => {
    const { dictation } = await begin(false);
    const ws = FakeWs.all[0]!;
    ws.open();
    ws.msg({ t: "limit", ms: 300000 });
    ws.msg({ t: "done", final: "메모" });
    expect(dictation.get().kind).toBe("off");
    expect(FakeWs.all).toHaveLength(1);
  });
});
