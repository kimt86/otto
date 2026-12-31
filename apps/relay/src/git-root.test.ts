// 저장소 맨 위 폴더 읽기(F2-4 — git 명령 없이 .git 만 읽음): 임시 폴더의 가짜 저장소로 본다.
//   .git 폴더(아래 폴더에서도 맨 위), .git 파일 = worktree(저장소 안·밖 → 본 저장소), submodule(commondir 없음 → 그 폴더), 저장소 아님 → 없음.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BranchCache, readRemote, readRepoRoot, repoFields } from "./git-branch.ts";

const dirs: string[] = [];
const tmp = () => {
  const d = realpathSync(mkdtempSync(path.join(os.tmpdir(), "otto-gitroot-")));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** 가짜 저장소: <d>/foo/.git(HEAD) + 아래 폴더 apps/web */
function fakeRepo(): string {
  const repo = path.join(tmp(), "foo");
  mkdirSync(path.join(repo, ".git"), { recursive: true });
  writeFileSync(path.join(repo, ".git/HEAD"), "ref: refs/heads/main\n");
  mkdirSync(path.join(repo, "apps/web/src"), { recursive: true });
  return repo;
}

/** repo 에 worktree 하나(git worktree add 가 남기는 모양: .git/worktrees/<이름>/{HEAD,commondir}, 작업 폴더의 .git 파일) */
function fakeWorktree(repo: string, at: string, name: string): void {
  const wtGit = path.join(repo, ".git/worktrees", name);
  mkdirSync(wtGit, { recursive: true });
  writeFileSync(path.join(wtGit, "HEAD"), `ref: refs/heads/${name}\n`);
  writeFileSync(path.join(wtGit, "commondir"), "../..\n");
  mkdirSync(at, { recursive: true });
  writeFileSync(path.join(at, ".git"), `gitdir: ${wtGit}\n`);
}

describe("저장소 맨 위 폴더(readRepoRoot)", () => {
  it(".git 폴더: 맨 위에서도, 아래 폴더에서도 맨 위 폴더", () => {
    const repo = fakeRepo();
    expect(readRepoRoot(repo)).toBe(repo);
    expect(readRepoRoot(path.join(repo, "apps/web"))).toBe(repo);
    expect(readRepoRoot(path.join(repo, "apps/web/src/"))).toBe(repo);
  });

  it(".git 파일(worktree): 저장소 안(.claude/worktrees)·밖 어디서든 본 저장소 맨 위 폴더", () => {
    const repo = fakeRepo();
    const inside = path.join(repo, ".claude/worktrees/wf_1");
    fakeWorktree(repo, inside, "wf_1");
    mkdirSync(path.join(inside, "apps/core"), { recursive: true });
    expect(readRepoRoot(inside)).toBe(repo);
    expect(readRepoRoot(path.join(inside, "apps/core"))).toBe(repo);
    const outside = path.join(tmp(), "foo-feature");
    fakeWorktree(repo, outside, "feature");
    expect(readRepoRoot(outside)).toBe(repo);
    // 상대 gitdir 도 .git 파일 폴더 기준으로 푼다
    const rel = path.join(repo, "wt-rel");
    fakeWorktree(repo, rel, "rel");
    writeFileSync(path.join(rel, ".git"), "gitdir: ../.git/worktrees/rel\n");
    expect(readRepoRoot(rel)).toBe(repo);
  });

  it(".git 파일인데 commondir 가 없으면(submodule) 그 폴더가 맨 위, gitdir 줄이 없으면 없음", () => {
    const repo = fakeRepo();
    const modGit = path.join(repo, ".git/modules/lib");
    mkdirSync(modGit, { recursive: true });
    writeFileSync(path.join(modGit, "HEAD"), "ref: refs/heads/main\n");
    const sub = path.join(repo, "vendor/lib");
    mkdirSync(path.join(sub, "src"), { recursive: true });
    writeFileSync(path.join(sub, ".git"), "gitdir: ../../.git/modules/lib\n");
    expect(readRepoRoot(path.join(sub, "src"))).toBe(sub);
    const broken = path.join(tmp(), "broken");
    mkdirSync(broken);
    writeFileSync(path.join(broken, ".git"), "아무 글\n");
    expect(readRepoRoot(broken)).toBeUndefined();
  });

  it("저장소가 아니면·상대 경로면 없음", () => {
    const d = tmp();
    mkdirSync(path.join(d, "plain/sub"), { recursive: true });
    expect(readRepoRoot(path.join(d, "plain/sub"))).toBeUndefined();
    expect(readRepoRoot("상대경로/foo")).toBeUndefined();
  });

  it("브랜치와 같은 캐시로 폴더별 잠깐 기억(main.ts 가 herdr 소식·hook 이벤트에 붙임)", () => {
    const repo = fakeRepo();
    const c = new BranchCache(readRepoRoot, 1000);
    expect(c.get(path.join(repo, "apps/web"), 0)).toBe(repo);
    rmSync(path.join(repo, ".git"), { recursive: true });
    expect(c.get(path.join(repo, "apps/web"), 500)).toBe(repo);
    expect(c.get(path.join(repo, "apps/web"), 1500)).toBeUndefined();
  });
});

describe("저장소의 원격 주소(readRemote — .git/config 만 읽음)", () => {
  const config = (dir: string, url: string) => writeFileSync(path.join(dir, "config"), `[core]\n\tbare = false\n[remote "origin"]\n\turl = ${url}\n`);

  it("계정·토큰을 뺀 값, worktree 에서도 본 저장소의 것", () => {
    const repo = fakeRepo();
    config(path.join(repo, ".git"), "https://user:SECRET@github.com/Owner/Foo.git");
    expect(readRemote(repo)).toBe("github.com/owner/foo");
    const outside = path.join(tmp(), "wt");
    fakeWorktree(repo, outside, "feat");
    expect(readRemote(readRepoRoot(outside)!)).toBe("github.com/owner/foo");
    expect(readRemote(outside)).toBe("github.com/owner/foo");
  });

  it("submodule 은 제 gitdir 의 것(품은 저장소의 것이 아니다)", () => {
    const repo = fakeRepo();
    config(path.join(repo, ".git"), "git@github.com:owner/foo.git");
    const gd = path.join(repo, ".git/modules/lib");
    mkdirSync(gd, { recursive: true });
    config(gd, "git@github.com:other/lib.git");
    const sub = path.join(repo, "lib");
    mkdirSync(sub);
    writeFileSync(path.join(sub, ".git"), "gitdir: ../.git/modules/lib\n");
    expect(readRemote(readRepoRoot(sub)!)).toBe("github.com/other/lib");
  });

  it("원격 주소가 없거나 저장소가 아니면 null — 소식에는 저장소일 때만 싣는다", () => {
    const repo = fakeRepo();
    expect(readRemote(repo)).toBeNull();
    expect(readRemote(tmp())).toBeNull();
    const roots = new BranchCache(readRepoRoot);
    const remotes = new BranchCache((r) => readRemote(r) ?? undefined);
    expect(repoFields(path.join(repo, "apps"), roots, remotes)).toEqual({ repoRoot: repo, remote: null });
    expect(repoFields(tmp(), roots, remotes)).toEqual({});
    expect(repoFields(null, roots, remotes)).toEqual({});
    config(path.join(repo, ".git"), "git@github.com:owner/foo.git");
    expect(repoFields(repo, new BranchCache(readRepoRoot), new BranchCache((r) => readRemote(r) ?? undefined))).toEqual({ repoRoot: repo, remote: "github.com/owner/foo" });
  });
});
