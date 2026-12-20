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
//   (O-74)
//   node apps/core/src/pages/cli.ts lint --db <사본.db> [--real] [--max 2] [--embed-url http://127.0.0.1:8809 --embed-model bge-m3]
//        밤 점검(코드) + 겹침 확인(--real 이면 구독 길 light 로 실제로, 아니면 규칙 제안만)
//   node apps/core/src/pages/cli.ts cluster --db <사본.db> [--real] [--max 2] [--sim 0.72] [--min 5]   안 붙은 자료 묶기 → 새 쪽 제안
//   node apps/core/src/pages/cli.ts facts --db <사본.db>                       기억 사실 → 근거 자료 잇기(코드)
//   node apps/core/src/pages/cli.ts hints --db <사본.db>                       기록 앱 쪽 낱말로 지난 독서·일기·메모 붙이기(규칙)
//   node apps/core/src/pages/cli.ts merge --db <사본.db> --proposal <id> | undo --db <사본.db> --merge <id>
//   node apps/core/src/pages/cli.ts metrics --db <DB> [--json]                품질 지표(운영 DB 면 읽기만 — v52 면 새 칸은 비어 나옴)
// --db 가 운영 DB(data/otto.db)면 export·metrics 말고는 멈춘다(마이그레이션·쓰기를 하므로).
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { askOnce } from "../agent/ask.ts";
import { childEnv } from "../agent/runtime.ts";
import { loadConfig } from "../config.ts";
import { openDb } from "../db/db.ts";
import { SourceStore } from "../sources/store.ts";
import { Attacher, ATTACH_KINDS, BATCH, RULE_ONLY_KINDS } from "./attach.ts";
import { exportPages } from "./export.ts";
import { HttpEmbedder } from "../sources/embed.ts";
import { modelFor } from "../agent/models.ts";
import { proposeFromClusters } from "./cluster.ts";
import { linkFacts } from "./fact-links.ts";
import { Linter, lintText } from "./lint.ts";
import { undoMerge } from "./merge.ts";
import { computeMetrics, metricsText } from "./metrics.ts";
import { Rewriter } from "./rewrite.ts";
import { PagesService } from "./service.ts";
import { QuietGate } from "../sources/gate.ts";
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

/** 구독 길 light(붙이기와 같은 길) — --real 일 때만, --max 번까지 */
function lightAsk(): ((system: string, prompt: string) => Promise<string>) | null {
  if (!process.argv.includes("--real")) return null;
  const cfg = loadConfig();
  const max = Number(arg("max") ?? 2);
  let calls = 0;
  return async (system, prompt) => {
    calls++;
    if (calls > max) throw new Error(`--max ${max} 넘음`);
    const t0 = Date.now();
    console.log(`--- 묻기 ${calls}: 입력 ${system.length + prompt.length}자`);
    const out = await askOnce({ model: modelFor(cfg, "pageAttach"), cwd: path.join(cfg.dataDir, "agent-workdir"), env: childEnv(cfg, path.join(cfg.dataDir, "claude-config")), timeoutMs: 120_000, effort: "low" }, system, prompt);
    console.log(`    답 ${out.length}자 ${((Date.now() - t0) / 1000).toFixed(1)}초: ${out.slice(0, 400)}`);
    return out;
  };
}

const embedArg = () => (arg("embed-url") ? new HttpEmbedder(arg("embed-url")!, arg("embed-model") ?? "bge-m3") : null);

async function lint(): Promise<void> {
  const { pages } = open();
  seedPages(pages, { backfill: false });
  const e = embedArg();
  const l = new Linter({ pages, embedder: () => e });
  const t0 = Date.now();
  const r = await l.run(lightAsk(), Number(arg("max") ?? 2));
  console.log(`점검 ${Date.now() - t0}ms: ${JSON.stringify({ ...r, error: r.error ? String(r.error) : null })}`);
  for (const x of l.list()) console.log(`  ${lintText(pages, x)}`);
  console.log(`열린 제안: ${pages.proposals("open").map((p) => (p.kind === "merge" ? `합치기 ${pages.get(p.pageId!)?.title} ← ${pages.get(p.otherPageId!)?.title} (${p.reason})` : `새 쪽 ${p.title}`)).join(" / ")}`);
}

async function cluster(): Promise<void> {
  const { pages } = open();
  seedPages(pages, { backfill: false });
  const t0 = Date.now();
  const r = await proposeFromClusters(pages, { now: Date.now(), model: arg("embed-model") ?? null, ask: lightAsk(), maxCalls: Number(arg("max") ?? 2), ...(arg("sim") ? { sim: Number(arg("sim")) } : {}), ...(arg("min") ? { min: Number(arg("min")) } : {}) });
  console.log(`묶기 ${Date.now() - t0}ms: ${JSON.stringify({ ...r, error: r.error ? String(r.error) : null })}`);
  for (const p of r.proposed) {
    const pr = pages.proposals("open").find((x) => x.id === p.id);
    console.log(`  새 쪽 「${p.title}」 ${p.size}개 — ${pr?.reason ?? ""}`);
    for (const id of (pr?.sourceIds ?? []).slice(0, 8)) {
      const s = pages.db.prepare("SELECT kind, title FROM sources WHERE id = ?").get(id) as { kind: string; title: string } | undefined;
      console.log(`     · ${s?.kind} ${s?.title.slice(0, 60)}`);
    }
  }
}

function facts(): void {
  const { pages } = open();
  let cur = 0;
  let linked = 0;
  const t0 = Date.now();
  for (;;) {
    const r = linkFacts(pages, cur);
    linked += r.linked;
    if (r.cursor === cur) break;
    cur = r.cursor;
  }
  const by = pages.db.prepare("SELECT m.source_type AS t, count(DISTINCT m.id) AS facts, count(DISTINCT f.fact_id) AS linked FROM memory_facts m LEFT JOIN fact_sources f ON f.fact_id = m.id GROUP BY m.source_type").all();
  console.log(`사실 근거 ${Date.now() - t0}ms: 이음 ${linked}개. 출처 종류별: ${JSON.stringify(by)}`);
}

function hints(): void {
  const { pages, sources } = open();
  seedPages(pages, { backfill: false });
  const svc = new PagesService({ pages, sources, gate: new QuietGate({ hours: [0, 0] }), askAttach: null, askRewrite: null, exportDir: null, words: { attached: () => "", inbox: () => "", propose: () => "", night: () => "", nightAsk: () => "" } });
  const n = svc.hintBackfillOnce();
  const by = pages.db.prepare("SELECT p.title, s.kind, count(*) AS n FROM page_sources x JOIN pages p ON p.id = x.page_id JOIN sources s ON s.id = x.source_id WHERE x.why = '기록 앱 낱말' GROUP BY p.title, s.kind").all();
  console.log(`기록 앱 낱말로 붙임 ${n}개: ${JSON.stringify(by)}`);
}

function mergeCmd(undo: boolean): void {
  const { pages } = open();
  if (undo) {
    console.log(`되돌림 → 쪽 ${undoMerge(pages, Number(arg("merge")))}`);
    return;
  }
  const id = pages.decide(Number(arg("proposal")), true);
  console.log(`합침 → 쪽 ${id}, merge_log ${JSON.stringify(pages.db.prepare("SELECT id, keep_page, gone_page FROM merge_log ORDER BY id DESC LIMIT 1").get())}`);
}

function metrics(): void {
  const { pages } = open(true);
  const m = computeMetrics(pages.db);
  console.log(process.argv.includes("--json") ? JSON.stringify(m, null, 2) : metricsText(m));
}

const cmd = process.argv[2];
if (cmd === "seed") seed();
else if (cmd === "attach") await attach();
else if (cmd === "rewrite") await rewrite();
else if (cmd === "export") exportCmd();
else if (cmd === "cost") cost();
else if (cmd === "lint") await lint();
else if (cmd === "cluster") await cluster();
else if (cmd === "facts") facts();
else if (cmd === "hints") hints();
else if (cmd === "merge") mergeCmd(false);
else if (cmd === "undo") mergeCmd(true);
else if (cmd === "metrics") metrics();
else console.log("seed | attach | rewrite | export | cost | lint | cluster | facts | hints | merge | undo | metrics — 머리 주석 참고");
