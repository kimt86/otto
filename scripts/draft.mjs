#!/usr/bin/env node
// 자료실 올리기(2026-11-02, apps/core/src/drafts.ts): 이 맥의 Claude 세션이 시안을 OTTO 앱 작업실 › 「자료실」(11-09 「자료」→「아티팩트」, 12-11 「자료실」 — O-34) 칸에 올린다. 사용자만 본다(Access 뒤).
//   node ~/Projects/otto/scripts/draft.mjs new --title "제목" [--desc "설명 한 줄"] [--from "세션 이름"] [--project "저장소 이름"] 파일...
//   --project 를 안 주면 지금 폴더의 저장소 이름(worktree 면 원래 저장소) — 앱 「자료실」이 프로젝트별로 묶는다(11-03)
//   올린 Claude 세션 ID(CLAUDE_CODE_SESSION_ID, --session 으로 바꿀 수 있음)를 meta sessions 에 적는다 — 세션 화면 「자료실」 탭이 그 세션 것만 보인다(11-26).
//   다른 세션이 update 하면 그 세션도 더한다.
//   node ~/Projects/otto/scripts/draft.mjs update <id> [--note "무엇을 고쳤나"] [--title …] [--desc …] 파일...   (같은 주소에 새 판)
//   node ~/Projects/otto/scripts/draft.mjs list
// 파일: jpg·jpeg·png·gif·webp·avif·svg·mp4·m4v·webm·mov·html·htm·pdf·txt·md·json. HTML 은 한 파일로(CSS·JS 안에, 바깥 CDN 은 됨 — 같은 폴더의 다른 파일은 못 읽는다).
// 그림 작은 판·영상 포스터·재생용 판은 core 가 따로 만든다(data/draft-previews, 원본은 그대로 — 11-09).
// 네트워크 없이 data/drafts/ 에 바로 쓴다. 판 폴더를 임시 이름으로 다 쓴 뒤 옮기고, 그 다음 meta.json 을 바꾼다(core 는 meta.json 만 믿는다).
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** 받는 확장자 — apps/core/src/drafts.ts DRAFT_TYPES 와 같게(시험이 견준다) */
export const DRAFT_EXTS = ["jpg", "jpeg", "png", "gif", "webp", "avif", "svg", "mp4", "m4v", "webm", "mov", "html", "htm", "pdf", "txt", "md", "json"];
export const MAX_FILES = 30;
export const MAX_FILE_BYTES = 200 * 1024 * 1024;
export const MAX_VERSION_BYTES = 1024 * 1024 * 1024;

/** 이 파일 이름 상한 — core DRAFT_FILE_RE 와 같게(시험이 견준다) */
export const MAX_NAME = 200;
const scriptRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** 운영 폴더(원래 저장소): worktree 의 스크립트로 올려도 운영 core 가 읽는 data/drafts 에 쓴다 */
export function mainRoot(from = scriptRoot) {
  try {
    const common = execFileSync("git", ["-C", from, "rev-parse", "--path-format=absolute", "--git-common-dir"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000 }).trim();
    return path.dirname(common);
  } catch {
    return from;
  }
}
/** 지금 폴더의 프로젝트 이름: git 저장소면 원래 저장소 폴더 이름(worktree 도), 아니면 폴더 이름 */
export function projectOf(cwd = process.cwd()) {
  try {
    execFileSync("git", ["-C", cwd, "rev-parse", "--git-dir"], { stdio: "ignore", timeout: 5000 });
    return path.basename(mainRoot(cwd));
  } catch {
    return path.basename(cwd);
  }
}
const fail = (m) => {
  throw new Error(m);
};

/** 올릴 파일 검사: 일반 파일만(링크 안 됨), 받는 확장자, 이름 겹침·크기 상한 */
export function checkFiles(files) {
  if (!files.length) fail("올릴 파일이 없습니다");
  if (files.length > MAX_FILES) fail(`파일은 한 판에 ${MAX_FILES}개까지입니다`);
  const names = new Set();
  let total = 0;
  return files.map((p) => {
    const name = path.basename(p);
    if (name.startsWith(".")) fail(`점으로 시작하는 파일은 올리지 않습니다: ${name}`);
    if (name.length > MAX_NAME || /[\\\0]/.test(name)) fail(`파일 이름은 ${MAX_NAME}자까지, 백슬래시 없이: ${name.slice(0, 40)}…`);
    if (!DRAFT_EXTS.includes(path.extname(name).slice(1).toLowerCase())) fail(`이 형식은 올리지 않습니다: ${name} (받는 형식: ${DRAFT_EXTS.join(" ")})`);
    if (names.has(name)) fail(`이름이 겹칩니다: ${name}`);
    names.add(name);
    let st;
    try {
      st = lstatSync(p);
    } catch {
      fail(`파일이 없습니다: ${p}`);
    }
    if (!st.isFile()) fail(`일반 파일만 올립니다(링크·폴더 안 됨): ${p}`);
    if (st.size > MAX_FILE_BYTES) fail(`파일 하나는 200MB 까지입니다: ${name}`);
    total += st.size;
    if (total > MAX_VERSION_BYTES) fail("한 판은 1GB 까지입니다");
    return { src: p, name, size: st.size };
  });
}

const writeJson = (file, value) => {
  const tmp = `${file}.tmp-${randomBytes(4).toString("hex")}`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  renameSync(tmp, file);
};

/** 판 폴더를 임시 이름으로 다 쓴 뒤 옮긴다. 같은 판 번호가 이미 있으면 실패(동시에 올린 경우 — 다시 하면 됨) */
function writeVersion(dir, n, checked) {
  const tmp = path.join(dir, `.tmp-v${n}-${randomBytes(4).toString("hex")}`);
  mkdirSync(tmp, { recursive: true, mode: 0o700 });
  try {
    for (const f of checked) copyFileSync(f.src, path.join(tmp, f.name));
    const dest = path.join(dir, `v${n}`);
    if (existsSync(dest)) fail(`v${n} 이 이미 있습니다 — 다른 세션이 막 올렸을 수 있으니 다시 하세요`);
    renameSync(tmp, dest);
  } catch (e) {
    rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
}

/** 올린 세션 ID(--session 또는 Claude Code 가 주는 CLAUDE_CODE_SESSION_ID). 모양이 아니면 null */
export function sessionOf(o, env = process.env) {
  const id = (o.session ?? env.CLAUDE_CODE_SESSION_ID ?? "").trim();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id) ? id : null;
}

export function newDraft(root, o, files, now = new Date()) {
  const title = (o.title ?? "").trim();
  if (!title) fail("--title 이 필요합니다");
  const checked = checkFiles(files);
  mkdirSync(root, { recursive: true, mode: 0o700 });
  let id;
  do id = randomBytes(5).toString("hex");
  while (existsSync(path.join(root, id)));
  const dir = path.join(root, id);
  mkdirSync(dir, { mode: 0o700 });
  writeVersion(dir, 1, checked);
  const at = now.toISOString();
  writeJson(path.join(dir, "meta.json"), {
    id,
    title: title.slice(0, 200),
    desc: o.desc?.trim().slice(0, 1000) || null,
    from: o.from?.trim().slice(0, 100) || null,
    project: (o.project?.trim() || projectOf()).slice(0, 100) || null,
    sessions: sessionOf(o) ? [sessionOf(o)] : [],
    createdAt: at,
    updatedAt: at,
    versions: [{ n: 1, at, note: null, files: checked.map((f) => ({ name: f.name })) }],
  });
  return { id, version: 1 };
}

export function updateDraft(root, id, o, files, now = new Date()) {
  if (!/^[a-z0-9]{6,32}$/.test(id ?? "")) fail("시안 id 가 맞지 않습니다");
  const dir = path.join(root, id);
  let meta;
  try {
    meta = JSON.parse(readFileSync(path.join(dir, "meta.json"), "utf8"));
  } catch {
    fail(`없는 시안입니다: ${id}`);
  }
  const checked = checkFiles(files);
  // 판 번호는 실제 폴더까지 본다: 폴더를 옮긴 뒤 meta 쓰기 전에 죽었어도 다음 판이 막히지 않게
  const onDisk = readdirSync(dir).flatMap((d) => (/^v\d+$/.test(d) ? [Number(d.slice(1))] : []));
  const n = Math.max(0, ...meta.versions.map((v) => v.n), ...onDisk) + 1;
  writeVersion(dir, n, checked);
  const at = now.toISOString();
  writeJson(path.join(dir, "meta.json"), {
    ...meta,
    ...(o.title?.trim() ? { title: o.title.trim().slice(0, 200) } : {}),
    ...(o.desc?.trim() ? { desc: o.desc.trim().slice(0, 1000) } : {}),
    ...(o.project?.trim() ? { project: o.project.trim().slice(0, 100) } : {}),
    ...(sessionOf(o) && !(meta.sessions ?? []).includes(sessionOf(o)) ? { sessions: [...(meta.sessions ?? []), sessionOf(o)].slice(-20) } : {}),
    updatedAt: at,
    versions: [...meta.versions, { n, at, note: o.note?.trim().slice(0, 500) || null, files: checked.map((f) => ({ name: f.name })) }],
  });
  return { id, version: n };
}

export function listDrafts(root) {
  if (!existsSync(root)) return [];
  return readdirSync(root)
    .filter((d) => /^[a-z0-9]{6,32}$/.test(d))
    .flatMap((id) => {
      try {
        const m = JSON.parse(readFileSync(path.join(root, id, "meta.json"), "utf8"));
        return [{ id, title: m.title, versions: m.versions.length, updatedAt: m.updatedAt }];
      } catch {
        return [];
      }
    })
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

function parse(argv) {
  const o = {};
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const m = /^--(title|desc|from|note|project|session)$/.exec(argv[i]);
    if (m) {
      if (argv[i + 1] === undefined) fail(`${argv[i]} 뒤에 값이 필요합니다`);
      o[m[1]] = argv[++i];
    } else rest.push(argv[i]);
  }
  return { o, rest };
}

function main() {
  const [cmd, ...args] = process.argv.slice(2);
  // core config.ts 와 같게: OTTO_DATA_DIR 은 저장소 뿌리 기준, 없으면 <저장소>/data
  const repo = mainRoot();
  const root = path.join(path.resolve(repo, process.env.OTTO_DATA_DIR ?? "data"), "drafts");
  const base = (process.env.OTTO_PUBLIC_WEB_URL ?? "https://otto.akadia.app").replace(/\/+$/, "");
  const { o, rest } = parse(args);
  if (cmd === "new") {
    const r = newDraft(root, o, rest);
    console.log(`올렸습니다: id ${r.id} · v${r.version}\n${base}/#/workshop/drafts/${r.id}`);
  } else if (cmd === "update") {
    const [id, ...files] = rest;
    const r = updateDraft(root, id, o, files);
    console.log(`새 판을 올렸습니다: id ${r.id} · v${r.version}\n${base}/#/workshop/drafts/${r.id}`);
  } else if (cmd === "list") {
    for (const d of listDrafts(root)) console.log(`${d.id}  v${d.versions}  ${d.updatedAt}  ${d.title}`);
  } else {
    console.log('쓰는 법:\n  draft.mjs new --title "제목" [--desc "설명"] [--from "세션"] [--project "저장소"] 파일...\n  draft.mjs update <id> [--note "고친 것"] 파일...\n  draft.mjs list');
    process.exitCode = cmd ? 2 : 0;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    main();
  } catch (e) {
    console.error(`실패: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  }
}
