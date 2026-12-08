#!/usr/bin/env node
// 바꿔치기 미리 해 보기(U49). 운영(OTTO 8800·8801, 모모 8780·8781…)·Keychain·Google·Cloudflare·launchd 는 건드리지 않는다.
// 임시 폴더에서 이어받기·가져오기 네 스크립트를 돌리고, 그 DB 로 otto-core 를 시험 포트(28800~28899)에 띄워 주요 API 200 을 본 뒤 끈다.
// 하는 일 전부는 ./dry-run/run.ts 머리 주석, 바꿔치기 순서는 docs/cutover.md.
//
// 사용:
//   node scripts/cutover/dry-run.mjs                                   # 합성 모모 DB(가짜 이름·가짜 값) — 에이전트는 이것만
//   node scripts/cutover/dry-run.mjs --momo-db <모모 DB 사본>           # 사용자용: sqlite3 .backup 으로 만든 사본(모모 운영 data 폴더 안 파일은 거절)
//   옵션: --momo-data <모모 data 사본 폴더>(사용자용), --ports <web,machine,relay>(28800~28899 만 — 운영 포트는 거절),
//         --keep(임시 폴더를 남겨 core.log·otto.db 를 볼 수 있게), --tmp-root <폴더>(임시 폴더를 만들 곳, 기본 os 임시 폴더)
// 끝 코드: 모두 통과 0, 하나라도 실패 1.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DryRunError, parsePorts, runDryRun } from "./dry-run/run.ts";

export function parseArgs(argv) {
  const o = { momoDb: null, momoData: null, ports: null, keep: false, tmpRoot: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--momo-db") o.momoDb = argv[++i] ?? null;
    else if (a === "--momo-data") o.momoData = argv[++i] ?? null;
    else if (a === "--ports") o.ports = parsePorts(String(argv[++i] ?? ""));
    else if (a === "--keep") o.keep = true;
    else if (a === "--tmp-root") o.tmpRoot = argv[++i] ?? null;
    else throw new DryRunError(`모르는 옵션: ${a}`);
  }
  if (o.momoData && !o.momoDb) throw new DryRunError("--momo-data 는 --momo-db 와 함께");
  return o;
}

/** deps: { log?: (s) => void, startTimeoutMs?: number } */
export async function main(argv, deps = {}) {
  const o = parseArgs(argv);
  return runDryRun({
    momoDb: o.momoDb,
    momoData: o.momoData,
    ports: o.ports,
    keep: o.keep,
    ...(o.tmpRoot ? { tmpRoot: o.tmpRoot } : {}),
    ...(deps.startTimeoutMs ? { startTimeoutMs: deps.startTimeoutMs } : {}),
    log: deps.log ?? ((s) => console.log(s)),
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2))
    .then((rep) => process.exit(rep.ok ? 0 : 1))
    .catch((e) => {
      console.error(`dry-run 실패: ${e instanceof Error ? e.message : String(e)}`);
      process.exit(1);
    });
}
