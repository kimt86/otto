import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// 소스 검사만 한다. 스크립트를 실행하지 않고 모모 폴더에도 쓰지 않는다.
const src = readFileSync(new URL("../../../../scripts/momo-schema-snapshot.mjs", import.meta.url), "utf8");

describe("momo-schema-snapshot.mjs", () => {
  it("메모리 DB 만 열고 모모 데이터 경로·인자를 쓰지 않는다", () => {
    expect(src).toContain('new DatabaseSync(":memory:")');
    expect((src.match(/new DatabaseSync\(/g) ?? []).length).toBe(1);
    expect(src).not.toContain("data/");
    expect(src).not.toContain("momo.db");
    expect(src).not.toMatch(/process\.argv|process\.env/);
  });

  it("모모 쪽은 읽기만 한다(쓰기는 OTTO 고정본 한 곳)", () => {
    expect((src.match(/writeFileSync\(/g) ?? []).length).toBe(1);
    expect(src).toContain("writeFileSync(OUT");
  });
});
