// 세션 화면 파일 탭의 장비 쪽(O-24, caps files.tab — 명세 docs/ref/teo-files-tab.md 2~6절). core 의 files 명령 → 세션 폴더를 직접 훑어 답한다.
//
// 뿌리: 세션 폴더(core 가 아는 cwd)의 git 맨 위 폴더, 없으면 cwd(git 레포가 아니어도 됨). 뿌리가 / ·홈·홈 위면 열지 않는다(OTTO 기본값 — 홈 전체가 열리지 않게).
// 훑기(3.1·3.2): .gitignore 를 따르지 않고 점 파일도 보인다. 너비 우선, 5만 항목·32단계·10초에서 멈추고 partial. 한 폴더 2,000개(넘으면 truncated).
//   .git·node_modules(대소문자 무시)는 이름만(skipped), 안에 .git 이 있는 하위 폴더는 따로 된 레포(skipped+nested). 링크는 따라가지 않는다 —
//   파일 링크는 레포 안·.git 밖이면 열리고, 폴더 링크·레포 밖 링크는 잠금(locked). 경로 중간에 링크 폴더가 끼면 열지 않는다.
//   색인은 5초 캐시, 레포 8개. 파일 읽기는 캐시 없이 파일 시스템을 다시 본다.
// 읽기(4.2): 앞 256KB(truncated). 원본: 20MB(too-large), 2MB 조각. kind 는 확장자 + 앞 4KB.
// 자동 흐름(auto — 열쇠 보기·대화 글 경로, 4.3): 비밀 이름 파일을 막고, git 레포면 git 이 보는 파일만(ls-files --cached --others --exclude-standard).
// 편집(6.6): html·htm·일반 파일·5MB·UTF-8 → sha256 이 base 와 다르면 changed → 글 조각 표(html-text.ts, core 와 같은 함수)로 다시 검사 →
//   같은 폴더에 임시 파일 O_EXCL + fsync → 권한·소유 맞춤 → 직전 sha256 한 번 더 → rename. 실패하면 임시 파일만 지운다. 하드 링크는 막지 않는다(rename).
// 스크래치(O-50): scratch.read·scratch.raw 는 Claude Code 스크래치 폴더(/tmp/claude-<이 relay 의 uid>/)의 파일 하나를 읽기만 한다 — checkScratch.
//   모양(scratchPathShape) → uid 가 이 프로세스 것 → 비밀 이름(사람이 열어도 막음) → 뿌리가 내 소유·남이 못 쓰는 폴더 → realpath 가 뿌리 안·보통 파일 → 실제 경로 비밀 이름 다시.
//   세션 폴더(filesRoot)와 상관없이 답한다(세션 폴더가 홈이라 파일 탭이 닫힌 세션도 스크래치는 열린다). 목록·찾기·편집은 없다.
// 홈(O-97): home.list·home.read·home.raw 는 홈 아래(`~/…`)를 읽기만 한다 — checkHome. 세션 폴더와 상관없다.
//   모양(homePathShape) → 막는 이름(homeBlocked) → realpath 가 홈 안 → 실제 경로로 막는 이름 다시. 폴더는 하나씩만 읽는다(훑지 않음). 찾기·편집은 없다.
// 기록(log)에는 내용·경로를 남기지 않는다(종류·길이만).
import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { constants, type Dirent } from "node:fs";
import { lstat, open, opendir, realpath, rename, stat, unlink, type FileHandle } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  EDIT_FILE_MAX,
  FILES_CHUNK,
  FILES_DEPTH_MAX,
  FILES_DIR_MAX,
  FILES_FIND_MAX,
  FILES_INDEX_CACHE_MS,
  FILES_INDEX_REPOS,
  FILES_READ_MAX,
  FILES_SNIFF_BYTES,
  FILES_WALK_MAX,
  FILES_WALK_MS,
  RESOLVE_MAX,
  candidateRel,
  dirShape,
  fileKindOf,
  inGitDir,
  isHtmlPath,
  isSecretFile,
  isSecretName,
  rawMaxOf,
  relPathShape,
  homeBlocked,
  homePathShape,
  scratchPathShape,
  scratchSecret,
  type FileEntry,
  type FileKind,
  type FilesList,
  type FilesOp,
  type FilesResult,
} from "@otto/shared";
import { applySourceEdits, isUtf8Text } from "@otto/shared/html-text";
import { repoRoot } from "./commands.ts";
import { t as tr } from "./i18n.ts";

export interface FilesOptions {
  walkMax?: number;
  depthMax?: number;
  walkMs?: number;
  dirMax?: number;
  findMax?: number;
  readMax?: number;
  rawMax?: number;
  chunk?: number;
  cacheMs?: number;
  editMax?: number;
  now?: () => number;
  /** 시험: 홈 폴더 */
  home?: string;
  /** 시험: rename 직전에 부름(충돌 흉내) */
  beforeRename?: () => Promise<void>;
  /** 시험: 스크래치 뿌리의 부모(기본 /tmp — 「/tmp/claude-<uid>/x」 를 「<tmpDir>/claude-<uid>/x」 로 읽는다) */
  tmpDir?: string;
  /** 시험: 이 relay 의 uid(기본 process.getuid()) */
  uid?: number;
}

const code = (e: unknown) => (e as NodeJS.ErrnoException)?.code;
const inside = (child: string, parent: string) => child === parent || child.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep);
const toRel = (root: string, abs: string) => path.relative(root, abs).split(path.sep).join("/");
const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);
const cmpName = (a: string, b: string) => {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return x < y ? -1 : x > y ? 1 : a < b ? -1 : a > b ? 1 : 0;
};
const sortEntries = (xs: FileEntry[]) => xs.sort((a, b) => (a.type !== b.type ? (a.type === "dir" ? -1 : 1) : cmpName(a.name, b.name)));
const SKIP_DIRS = new Set([".git", "node_modules"]);

type Root = { ok: true; root: string; git: boolean } | { ok: false; error: string } | { ok: false; denied: string };

/** 세션 폴더 → 뿌리(실제 경로) */
export async function filesRoot(cwd: string, o: FilesOptions = {}): Promise<Root> {
  if (!path.isAbsolute(cwd)) return { ok: false, error: tr("relay.cwdNotAbsolute") };
  let root: string;
  try {
    const real = await realpath(cwd);
    if (!(await stat(real)).isDirectory()) return { ok: false, error: tr("relay.cwdNotDir") };
    root = await realpath(await repoRoot(real));
  } catch {
    return { ok: false, error: tr("relay.cwdMissing") };
  }
  const home = await realpath(o.home ?? os.homedir()).catch(() => o.home ?? os.homedir());
  if (root === path.parse(root).root || root === home || inside(home, root)) return { ok: false, denied: tr("relay.filesHomeRoot") };
  const git = await lstat(path.join(root, ".git")).then(
    () => true,
    () => false,
  );
  return { ok: true, root, git };
}

// ── 색인(훑기) ──
interface DirIndex {
  entries: FileEntry[];
  truncated: boolean;
}
interface RepoIndex {
  at: number;
  root: string;
  git: boolean;
  dirs: Map<string, DirIndex>;
  /** 찾기용 파일 경로(훑은 것) */
  files: string[];
  partial: boolean;
}

/** 링크 하나 → 파일 항목(열 수 있으면) 또는 잠금 */
async function linkEntry(root: string, abs: string, name: string, rel: string): Promise<FileEntry> {
  try {
    const real = await realpath(abs);
    const st = await stat(real);
    const relReal = toRel(root, real);
    if (st.isFile() && inside(real, root) && !inGitDir(relReal.split("/"))) return { name, path: rel, type: "file" };
    return { name, path: rel, type: st.isDirectory() ? "dir" : "file", locked: true };
  } catch {
    return { name, path: rel, type: "file", locked: true };
  }
}

async function hasGit(abs: string): Promise<boolean> {
  return lstat(path.join(abs, ".git")).then(
    () => true,
    () => false,
  );
}

/** 너비 우선 훑기 */
async function walk(root: string, git: boolean, o: FilesOptions): Promise<RepoIndex> {
  const now = o.now ?? Date.now;
  const walkMax = o.walkMax ?? FILES_WALK_MAX;
  const depthMax = o.depthMax ?? FILES_DEPTH_MAX;
  const dirMax = o.dirMax ?? FILES_DIR_MAX;
  const deadline = now() + (o.walkMs ?? FILES_WALK_MS);
  const dirs = new Map<string, DirIndex>();
  const files: string[] = [];
  let count = 0;
  let partial = false;
  const queue: { rel: string; depth: number }[] = [{ rel: "", depth: 0 }];
  for (let qi = 0; qi < queue.length; qi++) {
    if (partial) break;
    const { rel, depth } = queue[qi]!;
    const abs = rel ? path.join(root, ...rel.split("/")) : root;
    const out: FileEntry[] = [];
    let truncated = false;
    let d;
    try {
      d = await opendir(abs);
    } catch {
      dirs.set(rel, { entries: [], truncated: false });
      continue;
    }
    try {
      for await (const de of d as AsyncIterable<Dirent>) {
        if (++count > walkMax || now() > deadline) {
          partial = true;
          break;
        }
        const name = de.name;
        const crel = join(rel, name);
        let e: FileEntry;
        if (de.isSymbolicLink()) e = await linkEntry(root, path.join(abs, name), name, crel);
        else if (de.isDirectory()) {
          e = { name, path: crel, type: "dir" };
          if (SKIP_DIRS.has(name.toLowerCase())) e.skipped = true;
          else if (await hasGit(path.join(abs, name))) {
            e.skipped = true;
            e.nested = true;
          } else if (depth + 1 > depthMax) partial = true;
          else queue.push({ rel: crel, depth: depth + 1 });
        } else if (de.isFile()) {
          e = { name, path: crel, type: "file" };
        } else e = { name, path: crel, type: "file", locked: true };
        if (e.type === "file" && !e.locked) files.push(crel);
        if (out.length < dirMax) out.push(e);
        else truncated = true;
      }
    } finally {
      await d.close().catch(() => {});
    }
    // 도중에 멈춘 폴더는 색인에 넣지 않는다(펼치면 그 폴더 하나를 바로 다시 읽는다 — 반쪽 목록을 보이지 않게)
    if (!partial) dirs.set(rel, { entries: sortEntries(out), truncated });
  }
  return { at: now(), root, git, dirs, files, partial };
}

const indexCache = new Map<string, RepoIndex>();
export function resetFilesCache(): void {
  indexCache.clear();
  lsCache.clear();
}

async function indexOf(root: string, git: boolean, fresh: boolean, o: FilesOptions): Promise<RepoIndex> {
  const now = (o.now ?? Date.now)();
  const hit = indexCache.get(root);
  if (hit && !fresh && now - hit.at < (o.cacheMs ?? FILES_INDEX_CACHE_MS)) {
    indexCache.delete(root);
    indexCache.set(root, hit);
    return hit;
  }
  const ix = await walk(root, git, o);
  indexCache.delete(root);
  indexCache.set(root, ix);
  while (indexCache.size > FILES_INDEX_REPOS) indexCache.delete(indexCache.keys().next().value!);
  return ix;
}

// ── 경로 검사 ──
type Checked = { ok: true; real: string; abs: string; parts: string[] } | { ok: false; status: "missing" } | { ok: false; status: "denied"; reason: string };
const LINK_LOCKED = (): string => tr("relay.linkLocked");

/** 상대 경로 → 실제 파일. 경로 중간의 링크 폴더·레포 밖·.git 안은 거절 */
export async function checkFile(root: string, rel: string): Promise<Checked> {
  const shape = relPathShape(rel);
  if (!shape.ok) return { ok: false, status: "denied", reason: shape.reason };
  if (inGitDir(shape.parts)) return { ok: false, status: "denied", reason: tr("relay.insideGitDir") };
  let cur = root;
  for (let i = 0; i < shape.parts.length - 1; i++) {
    cur = path.join(cur, shape.parts[i]!);
    try {
      const st = await lstat(cur);
      if (st.isSymbolicLink()) return { ok: false, status: "denied", reason: LINK_LOCKED() };
      if (!st.isDirectory()) return { ok: false, status: "missing" };
    } catch (e) {
      const c = code(e);
      return c === "ENOENT" || c === "ENOTDIR" ? { ok: false, status: "missing" } : { ok: false, status: "denied", reason: tr("relay.cantReadPath") };
    }
  }
  const abs = path.join(root, ...shape.parts);
  let st;
  try {
    st = await lstat(abs);
  } catch (e) {
    const c = code(e);
    return c === "ENOENT" || c === "ENOTDIR" ? { ok: false, status: "missing" } : { ok: false, status: "denied", reason: tr("relay.cantReadFile") };
  }
  if (st.isSymbolicLink()) {
    try {
      const real = await realpath(abs);
      if (!inside(real, root) || inGitDir(toRel(root, real).split("/"))) return { ok: false, status: "denied", reason: LINK_LOCKED() };
      if (!(await stat(real)).isFile()) return { ok: false, status: "denied", reason: LINK_LOCKED() };
      return { ok: true, real, abs, parts: shape.parts };
    } catch {
      return { ok: false, status: "denied", reason: LINK_LOCKED() };
    }
  }
  if (!st.isFile()) return { ok: false, status: "denied", reason: st.isDirectory() ? tr("relay.isFolder") : tr("relay.notRegularFile") };
  return { ok: true, real: abs, abs, parts: shape.parts };
}

// git 이 보는 파일(자동 흐름 — 5초 캐시)
const lsCache = new Map<string, { at: number; files: Set<string> | null }>();
function gitFiles(root: string, o: FilesOptions): Promise<Set<string> | null> {
  const now = (o.now ?? Date.now)();
  const hit = lsCache.get(root);
  if (hit && now - hit.at < (o.cacheMs ?? FILES_INDEX_CACHE_MS)) return Promise.resolve(hit.files);
  // 저장소 설정의 fsmonitor·hooks 가 돌지 않게, GIT_* 환경변수는 넘기지 않는다(docs.ts gitIgnored 와 같은 까닭)
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
  return new Promise((resolve) => {
    execFile(
      "git",
      ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "-c", "core.quotepath=off", "-C", root, "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
      { timeout: 10_000, maxBuffer: 64 * 1024 * 1024, encoding: "buffer", env },
      (err, stdout) => {
        const files = err ? null : new Set(stdout.toString("utf8").split("\0").filter(Boolean));
        lsCache.set(root, { at: (o.now ?? Date.now)(), files });
        if (lsCache.size > FILES_INDEX_REPOS) lsCache.delete(lsCache.keys().next().value!);
        resolve(files);
      },
    );
  });
}

/** 자동 흐름 검사: 비밀 이름(마지막 이름 isSecretFile + 조각 어디든 옛 isSecretName) 막기, git 레포면 git 이 보는 파일만 */
async function autoBlocked(root: string, git: boolean, rel: string, real: string, o: FilesOptions): Promise<string | null> {
  const parts = rel.split("/");
  if (isSecretFile(rel) || isSecretFile(real) || parts.some(isSecretName)) return tr("relay.secretFile");
  if (!git) return null;
  const set = await gitFiles(root, o);
  if (!set) return tr("relay.gitCheckFailed");
  return set.has(rel) ? null : tr("relay.notTracked");
}

// ── 파일 읽기 ──
async function openPlain(real: string): Promise<{ ok: true; fh: FileHandle; size: number; mtime: string; mode: number; uid: number; gid: number } | { ok: false; status: "missing" } | { ok: false; status: "denied"; reason: string }> {
  let fh: FileHandle;
  try {
    fh = await open(real, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (e) {
    const c = code(e);
    if (c === "ENOENT" || c === "ENOTDIR") return { ok: false, status: "missing" };
    return { ok: false, status: "denied", reason: c === "EISDIR" ? tr("relay.isFolder") : tr("relay.cantOpenFile") };
  }
  try {
    const st = await fh.stat();
    if (!st.isFile()) {
      await fh.close().catch(() => {});
      return { ok: false, status: "denied", reason: tr("relay.notRegularFile") };
    }
    return { ok: true, fh, size: st.size, mtime: st.mtime.toISOString(), mode: st.mode, uid: st.uid, gid: st.gid };
  } catch {
    await fh.close().catch(() => {});
    return { ok: false, status: "denied", reason: tr("relay.cantOpenFile") };
  }
}

async function readAt(fh: FileHandle, at: number, want: number): Promise<Buffer> {
  const buf = Buffer.alloc(want);
  let got = 0;
  while (got < want) {
    const { bytesRead } = await fh.read(buf, got, want - got, at + got);
    if (!bytesRead) break;
    got += bytesRead;
  }
  return got === want ? buf : buf.subarray(0, got);
}

/** 파일 항목에 크기·시각·kind 를 채운다(목록·찾기 결과만 — 한 번에 2,000개까지) */
async function fillFile(root: string, e: FileEntry): Promise<FileEntry> {
  if (e.type !== "file" || e.locked) return e;
  const c = await checkFile(root, e.path);
  if (!c.ok) return c.status === "denied" ? { ...e, locked: true } : e;
  const f = await openPlain(c.real);
  if (!f.ok) return f.status === "denied" ? { ...e, locked: true } : e;
  try {
    const head = await readAt(f.fh, 0, Math.min(f.size, FILES_SNIFF_BYTES));
    return { ...e, size: f.size, mtime: f.mtime, kind: fileKindOf(e.name, head) };
  } catch {
    return { ...e, size: f.size, mtime: f.mtime, kind: "binary" };
  } finally {
    await f.fh.close().catch(() => {});
  }
}

async function mapLimit<T, U>(xs: readonly T[], n: number, fn: (x: T) => Promise<U>): Promise<U[]> {
  const out = new Array<U>(xs.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, xs.length) }, async () => {
      for (let i = next++; i < xs.length; i = next++) out[i] = await fn(xs[i]!);
    }),
  );
  return out;
}

/** 훑지 않은 폴더(깊이·상한 밖)를 펼칠 때: 그 폴더 하나만 바로 읽는다 */
async function readOneDir(root: string, rel: string, dirMax: number): Promise<DirIndex> {
  const abs = path.join(root, ...rel.split("/"));
  const out: FileEntry[] = [];
  let truncated = false;
  const d = await opendir(abs);
  try {
    for await (const de of d as AsyncIterable<Dirent>) {
      const name = de.name;
      const crel = join(rel, name);
      let e: FileEntry;
      if (de.isSymbolicLink()) e = await linkEntry(root, path.join(abs, name), name, crel);
      else if (de.isDirectory()) {
        e = { name, path: crel, type: "dir" };
        if (SKIP_DIRS.has(name.toLowerCase())) e.skipped = true;
        else if (await hasGit(path.join(abs, name))) {
          e.skipped = true;
          e.nested = true;
        }
      } else e = de.isFile() ? { name, path: crel, type: "file" } : { name, path: crel, type: "file", locked: true };
      if (out.length < dirMax) out.push(e);
      else {
        truncated = true;
        break;
      }
    }
  } finally {
    await d.close().catch(() => {});
  }
  return { entries: sortEntries(out), truncated };
}

export async function listFiles(root: string, git: boolean, dir: string, fresh: boolean, o: FilesOptions = {}): Promise<FilesResult<"list">> {
  const shape = dirShape(dir);
  if (!shape.ok) return { status: "denied", reason: shape.reason };
  if (inGitDir(shape.parts)) return { status: "denied", reason: tr("relay.insideGitDir") };
  // 경로 조각마다: 링크 폴더·건너뛴 폴더는 열지 않는다
  let cur = root;
  for (let i = 0; i < shape.parts.length; i++) {
    const name = shape.parts[i]!;
    cur = path.join(cur, name);
    try {
      const st = await lstat(cur);
      if (st.isSymbolicLink()) return { status: "denied", reason: LINK_LOCKED() };
      if (!st.isDirectory()) return { status: "missing" };
    } catch {
      return { status: "missing" };
    }
    if (SKIP_DIRS.has(name.toLowerCase())) return { status: "denied", reason: tr("relay.tooBigToScan") };
    if (i < shape.parts.length && (await hasGit(cur))) return { status: "denied", reason: tr("relay.nestedRepo") };
  }
  const ix = await indexOf(root, git, fresh, o);
  let d = ix.dirs.get(dir);
  let unwalked = false;
  if (!d) {
    d = await readOneDir(root, dir, o.dirMax ?? FILES_DIR_MAX).catch(() => undefined);
    if (!d) return { status: "missing" };
    unwalked = true;
  }
  const entries = await mapLimit(d.entries, 32, (e) => fillFile(root, e));
  const list: FilesList = { root, git, dir, entries, truncated: d.truncated, walk: true };
  if (ix.partial || unwalked) list.partial = true;
  return { status: "ok", list };
}

export async function findFiles(root: string, git: boolean, q: string, fresh: boolean, o: FilesOptions = {}): Promise<FilesResult<"find">> {
  const ix = await indexOf(root, git, fresh, o);
  const want = q.toLowerCase();
  const max = o.findMax ?? FILES_FIND_MAX;
  const hits: string[] = [];
  let truncated = false;
  for (const f of ix.files) {
    if (!f.toLowerCase().includes(want)) continue;
    if (hits.length >= max) {
      truncated = true;
      break;
    }
    hits.push(f);
  }
  const matches = await mapLimit(hits, 32, (p) => fillFile(root, { name: p.slice(p.lastIndexOf("/") + 1), path: p, type: "file" }));
  return { status: "ok", root, matches, truncated, ...(ix.partial ? { partial: true as const } : {}) };
}

export async function readFileText(root: string, rel: string, o: FilesOptions = {}): Promise<FilesResult<"read">> {
  const c = await checkFile(root, rel);
  if (!c.ok) return c.status === "missing" ? { status: "missing" } : { status: "denied", reason: c.reason };
  return readTextAt(c.real, o);
}

/** 검사를 마친 실제 경로 → 앞 256KB 글 */
async function readTextAt(real: string, o: FilesOptions): Promise<FilesResult<"read">> {
  const f = await openPlain(real);
  if (!f.ok) return f.status === "missing" ? { status: "missing" } : { status: "denied", reason: f.reason };
  try {
    const max = o.readMax ?? FILES_READ_MAX;
    const buf = await readAt(f.fh, 0, Math.min(f.size, max));
    const truncated = f.size > buf.length;
    let end = buf.length;
    if (truncated) {
      // 끝에서 잘린 UTF-8 글자는 뗀다
      let i = end - 1;
      while (i > 0 && (buf[i]! & 0xc0) === 0x80) i--;
      const lead = buf[i]!;
      const need = lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : lead >= 0xc0 ? 2 : 1;
      if (end - i < need) end = i;
    }
    // 형식 판정은 자른 끝(글자 경계)까지로 — 앞부분만 보던 판정이 잘린 글자를 깨진 UTF-8 로 보지 않게
    const kind: FileKind = fileKindOf(path.basename(real), buf.subarray(0, Math.min(end, FILES_SNIFF_BYTES)));
    if (kind !== "text") return { status: "denied", reason: tr("relay.notTextFile") };
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(buf.subarray(0, end));
    } catch {
      return { status: "denied", reason: tr("relay.notUtf8") };
    }
    if (text.includes("\0")) return { status: "denied", reason: tr("relay.notTextFile") };
    return { status: "ok", text, size: f.size, mtime: f.mtime, truncated, kind };
  } finally {
    await f.fh.close().catch(() => {});
  }
}

export async function readFileRaw(root: string, git: boolean, rel: string, offset: number, auto: boolean, o: FilesOptions = {}, len?: number): Promise<FilesResult<"raw">> {
  const c = await checkFile(root, rel);
  if (!c.ok) return c.status === "missing" ? { status: "missing" } : { status: "denied", reason: c.reason };
  if (auto) {
    const why = await autoBlocked(root, git, rel, toRel(root, c.real), o);
    if (why) return { status: "denied", reason: why };
  }
  return readRawAt(c.real, offset, o, len);
}

/** 검사를 마친 실제 경로 → offset 부터 조각 하나 */
async function readRawAt(real: string, offset: number, o: FilesOptions, len = FILES_CHUNK): Promise<FilesResult<"raw">> {
  const f = await openPlain(real);
  if (!f.ok) return f.status === "missing" ? { status: "missing" } : { status: "denied", reason: f.reason };
  try {
    // 소리·영상만 20MB 를 넘는다 — 링크를 푼 실제 이름으로 본다(O-121)
    if (f.size > (o.rawMax ?? rawMaxOf(real))) return { status: "too-large", size: f.size };
    if (offset > f.size) return { status: "denied", reason: tr("relay.rangeOutside") };
    const buf = await readAt(f.fh, offset, Math.min(o.chunk ?? FILES_CHUNK, len, f.size - offset));
    return { status: "ok", chunk: buf.toString("base64"), size: f.size, mtime: f.mtime, done: offset + buf.length >= f.size };
  } finally {
    await f.fh.close().catch(() => {});
  }
}

// ── 스크래치 파일(O-50) ──
const SCRATCH_SECRET = (): string => tr("relay.scratchSecret");

/**
 * 스크래치 파일 절대 경로 → 실제 파일(읽기만). 거절은 모두 denied(까닭만 — 경로는 남기지 않는다).
 * 뿌리: <tmpDir>/claude-<uid> 의 realpath(맥은 /private/tmp/claude-<uid>). 내 소유·폴더·그룹과 남이 쓸 수 없어야 한다(남이 먼저 만든 폴더면 열지 않음).
 * 파일: realpath 가 뿌리 안·보통 파일이어야 한다(링크는 뿌리 안을 가리키면 따라가고, 밖이면 거절). 실제 경로 조각의 비밀 이름도 본다.
 */
export async function checkScratch(abs: string, o: FilesOptions = {}): Promise<Checked> {
  const shape = scratchPathShape(abs);
  if (!shape.ok) return { ok: false, status: "denied", reason: shape.reason };
  const uid = o.uid ?? process.getuid?.() ?? -1;
  if (shape.uid !== uid) return { ok: false, status: "denied", reason: tr("relay.scratchOtherUser") };
  if (scratchSecret(shape.parts)) return { ok: false, status: "denied", reason: SCRATCH_SECRET() };
  let root: string;
  try {
    root = await realpath(path.join(o.tmpDir ?? "/tmp", `claude-${uid}`));
    const st = await lstat(root);
    if (!st.isDirectory() || st.uid !== uid || (st.mode & 0o022) !== 0) return { ok: false, status: "denied", reason: tr("relay.scratchBadPerms") };
  } catch (e) {
    return code(e) === "ENOENT" ? { ok: false, status: "missing" } : { ok: false, status: "denied", reason: tr("relay.scratchReadFailed") };
  }
  const want = path.join(root, ...shape.parts);
  let real: string;
  try {
    real = await realpath(want);
  } catch (e) {
    const c = code(e);
    return c === "ENOENT" || c === "ENOTDIR" ? { ok: false, status: "missing" } : { ok: false, status: "denied", reason: tr("relay.cantReadFile") };
  }
  if (real === root || !inside(real, root)) return { ok: false, status: "denied", reason: tr("relay.scratchLinkOutside") };
  const realParts = path.relative(root, real).split(path.sep);
  if (scratchSecret(realParts)) return { ok: false, status: "denied", reason: SCRATCH_SECRET() };
  try {
    const st = await stat(real);
    if (!st.isFile()) return { ok: false, status: "denied", reason: st.isDirectory() ? tr("relay.isFolder") : tr("relay.notRegularFile") };
  } catch {
    return { ok: false, status: "missing" };
  }
  return { ok: true, real, abs: want, parts: shape.parts };
}

export async function readScratchText(abs: string, o: FilesOptions = {}): Promise<FilesResult<"scratch.read">> {
  const c = await checkScratch(abs, o);
  if (!c.ok) return c.status === "missing" ? { status: "missing" } : { status: "denied", reason: c.reason };
  return readTextAt(c.real, o);
}

export async function readScratchRaw(abs: string, offset: number, o: FilesOptions = {}, len?: number): Promise<FilesResult<"scratch.raw">> {
  const c = await checkScratch(abs, o);
  if (!c.ok) return c.status === "missing" ? { status: "missing" } : { status: "denied", reason: c.reason };
  return readRawAt(c.real, offset, o, len);
}

// ── 홈 폴더(O-97) ──
type HomeAt = { ok: true; real: string; home: string } | { ok: false; status: "missing" } | { ok: false; status: "denied"; reason: string };
const homeWhy = (b: "hidden" | "secret" | "git"): string => (b === "git" ? tr("relay.insideGitDir") : b === "secret" ? tr("relay.homeSecret") : tr("relay.homeHidden"));
/** 읽기 오류 → 답. 맥의 개인정보 보호(문서·데스크탑·다운로드)가 막으면 EPERM 이다 */
const homeErr = (e: unknown): Extract<HomeAt, { ok: false }> => {
  const c = code(e);
  if (c === "ENOENT" || c === "ENOTDIR") return { ok: false, status: "missing" };
  return { ok: false, status: "denied", reason: c === "EPERM" || c === "EACCES" ? tr("relay.homeOsDenied") : tr("relay.cantReadPath") };
};

/** `~/…` → 실제 경로(폴더·파일). 링크는 홈 안을 가리키고 막는 이름이 아니면 따라간다 */
export async function checkHome(p: string, o: FilesOptions = {}): Promise<HomeAt> {
  const shape = homePathShape(p);
  if (!shape.ok) return { ok: false, status: "denied", reason: shape.reason };
  const b = homeBlocked(shape.parts);
  if (b) return { ok: false, status: "denied", reason: homeWhy(b) };
  try {
    const home = await realpath(o.home ?? os.homedir());
    const real = await realpath(path.join(home, ...shape.parts));
    if (!inside(real, home)) return { ok: false, status: "denied", reason: tr("relay.homeOutside") };
    const rb = homeBlocked(path.relative(home, real).split(path.sep).filter(Boolean));
    return rb ? { ok: false, status: "denied", reason: homeWhy(rb) } : { ok: true, real, home };
  } catch (e) {
    return homeErr(e);
  }
}

/** 홈 목록의 파일 하나: 크기·시각·kind. 아직 내려받지 않은 클라우드 파일(크기는 있고 블록이 없음)은 앞부분을 읽지 않는다 — 목록만 봐도 내려받지 않게 */
async function fillHome(e: FileEntry, real: string): Promise<FileEntry> {
  try {
    const st = await stat(real);
    const base = { ...e, size: st.size, mtime: st.mtime.toISOString() };
    if (st.size === 0 || st.blocks === 0) return { ...base, kind: fileKindOf(e.name, new Uint8Array()) };
    const f = await openPlain(real);
    if (!f.ok) return { ...base, locked: true };
    try {
      return { ...base, kind: fileKindOf(e.name, await readAt(f.fh, 0, Math.min(f.size, FILES_SNIFF_BYTES))) };
    } finally {
      await f.fh.close().catch(() => {});
    }
  } catch {
    return { ...e, locked: true };
  }
}

/** 홈 폴더 하나의 목록. Library 는 빼고, 비밀 이름·홈 밖 링크는 잠금으로 보인다. 홈 맨 위에서는 점 이름을 뒤에 둔다(보통 폴더가 묻히지 않게) */
export async function listHome(dir: string, o: FilesOptions = {}): Promise<FilesResult<"home.list">> {
  const at = await checkHome(dir, o);
  if (!at.ok) return at.status === "missing" ? { status: "missing" } : { status: "denied", reason: at.reason };
  const max = o.dirMax ?? FILES_DIR_MAX;
  const found: { e: FileEntry; real: string }[] = [];
  let truncated = false;
  try {
    const d = await opendir(at.real);
    try {
      for await (const de of d as AsyncIterable<Dirent>) {
        const p = `${dir}/${de.name}`;
        // 이름에 제어 문자 따위가 든 항목(맥의 「Icon\r」)은 주소로 쓸 수 없어 뺀다
        if (!relPathShape(p).ok) continue;
        const blocked = homeBlocked(p.split("/").slice(1));
        if (blocked === "hidden") continue;
        if (found.length >= max) {
          truncated = true;
          break;
        }
        const real = path.join(at.real, de.name);
        const e: FileEntry = { name: de.name, path: p, type: de.isDirectory() ? "dir" : "file" };
        if (blocked) e.locked = true;
        else if (de.isSymbolicLink()) {
          const l = await checkHome(p, o);
          const st = l.ok ? await stat(l.real).catch(() => null) : null;
          if (st?.isDirectory()) e.type = "dir";
          else if (!st?.isFile()) e.locked = true;
          found.push({ e, real: l.ok ? l.real : real });
          continue;
        } else if (!de.isDirectory() && !de.isFile()) e.locked = true;
        found.push({ e, real });
      }
    } finally {
      await d.close().catch(() => {});
    }
  } catch (e) {
    const x = homeErr(e);
    return x.status === "missing" ? { status: "missing" } : { status: "denied", reason: x.reason };
  }
  const entries = await mapLimit(found, 16, ({ e, real }) => (e.type === "file" && !e.locked ? fillHome(e, real) : Promise.resolve(e)));
  const sorted = sortEntries(entries);
  const dot = (e: FileEntry) => at.real === at.home && e.name.startsWith(".");
  return { status: "ok", list: { root: at.home, git: false, dir, entries: [...sorted.filter((e) => !dot(e)), ...sorted.filter(dot)], truncated } };
}

export async function readHomeText(p: string, o: FilesOptions = {}): Promise<FilesResult<"home.read">> {
  const c = await checkHome(p, o);
  if (!c.ok) return c.status === "missing" ? { status: "missing" } : { status: "denied", reason: c.reason };
  return readTextAt(c.real, o);
}

export async function readHomeRaw(p: string, offset: number, o: FilesOptions = {}, len?: number): Promise<FilesResult<"home.raw">> {
  const c = await checkHome(p, o);
  if (!c.ok) return c.status === "missing" ? { status: "missing" } : { status: "denied", reason: c.reason };
  return readRawAt(c.real, offset, o, len);
}

const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

/** HTML 글자 편집 저장(원자적) */
export async function editHtml(root: string, rel: string, baseSha256: string, edits: { start: number; end: number; text: string }[], o: FilesOptions = {}): Promise<FilesResult<"edit">> {
  const c = await checkFile(root, rel);
  if (!c.ok) return c.status === "missing" ? { status: "missing" } : { status: "denied", reason: c.reason };
  if (!isHtmlPath(rel) || !isHtmlPath(c.real)) return { status: "denied", reason: tr("relay.htmlOnly") };
  if (isSecretFile(rel) || isSecretFile(c.real)) return { status: "denied", reason: tr("relay.secretNoEdit") };
  const f = await openPlain(c.real);
  if (!f.ok) return f.status === "missing" ? { status: "missing" } : { status: "denied", reason: f.reason };
  let before: Buffer;
  try {
    if (f.size > (o.editMax ?? EDIT_FILE_MAX)) return { status: "too-large", size: f.size };
    before = await readAt(f.fh, 0, f.size);
  } finally {
    await f.fh.close().catch(() => {});
  }
  const now = sha256(before);
  if (now !== baseSha256) return { status: "changed", sha256: now };
  const src = isUtf8Text(before);
  if (src === null) return { status: "denied", reason: tr("relay.notUtf8OrNul") };
  const applied = applySourceEdits(src, edits);
  if (!applied.ok) return { status: "denied", reason: applied.reason };
  const out = Buffer.from(applied.out, "utf8");
  if (out.equals(before)) return { status: "ok", sha256: now, size: before.length, before: before.length };
  const dir = path.dirname(c.real);
  const tmp = path.join(dir, `.${path.basename(c.real)}.otto-edit-${randomBytes(6).toString("hex")}.tmp`);
  let wrote = false;
  try {
    const t = await open(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, f.mode & 0o7777);
    wrote = true;
    try {
      await t.writeFile(out);
      await t.sync();
      await t.chmod(f.mode & 0o7777);
      await t.chown(f.uid, f.gid).catch((e: unknown) => {
        // 내 파일이 아니면 소유를 바꿀 수 없다 — 같은 소유면 그대로 둔다
        if (code(e) !== "EPERM") throw e;
      });
    } finally {
      await t.close();
    }
    await o.beforeRename?.();
    // 쓰기 직전 한 번 더: 그사이 다른 곳(Claude 등)이 고쳤으면 쓰지 않는다
    const again = await openPlain(c.real);
    if (!again.ok) {
      await unlink(tmp).catch(() => {});
      return again.status === "missing" ? { status: "missing" } : { status: "denied", reason: again.reason };
    }
    let cur: Buffer;
    try {
      cur = await readAt(again.fh, 0, again.size);
    } finally {
      await again.fh.close().catch(() => {});
    }
    const curSha = sha256(cur);
    if (curSha !== baseSha256) {
      await unlink(tmp).catch(() => {});
      return { status: "changed", sha256: curSha };
    }
    await rename(tmp, c.real);
    wrote = false;
    return { status: "ok", sha256: sha256(out), size: out.length, before: before.length };
  } catch (e) {
    if (wrote) await unlink(tmp).catch(() => {});
    if (code(e) === "EEXIST") return { status: "denied", reason: tr("relay.tempFileFailed") };
    throw e;
  }
}

/** 대화 글 경로 후보 → 레포 파일(자동 흐름 규칙) */
export async function resolvePaths(root: string, git: boolean, paths: readonly string[], o: FilesOptions = {}): Promise<FilesResult<"resolve">> {
  const files: { input: string; path: string }[] = [];
  for (const input of paths.slice(0, RESOLVE_MAX)) {
    const cand = candidateRel(input, root);
    if (!cand) continue;
    const c = await checkFile(root, cand.path);
    if (!c.ok) continue;
    if (await autoBlocked(root, git, cand.path, toRel(root, c.real), o)) continue;
    files.push({ input, path: cand.path });
  }
  return { status: "ok", files };
}

export type FilesCommand = { t: "files"; cmdId: string; cwd: string; op: FilesOp };
export type FilesReply = { t: "files.result"; cmdId: string; ok: boolean; r?: unknown; error?: string };

/** core 의 files 명령 하나 → 답. 기록에는 종류·길이만 */
export async function answerFiles(m: FilesCommand, log: (s: string) => void = () => {}, o: FilesOptions = {}): Promise<FilesReply> {
  const ok = (r: unknown): FilesReply => ({ t: "files.result", cmdId: m.cmdId, ok: true, r });
  try {
    // 스크래치(O-50)는 세션 폴더와 상관없이 그 파일 하나만 본다
    if (m.op.op === "scratch.read") return ok(await readScratchText(m.op.path, o));
    if (m.op.op === "scratch.raw") return ok(await readScratchRaw(m.op.path, m.op.offset, o, m.op.len));
    // 홈(O-97)도 세션 폴더와 상관없다
    if (m.op.op === "home.list") return ok(await listHome(m.op.dir, o));
    if (m.op.op === "home.read") return ok(await readHomeText(m.op.path, o));
    if (m.op.op === "home.raw") return ok(await readHomeRaw(m.op.path, m.op.offset, o, m.op.len));
    const root = await filesRoot(m.cwd, o);
    if (!root.ok) {
      if ("denied" in root) return ok(m.op.op === "resolve" ? { status: "ok", files: [] } : { status: "denied", reason: root.denied });
      log(`파일 탭 뿌리 실패(${m.op.op}): ${root.error}`);
      return { t: "files.result", cmdId: m.cmdId, ok: false, error: root.error };
    }
    const op = m.op;
    switch (op.op) {
      case "list":
        return ok(await listFiles(root.root, root.git, op.dir, !!op.fresh, o));
      case "find":
        return ok(await findFiles(root.root, root.git, op.q, !!op.fresh, o));
      case "read":
        return ok(await readFileText(root.root, op.path, o));
      case "raw": {
        // 답 글의 상대 경로는 세션 폴더 기준이다. 레포 아래 폴더에서 연 세션이면 뿌리 기준과 다르다(O-121)
        const under = op.from === "cwd" ? toRel(root.root, await realpath(m.cwd)) : "";
        const rel = under ? `${under}/${op.path}` : op.path;
        const r = await readFileRaw(root.root, root.git, rel, op.offset, !!op.auto, o, op.len);
        return ok(r.status === "ok" && op.from ? { ...r, path: rel } : r);
      }
      case "edit": {
        const r = await editHtml(root.root, op.path, op.baseSha256, op.edits, o);
        log(`HTML 글자 편집 ${r.status}(바뀐 곳 ${op.edits.length}, 경로 ${op.path.length}자)`);
        return ok(r);
      }
      case "resolve":
        return ok(await resolvePaths(root.root, root.git, op.paths, o));
      default:
        return { t: "files.result", cmdId: m.cmdId, ok: false, error: tr("relay.unknownFilesOp") };
    }
  } catch (e) {
    const why = (e instanceof Error ? e.message : String(e)).slice(0, 200);
    log(`파일 탭 실패(${m.op.op}): ${why}`);
    return { t: "files.result", cmdId: m.cmdId, ok: false, error: tr("relay.filesFailed", { why }) };
  }
}
