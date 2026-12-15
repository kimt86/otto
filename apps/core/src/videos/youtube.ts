// yt-dlp 로 채널의 최근 영상 목록·영상 정보·자막을 받는다(아카디브 akadiv/sources/youtube.py 를 옮김, 2026-11-10).
// 자막 고르기·json3 풀기·쇼츠 판정은 아카디브 규칙 그대로.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { t as tr } from "../i18n.ts";

// lang=ko: 제목·설명을 한국어(원어가 한국어면 원문)로 받는다. 기본값이면 영어 자동번역 제목이 섞여 나온다.
export const YTDLP_BASE = ["--extractor-args", "youtube:lang=ko", "--sleep-requests", "1", "--no-progress"];

/** 시간이 지나도 풀리지 않는 오류 → 다시 해도 같다 */
export const PERMANENT_ERRORS = ["members-only", "Join this channel", "Private video", "This video has been removed", "Video unavailable", "confirm your age"];
/** 아직 공개 전인 프리미어/라이브 */
export const NOT_YET = ["Premieres in", "This live event will begin", "is_upcoming"];

export class YtDlpError extends Error {}

export type Run = (args: string[], timeoutMs: number) => Promise<string>;

/** 실제 yt-dlp 실행(PATH 의 yt-dlp). 실패면 stderr 끝부분을 담은 YtDlpError */
export const runYtDlp =
  (bin = "yt-dlp"): Run =>
  (args, timeoutMs) =>
    new Promise((resolve, reject) => {
      execFile(bin, [...YTDLP_BASE, ...args], { timeout: timeoutMs, maxBuffer: 256 * 1024 * 1024, encoding: "utf8" }, (err, stdout, stderr) => {
        if (err) {
          const msg = (stderr || stdout || err.message).trim();
          reject(new YtDlpError(msg.slice(-1500)));
        } else resolve(stdout);
      });
    });

/** 핸들(@ 뒤) 또는 채널 ID(UC…)로 채널 주소 */
export function channelUrl(handle: string): string {
  if (/^UC[\w-]{22}$/.test(handle)) return `https://www.youtube.com/channel/${handle}`;
  return `https://www.youtube.com/@${encodeURIComponent(handle)}`;
}

/** 「@핸들」·채널 주소·UC… 를 핸들로(모르면 null) */
export function handleOf(text: string): string | null {
  const t = text.trim();
  const uc = /youtube\.com\/channel\/(UC[\w-]{22})/.exec(t) ?? /^(UC[\w-]{22})$/.exec(t);
  let h: string;
  if (uc) h = uc[1]!;
  else {
    const m = /youtube\.com\/@([^/?#\s]+)/.exec(t);
    try {
      h = decodeURIComponent(m ? m[1]! : t);
    } catch {
      h = m ? m[1]! : t;
    }
    h = h.replace(/^@/, "").trim();
  }
  return h && /^[\p{L}\p{N}_.\-·]{1,100}$/u.test(h) ? h : null;
}

/** 영상 주소·ID → 11자 영상 ID(모르면 null): watch?v= · youtu.be/ · shorts/ · live/ · embed/ · ID 그대로 */
export function videoIdOf(text: string): string | null {
  const t = text.trim();
  if (/^[\w-]{11}$/.test(t)) return t;
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  let id: string | null = null;
  if (host === "youtu.be") id = u.pathname.split("/")[1] ?? null;
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (u.pathname === "/watch") id = u.searchParams.get("v");
    else {
      const m = /^\/(shorts|live|embed|v)\/([^/?#]+)/.exec(u.pathname);
      id = m ? m[2]! : null;
    }
  }
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

/** 링크로 맡긴 유튜브 밖 영상의 열쇠(O-61): 「u-」 + 정리한 주소 sha256 앞 9자(16진) — 유튜브 ID 꼴(/^[\w-]{11}$/)과 같은 길이라 썸네일·글 경로가 그대로 받는다 */
export const LINK_KEY = /^u-[0-9a-f]{9}$/;
export const isLinkKey = (id: string): boolean => LINK_KEY.test(id);

/** 주소 뒤 추적 값(공유 단추가 붙임) — 같은 영상이 다른 열쇠가 되지 않게 뺀다 */
const TRACKING = /^(utm_\w+|igsh|igshid|si|fbclid|gclid|feature|share_id|_r|_t|ref|ref_src|ref_url|s|t)$/i;

/** 사설·로컬 주소(yt-dlp 가 이 맥 안쪽을 부르지 않게) */
function privateHost(host: string): boolean {
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".localhost") || host.endsWith(".internal") || !host.includes(".")) return true;
  const m = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(host);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  return host.startsWith("[");
}

/** 글(공유 글처럼 앞뒤에 말이 붙어도 됨)에서 http(s) 주소 하나를 꺼내 정리한다: 호스트 소문자·# 뒤·추적 값·끝 / 를 뺀다. 못 읽거나 로컬 주소면 null */
export function normalizeVideoUrl(text: string): string | null {
  const t = text.trim();
  const m = /https?:\/\/[^\s<>"'「」]+/i.exec(t);
  const raw = m ? m[0].replace(/[),.!?;:]+$/, "") : /^[\w-]+(\.[\w-]+)+\/\S*$/.test(t) ? `https://${t}` : null;
  if (!raw) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password || privateHost(u.hostname.toLowerCase())) return null;
  u.hash = "";
  for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
  if (u.pathname.length > 1 && u.pathname.endsWith("/")) u.pathname = u.pathname.replace(/\/+$/, "");
  return u.toString();
}

/** 정리한 주소 → 열쇠 「u-xxxxxxxxx」 */
export const linkKeyOf = (normalizedUrl: string): string => `u-${createHash("sha256").update(normalizedUrl).digest("hex").slice(0, 9)}`;

/** 링크 하나 → 유튜브(ID 그대로·예전과 같음) 또는 다른 영상(열쇠·정리한 주소). 영상 주소로 못 읽으면 null */
export function parseVideoLink(text: string): { kind: "youtube"; id: string; url: string } | { kind: "url"; id: string; url: string } | null {
  const t = text.trim();
  const yid = videoIdOf(t) ?? (/https?:\/\//i.test(t) ? videoIdOf(/https?:\/\/[^\s<>"']+/i.exec(t)![0]) : null);
  if (yid) return { kind: "youtube", id: yid, url: `https://www.youtube.com/watch?v=${yid}` };
  const url = normalizeVideoUrl(t);
  if (!url) return null;
  return { kind: "url", id: linkKeyOf(url), url };
}

export interface FlatEntry {
  id?: string;
  title?: string;
  duration?: number | null;
  live_status?: string | null;
  url?: string;
}

/** 채널의 최근 영상 n개(목록만 — 자막·영상은 받지 않음) */
export async function listChannel(run: Run, handle: string, n: number): Promise<{ entries: FlatEntry[]; channel: string | undefined; uploaderId: string | undefined }> {
  const data = JSON.parse(await run(["--flat-playlist", "-I", `1:${n}`, "-J", channelUrl(handle) + "/videos"], 120_000)) as {
    entries?: (FlatEntry | null)[];
    channel?: string;
    uploader?: string;
    uploader_id?: string;
    title?: string;
  };
  return {
    entries: (data.entries ?? []).filter((e): e is FlatEntry => !!e),
    channel: data.channel ?? data.uploader ?? data.title?.replace(/ - .*$/, ""),
    uploaderId: data.uploader_id,
  };
}

/** 설정 화면 채널 더하기: {handle, name, latest} */
export async function lookupChannel(run: Run, text: string): Promise<{ handle: string; name: string; latest: string | null }> {
  let handle = handleOf(text);
  if (!handle) throw new YtDlpError(tr("coreWork.workVideoBadHandle"));
  const l = await listChannel(run, handle, 1);
  if (handle.startsWith("UC") && l.uploaderId) handle = l.uploaderId.replace(/^@/, "");
  return { handle, name: l.channel ?? handle, latest: l.entries[0]?.title ?? null };
}

export interface VideoInfo {
  id: string;
  title?: string;
  description?: string;
  duration?: number;
  upload_date?: string;
  live_status?: string | null;
  channel?: string;
  /** 유튜브 밖(인스타·틱톡 등)은 channel 이 없고 uploader 만 있기도 하다 */
  uploader?: string;
  uploader_id?: string;
  /** yt-dlp 추출기 이름(Instagram·TikTok·Vimeo…) — 글 머리말 site */
  extractor_key?: string;
  extractor?: string;
  thumbnail?: string;
  timestamp?: number;
  language?: string | null;
  width?: number | null;
  height?: number | null;
  webpage_url?: string;
  subtitles?: Record<string, unknown>;
  automatic_captions?: Record<string, unknown>;
}

/** 영상 정보(-J). 원문 JSON 도 함께(자막 받기에 그대로 넘김). 유튜브 ID 또는 아무 영상 주소(O-61) */
export async function fetchInfo(run: Run, idOrUrl: string): Promise<{ info: VideoInfo; raw: string }> {
  const target = /^https?:\/\//i.test(idOrUrl) ? idOrUrl : `https://www.youtube.com/watch?v=${idOrUrl}`;
  // 재생 목록 주소(인스타 여러 장 글 등)면 첫 영상만
  const raw = await run(["--skip-download", "--no-playlist", "-J", target], 300_000);
  return { info: JSON.parse(raw) as VideoInfo, raw };
}

/** [kind, lang] — 한국어 수동 → 한국어 자동 → 원어 자막 순(아카디브 choose_subtitle) */
export function chooseSubtitle(info: Pick<VideoInfo, "subtitles" | "automatic_captions" | "language">): ["manual" | "auto", string] | null {
  const subs = Object.keys(info.subtitles ?? {}).filter((k) => k !== "live_chat");
  const auto = Object.keys(info.automatic_captions ?? {});
  const lang = (info.language ?? "").split("-")[0]!;
  for (const k of subs) if (k === "ko" || k.startsWith("ko-")) return ["manual", k];
  if (auto.includes("ko-orig")) return ["auto", "ko-orig"];
  if (lang === "ko" && auto.includes("ko")) return ["auto", "ko"];
  // 한국어가 아닌 영상: 기계 번역보다 원어 자막이 정확하다. 글은 어차피 한국어로 쓴다.
  if (lang) {
    for (const k of subs) if (k.split("-")[0] === lang) return ["manual", k];
    if (auto.includes(`${lang}-orig`)) return ["auto", `${lang}-orig`];
  }
  for (const k of auto) if (k.endsWith("-orig")) return ["auto", k];
  if (auto.includes("ko")) return ["auto", "ko"];
  if (subs.length) return ["manual", subs[0]!];
  return null;
}

/** 유튜브 밖 영상(O-61): 유튜브 규칙으로 못 고르면 자동 자막 중 한국어 → 원어 → 첫 것 */
export function chooseSubtitleAny(info: Pick<VideoInfo, "subtitles" | "automatic_captions" | "language">): ["manual" | "auto", string] | null {
  const c = chooseSubtitle(info);
  if (c) return c;
  const auto = Object.keys(info.automatic_captions ?? {}).filter((k) => k !== "live_chat");
  if (!auto.length) return null;
  const lang = (info.language ?? "").split("-")[0]!;
  const pick = auto.find((k) => k === "ko" || k.startsWith("ko-")) ?? (lang ? auto.find((k) => k.split("-")[0] === lang) : undefined) ?? auto[0]!;
  return ["auto", pick];
}

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&apos;": "'", "&nbsp;": " " };

/** WebVTT·SRT 자막 → 글. 머리·NOTE·STYLE·번호·시각 줄·태그를 빼고, 바로 앞과 같은 줄(흘러가는 자막의 겹침)은 뺀다 */
export function vttToText(raw: string): string {
  const out: string[] = [];
  let prev: string | null = null;
  const blocks = raw.replace(/\r\n?/g, "\n").replace(/^\uFEFF/, "").split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split("\n");
    const head = lines[0]?.trim() ?? "";
    if (/^WEBVTT/.test(head) || /^(NOTE|STYLE|REGION)\b/.test(head)) continue;
    for (const line of lines) {
      const l = line.trim();
      if (!l || /^\d+$/.test(l) || l.includes("-->")) continue;
      const text = l
        .replace(/<[^>]*>/g, "")
        .replace(/\{\\[^}]*\}/g, "")
        .replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (e) => ENTITIES[e] ?? e)
        .replace(/\s+/g, " ")
        .trim();
      if (text && text !== prev) {
        out.push(text);
        prev = text;
      }
    }
  }
  return out.join("\n");
}

/** YouTube json3 자막 → 글. 이벤트마다 한 줄, 바로 앞과 같은 줄은 뺀다 */
export function json3ToText(raw: string): string {
  const lines: string[] = [];
  let prev: string | null = null;
  const events = (JSON.parse(raw) as { events?: { segs?: { utf8?: string }[] }[] }).events ?? [];
  for (const ev of events) {
    const text = (ev.segs ?? []).map((s) => s.utf8 ?? "").join("").replace(/\n/g, " ").trim();
    if (text && text !== prev) {
      lines.push(text);
      prev = text;
    }
  }
  return lines.join("\n");
}

export function isShort(info: Pick<VideoInfo, "webpage_url" | "width" | "height" | "duration">, entryUrl?: string): boolean {
  if ((entryUrl ?? "").includes("/shorts/") || (info.webpage_url ?? "").includes("/shorts/")) return true;
  const { width: w, height: h } = info;
  return !!(w && h && h > w && (info.duration ?? 0) <= 180);
}

/** 고른 자막을 받아 글로. 유튜브는 json3(예전 그대로), 다른 곳은 vtt/srt(O-61) */
export async function downloadSubtitle(run: Run, infoRaw: string, kind: "manual" | "auto", lang: string, format: "json3" | "vtt" = "json3"): Promise<string> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "otto-video-"));
  try {
    const infoPath = path.join(tmp, "info.json");
    fs.writeFileSync(infoPath, infoRaw);
    const flag = kind === "manual" ? "--write-subs" : "--write-auto-subs";
    await run(["--load-info-json", infoPath, "--skip-download", flag, "--sub-langs", lang, "--sub-format", format === "json3" ? "json3" : "vtt/srt/best", "-o", `${tmp}/sub.%(ext)s`], 300_000);
    const file = fs.readdirSync(tmp).find((f) => f.startsWith("sub.") && (format === "json3" ? f.endsWith(".json3") : /\.(vtt|srt|json3|ttml|srv\d|ass)$/.test(f)));
    if (!file) throw new YtDlpError(tr("coreWork.workVideoNoSubFile", { kind, lang }));
    const text = fs.readFileSync(path.join(tmp, file), "utf8");
    return file.endsWith(".json3") ? json3ToText(text) : vttToText(text);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * 받아쓰기용 소리 받기(O-61): 자막이 없는 영상. ffmpeg 없이 되게 다시 담지(-x) 않고 소리만 있는 형식 → 없으면 낮은 화질 영상(Soniox 는 m4a·webm·mp4 다 받음).
 * dir 안에 audio.<ext> 를 만들고 그 경로를 돌려준다. 지우는 것은 부른 쪽.
 */
export async function downloadAudio(run: Run, infoRaw: string, dir: string, timeoutMs = 30 * 60_000): Promise<string> {
  fs.mkdirSync(dir, { recursive: true });
  const infoPath = path.join(dir, "info.json");
  fs.writeFileSync(infoPath, infoRaw);
  await run(["--load-info-json", infoPath, "-f", "bestaudio[ext=m4a]/bestaudio/best[height<=480]/best", "--no-playlist", "-o", `${dir}/audio.%(ext)s`], timeoutMs);
  const file = fs.readdirSync(dir).find((f) => f.startsWith("audio.") && !f.endsWith(".part") && !f.endsWith(".ytdl"));
  if (!file) throw new YtDlpError(tr("coreWork.workVideoNoAudio"));
  return path.join(dir, file);
}
