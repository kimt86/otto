import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStore } from "./store.ts";

let dir: string;
let store: MemoryStore;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "otto-mem-"));
  store = new MemoryStore(dir);
});

describe("MemoryStore", () => {
  it("쓰고 읽고 목록에 나온다", () => {
    store.write("profile", "# profile\n- 이름: 홍길동");
    expect(store.read("profile")).toBe("# profile\n- 이름: 홍길동\n");
    expect(store.list()).toEqual(["profile"]);
  });

  it("append 는 파일이 없으면 제목을 만들고 줄을 덧붙인다", () => {
    store.append("preferences", "- 답변은 짧게");
    store.append("preferences", "- 존댓말");
    expect(store.read("preferences")).toBe("# preferences\n- 답변은 짧게\n- 존댓말\n");
  });

  it("사람이 직접 고친 파일 내용이 그대로 snapshot 에 반영된다", () => {
    store.write("profile", "옛 내용");
    writeFileSync(path.join(dir, "profile.md"), "# profile\n- 직접 고침\n");
    expect(store.snapshot()).toContain("- 직접 고침");
    expect(store.snapshot()).not.toContain("옛 내용");
  });

  it("경로 탈출·잘못된 이름은 거부", () => {
    for (const bad of ["../etc/passwd", "a/b", "Profile", "", ".hidden", "a".repeat(49)]) {
      expect(() => store.write(bad, "x")).toThrow();
    }
  });

  it("규칙에 맞지 않는 파일은 목록에서 무시", () => {
    writeFileSync(path.join(dir, "Notes.md"), "x");
    writeFileSync(path.join(dir, "ok.txt"), "x");
    store.write("ok", "y");
    expect(store.list()).toEqual(["ok"]);
  });

  it("없는 메모리 읽기는 undefined, 삭제는 false", () => {
    expect(store.read("nope")).toBeUndefined();
    expect(store.delete("nope")).toBe(false);
  });

  it("쓰기 후 임시 파일이 남지 않는다", () => {
    store.write("a", "1");
    expect(readFileSync(path.join(dir, "a.md"), "utf8")).toBe("1\n");
    expect(store.list()).toEqual(["a"]);
  });
});
