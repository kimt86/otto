// 웹 바탕 빌드 시험(U16): 임시 outDir 로 vite build 를 돌려 manifest 이름이 OTTO 인지, 서비스 워커가 ?fresh= 를 폴백에서 빼는지,
// 테마가 별색과 글자 여섯 단계 토큰을 내는지 본다. 운영 apps/web/dist 는 건드리지 않는다(모모 NOTES 34행).
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build } from "vite";
import { COLOR_THEMES, DEFAULT_COLOR_THEME, appTokens, colorThemesCss } from "./ui/color-theme.ts";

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

  it("들은 것 화면 css(talks·talks-day·g2-live·heard-home)가 묶음에 들어간다(U43 — 복사만 하고 import 를 빠뜨리지 않게)", () => {
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith(".css") ? [join(d, e.name)] : []));
    const css = walk(out).map((f) => readFileSync(f, "utf8")).join("\n");
    for (const sel of [".tkl-glass", ".tkl-more__btn", ".tk-item__guess", ".tks-all", ".glv-head", ".hsec"]) expect(css, sel).toContain(sel);
  });
});

describe("테마 토큰", () => {
  it("기본은 별색 테마이고 별색은 테마 목록·생성 CSS 에 있다", () => {
    expect(DEFAULT_COLOR_THEME).toBe("spot");
    expect(COLOR_THEMES.some((t) => t.id === "spot")).toBe(true);
    expect(colorThemesCss()).toContain('data-color-theme="spot"');
    const spot = COLOR_THEMES.find((t) => t.id === "spot")!;
    expect(appTokens(spot.light, false, spot.dark)["--accent"]).toBe("#c40062");
  });

  it("글자 크기 여섯 단계(--fs-1~6)가 styles.css 에 정의돼 있다", () => {
    const css = readFileSync(join(WEB, "src/styles.css"), "utf8");
    for (let i = 1; i <= 6; i++) expect(css).toMatch(new RegExp(`--fs-${i}:\\s*\\d+px;`));
    expect(css).not.toMatch(/--fs-7:/);
  });
});
