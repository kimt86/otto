#!/usr/bin/env node
// 모모 DB·data/ 이어받기(U46). 바꿔치기 날 사용자가 돌린다(docs/cutover.md) — 에이전트는 합성 DB 로만 시험한다.
//
// 사용:
//   node scripts/cutover/inherit-momo.mjs --momo-db <모모 momo.db> --otto-data <OTTO data 폴더>            # 기본 --dry-run: 할 일과 표별 줄 수만
//   node scripts/cutover/inherit-momo.mjs --momo-db <…> --momo-data <모모 data 폴더> --otto-data <…> --apply  # otto.db·data/ 를 씀
//   옵션: --momo-data(기본: 모모 DB 가 든 폴더), --force(대상에 otto.db·data 폴더가 이미 있어도 덮어씀)
//
// 모모 DB 는 file:…?immutable=1 로 읽기만 하고 sqlite .backup(node:sqlite backup)으로 복사한다(모모 NOTES 35행). 모모 core 를 먼저 끌 것 —
// 모모 DB 옆 -wal 이 비어 있지 않으면 멈춘다. 하는 일 전부는 ./inherit/run.ts 머리 주석.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inheritMomo } from "./inherit/run.ts";

export function parseArgs(argv) {
  const o = { apply: false, force: false, momoDb: null, momoData: null, ottoData: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--apply") o.apply = true;
    else if (a === "--dry-run") o.apply = false;
    else if (a === "--force") o.force = true;
    else if (a === "--momo-db") o.momoDb = argv[++i] ?? null;
    else if (a === "--momo-data") o.momoData = argv[++i] ?? null;
    else if (a === "--otto-data") o.ottoData = argv[++i] ?? null;
    else throw new Error(`모르는 옵션: ${a}`);
  }
  if (!o.momoDb) throw new Error("--momo-db <모모 DB 경로> 가 필요해요");
  if (!o.ottoData) throw new Error("--otto-data <OTTO data 폴더> 가 필요해요");
  o.momoData ??= path.dirname(o.momoDb);
  return o;
}

/** deps: { log?: (s) => void, now?: () => number } */
export async function main(argv, deps = {}) {
  const o = parseArgs(argv);
  return inheritMomo({ ...o, log: deps.log ?? ((s) => console.log(s)), now: deps.now });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(`이어받기 실패: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  });
}
