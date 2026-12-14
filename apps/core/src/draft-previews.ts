// 자료실 미리보기판(2026-11-09 「영상이나 그림이 뜨는데 너무 오래 걸려, 영상도 재생 버튼만 띡 있어서 별로」).
// 원본(data/drafts/<id>/v<n>/<이름>)은 건드리지 않고, 따로 data/draft-previews/<id>/v<n>/<이름 해시>/ 에 만든다:
//   그림: thumb(목록 표지, 폭 640) · view(본문, 폭 1600 — 원본보다 작을 때만). 알파가 있으면 PNG, 없으면 JPEG. SVG 는 안 만듦, GIF 는 thumb 만(본문은 움직이는 원본).
//   영상: poster(첫 장면 — 1초 지점, 1초보다 짧으면 0초, 폭 1280) · thumb(포스터를 폭 640) · play(moov 가 파일 끝이면 앞으로 옮긴 판 —
//         다시 부호화하지 않고 ffmpeg -c copy -movflags +faststart, 바이트 수 거의 같음. 이미 앞이면 원본 그대로 씀).
//   info.json(마지막에 씀 — 있으면 다 된 것): { src: {size, mtimeMs}, w, h, dur, thumb, view, poster, play, failed? }
// core 가 켜질 때와 시안 폴더가 바뀔 때(modules/drafts.ts background 5초 확인) scan() — 없는 것만 하나씩 차례로 만든다. 실패하면 이번 실행 동안은 다시 안 함(재시작 때 다시).
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { DraftFile, DraftStore } from "./drafts.ts";

export type PreviewKind = "thumb" | "view" | "poster" | "play";
export const PREVIEW_KINDS: readonly PreviewKind[] = ["thumb", "view", "poster", "play"];
export interface DraftPreview {
  w: number;
  h: number;
  /** 영상 길이(초) */
  dur: number | null;
  thumb: boolean;
  view: boolean;
  poster: boolean;
  play: boolean;
}
interface Info extends DraftPreview {
  src: { size: number; mtimeMs: number };
  /** 파일 이름 → 형식 */
  files: Partial<Record<PreviewKind, { name: string; type: string }>>;
  failed?: string;
}

export const THUMB_W = 640;
export const VIEW_W = 1600;
export const POSTER_W = 1280;
/** 그림 원본이 이보다 작고 폭도 VIEW_W 이하면 view 를 안 만든다(원본이 이미 가벼움) */
export const VIEW_MIN_BYTES = 300 * 1024;

export type Run = (bin: string, args: string[], timeoutMs: number) => Promise<string>;
const defaultRun: Run = (bin, args, timeoutMs) =>
  new Promise((res, rej) => {
    execFile(bin, args, { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) rej(new Error(`${path.basename(bin)} 실패: ${String(stderr || err.message).trim().split("\n").slice(-2).join(" ").slice(0, 300)}`)); // i18n-ignore — 로그에만 남는 오류(미리보기 실패 로그)
      else res(stdout);
    });
  });

/** mp4/mov 맨 위 상자 차례에서 moov 가 mdat 뒤에 있나(그러면 브라우저가 파일 끝을 먼저 받아야 첫 화면이 뜬다) */
export function moovAfterMdat(file: string): boolean {
  const fd = openSync(file, "r");
  try {
    const size = statSync(file).size;
    const h = Buffer.alloc(16);
    let off = 0;
    let sawMdat = false;
    for (let i = 0; i < 64 && off + 8 <= size; i++) {
      readSync(fd, h, 0, 16, off);
      let len = h.readUInt32BE(0);
      const type = h.toString("latin1", 4, 8);
      if (len === 1) len = Number(h.readBigUInt64BE(8));
      else if (len === 0) len = size - off;
      if (type === "moov") return sawMdat;
      if (type === "mdat") sawMdat = true;
      if (len < 8) return false;
      off += len;
    }
    return false;
  } finally {
    closeSync(fd);
  }
}

export class DraftPreviews {
  readonly dir: string;
  private readonly store: DraftStore;
  private readonly ffmpeg: string;
  private readonly ffprobe: string;
  private readonly run: Run;
  private readonly log: (m: string) => void;
  private readonly failed = new Set<string>();
  private queue: { id: string; n: number; file: DraftFile }[] = [];
  private queued = new Set<string>();
  private busy: Promise<void> | null = null;
  private memo = new Map<string, { at: number; info: Info | null }>();

  constructor(o: { store: DraftStore; dir: string; ffmpeg?: string; ffprobe?: string; run?: Run; log?: (m: string) => void }) {
    this.store = o.store;
    this.dir = o.dir;
    this.ffmpeg = o.ffmpeg ?? "ffmpeg";
    this.ffprobe = o.ffprobe ?? "ffprobe";
    this.run = o.run ?? defaultRun;
    this.log = o.log ?? ((m) => console.log(`[otto-core] ${m}`));
  }

  private folder(id: string, n: number, name: string) {
    return path.join(this.dir, id, `v${n}`, createHash("sha1").update(name).digest("hex").slice(0, 16));
  }

  /** 만들 것이 있는 파일인가(SVG·HTML·PDF·글은 없음) */
  static wants(f: Pick<DraftFile, "kind" | "type">): boolean {
    return f.kind === "video" || (f.kind === "image" && f.type !== "image/svg+xml");
  }

  private readInfo(id: string, n: number, name: string): Info | null {
    const p = path.join(this.folder(id, n, name), "info.json");
    let mtime: number;
    try {
      mtime = statSync(p).mtimeMs;
    } catch {
      return null;
    }
    const hit = this.memo.get(p);
    if (hit && hit.at === mtime) return hit.info;
    let info: Info | null = null;
    try {
      info = JSON.parse(readFileSync(p, "utf8")) as Info;
    } catch {
      info = null;
    }
    this.memo.set(p, { at: mtime, info });
    return info;
  }

  /** 원본이 그대로일 때만(크기·수정 시각) — 바뀌었으면 다시 만들 것 */
  private fresh(id: string, n: number, name: string): Info | null {
    const info = this.readInfo(id, n, name);
    if (!info) return null;
    const hit = this.store.file(id, n, name);
    if (!hit) return null;
    try {
      const st = statSync(hit.path);
      if (st.size !== info.src.size || Math.round(st.mtimeMs) !== Math.round(info.src.mtimeMs)) return null;
    } catch {
      return null;
    }
    return info;
  }

  /** 웹에 줄 미리보기 정보. 아직 안 만들었으면 null, 만들 것이 없는 파일(SVG 등)은 undefined */
  info(id: string, n: number, file: DraftFile): DraftPreview | null | undefined {
    if (!DraftPreviews.wants(file)) return undefined;
    const i = this.fresh(id, n, file.name);
    if (!i) return this.failed.has(`${id}/${n}/${file.name}`) ? { w: 0, h: 0, dur: null, thumb: false, view: false, poster: false, play: false } : null;
    return { w: i.w, h: i.h, dur: i.dur, thumb: i.thumb, view: i.view, poster: i.poster, play: i.play };
  }

  /** 미리보기 파일(없으면 null) */
  file(id: string, n: number, name: string, kind: PreviewKind): { path: string; size: number; type: string } | null {
    const info = this.fresh(id, n, name);
    const f = info?.files[kind];
    if (!info || !info[kind] || !f) return null;
    const p = path.join(this.folder(id, n, name), f.name);
    try {
      return { path: p, size: statSync(p).size, type: f.type };
    } catch {
      return null;
    }
  }

  /** 없는 미리보기를 차례에 넣고, 쉬고 있으면 만들기 시작 */
  scan(): void {
    for (const d of this.store.list()) {
      const full = this.store.get(d.id);
      for (const v of full?.versions ?? [])
        for (const f of v.files) {
          const key = `${d.id}/${v.n}/${f.name}`;
          if (!DraftPreviews.wants(f) || this.queued.has(key) || this.failed.has(key) || this.fresh(d.id, v.n, f.name)) continue;
          this.queued.add(key);
          this.queue.push({ id: d.id, n: v.n, file: f });
        }
    }
    if (!this.busy && this.queue.length) this.busy = this.drain().finally(() => (this.busy = null));
  }

  /** 시험용: 지금 차례가 다 끝날 때까지 */
  async idle(): Promise<void> {
    while (this.busy) await this.busy;
  }

  private async drain(): Promise<void> {
    let made = 0;
    const t0 = Date.now();
    for (let job = this.queue.shift(); job; job = this.queue.shift()) {
      const key = `${job.id}/${job.n}/${job.file.name}`;
      try {
        await this.make(job.id, job.n, job.file);
        made++;
      } catch (e) {
        this.failed.add(key);
        this.log(`자료실 미리보기 실패(${key}): ${e instanceof Error ? e.message : String(e)}`);
      } finally {
        this.queued.delete(key);
      }
    }
    if (made) this.log(`자료실 미리보기 ${made}개 만듦(${((Date.now() - t0) / 1000).toFixed(1)}초)`);
  }

  private async probe(file: string): Promise<{ w: number; h: number; dur: number | null; pix: string }> {
    const out = await this.run(this.ffprobe, ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,pix_fmt:format=duration", "-of", "json", file], 30_000);
    const j = JSON.parse(out) as { streams?: { width?: number; height?: number; pix_fmt?: string }[]; format?: { duration?: string } };
    const s = j.streams?.[0];
    if (!s?.width || !s.height) throw new Error("가로·세로를 못 읽음"); // i18n-ignore — 로그에만 남는 오류(미리보기 실패 로그)
    const dur = Number(j.format?.duration);
    return { w: s.width, h: s.height, dur: Number.isFinite(dur) && dur > 0 ? Math.round(dur * 10) / 10 : null, pix: s.pix_fmt ?? "" };
  }

  private async make(id: string, n: number, file: DraftFile): Promise<void> {
    const hit = this.store.file(id, n, file.name);
    if (!hit) return;
    const src = hit.path;
    const st = statSync(src);
    const dir = this.folder(id, n, file.name);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const tmp = (name: string) => path.join(dir, `.tmp-${name}`);
    const done = (name: string) => renameSync(tmp(name), path.join(dir, name));
    const p = await this.probe(src);
    const info: Info = { src: { size: st.size, mtimeMs: st.mtimeMs }, w: p.w, h: p.h, dur: file.kind === "video" ? p.dur : null, thumb: false, view: false, poster: false, play: false, files: {} };
    const scale = (w: number) => `scale='min(${w},iw)':-2`;
    if (file.kind === "image") {
      // 알파(투명)가 있을 수 있으면 PNG, 아니면 JPEG
      const alpha = /a|pal/.test(p.pix) && file.type !== "image/jpeg";
      const ext = alpha ? "png" : "jpg";
      const type = alpha ? "image/png" : "image/jpeg";
      const q = alpha ? [] : ["-q:v", "3"];
      const one = async (kind: "thumb" | "view", w: number) => {
        const name = `${kind}.${ext}`;
        await this.run(this.ffmpeg, ["-v", "error", "-y", "-i", src, "-frames:v", "1", "-vf", scale(w), ...q, "-f", "image2", tmp(name)], 60_000);
        // 원본보다 커지면 버린다(원본을 그대로 쓰는 게 낫다)
        if (statSync(tmp(name)).size >= st.size) return rmSync(tmp(name), { force: true });
        done(name);
        info[kind] = true;
        info.files[kind] = { name, type };
      };
      await one("thumb", THUMB_W);
      if (file.type !== "image/gif" && (p.w > VIEW_W || st.size > VIEW_MIN_BYTES)) await one("view", VIEW_W);
    } else {
      const at = p.dur !== null && p.dur >= 2 ? "1" : "0";
      await this.run(this.ffmpeg, ["-v", "error", "-y", "-ss", at, "-i", src, "-frames:v", "1", "-vf", scale(POSTER_W), "-q:v", "3", "-f", "image2", tmp("poster.jpg")], 60_000);
      done("poster.jpg");
      info.poster = true;
      info.files.poster = { name: "poster.jpg", type: "image/jpeg" };
      await this.run(this.ffmpeg, ["-v", "error", "-y", "-i", path.join(dir, "poster.jpg"), "-vf", scale(THUMB_W), "-q:v", "4", "-f", "image2", tmp("thumb.jpg")], 30_000);
      done("thumb.jpg");
      info.thumb = true;
      info.files.thumb = { name: "thumb.jpg", type: "image/jpeg" };
      if (file.type !== "video/webm" && moovAfterMdat(src)) {
        const ext = path.extname(file.name).slice(1).toLowerCase() || "mp4";
        const name = `play.${ext}`;
        const fmt = ext === "mov" ? "mov" : "mp4";
        await this.run(this.ffmpeg, ["-v", "error", "-y", "-i", src, "-map", "0", "-c", "copy", "-movflags", "+faststart", "-f", fmt, tmp(name)], 10 * 60_000);
        done(name);
        info.play = true;
        info.files.play = { name, type: file.type };
      }
    }
    const infoTmp = tmp("info.json");
    writeFileSync(infoTmp, JSON.stringify(info), { mode: 0o600 });
    renameSync(infoTmp, path.join(dir, "info.json"));
  }
}

/** 미리보기 폴더: 원본 폴더(data/drafts) 밖 — 시안 목록·올리기 스크립트가 모르게 */
export const previewsDirOf = (dataDir: string) => path.join(dataDir, "draft-previews");
