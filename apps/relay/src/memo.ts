// 세션 메모 파일(2026-11-26, caps cc.memo — 규약은 @otto/shared cc-memo.ts): core 의 memo 명령 → 세션 저장소 뿌리(아니면 세션 폴더)의 .momo/memos/ 안 .md 만 다룬다.
//   - 경로: 이름은 memoNameOk(경로 조각·점 시작·제어 문자 없음, .md)만. .momo·.momo/memos 가 링크면 거절(밖으로 새지 않게), 파일은 O_NOFOLLOW 로 연다.
//   - 쓰기: base(불러온 때 sha256)가 디스크와 같을 때만 덮어쓴다(아니면 conflict). base null 은 새로 만들기(O_EXCL — 있으면 exists).
//   - 처음 만들 때 폴더를 만들고, git 저장소면 .git/info/exclude 에 `/.momo/` 를 더한다(커밋·git status 에 안 섞이게. 저장소의 .gitignore 는 그대로).
//   - 지우기는 .momo/memos/.trash/ 로 옮긴다.
// 기록(log)에는 종류·길이만 — 이름·내용은 남기지 않는다.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { appendFile, lstat, mkdir, open, readdir, readFile, realpath, rename, stat, type FileHandle } from "node:fs/promises";
import path from "node:path";
import { MEMO_DIR, MEMO_LIST_MAX, MEMO_MAX, memoNameOk, type MemoItem, type MemoStatus } from "@otto/shared";
import { repoRoot } from "./commands.ts";
import { t as tr } from "./i18n.ts";

const code = (e: unknown) => (e as NodeJS.ErrnoException)?.code;
const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

export type MemoCommand = { t: "memo"; cmdId: string; cwd: string; op: "list" | "read" | "write" | "rename" | "trash"; name?: string | undefined; to?: string | undefined; text?: string | undefined; base?: string | null | undefined };
export type MemoReply = {
  t: "memo.result";
  cmdId: string;
  ok: boolean;
  status?: MemoStatus;
  reason?: string;
  items?: MemoItem[];
  name?: string;
  text?: string;
  size?: number;
  mtime?: string;
  sha256?: string;
  error?: string;
};

type Fail = { ok: false; error: string } | { ok: false; status: "denied"; reason: string };

/** 세션 폴더 → 저장소 뿌리(실제 경로). 장비 맨 위(/)는 거절 */
export async function memoRoot(cwd: string): Promise<{ ok: true; root: string } | Fail> {
  if (!path.isAbsolute(cwd)) return { ok: false, error: tr("relay.cwdNotAbsolute") };
  let root: string;
  try {
    const real = await realpath(cwd);
    if (!(await stat(real)).isDirectory()) return { ok: false, error: tr("relay.cwdNotDir") };
    root = await realpath(await repoRoot(real));
  } catch {
    return { ok: false, error: tr("relay.cwdMissing") };
  }
  if (root === path.parse(root).root) return { ok: false, status: "denied", reason: tr("relay.memoRootSession") };
  return { ok: true, root };
}

/** 메모 폴더: 없으면 null(create 면 만든다). .momo·memos 가 링크·파일이면 거절 */
async function memoDir(root: string, create: boolean): Promise<{ ok: true; dir: string | null; made: boolean } | Fail> {
  let made = false;
  let at = root;
  for (const part of MEMO_DIR.split("/")) {
    at = path.join(at, part);
    try {
      const st = await lstat(at);
      if (st.isSymbolicLink() || !st.isDirectory()) return { ok: false, status: "denied", reason: tr("relay.memoDirNotReal", { dir: MEMO_DIR }) };
    } catch (e) {
      if (code(e) !== "ENOENT") return { ok: false, error: tr("relay.memoDirStatFailed", { code: code(e) ?? tr("relay.unknown") }) };
      if (!create) return { ok: true, dir: null, made: false };
      try {
        await mkdir(at);
        made = true;
      } catch (e2) {
        if (code(e2) !== "EEXIST") return { ok: false, error: tr("relay.memoDirMakeFailed", { code: code(e2) ?? tr("relay.unknown") }) };
      }
    }
  }
  return { ok: true, dir: at, made };
}

const git = (root: string, args: string[]) =>
  new Promise<string | null>((resolve) => execFile("git", ["-C", root, ...args], { timeout: 5000 }, (err, out) => resolve(err ? null : String(out).trim())));

/** git 저장소면 info/exclude 에 /.momo/ 를 더한다(이미 있으면 그대로). 실패해도 메모 쓰기는 막지 않는다 */
export async function excludeMomo(root: string): Promise<"added" | "present" | "skipped"> {
  try {
    await lstat(path.join(root, ".git"));
  } catch {
    return "skipped";
  }
  const p = await git(root, ["rev-parse", "--git-path", "info/exclude"]);
  if (!p) return "skipped";
  const file = path.isAbsolute(p) ? p : path.join(root, p);
  const cur = await readFile(file, "utf8").catch(() => "");
  if (cur.split("\n").some((l) => /^\/?\.momo\/?$/.test(l.trim()))) return "present";
  try {
    await mkdir(path.dirname(file), { recursive: true });
    await appendFile(file, `${cur && !cur.endsWith("\n") ? "\n" : ""}# OTTO 세션 메모(.momo/memos — 이 맥에만)\n/.momo/\n`); // i18n-ignore — 저장소 .git/info/exclude 에 쓰는 줄(파일 내용)
    return "added";
  } catch {
    return "skipped";
  }
}

const utf8 = (b: Uint8Array) => {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(b);
  } catch {
    return null;
  }
};

async function readAll(fh: FileHandle, size: number): Promise<Buffer> {
  const buf = Buffer.alloc(size);
  let at = 0;
  while (at < size) {
    const { bytesRead } = await fh.read(buf, at, size - at, at);
    if (!bytesRead) break;
    at += bytesRead;
  }
  return buf.subarray(0, at);
}

type Out = Omit<MemoReply, "t" | "cmdId">;
const denied = (reason: string): Out => ({ ok: true, status: "denied", reason });

async function list(dir: string | null): Promise<Out> {
  if (!dir) return { ok: true, status: "ok", items: [] };
  const rows: (MemoItem & { born: number })[] = [];
  for (const d of await readdir(dir, { withFileTypes: true })) {
    if (!d.isFile() || !memoNameOk(d.name)) continue;
    const st = await lstat(path.join(dir, d.name)).catch(() => null);
    if (!st?.isFile()) continue;
    rows.push({ name: d.name, size: st.size, mtime: st.mtime.toISOString(), born: st.birthtimeMs || st.ctimeMs });
    if (rows.length >= MEMO_LIST_MAX) break;
  }
  // 만든 순서(탭 순서) — 같으면 이름 순
  rows.sort((a, b) => a.born - b.born || a.name.localeCompare(b.name));
  return { ok: true, status: "ok", items: rows.map(({ born: _b, ...r }) => r) };
}

async function read(dir: string | null, name: string): Promise<Out> {
  if (!dir) return { ok: true, status: "missing" };
  let fh: FileHandle;
  try {
    fh = await open(path.join(dir, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (e) {
    return code(e) === "ENOENT" ? { ok: true, status: "missing" } : denied(tr("relay.memoOpenFailedLink"));
  }
  try {
    const st = await fh.stat();
    if (!st.isFile()) return denied(tr("relay.notRegularFile"));
    if (st.size > MEMO_MAX) return denied(tr("relay.memoTooBigOpen", { kb: MEMO_MAX / 1024 }));
    const buf = await readAll(fh, st.size);
    const text = utf8(buf);
    if (text === null || buf.includes(0)) return denied(tr("relay.memoNotText"));
    return { ok: true, status: "ok", name, text, size: buf.length, mtime: st.mtime.toISOString(), sha256: sha256(buf) };
  } finally {
    await fh.close().catch(() => {});
  }
}

async function write(root: string, name: string, text: string, base: string | null): Promise<Out> {
  if (text.includes("\0")) return denied(tr("relay.memoHasNul"));
  const body = Buffer.from(text, "utf8");
  if (body.length > MEMO_MAX) return denied(tr("relay.memoTooBigSave", { kb: MEMO_MAX / 1024 }));
  const d = await memoDir(root, base === null);
  if (!d.ok) return "error" in d ? d : denied(d.reason);
  if (!d.dir) return { ok: true, status: "missing" };
  if (base === null) await excludeMomo(root);
  const file = path.join(d.dir, name);
  let fh: FileHandle;
  try {
    fh =
      base === null
        ? await open(file, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o644)
        : await open(file, constants.O_RDWR | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (e) {
    const k = code(e);
    if (k === "EEXIST") return { ok: true, status: "exists" };
    if (k === "ENOENT") return { ok: true, status: "missing" };
    return denied(k === "EACCES" || k === "EPERM" ? tr("relay.memoNoWrite") : tr("relay.memoOpenFailedNotFile"));
  }
  try {
    const st = await fh.stat();
    if (!st.isFile()) return denied(tr("relay.notRegularFile"));
    if (st.nlink > 1) return denied(tr("relay.memoHardLink"));
    if (base !== null) {
      if (st.size > MEMO_MAX) return denied(tr("relay.memoTooBigWrite", { kb: MEMO_MAX / 1024 }));
      const cur = sha256(await readAll(fh, st.size));
      if (cur !== base) return { ok: true, status: "conflict", sha256: cur, size: st.size, mtime: st.mtime.toISOString() };
    }
    let at = 0;
    while (at < body.length) at += (await fh.write(body, at, body.length - at, at)).bytesWritten;
    await fh.truncate(body.length);
    await fh.sync().catch(() => {});
    const after = await fh.stat();
    return { ok: true, status: "ok", name, size: after.size, mtime: after.mtime.toISOString(), sha256: sha256(body) };
  } finally {
    await fh.close().catch(() => {});
  }
}

/** 보통 파일인지(링크 아님). 없으면 null */
async function plainFile(file: string): Promise<{ ino: number } | null | "bad"> {
  try {
    const st = await lstat(file);
    return st.isFile() ? { ino: st.ino } : "bad";
  } catch (e) {
    if (code(e) === "ENOENT") return null;
    throw e;
  }
}

async function renameMemo(dir: string | null, name: string, to: string): Promise<Out> {
  if (!dir) return { ok: true, status: "missing" };
  const from = path.join(dir, name);
  const dest = path.join(dir, to);
  const a = await plainFile(from);
  if (a === null) return { ok: true, status: "missing" };
  if (a === "bad") return denied(tr("relay.notRegularFile"));
  const b = await plainFile(dest);
  // 대소문자만 바꾸는 이름(맥 기본 파일 시스템은 같은 파일로 봄)은 같은 파일이면 허락
  if (b !== null && (b === "bad" || b.ino !== a.ino)) return { ok: true, status: "exists" };
  await rename(from, dest);
  const st = await lstat(dest);
  return { ok: true, status: "ok", name: to, size: st.size, mtime: st.mtime.toISOString() };
}

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);

async function trash(dir: string | null, name: string, now = new Date()): Promise<Out> {
  if (!dir) return { ok: true, status: "missing" };
  const from = path.join(dir, name);
  const a = await plainFile(from);
  if (a === null) return { ok: true, status: "missing" };
  if (a === "bad") return denied(tr("relay.notRegularFile"));
  const bin = path.join(dir, ".trash");
  try {
    const st = await lstat(bin);
    if (st.isSymbolicLink() || !st.isDirectory()) return denied(tr("relay.memoTrashNotReal"));
  } catch (e) {
    if (code(e) !== "ENOENT") throw e;
    await mkdir(bin);
  }
  await rename(from, path.join(bin, `${name.slice(0, -3)} ${stamp(now)}.md`));
  return { ok: true, status: "ok" };
}

/** core 의 memo 명령 하나 → 답 */
export async function answerMemo(m: MemoCommand, log: (s: string) => void = () => {}): Promise<MemoReply> {
  const reply = (o: Out): MemoReply => ({ t: "memo.result", cmdId: m.cmdId, ...o });
  try {
    const r = await memoRoot(m.cwd);
    if (!r.ok) return reply("error" in r ? r : denied(r.reason));
    const needName = m.op !== "list";
    if (needName && (!m.name || !memoNameOk(m.name))) return reply(denied(tr("relay.memoBadName")));
    if (m.op === "rename" && (!m.to || !memoNameOk(m.to))) return reply(denied(tr("relay.memoBadNewName")));
    if (m.op === "write") {
      if (typeof m.text !== "string" || m.base === undefined) return reply(denied(tr("relay.memoNoText")));
      const out = await write(r.root, m.name!, m.text, m.base);
      log(`메모 ${m.base === null ? "만들기" : "저장"}(${Buffer.byteLength(m.text)}바이트): ${out.status ?? out.error}`);
      return reply(out);
    }
    const d = await memoDir(r.root, false);
    if (!d.ok) return reply("error" in d ? d : denied(d.reason));
    if (m.op === "list") return reply(await list(d.dir));
    if (m.op === "read") return reply(await read(d.dir, m.name!));
    if (m.op === "rename") {
      const out = await renameMemo(d.dir, m.name!, m.to!);
      log(`메모 이름 바꾸기: ${out.status}`);
      return reply(out);
    }
    const out = await trash(d.dir, m.name!);
    log(`메모 휴지통으로: ${out.status}`);
    return reply(out);
  } catch (e) {
    const msg = (e instanceof Error ? e.message : String(e)).slice(0, 200);
    log(`메모 ${m.op} 실패: ${msg}`);
    return reply({ ok: false, error: tr("relay.memoFailed", { error: msg }) });
  }
}
