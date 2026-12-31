import { describe, expect, it } from "vitest";
import { normalizeGitRemote, remoteFromGitConfig } from "./git-remote.ts";

describe("git 원격 주소 다듬기", () => {
  it("ssh·https·ssh:// 가 같은 값, 대소문자·.git·끝 빗금은 무시", () => {
    for (const u of [
      "git@github.com:Owner/Repo.git",
      "https://github.com/owner/repo",
      "https://github.com/owner/repo.git/",
      "ssh://git@github.com/owner/repo.git",
      "ssh://git@ssh.github.com:443/owner/repo.git",
      "github.com:owner/repo",
      "git://github.com/owner/repo.git",
    ])
      expect(normalizeGitRemote(u), u).toBe("github.com/owner/repo");
    expect(normalizeGitRemote("https://gitlab.com/group/sub/repo.git")).toBe("gitlab.com/group/sub/repo");
  });
  it("계정·토큰·쿼리·조각은 남지 않는다", () => {
    for (const u of ["https://user:tok_SECRET@github.com/owner/repo.git", "https://tok_SECRET@github.com/owner/repo?token=SECRET#SECRET", "SECRET@github.com:owner/repo.git?x=SECRET"]) {
      expect(normalizeGitRemote(u), u).toBe("github.com/owner/repo");
    }
  });
  it("견줄 수 없는 것은 null: 로컬 경로·file·별칭·저장소 없음·이상한 글", () => {
    for (const u of ["/srv/git/repo.git", "../repo", "file:///srv/git/repo.git", "git@work-alias:owner/repo.git", "https://github.com/owner", "https://github.com/", "", "  ", null, undefined, "https://github.com/a/../b", "https://", "git@github.com:a:b/c@d"])
      expect(normalizeGitRemote(u), String(u)).toBeNull();
  });
  it("fork 는 다른 값", () => {
    expect(normalizeGitRemote("git@github.com:me/repo.git")).not.toBe(normalizeGitRemote("git@github.com:them/repo.git"));
  });
  it("config: origin 먼저, 없으면 하나뿐인 원격, 여럿이면 null", () => {
    const sec = (n: string, u: string) => `[remote "${n}"]\n\turl = ${u}\n\tfetch = +refs/heads/*:refs/remotes/${n}/*\n`;
    const up = sec("upstream", "https://github.com/them/repo.git");
    const mine = sec("origin", "git@github.com:me/repo.git");
    expect(remoteFromGitConfig(`[core]\n\tbare = false\n${up}${mine}[branch "main"]\n\tremote = origin\n`)).toBe("github.com/me/repo");
    expect(remoteFromGitConfig(up)).toBe("github.com/them/repo");
    expect(remoteFromGitConfig(up + sec("other", "https://github.com/x/repo"))).toBeNull();
    expect(remoteFromGitConfig(`[remote "origin"]\n url = "https://github.com/a/b.git" ; 설명\n`)).toBe("github.com/a/b");
    expect(remoteFromGitConfig('[url "x"]\n url = https://github.com/a/b\n')).toBeNull();
    expect(remoteFromGitConfig("")).toBeNull();
  });
});
