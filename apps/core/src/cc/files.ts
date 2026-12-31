// 파일 탭의 Hub 몫(O-24, 명세 docs/ref/teo-files-tab.md 2·4·5·6절): 경로 모양 검사 → relay(files 명령) → 모양 다시 검사 → 감사·스트리밍.
// 세션 폴더는 core 가 아는 cwd(웹 값 아님). relay 는 같은 모양 검사와 실제 경로 검사를 한 번 더 한다(두 곳 검사 — 10절).
// 비밀 이름 파일(isSecretFile): 사람이 파일 탭에서 직접 열면 열리되 응답은 no-store, 감사 files.secret.read(경로만). 자동 흐름(열쇠 보기·대화 글 경로)에서는 막는다.
// 스크래치 파일(O-50): Claude Code 스크래치 폴더(/tmp/claude-<uid>/)의 절대 경로는 file()·open({ scratch: true })(원본 길)에서만 받는다 — 읽기만.
//   모양(scratchPathShape)·비밀 이름(사람이 열어도 막음)을 여기서 보고 relay(scratch.read·scratch.raw, caps files.scratch)가 uid·실제 경로를 다시 본다.
//   자동 흐름(열쇠 보기)·바로 보기·편집·목록·찾기·경로 풀기에는 스크래치가 없다. 감사 files.scratch.read(경로만 — 같은 경로·길은 10분에 한 줄).
// 홈 폴더(O-97): `~/…` 는 list()·file()·open({ scratch: true })에서만 받는다 — 읽기만. 막는 이름(homeBlocked)을 여기서 보고 relay 가 실제 경로로 다시 본다.
//   감사 files.home.read(경로만 — 스크래치와 같은 간격). 폴더 목록은 남기지 않는다.
// HTML 글자 편집: 글 조각 표(html-text.ts — relay 와 같은 함수)로 받은 old 를 맞춰 보고 소스 범위 편집으로 바꿔 relay 에 보낸다. 저장되면 감사 file.edited(경로·바뀐 곳 수·크기만).
import { createHash } from "node:crypto";
import {
  EDIT_FILE_MAX,
  FILES_STREAM_CHUNK,
  FilesResultOf,
  dirShape,
  homeBlocked,
  homePathShape,
  isHomePath,
  inGitDir,
  isHtmlPath,
  isSecretFile,
  queryShape,
  rawMaxOf,
  relPathShape,
  scratchPathShape,
  scratchSecret,
  type FilesOp,
  type FilesResult,
} from "@otto/shared";
import { editsToSource, htmlPieces, isUtf8Text, type EditOne, type HtmlPiece } from "@otto/shared/html-text";
import type { Repo } from "../db/repo.ts";
import type { RelayHub } from "./hub.ts";
import type { CcService } from "./service.ts";
import { t } from "../i18n.ts";
import { ViewTokens } from "./view-token.ts";

/** 실패(웹 상태 코드로 바꾸는 것은 api/files.ts) */
export type FilesFail =
  | { fail: "bad"; message: string }
  | { fail: "forbidden"; message: string }
  | { fail: "missing"; message: string }
  | { fail: "session"; message: string }
  | { fail: "offline"; message: string }
  | { fail: "old"; message: string }
  | { fail: "too-large"; message: string; size: number }
  | { fail: "type"; message: string }
  | { fail: "changed"; message: string; sha256: string }
  | { fail: "error"; message: string };
type Ok<T> = { ok: true; v: T };
type Out<T> = Ok<T> | ({ ok: false } & FilesFail);
const fail = (f: FilesFail): { ok: false } & FilesFail => ({ ok: false, ...f });

/** 같은 스크래치 경로·길의 감사를 다시 남기지 않는 시간(답 글 그림이 화면을 다시 그릴 때마다 한 줄씩 쌓이지 않게) */
export const SCRATCH_AUDIT_QUIET_MS = 10 * 60_000;
const SCRATCH_AUDIT_KEEP = 500;

export const tooLargeMessage = () => t("coreWork.ccFilesTooLarge");
const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

export class FilesService {
  readonly tokens: ViewTokens;
  private readonly o: { cc: Pick<CcService, "docsCwd">; hub: Pick<RelayHub, "files" | "isConnected">; repo: Pick<Repo, "audit">; tokens?: ViewTokens };
  constructor(o: { cc: Pick<CcService, "docsCwd">; hub: Pick<RelayHub, "files" | "isConnected">; repo: Pick<Repo, "audit">; tokens?: ViewTokens }) {
    this.o = o;
    this.tokens = o.tokens ?? new ViewTokens();
  }

  /** 세션 → 폴더. 모르는·끝난 세션은 session, 폴더 모름·relay 끊김은 offline */
  private cwd(host: string, sessionId: string): Out<string> {
    const c = this.o.cc.docsCwd(host, sessionId);
    if (!c.ok) return "notFound" in c ? fail({ fail: "session", message: t("coreWork.ccSessionNotFound") }) : fail({ fail: "offline", message: c.error });
    if (!this.o.hub.isConnected(host)) return fail({ fail: "offline", message: t("coreWork.ccDeviceOffline") });
    return { ok: true, v: c.cwd };
  }

  /** 보기 열쇠를 줄 세션인가(모르는·끝난 세션이 아님) */
  sessionKnown(host: string, sessionId: string): boolean {
    return this.o.cc.docsCwd(host, sessionId).ok;
  }

  /** relay 에 묻고 op 마다 모양을 다시 검사 */
  private async ask<K extends FilesOp["op"]>(host: string, cwd: string, op: Extract<FilesOp, { op: K }>): Promise<Out<FilesResult<K>>> {
    const r = await this.o.hub.files(host, cwd, op);
    if (!r.ok) {
      if (r.oldRelay) return fail({ fail: "old", message: r.error });
      if (!this.o.hub.isConnected(host)) return fail({ fail: "offline", message: t("coreWork.ccDeviceOffline") });
      return fail({ fail: "error", message: r.error });
    }
    const p = (FilesResultOf[op.op] as unknown as { safeParse(x: unknown): { success: boolean; data?: unknown } }).safeParse(r.r);
    if (!p.success) return fail({ fail: "error", message: t("coreWork.ccDeviceBadReply") });
    return { ok: true, v: p.data as FilesResult<K> };
  }

  private readonly scratchSeen = new Map<string, number>();
  /** 스크래치 읽기 감사(경로만, 내용은 남기지 않는다) */
  private scratchRead(host: string, sessionId: string, path: string, via: "file" | "raw" | "download"): void {
    const action = isHomePath(path) ? "files.home.read" : "files.scratch.read";
    const k = `${host}/${sessionId}\n${via}\n${path}`;
    const now = Date.now();
    const at = this.scratchSeen.get(k);
    if (at !== undefined && now - at < SCRATCH_AUDIT_QUIET_MS) return;
    this.scratchSeen.delete(k);
    this.scratchSeen.set(k, now);
    while (this.scratchSeen.size > SCRATCH_AUDIT_KEEP) this.scratchSeen.delete(this.scratchSeen.keys().next().value!);
    this.o.repo.audit("me", action, `${host}/${sessionId}`, { path, via });
  }

  /** 스크래치 경로 검사(모양·비밀 이름). 스크래치 꼴이 아니면 null */
  private scratchShape(path: string): FilesFail | null {
    const shape = scratchPathShape(path);
    if (!shape.ok) return { fail: "bad", message: shape.reason };
    if (scratchSecret(shape.parts)) return { fail: "forbidden", message: t("coreWork.ccScratchSecret") };
    return null;
  }

  /** 홈 경로 검사(모양·막는 이름, O-97) */
  private homeShape(path: string): FilesFail | null {
    const shape = homePathShape(path);
    if (!shape.ok) return { fail: "bad", message: shape.reason };
    const b = homeBlocked(shape.parts);
    if (!b) return null;
    return { fail: "forbidden", message: b === "git" ? t("coreWork.ccNoGitDir") : b === "secret" ? t("coreWork.ccHomeSecret") : t("coreWork.ccHomeHidden") };
  }

  private secretRead(host: string, sessionId: string, path: string, via: string): void {
    // 경로만 남기고 내용은 남기지 않는다
    this.o.repo.audit("me", "files.secret.read", `${host}/${sessionId}`, { path, via });
  }

  async list(host: string, sessionId: string, dir: string, fresh: boolean) {
    const home = isHomePath(dir);
    if (home) {
      const bad = this.homeShape(dir);
      if (bad) return fail(bad);
    } else {
      const shape = dirShape(dir);
      if (!shape.ok) return fail({ fail: "bad", message: shape.reason });
      if (inGitDir(shape.parts)) return fail({ fail: "forbidden", message: t("coreWork.ccNoGitDir") });
    }
    const c = this.cwd(host, sessionId);
    if (!c.ok) return c;
    const r = await this.ask<"list" | "home.list">(host, c.v, home ? { op: "home.list", dir } : { op: "list", dir, ...(fresh ? { fresh: true } : {}) });
    if (!r.ok) return r;
    if (r.v.status === "missing") return fail({ fail: "missing", message: t("coreWork.ccFolderMissing") });
    if (r.v.status === "denied") return fail({ fail: "forbidden", message: r.v.reason });
    return { ok: true as const, v: r.v.list };
  }

  async find(host: string, sessionId: string, q: string) {
    const shape = queryShape(q);
    if (!shape.ok) return fail({ fail: "bad", message: shape.reason });
    const c = this.cwd(host, sessionId);
    if (!c.ok) return c;
    const r = await this.ask(host, c.v, { op: "find", q });
    if (!r.ok) return r;
    if (r.v.status === "denied") return fail({ fail: "forbidden", message: r.v.reason });
    const { status: _s, ...v } = r.v;
    return { ok: true as const, v };
  }

  /** 상대 경로 검사(파일) */
  private fileShape(path: string): FilesFail | null {
    const shape = relPathShape(path);
    if (!shape.ok) return { fail: "bad", message: shape.reason };
    if (inGitDir(shape.parts)) return { fail: "forbidden", message: t("coreWork.ccNoGitDir") };
    return null;
  }

  async file(host: string, sessionId: string, path: string) {
    if (path.startsWith("/") || isHomePath(path)) return this.outsideFile(host, sessionId, path);
    const bad = this.fileShape(path);
    if (bad) return fail(bad);
    const c = this.cwd(host, sessionId);
    if (!c.ok) return c;
    const r = await this.ask(host, c.v, { op: "read", path });
    if (!r.ok) return r;
    if (r.v.status === "missing") return fail({ fail: "missing", message: t("coreWork.ccFileMissing") });
    if (r.v.status === "denied") return fail({ fail: "forbidden", message: r.v.reason });
    const secret = isSecretFile(path);
    if (secret) this.secretRead(host, sessionId, path, "file");
    return { ok: true as const, v: { path, text: r.v.text, size: r.v.size, mtime: r.v.mtime, truncated: r.v.truncated }, secret };
  }

  /** 세션 폴더 밖 글 읽기: 스크래치(O-50)·홈(O-97) */
  private async outsideFile(host: string, sessionId: string, path: string) {
    const home = isHomePath(path);
    const bad = home ? this.homeShape(path) : this.scratchShape(path);
    if (bad) return fail(bad);
    const c = this.cwd(host, sessionId);
    if (!c.ok) return c;
    const r = await this.ask<"scratch.read" | "home.read">(host, c.v, { op: home ? "home.read" : "scratch.read", path });
    if (!r.ok) return r;
    if (r.v.status === "missing") return fail({ fail: "missing", message: home ? t("coreWork.ccFileMissing") : t("coreWork.ccScratchMissing") });
    if (r.v.status === "denied") return fail({ fail: "forbidden", message: r.v.reason });
    this.scratchRead(host, sessionId, path, "file");
    return { ok: true as const, v: { path, text: r.v.text, size: r.v.size, mtime: r.v.mtime, truncated: r.v.truncated }, secret: false };
  }

  /**
   * 원본 바이트 조각을 차례로 받는다(start 부터 end 까지, end 포함). 첫 조각을 받은 뒤에 크기·시각을 알려 주고, 나머지는 pull 로.
   * auto: 자동 흐름(열쇠 보기) — relay 가 비밀 이름·git 밖 파일을 막는다. 크기·시각이 조각 사이에 바뀌면 끊는다.
   * end: 여기까지만 받는다(end 포함). 받는 쪽이 천천히 읽으면 다음 조각도 그만큼 늦게 묻는다 — 통째로 쌓지 않는다.
   * fromCwd: 경로가 세션 폴더 기준(O-121). at 은 relay 가 푼 레포 기준 경로.
   * scratch: 원본 길(files/raw)만 — 스크래치 절대 경로(O-50)를 받는다. auto 와 함께는 받지 않는다. 감사는 부르는 쪽(noteScratch).
   */
  async open(host: string, sessionId: string, path: string, o: { auto?: boolean; start?: number; end?: number; max?: number; scratch?: boolean; fromCwd?: boolean } = {}) {
    const scratch = !!o.scratch && !o.auto && path.startsWith("/");
    const home = !!o.scratch && !o.auto && isHomePath(path);
    const bad = home ? this.homeShape(path) : scratch ? this.scratchShape(path) : this.fileShape(path);
    if (bad) return fail(bad);
    if (o.auto && isSecretFile(path)) return fail({ fail: "forbidden", message: t("coreWork.ccSecretAuto") });
    const c = this.cwd(host, sessionId);
    if (!c.ok) return c;
    const cwd = c.v;
    const start = o.start ?? 0;
    type RawK = "raw" | "scratch.raw" | "home.raw";
    const rawOp = (offset: number): Extract<FilesOp, { op: RawK }> => {
      const len = Math.max(1, Math.min(FILES_STREAM_CHUNK, (o.end ?? Infinity) - offset + 1));
      return home
        ? { op: "home.raw", path, offset, len }
        : scratch
          ? { op: "scratch.raw", path, offset, len }
          : { op: "raw", path, offset, len, ...(o.auto ? { auto: true } : {}), ...(o.fromCwd ? { from: "cwd" as const } : {}) };
    };
    const first = await this.ask<RawK>(host, cwd, rawOp(start));
    if (!first.ok) return first;
    const f = first.v;
    if (f.status === "missing") return fail({ fail: "missing", message: t("coreWork.ccFileGone") });
    if (f.status === "denied") return fail({ fail: "forbidden", message: f.reason });
    if (f.status === "too-large" || f.size > (o.max ?? rawMaxOf(path))) return fail({ fail: "too-large", message: tooLargeMessage(), size: f.size });
    const { size, mtime } = f;
    const firstChunk = Buffer.from(f.chunk, "base64");
    const firstDone = f.done;
    const ask = this.ask.bind(this);
    /** start 부터 끝까지 조각을 내는 반복자 */
    async function* chunks(): AsyncGenerator<Buffer> {
      yield firstChunk;
      let at = start + firstChunk.length;
      let done = firstDone;
      while (!done && !(o.end !== undefined && at > o.end)) {
        const r = await ask<RawK>(host, cwd, rawOp(at));
        // i18n-ignore — 스트림 도중 끊김(운영 기록 — 응답 머리는 이미 나갔다)
        if (!r.ok || r.v.status !== "ok") throw new Error("다음 조각을 받지 못함");
        // i18n-ignore — 위와 같음
        if (r.v.size !== size || r.v.mtime !== mtime) throw new Error("받는 도중 파일이 바뀜");
        const b = Buffer.from(r.v.chunk, "base64");
        // i18n-ignore — 위와 같음
        if (b.length === 0 && !r.v.done) throw new Error("조각이 맞지 않음");
        at += b.length;
        done = r.v.done;
        yield b;
      }
      // i18n-ignore — 위와 같음
      if (done && at !== size) throw new Error("크기가 맞지 않음");
    }
    const secret = !scratch && !home && isSecretFile(path);
    const at = "path" in f && typeof f.path === "string" ? f.path : null;
    return { ok: true as const, v: { size, mtime, chunks, secret, scratch: scratch || home, at } };
  }

  /** 파일 전체(편집용 — 5MB 까지) */
  private async whole(host: string, sessionId: string, path: string): Promise<Out<{ bytes: Buffer; size: number }>> {
    const r = await this.open(host, sessionId, path, { max: EDIT_FILE_MAX });
    if (!r.ok) return r.fail === "too-large" ? fail({ fail: "too-large", message: t("coreWork.ccHtmlTooLarge"), size: r.size }) : r;
    const parts: Buffer[] = [];
    for await (const b of r.v.chunks()) parts.push(b);
    return { ok: true, v: { bytes: Buffer.concat(parts), size: r.v.size } };
  }

  /** 글 조각 표(6.4 — 1) */
  async editMap(host: string, sessionId: string, path: string): Promise<Out<{ path: string; sha256: string; size: number; pieces: HtmlPiece[] }>> {
    const bad = this.fileShape(path);
    if (bad) return fail(bad);
    if (!isHtmlPath(path)) return fail({ fail: "type", message: t("coreWork.ccHtmlOnly") });
    if (isSecretFile(path)) return fail({ fail: "forbidden", message: t("coreWork.ccSecretNoEdit") });
    const w = await this.whole(host, sessionId, path);
    if (!w.ok) return w;
    const src = isUtf8Text(w.v.bytes);
    if (src === null) return fail({ fail: "bad", message: t("coreWork.ccNotUtf8") });
    return { ok: true, v: { path, sha256: sha256(w.v.bytes), size: w.v.size, pieces: htmlPieces(src) } };
  }

  /** HTML 글자 저장(6.4 — 7~9) */
  async edit(host: string, sessionId: string, path: string, baseSha256: string, edits: EditOne[]): Promise<Out<{ ok: true; sha256: string; size: number; before: number } | { unchanged: true }>> {
    const bad = this.fileShape(path);
    if (bad) return fail(bad);
    if (!isHtmlPath(path)) return fail({ fail: "type", message: t("coreWork.ccHtmlOnly") });
    if (isSecretFile(path)) return fail({ fail: "forbidden", message: t("coreWork.ccSecretNoEdit") });
    const w = await this.whole(host, sessionId, path);
    if (!w.ok) return w;
    const now = sha256(w.v.bytes);
    if (now !== baseSha256) return fail({ fail: "changed", message: t("coreWork.ccFileChanged"), sha256: now });
    const src = isUtf8Text(w.v.bytes);
    if (src === null) return fail({ fail: "bad", message: t("coreWork.ccNotUtf8") });
    const conv = editsToSource(src, htmlPieces(src), edits);
    if (!conv.ok) return fail({ fail: "bad", message: conv.reason });
    if (conv.changed === 0 || conv.sourceEdits.length === 0) return { ok: true, v: { unchanged: true } };
    const c = this.cwd(host, sessionId);
    if (!c.ok) return c;
    const r = await this.ask(host, c.v, { op: "edit", path, baseSha256, edits: conv.sourceEdits });
    if (!r.ok) return r;
    const v = r.v;
    if (v.status === "changed") return fail({ fail: "changed", message: t("coreWork.ccFileChanged"), sha256: v.sha256 });
    if (v.status === "missing") return fail({ fail: "missing", message: t("coreWork.ccFileMissing") });
    if (v.status === "denied") return fail({ fail: "forbidden", message: v.reason });
    if (v.status === "too-large") return fail({ fail: "too-large", message: t("coreWork.ccHtmlTooLarge"), size: v.size });
    // 장비·경로·바뀐 곳 수·크기만(글 내용은 남기지 않는다)
    this.o.repo.audit("me", "file.edited", `${host}/${sessionId}`, { host, path, edits: conv.changed, size: v.size, before: v.before });
    return { ok: true, v: { ok: true, sha256: v.sha256, size: v.size, before: v.before } };
  }

  /** 대화 글 경로 후보 → 레포 파일(자동 흐름 규칙 — relay 가 비밀 이름·git 밖을 뺀다) */
  async resolve(host: string, sessionId: string, paths: string[]) {
    const c = this.cwd(host, sessionId);
    if (!c.ok) return c;
    const r = await this.ask(host, c.v, { op: "resolve", paths });
    if (!r.ok) return r;
    return { ok: true as const, v: { files: r.v.files.filter((f) => !isSecretFile(f.path)) } };
  }

  /** 스크래치 원본을 받았을 때(감사만 — 경로만) */
  noteScratch(host: string, sessionId: string, path: string, via: "raw" | "download"): void {
    this.scratchRead(host, sessionId, path, via);
  }

  /** 비밀 파일 원본·보기를 사람이 열었을 때(감사만) */
  noteSecret(host: string, sessionId: string, path: string, via: "raw" | "download" | "view"): void {
    this.secretRead(host, sessionId, path, via);
  }
}
