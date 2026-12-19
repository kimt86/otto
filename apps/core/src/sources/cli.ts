// 자료(sources) 손 도구(O-71) — 운영 DB 사본에서 뒤채움을 재고, 실제 자료로 찾기 평가를 돌린다. core 밖에서 손으로만.
// i18n-ignore-file — 개발자 도구 출력
//
//   node apps/core/src/sources/cli.ts backfill --db <사본.db> [--videos ~/video-blog] [--embed-url http://127.0.0.1:28811]
//   node apps/core/src/sources/cli.ts eval --db <사본.db> --questions <질문.json> [--embed-url …] [--k 5]
//   node apps/core/src/sources/cli.ts cost --db <사본.db>     맥락 줄(구독 길) 뒤채움 부르기 수·토큰 어림
//
// 질문 파일(저장소에 넣지 않는다 — 실제 개인 자료): [{ "q": "질문", "gold": ["rec_diary:12", …], "cat": "diary" }]
// --db 는 마이그레이션을 올리므로 운영 DB(data/otto.db)에는 쓰지 않는다 — 그 경로면 멈춘다.
import { readFileSync } from "node:fs";
import path from "node:path";
import { openDb } from "../db/db.ts";
import { HttpEmbedder } from "./embed.ts";
import { Ingestor } from "./ingest.ts";
import { GROUP } from "./context.ts";
import { scoreModes, type EvalQuestion } from "./eval.ts";
import { SourceSearch, type SearchMode } from "./search.ts";
import { SourceStore } from "./store.ts";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function embedderFrom(): Promise<HttpEmbedder | null> {
  const url = arg("embed-url");
  if (!url) return null;
  const h = (await (await fetch(`${url}/health`)).json()) as { model: string };
  return new HttpEmbedder(url, h.model);
}

function open(): SourceStore {
  const db = arg("db");
  if (!db) throw new Error("--db 가 필요하다");
  if (path.resolve(db).endsWith(path.join("data", "otto.db"))) throw new Error("운영 DB 에는 돌리지 않는다 — 사본을 만들어 쓴다");
  return new SourceStore(openDb(db));
}

async function backfill(): Promise<void> {
  const store = open();
  const e = await embedderFrom();
  const ing = new Ingestor({ store, embedder: () => e, collect: { videoDir: arg("videos") ?? null }, log: (m) => console.log(m) });
  const t0 = Date.now();
  let first = true;
  let embedded = 0;
  let embedMs = 0;
  for (;;) {
    const r = await ing.run({ maxEmbed: 512 });
    if (first) console.log(`모으기 ${r.collect.ms}ms, 색인 자료 ${r.indexed}개·조각 ${r.chunks}개, 더한 것 ${JSON.stringify(r.collect.added)}`);
    first = false;
    embedded += r.embedded;
    embedMs += r.embedMs;
    if (r.embedError) throw new Error(r.embedError);
    if (!r.embedded) break;
    console.log(`  벡터 누계 ${embedded}개 (${((embedMs / Math.max(1, embedded)) * 1000).toFixed(0)}ms/1000조각)`);
  }
  console.log(`끝 ${((Date.now() - t0) / 1000).toFixed(1)}초 — 벡터 ${embedded}개 ${(embedMs / 1000).toFixed(1)}초`);
  console.log(JSON.stringify(store.stats()));
}

async function evaluate(): Promise<void> {
  const store = open();
  const e = await embedderFrom();
  const k = Number(arg("k") ?? 5);
  const qs = JSON.parse(readFileSync(arg("questions")!, "utf8")) as EvalQuestion[];
  const search = new SourceSearch(store, () => e);
  const modes: SearchMode[] = e ? ["like", "keyword", "vector", "hybrid"] : ["like", "keyword"];
  const res = await scoreModes(store, search, qs, modes, k);
  console.log(`질문 ${qs.length}개, recall@${k} / MRR@${k} / 평균 ms`);
  for (const m of modes) {
    const r = res[m]!;
    console.log(`${m.padEnd(8)} recall ${r.recall.toFixed(3)}  MRR ${r.mrr.toFixed(3)}  ${r.ms.toFixed(1)}ms`);
  }
  console.log("종류별 recall:");
  for (const cat of Object.keys(res[modes[0]!]!.byCat)) console.log(`  ${cat.padEnd(13)} ${modes.map((m) => `${m} ${res[m]!.byCat[cat]!.hit}/${res[m]!.byCat[cat]!.n}`).join("  ")}`);
  if (process.argv.includes("--misses")) for (const m of modes) console.log(`놓침 ${m}: ${res[m]!.misses.join(" / ")}`);
}

function cost(): void {
  const store = open();
  // 구독 길 맥락 줄(context.ts): 자료마다 조각 GROUP 개씩 한 번. 입력 = 자료 전문(DOC 상한) + 조각 앞 400자 — 한국어 약 1.5자/토큰 어림
  const rows = store.db.prepare("SELECT length(s.text) AS doc, count(c.id) AS n FROM sources s JOIN chunks c ON c.source_id = s.id WHERE s.status = 'indexed' GROUP BY s.id").all() as { doc: number; n: number }[];
  let calls = 0;
  let input = 0;
  for (const r of rows) {
    const k = Math.ceil(r.n / GROUP);
    calls += k;
    input += k * (Math.min(r.doc, 30_000) / 1.5 + 300) + (r.n * 400) / 1.5;
  }
  console.log(`맥락 줄: 부르기 ${calls}번(자료 ${rows.length}개), 입력 약 ${(input / 1e6).toFixed(2)}M 토큰 · 출력 약 ${((rows.reduce((a, r) => a + r.n, 0) * 50) / 1e6).toFixed(2)}M 토큰. 기본 속도(10분마다 6번, 01~06시)면 약 ${Math.ceil(calls / 180)}밤`);
}

const cmd = process.argv[2];
if (cmd === "backfill") await backfill();
else if (cmd === "eval") await evaluate();
else if (cmd === "cost") cost();
else console.log("backfill | eval | cost — 머리 주석 참고");
