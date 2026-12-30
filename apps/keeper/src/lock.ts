// 프로세스가 죽으면 저절로 풀리는 잠금. node 에는 flock 이 없어 SQLite 의 파일 잠금(fcntl)을 빌린다.
// pid 파일은 쓰지 않는다: 죽은 뒤에 남고, 남은 것을 둘이 함께 치우면 지킴이가 둘 뜬다.
import { DatabaseSync } from "node:sqlite";

export interface Lock {
  release(): void;
}

/** 못 잡으면 null. waitMs 동안 기다린다(그동안 이벤트 루프가 멈추므로 짧게) */
export function tryLock(file: string, waitMs = 0): Lock | null {
  const db = new DatabaseSync(file, { timeout: waitMs });
  try {
    db.exec("BEGIN EXCLUSIVE");
  } catch (e) {
    db.close();
    if ((e as { errcode?: number }).errcode === 5) return null; // SQLITE_BUSY
    throw e;
  }
  return { release: () => db.close() };
}
