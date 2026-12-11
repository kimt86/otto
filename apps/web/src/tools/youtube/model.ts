// 영상 글 화면의 글자 만들기(그리기와 떼어 시험한다).
import type { VideoChannel, VideoMode, VideoRow } from "../../api.ts";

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

/** 영상 줄의 상태: 글 있음 · 차례 · 만드는 중 · 실패 · 없음 */
export type RowState = "post" | "queued" | "running" | "failed" | "none";
export function rowState(r: VideoRow): RowState {
  if (r.post) return "post";
  const s = r.job?.status;
  return s === "queued" || s === "running" || s === "failed" ? s : "none";
}

/** 차례·만드는 중인 것이 있나(화면이 몇 초마다 다시 받는다) */
export const anyActive = (rows: VideoRow[]) => rows.some((r) => r.job?.status === "queued" || r.job?.status === "running");

/** 앱 안 재생 주소(youtube-nocookie — 보기 기록·쿠키를 덜 남김). rel=0 끝나고 다른 채널 추천 줄임, playsinline 폰에서 전체 화면으로 안 튐 */
export const embedSrc = (id: string) => `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0&playsinline=1`;

/** 영상 글 앱 주소(기록 탭 안 — 모모 #/youtube 자리). 조각마다 encodeURIComponent */
const base = "#/records/videos";
export const videosPaneHash = (pane: "new" | "posts" | "channels") => (pane === "new" ? base : `${base}/${pane}`);
export const videoWatchHash = (id: string) => `${base}/v/${encodeURIComponent(id)}`;
export const videoPostHash = (folder: string, file: string) => `${base}/p/${encodeURIComponent(folder)}/${encodeURIComponent(file)}`;

export type VideosPane = "new" | "posts" | "channels";
/** 앱 주소 뒤 조각 → 어느 화면인가(#/records/videos/v/<id>·p/<채널>/<파일>·posts·channels, 그 밖은 새 영상) */
export type VideosRoute = { pane: VideosPane; watch?: string; post?: { folder: string; file: string } };
export function videosRouteOf(path: string[]): VideosRoute {
  const [a, b, c] = path;
  if (a === "v" && b && /^[\w-]{11}$/.test(b)) return { pane: "new", watch: b };
  if (a === "p" && b && c) return { pane: "posts", post: { folder: b, file: c } };
  if (a === "posts") return { pane: "posts" };
  if (a === "channels") return { pane: "channels" };
  return { pane: "new" };
}
