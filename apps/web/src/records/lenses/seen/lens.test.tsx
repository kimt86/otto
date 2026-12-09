// 영상 글 렌즈(D2-5): 글이 생긴 날 줄 · 새 영상 · 올해 N편 / 목표.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { VideoPostMeta, VideoRow } from "../../../api.ts";
import { yearGoalOf } from "../../writing/goal.ts";
import { forget } from "../../writing/lens-kit.ts";
import { installFakeApi, VIDEO_ROWS } from "../../test-fake-api.ts";
import seen, { newVideos, postDate, seenEntries } from "./lens.tsx";

const post = (o: Partial<VideoPostMeta>): VideoPostMeta => ({ folder: "만드는사람", file: "a.md", title: "작은 도구를 직접 만드는 이유", sourceTitle: "", videoId: null, url: null, group: "만드는사람", published: "2026-12-01", created: "2026-12-02", summary: "내 하루에 맞는 도구", analysis: null, duration: 720, ...o });
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

afterEach(() => {
  vi.unstubAllGlobals();
  forget();
});

describe("영상 글 렌즈", () => {
  it("글이 생긴 날(만든 날, 없으면 올라온 날)로 구간 안 줄만", () => {
    expect(postDate(post({}))).toBe("2026-12-02");
    expect(postDate(post({ created: "" }))).toBe("2026-12-01");
    expect(seenEntries([post({}), post({ file: "b.md", created: "2026-10-01" })], { from: "2026-11-25", to: "2026-12-09" }).map((e) => e.date)).toEqual(["2026-12-02"]);
  });
  it("줄: 영상 제목 + 「글 만들어짐 · 채널 · 길이」", () => {
    const [e] = seenEntries([post({})], { from: "2026-12-01", to: "2026-12-09" });
    const Line = seen.Line;
    expect(text(renderToStaticMarkup(<Line entry={e!} />))).toBe("작은 도구를 직접 만드는 이유 글 만들어짐 · 만드는사람 · 12:00");
  });
  it("새 영상: 글이 이미 있는 것은 뺀다", () => {
    const rows = VIDEO_ROWS as VideoRow[];
    expect(newVideos(rows).every((v) => !v.post)).toBe(true);
  });
  it("올해 목표: 계획의 해 목표 중 videos 를 세는 것(내려놓은 것 빼고)", () => {
    const g = (source: string, status: string, current: number, target: number) => ({ text: `${source} ${target}`, status, measure: { source }, progress: { kind: "count", current, target } });
    const plan = { levels: { year: { goals: [g("videos", "dropped", 1, 99), g("reading", "active", 3, 24), g("videos", "active", 17, 24)] } } } as never;
    expect(yearGoalOf(plan, "videos")).toEqual({ text: "videos 24", current: 17, target: 24 });
    expect(yearGoalOf(plan, "diary")).toBeNull();
  });
  it("load 는 GET /api/videos/posts 를 한 번 부른다", async () => {
    const api = installFakeApi({ posts: [post({})] });
    await seen.load({ from: "2026-12-01", to: "2026-12-09" });
    await seen.load({ from: "2026-12-01", to: "2026-12-09" });
    expect(api.calls.map((c) => c.path)).toEqual(["/api/videos/posts"]);
  });
  it("약속: id seen · 낱말 「영상 글」 · 결 --grain-seen", () => {
    expect(seen).toMatchObject({ id: "seen", label: "영상 글", grain: "--grain-seen" });
  });
});
