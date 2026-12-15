// 공유로 온 영상·소리 파일(O-60 더함): 소리는 Soniox 로 받아쓰고, 영상은 장면을 고르게 몇 장 뽑아 OTTO 에게 넘긴다.
// 오래 걸리므로 입구는 바로 답하고 여기서 뒤로 돌린다. 일은 <자료 폴더>/share-media/<대화 id>/ 에 두어 core 가 다시 켜져도 이어서 하고, 끝나면 지운다(원본을 남기지 않는다).
import { execFile } from "node:child_process";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { AttachmentIn } from "../otto/attachments.ts";
import type { SharedFile } from "./files.ts";

const MAX_TRANSCRIPT = 150_000;
const MAX_TRIES = 2;
const FRAMES = 8;

export interface MediaJob {
  threadId: string;
  text: string;
  url: string | null;
  attachments: AttachmentIn[];
  skipped: string[];
  media: { file: string; name: string }[];
  tries: number;
}
export interface MediaResult {
  attachments: AttachmentIn[];
  /** 모델에게 알릴 것: 길이·실패 */
  notes: string[];
}
export interface MediaDeps {
  dir: string;
  transcribe: (file: string) => Promise<string>;
  ffmpeg?: string;
  ffprobe?: string;
  log?: (m: string) => void;
}

const MEDIA_EXT = new Set(["mov", "mp4", "m4v", "webm", "mkv", "avi", "3gp", "m4a", "mp3", "wav", "aac", "aif", "aiff", "caf", "ogg", "oga", "opus", "flac", "amr", "qta"]);

/** 영상·소리 파일인가(바이트 머리, 모르면 확장자) — 사진을 먼저 가린 뒤에 부른다 */
export function isMedia(f: SharedFile): boolean {
  const s = (a: number, b: number) => f.bytes.subarray(a, b).toString("latin1");
  if (["ftyp", "moov", "mdat", "wide"].includes(s(4, 8)) || ["OggS", "fLaC", "caff", "\x1aE\xdf\xa3"].includes(s(0, 4)) || s(0, 3) === "ID3" || s(0, 5) === "#!AMR") return true;
  if (s(0, 4) === "RIFF" && ["WAVE", "AVI "].includes(s(8, 12))) return true;
  if (s(0, 4) === "FORM" && s(8, 11) === "AIF") return true;
  return MEDIA_EXT.has(path.extname(f.name).slice(1).toLowerCase()) && f.bytes.includes(0);
}

const run = (bin: string, args: string[], timeout: number): Promise<string> =>
  new Promise((resolve, reject) => execFile(bin, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (e, out) => (e ? reject(e) : resolve(out))));

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export class ShareMedia {
  private readonly d: MediaDeps;
  private queue: Promise<void> = Promise.resolve();
  constructor(d: MediaDeps) {
    this.d = d;
  }

  async add(job: Omit<MediaJob, "media" | "tries">, files: SharedFile[]): Promise<void> {
    const dir = path.join(this.d.dir, job.threadId);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const media: MediaJob["media"] = [];
    for (const [i, f] of files.entries()) {
      const ext = path.extname(f.name).slice(1).toLowerCase();
      const file = `${i}.${MEDIA_EXT.has(ext) ? ext : "bin"}`;
      await writeFile(path.join(dir, file), f.bytes, { mode: 0o600 });
      media.push({ file, name: f.name });
    }
    await writeFile(path.join(dir, "job.json"), JSON.stringify({ ...job, media, tries: 0 } satisfies MediaJob), { mode: 0o600 });
  }

  /** 하나씩 차례로. done 이 끝나면 일 폴더를 지운다 */
  start(threadId: string, done: (job: MediaJob, r: MediaResult) => void): Promise<void> {
    this.queue = this.queue.then(() => this.work(threadId, done)).catch((e: unknown) => this.d.log?.(`[otto-core] 공유 영상·소리 처리 실패 — ${e instanceof Error ? e.message.slice(0, 200) : "?"}`));
    return this.queue;
  }

  /** 켤 때: 남은 일 이어서 */
  async resume(done: (job: MediaJob, r: MediaResult) => void): Promise<number> {
    const ids = (await readdir(this.d.dir).catch(() => [] as string[])).filter((x) => /^[\w-]+$/.test(x));
    for (const id of ids) void this.start(id, done);
    return ids.length;
  }

  private async work(threadId: string, done: (job: MediaJob, r: MediaResult) => void): Promise<void> {
    const dir = path.join(this.d.dir, threadId);
    const jobFile = path.join(dir, "job.json");
    let job: MediaJob;
    try {
      job = JSON.parse(await readFile(jobFile, "utf8")) as MediaJob;
    } catch (e) {
      await rm(dir, { recursive: true, force: true }); // 쓰다 만 일
      throw e;
    }
    const r: MediaResult = { attachments: [], notes: [] };
    // i18n-ignore-start — 모델이 읽는 글
    if (job.tries >= MAX_TRIES) r.notes.push(`${job.media.map((m) => m.name).join(", ")}: 여러 번 해도 처리하지 못함`);
    else {
      await writeFile(jobFile, JSON.stringify({ ...job, tries: job.tries + 1 }), { mode: 0o600 });
      for (const [i, m] of job.media.entries()) await this.one(dir, m, i, Math.max(2, Math.floor(FRAMES / job.media.length)), r);
    }
    // i18n-ignore-end
    done(job, r);
    await rm(dir, { recursive: true, force: true });
  }

  private async one(dir: string, m: MediaJob["media"][number], i: number, frames: number, r: MediaResult): Promise<void> {
    const src = path.join(dir, m.file);
    const ffmpeg = this.d.ffmpeg ?? "/opt/homebrew/bin/ffmpeg";
    // 파일 안의 목록·주소를 따라 바깥을 읽지 않게 file 만 허용
    const input = ["-v", "error", "-protocol_whitelist", "file", "-i", src];
    // i18n-ignore-start — 모델이 읽는 글
    let info: { streams?: { codec_type?: string; disposition?: { attached_pic?: number } }[]; format?: { duration?: string } };
    try {
      info = JSON.parse(await run(this.d.ffprobe ?? "/opt/homebrew/bin/ffprobe", ["-v", "error", "-protocol_whitelist", "file", "-show_entries", "format=duration:stream=codec_type:stream_disposition=attached_pic", "-of", "json", src], 60_000)) as typeof info;
    } catch {
      r.notes.push(`${m.name}: 열지 못함`);
      return;
    }
    const sec = Number(info.format?.duration) || 0;
    const video = info.streams?.some((s) => s.codec_type === "video" && !s.disposition?.attached_pic) ?? false;
    const audio = info.streams?.some((s) => s.codec_type === "audio") ?? false;
    r.notes.push(`${m.name}: ${video ? "영상" : "소리"} ${clock(sec)}`);
    const base = m.name.replace(/\.[^.]*$/, "");
    const before = r.attachments.length;
    if (video)
      for (let k = 0; k < frames; k++) {
        const at = (sec * (k + 0.5)) / frames;
        const out = path.join(dir, `f${i}-${k}.jpg`);
        try {
          await run(ffmpeg, ["-y", "-ss", at.toFixed(2), ...input, "-frames:v", "1", "-vf", "scale=w=1280:h=1280:force_original_aspect_ratio=decrease", "-q:v", "4", out], 120_000);
          r.attachments.push({ kind: "image", name: `${base} ${clock(at).replace(":", "분")}초.jpg`, mime: "image/jpeg", data: (await readFile(out)).toString("base64") });
        } catch {
          /* 그 장면만 건너뜀 */
        }
      }
    if (video && r.attachments.length === before) r.notes.push(`${m.name}: 장면을 뽑지 못함`);
    if (!audio) {
      r.notes.push(`${m.name}: 소리 없음`);
      return;
    }
    try {
      const wav = path.join(dir, `a${i}.m4a`);
      await run(ffmpeg, ["-y", ...input, "-map", "0:a:0", "-vn", "-ac", "1", "-ar", "16000", "-c:a", "aac", "-b:a", "48k", wav], 15 * 60_000);
      const text = (await this.d.transcribe(wav)).trim();
      if (text) r.attachments.push({ kind: "text", name: `${base} 받아쓴 글.txt`, text: text.length > MAX_TRANSCRIPT ? `${text.slice(0, MAX_TRANSCRIPT)}\n(잘림)` : text });
      else r.notes.push(`${m.name}: 말소리 없음`);
    } catch (e) {
      this.d.log?.(`[otto-core] 공유 소리 받아쓰기 실패 — ${e instanceof Error ? e.message.slice(0, 200) : "?"}`);
      r.notes.push(`${m.name}: 소리를 받아쓰지 못함`);
    }
    // i18n-ignore-end
  }
}
