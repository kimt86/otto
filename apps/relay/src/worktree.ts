// git worktree 만들기·치우기(O-120). herdr 가 하던 일을 relay 가 git 으로 한다 — 지킴이는 git 을 모른다.
// 작업 공간 ID 는 wt-<id> 이고 폴더는 worktrees.json 에 적어 둔다: 칸이 닫힌 뒤에도, relay 를 다시 켠 뒤에도 치울 수 있어야 한다.
// 치우는 것은 여기서 만들어 적어 둔 폴더뿐이다. 브랜치는 남긴다.
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { t as tr } from "./i18n.ts";

export class WorktreeError extends Error {}

export const isWorktreeId = (s: string): boolean => /^wt-[0-9a-f]{12}$/.test(s);

const git = (cwd: string, args: string[]) =>
  new Promise<string>((resolve, reject) =>
    execFile("git", ["-C", cwd, ...args], { timeout: 120_000, maxBuffer: 4 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } }, (e, out, err) => (e ? reject(new WorktreeError((err.trim() || e.message).slice(0, 400))) : resolve(out.trim()))),
  );

interface Entry {
  repo: string;
  path: string;
}

export class Worktrees {
  private readonly file: string;
  constructor(file: string) {
    this.file = file;
  }

  private read(): Record<string, Entry> {
    try {
      return JSON.parse(readFileSync(this.file, "utf8")) as Record<string, Entry>;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return {};
      throw new WorktreeError(tr("relay.worktreeListBroken"));
    }
  }

  private write(all: Record<string, Entry>): void {
    writeFileSync(`${this.file}.tmp`, JSON.stringify(all), { mode: 0o600 });
    renameSync(`${this.file}.tmp`, this.file);
  }

  /** 새 브랜치로 작업 폴더를 만든다(base 가 없으면 지금 HEAD). 이미 있는 브랜치면 git 이 거절한다 — 남의 브랜치를 건드리지 않는다 */
  async create(repo: string, branch: string, base: string | undefined, dir: string): Promise<string> {
    // 이름이 옵션으로 읽히지 않게
    if (branch.startsWith("-") || base?.startsWith("-")) throw new WorktreeError(tr("relay.worktreeBadName"));
    await git(repo, ["worktree", "add", "-b", branch, dir, ...(base ? [base] : [])]);
    const id = `wt-${randomBytes(6).toString("hex")}`;
    this.write({ ...this.read(), [id]: { repo, path: dir } });
    return id;
  }

  pathOf(id: string): string | null {
    return this.read()[id]?.path ?? null;
  }

  async remove(id: string): Promise<void> {
    const e = this.read()[id];
    if (!e) throw new WorktreeError(tr("relay.worktreeUnknown"));
    if (existsSync(e.path)) await git(e.repo, ["worktree", "remove", "--force", e.path]);
    else await git(e.repo, ["worktree", "prune"]);
    const { [id]: _gone, ...rest } = this.read();
    this.write(rest);
  }
}
