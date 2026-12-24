// 시험이 쓰는 임시 폴더를 한 번 돌릴 때 하나로 모으고, 끝나면 통째로 지운다(vitest globalSetup).
// 시험마다 만든 mkdtemp 폴더가 지워지지 않아 이틀에 10GB 씩 쌓였다(2026-12-24).
// 일꾼 프로세스는 이 뒤에 뜨므로 여기서 바꾼 TMPDIR 을 물려받고, os.tmpdir() 가 이 폴더를 가리킨다.
// 시험이 강제로 꺼지면 끝맺음이 돌지 않는다 — 다음 시험이 시작할 때, 만든 프로세스가 이미 없는 폴더를 치운다.
import { lstatSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/** 짧게 둔다: 유닉스 소켓 경로는 104자를 넘지 못한다 */
const NAME = /^otto-t(\d+)-[A-Za-z0-9]{6}$/;

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code !== "ESRCH";
  }
};

/** 지우지 못해도 시험 결과를 바꾸지 않는다 */
const remove = (dir) => {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  } catch (e) {
    console.warn(`시험 임시 폴더를 다 지우지 못했습니다: ${dir} (${e.code ?? e})`);
  }
};

/** 만든 프로세스가 없어진 시험 폴더를 치운다. 내 것이고 진짜 폴더일 때만 */
export function sweep(root) {
  for (const name of readdirSync(root)) {
    const pid = Number(NAME.exec(name)?.[1] ?? 0);
    if (!pid || alive(pid)) continue;
    const dir = path.join(root, name);
    const st = lstatSync(dir, { throwIfNoEntry: false });
    if (st?.isDirectory() && st.uid === process.getuid?.()) remove(dir);
  }
}

export default function setup() {
  const before = process.env.TMPDIR;
  const root = tmpdir();
  sweep(root);
  const dir = mkdtempSync(path.join(root, `otto-t${process.pid}-`));
  process.env.TMPDIR = dir;
  return () => {
    if (before === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = before;
    remove(dir);
  };
}
