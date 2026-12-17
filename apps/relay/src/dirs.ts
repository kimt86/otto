// 폴더 둘러보기·만들기(dirs → dirs.result, 2026-12-17 새 프로젝트 시트 — 사용자 「경로 탐색기를 UI 에 보여주고 새 경로 추가도」).
//  - 홈 폴더 아래만(실제 경로로 다시 본다 — 링크로 밖에 나가면 거절). 숨긴 폴더(. 으로 시작)는 목록에서 빼고 만들지도 않는다.
//  - path 는 ""·~·~/…·절대 경로. 만들기는 path 바로 아래 한 칸(mkdir, 겹치면 exists) — 지우기·옮기기는 없다.
import { existsSync } from "node:fs";
import { mkdir, readdir, realpath, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DIRS_MAX, DirName, type CoreToRelay, type RelayToCore } from "@otto/shared";
import { t as tr } from "./i18n.ts";

type Dirs = Extract<CoreToRelay, { t: "dirs" }>;
type Result = Extract<RelayToCore, { t: "dirs.result" }>;

/** ~ 를 홈으로 풀고 다듬은 절대 경로. 모양이 틀리면 null */
export function expandHome(p: string, home: string): string | null {
  const v = p.trim();
  if (v === "" || v === "~") return home;
  if (v.startsWith("~/")) return path.resolve(home, v.slice(2));
  return path.isAbsolute(v) ? path.resolve(v) : null;
}

const inside = (p: string, root: string) => p === root || p.startsWith(`${root}/`);

export async function answerDirs(m: Dirs, log: (s: string) => void, home = os.homedir()): Promise<Result> {
  const fail = (error: string): Result => ({ t: "dirs.result", cmdId: m.cmdId, ok: false, error });
  const want = expandHome(m.path, home);
  if (!want) return fail(tr("relay.dirsBadPath"));
  let root: string;
  let dir: string;
  try {
    root = await realpath(home);
    dir = await realpath(want);
    if (!(await stat(dir)).isDirectory()) return fail(tr("relay.notFolder"));
  } catch {
    return fail(tr("relay.cantOpenFolder"));
  }
  if (!inside(dir, root)) return fail(tr("relay.dirsOutsideHome"));
  if (m.op === "make") {
    if (!m.name || !DirName.safeParse(m.name).success) return fail(tr("relay.dirsBadName"));
    const made = path.join(dir, m.name);
    try {
      await mkdir(made);
    } catch (e) {
      return fail((e as NodeJS.ErrnoException).code === "EEXIST" ? tr("relay.dirsExists") : tr("relay.dirsMakeFailed", { error: (e as Error).message.slice(0, 200) }));
    }
    log(`폴더 만듦 ${made}`);
    dir = made;
  }
  let names: string[];
  try {
    names = (await readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory() && !e.name.startsWith(".")).map((e) => e.name);
  } catch {
    return fail(tr("relay.cantOpenFolder"));
  }
  names.sort((a, b) => a.localeCompare(b));
  // 화면에 보이는 경로는 홈 기준(링크로 푼 실제 경로가 아니라) — /Users/x 아래가 그대로 보이게
  const shown = dir === root ? home : path.join(home, path.relative(root, dir));
  return {
    t: "dirs.result",
    cmdId: m.cmdId,
    ok: true,
    path: shown,
    home,
    parent: dir === root ? null : path.dirname(shown),
    dirs: names.slice(0, DIRS_MAX).map((name) => ({ name, repo: existsSync(path.join(dir, name, ".git")) })),
    ...(names.length > DIRS_MAX ? { more: true } : {}),
  };
}
