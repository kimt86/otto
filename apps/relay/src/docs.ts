// OTTO 도구 cc_list_files·cc_read_file 의 레포 읽기(docs.dir·docs.read)와 프로젝트 대표 이미지 찾기(docs.icon). 세션 화면 파일 탭은 files.ts(O-24).
// 옛 문서 탭의 목록·원본·글 저장(docs.list·docs.raw·docs.write)과 문서 범위 규칙은 O-24 에서 지웠다.
//
// 이 길은 OTTO 모델이 저절로 읽는 길(자동 흐름)이라 보안 리뷰(10-28) 규칙을 그대로 지킨다:
//   뿌리에 `.git` 이 있는 진짜 저장소만(뿌리가 / ·홈·홈 위면 거절), git 이 무시하는 파일·폴더(.gitignore)와 비밀 파일 이름(isSecretName)·`.git` 안은 뺀다.
//   실제 경로(realpath)도 레포 안·같은 검사. 일반 파일만 O_NOFOLLOW|O_NONBLOCK 로 연다. 읽기는 256KB 까지(넘으면 앞부분 + truncated).
import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { lstat, open, opendir, realpath, stat, type FileHandle } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DOC_READ_MAX, FILE_DIR_MAX, FILE_DIR_SCAN, ICON_EXTS, ICON_MAX_BYTES, ICON_MAX_TRIES, iconCandidates, docExt, filePathShape, isSecretName, isTextBytes, utf8CutEnd, type DirEntry } from "@otto/shared";
import { repoRoot } from "./commands.ts";
import { t as tr } from "./i18n.ts";

export interface DocsOptions {
  /** 시험용 상한 바꾸기 */
  readMax?: number;
}

export type DocReadResult =
  | { ok: true; status: "ok"; text: string; truncated?: true; size: number; mtime: string }
  | { ok: true; status: "missing" }
  | { ok: true; status: "denied"; reason: string; binary?: true; size?: number }
  | { ok: false; error: string };

const inside = (child: string, parent: string) => child.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep);
const code = (e: unknown) => (e as NodeJS.ErrnoException)?.code;

/** 세션 폴더 → 레포 뿌리(실제 경로) */
async function docRoot(cwd: string): Promise<{ ok: true; root: string } | { ok: false; error: string }> {
  if (!path.isAbsolute(cwd)) return { ok: false, error: tr("relay.cwdNotAbsolute") };
  try {
    const real = await realpath(cwd);
    if (!(await stat(real)).isDirectory()) return { ok: false, error: tr("relay.cwdNotDir") };
    return { ok: true, root: await realpath(await repoRoot(real)) };
  } catch {
    return { ok: false, error: tr("relay.cwdMissing") };
  }
}

type Denied = { ok: false; status: "denied"; reason: string };

/** 「모든 파일」 뿌리: 뿌리에 .git 이 있는 저장소만, / ·홈·홈 위 폴더는 거절 */
async function fileRoot(cwd: string): Promise<{ ok: true; root: string } | { ok: false; error: string } | Denied> {
  const r = await docRoot(cwd);
  if (!r.ok) return r;
  const home = await realpath(os.homedir()).catch(() => os.homedir());
  if (r.root === path.parse(r.root).root || r.root === home || inside(home, r.root))
    return { ok: false, status: "denied", reason: tr("relay.docsHomeRoot") };
  try {
    await lstat(path.join(r.root, ".git"));
  } catch {
    return { ok: false, status: "denied", reason: tr("relay.docsNotRepo") };
  }
  return r;
}

/** git 이 무시하는 경로(.gitignore — 추적 중인 파일은 아니다). git 을 못 부르면 null(그때는 열지 않는다) */
export function gitIgnored(root: string, rels: readonly string[]): Promise<Set<string> | null> {
  if (!rels.length) return Promise.resolve(new Set());
  // 이름이 pathspec 마법(`:!x`·`:(top)x`)으로 읽히지 않게 앞에 ./ 를 붙인다(출력도 ./ 를 단 그대로 온다).
  // 저장소 설정의 fsmonitor 명령이 돌지 않게 끄고, GIT_DIR 등 git 환경변수는 넘기지 않는다(보안 리뷰 10-28)
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
  return new Promise((resolve) => {
    const child = execFile(
      "git",
      ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "-C", root, "check-ignore", "-z", "--stdin"],
      { timeout: 5000, maxBuffer: 4 * 1024 * 1024, encoding: "buffer", env },
      (err, stdout) => {
        // 나감 1 = 무시하는 것 없음
        if (err && (err as { code?: unknown }).code !== 1) return resolve(null);
        resolve(new Set(stdout.toString("utf8").split("\0").filter(Boolean).map((x) => (x.startsWith("./") ? x.slice(2) : x))));
      },
    );
    child.stdin?.on("error", () => {});
    child.stdin?.end(`${rels.map((r) => `./${r}`).join("\0")}\0`);
  });
}

/** 「모든 파일」 경로 검사: checkFilePath + 요청 경로·실제 경로 모두 git 이 무시하지 않아야 */
async function checkRepoFile(root: string, rel: string, raw = false): Promise<{ ok: true; real: string } | { ok: false; status: "missing" } | Denied> {
  const c = await checkFilePath(root, rel, raw);
  if (!c.ok) return c;
  const relReal = path.relative(root, c.real).split(path.sep).join("/");
  const ign = await gitIgnored(root, relReal === rel ? [rel] : [rel, relReal]);
  if (!ign) return { ok: false, status: "denied", reason: tr("relay.gitIgnoreUnknown") };
  if (ign.size) return { ok: false, status: "denied", reason: tr("relay.docsIgnored") };
  return c;
}

/** 경로가 문서 범위면 예전 문서 규칙, 아니면 「모든 파일」 규칙으로 뿌리·경로 검사 */
async function resolveFile(cwd: string, rel: string, raw: boolean): Promise<{ ok: true; real: string } | { ok: false; status: "missing" } | Denied | { ok: false; error: string }> {
  const r = await fileRoot(cwd);
  if (!r.ok) return r;
  return checkRepoFile(r.root, rel, raw);
}

/** 파일 탭 경로 검사: 모양(filePathShape) → 실제 경로가 레포 안·`.git` 밖이고 그 자리도 filePathShape 를 통과. raw: 확장자가 같아야 함 */
export async function checkFilePath(root: string, rel: string, raw = false): Promise<{ ok: true; real: string } | { ok: false; status: "missing" } | { ok: false; status: "denied"; reason: string }> {
  const shape = filePathShape(rel);
  if (!shape.ok) return { ok: false, status: "denied", reason: shape.reason };
  let real: string;
  try {
    real = await realpath(path.join(root, ...shape.parts));
  } catch (e) {
    const c = code(e);
    if (c === "ENOENT" || c === "ENOTDIR") return { ok: false, status: "missing" };
    return { ok: false, status: "denied", reason: tr("relay.docsLinkFailed") };
  }
  if (!inside(real, root)) return { ok: false, status: "denied", reason: tr("relay.docsLinkOutside") };
  const realShape = filePathShape(path.relative(root, real).split(path.sep).join("/"));
  if (!realShape.ok) return { ok: false, status: "denied", reason: tr("relay.docsLinkTarget", { reason: realShape.reason }) };
  if (raw && docExt(rel) !== docExt(real)) return { ok: false, status: "denied", reason: tr("relay.docsLinkKind") };
  return { ok: true, real };
}

/** 실제 경로를 일반 파일로만 연다(FIFO·장치·폴더 거절) */
async function openPlain(real: string): Promise<{ ok: true; fh: FileHandle; size: number; mtime: string } | { ok: false; status: "missing" } | { ok: false; status: "denied"; reason: string }> {
  let fh: FileHandle;
  try {
    fh = await open(real, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (e) {
    const c = code(e);
    if (c === "ENOENT" || c === "ENOTDIR") return { ok: false, status: "missing" };
    return { ok: false, status: "denied", reason: c === "EISDIR" ? tr("relay.notRegularFile") : tr("relay.cantOpenFile") };
  }
  try {
    const st = await fh.stat();
    if (!st.isFile()) {
      await fh.close().catch(() => {});
      return { ok: false, status: "denied", reason: tr("relay.notRegularFile") };
    }
    return { ok: true, fh, size: st.size, mtime: st.mtime.toISOString() };
  } catch {
    await fh.close().catch(() => {});
    return { ok: false, status: "denied", reason: tr("relay.cantOpenFile") };
  }
}

/** 앞에서부터 want 바이트(at 부터) */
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

/** 글 읽기(256KB) — 레포 안 아무 파일(파일 탭). 글이 아니면 denied + binary·size */
export async function readDoc(cwd: string, rel: string, o: DocsOptions = {}): Promise<DocReadResult> {
  const c = await resolveFile(cwd, rel, false);
  if (!c.ok) return "error" in c ? c : c.status === "missing" ? { ok: true, status: "missing" } : { ok: true, status: "denied", reason: c.reason };
  const f = await openPlain(c.real);
  if (!f.ok) return f.status === "missing" ? { ok: true, status: "missing" } : { ok: true, status: "denied", reason: f.reason };
  try {
    const max = o.readMax ?? DOC_READ_MAX;
    const truncated = f.size > max;
    const buf = await readAt(f.fh, 0, Math.min(f.size, max));
    if (!isTextBytes(buf, truncated)) return { ok: true, status: "denied", reason: tr("relay.docsNotText"), binary: true, size: f.size };
    const end = truncated ? utf8CutEnd(buf, buf.length) : buf.length;
    const text = new TextDecoder("utf-8", { fatal: true }).decode(buf.subarray(0, end));
    return { ok: true, status: "ok", text, ...(truncated ? { truncated: true as const } : {}), size: f.size, mtime: f.mtime };
  } catch {
    return { ok: true, status: "denied", reason: tr("relay.docsNotText") };
  } finally {
    await f.fh.close().catch(() => {});
  }
}

export type DirListResult = { ok: true; entries: DirEntry[]; truncated: boolean } | { ok: false; status: "missing" } | { ok: false; status: "denied"; reason: string } | { ok: false; error: string };

/** 폴더 하나의 목록(파일 탭). rel "" 은 레포 뿌리. `.git`·비밀 파일 이름은 뺀다. 링크는 따라가 레포 안이면 그 종류로 보인다 */
export async function listDir(cwd: string, rel: string, o: { max?: number; scan?: number } = {}): Promise<DirListResult> {
  const r = await fileRoot(cwd);
  if (!r.ok) return r;
  let dir = r.root;
  if (rel !== "") {
    const c = await checkRepoFile(r.root, rel);
    if (!c.ok) return c;
    dir = c.real;
  }
  let st;
  try {
    st = await stat(dir);
  } catch {
    return { ok: false, status: "missing" };
  }
  if (!st.isDirectory()) return { ok: false, status: "denied", reason: tr("relay.notFolder") };
  const max = o.max ?? FILE_DIR_MAX;
  const scan = o.scan ?? FILE_DIR_SCAN;
  const got: DirEntry[] = [];
  /** 링크 항목의 실제 자리(레포 기준) — .gitignore 도 거기로 본다 */
  const realOf = new Map<string, string>();
  let truncated = false;
  let d;
  try {
    d = await opendir(dir);
  } catch {
    return { ok: false, status: "denied", reason: tr("relay.cantOpenFolder") };
  }
  try {
    let seen = 0;
    for await (const e of d) {
      if (++seen > scan) {
        truncated = true;
        break;
      }
      if (e.name.toLowerCase() === ".git" || isSecretName(e.name) || e.name.length > 255) continue;
      const full = path.join(dir, e.name);
      // 링크는 따라간 실제 자리가 레포 안·`.git` 밖·비밀 이름이 아닐 때만(가리키는 곳의 종류로). 링크인지는 lstat 으로(Dirent 종류를 모르는 파일시스템도)
      const l = await lstat(full).catch(() => null);
      if (!l) continue;
      if (l.isSymbolicLink()) {
        const real = await realpath(full).catch(() => null);
        const relReal = real ? path.relative(r.root, real).split(path.sep).join("/") : "";
        if (!real || !inside(real, r.root) || !filePathShape(relReal).ok) continue;
        realOf.set(e.name, relReal);
      }
      const s2 = await stat(full).catch(() => null);
      if (!s2 || !(s2.isDirectory() || s2.isFile())) continue;
      got.push({ name: e.name, dir: s2.isDirectory(), size: s2.isFile() ? s2.size : 0, mtime: s2.mtime.toISOString() });
    }
  } catch {
    // 읽는 도중 사라짐 등 — 읽은 데까지만
  } finally {
    await d.close().catch(() => {});
  }
  // git 이 무시하는 것(data/·node_modules·.env 등)은 뺀다 — 읽다 멈췄어도 늘 거친다. 링크는 실제 자리도 본다
  const relOf = (name: string) => (rel ? `${rel}/${name}` : name);
  const ign = await gitIgnored(r.root, [...got.map((g) => relOf(g.name)), ...realOf.values()]);
  if (!ign) return { ok: false, status: "denied", reason: tr("relay.gitIgnoreUnknown") };
  for (let i = got.length - 1; i >= 0; i--) {
    const name = got[i]!.name;
    if (ign.has(relOf(name)) || (realOf.has(name) && ign.has(realOf.get(name)!))) got.splice(i, 1);
  }
  got.sort((a, b) => (a.dir !== b.dir ? (a.dir ? -1 : 1) : a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  if (got.length > max) truncated = true;
  return { ok: true, entries: got.slice(0, max), truncated };
}

/** 저장소가 추적하는 그림 파일 경로(뿌리 기준). git 을 못 부르거나 목록이 너무 크면 null */
function trackedImages(root: string): Promise<string[] | null> {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
  return new Promise((resolve) => {
    execFile(
      "git",
      ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "-c", "core.quotePath=false", "-C", root, "ls-files", "-z", "--", ...ICON_EXTS.map((e) => `:(icase)*.${e}`)],
      { timeout: 5000, maxBuffer: 8 * 1024 * 1024, encoding: "buffer", env },
      (err, stdout) => resolve(err ? null : stdout.toString("utf8").split("\0").filter(Boolean)),
    );
  });
}

/**
 * 프로젝트 대표 이미지 찾기(2026-12-03 리디자인 7, caps files.icon): 「모든 파일」과 같은 뿌리(.git 있는 저장소, 홈·맨 위 거절)에서 추적 중인 그림 파일만 보고,
 * 규칙(@otto/shared cc-icon.ts)으로 줄 세운 앞 ICON_MAX_TRIES 개를 원본 받기와 같은 경로 검사(checkRepoFile — 실제 경로가 레포 안·`.git` 밖·비밀 이름 아님)로
 * 확인해, 일반 파일이고 ICON_MAX_BYTES 이하인 첫 번째의 경로만 돌려준다. 파일을 열지 않는다 — 그림은 docs.raw 가 다시 검사해 내준다. 없으면 path null.
 */
export async function findIcon(cwd: string): Promise<{ ok: true; path: string | null } | { ok: false; error: string }> {
  const r = await fileRoot(cwd);
  if (!r.ok) return "error" in r ? r : { ok: true, path: null };
  const files = await trackedImages(r.root);
  if (!files) return { ok: false, error: tr("relay.docsGitListFailed") };
  for (const rel of iconCandidates(files).slice(0, ICON_MAX_TRIES)) {
    if (!filePathShape(rel).ok) continue;
    const c = await checkRepoFile(r.root, rel, true);
    if (!c.ok) continue;
    const st = await stat(c.real).catch(() => null);
    if (st?.isFile() && st.size > 0 && st.size <= ICON_MAX_BYTES) return { ok: true, path: rel };
  }
  return { ok: true, path: null };
}

type DocsCommand = { t: "docs.icon"; cmdId: string; cwd: string } | { t: "docs.read"; cmdId: string; cwd: string; path: string } | { t: "docs.dir"; cmdId: string; cwd: string; path: string };
type DocsReply =
  | { t: "docs.icon.result"; cmdId: string; ok: boolean; path?: string; error?: string }
  | { t: "docs.read.result"; cmdId: string; ok: boolean; status?: "ok" | "missing" | "denied"; reason?: string; text?: string; truncated?: boolean; binary?: boolean; size?: number; mtime?: string; error?: string }
  | { t: "docs.dir.result"; cmdId: string; ok: boolean; entries?: DirEntry[]; truncated?: boolean; status?: "missing" | "denied"; reason?: string; error?: string };

/**
 * core 의 docs.* 명령 하나 → 답 메시지. 기록(log)에는 내용·경로 대신 종류·개수·길이만 남긴다.
 * 성공한 읽기는 기록하지 않는다.
 */
export async function answerDocs(m: DocsCommand, log: (s: string) => void = () => {}): Promise<DocsReply> {
  const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);
  try {
    if (m.t === "docs.icon") {
      const r = await findIcon(m.cwd);
      if (r.ok) return { t: "docs.icon.result", cmdId: m.cmdId, ok: true, ...(r.path ? { path: r.path } : {}) };
      log(`대표 이미지 찾기 실패: ${r.error}`);
      return { t: "docs.icon.result", cmdId: m.cmdId, ok: false, error: r.error };
    }
    if (m.t === "docs.dir") {
      const r = await listDir(m.cwd, m.path);
      if (r.ok) return { t: "docs.dir.result", cmdId: m.cmdId, ok: true, entries: r.entries, ...(r.truncated ? { truncated: true } : {}) };
      if ("error" in r) {
        log(`폴더 목록 실패: ${r.error}`);
        return { t: "docs.dir.result", cmdId: m.cmdId, ok: false, error: r.error };
      }
      if (r.status === "denied") {
        log(`폴더 목록 거절(경로 ${m.path.length}자): ${r.reason}`);
        return { t: "docs.dir.result", cmdId: m.cmdId, ok: true, status: "denied", reason: r.reason };
      }
      return { t: "docs.dir.result", cmdId: m.cmdId, ok: true, status: "missing" };
    }
    const r = await readDoc(m.cwd, m.path);
    if (!r.ok) {
      log(`문서 읽기 실패: ${r.error}`);
      return { t: "docs.read.result", cmdId: m.cmdId, ok: false, error: r.error };
    }
    if (r.status === "ok") return { t: "docs.read.result", cmdId: m.cmdId, ok: true, status: "ok", text: r.text, ...(r.truncated ? { truncated: true } : {}), size: r.size, mtime: r.mtime };
    if (r.status === "denied") {
      log(`문서 읽기 거절(경로 ${m.path.length}자): ${r.reason}`);
      return { t: "docs.read.result", cmdId: m.cmdId, ok: true, status: "denied", reason: r.reason, ...(r.binary ? { binary: true, size: r.size } : {}) };
    }
    return { t: "docs.read.result", cmdId: m.cmdId, ok: true, status: "missing" };
  } catch (e) {
    const t = m.t === "docs.icon" ? "docs.icon.result" : m.t === "docs.read" ? "docs.read.result" : "docs.dir.result";
    return { t, cmdId: m.cmdId, ok: false, error: tr("relay.docsReadFailed", { error: errText(e) }) } as DocsReply;
  }
}
