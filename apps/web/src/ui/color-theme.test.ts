// 색 테마(12-03): 기본값·저장·읽기, color-themes.css 가 원본과 같은지, 글자 대비, theme.js 와 같은 값.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appTokens, MEMO_INKS, RECORD_HUES, recordTokens, COLOR_THEMES, COLOR_THEME_KEY, colorThemeBg, colorThemesCss, contrast, DEFAULT_COLOR_THEME, readColorTheme } from "./color-theme.ts";
import { applyTheme, setColorTheme, setTheme } from "./theme.ts";

const WEB = join(import.meta.dirname, "..", "..");

describe("색 테마 고르기", () => {
  const store = new Map<string, string>();
  const attrs = new Map<string, string>();
  const metas = [
    { media: "(prefers-color-scheme: light)", content: "" },
    { media: "(prefers-color-scheme: dark)", content: "" },
  ];
  beforeEach(() => {
    store.clear();
    attrs.clear();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
    vi.stubGlobal("document", {
      documentElement: { setAttribute: (k: string, v: string) => attrs.set(k, v), removeAttribute: (k: string) => attrs.delete(k) },
      querySelectorAll: () => metas,
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("기본은 별색 — 저장된 것이 없거나 모르는 값이거나 저장소가 막혀도", () => {
    expect(DEFAULT_COLOR_THEME).toBe("spot");
    expect(readColorTheme()).toBe("spot");
    store.set(COLOR_THEME_KEY, "purple");
    expect(readColorTheme()).toBe("spot");
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
    });
    expect(readColorTheme()).toBe("spot");
  });

  it("고르면 이 기기에 기억하고 <html data-color-theme> 과 주소창 색을 그 테마 바탕으로 바꾼다", () => {
    setColorTheme("sand");
    expect(store.get("otto.colorTheme")).toBe("sand");
    expect(readColorTheme()).toBe("sand");
    expect(attrs.get("data-color-theme")).toBe("sand");
    expect(attrs.has("data-theme")).toBe(false);
    expect(metas.map((m) => m.content)).toEqual(["#e6e0d4", "#1e1c19"]);
  });

  it("밝게·어둡게와 곱해진다: 어둡게를 고르면 주소창 색 둘 다 그 색 테마의 어두운 바탕, 색 테마는 그대로", () => {
    setColorTheme("aqua");
    setTheme("dark");
    expect(attrs.get("data-theme")).toBe("dark");
    expect(attrs.get("data-color-theme")).toBe("aqua");
    expect(metas.map((m) => m.content)).toEqual(["#0f2b31", "#0f2b31"]);
    expect(store.get("otto.colorTheme")).toBe("aqua");
  });

  it("색 테마를 안 주면 applyTheme 은 예전처럼 styles.css 기본 바탕", () => {
    applyTheme("system", document);
    expect(attrs.has("data-color-theme")).toBe(false);
    expect(metas.map((m) => m.content)).toEqual(["#ebebeb", "#2a2a2a"]);
  });
});

describe("색 테마 값", () => {
  it("다섯 테마: 모래 · 파란 잉크 · 자두 · 별색 · 물빛", () => {
    expect(COLOR_THEMES.map((t) => `${t.id}:${t.name}`)).toEqual(["sand:모래", "ink:파란 잉크", "plum:자두", "spot:별색", "aqua:물빛"]);
  });

  it("color-themes.css 는 colorThemesCss() 의 출력 그대로(원본을 고치면 node scripts/gen-color-themes.ts)", () => {
    expect(readFileSync(join(WEB, "src", "color-themes.css"), "utf8")).toBe(colorThemesCss());
  });

  it("styles.css 뒤에 불러온다(같은 무게의 선택자는 뒤가 이긴다)", () => {
    const main = readFileSync(join(WEB, "src", "main.tsx"), "utf8");
    expect(main.indexOf('import "./color-themes.css"')).toBeGreaterThan(main.indexOf('import "./styles.css"'));
  });

  it("어두운 값은 시스템 다크와 손으로 고른 다크 두 곳에 같은 값", () => {
    const css = colorThemesCss();
    for (const t of COLOR_THEMES) {
      const a = css.split(`:root[data-color-theme="${t.id}"]:not([data-theme="light"]) {`)[1]!.split("}")[0]!.replace(/\s+/g, " ").trim();
      const b = css.split(`:root[data-color-theme="${t.id}"][data-theme="dark"] {`)[1]!.split("}")[0]!.replace(/\s+/g, " ").trim();
      expect(a, t.id).toBe(b);
    }
  });

  it("10벌 모두 글자 대비 4.5 이상: 글 3단·주 색·상태 4색은 면 세 가지 위에서, 꽉 찬 바탕 3색은 그 위 글자와", () => {
    const low: string[] = [];
    for (const t of COLOR_THEMES)
      for (const mode of ["light", "dark"] as const) {
        const v = appTokens(t[mode], mode === "dark", t.dark);
        const pairs: [string, string][] = [];
        for (const fg of ["--text", "--text-2", "--text-3", "--accent", "--accent-ink", "--blue", "--green", "--amber", "--red", "--gray"])
          for (const bg of ["--bg", "--surface", "--surface-2"]) pairs.push([fg, bg]);
        for (const tone of ["blue", "green", "amber", "red"]) pairs.push([`--${tone}`, `--${tone}-soft`]);
        pairs.push(["--accent-ink", "--accent-soft"], ["--text", "--accent-soft"], ["--text-3", "--surface-3"], ["--text", "--code-bg"]);
        pairs.push(["--term-text", "--term-bg"], ["--term-text", "--term-bar"], ["--term-dim", "--term-bg"], ["--term-text", "--term-hover"]);
        pairs.push(["--on-fill", "--accent-fill"], ["--on-fill", "--amber-fill"], ["--on-fill", "--red-fill"], ["--accent-text", "--accent"], ["--on-plum", "--accent-ink"]);
        pairs.push(["--on-bubble-me", "--bubble-me"], ["--on-bubble-cl", "--bubble-cl"], ["--on-face", "--face-a"], ["--on-face", "--face-b"], ["--on-face", "--face-c"], ["--on-face", "--face-d"]);
        for (const [fg, bg] of pairs) {
          const r = contrast(v[fg]!, v[bg]!);
          if (r < 4.5) low.push(`${t.id} ${mode} ${fg} / ${bg} ${r.toFixed(2)}`);
        }
      }
    expect(low).toEqual([]);
  });

  // ── 기록 색(나날로그 — 12-04 리디자인 4단위) ──
  const dist = (a: string, b: string): number => Math.hypot(...[1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)));
  const minPair = (v: Record<string, string>, keys: string[]): [number, string] => {
    let m: [number, string] = [Infinity, ""];
    for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) if (dist(v[keys[i]!]!, v[keys[j]!]!) < m[0]) m = [dist(v[keys[i]!]!, v[keys[j]!]!), `${keys[i]} / ${keys[j]}`];
    return m;
  };
  it("기록 색: 10벌 모두 앱 색 23개가 면 세 가지 위에서 4.5 이상, 색 바탕 위 글자(카드 바탕색)도 4.5 이상, 메모 종이 색 위 글자도 4.5 이상", () => {
    const low: string[] = [];
    for (const t of COLOR_THEMES)
      for (const mode of ["light", "dark"] as const) {
        const v = appTokens(t[mode], mode === "dark", t.dark);
        const hues = Object.keys(v).filter((k) => k.startsWith("--hue-"));
        const memos = Object.keys(v).filter((k) => k.startsWith("--memo-"));
        expect([hues.length, memos.length]).toEqual([Object.keys(RECORD_HUES).length, Object.keys(MEMO_INKS).length]);
        for (const h of hues) for (const bg of ["--bg", "--surface", "--surface-2"]) if (contrast(v[h]!, v[bg]!) < 4.5) low.push(`${t.id} ${mode} ${h} / ${bg}`);
        for (const m of memos) for (const fg of ["--text", "--text-2"]) if (contrast(v[fg]!, v[m]!) < 4.5) low.push(`${t.id} ${mode} ${fg} / ${m} ${contrast(v[fg]!, v[m]!).toFixed(2)}`);
      }
    expect(low).toEqual([]);
  });
  it("기록 색은 종류를 구별한다: 10벌 모두 기본 앱 색 10개끼리 · 만든 앱 색 13개끼리 · 메모 색 6개끼리 떨어져 있고, 메모 색은 카드 바탕과도 다르다", () => {
    const near: string[] = [];
    for (const t of COLOR_THEMES)
      for (const mode of ["light", "dark"] as const) {
        const v = appTokens(t[mode], mode === "dark", t.dark);
        const hues = Object.keys(v).filter((k) => k.startsWith("--hue-"));
        // RGB 거리. 기준: 기본 앱 색 35(옛 값은 독서·캘린더가 7), 만든 앱 색 24, 메모 18
        for (const [name, keys, min] of [
          ["앱", hues.filter((k) => !k.startsWith("--hue-c-")), 35],
          ["만든 앱", hues.filter((k) => k.startsWith("--hue-c-")), 24],
          ["메모", Object.keys(v).filter((k) => k.startsWith("--memo-")), 18],
        ] as const) {
          const [d, pair] = minPair(v, [...keys]);
          if (d < min) near.push(`${t.id} ${mode} ${name} ${pair} ${d.toFixed(0)}`);
        }
        for (const m of Object.keys(v).filter((k) => k.startsWith("--memo-"))) if (dist(v[m]!, v["--surface"]!) < 22) near.push(`${t.id} ${mode} ${m} / --surface`);
      }
    expect(near).toEqual([]);
  });
  // U37a: 모모 「nanalog-space.css 의 기록 색 기본값」 시험을 기록 공간 CSS(records/records-space.css)로 되살림(U16 이 미뤄 둔 것)
  it("records-space.css 의 기록 색 기본값(색 테마 속성이 없을 때)은 별색과 같다", () => {
    const css = readFileSync(join(WEB, "src/records/records-space.css"), "utf8");
    const spot = COLOR_THEMES.find((t) => t.id === "spot")!;
    const head = css.slice(0, css.indexOf("/* ── 공간 틀"));
    const [light, sys, hand] = [head.split(":root {")[1]!, head.split(':root:not([data-theme="light"]) {')[1]!, head.split(':root[data-theme="dark"] {')[1]!].map((x) => x.split("}")[0]!.replace(/\s+/g, " ").trim());
    const want = (dark: boolean) => Object.entries(recordTokens(dark ? spot.dark : spot.light, dark)).map(([k, x]) => `${k}: ${x};`).join(" ");
    expect(light).toBe(want(false));
    expect(sys).toBe(want(true));
    expect(hand).toBe(want(true));
  });
  it("styles.css 의 기본값(색 테마 속성이 없을 때)은 별색과 같다 — 옛 남보라 #5546f0 은 없다(12-04)", () => {
    const css = readFileSync(join(WEB, "src", "styles.css"), "utf8");
    expect(css).not.toMatch(/#5546f0|#7e72ff|#6a5cff/i);
    const spot = COLOR_THEMES.find((t) => t.id === "spot")!;
    const root = css.slice(css.indexOf(":root {"), css.indexOf("\n}", css.indexOf(":root {")));
    for (const [k, v] of Object.entries(appTokens(spot.light, false, spot.dark))) {
      const m = root.match(new RegExp(`\\n\\s*${k}:\\s*([^;]+);`));
      if (m) expect(m[1], k).toBe(v);
    }
    expect(root).toContain("--accent: #c40062;");
  });

  it("터미널·가림막·그림자도 테마를 따른다: 10벌 모두 --term-*·--overlay·--shadow 가 있고, 터미널은 밝은 화면에서도 그 테마의 어두운 면", () => {
    for (const t of COLOR_THEMES) {
      const light = appTokens(t.light, false, t.dark);
      const dark = appTokens(t.dark, true, t.dark);
      for (const k of ["--term-bg", "--term-bar", "--term-line", "--term-text", "--term-dim", "--term-hover", "--overlay", "--shadow-sm", "--shadow", "--shadow-lg"]) {
        expect(light[k], `${t.id} ${k}`).toBeTruthy();
        expect(dark[k], `${t.id} ${k}`).toBeTruthy();
      }
      expect(light["--term-bg"]).toBe(dark["--term-bg"]);
      expect(light["--term-bg"]).toBe(t.dark.rail!.toLowerCase());
    }
  });

  it("theme.js 의 테마별 바탕은 여기 값과 같다(첫 그리기 전 주소창 색)", () => {
    const js = readFileSync(join(WEB, "public", "theme.js"), "utf8");
    for (const t of COLOR_THEMES) {
      const bg = colorThemeBg(t.id);
      expect(js, t.id).toContain(`${t.id}: ["${bg.light}", "${bg.dark}"]`);
    }
    expect(js).toContain('c = "spot"');
  });
});
