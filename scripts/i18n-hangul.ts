// 남은 한글 화면 글 세기(O-51 ②-2a) — `pnpm i18n:hangul [--area <id>] [--list] [--md]`
// 자리(packages/shared/src/i18n/areas.ts)마다 「한글이 남은 파일 수 · 화면 글 줄 수 · 로그 줄 수」를 낸다.
// 무엇을 세고 무엇을 빼는지는 packages/shared/src/i18n/hangul-scan.ts 머리. 주석·정규식·시험·i18n-ignore 표지는 빠진다.
// --list: 그 자리의 줄을 모두(파일:줄 글). --md: docs/open-items.md 에 붙일 표.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { AREAS, areaOf } from "../packages/shared/src/i18n/areas.ts";
import { scanHangul, skipFile } from "../packages/shared/src/i18n/hangul-scan.ts";

const root = path.resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const only = args.includes("--area") ? args[args.indexOf("--area") + 1] : null;
const list = args.includes("--list");
const md = args.includes("--md");

const ROOTS = ["apps/web/src", "apps/core/src", "apps/g2/src", "apps/relay/src", "connectors"];

function walk(dir: string, acc: string[]): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist") continue;
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p, acc);
    else if (/\.(ts|tsx)$/.test(name)) acc.push(p);
  }
  return acc;
}

type Row = { files: number; ui: number; log: number; lines: string[] };
const rows = new Map<string, Row>(AREAS.map((a) => [a.id, { files: 0, ui: 0, log: 0, lines: [] }]));

for (const r of ROOTS) {
  for (const abs of walk(path.join(root, r), [])) {
    const rel = path.relative(root, abs);
    if (skipFile(rel)) continue;
    const area = areaOf(rel);
    if (!area) continue;
    const hits = scanHangul(readFileSync(abs, "utf8"));
    const ui = hits.filter((h) => h.kind === "ui");
    const row = rows.get(area.id)!;
    if (ui.length) row.files++;
    row.ui += ui.length;
    row.log += hits.length - ui.length;
    if (list && (!only || only === area.id)) for (const h of ui) row.lines.push(`${rel}:${h.line}  ${h.text}`);
  }
}

const shown = AREAS.filter((a) => !only || a.id === only);
if (md) {
  console.log("| 자리 | 앱 | 파일 | 화면 글 줄 | 로그 줄 | 무엇 |");
  console.log("|---|---|---|---|---|---|");
}
let totFiles = 0;
let totUi = 0;
let totLog = 0;
for (const a of shown) {
  const r = rows.get(a.id)!;
  totFiles += r.files;
  totUi += r.ui;
  totLog += r.log;
  if (md) console.log(`| ${a.id} | ${a.app} | ${r.files} | ${r.ui} | ${r.log} | ${a.note} |`);
  else console.log(`${a.id.padEnd(12)} ${a.app.padEnd(10)} files ${String(r.files).padStart(4)}  ui ${String(r.ui).padStart(5)}  log ${String(r.log).padStart(4)}`);
  if (list) for (const l of r.lines) console.log(`  ${l}`);
}
if (md) console.log(`| 합 | | ${totFiles} | ${totUi} | ${totLog} | |`);
else console.log(`${"total".padEnd(23)} files ${String(totFiles).padStart(4)}  ui ${String(totUi).padStart(5)}  log ${String(totLog).padStart(4)}`);
