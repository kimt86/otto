#!/usr/bin/env node
// Google 할 일·나날로그 할 일 시트 → OTTO 할 일(todos) 가져오기(U48). 바꿔치기 날 사용자가 돌린다(docs/cutover.md) — 에이전트는 --apply 를 실제 Google 로 돌리지 않는다.
//
// 사용:
//   node scripts/cutover/import-tasks.mjs                 # 기본 --dry-run: DB 사본에서 셈, 원본 DB 는 그대로
//   node scripts/cutover/import-tasks.mjs --apply         # OTTO DB 에 씀((source, source_ref) UNIQUE — 다시 돌려도 중복 없고, 이미 있는 줄은 고치지 않음)
//   옵션: --include-done(끝난 할 일도, 기본은 열린 것만), --only google,nanalog, --db <경로>(기본 $OTTO_DATA_DIR/$OTTO_DB_FILE → data/otto.db)
//
// 옮기는 것: 제목 · 마감(due_date) · 시각(나날로그) · 메모 · 목록 이름(메모 앞머리 「[목록]」, 나날로그 중요 표시는 「[목록 ★]」). source=google·nanalog.
// Google 할 일(모든 목록)은 OTTO 본 연결(otto-google-oauth-*), 나날로그 할 일 시트는 나날로그 전용 열쇠(otto-nanalog-oauth-*, U47 와 같음)로 읽는다 — 읽기 요청만.
// main(argv, deps) 는 시험이 가짜 Google(deps.tasksApi·deps.nanalogApi)을 넣어 부른다 — 그때 Keychain·실제 fetch 는 쓰지 않는다.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defaultDbPath, realDeps as recordsDeps } from "./import-google-records.mjs";
import { openTarget } from "./google-records/target.ts";
import { googleSource } from "./google-records/source.ts";
import { IMPORT_SOURCES, importTasks } from "./tasks/run.ts";
import { tasksSource } from "./tasks/source.ts";

export function parseArgs(argv) {
  const o = { apply: false, includeDone: false, db: null, only: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--apply") o.apply = true;
    else if (a === "--dry-run") o.apply = false;
    else if (a === "--include-done") o.includeDone = true;
    else if (a === "--db") o.db = argv[++i] ?? null;
    else if (a === "--only") o.only = String(argv[++i] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    else throw new Error(`모르는 옵션: ${a}`);
  }
  for (const s of o.only) if (!IMPORT_SOURCES.includes(s)) throw new Error(`모르는 출처: ${s} (고를 수 있는 것: ${IMPORT_SOURCES.join(", ")})`);
  return o;
}

/** 실제 Google 연결(사용자 실행만) */
export const realDeps = {
  /** Google 할 일 — OTTO 본 연결의 Keychain otto-google-oauth-client·grant */
  async tasksApi() {
    const { GoogleApi, GoogleAuth } = await import("../../connectors/google/src/index.ts");
    const { KeychainSecrets } = await import("../../apps/core/src/secrets/keychain.ts");
    // redirectUri·ownerEmail 은 처음 연결(동의) 때만 쓴다 — 여기서는 이미 받은 grant 로 access token 만 새로 받는다
    const auth = new GoogleAuth({ secrets: new KeychainSecrets(), redirectUri: "http://127.0.0.1/unused", ownerEmail: process.env.OTTO_OWNER_EMAIL ?? "" });
    return new GoogleApi(auth);
  },
  /** 나날로그 할 일 시트 — 나날로그 전용 열쇠(U47 와 같은 것) */
  nanalogApi: () => recordsDeps.api(),
};

/** deps: { tasksApi?, nanalogApi?: () => GoogleApi 꼴, log?: (s) => void } */
export async function main(argv, deps = {}) {
  const o = parseArgs(argv);
  const log = deps.log ?? ((s) => console.log(s));
  const only = o.only.length ? o.only : IMPORT_SOURCES;
  const tasksApi = deps.tasksApi ?? realDeps.tasksApi;
  const nanalogApi = deps.nanalogApi ?? realDeps.nanalogApi;
  const target = openTarget(o.db ?? defaultDbPath(), o.apply);
  try {
    return await importTasks(
      {
        tasks: async () => tasksSource(await tasksApi()),
        nanalog: async () => googleSource(await nanalogApi()),
      },
      target.db,
      { apply: o.apply, includeDone: o.includeDone, only, log },
    );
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
