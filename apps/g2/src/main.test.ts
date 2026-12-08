// main.ts 를 가짜 브리지·가짜 시계로 통째로 돌리는 시험(0.2.0 고정 화면 — research/2026-10-27-안경-화면-다시/기준.md K1·K2·K4·K7·K10,
// 0.2.8 자막 칸 — research/2026-10-28-힌트-쓸모/지시-자막.md).
// 글라스로 가는 화면 호출을 적어(main-harness.ts) 보이는 것·호출 수·겹침을 본다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeBridge } from "./main-harness.ts";
import { bandKey } from "./icon.ts";
import { BATT_ROOM, BOXES, boxWidth, iconSlot, RAIN_BAND, rainSoon, separatorLine, TOP_BAND, topBandItems, topBar, weatherNow } from "./screen.ts";

const h = vi.hoisted(() => ({
  bridge: null as unknown as FakeBridge,
  link: null as unknown as FakeLinkLike,
  settingsChange: null as unknown as (p: unknown) => void,
  micSource: null as unknown as (src: "glasses" | "phone") => void,
  view: null as unknown as Record<string, unknown>,
}));
interface FakeLinkLike {
  hooks: Record<string, (x: unknown, y?: unknown) => void>;
  pcm: number;
  sent: unknown[];
  rttMs: number | null;
}

vi.mock("@evenrealities/even_hub_sdk", async (orig) => ({ ...(await orig<Record<string, unknown>>()), waitForEvenAppBridge: async () => h.bridge }));
vi.mock("./ui.ts", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  mountUi: () => {},
  onSettingsChange: (fn: (p: unknown) => void) => void (h.settingsChange = fn),
  onMicSource: (fn: (src: "glasses" | "phone") => void) => void (h.micSource = fn),
  render: (v: Record<string, unknown>) => void (h.view = v),
}));
// 그림 띠: 노드엔 캔버스가 없어 PNG 대신 이름표 글자(열쇠 그대로 「sun@123|umbrella@200」, 지우기 "blank")
vi.mock("./icon-png.ts", () => ({
  drawIconBand: async (key: string) => new TextEncoder().encode(key || "blank"),
}));
vi.mock("./link.ts", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  MomoLink: class {
    rttMs: number | null = 40;
    lastPongAt: number | null = null;
    bufferedMs = 0;
    droppedMs = 0;
    skippedMs = 0;
    pcm = 0;
    sent: unknown[] = [];
    hooks: Record<string, (x: unknown, y?: unknown) => void>;
    constructor(_u: string, _d: string, _t: string | null, hooks: Record<string, (x: unknown, y?: unknown) => void>) {
      this.hooks = hooks;
      h.link = this;
    }
    start() {}
    stop() {}
    ping() {
      this.lastPongAt = Date.now();
    }
    nudge() {}
    sendJson(m: unknown) {
      this.sent.push(m);
    }
    pushPcm() {
      this.pcm++;
    }
  },
}));

const START = Date.parse("2026-10-26T00:00:30Z");
const PCM = new Uint8Array(3200);
/** 위쪽 줄의 날짜·시간(0.3.10~ 앞에 날씨 아이콘 자리 띄어쓰기가 올 수 있다) */
const DATE = /[日月火水木金土] \d{1,2}\/\d{1,2} \d\d:\d\d/;

beforeEach(() => {
  vi.useFakeTimers({ now: START });
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubGlobal("document", { addEventListener: () => {}, visibilityState: "visible" });
  // SDK 가 읽어 들일 때 window 의 타이머를 bind 한다(브리지는 흉내라 쓰이지 않음)
  vi.stubGlobal("window", { addEventListener: () => {}, setTimeout, setInterval, clearTimeout, clearInterval });
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** 플러그인을 처음부터 띄운다 */
async function boot(setup?: (b: FakeBridge) => void) {
  vi.resetModules();
  const b = new FakeBridge();
  setup?.(b);
  h.bridge = b;
  // 읽어 들이는 동안(처음 화면 만들기)은 가짜 시간을 기다리지 않고 바로 답한다 — 읽기가 실제 시간이 걸려 가짜 시계를 흘릴 수 없다
  b.instant = true;
  await import("./main.ts");
  b.instant = false;
  await vi.advanceTimersByTimeAsync(0);
  return b;
}

/** ms 동안 시간을 흘리며 0.1초마다 글라스 소리 한 조각 */
async function run(b: FakeBridge, ms: number, pcm = true) {
  for (let t = 0; t < ms; t += 100) {
    if (pcm) b.event({ audioEvent: { audioPcm: PCM } });
    await vi.advanceTimersByTimeAsync(100);
  }
}

const iso = (ms: number) => new Date(ms).toISOString();
const caption = (id: number, text: string, final: boolean, lang?: string, speaker = "1", stream = 1) =>
  h.link.hooks.caption!({ id, at: iso(Date.now()), text, final, speaker, stream, ...(lang ? { lang } : {}) });
const device = (o: Record<string, unknown>) => h.bridge.status({ connectType: "connected", batteryLevel: 80, isWearing: true, isCharging: false, isInCase: false, ...o });
const click = () => h.bridge.event({ sysEvent: {} });
/** 시험 기본 배터리 80% 의 오른쪽 그림(10% 마다 한 칸 — 8칸, 그림 칸 「battery」) */
const BATT80 = "battery-8@0";
/** 글라스에 보이는 글(빈칸만 있는 글은 뺌). 배터리 숫자 칸(0.3.9 「batt」)은 따로 — battText */
function visible(b: FakeBridge): Record<string, string> {
  return Object.fromEntries(Object.entries(b.screen().text).filter(([n, v]) => n !== "batt" && v.trim() !== ""));
}
/** 배터리 숫자 칸 글(비었으면 undefined) */
const battText = (b: FakeBridge) => b.screen().text.batt?.trim() || undefined;

/**
 * 받은 HUD 로 셈한 위쪽 줄(topBar)과 그림 칸에 있어야 할 그림 — 마지막으로 보낸 날짜 있는 위쪽 줄 글의 날짜·시간과 오른쪽 배터리 자리만큼 좁힌 폭으로 다시 셈.
 * icon: 시간 뒤 날씨(「sun@x」, 없으면 "blank"), rain: 기온 뒤 우산(「umbrella@x」, 없으면 "blank") — 0.3.12
 */
function want(b: FakeBridge, hud: Parameters<typeof weatherNow>[0]) {
  const top = [...b.calls].reverse().find((c) => c.m === "text" && c.name === "top" && DATE.test(c.v))!.v;
  const bar = topBar(top.match(DATE)![0], weatherNow(hud), rainSoon(hud, new Date()), boxWidth(BOXES.top) - BATT_ROOM);
  return {
    text: bar.text,
    icon: bar.icon && bar.iconAt !== null ? `${bar.icon}@${bar.iconAt}` : "blank",
    rain: bar.rainAt !== null ? `umbrella@${bar.rainAt}` : "blank",
    /** 날씨·우산 한 그림 칸(0.4.5~)에 보낼 열쇠 */
    key: bandKey(topBandItems(bar)) || "blank",
  };
}
/**
 * 지금 그림 칸을 0.4.4 까지 모양으로: 날씨·우산 한 칸(icon, 0.4.5~)을 날씨(icon — WX_BAND 안 자리)·우산(rain — RAIN_BAND 안 자리)으로 나눠 본다.
 * 칸이 아직 안 그려졌으면 둘 다 "empty", 지웠거나 없으면 "blank".
 */
function img(b: FakeBridge): Record<string, string> {
  const im = b.screen().image;
  const v = im.icon ?? "empty";
  const none = v === "empty" ? "empty" : "blank";
  const parts = v === "empty" || v === "blank" ? [] : v.split("|");
  const wx = parts.find((p) => !p.startsWith("umbrella@"));
  const um = parts.find((p) => p.startsWith("umbrella@"));
  return { icon: wx ?? none, rain: um ? `umbrella@${Number(um.split("@")[1]) - (RAIN_BAND.x - TOP_BAND.x)}` : none, battery: im.battery!, momo: im.momo!, speakers: im.speakers! };
}
/** 지금 위쪽 줄 날짜로 셈한 날씨 아이콘 자리(날짜 폭으로만 정해진다 — 기온·비와 무관) */
const wxAt = (b: FakeBridge) => want(b, { weather: { temp: 18, icon: "sun" } } as never).icon.split("@")[1];

/** 띄우고 OTTO에 붙기(마이크 켬) — 옛 core 처럼 배치·날씨도 보내 온다(0.2.0 은 안 쓴다) */
async function ready(rain: unknown = null) {
  const b = await boot();
  await run(b, 1000);
  h.link.hooks.state!({ kind: "ready" });
  h.link.hooks.layout?.({ captions: { lines: 3 } });
  h.link.hooks.hud!({ weather: { temp: 18 }, next: null, approvals: 0, rain });
  device({});
  await run(b, 2000);
  // 처음 붙으면 10초 인사(위쪽 줄·「OTTO 연결됨」) — 시험은 그 뒤 빈 화면에서 시작
  await run(b, 9000);
  return b;
}

describe("처음 붙으면 잠깐 보인다(0.2.3~)", { timeout: 60_000 }, () => {
  it("앱을 켜고 처음 붙으면 위쪽 줄 + 「OTTO 연결됨」 10초, 끊겼다 다시 붙을 땐 안 보인다", async () => {
    const b = await boot();
    await run(b, 1000);
    h.link.hooks.state!({ kind: "ready" });
    device({});
    await run(b, 1000);
    const v = visible(b);
    expect(v.top).toMatch(DATE);
    expect(v.mid).toBe("OTTO 연결됨");
    await run(b, 8000);
    expect(Object.keys(visible(b)).sort()).toEqual(["mid", "top"]);
    await run(b, 1500);
    expect(visible(b)).toEqual({});
    h.link.hooks.state!({ kind: "down", reason: "시험" });
    await run(b, 1000);
    h.link.hooks.state!({ kind: "ready" });
    await run(b, 1000);
    expect(visible(b)).toEqual({});
  });

  it("붙자마자 온 설정 초(screen)로 인사 시간도 맞춘다", async () => {
    const b = await boot();
    await run(b, 1000);
    h.link.hooks.state!({ kind: "ready" });
    h.link.hooks.screen!(5);
    device({});
    await run(b, 4000);
    expect(visible(b).mid).toBe("OTTO 연결됨");
    await run(b, 1500);
    expect(visible(b)).toEqual({});
  });
});

describe("다른 기기로 넘어감(12-07 — 소리를 보내는 기기는 한 번에 하나, core 4004)", { timeout: 60_000 }, () => {
  it("가운데 칸에 「폰 마이크로 넘어갔어요 / OTTO 앱을 다시 열면 가져와요」, 안경 마이크를 끄고 앞으로 나와도·늦게 온 소리에도 다시 켜지 않는다", async () => {
    const b = await boot();
    await run(b, 1000);
    h.link.hooks.state!({ kind: "ready" });
    device({});
    await run(b, 12_000);
    expect(visible(b)).toEqual({});
    const pcm = h.link.pcm;
    h.link.hooks.state!({ kind: "replaced", by: "phone" });
    await run(b, 1000);
    expect(visible(b).mid).toBe("폰 마이크로 넘어갔어요\nOTTO 앱을 다시 열면 가져와요");
    expect(b.audio.at(-1)).toBe(false);
    // 늦게 온 소리는 버리고, 15·45초 소리 없음에도 마이크를 다시 켜지 않는다
    expect(h.link.pcm).toBe(pcm);
    const n = b.audio.length;
    await run(b, 60_000, false);
    expect(b.audio.length).toBe(n);
    expect(visible(b).mid).toBe("폰 마이크로 넘어갔어요\nOTTO 앱을 다시 열면 가져와요");
  });
});

describe("폰 위치(0.2.4~)", { timeout: 60_000 }, () => {
  it("붙으면 한 번 묻고(연속 받기는 안 켬 — 0.2.6), 받은 점은 locs 로 보내고, 끊긴 동안 모은 점은 다시 붙으면 한 번에", async () => {
    const b = await boot();
    b.fix = { latitude: 37.5, longitude: 127.03, accuracy: 15, timestamp: Date.now() };
    h.link.hooks.state!({ kind: "ready" });
    await run(b, 1000);
    expect(b.locStarts).toEqual([]);
    const locMsgs = () => h.link.sent.filter((m) => (m as { t?: string }).t === "locs") as { points: { lat: number; at: number }[] }[];
    expect(locMsgs()).toEqual([{ t: "locs", points: [expect.objectContaining({ lat: 37.5, lon: 127.03, acc: 15 })] }]);
    h.link.hooks.state!({ kind: "down", reason: "시험" });
    b.location({ latitude: 37.51, longitude: 127.03, timestamp: Date.now() });
    b.location({ latitude: 37.52, longitude: 127.03, timestamp: Date.now() + 1 });
    await run(b, 1000);
    expect(locMsgs()).toHaveLength(1);
    b.fix = null;
    h.link.hooks.state!({ kind: "ready" });
    await run(b, 1000);
    expect(locMsgs().at(-1)!.points.map((p) => p.lat)).toEqual([37.51, 37.52]);
    expect(b.locStarts).toEqual([]);
  });
});

describe("위쪽 줄 늘 켜 두기(0.2.5~)", { timeout: 60_000 }, () => {
  it("core 가 always 를 보내면 위쪽 줄이 계속 보이고, 한 번 누름에도 마이크는 그대로(0.3.0). 끄면 다시 빈다", async () => {
    const b = await ready();
    expect(visible(b)).toEqual({});
    h.link.hooks.screen!(10, true);
    await run(b, 1000);
    expect(visible(b).top).toMatch(DATE);
    await run(b, 30_000);
    expect(visible(b).top).toMatch(DATE);
    click();
    await run(b, 1000);
    expect(b.audio).not.toContain(false);
    h.link.hooks.screen!(10, false);
    await run(b, 12_000);
    expect(visible(b).top).toBeUndefined();
  });

  it("지금 상황(0.3.7, 0.4.8~ 자막과 함께, 0.5.2~ 따로 칸): 위쪽 줄이 켜졌을 때만 맨 아래 상태 줄에, 자막이 와도 그대로, 20분 지나거나 빈 글이 오면 지운다", async () => {
    const b = await ready();
    h.link.hooks.situation!("역삼동 카페 · 동료와 이야기 중");
    await run(b, 500);
    // 꺼진 화면엔 안 보인다
    expect(visible(b)).toEqual({});
    click();
    await run(b, 500);
    expect(visible(b).status).toBe("역삼동 카페 · 동료와 이야기 중");
    expect(visible(b).caps).toBeUndefined();
    caption(1, "안녕하세요", true);
    await run(b, 500);
    // 자막이 나와도 맨 아래 상태 줄은 그대로(0.4.8 — 11-06 사용자), 자막은 자막 칸에
    expect(visible(b).status).toBe("역삼동 카페 · 동료와 이야기 중");
    expect(visible(b).caps).toBe("안녕하세요");
    // 자막이 사라지면(10초) 위쪽 줄도 같이 꺼져 있다 — 늘 켜 두기면 다시 지금 상황
    h.link.hooks.screen!(10, true);
    await run(b, 11_000);
    expect(visible(b).status).toBe("역삼동 카페 · 동료와 이야기 중");
    h.link.hooks.situation!("");
    await run(b, 500);
    expect(visible(b).status).toBeUndefined();
    h.link.hooks.situation!("집 · 저녁");
    await run(b, 500);
    expect(visible(b).status).toBe("집 · 저녁");
    await run(b, 20 * 60_000);
    expect(visible(b).caps).toBeUndefined();
  });

  it("10초마다 보내는 상태에 위치 받기 상태(loc)가 실린다", async () => {
    const b = await boot();
    b.fix = { latitude: 37.5, longitude: 127.03, timestamp: Date.now() };
    h.link.hooks.state!({ kind: "ready" });
    await run(b, 11_000);
    const stat = h.link.sent.filter((m) => (m as { t?: string }).t === "stat").at(-1) as { loc: Record<string, unknown> };
    expect(stat.loc).toMatchObject({ start: "none", fixes: 1, empty: 0, sent: 1, buffered: 0, err: null });
    expect(typeof stat.loc.lastFixAt).toBe("number");
  });

  it("상태에 SDK 에서 받은 소리(켠 뒤 누적 ms·조각 수)가 실린다 — OTTO가 받은 소리와 견줘 끊김 자리를 가린다(2026-10-29)", async () => {
    const b = await boot();
    h.link.hooks.state!({ kind: "ready" });
    await run(b, 3000); // 0.1초 조각 30개
    await run(b, 8000, false); // 소리 없이 — 10초 보고까지
    const stat = h.link.sent.filter((m) => (m as { t?: string }).t === "stat").at(-1) as Record<string, unknown>;
    expect(stat).toMatchObject({ audioMs: 3000, frames: 30 });
  });
});

describe("K1 기본 화면은 비어 있다", { timeout: 60_000 }, () => {
  it("연결되고 아무 일 없으면 글 칸이 모두 빈 글, 그림 칸 4개(날씨·배터리·우산·OTTO — 0.3.13)는 까맘, 조용한 동안 그림 호출 0", async () => {
    const b = await ready();
    await run(b, 5000);
    expect(visible(b)).toEqual({});
    expect(battText(b)).toBeUndefined();
    const create = b.calls.find((c) => c.m === "create")!;
    expect(create.images).toBe(4);
    expect(create.page!.images).toEqual(["icon", "battery", "speakers", "momo"]);
    expect(create.page!.text.map(([n]) => n)).toEqual(["top", "mid", "caps", "batt", "status"]);
    // 처음 인사(위쪽 줄 10초)에 날씨 아이콘을 띄웠다가 꺼질 때 지웠다. 비 소식이 없으니 번갈지 않는다(우산 없음)
    expect(b.calls.filter((c) => c.m === "image").map((c) => `${c.name}:${c.v}`)).toEqual([`icon:${want(b, { weather: { temp: 18 } as never }).key}`, `battery:${BATT80}`, "icon:blank", "battery:blank"]);
    expect(img(b)).toEqual({ icon: "blank", battery: "blank", rain: "blank", momo: "empty", speakers: "empty" });
    // 조용한 동안은 글라스로 아무것도 안 보낸다(시계 분이 바뀌어도)
    const n = b.calls.length;
    await run(b, 3 * 60_000);
    expect(b.calls.slice(n)).toEqual([]);
  });
});

describe("K2 누르면 위쪽 줄 10초(설정으로 바꿈)", { timeout: 60_000 }, () => {
  it("빈 화면 한 번 누름 → 왼쪽 날짜·시간, 오른쪽 글라스 배터리(0.3.8~), 마이크는 그대로, 10초 뒤 다시 빈다", async () => {
    const b = await ready();
    const audio = b.audio.length;
    click();
    await run(b, 1000);
    const v = visible(b);
    expect(Object.keys(v)).toEqual(["top"]);
    expect(v.top).toMatch(DATE);
    expect(battText(b)).toBe("80%");
    expect(v.top).not.toMatch(/●|%/);
    expect(b.audio.length).toBe(audio);
    await run(b, 4500);
    expect(Object.keys(visible(b))).toEqual(["top"]);
    expect(battText(b)).toBe("80%");
    await run(b, 5000);
    expect(visible(b)).toEqual({});
    expect(b.audio.length).toBe(audio);
  });

  it("core 가 screen 으로 초를 보내면 그만큼(20초), 이상한 값이면 기본 10초", async () => {
    const b = await ready();
    h.link.hooks.screen!(20);
    click();
    await run(b, 15_000);
    expect(Object.keys(visible(b))).toEqual(["top"]);
    await run(b, 6000);
    expect(visible(b)).toEqual({});
    h.link.hooks.screen!("x");
    click();
    await run(b, 9000);
    expect(Object.keys(visible(b))).toEqual(["top"]);
    await run(b, 1500);
    expect(visible(b)).toEqual({});
  });

  it("위쪽 줄이 보이는 동안 다시 눌러도 마이크는 그대로 — 위쪽 줄만 다시 10초(0.3.0, 멈춤 없앰)", async () => {
    const b = await ready();
    click();
    await run(b, 5000);
    click();
    await run(b, 6000);
    expect(b.audio).not.toContain(false);
    expect(Object.keys(visible(b))).toEqual(["top"]);
    await run(b, 4500);
    expect(visible(b)).toEqual({});
    expect(b.audio).not.toContain(false);
  });

  it("비 소식이 있으면 위쪽 줄 한 줄에 날씨 아이콘·날짜·기온·우산 + 언제부터(0.3.10 — 번갈지 않음), 오른쪽은 배터리만", async () => {
    const start = new Date(START + 26 * 3600_000);
    start.setMinutes(0, 0, 0);
    const b = await ready({ start: start.toISOString(), end: new Date(start.getTime() + 3 * 3600_000).toISOString(), max: 70 });
    click();
    await run(b, 3000);
    expect(visible(b).top).toMatch(/ 18°C {2,}\S*/);
    expect(visible(b).top).toMatch(/ (오늘|내일) \d+(~\d+시|시부터)$/);
    expect(visible(b).top).not.toMatch(/[晴曇霧雨雪雷]/);
    expect(img(b).icon).toBe(`cloud@${wxAt(b)}`);
    expect(img(b).rain).toMatch(/^umbrella@\d+$/);
    expect(battText(b)).toBe("80%");
  });
});

describe("위쪽 줄 그림(0.3.12 — 시간 뒤 날씨·기온 뒤 우산·오른쪽 배터리, 번갈기 없음)", { timeout: 60_000 }, () => {
  const sun = { temp: 18, icon: "sun", lo: 12, hi: 21 };
  /** 이름 칸 그림 호출 */
  const images = (b: FakeBridge, from = 0, name = "icon") => b.calls.slice(from).filter((c) => c.m === "image" && c.name === name).map((c) => c.v);
  const allImages = (b: FakeBridge, from = 0) => b.calls.slice(from).filter((c) => c.m === "image").map((c) => `${c.name}:${c.v}`);
  const tops = (b: FakeBridge, from = 0) => b.calls.slice(from).filter((c) => c.m === "text" && c.name === "top");
  const HANJA = /[晴曇霧雨雪雷]/;
  /** 지금(가짜 시계) 뒤 h 시간 정각에 시작해 n 시간 */
  const spell = (h: number, n: number, snow = false) => {
    const s0 = new Date(Date.now() + h * 3600_000);
    s0.setMinutes(0, 0, 0);
    return { start: s0.toISOString(), end: new Date(s0.getTime() + n * 3600_000).toISOString(), max: 70, ...(snow ? { snow } : {}) };
  };
  const RAIN_TXT = /(오늘|내일) \d+(~\d+시|시부터)|지금~/;

  it("누르면 시간 뒤에 날씨 아이콘, 「12/18/21°C」 — 비 소식이 없으면 우산 없음, 꺼지면 까만 그림으로 지운다(날씨·배터리 2장 + 지우기 2장)", async () => {
    const b = await ready();
    h.link.hooks.hud!({ weather: sun });
    await run(b, 1000);
    const n = b.calls.length;
    click();
    await run(b, 2000);
    const top = visible(b).top!;
    const w = want(b, { weather: sun });
    expect(top).toBe(w.text);
    expect(top).toContain("12/18/21°C");
    expect(top).not.toMatch(HANJA);
    expect(img(b)).toEqual({ icon: `sun@${wxAt(b)}`, battery: BATT80, rain: "blank", momo: "empty", speakers: "empty" });
    await run(b, 7500);
    expect(new Set(tops(b, n).map((c) => c.v))).toEqual(new Set([w.text]));
    await run(b, 2500);
    expect(visible(b)).toEqual({});
    expect(img(b)).toEqual({ icon: "blank", battery: "blank", rain: "blank", momo: "empty", speakers: "empty" });
    expect(allImages(b, n)).toEqual([`icon:sun@${wxAt(b)}`, `battery:${BATT80}`, "icon:blank", "battery:blank"]);
    // 꺼진 동안은 시간이 가도 그림 호출 없음
    await run(b, 2 * 60_000);
    expect(allImages(b, n)).toHaveLength(4);
  });

  it("비 소식이 있으면 우산도 같이 — 위쪽 줄 글은 켜진 동안 한 번만, 그림은 날씨+우산 한 장(0.4.5~)·배터리 한 장, 꺼지면 둘 다 지움", async () => {
    const hud = { weather: sun, rain: spell(26, 3) };
    const b = await ready();
    h.link.hooks.hud!(hud);
    await run(b, 1000);
    const n = b.calls.length;
    click();
    await run(b, 9000);
    const w = want(b, hud);
    expect(w.rain).toMatch(/^umbrella@\d+$/);
    expect(visible(b).top).toBe(w.text);
    expect(w.text).toMatch(RAIN_TXT);
    expect(w.text).toContain("12/18/21°C");
    expect(new Set(tops(b, n).map((c) => c.v))).toEqual(new Set([w.text]));
    expect(img(b)).toEqual({ icon: `sun@${wxAt(b)}`, battery: BATT80, rain: w.rain, momo: "empty", speakers: "empty" });
    await run(b, 3000);
    expect(visible(b)).toEqual({});
    expect(allImages(b, n)).toEqual([`icon:${w.key}`, `battery:${BATT80}`, "icon:blank", "battery:blank"]);
    expect(b.maxSame.image).toBe(1);
    expect(b.maxSame.text).toBe(1);
  });

  it("늘 켜 두기면 분이 바뀌어도 그림을 다시 보내지 않는다(우산 자리도 그대로)", async () => {
    const b = await ready();
    h.link.hooks.hud!({ weather: sun, rain: spell(26, 3) });
    h.link.hooks.screen!(10, true);
    await run(b, 3000);
    const n = b.calls.filter((c) => c.m === "image").length;
    await run(b, 3 * 60_000);
    expect(b.calls.filter((c) => c.m === "image").length).toBe(n);
    expect(img(b).rain).toBe(want(b, { weather: sun, rain: spell(26, 3) }).rain);
  });

  it("오늘·내일 비·눈이면 우산(눈도 우산), 지금 비 오는 중이면 날씨 아이콘이 비 + 「지금~」, 모레 비·지난 비는 우산 없음", async () => {
    const b = await ready();
    h.link.hooks.screen!(10, true);
    const at = async (hud: Record<string, unknown>) => {
      h.link.hooks.hud!(hud);
      await run(b, 3000);
      return { top: visible(b).top!, icon: img(b).icon, rain: img(b).rain };
    };
    let r = await at({ weather: sun, rain: spell(26, 3) });
    expect(r.top).toMatch(/내일 \d+~\d+시$/);
    expect(r.icon).toBe(`sun@${wxAt(b)}`);
    expect(r.rain).toMatch(/^umbrella@/);
    r = await at({ weather: { ...sun, icon: "snow" }, rain: spell(26, 3, true) });
    expect(r.icon).toBe(`snow@${wxAt(b)}`);
    expect(r.rain).toMatch(/^umbrella@/);
    r = await at({ weather: { ...sun, icon: "rain" }, rain: spell(-1, 4) });
    expect(r.top).toMatch(/지금~\d+시$/);
    expect(r.icon).toBe(`rain@${wxAt(b)}`);
    expect(r.rain).toMatch(/^umbrella@/);
    r = await at({ weather: sun, rain: spell(50, 3) });
    expect(r.top).not.toMatch(RAIN_TXT);
    expect(r.rain).toBe("blank");
    expect(b.maxSame.image).toBe(1);
  });

  it("미세먼지(dust)를 받아도 무시 — 마스크·「나쁨」 없음, 그림 호출도 없음", async () => {
    const b = await ready();
    h.link.hooks.hud!({ weather: sun });
    h.link.hooks.screen!(10, true);
    await run(b, 3000);
    const n = b.calls.filter((c) => c.m === "image").length;
    h.link.hooks.hud!({ weather: sun, dust: { grade: "verybad", kind: "pm25" } });
    await run(b, 2000);
    expect(visible(b).top).not.toMatch(/나쁨|마스크/);
    expect(b.calls.filter((c) => c.m === "image").length).toBe(n);
  });

  it("날씨가 바뀌면 날씨 그림을 다시(8가지, 자리는 날짜로만 정해져 그대로 — 우산은 같은 칸이라 같은 자리로 함께), 기온 폭이 바뀌면 우산 자리만 옮겨서", async () => {
    const b = await ready();
    h.link.hooks.hud!({ weather: sun, rain: spell(26, 3) });
    h.link.hooks.screen!(10, true);
    await run(b, 3000);
    const rain0 = img(b).rain!;
    const warm = { ...sun, temp: 8, lo: 2, hi: 9 };
    h.link.hooks.hud!({ weather: warm, rain: spell(26, 3) });
    await run(b, 2000);
    const rain1 = img(b).rain!;
    expect(Number(rain1.split("@")[1])).toBeLessThan(Number(rain0.split("@")[1]));
    expect(rain1).toBe(want(b, { weather: warm, rain: spell(26, 3) }).rain);
    for (const icon of ["partly", "cloud", "fog", "drizzle", "rain", "snow", "storm"]) {
      h.link.hooks.hud!({ weather: { ...warm, icon }, rain: spell(26, 3) });
      await run(b, 2000);
      expect(img(b).icon).toBe(`${icon === "drizzle" ? "rain" : icon}@${wxAt(b)}`);
      expect(img(b).rain).toBe(rain1);
      expect(visible(b).top).not.toMatch(HANJA);
    }
    expect(b.maxSame.image).toBe(1);
  });

  it("보내는 사이 여러 번 바뀌면 끝난 뒤 마지막 것만, 글 호출·그림 호출은 각각 하나씩", async () => {
    const b = await ready();
    h.link.hooks.hud!({ weather: sun });
    h.link.hooks.screen!(10, true);
    await run(b, 3000);
    const n = images(b).length;
    h.link.hooks.hud!({ weather: { ...sun, icon: "fog" } });
    await vi.advanceTimersByTimeAsync(50);
    h.link.hooks.hud!({ weather: { ...sun, icon: "storm" } });
    await vi.advanceTimersByTimeAsync(50);
    const last = { weather: { ...sun, icon: "cloud" } };
    h.link.hooks.hud!(last);
    await run(b, 3000);
    expect(images(b).slice(n)).toEqual([`fog@${wxAt(b)}`, `cloud@${wxAt(b)}`]);
    expect(img(b)).toEqual({ icon: `cloud@${wxAt(b)}`, battery: BATT80, rain: "blank", momo: "empty", speakers: "empty" });
    expect(b.maxSame.image).toBe(1);
    expect(b.maxSame.text).toBe(1);
  });

  it("글라스가 다시 붙어 화면을 다시 짜면 그림 칸이 비므로, 위쪽 줄이 보이는 중이면 그림을 다시 보낸다", async () => {
    const b = await ready();
    const hud = { weather: sun, rain: spell(26, 3) };
    h.link.hooks.hud!(hud);
    h.link.hooks.screen!(10, true);
    await run(b, 3000);
    device({ connectType: "disconnected" });
    await run(b, 1000, false);
    device({});
    await run(b, 4000);
    const rebuild = b.calls.findIndex((c) => c.m === "rebuild");
    expect(rebuild).toBeGreaterThan(0);
    expect(b.calls[rebuild]!.page!.images).toEqual(["icon", "battery", "speakers", "momo"]);
    const w = want(b, hud);
    expect(allImages(b, rebuild)).toEqual([`icon:${w.key}`, `battery:${BATT80}`]);
    expect(img(b)).toEqual({ icon: `sun@${wxAt(b)}`, battery: BATT80, rain: w.rain, momo: "empty", speakers: "empty" });
    expect(b.pageOverlaps).toBe(0);
  });

  it("날씨를 아직 못 받았으면 날씨·우산 그림 없음", async () => {
    const b = await boot();
    await run(b, 1000);
    h.link.hooks.state!({ kind: "ready" });
    device({});
    await run(b, 3000);
    expect(visible(b).top).toMatch(DATE);
    expect(images(b)).toEqual([]);
  });
});

describe("K4 안경엔 연결 표시 없음, 오른쪽 위는 글라스 배터리(0.3.8~, 2026-10-30 사용자 「연결 표시 없애고 배터리 표시 넣어줘」)", { timeout: 60_000 }, () => {
  it("OTTO 연결이 끊기거나 느리거나 글라스 소리가 끊겨도 빈 화면은 빈 채", async () => {
    const b = await ready();
    h.link.hooks.state!({ kind: "down", reason: "시험" });
    await run(b, 1000);
    expect(visible(b)).toEqual({});
    h.link.hooks.state!({ kind: "ready" });
    h.link.rttMs = 1300;
    await run(b, 10_100);
    expect(visible(b)).toEqual({});
    h.link.rttMs = 40;
    await run(b, 10_000, false);
    expect(visible(b)).toEqual({});
  });

  it("누르면 숫자 + 배터리 그림(10% 마다 한 칸, 칸이 바뀔 때만 그림), 꺼지면 그림을 지운다. 충전 표시는 없고, 글라스가 끊겼거나 값이 0(SDK 가 모를 때 채우는 값)이면 둘 다 안 보인다", async () => {
    const b = await ready();
    const batt = (from = 0) => b.calls.slice(from).filter((c) => c.m === "image" && c.name === "battery").map((c) => c.v);
    device({ batteryLevel: 57 });
    click();
    await run(b, 1000);
    expect(battText(b)).toBe("57%");
    await run(b, 1000); // 그림은 하나씩 — 가운데 날씨 그림 다음
    expect(b.screen().image.battery).toBe("battery-6@0");
    // 58% 는 같은 칸 — 그림은 안 보내고 숫자만, 충전 중이어도 「↑」 없음
    let n = b.calls.length;
    device({ batteryLevel: 58, isCharging: true });
    await run(b, 1000);
    expect(battText(b)).toBe("58%");
    expect(batt(n)).toEqual([]);
    device({ batteryLevel: 100 });
    await run(b, 1000);
    expect(battText(b)).toBe("100%");
    expect(b.screen().image.battery).toBe("battery-10@0");
    n = b.calls.length;
    device({ batteryLevel: 0 });
    await run(b, 1000);
    expect(battText(b)).toBeUndefined();
    expect(batt(n)).toEqual(["blank"]);
    device({ connectType: "disconnected", batteryLevel: 40 });
    await run(b, 1000);
    expect(battText(b)).toBeUndefined();
    expect(b.screen().image.battery).toBe("blank");
    // 다시 붙으면(화면을 다시 짠다) 그림도 다시, 위쪽 줄이 꺼지면 그림도 지운다
    device({ batteryLevel: 33 });
    click();
    await run(b, 3000);
    expect(b.screen().image.battery).toBe("battery-3@0");
    await run(b, 8000);
    expect(visible(b)).toEqual({});
    expect(battText(b)).toBeUndefined();
    await run(b, 1000);
    expect(b.screen().image.battery).toBe("blank");
    expect(b.maxSame.image).toBe(1);
  });
});

describe("자막 칸(0.2.8 — 0.1.26 처럼 모든 말을 아래 3줄에)", { timeout: 60_000 }, () => {
  it("한국어 자막이 아래 칸에(말하는 중 → 확정), 위쪽 줄 함께, 마지막 자막 뒤 10초에 비워진다", async () => {
    const b = await ready();
    caption(1, "안녕하세요 오늘", false);
    await run(b, 500);
    let v = visible(b);
    expect(v.caps).toBe("안녕하세요 오늘");
    expect(v.top).toMatch(DATE);
    expect(v.mid).toBeUndefined();
    caption(1, "안녕하세요 오늘 회의는 세 시예요.", true, "ko");
    await run(b, 500);
    expect(visible(b).caps).toBe("안녕하세요 오늘 회의는 세 시예요.");
    await run(b, 9200);
    expect(visible(b).caps).toBe("안녕하세요 오늘 회의는 세 시예요.");
    await run(b, 800);
    expect(visible(b)).toEqual({});
  });

  it("늘 켜 두기면 자막이 사라져도 위쪽 줄은 남는다", async () => {
    const b = await ready();
    h.link.hooks.screen!(10, true);
    caption(1, "점심 뭐 먹을까", true, "ko");
    await run(b, 500);
    expect(Object.keys(visible(b)).sort()).toEqual(["caps", "top"]);
    await run(b, 10_000);
    expect(Object.keys(visible(b))).toEqual(["top"]);
  });

  it("영어 자막도 원문 그대로, 한국어와 섞여도 한 칸에(번역 칸 없음)", async () => {
    const b = await ready();
    caption(1, "Where is the station?", true, "en");
    caption(2, "저기 오른쪽이에요", true, "ko");
    await run(b, 500);
    const v = visible(b);
    expect(v.caps).toBe("Where is the station? 저기 오른쪽이에요");
    expect(Object.keys(v).sort()).toEqual(["caps", "top"]);
  });

  it("화자나 연결이 바뀌면 줄을 바꾼다", async () => {
    const b = await ready();
    caption(1, "어디 가요?", true, "ko", "1");
    caption(2, "지금요?", true, "ko", "1");
    caption(3, "회사요.", true, "ko", "2");
    caption(4, "네.", false, undefined, "2", 2);
    await run(b, 500);
    expect(visible(b).caps).toBe("어디 가요? 지금요?\n회사요.\n네.");
    // 줄마다 화자 그림(0.4.5~ — 자막 칸 왼쪽 그림 칸 한 장, 줄 높이 27px 가운데). 그림은 한 장 0.5초(가짜)라 위쪽 줄·배터리 그림 뒤에 — 글보다 늦게 맞는다
    await run(b, 2500);
    expect(b.screen().image.speakers).toBe("speaker-0@0@1|speaker-1@0@28|speaker-1@0@55");
    await run(b, 10_000);
    expect(visible(b).caps).toBeUndefined();
    expect(b.screen().image.speakers).toBe("blank");
    expect(b.maxSame.image).toBe(1);
  });

  it("넘치면 앞 줄을 버려 마지막 3줄만(최신 글이 보인다 — 0.4.5~ 줄을 직접 나눠 「…」 없음), 화자 그림도 그 3줄", async () => {
    const b = await ready();
    for (let i = 1; i <= 8; i++) {
      caption(i, `${i}번째 말은 칸을 채울 만큼 꽤 길게 이어지는 문장입니다`, true, "ko", String(i % 2));
      await run(b, 300);
    }
    await run(b, 500);
    const t = visible(b).caps!;
    expect(t.endsWith("8번째 말은 칸을 채울 만큼 꽤 길게 이어지는 문장입니다")).toBe(true);
    // 화자가 번갈아 바뀌어 한 말이 한 줄 — 3줄
    expect(t.split("\n")).toHaveLength(3);
    expect(t).not.toContain("5번째");
    // 화자 "0"(글자 합 → 9번째 그림)·"1"(첫 그림)이 번갈아 — 그림은 글보다 늦게 맞는다(가짜 그림 한 장 0.5초)
    await run(b, 1000);
    expect(b.screen().image.speakers).toBe("speaker-8@0@1|speaker-0@0@28|speaker-8@0@55");
  });
});

describe("지금 나오는 곡(0.4.6 — 오른쪽 아래, 노래가 나오면 화면을 켬)", { timeout: 60_000 }, () => {
  it("core 가 곡을 보내면 맨 아래 상태 줄 오른쪽에 「♪ 가수 - 제목」(위쪽 줄은 꺼진 채), 빈 글이 오면 지운다", async () => {
    const b = await ready();
    await run(b, 12_000);
    expect(visible(b)).toEqual({});
    h.link.hooks.song!("아이유 - 밤편지");
    await run(b, 1000);
    const v = visible(b);
    expect(Object.keys(v)).toEqual(["status"]);
    expect(v.status!.split("\n")).toHaveLength(1);
    expect(v.status!.trim()).toBe("♪ 아이유 - 밤편지");
    expect(v.status!.startsWith(" ")).toBe(true);
    // 시간이 가도 곡이 나오는 동안은 그대로
    await run(b, 60_000);
    expect(visible(b).status!.trim()).toBe("♪ 아이유 - 밤편지");
    h.link.hooks.song!("");
    await run(b, 1000);
    expect(visible(b)).toEqual({});
  });

  it("자막과 함께면 자막 3줄은 그대로·곡은 그 아래 상태 줄(0.4.8~), 다시 붙으면(연결이 바뀌면) 곡을 지운다", async () => {
    const b = await ready();
    h.link.hooks.song!("아이유 - 밤편지");
    caption(1, "첫 사람 말", true, "ko", "1");
    caption(2, "둘째 사람이 길게 이어서 말하는 문장은 한 줄을 거의 다 채울 만큼 길게 이어집니다 정말로", true, "ko", "2");
    await run(b, 1000);
    const ls = visible(b).caps!.split("\n");
    expect(ls).toHaveLength(3);
    expect(ls.join(" ")).toContain("정말로");
    expect(ls.join(" ")).not.toContain("♪");
    expect(visible(b).status!.trim()).toBe("♪ 아이유 - 밤편지");
    h.link.hooks.state!({ kind: "connecting" });
    h.link.hooks.state!({ kind: "ready" });
    await run(b, 1000);
    expect(visible(b).status ?? "").not.toContain("♪");
  });
});

describe("자막 칸 번역(0.3.6 — 외국어 말은 그 자리에 「» 번역」)", { timeout: 60_000 }, () => {
  const tr = (id: number, ko: string, stage: "partial" | "quick" | "polished") => h.link.hooks.translation!({ id, at: iso(Date.now()), ko, stage });

  it("번역이 오기 전엔 원문, 말하는 중 번역 → 확정 → 바로 번역 → 다듬은 번역 차례로 그 자리가 바뀐다", async () => {
    const b = await ready();
    caption(1, "어디 가요?", true, "ko", "1");
    caption(2, "Where is", false, undefined, "2");
    await run(b, 500);
    expect(visible(b).caps).toBe("어디 가요?\nWhere is");
    tr(2, "어디", "partial");
    await run(b, 500);
    expect(visible(b).caps).toBe("어디 가요?\n» 어디");
    caption(2, "Where is the station?", true, "en", "2");
    await run(b, 500);
    // 확정돼도 같은 번호라 받아 둔 번역이 이어진다
    expect(visible(b).caps).toBe("어디 가요?\n» 어디");
    tr(2, "역이 어디예요?", "quick");
    await run(b, 500);
    expect(visible(b).caps).toBe("어디 가요?\n» 역이 어디예요?");
    // 확정 뒤 늦게 온 말하는 중 번역은 버린다
    tr(2, "역", "partial");
    await run(b, 500);
    expect(visible(b).caps).toBe("어디 가요?\n» 역이 어디예요?");
    tr(2, "역은 어디인가요?", "polished");
    await run(b, 500);
    expect(visible(b).caps).toBe("어디 가요?\n» 역은 어디인가요?");
    caption(3, "저기 오른쪽이에요", true, "ko", "1");
    await run(b, 500);
    const v = visible(b);
    expect(v.caps).toBe("어디 가요?\n» 역은 어디인가요?\n저기 오른쪽이에요");
    // 번역은 자막 칸 안에서만 — 다른 칸(가운데)에 원문·번역이 따로 나오지 않는다
    expect(Object.keys(v).sort()).toEqual(["caps", "top"]);
  });

  it("한국어 말은 번역이 와도 그대로(core 가 한국어 속 영어 문장을 옮긴 것), 같은 화자의 외국어·한국어가 섞이면 번역만 ▷", async () => {
    const b = await ready();
    caption(1, "오늘 meeting room 은 어디야", true, "ko", "1");
    tr(1, "오늘 회의실은 어디야", "quick");
    caption(2, "Room three.", true, "en", "1");
    tr(2, "3번 방이요.", "quick");
    caption(3, "알았어", true, "ko", "1");
    await run(b, 500);
    expect(visible(b).caps).toBe("오늘 meeting room 은 어디야 » 3번 방이요. 알았어");
  });

  it("보이는 동안 온 번역은 그때부터 다시 10초, 자막이 사라진 뒤 온 번역은 화면을 다시 켜지 않는다", async () => {
    const b = await ready();
    caption(1, "Thank you very much", true, "en");
    await run(b, 6000);
    tr(1, "정말 고마워요", "polished");
    await run(b, 6000);
    expect(visible(b).caps).toBe("» 정말 고마워요");
    await run(b, 4500);
    expect(visible(b)).toEqual({});
    caption(2, "See you", true, "en");
    await run(b, 10_500);
    expect(visible(b)).toEqual({});
    tr(2, "또 봐요", "polished");
    await run(b, 500);
    expect(visible(b)).toEqual({});
  });

  it("다듬은 문단(revision)은 옛 번역을 이어 받고, 문단 번역이 오면 그것으로", async () => {
    const b = await ready();
    caption(1, "Hello.", true, "en", "1");
    tr(1, "안녕하세요.", "polished");
    caption(2, "Nice to meet you.", true, "en", "1");
    tr(2, "반가워요.", "quick");
    await run(b, 500);
    expect(visible(b).caps).toBe("» 안녕하세요. 반가워요.");
    h.link.hooks.revision!({ id: 50, ids: [1, 2], at: iso(Date.now()), text: "Hello, nice to meet you." });
    await run(b, 500);
    expect(visible(b).caps).toBe("» 안녕하세요. 반가워요.");
    tr(50, "안녕하세요, 만나서 반가워요.", "polished");
    await run(b, 500);
    expect(visible(b).caps).toBe("» 안녕하세요, 만나서 반가워요.");
  });

  it("폰 화면엔 원문 그대로에 외국어 말만 번역(ko)을 붙여 넘긴다", async () => {
    const b = await ready();
    caption(1, "Where is the station?", true, "en", "2");
    tr(1, "역이 어디예요?", "quick");
    caption(2, "저기요", true, "ko", "1");
    tr(2, "Over there", "quick");
    caption(3, "Thanks", false, undefined, "2");
    tr(3, "고마워요", "partial");
    await run(b, 500);
    const f = h.view.finals as { text: string; ko?: string }[];
    expect(f.map((c) => [c.text, c.ko])).toEqual([
      ["Where is the station?", "역이 어디예요?"],
      ["저기요", undefined],
    ]);
    expect(h.view.partial).toMatchObject({ text: "Thanks", ko: "고마워요" });
  });

  it("번역을 안 보내는 core(지금 운영)와 붙으면 0.3.5 그대로 — 외국어도 원문, 머리표 없음", async () => {
    const b = await ready();
    caption(1, "Thank you very much", true, "en");
    caption(2, "천만에요", true, "ko");
    await run(b, 500);
    const v = visible(b);
    expect(v.caps).toBe("Thank you very much 천만에요");
    expect(Object.values(v).join("\n")).not.toContain("▷");
    expect((h.view.finals as { ko?: string }[]).every((c) => c.ko === undefined)).toBe(true);
  });
});

describe("K7 힌트는 주제 / 빈 줄 / 내용", { timeout: 60_000 }, () => {
  it("showMs 동안 가운데에(위쪽 줄 함께), 눌러도 담기 없음(2026-10-28 없앰)", async () => {
    const b = await ready();
    h.link.hooks.hint!({ id: 5, scene: "curious", kind: "answer", title: "식물이 빛으로 양분을 만드는 일", due: null, time: null, showMs: 15_000 });
    await run(b, 500);
    const v = visible(b);
    expect(v.mid).toBe(`${iconSlot()}식물이 빛으로 양분을 만드는 일`);
    // 머리글 대신 OTTO 아이콘(0.3.13 — 2026-11-03 사용자)
    await run(b, 1000);
    expect(b.screen().image.momo).toBe("momo@0");
    expect(v.top).toMatch(DATE);
    await run(b, 13_000);
    expect(visible(b).mid).toBeDefined();
    await run(b, 1000);
    expect(visible(b)).toEqual({});

    h.link.hooks.hint!({ id: 6, scene: "commitment", kind: "task", title: "시안 보내기", due: "2026-10-29", time: null, showMs: 10_000 });
    await run(b, 500);
    expect(visible(b).mid).toBe(`${iconSlot()}시안 보내기 · 목 10/29까지`);
    const audio = b.audio.length;
    click();
    await run(b, 500);
    expect(h.link.sent.some((m) => (m as { t?: string }).t === "hint.accept")).toBe(false);
    expect(visible(b).mid).toBe(`${iconSlot()}시안 보내기 · 목 10/29까지`);
    expect(b.audio.length).toBe(audio);
  });

  it("회의처럼 자막이 쉬지 않고 바뀌고 블루투스가 느려도(글 한 번 400ms) 글 호출은 늘 하나만 떠 있고 줄이 쌓이지 않으며, 힌트는 바로 뜨고 닿으면 hint.glass 를 한 번 보낸다(0.3.11)", async () => {
    const b = await ready();
    b.delay.text = 400;
    const n = b.calls.length;
    // 30ms 마다 말하는 중 자막 6초
    let k = 0;
    const talk = setInterval(() => caption(100, `말하는 중 ${k++}`, false), 30);
    await run(b, 3000);
    const t0 = Date.now();
    // 우선 장면(궁금증 답)은 말하는 중에도 바로(보통 힌트는 말 틈까지 기다림 — 아래 시험)
    h.link.hooks.hint!({ id: 9, scene: "curious", kind: "answer", title: "견적 320만 원", due: null, time: null, showMs: 10_000 });
    await run(b, 1200);
    expect(visible(b).mid).toContain("견적 320만 원");
    const midAt = b.calls.slice(n).find((c) => c.m === "text" && c.name === "mid" && c.v.includes("견적"))!.at;
    // 떠 있던 글 하나(≤400ms) + 모으기 150ms 안에 힌트 칸부터
    expect(midAt - t0).toBeLessThan(600);
    await run(b, 1800);
    clearInterval(talk);
    await run(b, 1000);
    expect(b.maxSame.text).toBe(1);
    // 6초에 자막이 200번 바뀌었어도 글 호출은 그보다 훨씬 적다(바뀐 칸은 마지막 글만)
    const texts = b.calls.slice(n).filter((c) => c.m === "text").length;
    expect(texts).toBeLessThan(20);
    expect(visible(b).caps).toContain(`말하는 중 ${k - 1}`);
    expect(h.link.sent.filter((m) => (m as { t?: string }).t === "hint.glass")).toEqual([{ t: "hint.glass", id: 9, at: expect.any(Number) }]);
  });

  it("showMs 가 없으면(옛 core) 10초, 힌트와 자막이 함께 보인다(가운데·아래 칸)", async () => {
    const b = await ready();
    caption(1, "세 시에 회의 있어요", true, "ko");
    await run(b, 300);
    h.link.hooks.hint!({ id: 7, scene: "schedule", kind: "free", title: "월 10/26 15:00 · 비어 있음", due: "2026-10-26", time: "15:00" });
    await run(b, 500);
    let v = visible(b);
    // 자막이 있으면 힌트 바로 밑 줄에 구분선(0.3.11 — 힌트 칸 · 자막 칸 나누기, 0.5.2~ 칸 맨 아래 대신 바로 밑)
    expect(v.mid).toBe(`${iconSlot()}월 10/26 15:00 · 비어 있음\n${separatorLine()}`);
    expect(v.caps).toBe("세 시에 회의 있어요");
    expect(v.top).toMatch(DATE);
    // 자막이 먼저 사라지고(마지막 자막 뒤 10초 — 화면 고침·글 보내기에 0.3초쯤) 힌트는 남는다
    await run(b, 9600);
    v = visible(b);
    expect(v.caps).toBeUndefined();
    expect(v.mid).toBe(`${iconSlot()}월 10/26 15:00 · 비어 있음`);
    // 힌트 도중 말이 이어지면 힌트가 사라진 뒤에도 자막은 남는다
    caption(2, "그때 봐요", true, "ko");
    await run(b, 1500);
    v = visible(b);
    expect(v.mid).toBeUndefined();
    expect(v.caps).toBe("세 시에 회의 있어요 그때 봐요");
  });

  it("힌트 내용이 길면 가운데 3줄(OTTO 아이콘 자리만큼 들여 쓴 내용) 안에서 끝을 「…」, 4번째 줄은 자막 칸과의 구분선(0.3.13, 0.5.2~ 4줄 칸)", async () => {
    const b = await ready();
    caption(1, "광합성이 뭐였지", true, "ko");
    h.link.hooks.hint!({ id: 8, scene: "curious", kind: "answer", title: "식물이 빛 에너지를 써서 물과 이산화탄소로 포도당 같은 양분을 만들고 산소를 내보내는 일, 엽록체에서 일어나며 낮에 활발하고 밤에는 멈추는 과정으로, 지구의 대기 속 산소 대부분이 이 일에서 나온다고 알려져 있습니다. 식물·조류·일부 세균이 하는 일로 지구 생명의 바탕이 됩니다", due: null, time: null });
    await run(b, 500);
    const v = visible(b);
    const lines = v.mid!.split("\n");
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe(`${iconSlot()}${lines[0]!.trimStart()}`);
    expect(lines[0]!.trimStart()).toMatch(/^식물이 빛/);
    expect(lines.slice(0, 3).every((l) => l.startsWith(iconSlot()))).toBe(true);
    expect(lines[2]!.endsWith("…")).toBe(true);
    expect(lines[3]).toBe(separatorLine());
    expect(v.caps).toBe("광합성이 뭐였지");
  });

  it("지금 대화 요점(0.3.14): 대화 자막이 떠 있는 동안만 가운데 칸에 OTTO 아이콘 하나 + 요점 줄들(들여 씀), 힌트가 오면 힌트가 덮고, 자막이 사라지거나 눌러서 켠 화면엔 안 보이고, 빈 목록이 오면 지운다", async () => {
    const b = await ready();
    h.link.hooks.recap!(["견적 320만 원 합의", "다음 회의 화요일 3시"]);
    await run(b, 500);
    // 화면이 꺼져 있으면 안 보인다
    expect(visible(b)).toEqual({});
    caption(1, "그럼 그렇게 하죠", true, "ko");
    await run(b, 2500);
    expect(visible(b).mid).toBe(`${iconSlot()}견적 320만 원 합의\n${iconSlot()}다음 회의 화요일 3시\n${separatorLine()}`);
    expect(b.screen().image.momo).toBe("momo@0");
    h.link.hooks.hint!({ id: 9, scene: "keypoint", kind: "num", title: "견적 320만 원", due: null, time: null, showMs: 3000 });
    await run(b, 2000);
    expect(visible(b).mid!.startsWith(`${iconSlot()}견적 320만 원\n`)).toBe(true);
    expect(b.screen().image.momo).toBe("momo@0");
    await run(b, 3000);
    expect(visible(b).mid).toMatch(/합의\n/);
    // 자막이 사라지면(마지막 말 뒤 10초) 요점도 안 보이고, 눌러서 위쪽 줄을 켜도 안 보인다(11-04 사용자 「너무 오래전 대화도 계속 뜬다」)
    await run(b, 4000);
    expect(visible(b).mid).toBeUndefined();
    click();
    await run(b, 1000);
    expect(visible(b).top).toMatch(DATE);
    expect(visible(b).mid).toBeUndefined();
    // 말이 다시 이어지면 다시
    caption(2, "네 그렇게 해요", true, "ko");
    await run(b, 1000);
    expect(visible(b).mid).toMatch(/합의\n/);
    h.link.hooks.recap!([]);
    await run(b, 1500);
    expect(visible(b).mid).toBeUndefined();
    await run(b, 1000);
    expect(b.screen().image.momo).toBe("blank");
  });
});

describe("띄우는 방식(0.3.14 — 말 틈에 띄우기·쌓아 둔 힌트 꺼내 보기)", { timeout: 60_000 }, () => {
  it("말하는 중에 온 보통 힌트는 말이 1.5초 끊길 때까지 기다렸다 띄우고, 계속 말하면 6초 뒤 띄운다. 우선 장면은 바로", async () => {
    const b = await ready();
    let k = 0;
    let talk = setInterval(() => caption(300, `말하는 중 ${k++}`, false), 200);
    await run(b, 1000);
    h.link.hooks.hint!({ id: 21, scene: "schedule", kind: "busy", title: "목 10/29에 14:00 치과 일정이 있습니다.", due: null, time: null, showMs: 20_000 });
    await run(b, 800);
    expect(visible(b).mid ?? "").not.toContain("치과");
    clearInterval(talk);
    await run(b, 2000);
    expect(visible(b).mid).toContain("치과");
    // 쉬지 않고 말하면 6초 뒤에는 띄운다
    talk = setInterval(() => caption(301, `계속 ${k++}`, false), 200);
    await run(b, 500);
    h.link.hooks.hint!({ id: 22, scene: "keypoint", kind: "due", title: "자료 금요일까지", due: null, time: null, showMs: 20_000 });
    await run(b, 3000);
    expect(visible(b).mid).not.toContain("자료 금요일까지");
    await run(b, 3600);
    expect(visible(b).mid).toContain("자료 금요일까지");
    clearInterval(talk);
  });

  it("OTTO 를 불러 받은 답(scene \"otto\" — core U14b 이름)은 말하는 중에도 바로 뜬다", async () => {
    const b = await ready();
    let k = 0;
    const talk = setInterval(() => caption(302, `말하는 중 ${k++}`, false), 200);
    await run(b, 1000);
    h.link.hooks.hint!({ id: 23, scene: "otto", kind: "answer", title: "내일 오전은 비어 있어요", due: null, time: null, showMs: 20_000 });
    await run(b, 600);
    expect(visible(b).mid).toContain("내일 오전은 비어 있어요");
    clearInterval(talk);
  });

  it("누름은 힌트를 꺼내지 않고(stash.next 없음 — 0.4.5) 배터리 뒤 「·N」도 없다", async () => {
    const b = await ready();
    click();
    await run(b, 1000);
    expect(battText(b)).toBe("80%");
    expect(h.link.sent.filter((m) => (m as { t?: string }).t === "stash.next")).toHaveLength(0);
  });
});

describe("연결 번호·케이스 안내", { timeout: 60_000 }, () => {
  it("연결 번호는 가운데에(위쪽 줄 함께)", async () => {
    const b = await boot();
    h.link.hooks.state!({ kind: "pair", code: "4821" });
    await run(b, 500);
    const v = visible(b);
    expect(v.mid).toBe("OTTO 연결 번호  4821\nOTTO 웹 G2 → 기기에서 허용");
    expect(v.top).toMatch(DATE);
  });

  it("케이스에 넣어도 마이크를 끄지 않고 안내도 없다(0.3.0 — 자동 끔 없앰)", async () => {
    const b = await ready();
    device({ isInCase: true, isWearing: false });
    await run(b, 10_000, false);
    expect(b.audio).not.toContain(false);
    expect(visible(b).mid).toBeUndefined();
  });
});

describe("K10 글라스 호출", { timeout: 60_000 }, () => {
  it("글끼리 겹치지 않고, 만들기·다시 짜기와 겹치지 않으며, 그림 호출이 없다(여러 일이 섞인 흐름)", async () => {
    const b = await ready();
    click();
    caption(1, "Where is the station?", true, "en");
    caption(2, "저기 오른쪽이에요", false);
    h.link.hooks.hint!({ id: 5, scene: "curious", kind: "answer", title: "답", due: null, time: null, showMs: 3000 });
    await run(b, 4000);
    device({ connectType: "disconnected" });
    await run(b, 1000, false);
    device({});
    await run(b, 3000);
    h.link.hooks.state!({ kind: "down", reason: "시험" });
    await run(b, 1000);
    h.link.hooks.state!({ kind: "ready" });
    await run(b, 15_000);
    expect(b.maxSame.text).toBe(1);
    expect(b.pageOverlaps).toBe(0);
    expect(b.maxSame.image).toBe(1);
    // 다시 짜면 띠가 비고, 위쪽 줄이 보이는 중이면 아이콘을 다시 보낸다. 그림 칸은 늘 4개(날씨·배터리·우산·OTTO — 0.3.13)
    expect(b.calls.filter((c) => c.m === "rebuild").length).toBeGreaterThanOrEqual(1);
    expect(b.calls.filter((c) => c.m === "create" || c.m === "rebuild").every((c) => c.images === 4)).toBe(true);
  });
});

describe("P1 마이크 멈춤 없음(0.3.0)", { timeout: 60_000 }, () => {
  const exitEvent = (eventType: number) => h.bridge.event({ sysEvent: { eventType } });

  it("켜면 마이크가 켜지고, 누름(빈 화면·위쪽 줄 보임·늘 켜 두기)·벗음·케이스·글라스 끊김에도 끄기 0번", async () => {
    const b = await ready();
    expect(b.audio[0]).toBe(true);
    // 빈 화면 누름 → 위쪽 줄, 보이는 동안 또 누름
    click();
    await run(b, 500);
    click();
    await run(b, 500);
    // 늘 켜 두기에서 누름
    h.link.hooks.screen!(10, true);
    click();
    await run(b, 500);
    h.link.hooks.screen!(10, false);
    // 벗음(착용 true 를 본 뒤 false — 옛 자동 끔 조건) 10초
    device({ isWearing: false });
    await run(b, 10_000);
    // 케이스 안
    device({ isWearing: false, isInCase: true });
    await run(b, 10_000, false);
    device({ isWearing: true, isInCase: false });
    // 글라스 끊김 → 다시 붙음
    device({ connectType: "disconnected" });
    await run(b, 2000, false);
    device({});
    await run(b, 6000);
    expect(b.audio.filter((x) => x === false)).toHaveLength(0);
    expect(b.audio.filter((x) => x === true).length).toBeGreaterThanOrEqual(2);
    // 상태 보고에도 자동 끔이 없다
    const stat = h.link.sent.filter((m) => (m as { t?: string }).t === "stat").at(-1) as Record<string, unknown>;
    expect(stat.micOn).toBe(true);
    expect(stat.micHold).toBeNull();
    expect(stat).not.toHaveProperty("micAuto");
  });

  it.each([
    ["SYSTEM_EXIT", 7],
    ["ABNORMAL_EXIT", 6],
  ])("앱 끝(%s)에서만 마이크를 끄고, 그 뒤로는 켜지 않고 소리도 보내지 않는다", async (_n, type) => {
    const b = await ready();
    const pcm = h.link.pcm;
    exitEvent(type);
    await run(b, 1000);
    expect(b.audio.filter((x) => x === false)).toHaveLength(1);
    expect(b.audio.at(-1)).toBe(false);
    expect(h.link.pcm).toBe(pcm);
    // 끝난 뒤 다시 붙음 알림이 와도 켜지 않는다
    h.link.hooks.state!({ kind: "ready" });
    device({ connectType: "disconnected" });
    device({});
    await run(b, 20_000, false);
    expect(b.audio.at(-1)).toBe(false);
  });

  it("두 번 누름은 앱 끄기(확인 창)만 — 마이크를 직접 끄지 않는다(끄기는 뒤따르는 끝 알림에서)", async () => {
    const b = await ready();
    b.event({ sysEvent: { eventType: 3 } });
    await run(b, 500);
    expect(b.shutdowns).toBe(1);
    expect(b.audio).not.toContain(false);
  });

  it("마이크를 끝내 못 켜면(3번 다시 해도 실패) 안내, 한 번 누르면 다시 켜 본다", async () => {
    const b = await boot((x) => {
      x.audioControl = async (on: boolean) => {
        x.audio.push(on);
        return false;
      };
    });
    h.link.hooks.state!({ kind: "ready" });
    await run(b, 30_000, false);
    expect(visible(b).mid).toBe("마이크를 못 켰어요 — 한 번 누르면 다시 켜요");
    expect(h.view.micOn).toBe(false);
    const n = b.audio.length;
    b.audioControl = async (on: boolean) => {
      b.audio.push(on);
      return true;
    };
    click();
    await run(b, 1000);
    expect(b.audio.length).toBe(n + 1);
    expect(b.audio).not.toContain(false);
    expect(h.view.micOn).toBe(true);
    expect(visible(b).mid).toBeUndefined();
  });
});

describe("새로 불러온 뒤 화면 다시 짜기(0.5.3)", { timeout: 60_000 }, () => {
  it("화면 만들기가 안 되면(앞 판 화면이 남아 있을 때) 이 판의 칸으로 다시 짠다 — 상태 줄 칸 포함", async () => {
    const b = await boot((x) => {
      x.createStartUpPageContainer = (() => Promise.resolve(1)) as never;
    });
    await run(b, 500);
    const re = b.calls.filter((c) => c.m === "rebuild");
    expect(re).toHaveLength(1);
    expect(re[0]!.page!.text.map(([n]) => n)).toContain("status");
  });
  it("만들기가 되면 다시 짜지 않는다", async () => {
    const b = await boot();
    await run(b, 500);
    expect(b.calls.filter((c) => c.m === "rebuild")).toHaveLength(0);
  });
});

describe("폰 마이크로 듣기(0.5.1)", { timeout: 60_000 }, () => {
  const spy = (x: FakeBridge, calls: [boolean, string | undefined][]) => {
    x.audioControl = async (on: boolean, src?: string) => {
      x.audio.push(on);
      calls.push([on, src]);
      return true;
    };
  };

  it("기본은 안경 마이크, 켜면 저장하고 끈 뒤 폰으로 다시 켠다 — 끄면 안경으로", async () => {
    const calls: [boolean, string | undefined][] = [];
    const b = await boot((x) => spy(x, calls));
    h.link.hooks.state!({ kind: "ready" });
    await run(b, 1000);
    expect(calls[0]).toEqual([true, "glasses"]);
    expect(h.view.micSource).toBe("glasses");
    calls.length = 0;
    h.micSource("phone");
    await run(b, 1000);
    expect(calls.slice(0, 2)).toEqual([
      [false, undefined],
      [true, "phone"],
    ]);
    expect(await b.getLocalStorage("momo.micSource")).toBe("phone");
    expect(h.view.micSource).toBe("phone");
    expect(h.view.micOn).toBe(true);
    calls.length = 0;
    h.micSource("glasses");
    await run(b, 1000);
    expect(calls.slice(0, 2)).toEqual([
      [false, undefined],
      [true, "glasses"],
    ]);
    expect(await b.getLocalStorage("momo.micSource")).toBe("glasses");
  });

  it("저장한 폰 마이크는 다시 켜도 그대로, 소리가 멈추면 다시 켜기도 폰으로", async () => {
    const calls: [boolean, string | undefined][] = [];
    const b = await boot((x) => {
      spy(x, calls);
      x.store.set("momo.micSource", "phone");
    });
    h.link.hooks.state!({ kind: "ready" });
    await run(b, 1000);
    expect(calls[0]).toEqual([true, "phone"]);
    await run(b, 40_000, false);
    expect(calls.filter(([on]) => on).every(([, src]) => src === "phone")).toBe(true);
    expect(calls.length).toBeGreaterThan(1);
  });

  it("들어오는 소리 출처를 진단에 넘긴다", async () => {
    const b = await ready();
    b.event({ audioEvent: { audioPcm: PCM, source: "phone" } });
    await run(b, 10_500, false); // 폰 화면은 10초마다 다시 그린다
    expect(h.view.heardSource).toBe("phone");
  });
});

describe("P3 설정 시트 ↔ core(0.3.0)", { timeout: 60_000 }, () => {
  const SETTINGS = { screenSec: 10, screenAlways: false, hints: { glasses: true, intervalMin: 0, showSec: 10 } };

  it("core 가 settings 를 보내면 화면에 넘기고, 시트에서 바꾸면 바꾼 칸만 settings.set — 바로 그린다", async () => {
    await ready();
    h.link.hooks.settings!(SETTINGS);
    await vi.advanceTimersByTimeAsync(100);
    expect(h.view.settings).toEqual(SETTINGS);
    h.settingsChange({ screenSec: 20 });
    h.settingsChange({ hints: { intervalMin: 5 } });
    h.settingsChange({ screenAlways: true });
    h.settingsChange({ hints: { glasses: false } });
    h.settingsChange({ hints: { showSec: 15 } });
    const sets = h.link.sent.filter((m) => (m as { t?: string }).t === "settings.set");
    expect(sets).toEqual([
      { t: "settings.set", screenSec: 20 },
      { t: "settings.set", hints: { intervalMin: 5 } },
      { t: "settings.set", screenAlways: true },
      { t: "settings.set", hints: { glasses: false } },
      { t: "settings.set", hints: { showSec: 15 } },
    ]);
    expect(h.view.settings).toEqual({ screenSec: 20, screenAlways: true, hints: { glasses: false, intervalMin: 5, showSec: 15 } });
  });

  it("core 가 settings 를 안 보내면(옛 core) 화면 설정은 null — 시트에서 바꿔도 아무것도 안 보낸다", async () => {
    await ready();
    expect(h.view.settings).toBeNull();
    h.settingsChange({ screenSec: 20 });
    expect(h.link.sent.filter((m) => (m as { t?: string }).t === "settings.set")).toEqual([]);
  });

  it("끊기면 설정을 비우고(다시 붙으면 core 가 새로 보냄), 끊긴 동안은 보내지 않는다", async () => {
    await ready();
    h.link.hooks.settings!(SETTINGS);
    h.link.hooks.state!({ kind: "down", reason: "시험" });
    h.link.hooks.state!({ kind: "connecting" });
    await vi.advanceTimersByTimeAsync(100);
    expect(h.view.settings).toBeNull();
    h.settingsChange({ screenSec: 20 });
    expect(h.link.sent.filter((m) => (m as { t?: string }).t === "settings.set")).toEqual([]);
  });
});

describe("P2 폰 화면에 넘기는 것(0.3.0)", { timeout: 60_000 }, () => {
  it("일정·힌트(근거)·자막이 화면으로 가고, 안경을 눌러도 담기는 없다", async () => {
    const b = await ready();
    expect(h.view.agenda).toBeNull();
    const items = [{ start: "2026-10-26T10:00:00+09:00", end: "2026-10-26T11:00:00+09:00", title: "주간 회의", allDay: false }];
    h.link.hooks.agenda!(items);
    h.link.hooks.hint!({ id: 9, scene: "curious", kind: "answer", title: "답", due: null, time: null, head: "찾아봄", detail: "출처 https://example.com/a · 문장" });
    caption(1, "안녕하세요", true, "ko");
    await run(b, 500);
    expect(h.view.agenda).toEqual(items);
    expect(h.view.hints).toEqual([expect.objectContaining({ id: 9, detail: "출처 https://example.com/a · 문장" })]);
    expect((h.view.finals as unknown[]).length).toBe(1);
    click();
    await run(b, 500);
    expect(h.link.sent.some((m) => (m as { t?: string }).t === "hint.accept")).toBe(false);
  });

  it("자막 200개까지 화면에 남는다(넘으면 앞부터)", async () => {
    const b = await ready();
    for (let i = 1; i <= 230; i++) caption(i, `${i}번째`, true, "ko");
    await run(b, 300);
    const f = h.view.finals as { text: string }[];
    expect(f).toHaveLength(200);
    expect(f.at(-1)!.text).toBe("230번째");
  });
});
