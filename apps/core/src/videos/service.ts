// 「영상 글」(2026-11-10 아카디브에서 옮김 — 사용자 「새로 올라온 영상 제목과 썸네일만 보여주고, 고른 것만 글로 생성」).
// - 채널마다 정해진 시각(channels.ts 일정)에 최근 영상 15개 목록만 받는다(자막·영상은 받지 않음, 글을 자동으로 쓰지 않음).
// - 사용자가 「글로 만들기」를 누른 영상만 글로(누름 = 승인, 바깥에 쓰는 것 없음 — 글 폴더에 파일만). 한 번에 하나씩 차례로.
// - 글은 ~/video-blog 에 아카디브와 같은 형식으로(이미 있는 글과 섞여 읽힘).
// 상태 파일(data/videos): latest.json(채널별 최근 영상 — 처음 켤 때 아카디브 state/youtube_latest.json 을 가져옴) · runs.json(채널별 마지막 회차) · jobs.json(글 만들기 기록).
import fs from "node:fs";
import path from "node:path";
import { t as tr } from "../i18n.ts";
import { ChannelStore, latestSlot, nextSlot, type Channel, type ChannelFile, type VideoMode } from "./channels.ts";
import type { VideoModel } from "./claude.ts";
import { countPostsBetween } from "./count.ts";
import { PostLibrary, type PostMeta } from "./library.ts";
import { VideoError, watchVideo, type WatchOptions, type WatchResult } from "./watch.ts";
import { AUTO_PROMPT, SYSTEM_PROMPT, autoPrompt, parseAuto, parsePost, savePost, userPrompt, videoAddendum, WriteError, type Material } from "./writer.ts";
import { chooseSubtitle, downloadSubtitle, fetchInfo, listChannel, lookupChannel, NOT_YET, PERMANENT_ERRORS, YtDlpError, type Run, type VideoInfo } from "./youtube.ts";

export const LATEST_N = 15;
const RETRY_AFTER_MS = 15 * 60_000;
const SLOT_RETRIES = 3;

export interface LatestVideo {
  id: string;
  title: string;
  duration: number | null;
  rank: number;
  /** 처음 본 때(ISO, 분까지) */
  seen: string;
}
type LatestFile = Record<string, { name: string; at: string; videos: LatestVideo[] }>;

export interface ChannelRun {
  lastSlot: string | null;
  lastRunAt?: string;
  error?: string | null;
  fails?: number;
  retryAt?: string | null;
  newCount?: number;
}

export type JobStatus = "queued" | "running" | "failed" | "done";
export interface Job {
  videoId: string;
  title: string;
  channelId: string;
  channel: string;
  mode: VideoMode;
  status: JobStatus;
  /** 지금 하는 단계(사람 말) */
  step: string;
  error: string | null;
  requestedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  post: { folder: string; file: string } | null;
  /** auto 가 고른 것·영상 분석 실패로 자막만 쓴 것 등 */
  note: string | null;
}

export interface VideoRow extends LatestVideo {
  channelId: string;
  channel: string;
  post: { folder: string; file: string; title: string } | null;
  job: Job | null;
}

export interface VideoBlogDeps {
  dataDir: string;
  /** 글 폴더(~/video-blog) */
  postsDir: string;
  /** 아카디브 저장소(처음 한 번 채널·최근 목록 가져오기 — 읽기만). 없으면 빈 채로 시작 */
  akadivDir?: string;
  run: Run;
  model: VideoModel;
  models: { write: string; decide: string };
  /** 감사 로그 */
  audit: (actor: string, action: string, target: string, detail: unknown) => void;
  /** 화면에 알림(videos.updated) */
  notify: (data: unknown) => void;
  watch?: (url: string, workRoot: string, o?: WatchOptions) => Promise<WatchResult>;
  log?: (m: string) => void;
  now?: () => Date;
}

const minuteIso = (d: Date) => isoMinute(d);
function isoMinute(d: Date): string {
  const off = -d.getTimezoneOffset();
  const p = (n: number) => String(Math.trunc(Math.abs(n))).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}${off >= 0 ? "+" : "-"}${p(off / 60)}:${p(off % 60)}`;
}

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return fallback;
  }
}
function writeJson(file: string, v: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(v, null, 2) + "\n");
  fs.renameSync(tmp, file);
}

export class VideoBlog {
  readonly channels: ChannelStore;
  readonly library: PostLibrary;
  private readonly dir: string;
  private readonly latestFile: string;
  private readonly runsFile: string;
  private readonly jobsFile: string;
  readonly workDir: string;
  readonly thumbDir: string;
  private jobs: Job[];
  private ticking = false;
  private working = false;
  /** 지금 목록 받는 채널(화면 「받는 중」) */
  refreshing = new Set<string>();
  private readonly now: () => Date;
  private readonly log: (m: string) => void;

  private readonly d: VideoBlogDeps;
  constructor(d: VideoBlogDeps) {
    this.d = d;
    this.dir = path.join(d.dataDir, "videos");
    this.latestFile = path.join(this.dir, "latest.json");
    this.runsFile = path.join(this.dir, "runs.json");
    this.jobsFile = path.join(this.dir, "jobs.json");
    this.workDir = path.join(this.dir, "work");
    this.thumbDir = path.join(this.dir, "thumbs");
    this.channels = new ChannelStore(this.dir, d.akadivDir ? path.join(d.akadivDir, "settings.json") : undefined);
    this.library = new PostLibrary(d.postsDir);
    this.now = d.now ?? (() => new Date());
    this.log = d.log ?? (() => {});
    // 작업 목록은 처음부터 읽어 둔다(뒤 작업이 꺼진 미리 보기에서도 「만드는 중」이 보이게). 끊긴 일 정리는 init() 이 한다
    this.jobs = readJson<Job[]>(this.jobsFile, []);
  }

  /** 처음 켤 때: 채널·최근 목록 가져오기, 끊긴 일 정리, 남은 차례 이어 하기 */
  init(): { importedChannels: number | null; importedLatest: boolean } {
    const importedChannels = this.channels.init();
    let importedLatest = false;
    if (!fs.existsSync(this.latestFile) && this.d.akadivDir) {
      const src = path.join(this.d.akadivDir, "state", "youtube_latest.json");
      if (fs.existsSync(src)) {
        writeJson(this.latestFile, readJson<LatestFile>(src, {}));
        importedLatest = true;
      }
    }
    this.jobs = readJson<Job[]>(this.jobsFile, []);
    let changed = false;
    for (const j of this.jobs)
      if (j.status === "running") {
        Object.assign(j, { status: "failed", step: "", error: tr("coreWork.workVideoRestarted"), finishedAt: new Date().toISOString() });
        changed = true;
      }
    if (changed) this.saveJobs();
    // 하루 넘은 작업 폴더(비정상 종료로 남은 프레임) 지우기
    try {
      for (const n of fs.readdirSync(this.workDir)) {
        const p = path.join(this.workDir, n);
        if (Date.now() - fs.statSync(p).mtimeMs > 86_400_000) fs.rmSync(p, { recursive: true, force: true });
      }
    } catch {
      /* 폴더 없음 */
    }
    void this.pump();
    return { importedChannels, importedLatest };
  }

  // ── 상태 읽기 ─────────────────────────────

  settings(): ChannelFile {
    return this.channels.read();
  }

  runs(): Record<string, ChannelRun> {
    return readJson<Record<string, ChannelRun>>(this.runsFile, {});
  }

  private setRun(id: string, patch: Partial<ChannelRun>): void {
    const r = this.runs();
    r[id] = { lastSlot: null, ...r[id], ...patch };
    writeJson(this.runsFile, r);
  }

  /** 받아 둔 영상 — 처음 본 순서 최신부터(아카디브 latest()) + 글·작업 상태 */
  videos(): VideoRow[] {
    const latest = readJson<LatestFile>(this.latestFile, {});
    const names = new Map(this.settings().channels.map((c) => [c.id, c.name]));
    const posts = this.library.byVideo();
    const jobs = new Map(this.jobs.map((j) => [j.videoId, j]));
    const rows: VideoRow[] = [];
    for (const [cid, c] of Object.entries(latest)) {
      if (!names.has(cid)) continue; // 지운 채널
      for (const v of c.videos ?? []) {
        const p = posts.get(v.id);
        rows.push({ ...v, channelId: cid, channel: names.get(cid) ?? c.name, post: p ? { folder: p.folder, file: p.file, title: p.title } : null, job: jobs.get(v.id) ?? null });
      }
    }
    return rows.sort((a, b) => (a.seen === b.seen ? a.rank - b.rank : b.seen.localeCompare(a.seen)));
  }

  jobList(): Job[] {
    return [...this.jobs];
  }

  posts(): PostMeta[] {
    return this.library.list();
  }

  /** 기간(양 끝 포함, YYYY-MM-DD) 안에 만든 글 수 — 계획 셈(U26) */
  countPosts(from: string, to: string): number {
    return countPostsBetween(this.library.list(), from, to);
  }

  /** 채널마다 일정 설명·다음 시각·마지막 결과 */
  channelStatus(): { id: string; next: string | null; lastRunAt: string | null; error: string | null; refreshing: boolean }[] {
    const runs = this.runs();
    const now = this.now();
    return this.settings().channels.map((c) => {
      const n = c.enabled ? nextSlot(c, now) : null;
      return { id: c.id, next: n ? minuteIso(n) : null, lastRunAt: runs[c.id]?.lastRunAt ?? null, error: runs[c.id]?.error ?? null, refreshing: this.refreshing.has(c.id) };
    });
  }

  // ── 채널 설정 ─────────────────────────────

  saveSettings(next: ChannelFile, actor = "me"): ChannelFile {
    const before = this.settings();
    this.channels.save(next);
    const latest = readJson<LatestFile>(this.latestFile, {});
    const ids = new Set(next.channels.map((c) => c.id));
    let pruned = false;
    for (const k of Object.keys(latest))
      if (!ids.has(k)) {
        delete latest[k];
        pruned = true;
      }
    if (pruned) writeJson(this.latestFile, latest);
    this.d.audit(actor, "videos.channels.save", "videos", {
      paused: next.paused,
      channels: next.channels.map((c) => ({ id: c.id, name: c.name, enabled: c.enabled, mode: c.mode, every: c.every, times: c.times, days: c.days })),
      before: before.channels.length,
    });
    this.d.notify({ kind: "channels" });
    return this.settings();
  }

  lookup(text: string): Promise<{ handle: string; name: string; latest: string | null }> {
    return lookupChannel(this.d.run, text);
  }

  // ── 목록 받기 ─────────────────────────────

  /** 채널 하나의 최근 영상 목록만 받는다. 돌려주는 값: 새로 본 영상 수 */
  async refreshChannel(ch: Channel): Promise<number> {
    this.refreshing.add(ch.id);
    this.d.notify({ kind: "refresh", channelId: ch.id, refreshing: true });
    try {
      const { entries } = await listChannel(this.d.run, ch.handle, LATEST_N);
      const now = minuteIso(this.now());
      const all = readJson<LatestFile>(this.latestFile, {});
      const old = new Map((all[ch.id]?.videos ?? []).map((v) => [v.id, v]));
      let fresh = 0;
      const videos: LatestVideo[] = [];
      entries.forEach((e, i) => {
        if (!e.id || e.live_status === "is_upcoming" || e.live_status === "is_live") return;
        if (!old.has(e.id)) fresh++;
        videos.push({ id: e.id, title: e.title || e.id, duration: typeof e.duration === "number" ? e.duration : null, rank: i, seen: old.get(e.id)?.seen ?? now });
      });
      all[ch.id] = { name: ch.name, at: now, videos };
      writeJson(this.latestFile, all);
      return fresh;
    } finally {
      this.refreshing.delete(ch.id);
      this.d.notify({ kind: "refresh", channelId: ch.id, refreshing: false });
    }
  }

  /** 15초마다: 예약 시각이 지난 채널 목록 받기(놓친 시각은 한 번으로 합침, 처음 보는 채널은 다음 시각부터) */
  async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const s = this.settings();
      if (s.paused) return;
      for (const ch of s.channels) {
        if (!ch.enabled) continue;
        const now = this.now();
        const slot = latestSlot(ch, now);
        if (!slot) continue;
        const st = this.runs()[ch.id];
        if (!st?.lastSlot) {
          this.setRun(ch.id, { lastSlot: minuteIso(slot) });
          continue;
        }
        if (slot.getTime() <= new Date(st.lastSlot).getTime()) continue;
        if (st.retryAt && now < new Date(st.retryAt)) continue;
        await this.runChannel(ch, slot);
      }
    } finally {
      this.ticking = false;
    }
  }

  private async runChannel(ch: Channel, slot: Date | null): Promise<void> {
    const at = this.now();
    try {
      const n = await this.refreshChannel(ch);
      if (n) this.log(`[videos] ${ch.name}: 새 영상 ${n}개`);
      this.setRun(ch.id, { ...(slot ? { lastSlot: minuteIso(slot) } : {}), lastRunAt: at.toISOString(), error: null, fails: 0, retryAt: null, newCount: n });
      if (n) this.d.notify({ kind: "latest", channelId: ch.id, fresh: n });
    } catch (e) {
      const msg = tr("coreWork.workVideoListFailed", { detail: (e instanceof Error ? e.message : String(e)).slice(-300) });
      this.log(`[videos] ${ch.name} ${msg}`);
      const fails = (this.runs()[ch.id]?.fails ?? 0) + 1;
      if (slot && fails < SLOT_RETRIES) this.setRun(ch.id, { lastRunAt: at.toISOString(), error: msg, fails, retryAt: new Date(at.getTime() + RETRY_AFTER_MS).toISOString() });
      else this.setRun(ch.id, { ...(slot ? { lastSlot: minuteIso(slot) } : {}), lastRunAt: at.toISOString(), error: msg, fails: 0, retryAt: null });
      this.d.notify({ kind: "refresh", channelId: ch.id, error: msg });
    }
  }

  /** 「지금 확인」: 켜진 채널(또는 하나) 목록 바로 받기 */
  async refreshNow(channelId?: string, actor = "me"): Promise<void> {
    const chs = this.settings().channels.filter((c) => (channelId ? c.id === channelId : c.enabled));
    this.d.audit(actor, "videos.refresh", channelId ?? "all", { channels: chs.map((c) => c.name) });
    for (const ch of chs) await this.runChannel(ch, null);
  }

  // ── 글 만들기 ─────────────────────────────

  /** 「글로 만들기」(사용자가 누름 = 승인). 이미 글이 있거나 차례에 있으면 그 상태를 돌려준다 */
  request(videoId: string, actor = "me"): { ok: true; job: Job } | { ok: false; error: "not_found" | "has_post" | "busy"; job?: Job } {
    const row = this.videos().find((v) => v.id === videoId);
    if (!row) return { ok: false, error: "not_found" };
    if (row.post) return { ok: false, error: "has_post" };
    const ch = this.settings().channels.find((c) => c.id === row.channelId)!;
    return this.enqueue({ videoId, title: row.title, channelId: ch.id, channel: ch.name, mode: ch.mode }, actor);
  }

  /**
   * 「링크로 글 만들기」(O-39 도구 「유튜브 → 글」): 받아 둔 목록 밖의 영상도 글로. 채널 이름(글 폴더)은 영상 정보에서 읽는다.
   * 목록에 있는 영상이면 그 채널로, 이미 글이 있으면 has_post.
   */
  requestLink(videoId: string, mode: VideoMode = "auto", actor = "me"): { ok: true; job: Job } | { ok: false; error: "has_post" | "busy"; job?: Job } {
    const row = this.videos().find((v) => v.id === videoId);
    if (row?.post || this.library.byVideo().has(videoId)) return { ok: false, error: "has_post" };
    const ch = row ? this.settings().channels.find((c) => c.id === row.channelId) : undefined;
    return this.enqueue({ videoId, title: row?.title ?? tr("coreWork.workVideoDefaultTitle", { id: videoId }), channelId: ch?.id ?? "", channel: ch?.name ?? "", mode }, actor);
  }

  private enqueue(o: Pick<Job, "videoId" | "title" | "channelId" | "channel" | "mode">, actor: string): { ok: true; job: Job } | { ok: false; error: "busy"; job: Job } {
    const { videoId } = o;
    const prev = this.jobs.find((j) => j.videoId === videoId);
    if (prev && (prev.status === "queued" || prev.status === "running")) return { ok: false, error: "busy", job: prev };
    const job: Job = {
      ...o,
      status: "queued",
      step: tr("coreWork.workVideoStepQueued"),
      error: null,
      requestedAt: new Date().toISOString(),
      startedAt: null,
      finishedAt: null,
      post: null,
      note: null,
    };
    this.jobs = [job, ...this.jobs.filter((j) => j.videoId !== videoId)].slice(0, 200);
    this.saveJobs();
    this.d.audit(actor, "videos.write", videoId, { title: o.title, channel: o.channel || null, mode: o.mode, ...(o.channelId ? {} : { link: true }) });
    this.d.notify({ kind: "job", videoId, status: job.status });
    void this.pump();
    return { ok: true, job };
  }

  private saveJobs(): void {
    writeJson(this.jobsFile, this.jobs);
  }

  private update(job: Job, patch: Partial<Job>): void {
    Object.assign(job, patch);
    this.saveJobs();
    this.d.notify({ kind: "job", videoId: job.videoId, status: job.status, step: job.step });
  }

  /** 차례대로 하나씩 */
  private async pump(): Promise<void> {
    if (this.working) return;
    this.working = true;
    try {
      for (;;) {
        const job = [...this.jobs].reverse().find((j) => j.status === "queued"); // 먼저 누른 것부터
        if (!job) break;
        this.update(job, { status: "running", step: tr("coreWork.workVideoStepInfo"), startedAt: new Date().toISOString() });
        try {
          const out = await this.make(job);
          this.update(job, { status: "done", step: "", finishedAt: new Date().toISOString(), post: out });
          this.d.audit("otto", "videos.write.done", job.videoId, { title: job.title, file: `${out.folder}/${out.file}`, note: job.note });
          this.log(`[videos] 글 만듦: ${job.channel} · ${job.title}`);
        } catch (e) {
          const msg = (e instanceof Error ? e.message : String(e)).slice(0, 600);
          this.update(job, { status: "failed", step: "", error: msg, finishedAt: new Date().toISOString() });
          this.d.audit("otto", "videos.write.failed", job.videoId, { title: job.title, error: msg.slice(0, 300) });
          this.log(`[videos] 글 만들기 실패: ${job.title} — ${msg.slice(0, 200)}`);
        }
      }
    } finally {
      this.working = false;
    }
  }

  /** 아카디브 _fetch → generate → save 를 한 영상에 */
  private async make(job: Job): Promise<{ folder: string; file: string }> {
    const run = this.d.run;
    const url = `https://www.youtube.com/watch?v=${job.videoId}`;
    let info: VideoInfo, raw: string;
    try {
      ({ info, raw } = await fetchInfo(run, job.videoId));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (NOT_YET.some((s) => msg.includes(s))) throw new Error(tr("coreWork.workVideoNotYet"));
      if (PERMANENT_ERRORS.some((s) => msg.includes(s))) throw new Error(tr("coreWork.workVideoCantWrite", { detail: msg.slice(-300) }));
      throw new Error(tr("coreWork.workVideoInfoFailed", { detail: msg.slice(-300) }));
    }
    if (info.live_status === "is_upcoming" || info.live_status === "is_live" || info.live_status === "post_live")
      throw new Error(tr("coreWork.workVideoLive"));
    // 링크로 맡긴 영상: 채널 이름(글 폴더)·제목을 영상 정보에서
    if (!job.channelId) this.update(job, { channel: (info.channel ?? "").trim().slice(0, 40) || tr("coreWork.workVideoDefaultChannel"), title: info.title || job.title });
    const ud = info.upload_date ?? "";
    const published = /^\d{8}$/.test(ud) ? `${ud.slice(0, 4)}-${ud.slice(4, 6)}-${ud.slice(6, 8)}` : minuteIso(this.now()).slice(0, 10);
    const base: Material = {
      videoId: job.videoId,
      group: job.channel,
      title: info.title || job.title,
      url,
      published,
      content: "",
      contentKind: "",
      context: (info.description ?? "").slice(0, 2000),
      frames: [],
      framesDir: null,
      meta: { channel: job.channel, duration: info.duration ?? null, thumbnail: `https://i.ytimg.com/vi/${job.videoId}/hqdefault.jpg` },
    };

    let mode: VideoMode = job.mode;
    let material: Material | null = null;
    let fallback: Material | Error | null = null;
    let watched: WatchResult | null = null;
    try {
      if (mode === "auto") {
        this.update(job, { step: tr("coreWork.workVideoStepSubtitle") });
        const sub = await this.withSubtitle(base, info, raw).catch((e: unknown) => (e instanceof Error ? e : new Error(String(e))));
        this.update(job, { step: tr("coreWork.workVideoStepChoosing") });
        const [m, reason] = await this.decide(base, sub instanceof Error ? "" : sub.content);
        const choice = { mode_choice: "auto", auto_reason: reason };
        this.update(job, { note: tr("coreWork.workVideoAutoNote", { mode: m === "video" ? tr("coreWork.workVideoModeVideo") : tr("coreWork.workVideoModeSubtitle"), reason }) });
        if (m === "subtitle") {
          if (sub instanceof Error) throw sub;
          material = { ...sub, meta: { ...sub.meta, ...choice } };
        } else {
          base.meta = { ...base.meta, ...choice };
          fallback = sub instanceof Error ? sub : { ...sub, meta: { ...sub.meta, ...choice } };
          mode = "video";
        }
      }
      if (!material && mode === "video") {
        this.update(job, { step: tr("coreWork.workVideoStepFrames") });
        try {
          watched = await (this.d.watch ?? watchVideo)(url, this.workDir);
          material = {
            ...base,
            content: watched.transcript || "(자막 없음 — 화면만으로 작성)", // i18n-ignore — 모델 재료 글(userPrompt 에 들어감)
            contentKind: "유튜브 영상의 타임스탬프 자막과 장면 프레임 이미지", // i18n-ignore — 모델 재료 글(userPrompt 에 들어감)
            frames: watched.frames,
            framesDir: watched.framesDir,
            meta: { ...base.meta, analysis: "video", frames: watched.frames.length },
          };
        } catch (e) {
          if (!(e instanceof VideoError)) throw e;
          const note = tr("coreWork.workVideoAnalysisFailed");
          this.log(`[videos] ${job.title} 영상 분석 실패, 자막으로: ${e.message.slice(0, 200)}`);
          this.update(job, { note: `${note} (${e.message.slice(0, 120)})` });
          if (fallback instanceof Error) throw fallback;
          if (fallback) material = { ...fallback, meta: { ...fallback.meta, analysis_note: note } };
          else {
            this.update(job, { step: tr("coreWork.workVideoStepSubtitle") });
            const sub = await this.withSubtitle({ ...base, meta: { ...base.meta, analysis_note: note } }, info, raw);
            material = sub;
          }
        }
      }
      if (!material) {
        this.update(job, { step: tr("coreWork.workVideoStepSubtitle") });
        material = await this.withSubtitle(base, info, raw);
      }

      this.update(job, { step: material.frames.length ? tr("coreWork.workVideoStepWritingFrames", { count: material.frames.length }) : tr("coreWork.workVideoStepWriting") });
      const prompt = userPrompt(material);
      let out: string;
      if (material.frames.length && material.framesDir) {
        out = await this.d.model.askWithFrames(this.d.models.write, SYSTEM_PROMPT + videoAddendum(4), prompt, material.framesDir, 30 * 60_000);
      } else {
        out = await this.d.model.ask(this.d.models.write, SYSTEM_PROMPT, prompt, 15 * 60_000);
      }
      const [title, body] = parsePost(out);
      this.update(job, { step: tr("coreWork.workVideoStepSaving") });
      const file = savePost(material, title, body, this.d.postsDir);
      return { folder: path.basename(path.dirname(file)), file: path.basename(file) };
    } finally {
      if (watched?.workdir) fs.rmSync(watched.workdir, { recursive: true, force: true });
    }
  }

  private async withSubtitle(base: Material, info: VideoInfo, raw: string): Promise<Material> {
    const choice = chooseSubtitle(info);
    // 업로드 직후엔 자동 자막이 아직 없을 수 있다
    if (!choice) throw new WriteError(tr("coreWork.workVideoNoSubtitle"));
    const [kind, lang] = choice;
    let text: string;
    try {
      text = await downloadSubtitle(this.d.run, raw, kind, lang);
    } catch (e) {
      throw new YtDlpError(tr("coreWork.workVideoSubtitleFailed", { detail: (e instanceof Error ? e.message : String(e)).slice(-300) }));
    }
    if (text.length < 200) throw new WriteError(tr("coreWork.workVideoSubtitleShort", { n: text.length }));
    return {
      ...base,
      content: text,
      contentKind: "유튜브 영상 자막" + (kind === "auto" ? " (자동 생성, 오인식이 있을 수 있음)" : ""), // i18n-ignore — 모델 재료 글(userPrompt 에 들어감)
      meta: { ...base.meta, analysis: "subtitle", subtitle: `${kind}:${lang}` },
    };
  }

  /** auto: 영상마다 video/subtitle 고르기(60분 넘으면 묻지 않고 자막, 실패면 자막) */
  private async decide(m: Material, transcript: string): Promise<["video" | "subtitle", string]> {
    const minutes = (Number(m.meta.duration) || 0) / 60;
    if (minutes > 60) return ["subtitle", tr("coreWork.workVideoTooLong", { min: minutes.toFixed(0) })];
    try {
      const out = await this.d.model.ask(this.d.models.decide, AUTO_PROMPT, autoPrompt(m, minutes, transcript), 180_000);
      const r = parseAuto(out);
      if (r) return r;
    } catch (e) {
      this.log(`[videos] auto 판단 실패, 자막으로: ${e instanceof Error ? e.message : String(e)}`);
    }
    return ["subtitle", tr("coreWork.workVideoAutoFailed")];
  }
}
