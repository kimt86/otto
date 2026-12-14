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

describe("말로 조작 켜기 단추(O-43)", () => {
  it("꺼짐: 빈 고리 + 「말로 조작」, 켜짐: 「듣는 중」 + aria-pressed — 아이콘(받아쓰기 마이크)이 아니라 점 + 낱말", async () => {
    const { VoiceToggleView, voiceToggleText } = await import("./voice-toggle.tsx");
    const off = renderToStaticMarkup(<VoiceToggleView phase="off" onToggle={() => {}} />);
    expect(off).toContain('class="voice-toggle"');
    expect(off).toContain('aria-pressed="false"');
    expect(off).toContain(">말로 조작<");
    expect(off).toMatch(/aria-label="말로 조작 켜기[^"]*"/);
    expect(off).not.toContain("<svg");
    const on = renderToStaticMarkup(<VoiceToggleView phase="listening" onToggle={() => {}} keyHint />);
    expect(on).toContain("voice-toggle--on");
    expect(on).toContain('aria-pressed="true"');
    expect(on).toContain(">듣는 중<");
    expect(on).toContain('aria-label="말로 조작 끄기"');
    expect(on).toContain('title="말로 조작 끄기 (V)"');
    expect(voiceToggleText("starting").word).toBe("켜는 중");
    expect(renderToStaticMarkup(<VoiceToggleView phase="stopping" onToggle={() => {}} />)).toContain("disabled");
  });

  it("폰 데스크용 compact(O-46): 낱말 없이 고리 점만, 이름·눌림 상태는 그대로", async () => {
    const { VoiceToggleView } = await import("./voice-toggle.tsx");
    const off = renderToStaticMarkup(<VoiceToggleView phase="off" onToggle={() => {}} compact />);
    expect(off).toContain('class="voice-toggle voice-toggle--dot"');
    expect(off).not.toContain("voice-toggle__word");
    expect(off).toMatch(/aria-label="말로 조작 켜기[^"]*"/);
    const on = renderToStaticMarkup(<VoiceToggleView phase="listening" onToggle={() => {}} compact />);
    expect(on).toContain('class="voice-toggle voice-toggle--dot voice-toggle--on"');
    expect(on).toContain('aria-pressed="true"');
  });

  it("옛 폰 자리(오른쪽 위 fixed 알약)를 걷었다(O-46): 본문을 덮는 고정 단추 없음, 세션 머리 오른쪽 84px 비우기 없음", async () => {
    const { readFileSync } = await import("node:fs");
    const css = readFileSync(new URL("./voice.css", import.meta.url), "utf8");
    expect(css).not.toMatch(/\.shell-main__status \.voice-toggle/);
    expect(css).not.toContain("84px");
    // 세션 화면은 작성기 아래 줄에서만, 폰에서만 보인다
    expect(css).toMatch(/\.shell\[data-layout="phone"\] \.ccs-composer__hint \.voice-toggle \{\s*display: inline-flex/);
  });

  it("쓸 수 있는 브라우저면 목차 단 맨 아래 「나와 OTTO」 다음에 단추가 있다", async () => {
    const { ContentsColumn } = await import("../shell/contents-column.tsx");
    const h = renderToStaticMarkup(<ContentsColumn current="today" currentProject={null} lines={{} as never} alerts={{} as never} projects={[]} hashOf={(t) => `#/${t}`} onMe={() => {}} alert={false} />);
    const dock = h.slice(h.indexOf("shell-contents__dock"));
    expect(dock.indexOf("voice-toggle")).toBeGreaterThan(dock.indexOf("나와 OTTO"));
  });

  it("세션 줄에는 네모가 없다 — 말로 조작을 쓸 수 있어도 줄은 첨부 클립부터, 켜기 단추는 아래 「세션에게 ⇄ OTTO 에게」 줄 끝(O-46)", async () => {
    const { PromptComposer } = await import("../cc-screen/composer.tsx");
    const { ses } = await import("../cc-screen/test-fixtures.ts");
    const h = renderToStaticMarkup(<PromptComposer s={ses("a", "done")} onSent={() => {}} onError={() => {}} />);
    expect(h).not.toContain("ccs-composer__mark");
    const row = h.slice(h.indexOf("ccs-composer__row"), h.indexOf("ccs-composer__hint"));
    expect(row).not.toContain("말로 조작");
    expect(h.slice(h.indexOf("ccs-composer__hint"))).toMatch(/OTTO 에게<\/button><\/span><button type="button" class="voice-toggle"/);
    expect(h).toMatch(/<div class="ccs-composer__row"><button type="button" class="ccs-composer__icon" aria-label="첨부/);
  });

  it("OTTO 줄 점은 표식만(단추 아님) — 켜는 자리는 한 곳", async () => {
    const { OttoLine } = await import("../shell/desk.tsx");
    const line = { text: "", intent: "note", inputRef: { current: null }, setText: () => {}, pickIntent: () => {}, attach: async () => {}, fail: () => {}, busy: false, dispatch: null, token: null, setFocused: () => {}, send: async () => {}, dropToken: () => {} };
    const h = renderToStaticMarkup(<OttoLine line={line as never} placeholder="OTTO 에게" state="idle" micId="m" onFail={() => {}} />);
    expect(h).toContain('<span class="shell-line__dot">');
    expect(h).not.toContain("말로 조작");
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
