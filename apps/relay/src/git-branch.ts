// 세션 폴더의 git 브랜치(계약 1)와 저장소 맨 위 폴더(F2-4). git 을 띄우지 않고 .git/HEAD 를 읽는다 — herdr 소식마다 불리므로 가볍게, 잠깐 기억해 둔다.
//   <폴더 또는 위 폴더>/.git 이 폴더면 그 안의 HEAD, 파일이면(worktree·submodule) "gitdir: <경로>" 가 가리키는 곳의 HEAD.
//   HEAD 가 "ref: refs/heads/<브랜치>" 면 그 브랜치, 아니면(분리된 HEAD 등) 없음.
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { remoteFromGitConfig } from "@otto/shared/git-remote";

const TTL_MS = 10_000;
const MAX_UP = 40;

/** HEAD 파일 내용 → 브랜치 이름(없으면 undefined) */
export function branchFromHead(head: string): string | undefined {
  const m = head.trim().match(/^ref:\s*refs\/heads\/(.+)$/);
  const b = m?.[1]?.trim();
  return b && b.length <= 200 ? b : undefined;
}

/** cwd(절대 경로)의 브랜치. git 저장소가 아니거나 못 읽으면 undefined. */
export function readBranch(cwd: string): string | undefined {
  if (!path.isAbsolute(cwd)) return undefined;
  let dir = path.resolve(cwd);
  for (let i = 0; i < MAX_UP; i++) {
    const dotGit = path.join(dir, ".git");
    try {
      const st = statSync(dotGit);
      let gitDir = dotGit;
      if (st.isFile()) {
        const m = readFileSync(dotGit, "utf8").match(/^gitdir:\s*(.+)$/m);
        if (!m) return undefined;
        gitDir = path.resolve(dir, m[1]!.trim());
      }
      return branchFromHead(readFileSync(path.join(gitDir, "HEAD"), "utf8"));
    } catch {
      // 이 폴더엔 .git 이 없다 → 위로
    }
    const up = path.dirname(dir);
    if (up === dir) return undefined;
    dir = up;
  }
  return undefined;
}

/**
 * cwd(절대 경로)의 git 저장소 맨 위 폴더(F2-4 — core 가 프로젝트를 이 폴더로 묶는다). git 을 띄우지 않고 브랜치 읽기와 같은 길로 .git 을 찾는다.
 *   .git 이 폴더면 그 폴더. 파일이면(worktree·submodule) "gitdir: <경로>" 를 읽어, 그 gitdir 에 commondir 가 있고(worktree)
 *   그것이 가리키는 곳이 「<본 저장소>/.git」 이면 본 저장소 폴더 — 저장소 밖에 둔 worktree 도 같은 프로젝트로. 아니면(submodule·bare 저장소의
 *   worktree) .git 파일이 있는 폴더. gitdir 줄이 없는 .git 파일·저장소 아님·상대 경로면 undefined.
 */
export function readRepoRoot(cwd: string): string | undefined {
  if (!path.isAbsolute(cwd)) return undefined;
  let dir = path.resolve(cwd);
  for (let i = 0; i < MAX_UP; i++) {
    const dotGit = path.join(dir, ".git");
    let st;
    try {
      st = statSync(dotGit);
    } catch {
      st = null; // 이 폴더엔 .git 이 없다 → 위로
    }
    if (st?.isDirectory()) return dir;
    if (st?.isFile()) return worktreeMain(dir, dotGit);
    const up = path.dirname(dir);
    if (up === dir) return undefined;
    dir = up;
  }
  return undefined;
}

/** .git 파일이 있는 폴더 → 본 저장소 폴더(worktree) 또는 그 폴더 그대로. gitdir 을 못 읽으면 undefined */
function worktreeMain(dir: string, dotGit: string): string | undefined {
  let gitDir: string;
  try {
    const m = readFileSync(dotGit, "utf8").match(/^gitdir:\s*(.+)$/m);
    if (!m) return undefined;
    gitDir = path.resolve(dir, m[1]!.trim());
  } catch {
    return undefined;
  }
  try {
    const common = path.resolve(gitDir, readFileSync(path.join(gitDir, "commondir"), "utf8").trim());
    if (path.basename(common) === ".git" && statSync(common).isDirectory()) return path.dirname(common);
  } catch {
    // commondir 없음(submodule 등) → 이 폴더가 맨 위
  }
  return dir;
}

/**
 * 저장소 맨 위 폴더(readRepoRoot 가 준 것)의 다듬은 원격 주소 — .git/config 만 읽는다(git·네트워크 없이). 없거나 견줄 수 없으면 null.
 * .git 이 파일이면(submodule·bare 저장소의 worktree) 그것이 가리키는 곳의 config.
 */
export function readRemote(root: string): string | null {
  try {
    const dotGit = path.join(root, ".git");
    let dir = dotGit;
    if (statSync(dotGit).isFile()) {
      const m = readFileSync(dotGit, "utf8").match(/^gitdir:\s*(.+)$/m);
      if (!m) return null;
      dir = path.resolve(root, m[1]!.trim());
      try {
        dir = path.resolve(dir, readFileSync(path.join(dir, "commondir"), "utf8").trim());
      } catch {
        // commondir 없음(submodule) → gitdir 의 config
      }
    }
    return remoteFromGitConfig(readFileSync(path.join(dir, "config"), "utf8"));
  } catch {
    return null;
  }
}

/** 세션 소식에 싣는 저장소 칸: 맨 위 폴더와 그 원격 주소. 저장소가 아니면 빈 것 */
export function repoFields(cwd: string | null | undefined, roots: Pick<BranchCache, "get">, remotes: Pick<BranchCache, "get">): { repoRoot?: string; remote?: string | null } {
  const repoRoot = roots.get(cwd);
  return repoRoot ? { repoRoot, remote: remotes.get(repoRoot) ?? null } : {};
}

/** 폴더별로 10초 기억(브랜치를 바꾸면 늦어도 10초 뒤 다음 소식에 반영) */
export class BranchCache {
  private readonly memo = new Map<string, { at: number; branch: string | undefined }>();
  private readonly read: (cwd: string) => string | undefined;
  private readonly ttlMs: number;

  constructor(read: (cwd: string) => string | undefined = readBranch, ttlMs = TTL_MS) {
    this.read = read;
    this.ttlMs = ttlMs;
  }

  get(cwd: string | null | undefined, now = Date.now()): string | undefined {
    if (!cwd) return undefined;
    const hit = this.memo.get(cwd);
    if (hit && now - hit.at < this.ttlMs) return hit.branch;
    const branch = this.read(cwd);
    this.memo.set(cwd, { at: now, branch });
    if (this.memo.size > 500) this.memo.delete(this.memo.keys().next().value!);
    return branch;
  }
}
