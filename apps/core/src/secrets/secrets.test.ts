import { describe, expect, it } from "vitest";
import { MemorySecrets } from "../memory-secrets.ts";
// keychain 구현은 시험에서 부르지 않는다(실제 Keychain 을 건드림). 이름 머리만 소스로 확인한다.
import { readFileSync } from "node:fs";

describe("메모리 비밀 저장소", () => {
  it("set/get/delete", async () => {
    const s = new MemorySecrets();
    expect(await s.get("otto-test")).toBeUndefined();
    await s.set("otto-test", "값");
    expect(await s.get("otto-test")).toBe("값");
    await s.delete("otto-test");
    expect(await s.get("otto-test")).toBeUndefined();
  });
});

describe("keychain 소스 검사", () => {
  it("계정 이름이 otto 이고 모모 이름이 없다", () => {
    const src = readFileSync(new URL("./keychain.ts", import.meta.url), "utf8");
    expect(src).toContain('const ACCOUNT = "otto"');
    expect(src).not.toMatch(/@momo\/|"momo"/);
  });
});
