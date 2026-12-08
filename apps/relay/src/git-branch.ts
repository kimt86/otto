// 세션 폴더의 git 브랜치(계약 1). git 을 띄우지 않고 .git/HEAD 를 읽는다 — herdr 소식마다 불리므로 가볍게, 잠깐 기억해 둔다.
//   <폴더 또는 위 폴더>/.git 이 폴더면 그 안의 HEAD, 파일이면(worktree·submodule) "gitdir: <경로>" 가 가리키는 곳의 HEAD.
//   HEAD 가 "ref: refs/heads/<브랜치>" 면 그 브랜치, 아니면(분리된 HEAD 등) 없음.
import { readFileSync, statSync } from "node:fs";
import path from "node:path";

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
