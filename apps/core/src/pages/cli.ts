// 주제 쪽 손 도구(O-72) — 운영 DB 사본에서 씨앗·붙이기·다시 쓰기를 재고, 마크다운으로 내보낸다. core 밖에서 손으로만.
// i18n-ignore-file — 개발자 도구 출력
//
//   node apps/core/src/pages/cli.ts seed --db <사본.db>                       씨앗(멱등) + 쪽 목록
//   node apps/core/src/pages/cli.ts attach --db <사본.db> [--sample 60] [--all] 최근 자료 붙이기 판단(규칙 — 모델 없이). DB 는 바꾸지 않음
//   node apps/core/src/pages/cli.ts rewrite --db <사본.db> --pages 3,7 [--real] [--max 3]
//        --real 이면 구독 계정 길로 실제로 묻는다(쪽마다 한 번, --max 까지). 토큰은 core 처럼:
//        CLAUDE_CODE_OAUTH_TOKEN="$(security find-generic-password -s otto-claude-oauth-token -w)" node … --real
//   node apps/core/src/pages/cli.ts export --db <DB> --dir <폴더>             마크다운 내보내기(운영 DB 면 읽기만)
//   node apps/core/src/pages/cli.ts cost --db <사본.db>                       밤마다 부르기 수 어림(지난 14일 자료 수로)
// --db 가 운영 DB(data/otto.db)면 export 말고는 멈춘다(마이그레이션·쓰기를 하므로).
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { askOnce } from "../agent/ask.ts";
import { childEnv } from "../agent/runtime.ts";
import { loadConfig } from "../config.ts";
import { openDb } from "../db/db.ts";
import { SourceStore } from "../sources/store.ts";
import { Attacher, ATTACH_KINDS, BATCH, RULE_ONLY_KINDS } from "./attach.ts";
import { exportPages } from "./export.ts";
import { Rewriter } from "./rewrite.ts";
import { seedPages } from "./seed.ts";
import { PageStore } from "./store.ts";

const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};

function open(allowProd = false): { pages: PageStore; sources: SourceStore } {
  const db = arg("db");
  if (!db) throw new Error("--db 가 필요하다");
  const prod = path.resolve(db).endsWith(path.join("data", "otto.db"));
  if (prod && !allowProd) throw new Error("운영 DB 에는 돌리지 않는다 — 사본을 만들어 쓴다");
  // 운영 DB 는 읽기만(마이그레이션 안 돌림)
  const d = prod ? new DatabaseSync(db, { readOnly: true }) : openDb(db);
  return { pages: new PageStore(d), sources: new SourceStore(d) };
}

function seed(): void {
  const { pages } = open();
  const t0 = Date.now();
  const r = seedPages(pages);
  console.log(`씨앗 ${Date.now() - t0}ms: ${JSON.stringify(r)}`);
  const by: Record<string, number> = {};
  for (const p of pages.list()) by[p.kind] = (by[p.kind] ?? 0) + 1;
  console.log(`쪽 종류별: ${JSON.stringify(by)}`);
  for (const p of pages.list()) console.log(`  [${p.id}] ${p.kind.padEnd(7)} ${p.title} — 근거 ${pages.sourceCount(p.id)}(대기 ${pages.pending(p.id).length}) 기록 묶음 ${pages.bindings(p.id).length}`);
}

async function attach(): Promise<void> {
  const { pages, sources } = open();
  seedPages(pages, { backfill: false });
  const n = Number(arg("sample") ?? 60);
  const kinds = process.argv.includes("--all") ? [...ATTACH_KINDS, ...RULE_ONLY_KINDS] : [...ATTACH_KINDS];
  const rows = pages.db.prepare(`SELECT id FROM sources WHERE status = 'indexed' AND kind IN (${kinds.map(() => "?").join(", ")}) ORDER BY captured_at DESC LIMIT ?`).all(...kinds, n) as { id: number }[];
  const list = rows.map((r) => sources.get(Number(r.id))!).reverse();
  const a = new Attacher({ pages, sources });
  const t0 = Date.now();
  const { decisions } = await a.decide(list, null);
  const ms = Date.now() - t0;
  const byPage: Record<string, number> = {};
  let none = 0;
  let inbox = 0;
  let withCand = 0;
  for (const d of decisions) {
    const cands = await a.candidates(sources.get(d.sourceId)!);
    if (cands.length) withCand++;
    if (d.inbox) inbox++;
    if (!d.pages.length && !d.inbox) none++;
    for (const id of d.pages) byPage[pages.get(id)!.title] = (byPage[pages.get(id)!.title] ?? 0) + 1;
    const s = sources.get(d.sourceId)!;
    console.log(`  ${s.kind.padEnd(8)} ${s.capturedAt.slice(0, 10)} ${s.title.slice(0, 40).padEnd(40)} → ${d.pages.map((id) => pages.get(id)!.title).join(", ") || (d.inbox ? "받은 함" : "-")}   (후보 ${cands.map((c) => `${c.title}${c.alias ? "*" : ""}`).join(", ")})`);
  }
  const modelItems = list.filter((s) => (ATTACH_KINDS as readonly string[]).includes(s.kind)).length;
  console.log(`자료 ${list.length}개(${ms}ms): 붙임 ${list.length - none - inbox} · 받은 함 ${inbox} · 안 붙임 ${none} · 후보 있음 ${withCand}`);
  console.log(`쪽별: ${JSON.stringify(byPage)}`);
  console.log(`모델이면 부르기 ${Math.ceil(modelItems / BATCH)}번(모델에 묻는 자료 ${modelItems}개, ${BATCH}개씩)`);
}

async function rewrite(): Promise<void> {
  const { pages, sources } = open();
  seedPages(pages);
  const ids = (arg("pages") ?? "").split(",").map(Number).filter(Boolean);
  const real = process.argv.includes("--real");
  const max = Number(arg("max") ?? 3);
  const r = new Rewriter(pages, sources);
  const cfg = loadConfig();
  let calls = 0;
  const ask = async (system: string, prompt: string): Promise<string> => {
    calls++;
    if (calls > max) throw new Error(`--max ${max} 넘음`);
    console.log(`--- 묻기 ${calls}: 입력 ${system.length + prompt.length}자`);
    if (!real) return JSON.stringify({ summary: "(가짜)", body: "", changes: [] });
    const t0 = Date.now();
    const out = await askOnce({ model: process.env.OTTO_MODEL_CHAT ?? cfg.models.chat, cwd: path.join(cfg.dataDir, "agent-workdir"), env: childEnv(cfg, path.join(cfg.dataDir, "claude-config")), timeoutMs: 300_000, effort: "medium" }, system, prompt);
    console.log(`    답 ${out.length}자 ${((Date.now() - t0) / 1000).toFixed(1)}초`);
    return out;
  };
  for (const id of ids) {
    const p = pages.get(id);
    if (!p) continue;
    const m = r.material(p);
    console.log(`\n=== [${id}] ${p.title}: 새 근거 자료 ${m.sources.length}·사실 ${m.facts.length} (${m.chars}자, 다음으로 넘김 ${m.left})`);
    if (process.argv.includes("--prompt")) console.log(r.prompt(p, m, []));
    const res = await r.rewrite(id, ask);
    console.log(`결과: ${JSON.stringify(res)}`);
    const after = pages.get(id)!;
    console.log(`요약: ${after.summary}\n${after.body}`);
    console.log(`바뀐 것: ${JSON.stringify(pages.revisions(id, 1)[0]?.changes ?? [])}  잇기: ${JSON.stringify(pages.links(id))}`);
  }
  console.log(`\n제안: ${JSON.stringify(pages.proposals())}`);
}

function exportCmd(): void {
  const { pages } = open(true);
  const dir = arg("dir");
  if (!dir) throw new Error("--dir 가 필요하다");
  console.log(JSON.stringify(exportPages(pages, dir)));
}

function cost(): void {
  const { pages } = open();
  seedPages(pages, { backfill: false });
  const kinds = [...ATTACH_KINDS];
  const days = pages.db
    .prepare(`SELECT substr(captured_at, 1, 10) AS d, count(*) AS n FROM sources WHERE status = 'indexed' AND kind IN (${kinds.map(() => "?").join(", ")}) AND captured_at >= date('now', '-14 day') GROUP BY d`)
    .all(...kinds) as { d: string; n: number }[];
  const per = days.map((x) => Number(x.n));
  const avg = per.reduce((a, b) => a + b, 0) / Math.max(1, per.length);
  const max = Math.max(0, ...per);
  const dirty = pages.dirtyPages(1000).length;
  console.log(`지난 14일 모델에 묻는 자료: 하루 평균 ${avg.toFixed(1)}개, 많은 날 ${max}개 → 붙이기 부르기 하루 ${Math.ceil(avg / BATCH)}~${Math.ceil(max / BATCH)}번`);
  console.log(`처음 다시 쓸 쪽 ${dirty}개 — 밤마다 12쪽이면 ${Math.ceil(dirty / 12)}밤`);
}

const cmd = process.argv[2];
if (cmd === "seed") seed();
else if (cmd === "attach") await attach();
else if (cmd === "rewrite") await rewrite();
else if (cmd === "export") exportCmd();
else if (cmd === "cost") cost();
else console.log("seed | attach | rewrite | export | cost — 머리 주석 참고");
