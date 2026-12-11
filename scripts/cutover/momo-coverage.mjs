#!/usr/bin/env node
// 모모 소스 파일 목록 대조(U49 — O-02 「v1 = 모모 전부」를 기계로 확인). 모모 저장소는 읽기만 한다(파일 목록과 이름만, 내용은 열지 않음).
//
// 사용:
//   node scripts/cutover/momo-coverage.mjs                    # 모모 ~/Projects/momo ↔ 이 저장소. 빠진 파일이 있으면 끝 코드 1
//   옵션: --momo <모모 저장소>, --otto <OTTO 저장소>, --verbose(옮긴 파일·안 옮긴 파일 한 줄씩), --json
//
// 대조 규칙(파일마다 이 순서로):
//   1. 옮김(경로): 같은 경로, 또는 이름 바꿈 표(RENAMES — 경로 앞머리·파일 하나)와 낱말 바꿈(momo→otto, Momo→Otto)을 거친 경로가 OTTO 에 있다.
//   2. 안 옮김: docs/migration.md §2.1 「안 옮김 목록」 줄의 `경로 패턴`(백틱 안, / 가 든 것)에 맞는다. * = 한 조각 안, ** = 여러 조각.
//   3. 옮김(이름): 같은 꾸러미(apps/web·apps/core·packages/shared …) 안 어딘가에 바꾼 이름과 같은 파일 이름이 있다(자리를 옮긴 복사 — 예: web 오늘 탭 today/).
//   4. 셋 다 아니면 빠짐 — 이름 바꿈 표나 §2.1 에 한 줄을 더하거나, 옮겨야 한다.
// 소스 파일: apps/·packages/·connectors/·scripts/ 아래 .ts·.tsx·.mjs·.py·.css·.sh(node_modules·dist·dist-remote·.venv·점으로 시작하는 폴더 제외).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SOURCE_DIRS = ["apps", "packages", "connectors", "scripts"];
export const SOURCE_EXT = /\.(ts|tsx|mjs|py|css|sh)$/;
export const SKIP_DIRS = new Set(["node_modules", "dist", "dist-remote", "coverage", "build"]);

/**
 * 이름 바꿈 표 [모모 경로(앞머리면 / 로 끝남), OTTO 경로]. 위에서부터 처음 맞는 것 하나만 쓴다(파일 하나 → 폴더 앞머리 순).
 * 낱말 바꿈(momo→otto)은 표를 거친 뒤 따로 한 번 더 해 본다.
 */
export const RENAMES = [
  // 기록 탭(U37a): 나날로그 공용 파일 중 이름이 바뀐 것 — open-items U37a 「§2.1 에 더할 줄」
  ["apps/web/src/nanalog/nanalog-space.css", "apps/web/src/records/records-space.css"],
  ["apps/web/src/nanalog/lib/ui/undoDelete.ts", "apps/web/src/records/delete-queue.ts"],
  ["apps/web/src/nanalog/lib/ui/undoDelete.test.ts", "apps/web/src/records/delete-queue.test.ts"],
  // 기록 앱 화면(U38·U39): 모델 파일로 합침, 화면 시험은 extra-screens.test 로 합침 — open-items U38·U39
  ["apps/web/src/nanalog/diary/feed.ts", "apps/web/src/records/diary/diary-model.ts"],
  ["apps/web/src/videos.ts", "apps/web/src/tools/youtube/model.ts"], // O-39 도구 「유튜브 → 글」로 옮김
  ["apps/web/src/nanalog/custom/custom-app.test.tsx", "apps/web/src/records/extra-screens.test.tsx"],
  ["apps/web/src/nanalog/vault/vault.test.tsx", "apps/web/src/records/extra-screens.test.tsx"],
  ["apps/web/src/nanalog/media.test.tsx", "apps/web/src/records/extra-screens.test.tsx"],
  // 캘린더 얹기(G1-2): 다른 기록·Google 일정 읽기는 calendar-data.ts 하나로, 얹기 흐름 시험은 calendar.test.tsx 로 — docs/migration.md §2.1
  ["apps/web/src/nanalog/calendar/cal-data.ts", "apps/web/src/records/calendar/calendar-data.ts"],
  ["apps/web/src/nanalog/calendar/google-events.ts", "apps/web/src/records/calendar/calendar-data.ts"],
  ["apps/web/src/nanalog/calendar/calendar-flow.test.ts", "apps/web/src/records/calendar/calendar.test.tsx"],
  // 프로젝트(U20): 모모 src/projects.ts 한 파일 → projects/ 폴더(규칙·서비스)
  ["apps/core/src/projects.ts", "apps/core/src/projects/service.ts"],
  ["apps/core/src/projects.test.ts", "apps/core/src/projects/service.test.ts"],
  // 맡긴 일 API(U34): 모모 api/tasks.ts 는 Aside 맡긴 일 API(/api/aside/*) — docs/migration.md §2 「Google 할 일 경로」 줄
  ["apps/core/src/api/tasks.ts", "apps/core/src/api/aside.ts"],
  // 나날로그 읽기 쪽(U47·U47b): 가져오기 스크립트가 읽는 부분만 복사 — 나머지 lib 는 §2.1
  ["apps/web/src/nanalog/lib/", "scripts/cutover/nanalog-read/"],
  // 기록 탭 폴더(U37a~U39)
  ["apps/web/src/nanalog/", "apps/web/src/records/"],
];

/** 모모 경로 → 시험해 볼 OTTO 경로들(차례대로) */
export function candidates(file) {
  const out = [file];
  for (const [from, to] of RENAMES) {
    if (from.endsWith("/") ? file.startsWith(from) : file === from) {
      out.push(to + (from.endsWith("/") ? file.slice(from.length) : ""));
      break;
    }
  }
  for (const p of [...out]) {
    const w = p.replace(/momo/g, "otto").replace(/Momo/g, "Otto");
    if (w !== p) out.push(w);
  }
  return [...new Set(out)];
}

/** 소스 파일 목록(저장소 기준 상대 경로, / 구분, 정렬) — 파일 내용은 읽지 않는다 */
export function listSources(root) {
  const out = [];
  const walk = (rel) => {
    let entries;
    try {
      entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith(".") || SKIP_DIRS.has(e.name)) continue;
      const r = `${rel}/${e.name}`;
      if (e.isDirectory()) walk(r);
      else if (e.isFile() && SOURCE_EXT.test(e.name)) out.push(r);
    }
  };
  for (const d of SOURCE_DIRS) if (fs.existsSync(path.join(root, d))) walk(d);
  return out.sort();
}

/** 글롭(*·**) → 정규식(경로 전체) */
export function globToRegExp(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      re += ".*";
      i++;
      if (glob[i + 1] === "/") i++;
    } else if (c === "*") re += "[^/]*";
    else re += c.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

/** docs/migration.md 의 §2.1 절(「### 2.1」 ~ 다음 「## 」·「### 」 머리) 줄에서 `경로 패턴`(/ 가 든 백틱)과 까닭을 읽는다 */
export function readNotMoved(markdown) {
  const lines = markdown.split("\n");
  const start = lines.findIndex((l) => /^### 2\.1\b/.test(l));
  if (start < 0) throw new Error("docs/migration.md 에 「### 2.1」 절이 없어요");
  const out = [];
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i];
    if (/^#{2,3} /.test(l)) break;
    if (!l.startsWith("- ")) continue;
    // 패턴은 첫 「 — 」 앞에서만 읽는다(까닭 글 안의 백틱 경로는 패턴이 아님)
    const [head, ...rest] = l.split(" — ");
    const reason = (rest.join(" — ") || l).trim();
    for (const m of head.matchAll(/`([^`]+)`/g)) {
      const pattern = m[1].trim();
      if (pattern.includes("/")) out.push({ pattern, reason, re: globToRegExp(pattern) });
    }
  }
  return out;
}

const pkgOf = (f) => f.split("/").slice(0, 2).join("/");

/**
 * 대조. 돌려주는 것: { total, moved: [{momo, otto, how}], notMoved: [{momo, pattern}], missing: [momo…], unusedPatterns: [pattern…] }
 * how: "path"(같은 경로·이름 바꿈 표) | "name"(같은 꾸러미 안 같은 파일 이름)
 */
export function coverage({ momoFiles, ottoFiles, notMoved }) {
  const otto = new Set(ottoFiles);
  const byName = new Map();
  for (const f of ottoFiles) {
    const k = `${pkgOf(f)}|${path.posix.basename(f)}`;
    if (!byName.has(k)) byName.set(k, f);
  }
  const used = new Set();
  const moved = [];
  const skipped = [];
  const missing = [];
  for (const f of momoFiles) {
    const cands = candidates(f);
    const hit = cands.find((c) => otto.has(c));
    if (hit) {
      moved.push({ momo: f, otto: hit, how: "path" });
      continue;
    }
    const nm = notMoved.find((n) => n.re.test(f));
    if (nm) {
      used.add(nm.pattern);
      skipped.push({ momo: f, pattern: nm.pattern });
      continue;
    }
    const named = cands.map((c) => byName.get(`${pkgOf(c)}|${path.posix.basename(c)}`)).find(Boolean);
    if (named) {
      moved.push({ momo: f, otto: named, how: "name" });
      continue;
    }
    missing.push(f);
  }
  return { total: momoFiles.length, moved, notMoved: skipped, missing, unusedPatterns: notMoved.map((n) => n.pattern).filter((p) => !used.has(p)) };
}

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export function parseArgs(argv) {
  const o = { momo: path.join(os.homedir(), "Projects", "momo"), otto: REPO_ROOT, verbose: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--momo") o.momo = path.resolve(argv[++i] ?? "");
    else if (a === "--otto") o.otto = path.resolve(argv[++i] ?? "");
    else if (a === "--verbose") o.verbose = true;
    else if (a === "--json") o.json = true;
    else throw new Error(`모르는 옵션: ${a}`);
  }
  return o;
}

/** deps: { log? } — 돌려주는 것은 coverage() 결과 */
export function main(argv, deps = {}) {
  const o = parseArgs(argv);
  const log = deps.log ?? ((s) => console.log(s));
  if (!fs.existsSync(path.join(o.momo, "apps"))) throw new Error(`모모 저장소를 못 찾았어요: ${o.momo}`);
  const notMoved = readNotMoved(fs.readFileSync(path.join(o.otto, "docs", "migration.md"), "utf8"));
  const rep = coverage({ momoFiles: listSources(o.momo), ottoFiles: listSources(o.otto), notMoved });
  if (o.json) {
    log(JSON.stringify(rep, null, 2));
    return rep;
  }
  const byName = rep.moved.filter((m) => m.how === "name").length;
  log(`모모 소스 파일 ${rep.total}개: 옮김 ${rep.moved.length}(경로 ${rep.moved.length - byName} · 이름 ${byName}) · 안 옮김(§2.1) ${rep.notMoved.length} · 빠짐 ${rep.missing.length}`);
  if (o.verbose) {
    for (const m of rep.moved) log(`  옮김 ${m.momo}${m.otto !== m.momo ? ` → ${m.otto}` : ""}${m.how === "name" ? " (이름)" : ""}`);
    for (const s of rep.notMoved) log(`  안 옮김 ${s.momo}  [${s.pattern}]`);
  }
  for (const f of rep.missing) log(`  빠짐 ${f}`);
  if (rep.unusedPatterns.length) log(`  (맞는 파일이 없는 §2.1 패턴: ${rep.unusedPatterns.join(", ")})`);
  return rep;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const rep = main(process.argv.slice(2));
    process.exit(rep.missing.length ? 1 : 0);
  } catch (e) {
    console.error(`대조 실패: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
}
