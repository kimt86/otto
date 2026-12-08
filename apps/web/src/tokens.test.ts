// 디자인 토큰(styles.css :root)·글꼴·테마 규칙(리디자인 S1).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { THEME_COLOR } from "./ui/theme.ts";

const WEB = join(import.meta.dirname, "..");
const css = readFileSync(join(import.meta.dirname, "styles.css"), "utf8");

/** 선택자 블록 안의 --이름: 값 */
function vars(block: string): Map<string, string> {
  return new Map([...block.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
}
function blockAfter(marker: string, from = 0): string {
  const i = css.indexOf(marker, from);
  if (i < 0) throw new Error(`없음: ${marker}`);
  const open = css.indexOf("{", i);
  let depth = 0;
  for (let j = open; j < css.length; j++) {
    if (css[j] === "{") depth++;
    if (css[j] === "}" && --depth === 0) return css.slice(open + 1, j);
  }
  throw new Error("닫는 괄호 없음");
}

const light = vars(blockAfter(":root {"));
const darkSystem = vars(blockAfter(':root:not([data-theme="light"]) {'));
const darkManual = vars(blockAfter(':root[data-theme="dark"] {'));
const phone = vars(blockAfter(":root {", css.indexOf("@media (max-width: 899px)")));

const COLOR_TOKENS = [
  "--bg", "--surface", "--surface-2", "--surface-3", "--border", "--border-strong", "--text", "--text-2", "--text-3",
  "--accent", "--accent-hover", "--accent-soft", "--accent-text", "--accent-ink",
  "--blue", "--blue-soft", "--green", "--green-soft", "--amber", "--amber-soft", "--red", "--red-soft", "--gray", "--gray-soft",
  "--code-bg", "--overlay", "--shadow-sm", "--shadow", "--shadow-lg", "--ring",
];

describe("디자인 토큰", () => {
  it("설계서 §4.1 체계: 면 3단·선 2단·글 3단·주 색·상태 5색과 soft 짝·코드·터미널·모서리·그림자·간격·글자 크기", () => {
    for (const t of [...COLOR_TOKENS, "--term-bg", "--term-bar", "--term-line", "--term-text", "--term-dim", "--term-hover", "--r-sm", "--r", "--r-lg", "--font", "--mono", "--fs-body", "--fs-kpi", "--sp-page", "--h-ctl"])
      expect(light.has(t), t).toBe(true);
    expect(light.get("--accent")).toBe("#c40062");
    expect(darkSystem.get("--accent")).toBe("#ff70b2");
    expect([light.get("--r-sm"), light.get("--r"), light.get("--r-lg")]).toEqual(["7px", "10px", "14px"]);
    expect(light.get("--font")).toMatch(/^"Pretendard Variable"/);
  });

  it("다크 값은 시스템 다크와 손으로 고른 다크 두 곳에 같은 값, 색 토큰은 빠짐없이", () => {
    expect(Object.fromEntries(darkManual)).toEqual(Object.fromEntries(darkSystem));
    for (const t of COLOR_TOKENS) expect(darkSystem.has(t), t).toBe(true);
  });

  it("옛 이름은 새 토큰을 가리키는 별칭으로 남아 있다(지금 화면이 깨지지 않게)", () => {
    expect(light.get("--ink")).toBe("var(--text)");
    expect(light.get("--ink-soft")).toBe("var(--text-2)");
    expect(light.get("--line")).toBe("var(--border)");
    expect(light.get("--plum")).toBe("var(--accent-ink)");
    expect(light.get("--plum-tint")).toBe("var(--accent-soft)");
    expect(light.get("--danger")).toBe("var(--red)");
    expect(light.get("--warn")).toBe("var(--amber)");
    expect(light.get("--font-ui")).toBe("var(--font)");
    expect(light.has("--on-plum") && darkSystem.has("--on-plum")).toBe(true);
  });

  it("글자 크기는 여섯 단계, 모서리는 넷 + 알약 — 옛 이름은 모두 그 단계의 별칭(12-04)", () => {
    expect(["--fs-1", "--fs-2", "--fs-3", "--fs-4", "--fs-5", "--fs-6"].map((t) => light.get(t))).toEqual(["22px", "17px", "15px", "13px", "12px", "11px"]);
    const sizes = [...light].filter(([k]) => k.startsWith("--fs-") && !/^--fs-[1-6]$/.test(k));
    expect(sizes.length).toBe(16);
    for (const [k, v] of sizes) expect(v, k).toMatch(/^var\(--fs-[1-6]\)$/);
    expect(["--r-sm", "--r", "--r-lg", "--r-bubble", "--r-pill"].map((t) => light.get(t))).toEqual(["7px", "10px", "14px", "18px", "999px"]);
    expect([light.get("--r-xl"), light.get("--r-menu")]).toEqual(["var(--r-lg)", "var(--r-lg)"]);
  });

  it("폰(<900px): 본문·입력 16px, 누르는 칸 44px", () => {
    // 12-04: 본문 단계(--fs-3)가 16px — 본문·입력은 그 단계의 별칭
    expect(phone.get("--fs-3")).toBe("16px");
    expect(light.get("--fs-input")).toBe("var(--fs-3)");
    expect(phone.get("--h-ctl")).toBe("44px");
    expect(phone.get("--h-ctl-sm")).toBe("44px");
    expect(light.get("--fs-body")).toBe("var(--fs-3)");
    expect(light.get("--fs-3")).toBe("15px");
    expect(light.get("--h-ctl")).toBe("34px");
    expect(light.get("--h-ctl-sm")).toBe("28px");
  });

  it("주소창 색(theme-color)은 앱 바탕과 같고, index.html·theme.js·theme.ts 가 같은 값", () => {
    expect(THEME_COLOR.light).toBe(light.get("--bg"));
    expect(THEME_COLOR.dark).toBe(darkSystem.get("--bg"));
    const index = readFileSync(join(WEB, "index.html"), "utf8");
    expect(index).toContain(`content="${THEME_COLOR.light}" media="(prefers-color-scheme: light)"`);
    expect(index).toContain(`content="${THEME_COLOR.dark}" media="(prefers-color-scheme: dark)"`);
    expect(index).toContain('<script src="/theme.js"></script>');
    const js = readFileSync(join(WEB, "public", "theme.js"), "utf8");
    // 12-03 색 테마: theme.js 는 styles.css 기본 바탕 대신 테마별 바탕을 넣는다(값이 같은지는 ui/color-theme.test.ts)
    expect(js).toContain('"otto.theme"');
    expect(js).toContain('"otto.colorTheme"');
  });
});

describe("바깥 글꼴·CDN 없음, 가짜 데이터는 웹 번들 밖", () => {
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? files(p) : [p];
    });
  const src = files(join(WEB, "src")).filter((f) => /\.(tsx?|css)$/.test(f) && !/\.test\.tsx?$/.test(f));

  it("index.html·vite.config·src 에 바깥 글꼴·CDN 주소가 없다", () => {
    const cdn = /fonts\.googleapis|fonts\.gstatic|cdn\.jsdelivr|unpkg\.com|cdnjs\./;
    for (const f of [join(WEB, "index.html"), join(WEB, "vite.config.ts"), ...src]) expect(readFileSync(f, "utf8"), f).not.toMatch(cdn);
  });

  it("src 는 mock/ 을 가져오지 않는다(운영 번들에 가짜 데이터가 안 들어감)", () => {
    for (const f of src) expect(readFileSync(f, "utf8"), f).not.toMatch(/from\s+["'][./]*mock\//);
  });

  it("글꼴 라이선스(SIL OFL 1.1)를 함께 낸다", () => {
    for (const n of ["Pretendard", "GowunBatang", "NanumGothicCoding"])
      expect(readFileSync(join(WEB, "public", "fonts", `${n}-LICENSE.txt`), "utf8"), n).toContain("SIL Open Font License, Version 1.1");
  });
});

// 12-04 리디자인 5단위: 직접 값이 다시 늘지 않게 — 남긴 곳(까닭이 있는 것)만 세어 둔다
describe("CSS 직접 값(토큰 밖)은 남긴 곳만", () => {
  const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : n.endsWith(".css") ? [join(dir, n)] : []));
  const lines = files(import.meta.dirname).flatMap((p) =>
    readFileSync(p, "utf8").split("\n").map((l, i) => ({ at: `${p.slice(import.meta.dirname.length + 1)}:${i + 1}`, l: l.trim() })).filter((x) => !x.l.startsWith("--") && !x.l.startsWith("/*") && !x.l.startsWith("*")),
  );
  it("직접 글자 크기 16곳: 큰 숫자·첫 문장(여섯 단계 밖), 안경 화면 그림(SVG 단위), 화자 그림, 아이콘 줄의 11px 밑 글자", () => {
    const hits = lines.filter((x) => /font-size: [0-9.]+(px|rem)/.test(x.l)).map((x) => x.at.replace(/:\d+$/, ""));
    // 화면이 아직 안 옮겨 온 파일(사용량 화면·가계부 등)은 없을 수 있다 — 허용 목록의 부분집합이고, 파일마다 허용 수를 넘지 않으면 된다
    const allowed = ["accounts.css", "cc-screen/usage.css", "cc-screen/usage.css", "frame.css", "frame.css", "frame.css", "g2-live.css", "heard-home.css", "home.css", "records/ledger/ledger.css", "styles.css", "styles.css", "styles.css", "styles.css", "styles.css", "styles.css", "records/videos/videos.css"];
    const left = [...allowed];
    const extra = hits.filter((h) => {
      const i = left.indexOf(h);
      if (i < 0) return true;
      left.splice(i, 1);
      return false;
    });
    expect(extra).toEqual([]);
  });
  it("모서리: 값 하나짜리 직접 px 는 없다(꼬리 달린 말풍선·한쪽만 둥근 것 8곳만 여러 값)", () => {
    expect(lines.filter((x) => /border-radius: [0-9.]+px;/.test(x.l))).toEqual([]);
    expect(lines.filter((x) => /border-radius: [^v;]*[0-9]px/.test(x.l))).toHaveLength(8);
  });
  it("고정 색: 가림 그라디언트 #000 둘과 시안 미리보기 흰 바탕 하나뿐(color-themes.css 는 생성 파일)", () => {
    const hits = lines.filter((x) => !x.at.startsWith("color-themes.css") && /#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(x.l)).map((x) => x.at.replace(/:\d+$/, ""));
    expect(hits.sort()).toEqual(["cc-screen/drafts.css", "styles.css", "styles.css"]);
  });
});


// F3-2: --accent-text 는 「꽉 찬 강조 바탕 위 글자」 전용. 글자색으로 쓰려면 같은 규칙에 강조 바탕이 있어야 한다.
function allCss(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? allCss(p) : p.endsWith(".css") ? [p] : [];
  });
}

describe("--accent-text 쓰임 (F3-2)", () => {
  const FILL = /background[a-z-]*:\s*var\(--(accent|accent-hover)\)/;
  it("color: var(--accent-text…) 규칙은 같은 규칙에 꽉 찬 강조 바탕이 있다", () => {
    const bad: string[] = [];
    for (const f of allCss(join(WEB, "src"))) {
      const text = readFileSync(f, "utf8");
      for (const m of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const body = m[2]!;
        if (/(^|[;\s])color:\s*var\(--accent-text/.test(body) && !FILL.test(body)) bad.push(`${f.slice(WEB.length)} ${m[1]!.trim()}`);
      }
    }
    expect(bad).toEqual([]);
  });
  it("밝은·어두운·별색 테마 모두 --accent-ink 가 정의돼 있다", () => {
    expect(light.has("--accent-ink")).toBe(true);
    expect(darkSystem.has("--accent-ink")).toBe(true);
    expect(darkManual.has("--accent-ink")).toBe(true);
    const themes = readFileSync(join(WEB, "src", "color-themes.css"), "utf8");
    const inks = themes.match(/--accent-ink:\s*#[0-9a-f]{6};/gi) ?? [];
    const texts = themes.match(/--accent-text:\s*#[0-9a-f]{6};/gi) ?? [];
    expect(inks.length).toBe(texts.length);
    expect(inks.length).toBeGreaterThan(0);
  });
});
