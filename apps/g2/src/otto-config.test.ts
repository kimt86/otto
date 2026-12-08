import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const read = (f: string) => readFileSync(path.join(root, f), "utf8");

describe("OTTO 설정", () => {
  it("빌드 설정의 서버 주소가 wss://otto-api.akadia.app 로 시작한다(모모 주소가 없다)", () => {
    expect(read("src/main.ts")).toMatch(/\?\? "wss:\/\/otto-api\.akadia\.app\/g2\/stream"/);
    // 변수 이름: 새 이름(VITE_OTTO_G2_URL·__ottoServer)을 먼저 읽고 옛 이름도 받는다
    const main = read("src/main.ts");
    expect(main.indexOf("VITE_OTTO_G2_URL")).toBeGreaterThan(-1);
    expect(main.indexOf("VITE_OTTO_G2_URL")).toBeLessThan(main.indexOf("VITE_MOMO_G2_URL"));
    expect(main.indexOf("__ottoServer")).toBeLessThan(main.indexOf("__momoServer"));
    expect(read("src/shell.ts").indexOf("VITE_OTTO_G2_HTTP")).toBeLessThan(read("src/shell.ts").indexOf("VITE_MOMO_G2_HTTP"));
    expect(read("src/shell.ts")).toContain('"https://otto-api.akadia.app"');
    const app = JSON.parse(read("app.json")) as { name: string; package_id: string; permissions: { name: string; whitelist?: string[] }[] };
    expect(app.name).toBe("OTTO");
    expect(app.package_id).toBe("app.akadia.otto");
    expect(app.permissions.find((p) => p.name === "network")!.whitelist).toEqual(["https://otto-api.akadia.app"]);
    for (const f of ["src/main.ts", "src/shell.ts", "src/update.ts", "app.json", "index.html"]) expect(read(f)).not.toContain("momo-api");
  });

  it("한 화면 그림 칸이 4개를 넘지 않는다(SDK 한도, 넘으면 글라스가 화면을 안 받는다)", () => {
    const block = /const ICONS: IconChannel\[\] = \[([\s\S]*?)\n\];/.exec(read("src/main.ts"))![1]!;
    const n = [...block.matchAll(/^\s*\{ id: \d+, name:/gm)].length;
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThanOrEqual(4);
  });
});

describe("vite build", () => {
  const out = mkdtempSync(path.join(tmpdir(), "otto-g2-build-"));
  afterAll(() => rmSync(out, { recursive: true, force: true }));
  it("임시 outDir 에서 성공하고 version.json 이 나온다", { timeout: 120_000 }, () => {
    execFileSync("pnpm", ["exec", "vite", "build", "--outDir", out, "--emptyOutDir"], { cwd: root, stdio: "pipe" });
    const files = readdirSync(out);
    expect(files).toContain("index.html");
    expect(files).toContain("version.json");
  });
});
