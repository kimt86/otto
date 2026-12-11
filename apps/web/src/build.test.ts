// 웹 바탕 빌드 시험(U16): 임시 outDir 로 vite build 를 돌려 manifest 이름이 OTTO 인지, 서비스 워커가 ?fresh= 를 폴백에서 빼는지,
// 새 디자인 토큰·글꼴이 묶음에 들어가는지 본다. 운영 apps/web/dist 는 건드리지 않는다(모모 NOTES 34행).
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build } from "vite";

const WEB = fileURLToPath(new URL("..", import.meta.url));
let out = "";

describe("vite build (임시 outDir)", () => {
  beforeAll(async () => {
    out = mkdtempSync(join(tmpdir(), "otto-web-build-"));
    await build({ root: WEB, configFile: join(WEB, "vite.config.ts"), logLevel: "silent", build: { outDir: out, emptyOutDir: true } });
  }, 120_000);
  afterAll(() => {
    if (out) rmSync(out, { recursive: true, force: true });
  });

  it("manifest 의 name·short_name 이 OTTO 이고 바로가기는 새 탭 경로다", () => {
    const m = JSON.parse(readFileSync(join(out, "manifest.webmanifest"), "utf8"));
    expect(m.name).toBe("OTTO");
    expect(m.short_name).toBe("OTTO");
    expect(JSON.stringify(m)).not.toMatch(/모모|momo/i);
    expect(m.shortcuts.map((s: { url: string }) => s.url)).toEqual(["/#/today", "/#/plan", "/#/records", "/#/workshop"]);
  });

  it("manifest 아이콘: 192·512 와 따로 그린 마스크 512, 파일이 dist 에 있다(O-35)", () => {
    const m = JSON.parse(readFileSync(join(out, "manifest.webmanifest"), "utf8"));
    const icons = m.icons as { src: string; sizes: string; purpose?: string }[];
    expect(icons.map((i) => `${i.src.split("?")[0]} ${i.sizes} ${i.purpose ?? "any"}`)).toEqual([
      "/icons/icon-192.png 192x192 any",
      "/icons/icon-512.png 512x512 any",
      "/icons/icon-maskable-512.png 512x512 maskable",
    ]);
    for (const f of ["icon-192.png", "icon-512.png", "icon-maskable-512.png", "icon-180.png", "icon.svg", "favicon-16.png", "favicon-32.png", "badge-96.png"]) {
      expect(readFileSync(join(out, "icons", f)).length, f).toBeGreaterThan(0);
    }
  });

  it("서비스 워커는 ?fresh= 주소와 /api/ 를 index.html 폴백에서 뺀다(모모 NOTES 36행)", () => {
    const sw = readdirSync(out).find((f) => f === "sw.js")!;
    const text = readFileSync(join(out, sw), "utf8");
    expect(text).toMatch(/fresh=/);
    expect(text).toMatch(/\\\/api\\\//);
  });

  it("version.json 과 index.html 이 나오고 제목이 OTTO 다", () => {
    expect(JSON.parse(readFileSync(join(out, "version.json"), "utf8"))).toHaveProperty("sha");
    const html = readFileSync(join(out, "index.html"), "utf8");
    expect(html).toContain("<title>OTTO</title>");
    expect(html).not.toContain("모모");
  });

  it("들은 것 화면 css(heard/heard.css)가 묶음에 들어간다(import 를 빠뜨리지 않게)", () => {
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith(".css") ? [join(d, e.name)] : []));
    const css = walk(out).map((f) => readFileSync(f, "utf8")).join("\n");
    for (const sel of [".heard-listen__button", ".heard-stage__captions", ".heard-leaf", ".heard-talk__title", ".heard-set__row"]) expect(css, sel).toContain(sel);
  });

  describe("디자인 토큰·글꼴이 묶음에 들어간다(docs/design.md §2)", () => {
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
    it("종이·인주 토큰과 글자 단계, 세 글꼴 이름이 css 에 있고 Pretendard·Gowun Batang 은 없다", () => {
      const css = walk(out).filter((f) => f.endsWith(".css")).map((f) => readFileSync(f, "utf8")).join("\n");
      expect(css).toMatch(/--paper:\s*#f5f2ea/i);
      expect(css).toMatch(/--seal:\s*#b4391e/i);
      for (const t of [".t-numeral-xl", ".t-display", ".t-lead", ".t-label"]) expect(css, t).toContain(t);
      for (const f of ["Noto Serif KR Variable", "Newsreader Variable", "Wanted Sans Variable"]) expect(css, f).toContain(f);
      expect(css).not.toMatch(/Pretendard|Gowun Batang/);
    });
    it("글꼴은 woff2 조각으로만 나온다", () => {
      const fonts = walk(out).filter((f) => /\.(woff2?|ttf|otf)$/.test(f));
      expect(fonts.length).toBeGreaterThan(0);
      expect(fonts.filter((f) => !f.endsWith(".woff2"))).toEqual([]);
    });
  });
});
