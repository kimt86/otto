#!/usr/bin/env node
// 나날로그 Google 비밀 보관함·Drive 사진 → OTTO 가져오기(U47b). 바꿔치기 날 사용자가 돌린다(docs/cutover.md) — 에이전트는 --apply 를 실제 Google 로 돌리지 않는다.
// 기록 가져오기(import-google-records.mjs --apply)를 먼저 돌려야 사진이 그 기록에 붙는다(U47 의 ext_id 로 찾음).
//
// 사용:
//   node scripts/cutover/import-google-vault-photos.mjs               # 기본 --dry-run: 사진 수·총용량·디스크 여유를 세고, 보관함은 DB 사본에 넣어 셈. DB·data 그대로
//   node scripts/cutover/import-google-vault-photos.mjs --apply       # 사진을 data/photos 로 받아 rec_photos 에, 보관함은 vault_items 에 암호화해서
//   옵션: --db <경로>(기본 $OTTO_DATA_DIR/$OTTO_DB_FILE → data/otto.db), --data-dir <경로>(기본 $OTTO_DATA_DIR → data), --only vault,photos
//
// 사진 수·총용량을 먼저 세어 출력하고 data 디스크 여유(+512MB 남길 몫)보다 크면 아무것도 쓰기 전에 멈춘다(exit 1).
// 보관함 값은 메모리에서 바로 AES-256-GCM 으로 암호화(apps/core/src/vault) — 평문을 디스크·로그에 남기지 않는다.
// 열쇠: 보관함은 Keychain otto-vault-key(없으면 사용자가 scripts/vault-key.mjs 로 먼저), Google 은 나날로그 전용 otto-nanalog-oauth-*(U47 과 같음).
// main(argv, deps) 는 시험이 가짜 Google(deps.api)·메모리 비밀 저장소(deps.secrets)·가짜 디스크 여유(deps.freeBytes)를 넣어 부른다.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { googleSource } from "./google-records/source.ts";
import { openTarget } from "./google-records/target.ts";
import { anyFilesVisible, driveMedia, importVaultPhotos, VP_PARTS } from "./google-records/vault-photos.ts";
import { NO_FILES_HINT, NoNanalogFilesError } from "./google-records/run.ts";
import { defaultDbPath, realDeps as recordDeps } from "./import-google-records.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export function parseArgs(argv) {
  const o = { apply: false, db: null, dataDir: null, only: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--apply") o.apply = true;
    else if (a === "--dry-run") o.apply = false;
    else if (a === "--db") o.db = argv[++i] ?? null;
    else if (a === "--data-dir") o.dataDir = argv[++i] ?? null;
    else if (a === "--only") o.only = String(argv[++i] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    else throw new Error(`모르는 옵션: ${a}`);
  }
  for (const p of o.only) if (!VP_PARTS.includes(p)) throw new Error(`모르는 단계: ${p} (고를 수 있는 것: ${VP_PARTS.join(", ")})`);
  return o;
}

export function defaultDataDir(env = process.env) {
  return path.resolve(REPO_ROOT, env.OTTO_DATA_DIR ?? "data");
}

/** 디스크 여유(바이트) — 폴더가 아직 없으면 있는 가장 가까운 위 폴더의 디스크 */
export function diskFree(dir) {
  let d = path.resolve(dir);
  while (!fs.existsSync(d) && path.dirname(d) !== d) d = path.dirname(d);
  const s = fs.statfsSync(d);
  return Number(s.bavail) * Number(s.bsize);
}

/** 실제 연결(사용자 실행만) */
export const realDeps = {
  api: () => recordDeps.api(),
  async secrets() {
    const { KeychainSecrets } = await import("../../apps/core/src/secrets/keychain.ts");
    return new KeychainSecrets();
  },
};

/** deps: { api?, secrets?: () => SecretGetter, freeBytes?: (dir) => number, reserveBytes?, log? } */
export async function main(argv, deps = {}) {
  const o = parseArgs(argv);
  const only = o.only.length ? o.only : [...VP_PARTS];
  const log = deps.log ?? ((s) => console.log(s));
  const api = await (deps.api ?? realDeps.api)();
  const source = googleSource(api);
  if (!(await anyFilesVisible(source, only))) throw new NoNanalogFilesError(`가져올 나날로그 보관함·사진 파일이 하나도 안 보여요. ${NO_FILES_HINT}`);
  const secrets = await (deps.secrets ?? realDeps.secrets)();
  const target = openTarget(o.db ?? defaultDbPath(), o.apply);
  try {
    return await importVaultPhotos(source, driveMedia(api), target.db, {
      apply: o.apply,
      only,
      dataDir: o.dataDir ? path.resolve(o.dataDir) : defaultDataDir(),
      secrets,
      freeBytes: deps.freeBytes ?? diskFree,
      ...(deps.reserveBytes != null ? { reserveBytes: deps.reserveBytes } : {}),
      log,
    });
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
