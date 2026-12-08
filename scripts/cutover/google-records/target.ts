// 가져오기가 쓸 DB 열기(U47). --apply 면 OTTO DB 를 그대로(마이그레이션 끝까지 올림), --dry-run 이면 원본을 읽기 전용으로 열어
// VACUUM INTO 로 임시 사본을 만들고 사본에 쓴다 — 원본은 한 글자도 바뀌지 않고, 표마다 줄 수·건너뛴 줄은 실제와 같게 센다.
// 원본 DB 가 없으면(dry-run 만) 빈 DB 를 메모리에 만든다.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { migrate, openDb } from "../../../apps/core/src/db/db.ts";

export interface Target {
  db: DatabaseSync;
  /** 사본이면 그 경로(닫을 때 지움) */
  scratch: string | null;
  close(): void;
}

export function openTarget(dbPath: string, apply: boolean): Target {
  if (apply) {
    if (!fs.existsSync(dbPath)) throw new Error(`OTTO DB 가 없어요: ${dbPath} — OTTO 를 한 번 띄워 만들었는지, --db 경로가 맞는지 봐 주세요`);
    const db = openDb(dbPath);
    return { db, scratch: null, close: () => db.close() };
  }
  if (!fs.existsSync(dbPath)) {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON");
    migrate(db);
    return { db, scratch: null, close: () => db.close() };
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "otto-import-dry-"));
  const scratch = path.join(dir, "copy.db");
  const src = new DatabaseSync(dbPath, { readOnly: true });
  try {
    src.prepare("VACUUM INTO ?").run(scratch);
  } finally {
    src.close();
  }
  const db = openDb(scratch);
  return {
    db,
    scratch,
    close: () => {
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
