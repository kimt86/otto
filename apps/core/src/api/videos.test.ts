import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { VideoBlog } from "../videos/service.ts";
import { videoRoutes } from "./videos.ts";

let tmp: string;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "otto-videos-api-"));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

function make() {
  const posts = path.join(tmp, "posts");
  fs.mkdirSync(path.join(posts, "잇섭", "assets", "AAAAAAAAAAA"), { recursive: true });
  fs.writeFileSync(path.join(posts, "잇섭", "2026-11-01_x.md"), "---\ntitle: 글 x\nid: AAAAAAAAAAA\n---\n\n# 글 x\n![a](assets/AAAAAAAAAAA/frame_0001.jpg)\n");
  fs.writeFileSync(path.join(posts, "잇섭", "assets", "AAAAAAAAAAA", "frame_0001.jpg"), "jpgbytes");
  const audits: string[] = [];
  const vb = new VideoBlog({
    dataDir: path.join(tmp, "data"),
    postsDir: posts,
    run: async () => {
      throw new Error("no network");
    },
    model: { ask: async () => "", askWithFrames: async () => "" },
    models: { write: "opus", decide: "haiku" },
    audit: (_a, act) => audits.push(act),
    notify: () => {},
  });
  vb.init();
  let fetched = 0;
  const app = videoRoutes(vb, async (url) => {
    fetched++;
    return url.includes("/mqdefault.jpg") ? new Uint8Array([1, 2, 3]) : null;
  });
  return { app, audits, vb, fetched: () => fetched };
}

describe("videos API", () => {
  it("글 목록·글 하나·장면 그림, 밖으로 나가는 경로는 404", async () => {
    const { app } = make();
    const list = (await (await app.request("/videos/posts")).json()) as { posts: { title: string; folder: string; file: string }[] };
    expect(list.posts.map((p) => p.title)).toEqual(["글 x"]);
    const one = await app.request(`/videos/posts/${encodeURIComponent("잇섭")}/${encodeURIComponent("2026-11-01_x.md")}`);
    expect(((await one.json()) as { body: string }).body).toContain("# 글 x");
    const img = await app.request(`/videos/assets/${encodeURIComponent("잇섭")}/AAAAAAAAAAA/frame_0001.jpg`);
    expect(img.headers.get("content-type")).toBe("image/jpeg");
    expect(await img.text()).toBe("jpgbytes");
    expect((await app.request(`/videos/posts/..%2F..%2Fetc/passwd.md`)).status).toBe(404);
    expect((await app.request(`/videos/assets/${encodeURIComponent("잇섭")}/..%2F..%2F/x.jpg`)).status).toBe(404);
  });

  it("썸네일은 i.ytimg.com mqdefault 를 한 번 받아 두고 내준다", async () => {
    const { app, fetched } = make();
    const a = await app.request("/videos/thumb/AAAAAAAAAAA");
    expect(a.status).toBe(200);
    expect(a.headers.get("content-type")).toBe("image/jpeg");
    await app.request("/videos/thumb/AAAAAAAAAAA");
    expect(fetched()).toBe(1);
    expect((await app.request("/videos/thumb/bad")).status).toBe(400);
  });

  it("채널 설정 저장(감사 로그) — 시각 없는 채널은 400", async () => {
    const { app, audits } = make();
    const ch = { id: "youtube:itsub", name: "잇섭", handle: "ITSUB", enabled: true, mode: "auto", every: null, times: ["06:00"], days: [0, 1, 2, 3, 4, 5, 6] };
    const ok = await app.request("/videos/settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: 1, paused: false, channels: [ch] }) });
    expect(ok.status).toBe(200);
    expect(audits).toEqual(["videos.channels.save"]);
    const bad = await app.request("/videos/settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: 1, paused: false, channels: [{ ...ch, times: [] }] }) });
    expect(bad.status).toBe(400);
  });

  it("목록에 없는 영상 글로 만들기는 404", async () => {
    const { app } = make();
    expect((await app.request("/videos/AAAAAAAAAAB/write", { method: "POST" })).status).toBe(404);
    expect((await app.request("/videos/bad/write", { method: "POST" })).status).toBe(400);
  });

  it("링크로 글 만들기(O-39): 주소가 아니면 400, 맡기면 202, 같은 영상은 409", async () => {
    const { app, audits } = make();
    const post = (body: unknown) => app.request("/videos/link", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    expect((await post({ text: "그냥 글" })).status).toBe(400);
    expect((await post({ text: "http://localhost:8790/v.mp4" })).status).toBe(400);
    expect((await post({ text: "https://youtu.be/AAAAAAAAAAA" })).status).toBe(409); // 이미 글이 있는 영상
    const ok = await post({ text: "https://www.youtube.com/watch?v=abcDEF12345", mode: "subtitle" });
    expect(ok.status).toBe(202);
    expect(((await ok.json()) as { job: { videoId: string; mode: string } }).job).toMatchObject({ videoId: "abcDEF12345", mode: "subtitle" });
    expect(audits).toContain("videos.write");
  });

  it("안 된 일 「취소」: 목록에서 빠지고(감사 로그), 다시 지우면 404", async () => {
    const { app, audits, vb } = make();
    const ok = await app.request("/videos/link", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "https://www.youtube.com/watch?v=abcDEF12345" }) });
    expect(ok.status).toBe(202);
    for (let i = 0; i < 100 && vb.jobList().find((j) => j.videoId === "abcDEF12345")?.status !== "failed"; i++) await new Promise((r) => setTimeout(r, 10));
    expect(vb.jobList().find((j) => j.videoId === "abcDEF12345")?.status).toBe("failed");
    const del = await app.request("/videos/jobs/abcDEF12345", { method: "DELETE" });
    expect(del.status).toBe(200);
    expect(vb.jobList().some((j) => j.videoId === "abcDEF12345")).toBe(false);
    expect(audits).toContain("videos.write.dismissed");
    expect((await app.request("/videos/jobs/abcDEF12345", { method: "DELETE" })).status).toBe(404);
  });

  it("영상 → 글(O-61): 유튜브 밖 주소도 202(u- 열쇠·주소), 썸네일은 받아 둔 주소가 없으면 404", async () => {
    const { app, vb, fetched } = make();
    const post = (body: unknown) => app.request("/videos/link", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const ok = await post({ text: "https://www.tiktok.com/@fake.user/video/1234567890?is_from_webapp=1&_r=1" });
    expect(ok.status).toBe(202);
    const job = ((await ok.json()) as { job: { videoId: string; url: string; link: boolean } }).job;
    expect(job).toMatchObject({ videoId: expect.stringMatching(/^u-[0-9a-f]{9}$/), url: "https://www.tiktok.com/@fake.user/video/1234567890?is_from_webapp=1", link: true });
    expect(vb.thumbUrl(job.videoId)).toBeNull();
    expect((await app.request(`/videos/thumb/${job.videoId}`)).status).toBe(404);
    expect(fetched()).toBe(0);
  });
});
