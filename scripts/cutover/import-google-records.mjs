#!/usr/bin/env node
// 나날로그 Google 시트·문서 → OTTO 기록 가져오기(U47). 바꿔치기 날 사용자가 돌린다(docs/cutover.md) — 에이전트는 --apply 를 실제 Google 로 돌리지 않는다.
//
// 사용:
//   node scripts/cutover/import-google-records.mjs                 # 기본 --dry-run: DB 사본에서 셈, 원본 DB 는 그대로
//   node scripts/cutover/import-google-records.mjs --apply         # OTTO DB 에 씀(같은 원본 행은 ext_id 로 한 줄 — 다시 돌려도 중복 없음)
//   옵션: --db <경로>(기본 $OTTO_DATA_DIR/$OTTO_DB_FILE → data/otto.db), --only ledger,diary,…(앱 고르기)
//
// 가져오는 것: 가계부·일기·캘린더·운동(러닝·체성분·웨이트 — 웨이트 본문은 종목·세트로)·식사·독서·여행·메모·직접 만드는 앱.
// 건너뛰는 것: 할 일(U48 import-tasks), 비밀 보관함·사진(U47b). 시트 형식은 nanalog-read/(모모 web nanalog/lib 읽기 쪽 복사)로 읽는다.
// Google 은 OTTO Google 커넥터(U05)의 GoogleApi 로만 읽는다(읽기 요청만 — 쓰기 함수가 없다). 열쇠는 Keychain otto-google-oauth-*.
// main(argv, deps) 는 시험이 가짜 Google(deps.api)을 넣어 부른다 — 그때 Keychain·실제 fetch 는 쓰지 않는다.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { IMPORT_APPS, importGoogleRecords } from "./google-records/run.ts";
import { googleSource } from "./google-records/source.ts";
import { openTarget } from "./google-records/target.ts";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export function parseArgs(argv) {
  const o = { apply: false, db: null, only: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--apply") o.apply = true;
    else if (a === "--dry-run") o.apply = false;
    else if (a === "--db") o.db = argv[++i] ?? null;
    else if (a === "--only") o.only = String(argv[++i] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    else throw new Error(`모르는 옵션: ${a}`);
  }
  for (const app of o.only) if (!IMPORT_APPS.includes(app)) throw new Error(`모르는 앱: ${app} (고를 수 있는 것: ${IMPORT_APPS.join(", ")})`);
  return o;
}

export function defaultDbPath(env = process.env) {
  return path.join(path.resolve(REPO_ROOT, env.OTTO_DATA_DIR ?? "data"), env.OTTO_DB_FILE || "otto.db");
}

/** 실제 Google 연결(사용자 실행만) — Keychain 의 otto-google-oauth-client·grant 로 GoogleApi 를 만든다 */
export const realDeps = {
  async api() {
    const { GoogleApi, GoogleAuth } = await import("../../connectors/google/src/index.ts");
    const { KeychainSecrets } = await import("../../apps/core/src/secrets/keychain.ts");
    // redirectUri·ownerEmail 은 처음 연결(설정 화면) 때만 쓴다 — 여기서는 이미 받은 grant 로 access token 만 새로 받는다
    const auth = new GoogleAuth({ secrets: new KeychainSecrets(), redirectUri: "http://127.0.0.1/unused", ownerEmail: process.env.OTTO_OWNER_EMAIL ?? "" });
    return new GoogleApi(auth);
  },
};

/** deps: { api?: () => GoogleApi 꼴, log?: (s) => void } */
export async function main(argv, deps = {}) {
  const o = parseArgs(argv);
  const log = deps.log ?? ((s) => console.log(s));
  const api = await (deps.api ?? realDeps.api)();
  const target = openTarget(o.db ?? defaultDbPath(), o.apply);
  try {
    return await importGoogleRecords(googleSource(api), target.db, { apply: o.apply, only: o.only, log });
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
