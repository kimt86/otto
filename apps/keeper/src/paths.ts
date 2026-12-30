// 지킴이 폴더와 그 안의 이름. 지킴이·ensure·클라이언트가 함께 쓴다(무거운 모듈을 부르지 않는다).
//   run/<세대>.sock · run/<세대>.lock(사는 동안 쥔다) · run/current(새 세션을 받는 세대) · run/source(어느 소스가 쓰나) · run/starts.json · sessions/<id>.json · sessions/<id>.screen(끝난 화면) · keeper.log
import { chmodSync, closeSync, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/** sockaddr_un.sun_path 는 맥이 104바이트(끝의 NUL 포함) — 리눅스 108 보다 작은 쪽에 맞춘다 */
export const MAX_SOCK_PATH = 103;

export const keeperDir = (env: NodeJS.ProcessEnv = process.env): string => path.resolve(env.OTTO_KEEPER_DIR || path.join(os.homedir(), ".otto-keeper"));
export const runDir = (dir: string): string => path.join(dir, "run");
export const sessionsDir = (dir: string): string => path.join(dir, "sessions");
export const logFile = (dir: string): string => path.join(dir, "keeper.log");
const currentFile = (dir: string): string => path.join(runDir(dir), "current");

export function sockPath(dir: string, gen: string): string {
  const p = path.join(runDir(dir), `${gen}.sock`);
  const n = Buffer.byteLength(p);
  if (n > MAX_SOCK_PATH) throw new Error(`socket path is ${n} bytes, over the ${MAX_SOCK_PATH} byte limit of unix sockets: ${p} (set OTTO_KEEPER_DIR to a shorter folder)`);
  return p;
}

/** 폴더를 만들고 나만 들어올 수 있게 한다. 남의 폴더나 링크면 쓰지 않는다 */
export function prepareDirs(dir: string): void {
  for (const d of [dir, runDir(dir), sessionsDir(dir)]) {
    mkdirSync(d, { recursive: true, mode: 0o700 });
    const st = lstatSync(d);
    if (!st.isDirectory()) throw new Error(`${d} is not a folder`);
    if (process.getuid && st.uid !== process.getuid()) throw new Error(`${d} belongs to another user`);
    if ((st.mode & 0o777) !== 0o700) chmodSync(d, 0o700);
  }
}

/** 소켓이 있는 세대들. 죽은 세대의 남은 소켓도 들어 있다 — 붙어 봐야 안다 */
export function generations(dir: string): string[] {
  try {
    return readdirSync(runDir(dir))
      .filter((n) => /^[0-9a-z]+\.sock$/.test(n))
      .map((n) => n.slice(0, -5))
      .sort();
  } catch {
    return [];
  }
}

/** 새 세션을 받는 세대 */
export function currentGen(dir: string): string | null {
  try {
    return readFileSync(currentFile(dir), "utf8").trim() || null;
  } catch {
    return null;
  }
}
export function setCurrentGen(dir: string, gen: string): void {
  if (currentGen(dir) !== gen) writeAtomic(currentFile(dir), `${gen}\n`);
}

/** 반쯤 쓴 파일이 남지 않게: 옆에 쓰고 이름을 바꾼다. 0600. sync: 이름을 바꾸기 전에 디스크까지 내린다(전원이 나가면 빈 파일이 남을 수 있다) */
export function writeAtomic(file: string, data: string, sync = true): void {
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    const fd = openSync(tmp, "w", 0o600);
    try {
      writeFileSync(fd, data);
      if (sync) fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tmp, file);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

/** 그 자리에 지금 있는 것의 표지. 없으면 빈 글 — 지워졌다 다시 생긴 것을 가린다(리눅스는 번호를 곧바로 다시 쓰므로 태어난 때까지) */
export function inode(p: string): string {
  try {
    const st = statSync(p);
    return `${st.ino}:${st.birthtimeMs}`;
  } catch {
    return "";
  }
}
