#!/usr/bin/env node
// 모모가 남긴 나날로그 초안(kv 'nanalog.draft:YYYY-MM-DD') → OTTO 일기(rec_diary) 가져오기. 일회성(2026-12-10, 사용자 「다 일기로 갖고오자」).
//
// 사용:
//   node scripts/cutover/import-momo-drafts.mjs            # 기본 --dry-run: DB 사본(VACUUM INTO)에서 셈, 원본 DB 는 그대로
//   node scripts/cutover/import-momo-drafts.mjs --apply    # OTTO DB 에 씀(ext_id momo-draft:<날짜> — 다시 돌려도 한 줄, 있던 줄은 고치지 않음)
//   옵션: --db <경로>(기본 $OTTO_DATA_DIR/$OTTO_DB_FILE → data/otto.db)
//
// 초안에 '일기' 행이 있는 날(이미 옮겨진 날)은 쓰지 않고 초안 일기 본문과 rec_diary 본문을 대 본 결과만 낸다.
// 그 밖의 날은 회의록·액션 아이템·일정 후보·확인 필요 메모를 마크다운 절로 묶어 일기 한 줄(태그 「모모 초안」, created_at = 초안 createdAt).
// 2단계: status 'new' 인 회의록·액션 아이템 행은 직접 만드는 앱(custom_rows, 「회의록 · 회의록」「회의록 · 액션 아이템」)에도 넣는다.
// 되돌리기: DELETE FROM rec_diary WHERE ext_id LIKE 'momo-draft:%'; DELETE FROM custom_rows WHERE ext_id LIKE 'momo-draft:%'; (이 스크립트가 넣은 줄만)
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defaultDbPath } from "./import-google-records.mjs";
import { openTarget } from "./google-records/target.ts";
import { importMomoDrafts } from "./momo-drafts/run.ts";

export function parseArgs(argv) {
  const o = { apply: false, db: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--apply") o.apply = true;
    else if (a === "--dry-run") o.apply = false;
    else if (a === "--db") o.db = argv[++i] ?? null;
    else throw new Error(`모르는 옵션: ${a}`);
  }
  return o;
}

/** deps: { log?: (s) => void } */
export async function main(argv, deps = {}) {
  const o = parseArgs(argv);
  const log = deps.log ?? ((s) => console.log(s));
  const target = openTarget(o.db ?? defaultDbPath(), o.apply);
  try {
    return importMomoDrafts(target.db, { apply: o.apply, log });
  } finally {
    target.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(`가져오기 실패: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  });
}
