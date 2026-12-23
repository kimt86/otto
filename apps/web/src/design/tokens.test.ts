// 디자인 토큰·글꼴·테마·움직임 값 규칙(docs/design.md §2). 문서의 표와 파일이 같은 값인지, 글자 대비가 되는지,
// 화면 CSS 가 색을 직접 쓰지 않는지 본다.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { holdThemeFlip, THEME_COLOR, THEME_FLIP_ATTR, watchSystemTheme } from "../ui/theme.ts";
import { MOTION } from "./spring.ts";

const SRC = join(import.meta.dirname, "..");
const WEB = join(SRC, "..");
const tokens = readFileSync(join(import.meta.dirname, "tokens.css"), "utf8");

function vars(block: string): Map<string, string> {
  return new Map([...block.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
}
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
const light = vars(blockAfter(tokens, ":root {"));
const darkSystem = vars(blockAfter(tokens, ':root:not([data-theme]) {'));
const darkManual = vars(blockAfter(tokens, ':root[data-theme="dark"],'));

// docs/design.md §2.1 표 그대로
const TABLE: Record<string, [string, string]> = {
  "--paper": ["#E6E7E2", "#212428"],
  "--paper-raised": ["#EEEFEA", "#2A2D32"],
  "--paper-sunk": ["#DBDCD6", "#1A1C20"],
  "--paper-note": ["#E3D0BF", "#3D342E"],
  "--ink": ["#1F2124", "#EFEFEB"],
  "--ink-2": ["#4A4D51", "#BDC0C4"],
  "--ink-3": ["#5C5F63", "#9EA1A6"],
  "--rule": ["#D2D3CE", "#363A3F"],
  "--rule-strong": ["#1F2124", "#EFEFEB"],
  "--seal": ["#A93412", "#FF8560"],
  "--on-seal": ["#FFFFFF", "#24100A"],
  "--seal-wash": ["#F1DDD3", "#43291F"],
  "--pine": ["#23563F", "#8ECFAB"],
  "--grain-money": ["#76540C", "#E0BC63"],
  "--grain-body": ["#17636A", "#76CCD0"],
  "--grain-food": ["#93401B", "#EDA379"],
  "--grain-words": ["#65477A", "#CBAEE0"],
  "--grain-read": ["#3E5391", "#A6B8F2"],
  "--grain-place": ["#2F5B40", "#97C9A7"],
  "--grain-seen": ["#853556", "#EA9DBC"],
};

const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};

describe("색 토큰(§2.1)", () => {
  it("밝은·어두운 값이 문서 표와 같다", () => {
    for (const [k, [l, d]] of Object.entries(TABLE)) {
      expect(light.get(k), k).toBe(l);
      expect(darkSystem.get(k), k).toBe(d);
    }
    expect(light.get("--stage")).toBe("#17191C");
  });
  it("어두운 값은 시스템 다크와 손으로 고른 다크(.d-dark 같이) 두 곳에 같은 값", () => {
    expect(Object.fromEntries(darkManual)).toEqual(Object.fromEntries(darkSystem));
  });
  it("글자 대비 4.5 이상: 먹 세 단·인주·솔은 종이 위, 인주 면 위 글, 인주 물 위 글", () => {
    for (const i of [0, 1] as const) {
      const t = (k: string) => TABLE[k]![i];
      for (const fg of ["--ink", "--ink-2", "--ink-3", "--seal", "--pine"]) expect(contrast(t(fg), t("--paper")), `${fg} ${i}`).toBeGreaterThanOrEqual(4.5);
      for (const bg of ["--paper-sunk", "--seal-wash"]) for (const fg of ["--ink", "--ink-2", "--ink-3", "--seal"]) expect(contrast(t(fg), t(bg)), `${fg} ${bg} ${i}`).toBeGreaterThanOrEqual(4.5);
      for (const fg of ["--ink", "--ink-3", "--seal"]) expect(contrast(t(fg), t("--paper-raised")), `${fg} raised ${i}`).toBeGreaterThanOrEqual(4.5);
      // 내 말 칩(덧댄 쪽지): 칩 안 글(먹·먹 2단)은 4.5 이상, 칩 면은 종이와 1.15 이상 벌어져 보인다
      for (const fg of ["--ink", "--ink-2"]) expect(contrast(t(fg), t("--paper-note")), `${fg} note ${i}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t("--paper-note"), t("--paper")), `note/paper ${i}`).toBeGreaterThanOrEqual(1.15);
      expect(contrast(t("--on-seal"), t("--seal"))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t("--seal"), t("--seal-wash"))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t("--ink"), t("--seal-wash"))).toBeGreaterThanOrEqual(4.5);
      for (const g of Object.keys(TABLE).filter((k) => k.startsWith("--grain-"))) expect(contrast(t(g), t("--paper")), `${g} ${i}`).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("간격·모서리·깊이·글꼴 변수가 있다", () => {
    expect(light.get("--page-x")).toBe("32px");
    expect(["--s-1", "--s-2", "--s-3", "--s-4", "--s-5", "--s-6", "--s-7", "--s-8", "--s-9"].map((k) => light.get(k))).toEqual(["4px", "8px", "12px", "16px", "24px", "32px", "48px", "72px", "96px"]);
    // 폰은 큰 간격 셋만 한 단 내림(O-47)
    const phone = vars(blockAfter(tokens, '.shell[data-layout="phone"] {'));
    expect(["--s-7", "--s-8", "--s-9"].map((k) => phone.get(k))).toEqual(["32px", "48px", "64px"]);
    expect([...phone.keys()]).toEqual(["--s-7", "--s-8", "--s-9"]);
    expect([light.get("--r-1"), light.get("--r-2"), light.get("--r-3"), light.get("--r-4")]).toEqual(["10px", "16px", "22px", "30px"]);
    // 재질(O-88): 그림자는 .d-dark 안에서도 그 자리의 빛·그늘로 다시 셈한다
    const stuff = vars(blockAfter(tokens, ":root,\n.d-dark {"));
    for (const k of ["--up-1", "--up-2", "--up-in", "--in", "--lift-desk", "--lift-sheet"]) expect(stuff.get(k), k).toMatch(/var\(--lo\)/);
    // 그늘색은 어느 테마에서도 종이색에서 나온다(O-93 — 고정 rgb 를 쓰면 「시간 따라」에서 그늘만 물들지 않는다)
    const time = vars(blockAfter(tokens, ':root[data-theme="time"] {'));
    for (const m of [light, darkSystem, time]) expect(m.get("--shade")).toMatch(/^color-mix\(in oklab, var\(--paper\)/);
    for (const m of [light, darkSystem]) for (const k of ["--lo", "--hi", "--edge"]) expect(m.get(k), k).toBeTruthy();
    expect(light.get("--font-serif")).toMatch(/^"LINE Seed Sans KR", "Wanted Sans Variable"/);
    expect(light.get("--font-sans")).toMatch(/^"LINE Seed Sans KR", "Wanted Sans Variable"/);
  });
});

describe("테마(밝은·어두운·시스템)", () => {
  it("주소창 색은 종이와 같고 index.html·theme.js·theme.ts 가 같은 값", () => {
    expect(THEME_COLOR.light).toBe(light.get("--paper"));
    expect(THEME_COLOR.dark).toBe(darkSystem.get("--paper"));
    const index = readFileSync(join(WEB, "index.html"), "utf8");
    expect(index).toContain(`content="${THEME_COLOR.light}" media="(prefers-color-scheme: light)"`);
    expect(index).toContain(`content="${THEME_COLOR.dark}" media="(prefers-color-scheme: dark)"`);
    const js = readFileSync(join(WEB, "public", "theme.js"), "utf8");
    expect(js).toContain(`"${THEME_COLOR.light}", "${THEME_COLOR.dark}"`);
    expect(js).toContain('"otto.theme"');
    expect(js).not.toContain("colorTheme");
  });
  it("색 테마 여러 벌은 없다", () => {
    expect(tokens).not.toContain("data-color-theme");
    expect(readFileSync(join(SRC, "ui", "theme.ts"), "utf8")).not.toMatch(/colorTheme|COLOR_THEME/);
  });
});

// J3-5: 앱이 열린 채 테마가 바뀔 때 지면 바탕과 sticky 머리·줄이 같은 --paper 로 한 번에 바뀐다.
// 옛 .shell 의 background-color 700ms 전이가 테마 변경에 끼어 바탕만 옛 색에 남아 줄무늬가 졌다.
describe("테마가 바뀌는 순간(얼룩 없음)", () => {
  const block = (css: string, sel: string) => blockAfter(css, sel);
  it(".shell 은 바탕색을 옮기지 않는다(§2.4 transform·opacity 만)", () => {
    const shell = readFileSync(join(SRC, "shell", "shell.css"), "utf8");
    expect(block(shell, "\n.shell {")).not.toMatch(/transition[^;]*(background|all)/);
  });
  it("--paper 를 칠하는 곳에 background 전이를 두지 않는다(design·shell·records)", () => {
    for (const f of [join("shell", "shell.css"), join("records", "book", "book.css"), join("design", "base.css"), join("design", "parts.css")]) {
      const css = readFileSync(join(SRC, f), "utf8");
      for (const m of css.matchAll(/\{([^{}]*)\}/g)) {
        const body = m[1]!;
        if (/background(-color)?:\s*var\(--paper\)/.test(body)) expect(body, f).not.toMatch(/transition:[^;]*background/);
      }
    }
  });
  it("base.css: <html data-theme-flip> 동안 모든 transition 을 끈다", () => {
    const base = readFileSync(join(import.meta.dirname, "base.css"), "utf8");
    expect(THEME_FLIP_ATTR).toBe("data-theme-flip");
    expect(base).toMatch(/:root\[data-theme-flip\] \*,[^{]*\{\s*transition: none !important;/);
  });
  it("holdThemeFlip: 표지를 달고 두 프레임 뒤 뗀다. 창이 없으면 바로 뗀다", () => {
    const attrs = new Set<string>();
    const frames: (() => void)[] = [];
    const win = { requestAnimationFrame: (f: () => void) => frames.push(f), getComputedStyle: () => ({ backgroundColor: "" }) };
    const doc = {
      documentElement: { setAttribute: (k: string) => attrs.add(k), removeAttribute: (k: string) => attrs.delete(k) },
      defaultView: win,
    } as unknown as Document;
    holdThemeFlip(doc);
    expect(attrs.has(THEME_FLIP_ATTR)).toBe(true);
    frames.shift()!();
    expect(attrs.has(THEME_FLIP_ATTR)).toBe(true);
    frames.shift()!();
    expect(attrs.has(THEME_FLIP_ATTR)).toBe(false);
    holdThemeFlip({ ...doc, defaultView: null } as unknown as Document);
    expect(attrs.has(THEME_FLIP_ATTR)).toBe(false);
  });
  it("watchSystemTheme: 시스템 밝은·어두운이 바뀌면 holdThemeFlip, 떼면 듣지 않는다", () => {
    const attrs = new Set<string>();
    let listener: (() => void) | null = null;
    const mq = { addEventListener: (_: string, f: () => void) => (listener = f), removeEventListener: () => (listener = null) };
    const win = {
      matchMedia: (q: string) => (expect(q).toBe("(prefers-color-scheme: dark)"), mq),
      requestAnimationFrame: () => 0,
      getComputedStyle: () => ({ backgroundColor: "" }),
    } as unknown as Window;
    (win as unknown as { document: unknown }).document = {
      documentElement: { setAttribute: (k: string) => attrs.add(k), removeAttribute: (k: string) => attrs.delete(k) },
      defaultView: win,
    };
    const off = watchSystemTheme(win);
    listener!();
    expect(attrs.has(THEME_FLIP_ATTR)).toBe(true);
    off();
    expect(listener).toBeNull();
  });
  it("main.tsx 가 시스템 테마 변경을 듣는다", () => {
    expect(readFileSync(join(SRC, "main.tsx"), "utf8")).toMatch(/watchSystemTheme\(\);/);
  });
});

describe("글꼴(§2.2)", () => {
  const pkg = JSON.parse(readFileSync(join(WEB, "package.json"), "utf8")) as { dependencies: Record<string, string> };
  it("LINE Seed 와 빈 기호를 맡는 Wanted Sans 만 묶고 옛 글꼴은 뺐다", () => {
    expect(pkg.dependencies["@fontsource-variable/noto-serif-kr"]).toBeUndefined();
    expect(pkg.dependencies["@fontsource-variable/newsreader"]).toBeUndefined();
    expect(pkg.dependencies["@fontsource/line-seed-sans-kr"]).toBe("5.2.1");
    expect(pkg.dependencies["wanted-sans"]).toBe("1.0.3");
    expect(pkg.dependencies.pretendard).toBeUndefined();
    expect(pkg.dependencies["@fontsource/gowun-batang"]).toBeUndefined();
  });
  it("라이선스(SIL OFL 1.1)를 함께 내고, 낡은 글꼴 라이선스는 지웠다", () => {
    const dir = join(WEB, "public", "fonts");
    for (const n of ["LINESeedKR", "WantedSans", "NanumGothicCoding"])
      expect(readFileSync(join(dir, `${n}-LICENSE.txt`), "utf8"), n).toContain("SIL Open Font License, Version 1.1");
    expect(readdirSync(dir).filter((f) => /Pretendard|Gowun|NotoSerif|Newsreader/.test(f))).toEqual([]);
  });
  it("main.tsx 가 글꼴 CSS 와 design.css 를 불러온다", () => {
    const main = readFileSync(join(SRC, "main.tsx"), "utf8");
    for (const s of ["@fontsource/line-seed-sans-kr/400.css", "@fontsource/line-seed-sans-kr/700.css", "@fontsource/nanum-gothic-coding/400.css", "wanted-sans/fonts/webfonts/variable/split/WantedSansVariable.css", "./design/design.css"])
      expect(main, s).toContain(`import "${s}"`);
    expect(main).not.toMatch(/pretendard|gowun/i);
  });
});

describe("글자 단계·움직임", () => {
  const type = readFileSync(join(import.meta.dirname, "type.css"), "utf8");
  it("단계 아홉, 크기는 일곱 안에서만, 굵기는 400·700 만(O-93)", () => {
    for (const t of ["numeral-xl", "display", "title", "lead", "body", "body-strong", "ui", "caption", "label"]) expect(type, t).toContain(`.t-${t} {`);
    const weights = new Set([...type.matchAll(/font-weight:\s*(\d+)/g)].map((m) => m[1]));
    expect([...weights].sort()).toEqual(["400", "700"]);
    expect(blockAfter(type, ".t-numeral-xl {")).toContain("font-size: 2.75rem");
    expect(blockAfter(type, ".t-display {")).toContain("font-size: 1.75rem");
  });
  // 화면 CSS 가 단계 밖 크기·굵기·모서리를 다시 들이지 못하게 모두 센다(O-93)
  const all = (dir: string): string[] => readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith(".css"));
  // cc-screen.css 의 대화 부분은 세션 대화 작업(O-94)이 옮긴다
  const css = all(SRC).filter((f) => f !== join("cc-screen", "cc-screen.css")).map((f) => [f, readFileSync(join(SRC, f), "utf8").replace(/\/\*[^]*?\*\//g, "")] as const);
  it("글자 크기는 12 · 14 · 16 · 20 · 28 · 44 · 96 뿐, 굵기는 400 · 700 뿐", () => {
    const SIZE = /^(0\.75|0\.875|1|1\.25|1\.75|2\.75|6)rem$|^(12|14|16|18|20|28)px$|^0?\.\d+em$|^0$|^inherit$|^var\(|^min\(6rem,|^min\(2\.75rem,/;
    for (const [f, t] of css) {
      for (const m of t.matchAll(/(?<![-\w])font-size:\s*([^;}]+)/g)) expect(m[1]!.trim(), f).toMatch(SIZE);
      for (const m of t.matchAll(/(?<![-\w])font:\s*([^;}]+)/g)) if (m[1]!.trim() !== "inherit") expect(m[1]!, f).toMatch(/^(400|700) (0\.75|0\.875|1|1\.25|1\.75|2\.75|6)rem\//);
      for (const m of t.matchAll(/font-weight:\s*([^;}]+)/g)) expect(["400", "700", "inherit"], f).toContain(m[1]!.trim());
    }
  });
  it("모서리는 토큰만 쓴다(2~4px 는 막대·칸 눈금 같은 작은 표시뿐)", () => {
    for (const [f, t] of css) for (const m of t.matchAll(/border-radius:\s*([^;}]+)/g)) for (const v of m[1]!.trim().split(/\s+(?![^(]*\))/)) expect(v, f).toMatch(/^(0|inherit|[234]px|var\(--r-(0|1|2|3|4|round)(, \d+px)?\))$/);
  });
  it("한글에 벌린 자간을 주지 않는다", () => {
    for (const [f, t] of css) expect(t, f).not.toMatch(/letter-spacing:\s*0?\.0*[1-9]/);
  });
  it("motion.css 의 지속·곡선이 spring.ts MOTION 과 같다", () => {
    const motion = vars(blockAfter(readFileSync(join(import.meta.dirname, "motion.css"), "utf8"), ":root {"));
    for (const [k, v] of Object.entries(MOTION)) {
      const ms = motion.get(`--m-${k}-d`)!;
      expect(ms.endsWith("ms") ? Number(ms.slice(0, -2)) : Number(ms.slice(0, -1)) * 1000, k).toBe(v.ms);
      expect(motion.get(`--m-${k}-e`), k).toBe(v.ease);
    }
  });
});

// 화면 CSS 는 색 값을 직접 쓰지 않는다(§2). design/ 밖에 이미 있던 것(기록 색 정의 등)만 남기고 더 늘지 않게 센다.
describe("design/ 밖 CSS 의 직접 색", () => {
  const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : n.endsWith(".css") ? [join(dir, n)] : []));
  it("hex·rgb 색 줄 수가 갈아타기 전보다 늘지 않는다", () => {
    const BASE: Record<string, number> = { "cc-screen/drafts.css": 1, "records/records-space.css": 87 };
    const count: Record<string, number> = {};
    for (const p of files(SRC)) {
      const rel = p.slice(SRC.length + 1);
      if (rel.startsWith("design/")) continue;
      const n = readFileSync(p, "utf8")
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => !l.startsWith("/*") && !l.startsWith("*") && /#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(l)).length;
      if (n) count[rel] = n;
    }
    for (const [f, n] of Object.entries(count)) expect(n, f).toBeLessThanOrEqual(BASE[f] ?? 0);
  });
  it("낡은 전역 CSS 파일은 없다", () => {
    for (const f of ["styles.css", "frame.css", "otto.css", "otto-screens.css", "color-themes.css", "ui/ui.css"]) expect(() => statSync(join(SRC, f)), f).toThrow();
  });
});

describe("바깥 글꼴·CDN 없음, 가짜 데이터는 웹 번들 밖", () => {
  const all = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? all(p) : [p];
    });
  const src = all(SRC).filter((f) => /\.(tsx?|css)$/.test(f) && !/\.test\.tsx?$/.test(f));
  it("index.html·vite.config·src 에 바깥 글꼴·CDN 주소가 없다", () => {
    const cdn = /fonts\.googleapis|fonts\.gstatic|cdn\.jsdelivr|unpkg\.com|cdnjs\./;
    for (const f of [join(WEB, "index.html"), join(WEB, "vite.config.ts"), ...src]) expect(readFileSync(f, "utf8"), f).not.toMatch(cdn);
  });
  it("src 는 mock/ 을 가져오지 않는다", () => {
    for (const f of src) expect(readFileSync(f, "utf8"), f).not.toMatch(/from\s+["'][./]*mock\//);
  });
});
