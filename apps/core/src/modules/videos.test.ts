// 영상 글 모듈 시험(U25): 레지스트리 등록·기간 편수 집계·뒤 작업 스위치. 시험 자료는 모두 가짜(채널·글 이름).
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildCore, startCore, type Core, type RunningCore } from "../core.ts";
import { countPostsBetween } from "../videos/count.ts";
import { MODULES } from "./index.ts";
import { createVideosModule } from "./videos.ts";

const tmp = (p: string) => mkdtempSync(path.join(tmpdir(), p));
const cores: Core[] = [];
const running: RunningCore[] = [];
afterEach(async () => {
  for (const c of cores.splice(0)) c.ctx.repo.db.close();
  for (const c of running.splice(0)) await c.stop();
});

const baseEnv = (dir: string): NodeJS.ProcessEnv => ({
  OTTO_DATA_DIR: dir,
  OTTO_SECRETS: "memory",
  OTTO_TEST_MODE: "1",
  OTTO_ACCESS: "off",
  OTTO_BACKGROUND: "off",
});

/** 글 폴더에 가짜 글을 둔다: <채널>/<게시일>_<제목>.md, 머리말 created */
function post(root: string, folder: string, name: string, created: string, published = "2026-11-01"): void {
  mkdirSync(path.join(root, folder), { recursive: true });
  writeFileSync(
    path.join(root, folder, `${published}_${name}.md`),
    `---\ntitle: ${name}\nid: abcdefghi${name.length % 10}k\nurl: https://example.com/${name}\ngroup: ${folder}\npublished: ${published}\ncreated: ${created}\nsummary: 가짜 요약\n---\n\n# ${name}\n`,
  );
}

const withVideos = (env: NodeJS.ProcessEnv) => MODULES.map((m) => (m.name === "videos" ? createVideosModule(env) : m));

async function build(postsDir: string): Promise<Core> {
  const core = await buildCore({ env: baseEnv(tmp("otto-videos-mod-")), modules: withVideos({ OTTO_VIDEO_BLOG_DIR: postsDir }), log: () => {} });
  cores.push(core);
  return core;
}

describe("영상 글 기록 앱", () => {
  it("기록 레지스트리에 '영상 글' 이 있고 /api/records/apps 에도 나온다(표 없는 앱)", async () => {
    const core = await build(tmp("otto-vposts-"));
    const reg = core.ctx.services.get("records.registry")!;
    expect(reg.get("videos")?.label).toBe("영상 글");
    expect(reg.get("videos")?.table).toBeUndefined();
    const r = await core.web.request("/api/records/apps");
    const body = (await r.json()) as { apps: { app: string; label: string }[] };
    expect(body.apps.find((a) => a.app === "videos")?.label).toBe("영상 글");
    // 표 없는 앱은 기록 빈 곳 계산에 끼지 않는다
    expect(core.ctx.services.get("records")!.gaps("2026-12-08").map((g) => g.app)).not.toContain("videos");
  });

  it("글 3편(날짜 다름)을 두면 그 주 편수 집계가 범위 안 것만 센다", async () => {
    const postsDir = tmp("otto-vposts-");
    post(postsDir, "가짜채널", "a", "2026-12-06T23:50+09:00"); // 일요일(앞 주)
    post(postsDir, "가짜채널", "bb", "2026-12-08T10:00+09:00"); // 화요일(이 주)
    post(postsDir, "가짜채널", "ccc", "2026-12-14T00:10+09:00"); // 다음 주 월요일 새벽
    const core = await build(postsDir);
    const vb = core.ctx.services.get("videos")!;
    // 이 주 = 월 2026-12-07 ~ 일 2026-12-13
    expect(vb.countPosts("2026-12-07", "2026-12-13")).toBe(1);
    expect(vb.countPosts("2026-12-07", "2026-12-14")).toBe(2); // 양 끝 포함
    expect(vb.countPosts("2026-12-01", "2026-12-31")).toBe(3);
    expect(vb.countPosts("2027-01-01", "2027-01-07")).toBe(0);
    expect(() => vb.countPosts("12/07", "2026-12-13")).toThrow();
  });

  it("created 가 없는 옛 글은 게시일로 센다", () => {
    expect(countPostsBetween([{ created: "", published: "2026-12-08" }, { created: "", published: "" }], "2026-12-07", "2026-12-13")).toBe(1);
  });
});

describe("뒤 작업 스위치·끄기", () => {
  it("OTTO_BACKGROUND=off 면 영상 감시(background)가 안 불리고, 직접 부르면 init 이 돈다", async () => {
    const dir = tmp("otto-videos-bg-");
    const env = { ...baseEnv(dir), OTTO_WEB_PORT: "0", OTTO_MACHINE_PORT: "0", OTTO_RELAY_PORT: "0" };
    const running1 = await startCore({ env, modules: withVideos({ OTTO_VIDEO_BLOG_DIR: tmp("otto-vposts-") }), log: () => {} });
    running.push(running1);
    expect(existsSync(path.join(dir, "videos", "channels.json"))).toBe(false);
    const stop = await createVideosModule({ OTTO_VIDEO_BLOG_DIR: tmp("otto-vposts-") }).background?.call(undefined, running1.ctx);
    // 같은 모듈 인스턴스가 아니라 서비스를 쓰므로 init 이 돌아 채널 파일이 생긴다
    expect(existsSync(path.join(dir, "videos", "channels.json"))).toBe(true);
    if (typeof stop === "function") stop();
  });

  it("OTTO_VIDEOS=off 면 앱도 경로도 없다", async () => {
    const core = await buildCore({ env: baseEnv(tmp("otto-videos-off-")), modules: withVideos({ OTTO_VIDEOS: "off" }), log: () => {} });
    cores.push(core);
    expect(core.ctx.services.get("records.registry")!.get("videos")).toBeUndefined();
    expect((await core.web.request("/api/videos")).status).toBe(404);
  });
});
