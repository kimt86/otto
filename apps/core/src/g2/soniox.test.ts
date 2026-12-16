import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import type { WebSocket } from "ws";
import { SonioxStream, speakerText, TokenAssembler, tokensText } from "./soniox.ts";

describe("Soniox 토큰 → 문장", () => {
  it("말끝(<end>)에서 한 문장, 비확정 토큰은 응답마다 바꾼다", () => {
    const a = new TokenAssembler();
    expect(a.push([{ text: "안녕", is_final: true }, { text: "하", is_final: false }])).toEqual([]);
    expect(tokensText(a.current)).toBe("안녕하");
    const done = a.push([{ text: "하세요", is_final: true }, { text: "<end>", is_final: true }]);
    expect(done.map((x) => tokensText(x.tokens))).toEqual(["안녕하세요"]);
    expect(a.current).toEqual([]);
  });

  it("말하는 사람이 바뀌면 말끝 전이라도 문장을 나눈다", () => {
    const a = new TokenAssembler();
    const done = a.push([
      { text: "어디", is_final: true, speaker: "1" },
      { text: " 가요?", is_final: true, speaker: "1" },
      { text: " 회사", is_final: true, speaker: "2" },
      { text: "요", is_final: false, speaker: "2" },
    ]);
    expect(done.map((x) => tokensText(x.tokens))).toEqual(["어디 가요?"]);
    expect(tokensText(a.current)).toBe("회사요");
  });

  it("중간 자막: 사람이 바뀌는 곳에서 줄을 바꾼다", () => {
    expect(
      speakerText([
        { text: "어디", is_final: true, speaker: "1" },
        { text: " 가요?", is_final: false, speaker: "1" },
        { text: " 회사", is_final: false, speaker: "2" },
        { text: "요.", is_final: false },
        { text: " 아", is_final: false, speaker: "1" },
      ]),
    ).toBe("어디 가요?\n회사요.\n아");
  });

  it("번역 토큰(translation)은 원문 문장에 넣지 않고 그 문장의 번역으로 붙인다 — 말끝 앞에 온 것까지", () => {
    const a = new TokenAssembler();
    const o = (text: string, f = true) => ({ text, is_final: f, speaker: "1", language: "en", translation_status: "original" as const });
    const t = (text: string, f = true) => ({ text, is_final: f, speaker: "1", language: "ko", translation_status: "translation" as const });
    expect(a.push([o("Can"), o(" we"), o(" go", false)])).toEqual([]);
    expect(a.push([t("갈"), t(" 수", false)])).toEqual([]);
    expect(tokensText(a.current)).toBe("Can we"); // 비확정 원문은 응답마다 새로
    expect(a.currentKo).toBe("갈 수");
    const done = a.push([o(" go?"), t(" 수 있을까요?"), { text: "<end>", is_final: true, translation_status: "none" as const }]);
    expect(done.map((x) => [tokensText(x.tokens), x.ko])).toEqual([["Can we go?", "갈 수 있을까요?"]]);
    expect(a.currentKo).toBe("");
  });

  it("붙일 원문이 없는 번역 토큰·화자가 바뀌어 먼저 끝낸 문장의 번역은 다음 문장에 붙이지 않고 센다", () => {
    const a = new TokenAssembler();
    a.push([{ text: "<end>", is_final: true }, { text: "늦은", is_final: true, speaker: "1", translation_status: "translation" }]);
    expect(a.takeDropped()).toBe(2);
    const done = a.push([
      { text: "Hi", is_final: true, speaker: "1", translation_status: "original" },
      { text: " there", is_final: true, speaker: "2", translation_status: "original" },
      { text: "안녕", is_final: true, speaker: "1", translation_status: "translation" },
      { text: "거기", is_final: true, speaker: "2", translation_status: "translation" },
    ]);
    expect(done.map((x) => [tokensText(x.tokens), x.ko])).toEqual([["Hi", ""]]);
    expect(a.takeDropped()).toBe(2);
    expect(a.currentKo).toBe("거기");
    expect(a.drain()).toMatchObject({ ko: "거기" });
  });
});

describe("Soniox 연결 설정", () => {
  /** 열리면 보낸 첫 메시지(설정 JSON)를 적는 가짜 WebSocket */
  const fakeWs = (sent: string[]) => {
    const ws = new EventEmitter() as EventEmitter & { send: (d: string) => void; readyState: number; close: () => void };
    ws.send = (d) => void sent.push(d);
    ws.readyState = 1;
    ws.close = () => {};
    setTimeout(() => ws.emit("open"), 0);
    return ws as unknown as WebSocket;
  };
  const config = async (o: { translateTo?: string; languageHints?: string[] }) => {
    const sent: string[] = [];
    const s = new SonioxStream({ apiKey: "k", ...o, onTokens: () => {}, onError: () => {}, onClose: () => {}, makeWs: () => fakeWs(sent) });
    await s.open();
    return JSON.parse(sent[0]!) as Record<string, unknown>;
  };

  it("translateTo 가 있으면 한 방향 번역을 더하고, 없으면 옛 설정 그대로", async () => {
    const on = await config({ translateTo: "ko" });
    const off = await config({});
    expect(on.translation).toEqual({ type: "one_way", target_language: "ko" });
    expect(off.translation).toBeUndefined();
    const { translation: _t, ...rest } = on;
    expect(rest).toEqual(off);
    expect(off).toMatchObject({ model: "stt-rt-v6", language_hints: ["ko", "en"], enable_endpoint_detection: true });
  });

  it("키는 연결할 때 헤더로만 보내고 첫 메시지에는 넣지 않는다(첫 메시지 키는 2027-01-15 부터 401)", async () => {
    const sent: string[] = [];
    const calls: [string, Record<string, string>][] = [];
    const s = new SonioxStream({ apiKey: "fake-key", onTokens: () => {}, onError: () => {}, onClose: () => {}, makeWs: (u, h) => (calls.push([u, h]), fakeWs(sent)) });
    await s.open();
    expect(calls).toEqual([["wss://stt-rt.soniox.com/transcribe-websocket", { Authorization: "Bearer fake-key" }]]);
    expect(sent).toHaveLength(1);
    expect(JSON.parse(sent[0]!)).not.toHaveProperty("api_key");
    expect(sent[0]).not.toContain("fake-key");
  });

  it("들릴 수 있는 언어(11-06 플러그인 설정)를 language_hints 로", async () => {
    expect((await config({ languageHints: ["ko", "ja", "zh"] })).language_hints).toEqual(["ko", "ja", "zh"]);
  });
});

