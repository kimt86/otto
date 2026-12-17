import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readKinds, SessionKinds } from "./session-kind.ts";

describe("백그라운드 세션 가리기", () => {
  it("sessions 폴더의 kind 를 읽고, 깨진 파일과 다른 이름은 건너뛴다", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "otto-kinds-"));
    writeFileSync(path.join(dir, "1.json"), JSON.stringify({ pid: 1, sessionId: "a", kind: "interactive" }));
    writeFileSync(path.join(dir, "2.json"), JSON.stringify({ pid: 2, sessionId: "b", kind: "bg" }));
    writeFileSync(path.join(dir, "3.json"), "{쓰는 중");
    writeFileSync(path.join(dir, "x.json"), JSON.stringify({ sessionId: "c", kind: "bg" }));
    expect([...readKinds(dir)].sort()).toEqual([
      ["a", "interactive"],
      ["b", "bg"],
    ]);
    expect(readKinds(path.join(dir, "없음")).size).toBe(0);
  });

  it("본 세션은 기억하고, 모르는 세션만 다시 읽는다", () => {
    let reads = 0;
    let files = new Map([["a", "interactive"]]);
    const k = new SessionKinds(() => {
      reads++;
      return files;
    });
    expect(k.isBackground("a")).toBe(false);
    expect(k.isBackground("a")).toBe(false);
    expect(reads).toBe(1);
    expect(k.isBackground("b")).toBe(false); // 아직 파일 없음 → 칸을 믿는다
    files = new Map([["b", "bg"]]);
    expect(k.isBackground("b")).toBe(true);
    expect(k.isBackground("")).toBe(false);
    expect(reads).toBe(3);
  });
});
