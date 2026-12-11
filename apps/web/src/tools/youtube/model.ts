// 도구 「유튜브 → 글」(O-39)의 글자 만들기·셈(그리기와 떼어 시험한다). 옛 기록 「영상 글」 앱·렌즈에서 옮겨 왔다.
import type { VideoChannel, VideoJob, VideoMode, VideoPostMeta, VideoRow, VideosData } from "../../api.ts";
import { TOOLS_HASH, toolHash } from "../../nav.ts";

export const MODE_LABEL: Record<VideoMode, string> = { subtitle: "자막", video: "영상", auto: "자동" };
export const MODE_HINT: Record<VideoMode, string> = {
  subtitle: "자막만 읽고 씀 — 빠르고 가벼움(말 위주 영상)",
  video: "영상을 받아 장면까지 보고 씀 — 대표 장면 그림이 들어감, 몇 배 오래 걸림",
  auto: "영상마다 자막·영상 중 하나를 고름(애매하면 자막)",
};
const DAY = "월화수목금토일";

/** 600 → 10:00, 3725 → 1:02:05 */
export function durationText(sec: number | null): string {
  if (!sec || sec < 0) return "";
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
}

/** 처음 본 때 → 「방금」 「3시간 전」 「어제」 「11월 3일」 */
export function seenText(iso: string, now: number): string {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return "";
  const min = Math.floor((now - t) / 60_000);
  if (min < 60) return min < 2 ? "방금" : `${min}분 전`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}시간 전`;
  const d = new Date(t);
  const today = new Date(now);
  const days = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86_400_000);
  if (days === 1) return "어제";
  if (days < 7) return `${days}일 전`;
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
}

/** 일정 한 줄: 「매일 1시간마다」 「평일 06:00, 18:00」 */
export function scheduleText(ch: Pick<VideoChannel, "every" | "times" | "days">): string {
  const ds = [...ch.days].sort();
  const d = ds.length === 7 ? "매일" : ds.join() === "0,1,2,3,4" ? "평일" : ds.join() === "5,6" ? "주말" : ds.map((i) => DAY[i]).join("·");
  if (ch.every) return `${d} ${ch.every % 60 === 0 ? `${ch.every / 60}시간` : `${ch.every}분`}마다`;
  return `${d} ${ch.times.join(", ")}`;
}

/** 「6:00, 18:00」 → ["06:00","18:00"] (틀린 조각이 있으면 null) */
export function parseTimes(text: string): string[] | null {
  const parts = text.split(/[,\s]+/).filter(Boolean);
  const out: string[] = [];
  for (const p of parts) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(p);
    if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
    out.push(`${m[1]!.padStart(2, "0")}:${m[2]}`);
  }
  return [...new Set(out)].sort();
}

/** 글 속 그림 주소(assets/<id>/<파일>) → core 주소. 바깥 주소·다른 모양은 그대로 */
export function assetSrc(folder: string, src: string): string {
  const m = /^assets\/([^/]+)\/([^/]+)$/.exec(src);
  return m ? `/api/videos/assets/${encodeURIComponent(folder)}/${encodeURIComponent(m[1]!)}/${encodeURIComponent(m[2]!)}` : src;
}

/** 영상 썸네일 주소(core 가 i.ytimg.com 에서 한 번 받아 data/videos/thumbs 에 두고 냄 — CSP img-src 'self'). 영상 ID 꼴이 아니면 null */
export const thumbSrc = (id: string | null | undefined): string | null => (id && /^[\w-]{11}$/.test(id) ? `/api/videos/thumb/${id}` : null);

/** 영상 줄의 상태: 글 있음 · 차례 · 만드는 중 · 실패 · 없음 */
export type RowState = "post" | "queued" | "running" | "failed" | "none";
export function rowState(r: VideoRow): RowState {
  if (r.post) return "post";
  const s = r.job?.status;
  return s === "queued" || s === "running" || s === "failed" ? s : "none";
}



// ── 주소(O-39: 도구 안 — 옛 #/records/videos·#/youtube 는 nav.ts 가 이리로 옮겨 적는다) ──
export const YOUTUBE_ID = "youtube";
export const youtubeHash = `${TOOLS_HASH}/${YOUTUBE_ID}`;
export const videoPostHash = (folder: string, file: string) => toolHash(YOUTUBE_ID, "p", folder, file);
/** 도구 주소 뒤 조각 → 열 글(…/p/<채널>/<파일>), 그 밖은 null */
export function postOfPath(path: string[]): { folder: string; file: string } | null {
  const [a, b, c] = path;
  return a === "p" && b && c && path.length === 3 ? { folder: b, file: c } : null;
}

// ── 셈 ──

/** 글이 생긴 날(만든 날, 없으면 올라온 날) */
export const postDate = (p: Pick<VideoPostMeta, "created" | "published">) => (p.created || p.published || "").slice(0, 10);
/** 「2026-12-10」 → 「12월 10일」(모르는 꼴은 그대로) */
export const dayText = (iso: string) => iso.replace(/^\d{4}-(\d\d)-(\d\d)$/, (_m, mm: string, dd: string) => `${Number(mm)}월 ${Number(dd)}일`);
/** 글 본문 → 읽기 지면 글: 머리말·맨 위 제목(지면 표제와 겹침)·「> 원본: …」 줄(지면 머리 한 줄에 있음)을 뺀다 */
export const postBody = (md: string) =>
  md
    .replace(/^\s*---[\s\S]*?---\s*/, "")
    .trimStart()
    .replace(/^#\s+.*\n+/, "")
    .replace(/^>\s*원본:.*\n+/, "");

/** 아직 글이 안 된 영상 */
export const newVideos = (rows: VideoRow[]) => rows.filter((v) => rowState(v) !== "post");
/** 손이 가는 작업: 차례·만드는 중·안 됨(끝난 것 빼고, 최근 먼저) */
export const openJobs = (jobs: VideoJob[]) => jobs.filter((j) => j.status !== "done");
export const activeJobs = (jobs: VideoJob[]) => jobs.filter((j) => j.status === "queued" || j.status === "running");

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** 이번 주(월요일 시작, 이 기기 날짜) [월, 일] */
export function weekRange(now: number): [string, string] {
  const d = new Date(now);
  const mon = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
  const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6);
  return [iso(mon), iso(sun)];
}
export const countBetween = (posts: Pick<VideoPostMeta, "created" | "published">[], from: string, to: string) => posts.filter((p) => postDate(p) >= from && postDate(p) <= to).length;
/** 올해(이 기기) 글 수 */
export const countYear = (posts: Pick<VideoPostMeta, "created" | "published">[], now: number) => {
  const y = String(new Date(now).getFullYear());
  return countBetween(posts, `${y}-01-01`, `${y}-12-31`);
};

/** 도구 첫 화면 줄의 사실 한 줄: 「만드는 중 1 · 채널 9개 · 이번 주 글 3편」(목록 받기를 멈췄으면 「채널 9개(멈춤)」) */
export function factLine(data: Pick<VideosData, "jobs" | "settings"> | null, posts: Pick<VideoPostMeta, "created" | "published">[] | null, now: number): { text: string; busy: boolean } | null {
  const parts: string[] = [];
  const active = data ? activeJobs(data.jobs).length : 0;
  if (active) parts.push(`만드는 중 ${active}`);
  if (data) parts.push(`채널 ${data.settings.channels.length}개${data.settings.paused && data.settings.channels.length ? "(멈춤)" : ""}`);
  if (posts) {
    const [from, to] = weekRange(now);
    parts.push(`이번 주 글 ${countBetween(posts, from, to)}편`);
  }
  return parts.length ? { text: parts.join(" · "), busy: active > 0 } : null;
}
