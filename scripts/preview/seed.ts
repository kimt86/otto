// 미리 보기 가짜 데이터 만들기: node scripts/preview/seed.ts --data-dir <폴더> [--now <ISO>] [--seed <수>]
// 그 폴더의 otto.db(와 blog/·voice/·videos/channels.json)를 새로 만든다 — 있던 otto.db 는 지운다. 운영 데이터 폴더(data/ 바로 아래)는 거절한다.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildPreview } from "./build.ts";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export function parseArgs(argv: string[]): { dataDir: string; now?: number; seed?: number } {
  let dataDir = "";
  let now: number | undefined;
  let seed: number | undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = argv[i + 1];
    if (a === "--data-dir" && v) (dataDir = v), i++;
    else if (a === "--now" && v) (now = Date.parse(v)), i++;
    else if (a === "--seed" && v) (seed = Number(v)), i++;
    else throw new Error(`모르는 인자: ${a}`);
  }
  if (!dataDir) throw new Error("--data-dir <폴더> 가 필요해요");
  if (now !== undefined && Number.isNaN(now)) throw new Error("--now 는 ISO 시각");
  const abs = path.resolve(dataDir);
  // 진짜 데이터 폴더(<저장소>/data 그 자체)를 덮지 않게
  if (abs === path.join(REPO, "data")) throw new Error("운영 데이터 폴더(data/)에는 만들지 않아요 — data/preview-next 같은 하위 폴더를 주세요");
  return { dataDir: abs, ...(now !== undefined ? { now } : {}), ...(seed !== undefined ? { seed } : {}) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = parseArgs(process.argv.slice(2));
    const t0 = Date.now();
    const r = await buildPreview({ ...args, log: (m) => console.log(`· ${m}`) });
    console.log(`만듦: ${r.dbPath} (${Date.now() - t0}ms) · 영상 글 ${r.posts}편 · 목소리 샘플 ${r.voices}개`);
    for (const [t, n] of Object.entries(r.counts)) console.log(`  ${t.padEnd(26)} ${n}`);
  } catch (e) {
    console.error(`실패: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
    process.exit(1);
  }
}
