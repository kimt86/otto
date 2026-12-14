// 미리 보기 가짜 데이터 만들기: node scripts/preview/seed.ts --data-dir <폴더> [--now <ISO>] [--seed <수>] [--lang ko|en] [--tz <IANA 시간대>]
// --lang en 은 데이터 글을 영어로(en.ts), --tz 는 날짜·시각을 그 시간대 벽시계로 만든다(기본 Asia/Seoul — 시험 core 의 OTTO_TIME_ZONE 과 맞춘다).
// 그 폴더의 otto.db(와 blog/·voice/·videos/channels.json)를 새로 만든다 — 있던 otto.db 는 지운다. 운영 데이터 폴더(data/ 바로 아래)는 거절한다.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildPreview } from "./build.ts";
import { isTimeZone } from "../../packages/shared/src/tz.ts";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export function parseArgs(argv: string[]): { dataDir: string; now?: number; seed?: number; lang?: "ko" | "en"; timeZone?: string } {
  let dataDir = "";
  let lang: "ko" | "en" | undefined;
  let timeZone: string | undefined;
  let now: number | undefined;
  let seed: number | undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = argv[i + 1];
    if (a === "--data-dir" && v) (dataDir = v), i++;
    else if (a === "--now" && v) (now = Date.parse(v)), i++;
    else if (a === "--seed" && v) (seed = Number(v)), i++;
    else if (a === "--lang" && (v === "ko" || v === "en")) (lang = v), i++;
    else if (a === "--tz" && v) (timeZone = v), i++;
    else throw new Error(`모르는 인자: ${a}`);
  }
  if (!dataDir) throw new Error("--data-dir <폴더> 가 필요해요");
  if (now !== undefined && Number.isNaN(now)) throw new Error("--now 는 ISO 시각");
  if (timeZone !== undefined && !isTimeZone(timeZone)) throw new Error("--tz 는 IANA 시간대(예: America/New_York)");
  const abs = path.resolve(dataDir);
  // 진짜 데이터 폴더(<저장소>/data 그 자체)를 덮지 않게
  if (abs === path.join(REPO, "data")) throw new Error("운영 데이터 폴더(data/)에는 만들지 않아요 — data/preview-next 같은 하위 폴더를 주세요");
  return { dataDir: abs, ...(now !== undefined ? { now } : {}), ...(seed !== undefined ? { seed } : {}), ...(lang ? { lang } : {}), ...(timeZone ? { timeZone } : {}) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = parseArgs(process.argv.slice(2));
    const t0 = Date.now();
    const r = await buildPreview({ ...args, log: (m) => console.log(`· ${m}`) });
    console.log(`만듦: ${r.dbPath} (${Date.now() - t0}ms) · 영상 글 ${r.posts}편 · 목소리 샘플 ${r.voices}개`);
    for (const [t, n] of Object.entries(r.counts)) console.log(`  ${t.padEnd(26)} ${n}`);
    if (r.untranslated?.length) {
      console.log(`사전에 없어 한글이 남은 글 ${r.untranslated.length}개(en-dict.ts 에 더할 것):`);
      for (const x of r.untranslated) console.log(`  ${JSON.stringify(x)}`);
    }
  } catch (e) {
    console.error(`실패: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
    process.exit(1);
  }
}
