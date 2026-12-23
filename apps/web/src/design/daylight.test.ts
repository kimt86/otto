// 「시간 따라」 빛(O-44 · design.md §2.1-1): 해 계산 · 낮빛 곡선 · 모든 단계 글자 대비 · tokens.css 와 표가 같은가 · theme.js 가 같은 값을 내는가 · 고르기 우선순위.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setOwnerTimeZone, tzOffsetMs } from "@otto/shared/tz";
import {
  DAYLIGHT_TICK_MS,
  daylightOf,
  ELEV_DAY,
  ELEV_NIGHT,
  isDarkNow,
  lightAt,
  mixOklab,
  PALETTE,
  paintDaylight,
  parseLightAt,
  rememberSunFor,
  rememberSunPlace,
  SEOUL,
  SUN_KEY,
  SUN_PLACES,
  sunAt,
  sunPlace,
  sunPlaceOf,
  sunTimes,
  tokenAt,
  TWILIGHT,
  type LightState,
} from "../ui/daylight.ts";
import { applyTheme, themeColors, themeOf } from "../ui/theme.ts";

const WEB = join(import.meta.dirname, "..", "..");
const tokens = readFileSync(join(import.meta.dirname, "tokens.css"), "utf8");
const kst = (ymdhm: string) => Date.parse(`${ymdhm}:00+09:00`);
const hm = (ms: number) => new Date(ms + 9 * 3600000).toISOString().slice(11, 16);
const minutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));

describe("서울 해돋이·해넘이(NOAA 식)", () => {
  // 기준값: 한국천문연구원 계산(서울)을 옮겨 적은 글 —
  //   2026-12-22 동지 07:43 / 17:18 (yugacrew.com/crewletter/dongji-meaning-time-2026, 「한국천문연구원 월별 천문현상」 인용)
  //   2026-06-21 하지 05:11 / 19:57 (wikidocs.net/blog/@knarchive/20352, 서울 종로구 기준)
  // 둘 다 2차 인용이라 ±5분으로 본다. 천문연은 해발 0m·서울시청 좌표로 계산한다.
  const KNOWN: [string, string, string][] = [
    ["2026-12-22", "07:43", "17:18"],
    ["2026-06-21", "05:11", "19:57"],
  ];
  it.each(KNOWN)("%s 해돋이 %s · 해넘이 %s (±5분)", (ymd, rise, set) => {
    const t = sunTimes(ymd);
    expect(Math.abs(minutes(hm(t.rise)) - minutes(rise))).toBeLessThanOrEqual(5);
    expect(Math.abs(minutes(hm(t.set)) - minutes(set))).toBeLessThanOrEqual(5);
  });
  it("해돋이·해넘이 때 고도는 -0.833° 근처, 한낮은 양수 · 한밤은 음수", () => {
    const t = sunTimes("2026-12-11");
    expect(sunAt(t.rise).elevation).toBeCloseTo(-0.833, 1);
    expect(sunAt(t.set).elevation).toBeCloseTo(-0.833, 1);
    expect(sunAt(kst("2026-12-11T12:30")).elevation).toBeGreaterThan(25);
    expect(sunAt(kst("2026-12-11T00:30")).elevation).toBeLessThan(-60);
  });
});

describe("낮빛 곡선", () => {
  it("고도에 대해 0~1 로 오르기만 하고 끝에서 평평하다(smoothstep)", () => {
    let prev = -1;
    for (let e = -20; e <= 20; e += 0.5) {
      const d = daylightOf(e);
      expect(d).toBeGreaterThanOrEqual(prev);
      prev = d;
    }
    expect(daylightOf(ELEV_NIGHT)).toBe(0);
    expect(daylightOf(ELEV_DAY)).toBe(1);
    expect(daylightOf((ELEV_DAY + ELEV_NIGHT) / 2)).toBeCloseTo(0.5, 6);
  });
  it("분마다 한 걸음이 작다: 다시 칠하는 5초 사이에 종이 색은 많아야 한 단계(채널마다 1)만 움직인다 — 넘어가는 순간까지 끊김이 없다", () => {
    const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    for (const ymd of ["2026-12-11", "2026-03-20", "2026-06-21"])
      for (const mid of [sunTimes(ymd).rise, sunTimes(ymd).set])
        for (const name of ["--paper", "--paper-raised", "--paper-sunk", "--seal-wash", "--paper-note"]) {
          let prev = tokenAt(name, lightAt(mid - 120 * 60000));
          for (let at = mid - 120 * 60000; at <= mid + 120 * 60000; at += DAYLIGHT_TICK_MS) {
            const now = tokenAt(name, lightAt(at));
            const step = Math.max(...rgb(now).map((v, i) => Math.abs(v - rgb(prev)[i]!)));
            if (step > 1) expect(step, `${name} ${ymd} ${hm(at)} ${prev} → ${now}`).toBeLessThanOrEqual(1);
            prev = now;
          }
        }
  });
  it("넘어가기 앞뒤로 한 시간 넘게 천천히 물든다(서울 12월·6월), 오후는 저녁빛 · 오전은 새벽빛", () => {
    for (const ymd of ["2026-12-11", "2026-06-21"]) {
      const t = sunTimes(ymd);
      let first = 0;
      let flip = 0;
      let last = 0;
      for (let at = t.set - 3 * 3600000; at <= t.set + 3 * 3600000; at += 60000) {
        const s = lightAt(at);
        if (!first && s.dusk > 0) first = at;
        if (!flip && s.side === 0) flip = at;
        if (s.dusk > 0) last = at;
        expect(s.tint).toBe("dusk");
      }
      expect((flip - first) / 60000, `${ymd} 낮 쪽`).toBeGreaterThan(60);
      expect((last - flip) / 60000, `${ymd} 밤 쪽`).toBeGreaterThan(60);
      // 넘어가는 자리는 해넘이 뒤 10분 안
      expect((flip - t.set) / 60000).toBeGreaterThanOrEqual(0);
      expect((flip - t.set) / 60000).toBeLessThanOrEqual(10);
    }
    expect(lightAt(kst("2026-12-11T07:20")).tint).toBe("dawn");
    expect(lightAt(kst("2026-12-11T12:00"))).toMatchObject({ side: 1, dusk: 0 });
    expect(lightAt(kst("2026-12-11T23:00"))).toMatchObject({ side: 0, dusk: 0 });
  });
});

const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};

describe("모든 단계 글자 대비 — 본문 글 4.5, 솟은·패인 면의 흐린 글 4.2, 뜻 색 3 이상", () => {
  const PAIRS: [string, string][] = [
    ["--ink", "--paper"],
    ["--ink-2", "--paper"],
    ["--ink-3", "--paper"],
    ["--seal", "--paper"],
    ["--pine", "--paper"],
    ["--ink-3", "--paper-raised"],
    ["--ink-3", "--paper-sunk"],
    ["--seal", "--paper-raised"],
    ["--seal", "--paper-sunk"],
    ["--pine", "--paper-sunk"],
    ["--ink-3", "--seal-wash"],
    ["--ink", "--paper-note"],
    ["--ink-2", "--paper-note"],
    ["--on-seal", "--seal"],
    ["--seal", "--seal-wash"],
    ["--ink", "--seal-wash"],
    ...Object.keys(PALETTE)
      .filter((k) => k.startsWith("--grain-"))
      .map((g) => [g, "--paper"] as [string, string]),
  ];
  it("낮 쪽·밤 쪽 × 저녁빛·새벽빛 × --dusk 0~1(0.05 간격)", () => {
    const floor = (fg: string, bg: string, dusk: number) => {
      if (dusk === 0 || fg === "--on-seal") return 4.5;
      if (!fg.startsWith("--ink")) return 3;
      return bg === "--paper-raised" || bg === "--paper-sunk" ? 4.2 : 4.5;
    };
    for (const tint of ["dusk", "dawn"] as const)
      for (const side of [0, 1] as const)
        for (let i = 0; i <= 20; i++) {
          const s = { side, dusk: i / 20, tint };
          for (const [fg, bg] of PAIRS) {
            const c = contrast(tokenAt(fg, s), tokenAt(bg, s));
            expect(c, `${fg}/${bg} ${tint} side${side} dusk${s.dusk}`).toBeGreaterThanOrEqual(floor(fg, bg, s.dusk));
          }
        }
  });
  it("인주는 넘어가는 자리 네 벌 모두 붉은 쪽(R > G > B)", () => {
    for (const tw of Object.values(TWILIGHT)) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(tw["--seal"]!.slice(i, i + 2), 16));
      expect(r!).toBeGreaterThan(g!);
      expect(g!).toBeGreaterThanOrEqual(b!);
    }
  });
  it("넘어가는 자리에서 낮 쪽 바탕과 밤 쪽 바탕은 같은 색이다(O-89 — 바탕이 뛰어넘지 않는다)", () => {
    for (const tint of ["dusk", "dawn"] as const)
      for (const k of ["--paper", "--paper-raised", "--paper-sunk", "--paper-note", "--seal-wash"]) expect(TWILIGHT[`${tint}-light`][k], k).toBe(TWILIGHT[`${tint}-dark`][k]);
  });
});

function blockAfter(css: string, marker: string): string {
  const i = css.indexOf(marker);
  if (i < 0) throw new Error(`없음: ${marker}`);
  const open = css.indexOf("{", i);
  let depth = 0;
  for (let j = open; j < css.length; j++) {
    if (css[j] === "{") depth++;
    if (css[j] === "}" && --depth === 0) return css.slice(open + 1, j);
  }
  throw new Error("닫는 괄호 없음");
}
const vars = (block: string) => new Map([...block.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));

describe("tokens.css 의 시간 따라 블록", () => {
  const time = vars(blockAfter(tokens, ':root[data-theme="time"] {'));
  const dusk = vars(blockAfter(tokens, ':root[data-theme="time"]:not([data-daylight-tint="dawn"]) {'));
  const dawn = vars(blockAfter(tokens, ':root[data-theme="time"][data-daylight-tint="dawn"] {'));
  it("토큰마다 낮/밤 값과 넘어가는 자리 값을 --dusk·--side 로 섞는다(daylight.ts 와 같은 식·값)", () => {
    for (const [k, [l, d]] of Object.entries(PALETTE)) {
      const n = k.slice(2);
      expect(time.get(k), k).toBe(
        `color-mix(in oklab, color-mix(in oklab, ${l}, var(--tw-${n}-l) calc(var(--dusk) * 100%)) calc(var(--side) * 100%), color-mix(in oklab, ${d}, var(--tw-${n}-d) calc(var(--dusk) * 100%)))`,
      );
      expect(dusk.get(`--tw-${n}-l`), k).toBe(TWILIGHT["dusk-light"][k]);
      expect(dusk.get(`--tw-${n}-d`), k).toBe(TWILIGHT["dusk-dark"][k]);
      expect(dawn.get(`--tw-${n}-l`), k).toBe(TWILIGHT["dawn-light"][k]);
      expect(dawn.get(`--tw-${n}-d`), k).toBe(TWILIGHT["dawn-dark"][k]);
    }
  });
  it("그늘·테·윗날 빛은 낮·밤 값에서 시작해 가운데(--dusk 1)에서 낮 쪽과 밤 쪽이 만난다(O-93 — 넘어가는 순간 그림자가 뛰지 않는다)", () => {
    const light = vars(blockAfter(tokens, ":root {"));
    const dark = vars(blockAfter(tokens, ':root[data-theme="dark"],'));
    const at = (k: string, side: number, dusk: number) => {
      const e = time.get(k)!.match(/calc\((.*)\)(?:, transparent)?\)$/)![1]!.replaceAll("var(--side)", String(side)).replaceAll("var(--dusk)", String(dusk)).replaceAll("%", "");
      return new Function(`return ${e}`)() as number;
    };
    const flat = (v: string) => Number(v.match(/(?:\) |\/ )([\d.]+)%?/)![1]);
    for (const k of ["--lo", "--edge", "--hi"]) {
      expect(at(k, 1, 0), k).toBeCloseTo(flat(light.get(k)!), 5);
      expect(at(k, 0, 0), k).toBeCloseTo(flat(dark.get(k)!), 5);
      expect(at(k, 1, 1), k).toBeCloseTo(at(k, 0, 1), 5);
    }
  });
  it("PALETTE 는 tokens.css 밝은·어두운 값과 같다", () => {
    const light = vars(blockAfter(tokens, ":root {"));
    const dark = vars(blockAfter(tokens, ':root[data-theme="dark"],'));
    for (const [k, [l, d]] of Object.entries(PALETTE)) {
      expect(light.get(k), k).toBe(l);
      expect(dark.get(k), k).toBe(d);
    }
  });
  it("--side·--dusk 는 숫자로 등록되고, 넘어감은 --side 만 옮긴다 · 줄인 움직임이면 옮기지 않는다", () => {
    expect(tokens).toMatch(/@property --side \{\s*syntax: "<number>";/);
    expect(tokens).toMatch(/@property --dusk \{\s*syntax: "<number>";/);
    expect(blockAfter(tokens, ':root[data-theme="time"] {')).toMatch(/transition: --side 1\.6s/);
    expect(blockAfter(tokens, "@media (prefers-reduced-motion: reduce) {")).toMatch(/:root\[data-theme="time"\] \{\s*transition: none;/);
  });
  it("밤 쪽이면 color-scheme: dark · 기기 다크는 data-theme 가 없을 때만", () => {
    expect(blockAfter(tokens, ':root[data-theme="time"][data-daylight="night"] {')).toContain("color-scheme: dark");
    expect(tokens).toContain(':root:not([data-theme]) {');
  });
  it("oklab 섞기 끝점: 0 이면 그대로, 1 이면 상대", () => {
    expect(mixOklab("#E6E7E2", "#212428", 0)).toBe("#E6E7E2");
    expect(mixOklab("#E6E7E2", "#212428", 1)).toBe("#212428");
  });
});

// 가짜 문서(최소한): theme.js·paintDaylight 가 만지는 것만
function fakeDoc(search = "", store: Record<string, string> = {}) {
  const attrs = new Map<string, string>();
  const style = new Map<string, string>();
  const metas = [
    { media: "(prefers-color-scheme: light)", content: "", getAttribute: (k: string) => (k === "media" ? "(prefers-color-scheme: light)" : null), setAttribute(_: string, v: string) { this.content = v; } },
    { media: "(prefers-color-scheme: dark)", content: "", getAttribute: (k: string) => (k === "media" ? "(prefers-color-scheme: dark)" : null), setAttribute(_: string, v: string) { this.content = v; } },
  ];
  const events: string[] = [];
  const win = { dispatchEvent: (e: Event) => events.push(e.type), matchMedia: () => ({ matches: false }), location: { search }, localStorage: { getItem: (k: string) => store[k] ?? null } };
  const doc = {
    documentElement: {
      getAttribute: (k: string) => attrs.get(k) ?? null,
      setAttribute: (k: string, v: string) => attrs.set(k, v),
      removeAttribute: (k: string) => attrs.delete(k),
      hasAttribute: (k: string) => attrs.has(k),
      style: { setProperty: (k: string, v: string) => style.set(k, v), getPropertyValue: (k: string) => style.get(k) ?? "", removeProperty: (k: string) => style.delete(k) },
    },
    querySelectorAll: () => metas,
    defaultView: win,
  };
  return { doc: doc as unknown as Document, attrs, style, metas, events, win };
}

describe("theme.js(첫 그리기)는 daylight.ts 와 같은 값을 단다", () => {
  const src = readFileSync(join(WEB, "public", "theme.js"), "utf8");
  afterEach(() => vi.useRealTimers());
  const run = (f: ReturnType<typeof fakeDoc>, store: Record<string, string>) =>
    new Function("document", "localStorage", "location", src)(f.doc, { getItem: (k: string) => store[k] ?? null }, f.win.location);
  it.each(["2026-12-11T12:00", "2026-12-11T16:55", "2026-12-11T17:20", "2026-12-11T23:00", "2026-12-12T07:25", "2026-06-21T19:50"])("%s", (at) => {
    vi.useFakeTimers();
    vi.setSystemTime(kst(at));
    const f = fakeDoc();
    run(f, {});
    const s = lightAt(kst(at));
    expect(f.attrs.get("data-theme")).toBe("time");
    expect(f.style.get("--side")).toBe(String(s.side));
    expect(f.style.get("--dusk")).toBe(String(s.dusk));
    expect(f.attrs.get("data-daylight-tint")).toBe(s.tint);
  });
  it("?light=18:40 이 시계를 정한다 · 손으로 고른 테마면 시간 따라를 걸지 않는다", () => {
    vi.useFakeTimers();
    vi.setSystemTime(kst("2026-12-11T12:00"));
    const f = fakeDoc("?light=23:00");
    run(f, {});
    expect(f.attrs.get("data-daylight")).toBe("night");
    const pinned = fakeDoc("?light=23:00");
    run(pinned, { "otto.theme": "light" });
    expect(pinned.attrs.get("data-theme")).toBe("light");
    expect(pinned.style.has("--side")).toBe(false);
    const sys = fakeDoc();
    run(sys, { "otto.theme": "system" });
    expect(sys.attrs.has("data-theme")).toBe(false);
  });
});

describe("고르기 우선순위 · 칠하기", () => {
  it("저장값 없음·모르는 값 = 시간 따라(기본), 밝은·어두운·기기 따라는 그대로", () => {
    expect(themeOf(null)).toBe("time");
    expect(themeOf("sepia")).toBe("time");
    expect(themeOf("light")).toBe("light");
    expect(themeOf("dark")).toBe("dark");
    expect(themeOf("system")).toBe("system");
  });
  it("시간 따라: 변수·표지·주소창 색을 달고, 바뀔 때만 알린다. 밝은으로 못 박으면 뗀다", () => {
    const f = fakeDoc();
    applyTheme("time", f.doc);
    paintDaylight(f.doc, kst("2026-12-11T17:20"));
    const s = lightAt(kst("2026-12-11T17:20"));
    expect(f.style.get("--side")).toBe("0");
    expect(f.attrs.get("data-daylight")).toBe("night");
    expect(f.metas.map((m) => m.content)).toEqual([tokenAt("--paper", s), tokenAt("--paper", s)]);
    expect(isDarkNow(f.doc)).toBe(true);
    const n = f.events.length;
    paintDaylight(f.doc, kst("2026-12-11T17:20"));
    expect(f.events.length).toBe(n);
    applyTheme("light", f.doc);
    expect(f.attrs.get("data-theme")).toBe("light");
    expect(f.attrs.has("data-daylight")).toBe(false);
    expect(f.style.has("--side")).toBe(false);
    expect(isDarkNow(f.doc)).toBe(false);
    expect(themeColors("time")).toEqual({ light: "#E6E7E2", dark: "#212428" });
  });
  it("미리 보기 시각: HH:MM 은 오늘(KST), 날짜를 붙이면 그날", () => {
    const now = kst("2026-12-11T09:00");
    expect(parseLightAt("18:40", now)).toBe(kst("2026-12-11T18:40"));
    expect(parseLightAt("2026-06-21T19:40", now)).toBe(kst("2026-06-21T19:40"));
    expect(parseLightAt("저녁", now)).toBeNull();
  });
});

describe("해를 볼 자리 = 주인 시간대(O-51 ②-2a)", () => {
  afterEach(() => {
    setOwnerTimeZone(null);
    vi.useRealTimers();
  });
  const ny = (ymdhm: string) => Date.parse(`${ymdhm}:00-05:00`);
  const memStore = (init: Record<string, string> = {}) => {
    const m: Record<string, string> = { ...init };
    return { m, getItem: (k: string) => m[k] ?? null, setItem: (k: string, v: string) => void (m[k] = v) };
  };

  it("서울은 SEOUL 그대로(기본값·표·저장 글) — 운영 값이 바뀌지 않는다", () => {
    expect(sunPlace()).toBe(SEOUL);
    expect(sunPlaceOf("Asia/Seoul")).toEqual({ lat: 37.5665, lon: 126.978 });
    expect(sunAt(kst("2026-12-11T17:20"))).toEqual(sunAt(kst("2026-12-11T17:20"), 37.5665, 126.978));
    const s = memStore();
    rememberSunPlace(s);
    expect(s.m[SUN_KEY]).toBe("37.5665,126.978");
  });

  it("표: 설정 마법사의 흔한 시간대·대륙마다 큰 도시가 다 있고 값이 그럴듯하다", () => {
    const common = ["Asia/Seoul", "Asia/Tokyo", "America/Los_Angeles", "America/New_York", "Europe/London", "Europe/Berlin"];
    for (const tz of [...common, "Africa/Lagos", "America/Sao_Paulo", "Australia/Sydney", "Pacific/Auckland", "Asia/Kolkata", "Europe/Moscow"]) expect(SUN_PLACES[tz], tz).toBeDefined();
    for (const [tz, [lat, lon]] of Object.entries(SUN_PLACES)) {
      expect(Math.abs(lat), tz).toBeLessThanOrEqual(90);
      expect(Math.abs(lon), tz).toBeLessThanOrEqual(180);
      // 경도가 시간대 표준 오프셋과 크게 어긋나지 않는다(±35° — 중국·스페인처럼 넓거나 치우친 곳 포함)
      if (tz.includes("/")) expect(Math.abs(lon - (Math.min(tzOffsetMs(Date.UTC(2026, 0, 15), tz), tzOffsetMs(Date.UTC(2026, 6, 15), tz)) / 3_600_000) * 15), tz).toBeLessThan(35);
    }
  });

  it("표에 없는 시간대는 표준시 오프셋 × 15° · 남반구 서머타임이면 남위", () => {
    expect(sunPlaceOf("America/Winnipeg")).toEqual({ lat: 40, lon: -90 });
    expect(sunPlaceOf("Asia/Kamchatka")).toEqual({ lat: 40, lon: 180 });
    expect(sunPlaceOf("Australia/Hobart")).toEqual({ lat: -35, lon: 150 });
    expect(sunPlaceOf("Asia/Kabul")).toEqual({ lat: 40, lon: 67.5 });
  });

  it("뉴욕: 해돋이·해넘이·낮빛이 뉴욕 해를 따른다", () => {
    setOwnerTimeZone("America/New_York");
    expect(sunPlace()).toEqual({ lat: 40.7128, lon: -74.006 });
    const t = sunTimes("2026-12-11");
    // 뉴욕 12월 해돋이 7시 10분대 · 해넘이 16시 30분 근처(NOAA 표 값 ±5분)
    expect(Math.abs(t.rise - ny("2026-12-11T07:12")) / 60_000).toBeLessThan(5);
    expect(Math.abs(t.set - ny("2026-12-11T16:29")) / 60_000).toBeLessThan(5);
    expect(lightAt(ny("2026-12-11T12:00"))).toMatchObject({ side: 1, dusk: 0 });
    expect(lightAt(ny("2026-12-11T23:00"))).toMatchObject({ side: 0, dusk: 0 });
    // 서울 자리였다면 뉴욕 정오(서울 새벽 2시)는 밤이다
    expect(sunAt(ny("2026-12-11T12:00"), SEOUL.lat, SEOUL.lon).elevation).toBeLessThan(-30);
    expect(parseLightAt("18:40", ny("2026-12-11T09:00"))).toBe(ny("2026-12-11T18:40"));
    const s = memStore({ [SUN_KEY]: "37.5665,126.978" });
    rememberSunPlace(s);
    expect(s.m[SUN_KEY]).toBe("40.7128,-74.006");
    rememberSunFor("Europe/London", s);
    expect(s.m[SUN_KEY]).toBe("51.5074,-0.1278");
  });

  it("theme.js 는 otto.sun 자리·otto.tz 시계로 daylight.ts 와 같은 값을 단다", () => {
    const src = readFileSync(join(WEB, "public", "theme.js"), "utf8");
    setOwnerTimeZone("America/New_York");
    const store = { "otto.tz": "America/New_York", [SUN_KEY]: "40.7128,-74.006" };
    for (const at of ["2026-12-11T07:30", "2026-12-11T16:40", "2026-12-11T12:00", "2026-12-11T23:00"]) {
      vi.useFakeTimers();
      vi.setSystemTime(ny(at));
      const f = fakeDoc();
      new Function("document", "localStorage", "location", src)(f.doc, { getItem: (k: string) => (store as Record<string, string>)[k] ?? null }, f.win.location);
      const s = lightAt(ny(at));
      expect([f.style.get("--side"), f.style.get("--dusk"), f.attrs.get("data-daylight-tint")], at).toEqual([String(s.side), String(s.dusk), s.tint]);
    }
    // ?light=HH:MM 은 뉴욕 벽시계
    vi.setSystemTime(ny("2026-12-11T12:00"));
    const f = fakeDoc("?light=16:40");
    new Function("document", "localStorage", "location", src)(f.doc, { getItem: (k: string) => (store as Record<string, string>)[k] ?? null }, f.win.location);
    const s = lightAt(ny("2026-12-11T16:40"));
    expect([f.style.get("--side"), f.style.get("--dusk")]).toEqual([String(s.side), String(s.dusk)]);
    // 이상한 자리 글이면 서울
    setOwnerTimeZone(null);
    vi.setSystemTime(kst("2026-12-11T17:20"));
    const bad = fakeDoc();
    new Function("document", "localStorage", "location", src)(bad.doc, { getItem: (k: string) => (k === SUN_KEY ? "north,pole" : null) }, bad.win.location);
    expect(bad.style.get("--dusk")).toBe(String(lightAt(kst("2026-12-11T17:20")).dusk));
  });
});
