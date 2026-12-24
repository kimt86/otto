#!/usr/bin/env node
// 나날로그 → OTTO 에서 U47·U47b 가 옮기지 않은 나머지(O-113): 본문에 걸린 드라이브 첨부(동영상·녹음·PDF)와 시트 셋(가계부의 「계정」 탭·옛 투자 기록·나날이).
//   node scripts/cutover/import-google-leftovers.mjs            # 미리 보기 — DB·파일 그대로
//   node scripts/cutover/import-google-leftovers.mjs --apply    # 파일을 <data>/attachments/<sha256>.<ext> 로 받고, 본문 링크를 바꾸고, 시트를 직접 만드는 앱으로
//   옵션: --db <경로> --data-dir <경로> --only files,links,sheets,weights (files = 받기만, links = 받아 둔 것으로 본문 링크 바꾸기)
// 다시 돌려도 같다: 받은 파일은 manifest.json(드라이브 id → 이름·크기·md5)에 적어 건너뛰고, 시트 줄은 ext_id 로 한 줄.
// 받은 바이트의 크기와 md5 가 드라이브가 알려 준 값과 같을 때만 자리에 놓는다. 하나라도 실패하면 본문은 고치지 않는다.
// Google 은 읽기만 한다.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Repo } from "../../apps/core/src/db/repo.ts";
import { CustomStore } from "../../apps/core/src/records/custom.ts";
import { RecordRegistry } from "../../apps/core/src/records/registry.ts";
import { RecordStore } from "../../apps/core/src/records/store.ts";
import { WORKOUT_APP } from "../../apps/core/src/records/workout.ts";
import { blocksToMarkdown, docOf, extIdOf, parseWeightBody, str, textLines, weightNote } from "./google-records/convert.ts";
import { DRIVE, googleSource, SHEETS } from "./google-records/source.ts";
import { openTarget } from "./google-records/target.ts";
import { defaultDbPath, realDeps } from "./import-google-records.mjs";
import { parseDoc } from "./nanalog-read/doc/blocks.ts";
import { parseRows, rangeOf } from "./nanalog-read/store/schema.ts";
import { WEIGHTS } from "./nanalog-read/workout/spec.ts";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const LINK = /https:\/\/drive\.google\.com\/file\/d\/([\w-]{20,})\/view[^\s)]*/g;
const EXTS = new Set(["mov", "mp4", "m4a", "pdf"]);
const BODIES = ["diary", "travel", "memo"];

/** 옮길 시트. date = 날짜 칸(「2024-01」 같은 달도 그 달 1일로 바꾸지 않고 글로 둔다 — 원본 그대로) */
export const SHEETS_TO_MOVE = [
  { title: "나날로그 가계부", icon: "Wallet", tabs: { 계정: "가계부 계정" } },
  { title: "나날로그 옛 투자 기록", icon: "TrendingUp", tabs: { "보유 현황": "투자 보유 현황", "월별 스냅샷": "투자 월별 스냅샷", "자산 추이": "투자 자산 추이" } },
  { title: "나날로그 나날이", icon: "MessageCircle", tabs: { 대화: "나날이 대화", 기억: "나날이 기억" } },
];

/** 본문들에서 드라이브 파일 id 를 나온 순서로 */
export function linkedIds(bodies) {
  const out = new Set();
  for (const b of bodies) for (const m of b.matchAll(LINK)) out.add(m[1]);
  return [...out];
}

/** 받은 파일의 링크만 OTTO 주소로. 모르는 링크는 그대로 */
export function swapLinks(body, names) {
  return body.replace(LINK, (all, id) => (names[id] ? `/api/attachments/${names[id].file}` : all));
}

/**
 * 웨이트 본문에 표나 세트로 읽힌 줄이 있으면 메모를 「비고 + 본문 전체(문서 순서 그대로)」로. 둘 다 없으면 null(U47 이 넣은 메모 그대로).
 * 세트로 읽힌 문서도 원문을 남긴다 — 「아래 운동 중 2개 수행」 같은 말은 세트 칸에 들어갈 자리가 없다.
 * U47 은 글 줄만 읽어 표 안의 중량·반복 수를 버렸다. 사진은 이미 rec_photos 로 붙어 있어 뺀다.
 */
export function weightNoteWithTables(note, blocks) {
  if (!blocks.some((b) => b.kind === "locked") && !parseWeightBody(textLines(blocks).lines).sets.length) return null;
  return [note.trim(), blocksToMarkdown(blocks.filter((b) => b.kind !== "image"))].filter(Boolean).join("\n\n");
}

/** 시트 값(머리 줄 + 줄들) → 앱 정의와 줄. 칸 값은 원본과 맞춰 볼 수 있게 숫자·날짜·글 셋으로만 */
export function sheetToApp(values, icon) {
  const [head = [], ...rows] = values;
  const cell = (r, c) => (r[c] === undefined || r[c] === null ? "" : r[c]);
  const idAt = head.indexOf("ID");
  const cols = head.flatMap((h, c) => {
    if (c === idAt) return [];
    const vals = rows.map((r) => cell(r, c)).filter((v) => v !== "");
    const kind = vals.length && vals.every((v) => typeof v === "number") ? "number" : vals.length && vals.every((v) => typeof v === "boolean") ? "check" : vals.length && vals.every((v) => /^\d{4}-\d{2}-\d{2}$/.test(v)) ? "date" : vals.some((v) => String(v).length > 200) ? "longtext" : "text";
    return [{ at: c, col: { key: `c${c + 1}`, header: String(h), kind } }];
  });
  const date = cols.find((c) => c.col.kind === "date")?.col.key;
  const title = cols.find((c) => c.col.key !== date).col.key;
  return {
    spec: { format: 1, icon, cols: cols.map((c) => c.col), ...(date ? { date } : {}), record: { title: `{${title}}` } },
    rows: rows.flatMap((r, i) => {
      const data = Object.fromEntries(cols.map((c) => [c.col.key, cell(r, c.at)]).filter(([, v]) => v !== ""));
      return Object.keys(data).length ? [{ ext: String(cell(r, idAt) || `row${i + 2}`), data }] : [];
    }),
  };
}

const hashOf = (b, a) => createHash(a).update(b).digest("hex");

async function pool(items, n, fn) {
  const q = [...items];
  await Promise.all(Array.from({ length: n }, async () => { for (let x; (x = q.shift()) !== undefined; ) await fn(x); }));
}

export async function main(argv, deps = {}) {
  const opt = (k) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : null);
  const apply = argv.includes("--apply");
  const only = (opt("--only") ?? "files,links,sheets,weights").split(",");
  const log = deps.log ?? console.log;
  const dataDir = path.resolve(opt("--data-dir") ?? path.resolve(REPO_ROOT, process.env.OTTO_DATA_DIR ?? "data"));
  const api = await (deps.api ?? realDeps.api)();
  const target = openTarget(opt("--db") ?? defaultDbPath(), apply);
  const report = { files: 0, got: 0, bytes: 0, failed: [], bodies: 0, links: 0, apps: [], weights: { docs: 0, tables: 0, written: 0, already: 0, kept: [] } };
  try {
    const db = target.db;
    const repo = new Repo(db);
    if (only.includes("files") || only.includes("links")) {
      const root = path.join(dataDir, "attachments");
      const manifestPath = path.join(root, "manifest.json");
      const names = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, "utf8")) : {};
      const read = () => BODIES.flatMap((app) => db.prepare(`SELECT id, body_md FROM rec_${app}`).all().map((r) => ({ app, id: r.id, body: r.body_md })));
      const ids = linkedIds(read().map((r) => r.body));
      report.files = ids.length;
      if (apply) fs.mkdirSync(root, { recursive: true, mode: 0o700 });
      if (only.includes("files")) await pool(ids, 3, async (id) => {
        try {
          const m = await api.get(`${DRIVE}/files/${id}`, { query: { fields: "id,name,mimeType,size,md5Checksum" } });
          const ext = path.extname(m.name).slice(1).toLowerCase();
          if (!EXTS.has(ext) || !m.md5Checksum) throw new Error(`모르는 형식 ${m.mimeType}`);
          report.bytes += Number(m.size);
          const had = names[id];
          if (had && fs.existsSync(path.join(root, had.file)) && fs.statSync(path.join(root, had.file)).size === Number(m.size) && had.md5 === m.md5Checksum) return void report.got++;
          if (!apply) return;
          const bytes = await api.get(`${DRIVE}/files/${id}`, { query: { alt: "media" }, as: "bytes" });
          if (bytes.length !== Number(m.size) || hashOf(bytes, "md5") !== m.md5Checksum) throw new Error("크기나 md5 가 드라이브와 다름");
          const file = `${hashOf(bytes, "sha256")}.${ext}`;
          const tmp = path.join(root, `.${id}.part`);
          fs.writeFileSync(tmp, bytes, { mode: 0o600 });
          fs.renameSync(tmp, path.join(root, file));
          names[id] = { file, name: m.name, bytes: bytes.length, md5: m.md5Checksum };
          fs.writeFileSync(`${manifestPath}.part`, JSON.stringify(names, null, 1), { mode: 0o600 });
          fs.renameSync(`${manifestPath}.part`, manifestPath);
          report.got++;
        } catch (e) {
          report.failed.push(`${id}: ${e instanceof Error ? e.message : e}`);
        }
      });
      const missing = ids.filter((id) => !names[id] || !fs.existsSync(path.join(root, names[id].file)));
      if (only.includes("links") && apply && missing.length) throw new Error(`아직 받지 못한 첨부 ${missing.length}개 — 본문을 고치지 않음`);
      if (only.includes("links") && apply && !report.failed.length) {
        const records = new RecordStore(repo, new RecordRegistry());
        for (const r of read()) {
          const next = swapLinks(r.body, names);
          if (next === r.body) continue;
          report.links += [...r.body.matchAll(LINK)].length - [...next.matchAll(LINK)].length;
          records.update(r.app, r.id, { bodyMd: next }, { actor: "import" });
          report.bodies++;
        }
      }
      log(`첨부: 본문에 걸린 파일 ${report.files} · 받아 둔 것 ${report.got} · ${(report.bytes / 1e6).toFixed(1)}MB · 실패 ${report.failed.length} · 고친 본문 ${report.bodies}(링크 ${report.links})`);
      for (const f of report.failed) log(`  실패 ${f}`);
    }
    if (only.includes("sheets")) {
      const custom = new CustomStore(repo);
      for (const s of SHEETS_TO_MOVE) {
        const q = `name='${s.title}' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`;
        const found = (await api.get(`${DRIVE}/files`, { query: { q, fields: "files(id,name)" } })).files ?? [];
        if (found.length !== 1) throw new Error(`시트 「${s.title}」 ${found.length}개 — 하나여야 함`);
        for (const [tab, name] of Object.entries(s.tabs)) {
          const url = `${SHEETS}/${found[0].id}/values/${encodeURIComponent(`'${tab}'`)}`;
          const values = (await api.get(url, { query: { valueRenderOption: "UNFORMATTED_VALUE", dateTimeRenderOption: "FORMATTED_STRING" } })).values ?? [];
          const { spec, rows } = sheetToApp(values, s.icon);
          const appExt = `nanalog:sheet:${found[0].id}:${tab}`;
          const have = custom.listApps().find((a) => a.extId === appExt);
          const app = have ?? custom.createApp({ name, spec, extId: appExt }, "import");
          let created = 0;
          for (const r of rows) if (custom.upsertRowByExtId(app.id, `nanalog:${r.ext}`, r.data, { actor: "import" }).created) created++;
          // 넣은 뒤 다시 읽어 칸마다 원본과 맞춰 본다
          let diff = 0;
          for (const r of rows) {
            const got = custom.getRowByExtId(app.id, `nanalog:${r.ext}`)?.data ?? {};
            for (const c of spec.cols) if (String(got[c.key] ?? "").trim() !== String(r.data[c.key] ?? "").trim()) diff++;
          }
          const n = custom.listRows(app.id, { limit: 5000 }).length;
          report.apps.push({ name, sheet: rows.length, otto: n, created, diff });
          log(`시트 「${tab}」 → 앱 「${name}」: 시트 ${rows.length}줄 · 오토 ${n}줄 · 새로 ${created} · 다른 칸 ${diff}`);
        }
      }
    }
    if (only.includes("weights")) {
      const registry = new RecordRegistry();
      registry.register(WORKOUT_APP);
      const records = new RecordStore(repo, registry);
      const source = googleSource(api);
      const sheet = (await source.findByProp("workout"))[0];
      const rows = sheet ? parseRows(WEIGHTS, (await source.batchGet(sheet.id, [rangeOf(WEIGHTS)]))[0]) : [];
      const w = report.weights;
      await pool(rows.filter((r) => docOf(r, "body")), 4, async (row) => {
        const blocks = parseDoc(await source.readDoc(docOf(row, "body"))).blocks.map((p) => p.block);
        w.docs++;
        const want = weightNoteWithTables(str(row.values.note) ?? "", blocks);
        if (want === null) return;
        w.tables++;
        const had = db.prepare("SELECT id, note FROM rec_workout WHERE ext_id = ?").get(extIdOf("workout:weight", row));
        if (had?.note === want) return void w.already++;
        // U47 이 넣은 그대로일 때만 바꾼다 — 사용자가 고친 메모는 덮지 않는다
        const u47 = weightNote(str(row.values.note) ?? "", parseWeightBody(textLines(blocks).lines).unread) ?? "";
        if (!had || had.note !== u47) return void w.kept.push(row.row);
        records.update("workout", had.id, { note: want }, { actor: "import" });
        w.written++;
      });
      log(`웨이트: 본문 ${w.docs} · 표·세트 있는 본문 ${w.tables} · 메모에 넣음 ${w.written} · 이미 있음 ${w.already} · 손대지 않음 ${w.kept.length}${w.kept.length ? `(${w.kept.join(",")}행)` : ""}`);
    }
    return report;
  } finally {
    target.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (r) => process.exit(r.failed.length || r.apps.some((a) => a.diff || a.sheet !== a.otto) ? 1 : 0),
    (e) => { console.error(`실패: ${e instanceof Error ? e.message : e}`); process.exit(1); },
  );
}
