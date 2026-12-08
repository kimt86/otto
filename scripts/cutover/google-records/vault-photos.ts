// 나날로그 Google 비밀 보관함·Drive 사진 → OTTO 가져오기(U47b) 본체. CLI 는 ../import-google-vault-photos.mjs.
// 기록(rec_*·custom_rows)은 U47(import-google-records)이 먼저 넣는다 — 여기서는 사진을 붙일 기록을 U47 의 ext_id 로 찾는다.
//
// 차례(쓰기 전에 멈출 것은 모두 먼저):
//  1. 보관함 시트 줄을 읽고(값은 메모리에만), --apply 면 열쇠(otto-vault-key)가 있는지 본다 — 없으면 아무것도 쓰기 전에 실패.
//  2. 사진 자리를 모은다: 가계부 메모·내용 칸의 드라이브 링크(영수증 — 나날로그 가계부엔 사진 칸이 없어 링크로 붙인 것),
//     식사 사진 칸, 일기·여행·메모·웨이트 본문 문서의 사진, 직접 만드는 앱의 사진(files) 칸.
//  3. 드라이브 파일 정보(크기·형식·찍은 때)로 사진 수·총용량을 세어 출력하고 data 디스크 여유와 비교 — 모자라면 멈춤(쓰기 전).
//  4. --apply: 사진을 내려받아 PhotoStore(data/photos/YYYY/MM/<sha256>.<ext>, rec_photos ext_id `drive:<파일 id>`)에 넣고 기록에 붙인다.
//     본문 마크다운의 `![사진](drive:<id>)` 자리(U47)를 `/api/photos/<사진 id>/file` 로 바꾼다. 보관함 줄은 VaultService 로 암호화해 넣는다.
//     --dry-run: 사진은 받지 않고(data/ 그대로) 수만 센다. 보관함은 부르는 쪽이 준 DB 사본에 넣어 센다(열쇠가 없으면 세기만).
// 보관함 평문(값·계정·메모)은 보고·로그에 넣지 않는다 — 보고는 「비밀 N행」 꼴의 줄 번호만.
import type { DatabaseSync } from "node:sqlite";
import { Repo } from "../../../apps/core/src/db/repo.ts";
import { PHOTO_MAX_BYTES, PhotoError, PhotoStore, type RecordLookup } from "../../../apps/core/src/photos/store.ts";
import { RecordRegistry } from "../../../apps/core/src/records/registry.ts";
import { RecordError, RecordStore } from "../../../apps/core/src/records/store.ts";
import { WORKOUT_APP } from "../../../apps/core/src/records/workout.ts";
import { VaultError, VaultService, VaultUnavailable, type SecretGetter } from "../../../apps/core/src/vault/service.ts";
import { checkSpec, type AppSpec } from "../nanalog-read/custom/spec.ts";
import { ENTRIES } from "../nanalog-read/diary/diary.ts";
import { mediaOf, parseDoc } from "../nanalog-read/doc/blocks.ts";
import { ACCOUNT_SHEET, parseAccounts, parseTransactions, TX_SHEET } from "../nanalog-read/ledger/ledger.ts";
import { MEALS } from "../nanalog-read/meal/spec.ts";
import { MEMOS } from "../nanalog-read/memo/spec.ts";
import { fileIdOf, idAtOf, parseRows, rangeOf, readRanges, type Row, type TabSpec } from "../nanalog-read/store/schema.ts";
import { TRIPS } from "../nanalog-read/travel/spec.ts";
import { SECRETS } from "../nanalog-read/vault/spec.ts";
import { validateSecret } from "../nanalog-read/vault/vault.ts";
import { WEIGHTS } from "../nanalog-read/workout/spec.ts";
import { docOf, extIdOf, ledgerExtId } from "./convert.ts";
import type { Cell, GoogleGetter, NanalogSource } from "./source.ts";
import { DRIVE } from "./source.ts";

export const ACTOR = "import";

/** 사진 ext_id — 드라이브 파일 id 그대로(U47 마크다운 자리 `drive:<id>` 와 같은 꼴) */
export const photoExtId = (fileId: string) => `drive:${fileId}`;
/** 본문 마크다운의 사진 자리를 바꿀 OTTO 주소 */
export const photoUrl = (photoId: number) => `/api/photos/${photoId}/file`;

/** 디스크 여유에서 남겨 둘 몫(사진을 다 받은 뒤에도 DB·로그가 쓸 자리) */
export const DISK_RESERVE_BYTES = 512 * 1024 * 1024;

export const VP_PARTS = ["vault", "photos"] as const;
export type VpPart = (typeof VP_PARTS)[number];

// ── 드라이브 사진 읽기 ─────────────────────────────

export interface DriveFileMeta {
  id: string;
  name: string;
  mimeType: string;
  /** 바이트(드라이브가 모르면 null — 구글 문서 등) */
  size: number | null;
  /** 찍은 때(사진 메타) 또는 null */
  takenAt: string | null;
  createdTime: string | null;
}

export interface DriveMedia {
  /** 파일 정보. 없으면(404) null */
  meta(fileId: string): Promise<DriveFileMeta | null>;
  /** 파일 바이트 */
  download(fileId: string): Promise<Uint8Array>;
}

/** EXIF 꼴 「2026:11:01 12:30:00」 → ISO 「2026-11-01T12:30:00」. 못 읽으면 null */
export function exifTime(s: unknown): string | null {
  if (typeof s !== "string") return null;
  const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(s.trim());
  if (!m) return null;
  const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] ?? "00"}`;
  return Number.isNaN(Date.parse(iso)) ? null : iso;
}

export function driveMedia(api: GoogleGetter): DriveMedia {
  const enc = encodeURIComponent;
  return {
    async meta(fileId) {
      try {
        const f = await api.get<{ id?: string; name?: string; mimeType?: string; size?: string; createdTime?: string; imageMediaMetadata?: { time?: string } }>(
          `${DRIVE}/files/${enc(fileId)}`,
          { query: { fields: "id,name,mimeType,size,createdTime,imageMediaMetadata(time)" } },
        );
        const size = Number(f?.size);
        return {
          id: f?.id ?? fileId,
          name: f?.name ?? "",
          mimeType: f?.mimeType ?? "",
          size: Number.isFinite(size) && size >= 0 && f?.size != null ? size : null,
          takenAt: exifTime(f?.imageMediaMetadata?.time),
          createdTime: f?.createdTime ?? null,
        };
      } catch (e) {
        if ((e as { status?: number }).status === 404) return null;
        throw e;
      }
    },
    async download(fileId) {
      return api.get<Uint8Array>(`${DRIVE}/files/${enc(fileId)}`, { query: { alt: "media" }, as: "bytes" });
    },
  };
}

// ── 보고 ─────────────────────────────

export interface VaultPhotoReport {
  apply: boolean;
  vault: {
    /** 보관함 시트를 찾았는가 */
    found: boolean;
    read: number;
    created: number;
    updated: number;
    skipped: { ref: string; why: string }[];
    /** dry-run 에서 열쇠가 없어 암호화 없이 세기만 했을 때 그 까닭 */
    keyNote: string | null;
    /** 확인할 것(줄 번호만 — 값·계정은 적지 않음) */
    warnings: string[];
  };
  photos: {
    /** 기록에 적힌 사진 자리 수(같은 파일이 여러 번이면 여러 번) */
    refs: number;
    /** 서로 다른 드라이브 파일 */
    files: number;
    totalBytes: number;
    /** 아직 OTTO 에 없는 것(받을 것) */
    newFiles: number;
    newBytes: number;
    freeBytes: number | null;
    created: number;
    /** 이미 있던 사진(다시 돌리기) */
    existing: number;
    /** 기록에 붙은 사진(이번에 붙였거나 이미 붙어 있던 것) */
    attached: number;
    /** 본문 마크다운에서 OTTO 사진 주소로 바꾼 자리 */
    bodyLinks: number;
    skipped: { ref: string; why: string }[];
    warnings: string[];
  };
  /** 본문의 동영상·녹음 첨부 등 사진이 아닌 것(옮기지 않음) */
  notPhotos: number;
}

export class DiskSpaceError extends Error {
  override name = "DiskSpaceError";
}

export interface VaultPhotoOptions {
  apply: boolean;
  only?: readonly VpPart[];
  /** OTTO data 폴더(사진은 <dataDir>/photos) */
  dataDir: string;
  /** 보관함 열쇠를 읽을 비밀 저장소(실제 Keychain, 시험은 memory) */
  secrets: SecretGetter;
  /** data 디스크 여유(바이트) */
  freeBytes: (dir: string) => number;
  reserveBytes?: number;
  log?: (line: string) => void;
}

// ── 사진 자리 모으기 ─────────────────────────────

/** 사진 자리 하나: 드라이브 파일 + 붙일 기록(앱·U47 ext_id) */
interface PhotoRef {
  fileId: string;
  /** 보고용 위치(「식사 3행」) */
  ref: string;
  /** 붙일 기록 — 레지스트리 앱 이름 또는 custom(직접 만드는 앱 줄) */
  kind: string;
  extId: string;
  /** 기록 날짜(찍은 때를 모를 때) */
  date: string | null;
  /** 본문 마크다운에 자리가 있는 앱(diary·travel·memo) */
  inBody: boolean;
}

const BODY_DOCS: { app: string; prop: string; tab: TabSpec; scope: string; label: string; body: boolean }[] = [
  { app: "diary", prop: "diary", tab: ENTRIES, scope: "diary", label: "일기", body: true },
  { app: "travel", prop: "travel", tab: TRIPS, scope: "travel", label: "여행", body: true },
  { app: "memo", prop: "memo", tab: MEMOS, scope: "memo", label: "메모", body: true },
  // 웨이트 본문은 세트·note 로 옮겨져(U47) 마크다운 자리가 없다 — 사진만 운동 기록에 붙인다
  { app: "workout", prop: "workout", tab: WEIGHTS, scope: "workout:weight", label: "웨이트", body: false },
];

const strDate = (v: unknown): string | null => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

/** 글 속 드라이브 파일 링크들(나날로그 fileIdOf 꼴) */
function driveLinks(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/https?:\/\/(?:drive|docs)\.google\.com\/[^\s)]+/g)) {
    const id = fileIdOf(m[0]);
    if (id && !out.includes(id)) out.push(id);
  }
  return out;
}

class Collector {
  readonly refs: PhotoRef[] = [];
  notPhotos = 0;
  readonly warnings: string[] = [];
  readonly source: NanalogSource;

  constructor(source: NanalogSource) {
    this.source = source;
  }

  private async first(prop: string): Promise<string | null> {
    return (await this.source.findByProp(prop))[0]?.id ?? null;
  }

  async all(): Promise<void> {
    await this.ledger();
    await this.meal();
    for (const d of BODY_DOCS) await this.bodies(d);
    await this.custom();
  }

  private async ledger(): Promise<void> {
    const id = await this.first("ledger");
    if (!id) return;
    const [txRows, accRows] = await this.source.batchGet(id, [`'${TX_SHEET}'!A2:G`, `'${ACCOUNT_SHEET}'!A2:D`]);
    const accounts = parseAccounts((accRows ?? []) as Cell[][]);
    for (const tx of parseTransactions((txRows ?? []) as Cell[][], accounts)) {
      for (const fileId of driveLinks(`${tx.memo}\n${tx.note}`)) {
        this.refs.push({ fileId, ref: `${TX_SHEET} ${tx.row}행`, kind: "ledger", extId: ledgerExtId(tx), date: tx.date || null, inBody: false });
      }
    }
  }

  private async meal(): Promise<void> {
    const id = await this.first("meal");
    if (!id) return;
    const [values] = await this.source.batchGet(id, [rangeOf(MEALS)]);
    for (const row of parseRows(MEALS, (values ?? []) as Cell[][])) {
      const ids = row.values.photos;
      if (!Array.isArray(ids)) continue;
      for (const fileId of ids) this.refs.push({ fileId, ref: `${MEALS.title} ${row.row}행`, kind: "meal", extId: extIdOf("meal", row), date: strDate(row.values.date), inBody: false });
    }
  }

  private async bodies(d: (typeof BODY_DOCS)[number]): Promise<void> {
    const id = await this.first(d.prop);
    if (!id) return;
    const [values] = await this.source.batchGet(id, [rangeOf(d.tab)]);
    for (const row of parseRows(d.tab, (values ?? []) as Cell[][])) {
      const docId = docOf(row, "body");
      if (!docId) continue;
      const ref = `${d.tab.title} ${row.row}행`;
      let blocks;
      try {
        blocks = parseDoc(await this.source.readDoc(docId)).blocks.map((p) => p.block);
      } catch (e) {
        this.warnings.push(`${ref}: 본문 문서를 못 읽어 사진을 찾지 못함(${(e instanceof Error ? e.message : String(e)).slice(0, 120)})`);
        continue;
      }
      for (const b of blocks) {
        if (b.kind !== "image") continue;
        if (!b.file) {
          this.warnings.push(`${ref}: 드라이브 파일을 모르는 사진 1장(문서에 직접 붙인 것) — 옮기지 못함`);
          continue;
        }
        this.refs.push({ fileId: b.file, ref, kind: d.app, extId: extIdOf(d.scope, row), date: strDate(row.values.date), inBody: d.body });
      }
      // 동영상·녹음 첨부 줄(나날로그 mediaOf — 🎬·📎 드라이브 링크) — 사진이 아니라 옮기지 않고 수만
      this.notPhotos += blocks.filter((b) => mediaOf(b)).length;
    }
  }

  private async custom(): Promise<void> {
    const specs = await this.source.findByProp("app-spec");
    const seen = new Set<string>();
    for (const f of specs) {
      let spec: AppSpec | null = null;
      try {
        spec = checkSpec(await this.source.readJson(f.id), { lenient: true }).spec;
      } catch {
        spec = null;
      }
      if (!spec || seen.has(spec.id)) continue;
      seen.add(spec.id);
      if (!spec.tabs.some((t) => t.cols.some((c) => c.kind === "files"))) continue;
      const sheet = (await this.source.findByProp(`app:${spec.id}`))[0];
      if (!sheet) continue;
      const tabs = spec.tabs.map((t, i): TabSpec => ({ sheetId: i, title: t.title, cols: t.cols.map((c) => ({ ...c })), idCheck: true }));
      const got = await this.source.batchGet(sheet.id, readRanges(tabs));
      for (const [i, tab] of spec.tabs.entries()) {
        const fileCols = tab.cols.filter((c) => c.kind === "files");
        if (!fileCols.length) continue;
        // U47 과 같은 규칙: ID 열 자리가 안 맞는 탭은 U47 이 건너뛰었으므로 붙일 줄이 없다
        if (idAtOf(got[tabs.length + i]?.[0] as Cell[] | undefined) !== tab.cols.length) continue;
        for (const row of parseRows(tabs[i]!, (got[i] ?? []) as Cell[][])) {
          const date = tab.date ? strDate(row.values[tab.date]) : null;
          for (const c of fileCols) {
            const ids = row.values[c.key];
            if (!Array.isArray(ids)) continue;
            for (const fileId of ids)
              this.refs.push({ fileId, ref: `앱 「${spec.name}」 탭 「${tab.title}」 ${row.row}행`, kind: "custom", extId: extIdOf(`app:${spec.id}:${i}`, row), date, inBody: false });
          }
        }
      }
    }
  }
}

// ── 본체 ─────────────────────────────

const errText = (e: unknown) => (e instanceof RecordError ? (e.problems.length ? e.problems.join(" / ") : e.message) : e instanceof Error ? e.message : String(e));
const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)}MB`;

/** 가져올 보관함·사진 파일이 하나라도 보이는가(U47 assertFilesVisible 과 같은 까닭 — 열쇠가 다른 GCP 프로젝트 것이면 모두 빈 목록) */
export async function anyFilesVisible(source: NanalogSource, only: readonly VpPart[]): Promise<boolean> {
  const props = [...(only.includes("vault") ? ["vault"] : []), ...(only.includes("photos") ? ["ledger", "meal", ...BODY_DOCS.map((d) => d.prop), "app-spec"] : [])];
  for (const p of new Set(props)) if ((await source.findByProp(p)).length) return true;
  return false;
}

/**
 * 보관함·사진 가져오기. db 는 OTTO 표가 다 있는 DB — dry-run 이면 부르는 쪽이 사본을 준다(../import-google-vault-photos.mjs).
 * dry-run 이면 data 폴더에 아무것도 쓰지 않는다(사진을 받지도 않음).
 */
export async function importVaultPhotos(source: NanalogSource, media: DriveMedia, db: DatabaseSync, opts: VaultPhotoOptions): Promise<VaultPhotoReport> {
  const want = new Set<VpPart>(opts.only?.length ? opts.only : VP_PARTS);
  const repo = new Repo(db);
  const registry = new RecordRegistry();
  registry.register(WORKOUT_APP);
  const records = new RecordStore(repo, registry);
  const report: VaultPhotoReport = {
    apply: opts.apply,
    vault: { found: false, read: 0, created: 0, updated: 0, skipped: [], keyNote: null, warnings: [] },
    photos: { refs: 0, files: 0, totalBytes: 0, newFiles: 0, newBytes: 0, freeBytes: null, created: 0, existing: 0, attached: 0, bodyLinks: 0, skipped: [], warnings: [] },
    notPhotos: 0,
  };
  const log = (s: string) => opts.log?.(s);

  // 1. 보관함 줄 읽기 + 열쇠 확인(쓰기 전)
  const vault = new VaultService({ repo, secrets: opts.secrets });
  let vaultRows: Row[] = [];
  let vaultKeyOk = false;
  if (want.has("vault")) {
    const files = await source.findByProp("vault");
    if (files.length) {
      report.vault.found = true;
      const [values] = await source.batchGet(files[0]!.id, [rangeOf(SECRETS)]);
      vaultRows = parseRows(SECRETS, (values ?? []) as Cell[][]);
      if (files.length > 1) report.photos.warnings.push(`보관함 시트가 ${files.length}개 — 먼저 만든 것(나날로그가 쓰던 것)만 읽음`);
      if (vaultRows.length) {
        try {
          await vault.key();
          vaultKeyOk = true;
        } catch (e) {
          if (!(e instanceof VaultUnavailable)) throw e;
          // --apply 는 쓰기 전에 멈춘다(사진도 받지 않음) — 열쇠는 사용자가 scripts/vault-key.mjs 로
          if (opts.apply) throw new Error(`보관함 열쇠를 쓸 수 없어 아무것도 쓰지 않고 멈춤: ${e.message}`);
          report.vault.keyNote = `열쇠 없음 — 암호화 없이 셈만 함(--apply 전에 넣을 것): ${e.message}`;
        }
      }
    }
  }

  // 2. 사진 자리 모으기 → 드라이브 파일 정보
  const photos = new PhotoStore({ repo, dataDir: opts.dataDir, lookup: lookupOf(records, db) });
  type Plan = { fileId: string; refs: PhotoRef[]; meta: DriveFileMeta; have: boolean };
  const plans: Plan[] = [];
  if (want.has("photos")) {
    const c = new Collector(source);
    await c.all();
    report.photos.warnings.push(...c.warnings);
    report.notPhotos = c.notPhotos;
    report.photos.refs = c.refs.length;
    const byFile = new Map<string, PhotoRef[]>();
    for (const r of c.refs) byFile.set(r.fileId, [...(byFile.get(r.fileId) ?? []), r]);
    report.photos.files = byFile.size;
    for (const [fileId, refs] of byFile) {
      const where = refs[0]!.ref;
      const meta = await media.meta(fileId);
      if (!meta) {
        report.photos.skipped.push({ ref: where, why: `드라이브에 없는 파일(${fileId}) — 지웠거나 권한이 없음` });
        continue;
      }
      if (!meta.mimeType.startsWith("image/")) {
        report.photos.skipped.push({ ref: where, why: `사진이 아님(${meta.mimeType || "형식 모름"})` });
        continue;
      }
      if (meta.size != null && meta.size > PHOTO_MAX_BYTES) {
        report.photos.skipped.push({ ref: where, why: `${mb(meta.size)} — 한 장 상한 ${mb(PHOTO_MAX_BYTES)} 넘음` });
        continue;
      }
      const had = photos.getByExtId(photoExtId(fileId));
      const have = !!had && fileExists(photos, had.path);
      report.photos.totalBytes += meta.size ?? 0;
      if (!have) {
        report.photos.newFiles++;
        report.photos.newBytes += meta.size ?? 0;
      }
      plans.push({ fileId, refs, meta, have });
    }
    // 3. 디스크 여유 비교 — 모자라면 아무것도 쓰기 전에 멈춤
    const free = opts.freeBytes(opts.dataDir);
    report.photos.freeBytes = free;
    const reserve = opts.reserveBytes ?? DISK_RESERVE_BYTES;
    log(`사진 ${report.photos.files}장 · 총 ${mb(report.photos.totalBytes)} (새로 받을 것 ${report.photos.newFiles}장 · ${mb(report.photos.newBytes)}) · data 디스크 여유 ${mb(free)}`);
    if (report.photos.newBytes + reserve > free) {
      throw new DiskSpaceError(
        `data 디스크 여유(${mb(free)})가 받을 사진 ${mb(report.photos.newBytes)} + 남길 몫 ${mb(reserve)} 보다 작아 아무것도 쓰지 않고 멈춤 — 자리를 비우거나 OTTO_DATA_DIR 을 큰 디스크로`,
      );
    }
  }

  // 4. 쓰기 — 사진
  if (want.has("photos")) {
    const bodyFix = new Map<string, { app: string; id: number; swaps: Map<string, number> }>();
    for (const p of plans) {
      const first = p.refs[0]!;
      // 붙일 기록: 자리 중 처음으로 OTTO 에 있는 기록(사진 하나는 기록 하나에)
      let attach: { kind: string; id: number } | null = null;
      for (const r of p.refs) {
        const id = recordIdOf(records, db, r);
        if (id != null) attach ??= { kind: r.kind, id };
        else report.photos.warnings.push(`${r.ref}: 붙일 기록이 OTTO 에 없음(import-google-records --apply 를 먼저) — 사진만 넣음`);
      }
      if (p.refs.length > 1 && new Set(p.refs.map((r) => `${r.kind}:${r.extId}`)).size > 1)
        report.photos.warnings.push(`${first.ref}: 같은 사진이 기록 ${p.refs.length}곳에 있음 — 처음 기록에만 붙임(사진 하나는 기록 하나에)`);
      if (!opts.apply) {
        if (p.have) report.photos.existing++;
        else report.photos.created++;
        if (attach) report.photos.attached++;
        continue;
      }
      try {
        const existing = photos.getByExtId(photoExtId(p.fileId));
        const bytes = p.have && existing ? null : await media.download(p.fileId);
        const takenAt = p.meta.takenAt ?? first.date ?? p.meta.createdTime ?? undefined;
        const got = bytes
          ? photos.add({ bytes, takenAt, ...(attach ? { recordKind: attach.kind, recordId: attach.id } : {}) }, { actor: ACTOR, extId: photoExtId(p.fileId) })
          : { photo: existing!, created: false };
        // 이미 있던 사진(받지 않음)에도 비어 있으면 기록을 붙인다
        if (!bytes && attach && got.photo.recordKind === null) photos.attach(got.photo.id, attach.kind, attach.id, { actor: ACTOR });
        const now = photos.get(got.photo.id)!;
        if (got.created) report.photos.created++;
        else report.photos.existing++;
        // 같은 바이트(sha256)의 다른 드라이브 파일이면 PhotoStore 는 앞 줄을 돌려준다 — 이 파일의 ext_id 줄은 없다
        const sameFile = now.extId === photoExtId(p.fileId);
        const where = now.recordKind ? `${now.recordKind} ${now.recordId}번 기록에` : "기록 없이";
        if (!sameFile) {
          // 사진 줄은 앞 파일 것이라 이 파일은 셈에 넣지 않는다(본문 자리는 같은 사진으로 바꿈)
          const same = attach && now.recordKind === attach.kind && now.recordId === attach.id;
          report.photos.warnings.push(
            same
              ? `${first.ref}: 같은 사진(바이트가 같음)이 다른 드라이브 파일로 이미 이 기록에 붙어 있음 — 한 장만 둠, 다시 돌릴 때마다 이 파일을 또 받음`
              : `${first.ref}: 같은 사진(바이트가 같음)이 이미 ${where} 들어와 있어${attach ? " 붙이지 못함(사진 하나는 기록 하나에)" : ""} — 다시 돌릴 때마다 이 파일을 또 받음`,
          );
        } else if (attach) {
          if (now.recordKind === attach.kind && now.recordId === attach.id) report.photos.attached++;
          else report.photos.warnings.push(`${first.ref}: 사진이 이미 ${where} 붙어 있어 그대로 둠(사진 하나는 기록 하나에)`);
        } else if (now.recordKind) report.photos.attached++;
        for (const r of p.refs) {
          if (!r.inBody) continue;
          const id = recordIdOf(records, db, r);
          if (id == null) continue;
          const key = `${r.kind}:${id}`;
          const e = bodyFix.get(key) ?? { app: r.kind, id, swaps: new Map<string, number>() };
          e.swaps.set(p.fileId, now.id);
          bodyFix.set(key, e);
        }
      } catch (e) {
        report.photos.skipped.push({ ref: first.ref, why: e instanceof PhotoError ? e.message : `받거나 넣지 못함(${errText(e).slice(0, 160)})` });
      }
    }
    // 본문 마크다운의 드라이브 사진 자리 → OTTO 사진 주소
    if (opts.apply) {
      for (const f of bodyFix.values()) {
        if (!f.swaps.size) continue;
        const rec = records.get(f.app, f.id);
        const body = typeof rec?.bodyMd === "string" ? rec.bodyMd : null;
        if (!body) continue;
        let next = body;
        let n = 0;
        for (const [fileId, photoId] of f.swaps) {
          const from = `](drive:${fileId})`;
          const parts = next.split(from);
          n += parts.length - 1;
          next = parts.join(`](${photoUrl(photoId)})`);
        }
        if (n && next !== body) {
          records.update(f.app, f.id, { bodyMd: next }, { actor: ACTOR });
          report.photos.bodyLinks += n;
        }
      }
    }
  }

  // 4. 쓰기 — 보관함(값은 메모리에서 바로 암호화)
  if (want.has("vault")) {
    // 이번에 쓴 ext_id → 처음 쓴 줄 번호·나온 수. ID 없는 같은 서비스·태그·날짜 줄(계정이 둘)은 해시가 같아
    // 뒤 줄이 앞 줄을 덮으므로, 겹치면 나온 순서를 붙여 따로 넣는다(시트 순서가 같으면 다시 돌려도 같은 값)
    const seenExt = new Map<string, { row: number; n: number }>();
    for (const row of vaultRows) {
      report.vault.read++;
      const ref = `${SECRETS.title} ${row.row}행`;
      const errs = validateSecret(row.values);
      if (errs.length) {
        report.vault.skipped.push({ ref, why: errs.join(" / ") });
        continue;
      }
      const v = row.values;
      const s = (x: unknown) => (typeof x === "string" ? x : x == null ? "" : String(x));
      // ID 없는 줄은 값 해시가 ext_id 가 되는데, 값·계정·메모는 해시에도 넣지 않는다(짧은 비밀번호는 해시로 되짚을 수 있어서)
      const baseExt = extIdOf("vault", { id: row.id, values: { service: v.service, tags: v.tags, date: v.date }, problems: row.problems });
      const seen = seenExt.get(baseExt);
      let extId = baseExt;
      if (seen) {
        seen.n++;
        extId = `${baseExt}:${seen.n}`;
        report.vault.warnings.push(`${ref}: ${SECRETS.title} ${seen.row}행과 서비스·태그·적은 날이 같고 ID 가 없어 따로 넣음(${seen.n}번째) — 시트 줄 순서를 바꾸면 다시 돌릴 때 짝이 바뀔 수 있으니 ID 를 채워 두면 좋음`);
      } else seenExt.set(baseExt, { row: row.row, n: 1 });
      if (!vaultKeyOk) {
        // dry-run + 열쇠 없음: 셈만
        if (vault.getByExtId(extId)) report.vault.updated++;
        else report.vault.created++;
        continue;
      }
      try {
        const { created } = await vault.upsertByExtId(
          extId,
          {
            title: s(v.service).trim(),
            kind: "password",
            tags: Array.isArray(v.tags) ? v.tags : [],
            date: strDate(v.date),
            value: s(v.value),
            account: s(v.account),
            note: s(v.note),
          },
          { actor: ACTOR },
        );
        if (created) report.vault.created++;
        else report.vault.updated++;
      } catch (e) {
        // 까닭 글에 값이 섞이지 않게 VaultError 의 검사 글만(값을 담지 않는다)
        report.vault.skipped.push({ ref, why: e instanceof VaultError ? e.message : "넣지 못함" });
      }
    }
  }

  for (const line of formatVaultPhotoReport(report, want)) log(line);
  return report;
}

function fileExists(photos: PhotoStore, rel: string): boolean {
  try {
    photos.resolveFile(rel);
    return true;
  } catch {
    return false;
  }
}

/** U47 이 넣은 기록 id(ext_id 로). 없으면 null */
function recordIdOf(records: RecordStore, db: DatabaseSync, r: PhotoRef): number | null {
  if (r.kind === "custom") return ((db.prepare("SELECT id FROM custom_rows WHERE ext_id = ?").get(r.extId) as { id: number } | undefined)?.id ?? null) as number | null;
  return records.getByExtId(r.kind, r.extId)?.id ?? null;
}

/** 사진을 붙일 기록이 있는지 — 레지스트리 앱은 그 표, 직접 만드는 앱 줄은 custom(custom_rows) */
function lookupOf(records: RecordStore, db: DatabaseSync): RecordLookup {
  return (kind, id) => {
    if (kind === "custom") return db.prepare("SELECT 1 FROM custom_rows WHERE id = ?").get(id) ? "ok" : "not_found";
    try {
      records.app(kind);
    } catch {
      return "unknown_app";
    }
    return records.get(kind, id) ? "ok" : "not_found";
  };
}

export function formatVaultPhotoReport(rep: VaultPhotoReport, want: Set<VpPart> = new Set(VP_PARTS)): string[] {
  const out: string[] = [];
  out.push(rep.apply ? "나날로그 → OTTO 보관함·사진 가져오기 (--apply: DB·data 에 씀)" : "나날로그 → OTTO 보관함·사진 가져오기 (--dry-run: DB 사본에서 셈, 사진은 받지 않음, 원본 DB·data 는 그대로)");
  if (want.has("vault")) {
    const v = rep.vault;
    if (!v.found) out.push("- 비밀 보관함: 나날로그 시트가 없음 — 건너뜀");
    else out.push(`- 비밀 보관함: 시트 ${v.read}줄 → 새로 ${v.created} · 고침 ${v.updated} · 건너뜀 ${v.skipped.length}${v.warnings.length ? ` · 확인 ${v.warnings.length}` : ""} (값은 암호화해 넣고 여기에 적지 않음)`);
    for (const s of v.skipped.slice(0, 20)) out.push(`    건너뜀 ${s.ref}: ${s.why}`);
    if (v.keyNote) out.push(`    확인 ${v.keyNote}`);
    for (const w of v.warnings.slice(0, 20)) out.push(`    확인 ${w}`);
    if (v.warnings.length > 20) out.push(`    … 확인 ${v.warnings.length - 20}개 더`);
  }
  if (want.has("photos")) {
    const p = rep.photos;
    out.push(`- 사진: 자리 ${p.refs} · 파일 ${p.files}장 → 새로 ${p.created} · 이미 있음 ${p.existing} · 기록에 붙음 ${p.attached} · 건너뜀 ${p.skipped.length}${p.warnings.length ? ` · 확인 ${p.warnings.length}` : ""}`);
    if (p.bodyLinks) out.push(`    본문 사진 자리 ${p.bodyLinks}곳을 OTTO 사진 주소로 바꿈`);
    for (const s of p.skipped.slice(0, 20)) out.push(`    건너뜀 ${s.ref}: ${s.why}`);
    if (p.skipped.length > 20) out.push(`    … 건너뜀 ${p.skipped.length - 20}장 더`);
    for (const w of p.warnings.slice(0, 20)) out.push(`    확인 ${w}`);
    if (p.warnings.length > 20) out.push(`    … 확인 ${p.warnings.length - 20}개 더`);
    if (rep.notPhotos) out.push(`- 본문의 동영상·녹음 첨부 ${rep.notPhotos}개는 옮기지 않음(드라이브 링크 그대로)`);
  }
  return out;
}
