import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isWorktreeId, WorktreeError, Worktrees } from "./worktree.ts";

let dir: string;
let repo: string;
const git = (...a: string[]) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", stdio: "pipe" });
beforeEach(() => {
  dir = realpathSync(mkdtempSync(path.join(tmpdir(), "otto-wt-")));
  repo = path.join(dir, "repo");
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "x");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("git worktree", () => {
  it("만들고, relay 를 다시 켠 뒤에도 치운다. 고친 것이 있어도 치우고 브랜치는 남긴다", async () => {
    const list = path.join(dir, "worktrees.json");
    const wt = path.join(repo, ".momo-worktrees", "일-a");
    const id = await new Worktrees(list).create(repo, "일/a", undefined, wt);
    expect(isWorktreeId(id)).toBe(true);
    expect(execFileSync("git", ["-C", wt, "branch", "--show-current"], { encoding: "utf8" }).trim()).toBe("일/a");
    writeFileSync(path.join(wt, "new.txt"), "x");
    const again = new Worktrees(list);
    expect(again.pathOf(id)).toBe(wt);
    await again.remove(id);
    expect(existsSync(wt)).toBe(false);
    expect(git("branch", "--list", "일/a")).toContain("일/a");
    await expect(again.remove(id)).rejects.toThrow(WorktreeError);
  });
  it("옵션처럼 생긴 이름·이미 있는 브랜치는 거절하고, 모르는 ID 는 건드리지 않는다", async () => {
    const w = new Worktrees(path.join(dir, "worktrees.json"));
    await expect(w.create(repo, "--detach", undefined, path.join(dir, "a"))).rejects.toThrow(WorktreeError);
    await expect(w.create(repo, "x", "--orphan", path.join(dir, "a"))).rejects.toThrow(WorktreeError);
    await expect(w.create(repo, "main", undefined, path.join(dir, "a"))).rejects.toThrow(WorktreeError);
    await expect(w.remove("w2")).rejects.toThrow(WorktreeError);
  });
});
