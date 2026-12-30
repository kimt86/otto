// 이 지킴이 폴더를 어느 소스가 쓰나(run/source). 다른 체크아웃(작업용 worktree)에서 부른 ensure 가
// 운영 폴더의 「새 세션을 받는 세대」를 가져가지 않게 한다.
import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { runDir, writeAtomic } from "./paths.ts";

const fileOf = (dir: string): string => path.join(runDir(dir), "source");
export const mySource = (): string => realpathSync(import.meta.dirname);

/** 이 폴더를 쓰는 다른 소스. 없거나 나면 null. 그 소스가 지워졌으면 임자가 없는 것이다 */
export function foreignSource(dir: string): string | null {
  let s = "";
  try {
    s = readFileSync(fileOf(dir), "utf8").trim();
  } catch {
    return null;
  }
  return s && s !== mySource() && existsSync(path.join(s, "main.ts")) ? s : null;
}
export function claimSource(dir: string): void {
  let now = "";
  try {
    now = readFileSync(fileOf(dir), "utf8").trim();
  } catch {
    // 처음
  }
  if (now !== mySource()) writeAtomic(fileOf(dir), `${mySource()}\n`);
}
