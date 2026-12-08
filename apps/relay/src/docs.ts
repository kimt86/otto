// 세션 레포 문서 읽기(3차 D, caps docs): core 의 docs.list·docs.read·docs.raw → 세션 폴더(core 가 아는 cwd)의 저장소 최상위(아니면 cwd 자체)를
// 레포 뿌리로 삼아, 문서 범위(cc-docs.ts) 안 파일만 읽기 전용으로 돌려준다. 파일 내용은 기록(log)에 남기지 않는다.
//
// 검사 순서(원문 6.2절):
//   1) 경로 모양(docPathShape): 상대 경로만, `..`·절대 경로·점 이름 거절, 범위는 맨 위 5·worklog/<이름>·research/<폴더>/ 아래 3단계.
//   2) 실제 경로(realpath) 재검사: 레포 안, `.git` 밖, 그 자리도 문서 범위 안(docPathShape 를 실제 상대 경로로 한 번 더). 원본은 확장자가 같아야 한다.
//      하드 링크(링크 수 2 이상)는 막지 않는다(사용자 결정).
//   3) 일반 파일만 O_NOFOLLOW|O_NONBLOCK 로 연다(FIFO 에서 멈추지 않음).
// 목록: 맨 위 문서(정해진 순서) → worklog(최신이 위, 500) → research(최근 폴더 30, 폴더당 파일 100 — 얕은 것·이름 순, 훑기 2000항목, 열어 보기 200).
//   worklog·research 폴더 자체가 링크면 읽지 않는다. 하위 폴더 링크는 따라 내려가지 않는다. 문서가 없는 레포는 빈 목록이다.
// 읽기: 256KB 까지(넘으면 앞부분 + truncated, UTF-8 경계). NUL·UTF-8 아님은 denied.
// 원본: 형식은 확장자로만(svg·html 거절), 20MB 상한, 2MB 조각. 조각마다 1)~3)을 처음부터 다시 한다(core 가 조각 사이 크기·mtime 변화를 본다).
// 편집(2026-11-12, caps files.write): 쓰기는 읽기와 같은 경로 검사(resolveFile)·같은 범위(잘리지 않은 글 파일 — 256KB 이하·NUL 없음·UTF-8)만.
//   있는 파일만 덮어쓴다(새 파일·폴더는 만들지 않음). 연 파일 하나(O_RDWR|O_NOFOLLOW)로 읽어 sha256 을 base 와 맞춘 뒤 같은 파일에 쓴다(권한 그대로).
//   읽기는 막지 않는 하드 링크(링크 수 2 이상)는 쓰기에서 거절한다 — 레포 밖 파일과 같은 파일일 수 있다.
//   다르면 conflict(쓰지 않음). 원래 파일 앞에 UTF-8 BOM 이 있으면 지킨다(읽기 글에서는 빠지므로). 기록에는 경로 길이·바이트 수만.
// 파일 탭(2026-10-28): 읽기·원본은 문서 범위 대신 레포 안 아무 파일(filePathShape — `.git`·비밀 파일 이름만 막음, 실제 경로도 같은 검사),
//   폴더 목록(listDir)은 폴더 하나씩(폴더 먼저·이름 순, 1000개). 목록 자체도 링크를 따라가 레포 안·`.git` 밖인 진짜 폴더만 연다.
//   문서 범위 밖(「모든 파일」)은 보안 리뷰(10-28)대로 더 좁힌다: 뿌리에 `.git` 이 있는 진짜 저장소만(뿌리가 / ·홈·홈 위면 거절 — 세션 폴더가 ~ 면
//   홈 전체가 열렸다), git 이 무시하는 파일·폴더(.gitignore — data/·node_modules·.env 등, 추적 중인 파일은 아님)는 목록·읽기·원본에서 뺀다.
//   문서 범위 안 경로(CLAUDE.md·worklog 등)는 예전 규칙(checkDocPath, git 없는 폴더도) 그대로.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { constants, type Dirent } from "node:fs";
import { lstat, open, opendir, realpath, stat, type FileHandle } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  DOC_MAX_RESEARCH_DIRS,
  DOC_MAX_RESEARCH_FILES,
  DOC_MAX_RESEARCH_PEEK,
  DOC_MAX_RESEARCH_SCAN,
  DOC_MAX_WORKLOG,
  DOC_MAX_WORKLOG_SCAN,
  DOC_PEEK_BYTES,
  DOC_RAW_CHUNK,
  DOC_RAW_MAX,
  DOC_READ_MAX,
  DOC_RESEARCH_DEPTH,
  DOC_TOP,
  DocItemSchema,
  FILE_DIR_MAX,
  FILE_DIR_SCAN,
  ICON_EXTS,
  ICON_MAX_BYTES,
  ICON_MAX_TRIES,
  iconCandidates,
  docDate,
  docExt,
  docMime,
  docPathShape,
  docRawType,
  docSummary,
  docTitle,
  filePathShape,
  isImageExt,
  isSecretName,
  isMarkdownExt,
  isPdfExt,
  isTextBytes,
  isTextExt,
  topKind,
  utf8CutEnd,
  type DirEntry,
  type DocItem,
  type DocKind,
} from "@otto/shared";
import { repoRoot } from "./commands.ts";

export interface DocsOptions {
  /** 시험용 상한 바꾸기 */
  readMax?: number;
  rawMax?: number;
  rawChunk?: number;
}

export type DocsListResult = { ok: true; items: DocItem[] } | { ok: false; error: string };
export type DocReadResult =
  | { ok: true; status: "ok"; text: string; truncated?: true; size: number; mtime: string; sha256?: string }
  | { ok: true; status: "missing" }
  | { ok: true; status: "denied"; reason: string; binary?: true; size?: number }
  | { ok: false; error: string };
export type DocRawResult =
  | { ok: true; chunk: string; size: number; mtime: string; done: boolean }
  | { ok: false; status: "missing" }
  | { ok: false; status: "denied"; reason: string; size?: number }
  | { ok: false; error: string };

const inside = (child: string, parent: string) => child.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep);
const code = (e: unknown) => (e as NodeJS.ErrnoException)?.code;

/** 세션 폴더 → 레포 뿌리(실제 경로) */
async function docRoot(cwd: string): Promise<{ ok: true; root: string } | { ok: false; error: string }> {
  if (!path.isAbsolute(cwd)) return { ok: false, error: "세션 폴더가 절대 경로가 아닙니다" };
  try {
    const real = await realpath(cwd);
    if (!(await stat(real)).isDirectory()) return { ok: false, error: "세션 폴더가 폴더가 아닙니다" };
    return { ok: true, root: await realpath(await repoRoot(real)) };
  } catch {
    return { ok: false, error: "세션 폴더를 찾지 못했습니다" };
  }
}

type Denied = { ok: false; status: "denied"; reason: string };

/** 「모든 파일」 뿌리: 뿌리에 .git 이 있는 저장소만, / ·홈·홈 위 폴더는 거절 */
async function fileRoot(cwd: string): Promise<{ ok: true; root: string } | { ok: false; error: string } | Denied> {
  const r = await docRoot(cwd);
  if (!r.ok) return r;
  const home = await realpath(os.homedir()).catch(() => os.homedir());
  if (r.root === path.parse(r.root).root || r.root === home || inside(home, r.root))
    return { ok: false, status: "denied", reason: "홈이나 장비 맨 위가 뿌리인 세션이라 「모든 파일」을 열지 않습니다(문서만)" };
  try {
    await lstat(path.join(r.root, ".git"));
  } catch {
    return { ok: false, status: "denied", reason: "git 저장소가 아닌 폴더라 「모든 파일」을 열지 않습니다(문서만)" };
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
  if (!ign) return { ok: false, status: "denied", reason: "git 으로 무시 파일인지 확인하지 못해 열지 않습니다" };
  if (ign.size) return { ok: false, status: "denied", reason: "git 이 무시하는 파일(.gitignore)이라 열지 않습니다" };
  return c;
}

/** 경로가 문서 범위면 예전 문서 규칙, 아니면 「모든 파일」 규칙으로 뿌리·경로 검사 */
async function resolveFile(cwd: string, rel: string, raw: boolean): Promise<{ ok: true; real: string } | { ok: false; status: "missing" } | Denied | { ok: false; error: string }> {
  if (docPathShape(rel).ok) {
    const r = await docRoot(cwd);
    if (!r.ok) return r;
    const c = await checkDocPath(r.root, rel, raw);
    return c.ok ? { ok: true, real: c.real } : c;
  }
  const r = await fileRoot(cwd);
  if (!r.ok) return r;
  return checkRepoFile(r.root, rel, raw);
}

type Checked = { ok: true; real: string; kind: DocKind; parts: string[] } | { ok: false; status: "missing" } | { ok: false; status: "denied"; reason: string };

/** 경로 모양 검사 → 실제 경로 재검사. raw: 원본 받기(확장자가 같아야 함) */
export async function checkDocPath(root: string, rel: string, raw = false): Promise<Checked> {
  const shape = docPathShape(rel);
  if (!shape.ok) return { ok: false, status: "denied", reason: shape.reason };
  // 문서 범위(research 등)도 비밀 파일 이름은 막는다(보안 리뷰 10-28 — 측정 출력에 섞일 수 있음)
  if (shape.parts.some(isSecretName)) return { ok: false, status: "denied", reason: "비밀값이 들 수 있는 파일이라 열지 않습니다" };
  let real: string;
  try {
    real = await realpath(path.join(root, ...shape.parts));
  } catch (e) {
    const c = code(e);
    if (c === "ENOENT" || c === "ENOTDIR") return { ok: false, status: "missing" };
    return { ok: false, status: "denied", reason: "링크를 따라가지 못했습니다" };
  }
  if (!inside(real, root)) return { ok: false, status: "denied", reason: "레포 밖을 가리키는 링크라 열지 않습니다" };
  const relReal = path.relative(root, real).split(path.sep).join("/");
  if (relReal === ".git" || relReal.startsWith(".git/")) return { ok: false, status: "denied", reason: ".git 안은 열지 않습니다" };
  const realShape = docPathShape(relReal);
  if (!realShape.ok) return { ok: false, status: "denied", reason: "링크가 문서 범위 밖을 가리켜 열지 않습니다" };
  if (realShape.parts.some(isSecretName)) return { ok: false, status: "denied", reason: "비밀값이 들 수 있는 파일이라 열지 않습니다" };
  if (raw && docExt(rel) !== docExt(relReal)) return { ok: false, status: "denied", reason: "링크한 파일과 실제 파일의 형식이 달라 받지 않습니다" };
  return { ok: true, real, kind: shape.kind, parts: shape.parts };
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
    return { ok: false, status: "denied", reason: "링크를 따라가지 못했습니다" };
  }
  if (!inside(real, root)) return { ok: false, status: "denied", reason: "레포 밖을 가리키는 링크라 열지 않습니다" };
  const realShape = filePathShape(path.relative(root, real).split(path.sep).join("/"));
  if (!realShape.ok) return { ok: false, status: "denied", reason: `링크가 가리키는 곳을 열지 않습니다(${realShape.reason})` };
  if (raw && docExt(rel) !== docExt(real)) return { ok: false, status: "denied", reason: "링크한 파일과 실제 파일의 형식이 달라 받지 않습니다" };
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
    return { ok: false, status: "denied", reason: c === "EISDIR" ? "보통 파일이 아닙니다" : "파일을 열지 못했습니다" };
  }
  try {
    const st = await fh.stat();
    if (!st.isFile()) {
      await fh.close().catch(() => {});
      return { ok: false, status: "denied", reason: "보통 파일이 아닙니다" };
    }
    return { ok: true, fh, size: st.size, mtime: st.mtime.toISOString() };
  } catch {
    await fh.close().catch(() => {});
    return { ok: false, status: "denied", reason: "파일을 열지 못했습니다" };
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
    if (!isTextBytes(buf, truncated)) return { ok: true, status: "denied", reason: "글 파일이 아니라 읽지 않습니다", binary: true, size: f.size };
    const end = truncated ? utf8CutEnd(buf, buf.length) : buf.length;
    const text = new TextDecoder("utf-8", { fatal: true }).decode(buf.subarray(0, end));
    // 잘리지 않은 글이면 전체 바이트 sha256(편집 저장 때 그사이 바뀌었는지 보는 기준)
    return { ok: true, status: "ok", text, ...(truncated ? { truncated: true as const } : { sha256: sha256(buf) }), size: f.size, mtime: f.mtime };
  } catch {
    return { ok: true, status: "denied", reason: "글 파일이 아니라 읽지 않습니다" };
  } finally {
    await f.fh.close().catch(() => {});
  }
}

const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const BOM = Buffer.from([0xef, 0xbb, 0xbf]);

export type DocWriteResult =
  | { ok: true; status: "ok"; size: number; mtime: string; sha256: string }
  | { ok: true; status: "conflict"; sha256: string; size: number; mtime: string }
  | { ok: true; status: "missing" }
  | { ok: true; status: "denied"; reason: string }
  | { ok: false; error: string };

/**
 * 글 파일 저장(파일 탭 편집). 읽기와 같은 검사 → 있는 일반 파일을 O_RDWR|O_NOFOLLOW 로 열어 지금 내용이 읽기 범위(256KB 이하·글)인지,
 * sha256 이 base 와 같은지 보고 같은 파일에 쓴다. 새 글도 256KB 이하·NUL 없음이어야 한다.
 */
export async function writeDoc(cwd: string, rel: string, text: string, base: string, o: DocsOptions = {}): Promise<DocWriteResult> {
  const max = o.readMax ?? DOC_READ_MAX;
  if (text.includes("\0")) return { ok: true, status: "denied", reason: "글에 NUL 문자가 있어 저장하지 않습니다" };
  const c = await resolveFile(cwd, rel, false);
  if (!c.ok) return "error" in c ? c : c.status === "missing" ? { ok: true, status: "missing" } : { ok: true, status: "denied", reason: c.reason };
  let fh: FileHandle;
  try {
    fh = await open(c.real, constants.O_RDWR | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (e) {
    const k = code(e);
    if (k === "ENOENT" || k === "ENOTDIR") return { ok: true, status: "missing" };
    return { ok: true, status: "denied", reason: k === "EISDIR" ? "보통 파일이 아닙니다" : k === "EACCES" || k === "EPERM" ? "쓸 권한이 없는 파일입니다" : "파일을 열지 못했습니다" };
  }
  try {
    const st = await fh.stat();
    if (!st.isFile()) return { ok: true, status: "denied", reason: "보통 파일이 아닙니다" };
    // 하드 링크는 읽기만(레포 밖 파일과 같은 파일일 수 있어 쓰면 밖이 바뀐다)
    if (st.nlink > 1) return { ok: true, status: "denied", reason: "하드 링크된 파일이라 편집하지 않습니다(레포 밖 파일과 같은 파일일 수 있음)" };
    if (st.size > max) return { ok: true, status: "denied", reason: `${Math.round(max / 1024)}KB 를 넘는 파일(앞부분만 보임)이라 편집하지 않습니다` };
    const now = await readAt(fh, 0, st.size);
    if (!isTextBytes(now, false)) return { ok: true, status: "denied", reason: "글 파일이 아니라 편집하지 않습니다" };
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(now);
    } catch {
      return { ok: true, status: "denied", reason: "글 파일이 아니라 편집하지 않습니다" };
    }
    const cur = sha256(now);
    if (cur !== base) return { ok: true, status: "conflict", sha256: cur, size: st.size, mtime: st.mtime.toISOString() };
    const body = Buffer.from(text, "utf8");
    const out = now.subarray(0, 3).equals(BOM) && !body.subarray(0, 3).equals(BOM) ? Buffer.concat([BOM, body]) : body;
    if (out.length > max) return { ok: true, status: "denied", reason: `${Math.round(max / 1024)}KB 를 넘어 저장하지 않습니다` };
    let at = 0;
    while (at < out.length) at += (await fh.write(out, at, out.length - at, at)).bytesWritten;
    await fh.truncate(out.length);
    await fh.sync().catch(() => {});
    const after = await fh.stat();
    return { ok: true, status: "ok", size: after.size, mtime: after.mtime.toISOString(), sha256: sha256(out) };
  } catch (e) {
    return { ok: false, error: `파일을 쓰지 못했습니다(${code(e) ?? "알 수 없음"})` };
  } finally {
    await fh.close().catch(() => {});
  }
}

/** 원본 조각 하나(offset 부터 2MB). 조각마다 처음부터 다시 검사한다 */
export async function readDocRaw(cwd: string, rel: string, offset: number, o: DocsOptions = {}): Promise<DocRawResult> {
  if (!Number.isInteger(offset) || offset < 0) return { ok: false, status: "denied", reason: "offset 이 맞지 않습니다" };
  if (!docRawType(rel)) return { ok: false, status: "denied", reason: "이 형식은 받지 않습니다(svg·html 등 스크립트가 들 수 있는 형식)" };
  const c = await resolveFile(cwd, rel, true);
  if (!c.ok) return "error" in c ? c : c.status === "missing" ? { ok: false, status: "missing" } : { ok: false, status: "denied", reason: c.reason };
  const f = await openPlain(c.real);
  if (!f.ok) return f.status === "missing" ? { ok: false, status: "missing" } : { ok: false, status: "denied", reason: f.reason };
  try {
    const max = o.rawMax ?? DOC_RAW_MAX;
    if (f.size > max) return { ok: false, status: "denied", reason: `${Math.round(max / 1024 / 1024)}MB 를 넘어 받지 않습니다`, size: f.size };
    if (offset > f.size) return { ok: false, status: "denied", reason: "offset 이 파일 크기보다 큽니다", size: f.size };
    const len = Math.min(o.rawChunk ?? DOC_RAW_CHUNK, f.size - offset);
    const buf = await readAt(f.fh, offset, len);
    return { ok: true, chunk: buf.toString("base64"), size: f.size, mtime: f.mtime, done: offset + buf.length >= f.size };
  } catch {
    return { ok: false, error: "파일을 읽지 못했습니다" };
  } finally {
    await f.fh.close().catch(() => {});
  }
}

/** 폴더 하나의 항목(앞 limit 개 훑기, 점 이름 빼고, 이름 순). seen: 훑은 수를 함께 세는 칸 */
async function entries(dir: string, limit: number, seen = { n: 0 }): Promise<Dirent[]> {
  const out: Dirent[] = [];
  let d;
  try {
    d = await opendir(dir);
  } catch {
    return out;
  }
  try {
    for await (const e of d) {
      if (++seen.n > limit) break;
      if (!e.name.startsWith(".")) out.push(e);
    }
  } catch {
    // 읽는 도중 사라짐 등 — 읽은 데까지만
  } finally {
    await d.close().catch(() => {});
  }
  return out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** root/name 이 링크가 아닌 진짜 폴더인가(worklog·research 폴더 자체가 링크면 읽지 않는다) */
async function plainDirAt(root: string, name: string): Promise<string | null> {
  const p = path.join(root, name);
  try {
    if (!(await lstat(p)).isDirectory()) return null;
    return (await realpath(p)) === p ? p : null;
  } catch {
    return null;
  }
}

/** 목록 한 줄. 검사에 걸리거나 일반 파일이 아니면 null. peek: 글인지·제목을 보려고 앞부분을 열어 본다 */
async function itemOf(root: string, rel: string, peek: boolean, folderDate: string | null = null): Promise<DocItem | null> {
  const c = await checkDocPath(root, rel);
  if (!c.ok) return null;
  const f = await openPlain(c.real);
  if (!f.ok) return null;
  try {
    const base = rel.slice(rel.lastIndexOf("/") + 1);
    let binary = isImageExt(rel) || isPdfExt(rel) || !isTextExt(rel);
    let title: string | null = null;
    let summary: string | null = null;
    if (peek && !isImageExt(rel) && !isPdfExt(rel)) {
      const cut = f.size > DOC_PEEK_BYTES;
      const buf = await readAt(f.fh, 0, Math.min(f.size, DOC_PEEK_BYTES));
      binary = !isTextBytes(buf, cut);
      if (!binary && isMarkdownExt(rel)) {
        const text = new TextDecoder("utf-8").decode(buf.subarray(0, cut ? utf8CutEnd(buf, buf.length) : buf.length));
        title = docTitle(text);
        if (c.kind === "worklog") summary = docSummary(text);
      }
    }
    const it: DocItem = { path: rel, kind: c.kind, size: f.size, mtime: f.mtime, date: c.kind === "worklog" || c.kind === "research" ? (docDate(base) ?? folderDate) : null, title, summary, mime: docMime(rel), binary };
    return DocItemSchema.safeParse(it).success ? it : null;
  } catch {
    return null;
  } finally {
    await f.fh.close().catch(() => {});
  }
}

/** 날짜(없으면 맨 뒤) 내림차순 → mtime 내림차순 → 이름 */
const byRecent = (a: { date: string | null; mtime: string; name: string }, b: { date: string | null; mtime: string; name: string }) =>
  (b.date ?? "") < (a.date ?? "") ? -1 : (b.date ?? "") > (a.date ?? "") ? 1 : b.mtime < a.mtime ? -1 : b.mtime > a.mtime ? 1 : a.name < b.name ? -1 : a.name > b.name ? 1 : 0;

/** 세션 레포 문서 목록 */
export async function listDocs(cwd: string): Promise<DocsListResult> {
  const r = await docRoot(cwd);
  if (!r.ok) return r;
  const { root } = r;
  const items: DocItem[] = [];
  // 맨 위 문서(정해진 순서)
  for (const name of DOC_TOP) {
    const it = await itemOf(root, name, true);
    if (it && it.kind === topKind(name)) items.push(it);
  }
  // worklog: 바로 아래 md·pdf·그림, 최신이 위
  const wl = await plainDirAt(root, "worklog");
  if (wl) {
    const got: DocItem[] = [];
    for (const e of await entries(wl, DOC_MAX_WORKLOG_SCAN)) {
      if (!(e.isFile() || e.isSymbolicLink())) continue;
      const rel = `worklog/${e.name}`;
      if (!docPathShape(rel).ok) continue;
      const it = await itemOf(root, rel, true);
      if (it) got.push(it);
    }
    got.sort((a, b) => byRecent({ ...a, name: a.path }, { ...b, name: b.path }));
    items.push(...got.slice(0, DOC_MAX_WORKLOG));
  }
  // research: 최근 폴더 30개, 폴더마다 3단계까지(얕은 것·이름 순 100개)
  const rs = await plainDirAt(root, "research");
  if (rs) {
    const folders: { name: string; date: string | null; mtime: string }[] = [];
    for (const e of await entries(rs, DOC_MAX_RESEARCH_SCAN)) {
      if (!e.isDirectory()) continue;
      const st = await stat(path.join(rs, e.name)).catch(() => null);
      if (st) folders.push({ name: e.name, date: docDate(e.name), mtime: st.mtime.toISOString() });
    }
    folders.sort(byRecent);
    for (const fo of folders.slice(0, DOC_MAX_RESEARCH_DIRS)) {
      const seen = { n: 0 };
      const files: { rel: string; depth: number }[] = [];
      // 넓이 먼저(얕은 것부터). 폴더 링크는 isDirectory 가 아니라 따라가지 않는다
      let level: { dir: string; rel: string }[] = [{ dir: path.join(rs, fo.name), rel: `research/${fo.name}` }];
      for (let depth = 1; depth <= DOC_RESEARCH_DEPTH && level.length && seen.n < DOC_MAX_RESEARCH_SCAN; depth++) {
        const next: { dir: string; rel: string }[] = [];
        for (const l of level) {
          if (seen.n >= DOC_MAX_RESEARCH_SCAN) break;
          for (const e of await entries(l.dir, DOC_MAX_RESEARCH_SCAN, seen)) {
            if (e.isDirectory()) next.push({ dir: path.join(l.dir, e.name), rel: `${l.rel}/${e.name}` });
            else if (e.isFile() || e.isSymbolicLink()) files.push({ rel: `${l.rel}/${e.name}`, depth });
          }
        }
        level = next;
      }
      files.sort((a, b) => a.depth - b.depth || (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
      let peeked = 0;
      let kept = 0;
      for (const f of files) {
        if (kept >= DOC_MAX_RESEARCH_FILES) break;
        const peek = peeked < DOC_MAX_RESEARCH_PEEK && !isImageExt(f.rel) && !isPdfExt(f.rel);
        if (peek) peeked++;
        const it = await itemOf(root, f.rel, peek, fo.date);
        if (it) {
          items.push(it);
          kept++;
        }
      }
    }
  }
  return { ok: true, items };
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
  if (!st.isDirectory()) return { ok: false, status: "denied", reason: "폴더가 아닙니다" };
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
    return { ok: false, status: "denied", reason: "폴더를 열지 못했습니다" };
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
  if (!ign) return { ok: false, status: "denied", reason: "git 으로 무시 파일인지 확인하지 못해 열지 않습니다" };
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
  if (!files) return { ok: false, error: "git 으로 파일 목록을 읽지 못했습니다" };
  for (const rel of iconCandidates(files).slice(0, ICON_MAX_TRIES)) {
    if (!filePathShape(rel).ok) continue;
    const c = await checkRepoFile(r.root, rel, true);
    if (!c.ok) continue;
    const st = await stat(c.real).catch(() => null);
    if (st?.isFile() && st.size > 0 && st.size <= ICON_MAX_BYTES) return { ok: true, path: rel };
  }
  return { ok: true, path: null };
}

type DocsCommand =
  | { t: "docs.icon"; cmdId: string; cwd: string }
  | { t: "docs.list"; cmdId: string; cwd: string }
  | { t: "docs.read"; cmdId: string; cwd: string; path: string }
  | { t: "docs.raw"; cmdId: string; cwd: string; path: string; offset: number }
  | { t: "docs.dir"; cmdId: string; cwd: string; path: string }
  | { t: "docs.write"; cmdId: string; cwd: string; path: string; text: string; base: string };
type DocsReply =
  | { t: "docs.icon.result"; cmdId: string; ok: boolean; path?: string; error?: string }
  | { t: "docs.list.result"; cmdId: string; ok: boolean; items?: DocItem[]; error?: string }
  | { t: "docs.read.result"; cmdId: string; ok: boolean; status?: "ok" | "missing" | "denied"; reason?: string; text?: string; truncated?: boolean; binary?: boolean; size?: number; mtime?: string; sha256?: string; error?: string }
  | { t: "docs.write.result"; cmdId: string; ok: boolean; status?: "ok" | "conflict" | "missing" | "denied"; reason?: string; size?: number; mtime?: string; sha256?: string; error?: string }
  | { t: "docs.dir.result"; cmdId: string; ok: boolean; entries?: DirEntry[]; truncated?: boolean; status?: "missing" | "denied"; reason?: string; error?: string }
  | { t: "docs.raw.result"; cmdId: string; ok: boolean; chunk?: string; size?: number; mtime?: string; done?: boolean; status?: "missing" | "denied"; reason?: string; error?: string };

/**
 * core 의 docs.* 명령 하나 → 답 메시지. 기록(log)에는 내용·경로 대신 종류·개수·길이만 남긴다(원문 7절).
 * 성공한 읽기는 기록하지 않는다.
 */
export async function answerDocs(m: DocsCommand, log: (s: string) => void = () => {}): Promise<DocsReply> {
  const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);
  try {
    if (m.t === "docs.list") {
      const r = await listDocs(m.cwd);
      if (r.ok) return { t: "docs.list.result", cmdId: m.cmdId, ok: true, items: r.items };
      log(`문서 목록 거절: ${r.error}`);
      return { t: "docs.list.result", cmdId: m.cmdId, ok: false, error: r.error };
    }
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
    if (m.t === "docs.read") {
      const r = await readDoc(m.cwd, m.path);
      if (!r.ok) {
        log(`문서 읽기 실패: ${r.error}`);
        return { t: "docs.read.result", cmdId: m.cmdId, ok: false, error: r.error };
      }
      if (r.status === "ok") return { t: "docs.read.result", cmdId: m.cmdId, ok: true, status: "ok", text: r.text, ...(r.truncated ? { truncated: true } : {}), size: r.size, mtime: r.mtime, ...(r.sha256 ? { sha256: r.sha256 } : {}) };
      if (r.status === "denied") {
        log(`문서 읽기 거절(경로 ${m.path.length}자): ${r.reason}`);
        return { t: "docs.read.result", cmdId: m.cmdId, ok: true, status: "denied", reason: r.reason, ...(r.binary ? { binary: true, size: r.size } : {}) };
      }
      return { t: "docs.read.result", cmdId: m.cmdId, ok: true, status: "missing" };
    }
    if (m.t === "docs.write") {
      const r = await writeDoc(m.cwd, m.path, m.text, m.base);
      if (!r.ok) {
        log(`파일 저장 실패(경로 ${m.path.length}자): ${r.error}`);
        return { t: "docs.write.result", cmdId: m.cmdId, ok: false, error: r.error };
      }
      if (r.status === "ok") {
        log(`파일 저장(경로 ${m.path.length}자, ${r.size}바이트)`);
        return { t: "docs.write.result", cmdId: m.cmdId, ok: true, status: "ok", size: r.size, mtime: r.mtime, sha256: r.sha256 };
      }
      if (r.status === "conflict") {
        log(`파일 저장 거절(경로 ${m.path.length}자): 그사이 바뀜`);
        return { t: "docs.write.result", cmdId: m.cmdId, ok: true, status: "conflict", size: r.size, mtime: r.mtime, sha256: r.sha256 };
      }
      if (r.status === "denied") {
        log(`파일 저장 거절(경로 ${m.path.length}자): ${r.reason}`);
        return { t: "docs.write.result", cmdId: m.cmdId, ok: true, status: "denied", reason: r.reason };
      }
      return { t: "docs.write.result", cmdId: m.cmdId, ok: true, status: "missing" };
    }
    const r = await readDocRaw(m.cwd, m.path, m.offset);
    if (r.ok) return { t: "docs.raw.result", cmdId: m.cmdId, ok: true, chunk: r.chunk, size: r.size, mtime: r.mtime, done: r.done };
    if ("error" in r) {
      log(`원본 받기 실패: ${r.error}`);
      return { t: "docs.raw.result", cmdId: m.cmdId, ok: false, error: r.error };
    }
    if (r.status === "denied") {
      log(`원본 받기 거절(경로 ${m.path.length}자): ${r.reason}`);
      return { t: "docs.raw.result", cmdId: m.cmdId, ok: false, status: "denied", reason: r.reason, ...(r.size !== undefined ? { size: r.size } : {}) };
    }
    return { t: "docs.raw.result", cmdId: m.cmdId, ok: false, status: "missing" };
  } catch (e) {
    const t = m.t === "docs.icon" ? "docs.icon.result" : m.t === "docs.list" ? "docs.list.result" : m.t === "docs.read" ? "docs.read.result" : m.t === "docs.dir" ? "docs.dir.result" : m.t === "docs.write" ? "docs.write.result" : "docs.raw.result";
    return { t, cmdId: m.cmdId, ok: false, error: `문서를 읽지 못했습니다: ${errText(e)}` } as DocsReply;
  }
}
