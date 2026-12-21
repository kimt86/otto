// 대화 안 문서(O-77) — OTTO 가 답 아래에 띄우는 화면 한 장. data/otto-docs/<id>/ 에 파일로 둔다(DB 표 없음).
//   meta.json  { id, title, createdAt, updatedAt, versions: [{ n, at, note, bytes }] }
//   v<n>.html  그 판의 HTML(모델이 쓴 그대로)   state.json  사용자가 문서 안에서 고른 것(작은 JSON)
// 판은 고치지 않고 쌓는다. 되돌리기는 옛 판을 새 판으로 베낀다 — 되돌린 것도 되돌릴 수 있다.
// 읽고 쓰는 곳은 이 폴더 아래뿐: id 는 정규식, 링크 거절, 실제 경로 확인.
import { randomBytes } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { oneLine } from "./tabs.ts";

export const DOC_ID_RE = /^[a-z0-9]{10}$/;
export const DOC_HTML_MAX = 300_000;
export const DOC_TITLE_MAX = 80;
export const DOC_NOTE_MAX = 120;
export const DOC_STATE_MAX = 8_000;
/** 남기는 판 수(넘으면 가장 옛 판의 파일부터 지운다) */
export const DOC_VERSIONS_MAX = 30;
export const DOCS_DIR = "otto-docs";

export interface DocVersion {
  n: number;
  at: string;
  note: string | null;
  bytes: number;
}
export interface Doc {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  versions: DocVersion[];
}

export type DocErrorCode = "not_found" | "too_big" | "bad_state" | "empty" | "frame";
export class DocError extends Error {
  readonly code: DocErrorCode;
  constructor(code: DocErrorCode) {
    super(code);
    this.code = code;
  }
}

const bytes = (s: string) => Buffer.byteLength(s, "utf8");
const latest = (d: Doc) => d.versions.at(-1)!.n;

export class DocStore {
  readonly dir: string;
  private readonly now: () => number;

  constructor(dir: string, now: () => number = Date.now) {
    this.dir = dir;
    this.now = now;
  }

  private iso(): string {
    return new Date(this.now()).toISOString();
  }

  /** 문서 폴더 안 파일의 안전한 경로. 폴더·파일이 링크거나 밖을 가리키면 null */
  private safe(id: string, name: string): string | null {
    if (!DOC_ID_RE.test(id)) return null;
    const folder = path.join(this.dir, id);
    try {
      if (lstatSync(folder).isSymbolicLink()) return null;
      if (realpathSync(folder) !== path.join(realpathSync(this.dir), id)) return null;
      const p = path.join(folder, name);
      if (existsSync(p) && !lstatSync(p).isFile()) return null;
      return p;
    } catch {
      return null;
    }
  }

  /** 다 쓴 뒤 이름을 바꿔 넣는다(반쯤 쓴 파일이 보이지 않게) */
  private put(id: string, name: string, body: string): void {
    const p = this.safe(id, name);
    if (!p) throw new DocError("not_found");
    const tmp = `${p}.${randomBytes(4).toString("hex")}.tmp`;
    writeFileSync(tmp, body, { mode: 0o600 });
    renameSync(tmp, p);
  }

  private text(id: string, name: string): string | null {
    const p = this.safe(id, name);
    try {
      return p ? readFileSync(p, "utf8") : null;
    } catch {
      return null;
    }
  }

  get(id: string): Doc | null {
    try {
      const d = JSON.parse(this.text(id, "meta.json") ?? "null") as Doc | null;
      return d && d.id === id && typeof d.title === "string" && Array.isArray(d.versions) && d.versions.length ? d : null;
    } catch {
      return null;
    }
  }

  /** 최근에 고친 것부터 */
  list(limit = 50): Doc[] {
    if (!existsSync(this.dir)) return [];
    return readdirSync(this.dir)
      .flatMap((id) => (DOC_ID_RE.test(id) ? (this.get(id) ?? []) : []))
      .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0))
      .slice(0, limit);
  }

  private check(html: string): void {
    if (!html.trim()) throw new DocError("empty");
    if (bytes(html) > DOC_HTML_MAX) throw new DocError("too_big");
    // 안쪽 창틀은 받지 않는다 — 그 안에서는 문서에 건 막음(doc-frame.ts)을 벗어난 코드가 돌 수 있다
    if (/<iframe/i.test(html)) throw new DocError("frame");
  }

  create(title: string, html: string): Doc {
    this.check(html);
    const name = oneLine(title, DOC_TITLE_MAX);
    if (!name) throw new DocError("empty");
    const id = Array.from(randomBytes(10), (b) => (b % 36).toString(36)).join("");
    mkdirSync(path.join(this.dir, id), { recursive: true, mode: 0o700 });
    const at = this.iso();
    const d: Doc = { id, title: name, createdAt: at, updatedAt: at, versions: [{ n: 1, at, note: null, bytes: bytes(html) }] };
    this.put(id, "v1.html", html);
    this.put(id, "meta.json", JSON.stringify(d, null, 2));
    return d;
  }

  update(id: string, o: { html: string; title?: string | undefined; note?: string | null | undefined }): Doc {
    const d = this.get(id);
    if (!d) throw new DocError("not_found");
    this.check(o.html);
    const n = latest(d) + 1;
    const at = this.iso();
    this.put(id, `v${n}.html`, o.html);
    const versions = [...d.versions, { n, at, note: o.note ? oneLine(o.note, DOC_NOTE_MAX) || null : null, bytes: bytes(o.html) }];
    const drop = versions.slice(0, Math.max(0, versions.length - DOC_VERSIONS_MAX));
    const next: Doc = { ...d, title: (o.title && oneLine(o.title, DOC_TITLE_MAX)) || d.title, updatedAt: at, versions: versions.slice(drop.length) };
    this.put(id, "meta.json", JSON.stringify(next, null, 2));
    for (const v of drop) {
      const p = this.safe(id, `v${v.n}.html`);
      if (p) rmSync(p, { force: true });
    }
    return next;
  }

  /** 옛 판을 새 판으로 베낀다 */
  restore(id: string, n: number, note: string): Doc {
    const html = this.html(id, n);
    if (html === null) throw new DocError("not_found");
    return this.update(id, { html, note });
  }

  /** 그 판의 HTML. n 이 없으면 마지막 판 */
  html(id: string, n?: number): string | null {
    const d = this.get(id);
    const v = d?.versions.find((x) => x.n === (n ?? latest(d)));
    return v ? this.text(id, `v${v.n}.html`) : null;
  }

  state(id: string): unknown {
    try {
      return JSON.parse(this.text(id, "state.json") ?? "null");
    } catch {
      return null;
    }
  }

  setState(id: string, state: unknown): void {
    if (!this.get(id)) throw new DocError("not_found");
    if (typeof state !== "object" || state === null || Array.isArray(state)) throw new DocError("bad_state");
    const s = JSON.stringify(state);
    if (bytes(s) > DOC_STATE_MAX) throw new DocError("bad_state");
    this.put(id, "state.json", s);
  }
}
