// 세션 메모 파일(11-26): .momo/memos 안 .md 만, 새로 만들기·덮어쓰기(base)·이름 바꾸기·휴지통, git info/exclude, 링크 거절
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { RelayToCore } from "@otto/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { answerMemo, type MemoCommand } from "./memo.ts";

let root = "";
let outside = "";
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const ask = async (m: Omit<MemoCommand, "t" | "cmdId" | "cwd">, cwd = root) => {
  const r = await answerMemo({ t: "memo", cmdId: "c1", cwd, ...m });
  // core 가 받는 모양 그대로인지
  expect(RelayToCore.safeParse(r).success).toBe(true);
  return r;
};

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "memo-")));
  outside = realpathSync(mkdtempSync(path.join(tmpdir(), "memo-out-")));
  execFileSync("git", ["init", "-q", root]);
  mkdirSync(path.join(root, "sub"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
});

describe("세션 메모 파일", () => {
  it("폴더가 없으면 빈 목록, 처음 만들 때 폴더와 git info/exclude 줄을 만들고 git status 에 안 보인다", async () => {
    expect(await ask({ op: "list" })).toMatchObject({ ok: true, status: "ok", items: [] });
    // 하위 폴더에서 띄운 세션도 저장소 뿌리에 둔다
    const made = await ask({ op: "write", name: "할 일.md", text: "# 할 일\n- 하나\n", base: null }, path.join(root, "sub"));
    expect(made).toMatchObject({ ok: true, status: "ok", name: "할 일.md", sha256: sha("# 할 일\n- 하나\n") });
    expect(readFileSync(path.join(root, ".momo/memos/할 일.md"), "utf8")).toBe("# 할 일\n- 하나\n");
    expect(readFileSync(path.join(root, ".git/info/exclude"), "utf8")).toMatch(/^\/\.momo\/$/m);
    expect(execFileSync("git", ["-C", root, "status", "--porcelain"], { encoding: "utf8" })).not.toMatch(/\.momo/);
    // 두 번째 만들기는 줄을 또 더하지 않는다
    await ask({ op: "write", name: "둘.md", text: "", base: null });
    expect(readFileSync(path.join(root, ".git/info/exclude"), "utf8").match(/\/\.momo\//g)).toHaveLength(1);
    const l = await ask({ op: "list" });
    expect(l.items!.map((i) => i.name).sort()).toEqual(["둘.md", "할 일.md"]);
  });

  it("같은 이름 새로 만들기는 exists, 덮어쓰기는 base 가 같을 때만(아니면 conflict + 지금 sha256)", async () => {
    await ask({ op: "write", name: "a.md", text: "v1", base: null });
    expect(await ask({ op: "write", name: "a.md", text: "x", base: null })).toMatchObject({ status: "exists" });
    expect(await ask({ op: "write", name: "a.md", text: "v2", base: sha("v1") })).toMatchObject({ status: "ok", sha256: sha("v2") });
    expect(await ask({ op: "write", name: "a.md", text: "v3", base: sha("v1") })).toMatchObject({ status: "conflict", sha256: sha("v2") });
    expect(await ask({ op: "read", name: "a.md" })).toMatchObject({ status: "ok", text: "v2", sha256: sha("v2") });
    expect(await ask({ op: "read", name: "없음.md" })).toMatchObject({ status: "missing" });
  });

  it("이름은 .md 로 끝나고 경로·점 시작이 없어야 한다", async () => {
    for (const name of ["../x.md", "a/b.md", ".hidden.md", "a.txt", "a:b.md"]) {
      expect(await ask({ op: "write", name, text: "x", base: null })).toMatchObject({ status: "denied" });
    }
    expect(existsSync(path.join(root, ".momo"))).toBe(false);
  });

  it("이름 바꾸기: 있는 이름이면 exists, 대소문자만 바꾸기는 된다", async () => {
    await ask({ op: "write", name: "a.md", text: "1", base: null });
    await ask({ op: "write", name: "b.md", text: "2", base: null });
    expect(await ask({ op: "rename", name: "a.md", to: "b.md" })).toMatchObject({ status: "exists" });
    expect(await ask({ op: "rename", name: "a.md", to: "A.md" })).toMatchObject({ status: "ok", name: "A.md" });
    expect(await ask({ op: "rename", name: "A.md", to: "새 이름.md" })).toMatchObject({ status: "ok", name: "새 이름.md" });
    expect(await ask({ op: "read", name: "새 이름.md" })).toMatchObject({ text: "1" });
  });

  it("휴지통: .trash 로 옮기고 목록에서 빠진다(지우지 않음)", async () => {
    await ask({ op: "write", name: "a.md", text: "keep", base: null });
    expect(await ask({ op: "trash", name: "a.md" })).toMatchObject({ status: "ok" });
    expect((await ask({ op: "list" })).items).toEqual([]);
    const bin = readdirSync(path.join(root, ".momo/memos/.trash"));
    expect(bin).toHaveLength(1);
    expect(bin[0]).toMatch(/^a \d{8}-\d{6}\.md$/);
    expect(readFileSync(path.join(root, ".momo/memos/.trash", bin[0]!), "utf8")).toBe("keep");
  });

  it("메모 폴더나 파일이 링크면 밖을 건드리지 않는다", async () => {
    symlinkSync(outside, path.join(root, ".momo"));
    expect(await ask({ op: "write", name: "a.md", text: "x", base: null })).toMatchObject({ status: "denied" });
    expect(readdirSync(outside)).toEqual([]);
    unlinkSync(path.join(root, ".momo")); // node 24.6 의 rmSync 는 폴더를 가리키는 링크를 지우지 못한다
    await ask({ op: "write", name: "a.md", text: "x", base: null });
    writeFileSync(path.join(outside, "secret.md"), "밖");
    symlinkSync(path.join(outside, "secret.md"), path.join(root, ".momo/memos/link.md"));
    expect(await ask({ op: "read", name: "link.md" })).toMatchObject({ status: "denied" });
    expect(await ask({ op: "write", name: "link.md", text: "덮음", base: sha("밖") })).toMatchObject({ status: "denied" });
    expect(readFileSync(path.join(outside, "secret.md"), "utf8")).toBe("밖");
    // 목록에도 링크는 안 보인다
    expect((await ask({ op: "list" })).items!.map((i) => i.name)).toEqual(["a.md"]);
  });

  it("git 저장소가 아닌 폴더도 그 폴더에 둔다(exclude 는 건너뜀)", async () => {
    expect(await ask({ op: "write", name: "a.md", text: "x", base: null }, outside)).toMatchObject({ status: "ok" });
    expect(readFileSync(path.join(outside, ".momo/memos/a.md"), "utf8")).toBe("x");
  });
});
