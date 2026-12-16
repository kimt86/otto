// 앱에서 실시간 보기(2026-11-12): 받은 것 접기(g2-live.ts) · 보이는 글 · 주소. 판 그리기는 heard/heard.test.tsx.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  applyEvent,
  applyStates,
  fromSnapshot,
  isTurn,
  micText,
  needsResync,
  pickDevice,
  speakerIndex,
  statusParts,
  type LiveDevice,
  type LiveModel,
  type LiveState,
} from "./g2-live.ts";
import { parseHash } from "./nav.ts";

const NOW = Date.parse("2026-11-12T06:30:00.000Z"); // 15:30 KST
const iso = (msAgo: number) => new Date(NOW - msAgo).toISOString();
const state = (o: Partial<LiveState> = {}): LiveState => ({
  deviceId: "d1",
  connectedAt: iso(3_600_000),
  lastFrameAt: iso(1000),
  micOn: true,
  micHold: null,
  battery: 72,
  glasses: "connected",
  percent: 99.5,
  translate: true,
  ...o,
});
const device = (o: Partial<LiveDevice> = {}): LiveDevice => ({
  ...state(),
  conversation: { id: 5, startedAt: iso(23 * 60_000), endedAt: iso(2000) },
  captions: [
    { id: 1, at: iso(60_000), text: "그럼 금요일까지 초안 보낼게요", final: true, speaker: "1", stream: 1, lang: "ko" },
    { id: 2, at: iso(50_000), text: "Let's sync next week", final: true, speaker: "2", stream: 1, lang: "en", ko: "다음 주에 맞춰 봅시다" },
  ],
  interim: null,
  interimKo: null,
  recap: null,
  situation: null,
  song: "",
  ...o,
});
const model = (d: LiveDevice | null = device()): LiveModel => ({ device: d, seen: d ? [d.deviceId] : [] });

describe("받은 것 접기", () => {
  it("스냅숏: 안경이 여럿이면 마지막 소리가 가장 최근인 것, 없으면 device null", () => {
    expect(pickDevice([state({ deviceId: "a", lastFrameAt: iso(9000) }), state({ deviceId: "b", lastFrameAt: iso(1000) })])!.deviceId).toBe("b");
    expect(fromSnapshot({ at: iso(0), devices: [] })).toEqual({ device: null, seen: [] });
    expect(fromSnapshot({ at: iso(0), devices: [device()] }).device!.captions).toHaveLength(2);
  });

  it("말하는 중 자막은 interim 에, 확정되면 줄에 붙고 interim 을 비운다 — 말하는 중 번역은 확정 줄로 옮긴다", () => {
    let m = model();
    m = applyEvent(m, { t: "caption", deviceId: "d1", c: { id: 3, at: iso(3000), text: "Wait a", final: false, lang: "en", speaker: "2", stream: 1 } });
    m = applyEvent(m, { t: "translation", deviceId: "d1", id: 3, at: iso(3000), ko: "잠깐", stage: "partial" });
    expect(m.device!.interim!.text).toBe("Wait a");
    expect(m.device!.interimKo).toEqual({ id: 3, ko: "잠깐" });
    m = applyEvent(m, { t: "caption", deviceId: "d1", c: { id: 3, at: iso(3000), text: "Wait a second.", final: true, lang: "en", speaker: "2", stream: 1 } });
    expect(m.device!.interim).toBeNull();
    expect(m.device!.captions.at(-1)).toMatchObject({ id: 3, text: "Wait a second.", ko: "잠깐" });
    // 다듬은 번역이 오면 바꾸고, 늦게 온 partial 은 무시
    m = applyEvent(m, { t: "translation", deviceId: "d1", id: 3, at: iso(3000), ko: "잠깐만요.", stage: "polished" });
    m = applyEvent(m, { t: "translation", deviceId: "d1", id: 3, at: iso(3000), ko: "잠깐", stage: "partial" });
    expect(m.device!.captions.at(-1)!.ko).toBe("잠깐만요.");
  });

  it("스냅숏과 겹쳐 온 확정 문장은 두 번 넣지 않고, 다른 기기 것은 버린다", () => {
    let m = model(device());
    m = applyEvent(m, { t: "caption", deviceId: "d1", c: { id: 1, at: iso(60_000), text: "그럼 금요일까지 초안 보낼게요", final: true } });
    m = applyEvent(m, { t: "caption", deviceId: "d2", c: { id: 8, at: iso(1000), text: "다른 안경", final: true } });
    expect(m.device!.captions).toHaveLength(2);
  });

  it("요점·상황·곡은 바꾸고, 상태는 그 안경 것만 — 상태에서 빠지면 끊김(device null)이고 다시 보이면 다시 받는다", () => {
    let m = model();
    m = applyEvent(m, { t: "recap", deviceId: "d1", lines: ["초안 금요일"], at: iso(0) });
    m = applyEvent(m, { t: "situation", deviceId: "d1", text: "회의 중", at: iso(0) });
    m = applyEvent(m, { t: "song", deviceId: "d1", text: "가수 - 노래" });
    expect(m.device).toMatchObject({ recap: { lines: ["초안 금요일"] }, situation: { text: "회의 중" }, song: "가수 - 노래" });
    m = applyStates(m, [state({ battery: 50 })]);
    expect(m.device!.battery).toBe(50);
    expect(m.device!.captions).toHaveLength(2); // 상태만 바뀜
    m = applyStates(m, []);
    expect(m.device).toBeNull();
    expect(needsResync(m)).toBe(false);
    m = applyStates(m, [state()]);
    expect(needsResync(m)).toBe(true);
  });
});

describe("보이는 글", () => {
  it("화자 그림 번호는 안경 플러그인과 같은 셈, 화자·연결이 바뀌면 새 차례", () => {
    expect(speakerIndex("1")).toBe(0);
    expect(speakerIndex("10")).toBe(9);
    expect(speakerIndex("11")).toBe(0);
    expect(speakerIndex(undefined)).toBeNull();
    const a = { id: 1, at: "x", text: "a", final: true, speaker: "1", stream: 1 };
    expect(isTurn(undefined, a)).toBe(true);
    expect(isTurn(a, { ...a, id: 2 })).toBe(false);
    expect(isTurn(a, { ...a, stream: 2 })).toBe(true);
  });


  it("상태 줄: 마이크(듣는 중 · 멈춤 · 소리 안 옴) · 대화 길이 · 배터리 · 받은 소리가 모자랄 때만", () => {
    expect(micText(state(), NOW)).toEqual({ text: "듣는 중", tone: "on" });
    expect(micText(state({ micOn: false, micHold: "case" }), NOW)).toEqual({ text: "마이크 멈춤, 케이스 안", tone: "off" });
    expect(micText(state({ lastFrameAt: iso(60_000) }), NOW).tone).toBe("warn");
    const parts = statusParts(device(), NOW);
    expect(parts[0]).toMatch(/^이 대화 \d\d:\d\d부터 23분$/);
    expect(parts).toContain("배터리 72%");
    expect(parts).toContain("외국어 번역 켬");
    expect(parts.some((p) => p.startsWith("받은 소리"))).toBe(false);
    expect(statusParts(device({ percent: 80, conversation: null }), NOW)).toContain("받은 소리 80%");
  });
});

describe("주소", () => {
  it("#/heard/live 는 들은 것 안 칸(깊이 1), 예전 #/g2/live 는 새 주소로 옮겨 적는다", () => {
    expect(parseHash("#/heard/live")).toEqual({ route: { view: "tab", tab: "heard", path: ["live"] }, canonical: null });
    expect(parseHash("#/g2/live").canonical).toBe("#/heard/live");
  });
});
