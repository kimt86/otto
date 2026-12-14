// 사진 저장소(U24, docs/decisions.md O-16 — 사진은 맥 data/): 파일은 <dataDir>/photos/YYYY/MM/<sha256>.<ext>, 메타는 rec_photos.
// - 같은 바이트(sha256)는 파일 하나·줄 하나. 두 번째 올리기는 있는 줄을 돌려준다(created:false).
// - 형식은 바이트 머리로 가린다(jpg·png·gif·webp·heic). 올린 이름·MIME 은 믿지 않는다.
// - YYYY/MM 은 찍은 날(taken_at, 없으면 올린 날 — 한국 시각). 한 번 놓인 자리는 찍은 날을 고쳐도 옮기지 않는다(경로가 바뀌면 바깥 링크가 깨짐).
// - 기록에 붙이기: record_kind(기록 앱 이름 — 레지스트리에 표가 있는 앱)·record_id(그 앱의 줄 id). 사진 하나는 기록 하나에.
// - 파일 읽기는 resolveFile 한 곳으로만: 경로 조각마다 모양 검사(정규식) + 실제 경로가 photos 폴더 안인지(심볼릭 링크 포함) 확인.
// - 감사 로그 photos.added·updated·deleted(해시 앞 12자·크기·붙은 기록 — 캡션 글은 남기지 않음), 이벤트 photos.changed.
import { ownerTimeZone } from "@otto/shared/tz";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Repo } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";
import { t } from "../i18n.ts";
import { normExtId } from "../records/store.ts";

export const PHOTO_EXTS = ["jpg", "png", "gif", "webp", "heic"] as const;
export type PhotoExt = (typeof PHOTO_EXTS)[number];
export const PHOTO_MIME: Record<PhotoExt, string> = { jpg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", heic: "image/heic" };
/** 한 장 상한(아이폰 HEIC·원본 JPEG 이 넉넉히 들어가는 크기) */
export const PHOTO_MAX_BYTES = 50 * 1024 * 1024;

/** 상대 경로 조각 모양: YYYY / MM / <sha256>.<ext> */
const YEAR_RE = /^\d{4}$/;
const MONTH_RE = /^(0[1-9]|1[0-2])$/;
const NAME_RE = /^[0-9a-f]{64}\.(jpg|png|gif|webp|heic)$/;

export interface Photo {
  id: number;
  /** photos 폴더 아래 상대 경로(YYYY/MM/<sha256>.<ext>) */
  path: string;
  sha256: string;
  ext: PhotoExt;
  mime: string;
  bytes: number;
  takenAt: string | null;
  width: number | null;
  height: number | null;
  caption: string;
  recordKind: string | null;
  recordId: number | null;
  sourceLineId: number | null;
  extId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PhotoInput {
  bytes: Uint8Array;
  takenAt?: unknown;
  width?: unknown;
  height?: unknown;
  caption?: unknown;
  recordKind?: unknown;
  recordId?: unknown;
}

export class PhotoError extends Error {
  readonly code: "invalid" | "not_found" | "bad_path" | "unsupported" | "too_large";
  constructor(code: PhotoError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

/** 붙일 기록이 있는지 보는 함수(기록 모듈이 준다). 앱이 없으면 "unknown_app", 줄이 없으면 "not_found" */
export type RecordLookup = (kind: string, id: number) => "ok" | "unknown_app" | "not_found";

type Row = Record<string, unknown>;
const now = () => new Date().toISOString();
const TAKEN_RE = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])([T ]([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d{1,3})?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

/** 바이트 머리 → 형식. 모르면 null */
export function sniffPhoto(b: Uint8Array): PhotoExt | null {
  const at = (i: number, s: string) => [...s].every((ch, k) => b[i + k] === ch.charCodeAt(0));
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.length >= 8 && b[0] === 0x89 && at(1, "PNG\r\n\x1a\n")) return "png";
  if (b.length >= 6 && (at(0, "GIF87a") || at(0, "GIF89a"))) return "gif";
  if (b.length >= 12 && at(0, "RIFF") && at(8, "WEBP")) return "webp";
  if (b.length >= 12 && at(4, "ftyp") && ["heic", "heix", "hevc", "heim", "heis", "mif1", "msf1"].some((brand) => at(8, brand))) return "heic";
  return null;
}

/** 바이트 머리에서 가로·세로(png·gif·jpg 만 — 나머지는 null) */
export function photoSize(b: Uint8Array, ext: PhotoExt): { width: number; height: number } | null {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  try {
    if (ext === "png" && b.length >= 24) return { width: dv.getUint32(16), height: dv.getUint32(20) };
    if (ext === "gif" && b.length >= 10) return { width: dv.getUint16(6, true), height: dv.getUint16(8, true) };
    if (ext === "jpg") {
      let i = 2;
      while (i + 9 < b.length) {
        if (b[i] !== 0xff) return null;
        const marker = b[i + 1]!;
        if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
          i += 2;
          continue;
        }
        const len = dv.getUint16(i + 2);
        // SOF0~SOF15(C4 DHT·C8 JPG·CC DAC 제외)
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { width: dv.getUint16(i + 7), height: dv.getUint16(i + 5) };
        i += 2 + len;
      }
    }
  } catch {
    return null;
  }
  return null;
}

/** 한국 시각 YYYY·MM */
function kstYearMonth(d: Date): [string, string] {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: ownerTimeZone(), year: "numeric", month: "2-digit" }).formatToParts(d);
  return [p.find((x) => x.type === "year")!.value, p.find((x) => x.type === "month")!.value];
}

function optInt(v: unknown, label: string): number | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0 || n > 100_000) throw new PhotoError("invalid", t("coreWork.recordsPhotoErrPosInt", { label }));
  return n;
}

function optTaken(v: unknown): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  const s = String(v).trim();
  if (!TAKEN_RE.test(s)) throw new PhotoError("invalid", t("coreWork.recordsPhotoErrTaken"));
  return s;
}

export class PhotoStore {
  private readonly repo: Repo;
  private readonly bus: EventBus | undefined;
  private readonly lookup: RecordLookup | undefined;
  /** <dataDir>/photos */
  readonly root: string;

  constructor(o: { repo: Repo; dataDir: string; bus?: EventBus; lookup?: RecordLookup }) {
    this.repo = o.repo;
    this.bus = o.bus;
    this.lookup = o.lookup;
    this.root = path.resolve(o.dataDir, "photos");
  }

  private get db() {
    return this.repo.db;
  }

  private decode(r: Row): Photo {
    const ext = r.ext as PhotoExt;
    return {
      id: r.id as number,
      path: r.path as string,
      sha256: r.sha256 as string,
      ext,
      mime: PHOTO_MIME[ext],
      bytes: r.bytes as number,
      takenAt: (r.taken_at as string | null) ?? null,
      width: (r.width as number | null) ?? null,
      height: (r.height as number | null) ?? null,
      caption: r.caption as string,
      recordKind: (r.record_kind as string | null) ?? null,
      recordId: (r.record_id as number | null) ?? null,
      sourceLineId: (r.source_line_id as number | null) ?? null,
      extId: (r.ext_id as string | null) ?? null,
      createdAt: r.created_at as string,
      updatedAt: r.updated_at as string,
    };
  }

  get(id: number): Photo | undefined {
    const r = this.db.prepare("SELECT * FROM rec_photos WHERE id = ?").get(id) as Row | undefined;
    return r ? this.decode(r) : undefined;
  }

  getBySha(sha: string): Photo | undefined {
    const r = this.db.prepare("SELECT * FROM rec_photos WHERE sha256 = ?").get(sha) as Row | undefined;
    return r ? this.decode(r) : undefined;
  }

  getByExtId(extId: unknown): Photo | undefined {
    const e = normExtId(extId);
    if (!e) return undefined;
    const r = this.db.prepare("SELECT * FROM rec_photos WHERE ext_id = ?").get(e) as Row | undefined;
    return r ? this.decode(r) : undefined;
  }

  /** 목록(찍은 때 → 올린 때 최근 순). recordKind·recordId 로 그 기록에 붙은 것만 */
  list(q: { recordKind?: string; recordId?: number; limit?: number; offset?: number } = {}): Photo[] {
    const where: string[] = [];
    const vals: (string | number)[] = [];
    if (q.recordKind) {
      where.push("record_kind = ?");
      vals.push(q.recordKind);
    }
    if (q.recordId !== undefined) {
      where.push("record_id = ?");
      vals.push(q.recordId);
    }
    const sql = `SELECT * FROM rec_photos ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY COALESCE(taken_at, created_at) DESC, id DESC LIMIT ? OFFSET ?`;
    return (this.db.prepare(sql).all(...vals, Math.min(q.limit ?? 200, 1000), q.offset ?? 0) as Row[]).map((r) => this.decode(r));
  }

  private attachCheck(kind: unknown, id: unknown): { kind: string; id: number } | null | undefined {
    if (kind === undefined && id === undefined) return undefined;
    if ((kind === null || kind === "") && (id === null || id === "" || id === undefined)) return null;
    const k = typeof kind === "string" ? kind.trim() : "";
    const n = Number(id);
    if (!k || !Number.isInteger(n) || n <= 0) throw new PhotoError("invalid", t("coreWork.recordsPhotoErrAttach"));
    const r = this.lookup ? this.lookup(k, n) : "ok";
    if (r === "unknown_app") throw new PhotoError("invalid", t("coreWork.recordsErrNoApp", { app: k }));
    if (r === "not_found") throw new PhotoError("invalid", t("coreWork.recordsPhotoErrNoRecord", { kind: k, n }));
    return { kind: k, id: n };
  }

  private lineCheck(v: unknown): number | null {
    if (v === undefined || v === null || v === "") return null;
    const n = Number(v);
    if (!Number.isInteger(n) || n <= 0) throw new PhotoError("invalid", t("coreWork.recordsPhotoErrSourceLine"));
    if (!this.db.prepare("SELECT 1 FROM record_lines WHERE id = ?").get(n)) throw new PhotoError("invalid", t("coreWork.recordsErrNoLine", { n }));
    return n;
  }

  /**
   * 사진 넣기. 같은 ext_id 나 같은 바이트(sha256)가 있으면 새로 쓰지 않고 그 줄을 돌려준다(created:false) —
   * 그때 붙일 기록·캡션을 줬고 그 줄이 아직 비어 있으면 채운다(이미 다른 기록에 붙은 것은 바꾸지 않음).
   */
  add(input: PhotoInput, o: { actor?: string; extId?: unknown; sourceLineId?: unknown } = {}): { photo: Photo; created: boolean } {
    const b = input.bytes;
    if (!b.length) throw new PhotoError("invalid", t("coreWork.recordsPhotoErrEmpty"));
    if (b.length > PHOTO_MAX_BYTES) throw new PhotoError("too_large", t("coreWork.recordsPhotoErrTooLarge", { mb: PHOTO_MAX_BYTES / 1024 / 1024 }));
    const ext = sniffPhoto(b);
    if (!ext) throw new PhotoError("unsupported", t("coreWork.recordsPhotoErrFormat"));
    const extId = normExtId(o.extId);
    const sha = createHash("sha256").update(b).digest("hex");
    const attach = this.attachCheck(input.recordKind, input.recordId);
    const caption = input.caption === undefined || input.caption === null ? undefined : String(input.caption).slice(0, 2000);
    const takenAt = optTaken(input.takenAt);
    const same = (extId ? this.getByExtId(extId) : undefined) ?? this.getBySha(sha);
    if (same) {
      const fill: Record<string, string | number | null> = {};
      if (attach && same.recordKind === null) Object.assign(fill, { record_kind: attach.kind, record_id: attach.id });
      if (caption && !same.caption) fill.caption = caption;
      if (extId && !same.extId && !this.getByExtId(extId)) fill.ext_id = extId;
      if (Object.keys(fill).length) {
        this.write(same.id, fill);
        this.changed(o.actor ?? "me", "updated", same.id, { fields: Object.keys(fill), ...(attach ? { record: `${attach.kind}:${attach.id}` } : {}) });
      }
      // 줄은 있는데 파일이 사라졌으면(손으로 지움 등) 다시 쓴다 — 같은 해시라 같은 바이트
      if (same.sha256 === sha && !existsSync(path.join(this.root, same.path))) this.writeFile(same.path, b);
      return { photo: this.get(same.id)!, created: false };
    }
    const size = photoSize(b, ext);
    const width = optInt(input.width, t("coreWork.recordsPhotoWidth")) ?? size?.width ?? null;
    const height = optInt(input.height, t("coreWork.recordsPhotoHeight")) ?? size?.height ?? null;
    const line = this.lineCheck(o.sourceLineId);
    const [yy, mm] = takenAt ? [takenAt.slice(0, 4), takenAt.slice(5, 7)] : kstYearMonth(new Date());
    const rel = `${yy}/${mm}/${sha}.${ext}`;
    this.writeFile(rel, b);
    const ts = now();
    const r = this.db
      .prepare(
        `INSERT INTO rec_photos (path, sha256, ext, bytes, taken_at, width, height, caption, record_kind, record_id, source_line_id, ext_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(rel, sha, ext, b.length, takenAt ?? null, width, height, caption ?? "", attach?.kind ?? null, attach?.id ?? null, line, extId, ts, ts);
    const id = Number(r.lastInsertRowid);
    this.changed(o.actor ?? "me", "added", id, { sha: sha.slice(0, 12), bytes: b.length, ext, ...(attach ? { record: `${attach.kind}:${attach.id}` } : {}), ...(extId ? { extId } : {}), ...(line ? { sourceLineId: line } : {}) });
    return { photo: this.get(id)!, created: true };
  }

  /** 고치기: 캡션·찍은 때·가로세로·붙인 기록(recordKind·recordId 를 null 로 주면 떼기). 파일 자리는 그대로 */
  update(id: number, patch: { caption?: unknown; takenAt?: unknown; width?: unknown; height?: unknown; recordKind?: unknown; recordId?: unknown }, o: { actor?: string } = {}): Photo | undefined {
    if (!this.get(id)) return undefined;
    const fill: Record<string, string | number | null> = {};
    if (patch.caption !== undefined) fill.caption = patch.caption === null ? "" : String(patch.caption).slice(0, 2000);
    const taken = optTaken(patch.takenAt);
    if (taken !== undefined) fill.taken_at = taken;
    const w = optInt(patch.width, t("coreWork.recordsPhotoWidth"));
    if (w !== undefined) fill.width = w;
    const h = optInt(patch.height, t("coreWork.recordsPhotoHeight"));
    if (h !== undefined) fill.height = h;
    const attach = this.attachCheck(patch.recordKind, patch.recordId);
    if (attach !== undefined) Object.assign(fill, { record_kind: attach?.kind ?? null, record_id: attach?.id ?? null });
    if (Object.keys(fill).length) {
      this.write(id, fill);
      this.changed(o.actor ?? "me", "updated", id, { fields: Object.keys(fill), ...(attach ? { record: `${attach.kind}:${attach.id}` } : attach === null ? { record: null } : {}) });
    }
    return this.get(id);
  }

  /** 기록에 붙이기(update 의 줄임) */
  attach(id: number, recordKind: string, recordId: number, o: { actor?: string } = {}): Photo | undefined {
    return this.update(id, { recordKind, recordId }, o);
  }

  /** 줄과 파일을 지운다 */
  delete(id: number, o: { actor?: string } = {}): boolean {
    const p = this.get(id);
    if (!p) return false;
    this.db.prepare("DELETE FROM rec_photos WHERE id = ?").run(id);
    try {
      rmSync(this.resolveFile(p.path), { force: true });
    } catch {
      // 파일이 이미 없거나 경로가 이상하면 줄만 지운다
    }
    this.changed(o.actor ?? "me", "deleted", id, { sha: p.sha256.slice(0, 12) });
    return true;
  }

  private write(id: number, fill: Record<string, string | number | null>): void {
    const cols = Object.keys(fill);
    this.db.prepare(`UPDATE rec_photos SET ${cols.map((c) => `${c} = ?`).join(", ")}, updated_at = ? WHERE id = ?`).run(...cols.map((c) => fill[c]!), now(), id);
  }

  private writeFile(rel: string, b: Uint8Array): void {
    const abs = this.resolvePath(rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    // 반쯤 쓴 파일이 그 이름으로 보이지 않게 임시 이름 → rename
    const tmp = `${abs}.${randomBytes(4).toString("hex")}.tmp`;
    writeFileSync(tmp, b);
    renameSync(tmp, abs);
  }

  private changed(actor: string, op: "added" | "updated" | "deleted", id: number, detail: Record<string, unknown>): void {
    this.repo.audit(actor, `photos.${op}`, `photo:${id}`, { id, ...detail });
    this.bus?.publish("photos.changed", { id, op });
  }

  /** 상대 경로 → 절대 경로(모양 검사만, 파일이 없어도 됨). 틀리면 PhotoError bad_path */
  resolvePath(rel: string): string {
    if (typeof rel !== "string" || rel.length > 100 || rel.includes("\0") || rel.includes("\\")) throw new PhotoError("bad_path", t("coreWork.recordsPhotoErrBadPath"));
    const parts = rel.split("/");
    if (parts.length !== 3 || !YEAR_RE.test(parts[0]!) || !MONTH_RE.test(parts[1]!) || !NAME_RE.test(parts[2]!)) throw new PhotoError("bad_path", t("coreWork.recordsPhotoErrPathShape"));
    const abs = path.resolve(this.root, ...parts);
    const r = path.relative(this.root, abs);
    if (!r || r.startsWith("..") || path.isAbsolute(r)) throw new PhotoError("bad_path", t("coreWork.recordsPhotoErrOutside"));
    return abs;
  }

  /** 읽을 파일의 실제 경로. 모양 검사 + 심볼릭 링크를 따라간 실제 경로도 photos 폴더 안이어야 한다. 없으면 not_found */
  resolveFile(rel: string): string {
    const abs = this.resolvePath(rel);
    if (!existsSync(abs)) throw new PhotoError("not_found", t("coreWork.recordsPhotoErrNoFile"));
    const realRoot = realpathSync(this.root);
    const real = realpathSync(abs);
    const r = path.relative(realRoot, real);
    if (!r || r.startsWith("..") || path.isAbsolute(r)) throw new PhotoError("bad_path", t("coreWork.recordsPhotoErrOutside"));
    return real;
  }

  /** 상대 경로의 바이트 + 형식 */
  readFile(rel: string): { bytes: Buffer; mime: string } {
    const abs = this.resolveFile(rel);
    const ext = path.extname(abs).slice(1) as PhotoExt;
    return { bytes: readFileSync(abs), mime: PHOTO_MIME[ext] };
  }
}
