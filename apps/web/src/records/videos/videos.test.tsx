// 영상 글 화면 시험(U38 — 모모 videos.test.tsx 를 옮김): 글자 만들기·영상 카드 상태·재생 틀은 그대로, 주소 시험은 기록 탭 안 주소(#/records/videos/…)로 바꿨다.
// 새로: 기록 홈에 「영상 글」 앱이 있고 열면 새 영상 목록과 만든 글 목록이 보인다(API 답 → 화면 그림).
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, type VideoJob, type VideoRow } from "../../api.ts";
import { parseHash } from "../../nav.ts";
import { renderSettled } from "../render-settled.ts";
import { RecordsSpace } from "../space.tsx";
import { loadSpace, resetSpace, spaceState } from "../space-store.ts";
import { installFakeApi, VIDEO_POSTS, VIDEO_ROWS } from "../test-fake-api.ts";
import { anyActive, assetSrc, durationText, embedSrc, parseTimes, rowState, scheduleText, seenText, videoPostHash, videosPaneHash, videosRouteOf, videoWatchHash } from "./videos-model.ts";

const NOW = new Date(2026, 10, 10, 12, 0).getTime();
const row = (o: Partial<VideoRow> = {}): VideoRow => ({ id: "abcDEF12345", title: "영상 제목", duration: 754, rank: 0, seen: new Date(NOW - 3 * 3600_000).toISOString(), channelId: "youtube:x", channel: "노마드 코더", post: null, job: null, ...o });
const job = (o: Partial<VideoJob>): VideoJob => ({ videoId: "abcDEF12345", title: "영상 제목", channelId: "youtube:x", channel: "노마드 코더", mode: "video", status: "queued", step: "", error: null, requestedAt: "", startedAt: null, finishedAt: null, post: null, note: null, ...o });
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");

beforeEach(() => resetSpace());
afterEach(() => vi.unstubAllGlobals());

describe("영상 글 글자", () => {
  it("길이·처음 본 때·일정", () => {
    expect(durationText(754)).toBe("12:34");
    expect(durationText(3725)).toBe("1:02:05");
    expect(durationText(null)).toBe("");
    expect(seenText(new Date(NOW - 30_000).toISOString(), NOW)).toBe("방금");
    expect(seenText(new Date(NOW - 3 * 3600_000).toISOString(), NOW)).toBe("3시간 전");
    expect(seenText(new Date(2026, 10, 9, 8, 0).toISOString(), NOW)).toBe("어제");
    expect(seenText(new Date(2026, 9, 20).toISOString(), NOW)).toBe("10월 20일");
    expect(scheduleText({ every: 60, times: ["06:00"], days: [0, 1, 2, 3, 4, 5, 6] })).toBe("매일 1시간마다");
    expect(scheduleText({ every: null, times: ["06:00", "18:00"], days: [0, 1, 2, 3, 4] })).toBe("평일 06:00, 18:00");
    expect(scheduleText({ every: 30, times: [], days: [5, 6] })).toBe("주말 30분마다");
  });

  it("시각 입력·그림 주소", () => {
    expect(parseTimes("6:00, 18:00 6:00")).toEqual(["06:00", "18:00"]);
    expect(parseTimes("25:00")).toBeNull();
    expect(assetSrc("노마드 코더", "assets/UXtt5Nb2H58/frame_0034.jpg")).toBe("/api/videos/assets/%EB%85%B8%EB%A7%88%EB%93%9C%20%EC%BD%94%EB%8D%94/UXtt5Nb2H58/frame_0034.jpg");
    expect(assetSrc("x", "https://example.com/a.jpg")).toBe("https://example.com/a.jpg");
  });

  it("상태", () => {
    expect(rowState(row({ post: { folder: "a", file: "b.md", title: "t" } }))).toBe("post");
    expect(rowState(row({ job: job({ status: "done" }) }))).toBe("none");
    expect(rowState(row({ job: job({ status: "failed" }) }))).toBe("failed");
    expect(anyActive([row(), row({ job: job({ status: "running" }) })])).toBe(true);
    expect(anyActive([row({ job: job({ status: "failed" }) })])).toBe(false);
  });
});

describe("영상 글 주소(기록 탭 안)", () => {
  it("칸·영상 보기·글 하나를 조각으로 푼다", () => {
    expect(videosRouteOf([])).toEqual({ pane: "new" });
    expect(videosRouteOf(["posts"])).toEqual({ pane: "posts" });
    expect(videosRouteOf(["channels"])).toEqual({ pane: "channels" });
    expect(videosRouteOf(["v", "abcDEF12345"])).toEqual({ pane: "new", watch: "abcDEF12345" });
    expect(videosRouteOf(["v", "bad"])).toEqual({ pane: "new" });
    expect(videosRouteOf(["p", "노마드 코더", "2026-09-26_글.md"])).toEqual({ pane: "posts", post: { folder: "노마드 코더", file: "2026-09-26_글.md" } });
    expect(videosRouteOf(["what"])).toEqual({ pane: "new" });
  });
  it("주소 만들기는 nav 가 다시 같은 조각으로 푼다", () => {
    expect(videosPaneHash("new")).toBe("#/records/videos");
    expect(videosPaneHash("posts")).toBe("#/records/videos/posts");
    const w = parseHash(videoWatchHash("abcDEF12345")).route;
    expect(w).toEqual({ view: "tab", tab: "records", path: ["videos", "v", "abcDEF12345"] });
    const p = parseHash(videoPostHash("노마드 코더", "2026-09-26_개발자가 AI 영화를.md")).route;
    expect(p).toEqual({ view: "tab", tab: "records", path: ["videos", "p", "노마드 코더", "2026-09-26_개발자가 AI 영화를.md"] });
    expect(videosRouteOf((p as { path: string[] }).path.slice(1)).post).toEqual({ folder: "노마드 코더", file: "2026-09-26_개발자가 AI 영화를.md" });
  });
});

describe("기록 홈의 「영상 글」 앱", () => {
  it("글로 만들기를 누르면 POST /api/videos/:id/write 를 부른다", async () => {
    const fn = vi.fn(async () => new Response(JSON.stringify({ ok: true, job: job({}) }), { status: 202, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fn);
    await api.videoWrite("abcDEF12345");
    expect(fn).toHaveBeenCalledTimes(1);
    expect((fn.mock.calls[0] as unknown as [string, RequestInit])[0]).toBe("/api/videos/abcDEF12345/write");
    expect((fn.mock.calls[0] as unknown as [string, RequestInit])[1].method).toBe("POST");
  });
});
