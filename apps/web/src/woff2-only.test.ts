// 빌드에서 글꼴은 woff2 만 낸다(리디자인 S2c — S1 빌드는 옛 woff 376개를 같이 내 dist 가 17.4MB).
import { readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { stripWoff, woff2Only } from "./woff2-only.ts";

const require = createRequire(import.meta.url);
const read = (spec: string) => readFileSync(require.resolve(spec), "utf8");

describe("글꼴 woff2 만", () => {
  it("woff 대체 줄만 지우고 woff2 줄·unicode-range 는 그대로", () => {
    const one = "src: url(./files/a-0-400-normal.woff2) format('woff2'), url(./files/a-0-400-normal.woff) format('woff');";
    expect(stripWoff(one)).toBe("src: url(./files/a-0-400-normal.woff2) format('woff2');");
    expect(stripWoff('src: url("x.woff2") format("woff2"), url("x.woff") format("woff");')).toBe('src: url("x.woff2") format("woff2");');
  });

  it("앱이 쓰는 @fontsource CSS 전부: 지운 뒤 woff 0개, woff2 수는 그대로", () => {
    for (const spec of ["@fontsource/line-seed-sans-kr/400.css", "@fontsource/line-seed-sans-kr/700.css", "@fontsource/nanum-gothic-coding/400.css", "@fontsource/nanum-gothic-coding/700.css"]) {
      const css = read(spec);
      const woff2 = css.match(/\.woff2\)/g)?.length ?? 0;
      expect(woff2, spec).toBeGreaterThan(0);
      const out = stripWoff(css);
      expect(out.match(/\.woff\)/g), spec).toBeNull();
      expect(out.match(/\.woff2\)/g)?.length, spec).toBe(woff2);
    }
  });

  it("고정폭 글꼴은 앱이 켜질 때 표만 싣고 조각으로 받는다(O-93): 라틴 조각 20KB 아래, 조각마다 unicode-range, 굵기 하나", () => {
    const main = readFileSync(new URL("./main.tsx", import.meta.url), "utf8");
    expect(main).toContain('import "@fontsource/nanum-gothic-coding/400.css"');
    expect(main).not.toContain("nanum-gothic-coding/700.css");
    const css = read("@fontsource/nanum-gothic-coding/400.css");
    expect(css.match(/unicode-range:/g)?.length).toBe(css.match(/@font-face/g)?.length);
    const size = statSync(require.resolve("@fontsource/nanum-gothic-coding/files/nanum-gothic-coding-latin-400-normal.woff2")).size;
    expect(size).toBeLessThan(20_000);
  });

  it("플러그인은 @fontsource CSS 에만 손댄다", () => {
    const p = woff2Only() as unknown as { transform: (code: string, id: string) => { code: string } | null };
    const css = "src: url(a.woff2) format('woff2'), url(a.woff) format('woff');";
    expect(p.transform(css, "/x/node_modules/@fontsource/nanum-gothic-coding/400.css")?.code).toBe("src: url(a.woff2) format('woff2');");
    expect(p.transform(css, "/x/src/styles.css")).toBeNull();
  });
});
