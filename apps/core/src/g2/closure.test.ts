// U11 import 닫힘: 이 단위의 g2 파일은 g2/service·api·main 을 import 하지 않는다(안경 서비스는 U14b).
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const U11 = ["stream", "sound", "silero", "vadshadow", "soniox", "sonioxline", "captions", "filter", "languages", "translate", "translations", "qwen", "rolling", "segmenter"];

describe("U11 g2 파일 import 닫힘", () => {
  it("g2/service·api·main·modules 를 import 하지 않는다(시험 파일 포함)", () => {
    const dir = import.meta.dirname;
    const files = readdirSync(dir).filter((f) => U11.some((n) => f === `${n}.ts` || f === `${n}.test.ts`));
    expect(files.length).toBeGreaterThanOrEqual(U11.length);
    for (const f of files) {
      const src = readFileSync(path.join(dir, f), "utf8");
      expect(src, f).not.toMatch(/from "\.\/service\.ts"|from "\.\.\/api\/|from "\.\.\/main\.ts"|from "\.\.\/modules\//);
    }
  });
  it("dictate.ts 도 g2/service 를 import 하지 않는다", () => {
    const src = readFileSync(path.join(import.meta.dirname, "../dictate.ts"), "utf8");
    expect(src).not.toMatch(/g2\/service/);
  });
});
