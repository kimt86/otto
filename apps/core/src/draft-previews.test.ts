// 아티팩트 미리보기판(11-09): 원본은 그대로, 그림 작은 판·영상 포스터·moov 앞으로 옮긴 판, API ?p=, 아직 없을 때·실패할 때
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { Hono } from "hono";
// @ts-expect-error 타입 없는 스크립트
import { newDraft } from "../../../scripts/draft.mjs";
import { draftRoutes } from "./api/drafts.ts";
import { DraftPreviews, moovAfterMdat, previewsDirOf } from "./draft-previews.ts";
import { DraftStore } from "./drafts.ts";

const FFMPEG = process.env.OTTO_FFMPEG ?? "/opt/homebrew/bin/ffmpeg";
const FFPROBE = process.env.OTTO_FFPROBE ?? "/opt/homebrew/bin/ffprobe";
const hasFfmpeg = existsSync(FFMPEG) && existsSync(FFPROBE);
const sha = (p: string) => createHash("sha256").update(readFileSync(p)).digest("hex");

function setup() {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-pv-"));
  const src = path.join(dir, "src");
  mkdirSync(src);
  const store = new DraftStore(path.join(dir, "drafts"));
  const logs: string[] = [];
  const previews = new DraftPreviews({ store, dir: previewsDirOf(dir), ffmpeg: FFMPEG, ffprobe: FFPROBE, log: (m) => logs.push(m) });
  const app = new Hono().route("/api", draftRoutes(store, previews));
  const get = (u: string, h: Record<string, string> = {}) => app.request(u, { headers: h });
  return { dir, src, store, previews, app, get, logs, root: path.join(dir, "drafts") };
}

describe("moov 위치 읽기", () => {
  it("맨 위 상자 차례로 moov 가 mdat 뒤인지", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "otto-moov-"));
    const box = (type: string, n: number) => {
      const b = Buffer.alloc(8 + n);
      b.writeUInt32BE(8 + n, 0);
      b.write(type, 4, "latin1");
      return b;
    };
    const end = path.join(dir, "end.mp4");
    const front = path.join(dir, "front.mp4");
    writeFileSync(end, Buffer.concat([box("ftyp", 8), box("free", 0), box("mdat", 100), box("moov", 20)]));
    writeFileSync(front, Buffer.concat([box("ftyp", 8), box("moov", 20), box("mdat", 100)]));
    expect(moovAfterMdat(end)).toBe(true);
    expect(moovAfterMdat(front)).toBe(false);
  });
});

describe.skipIf(!hasFfmpeg)("미리보기판 만들기(ffmpeg)", () => {
  it("영상(moov 끝): 포스터·작은 표지·앞으로 옮긴 판, 길이·크기 — 원본 바이트는 그대로, ?p 없는 주소는 원본", async () => {
    const { src, root, previews, get, store } = setup();
    const v = path.join(src, "clip.mp4");
    // ffmpeg 기본 mp4 는 moov 가 끝(faststart 아님)
    execFileSync(FFMPEG, ["-v", "error", "-f", "lavfi", "-i", "testsrc=size=1920x1080:rate=10:duration=3", "-c:v", "libx264", "-pix_fmt", "yuv420p", v]);
    expect(moovAfterMdat(v)).toBe(true);
    const { id } = newDraft(root, { title: "영상" }, [v]);
    const orig = path.join(root, id, "v1", "clip.mp4");
    const before = sha(orig);
    // 만들기 전: preview null, ?p=poster 404, ?p=play 는 원본을 짧은 캐시로
    let d = (await (await get(`/api/drafts/${id}`)).json()) as { draft: { versions: { files: { preview: unknown }[] }[] } };
    expect(d.draft.versions[0]!.files[0]!.preview).toBeNull();
    expect((await get(`/api/drafts/${id}/v/1/clip.mp4?p=poster`)).status).toBe(404);
    const early = await get(`/api/drafts/${id}/v/1/clip.mp4?p=play`);
    expect(early.status).toBe(200);
    expect(early.headers.get("cache-control")).toBe("private, max-age=60");

    previews.scan();
    await previews.idle();
    d = (await (await get(`/api/drafts/${id}`)).json()) as typeof d;
    expect(d.draft.versions[0]!.files[0]!.preview).toEqual({ w: 1920, h: 1080, dur: 3, thumb: true, view: false, poster: true, play: true });
    const poster = await get(`/api/drafts/${id}/v/1/clip.mp4?p=poster`);
    expect(poster.status).toBe(200);
    expect(poster.headers.get("content-type")).toBe("image/jpeg");
    expect(poster.headers.get("cache-control")).toContain("immutable");
    const play = await get(`/api/drafts/${id}/v/1/clip.mp4?p=play`, { range: "bytes=0-99" });
    expect(play.status).toBe(206);
    expect(play.headers.get("content-type")).toBe("video/mp4");
    const playFile = path.join(previews.file(id, 1, "clip.mp4", "play")!.path);
    expect(moovAfterMdat(playFile)).toBe(false);
    // 원본은 그대로, 원본 주소는 원본 바이트
    expect(sha(orig)).toBe(before);
    const o = await get(`/api/drafts/${id}/v/1/clip.mp4`);
    expect(createHash("sha256").update(Buffer.from(await o.arrayBuffer())).digest("hex")).toBe(before);
    // 원본 폴더엔 새 파일이 없다
    expect(readdirSync(path.join(root, id, "v1"))).toEqual(["clip.mp4"]);
    // 목록 표지는 작은 판이 있다고
    const list = (await (await get("/api/drafts")).json()) as { drafts: { cover: { kind: string; thumb: boolean } }[] };
    expect(list.drafts[0]!.cover).toMatchObject({ kind: "video", thumb: true });
    expect(store.list()[0]!.cover).not.toHaveProperty("thumb");
  }, 60_000);

  it("영상(moov 앞)은 재생용 판을 안 만든다 — ?p=play 는 원본", async () => {
    const { src, root, previews, get } = setup();
    const v = path.join(src, "fast.mp4");
    execFileSync(FFMPEG, ["-v", "error", "-f", "lavfi", "-i", "testsrc=size=320x240:rate=10:duration=1", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", v]);
    const { id } = newDraft(root, { title: "빠른 영상" }, [v]);
    previews.scan();
    await previews.idle();
    expect(previews.info(id, 1, { name: "fast.mp4", size: 0, type: "video/mp4", kind: "video" })).toMatchObject({ poster: true, play: false, dur: 1 });
    const r = await get(`/api/drafts/${id}/v/1/fast.mp4?p=play`);
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("private, max-age=60");
  }, 60_000);

  // 잡음 그림(사진처럼 PNG 로 잘 안 눌림) — 단색·무늬는 PNG 가 더 작아 작은 판을 버린다(아래 small)
  it("그림: 큰 PNG 는 작은 표지·본문 판(JPEG), 투명 PNG 는 PNG 로, 작은 그림은 본문 판 없음, SVG 는 만들 것 없음", async () => {
    const { src, root, previews, get } = setup();
    const big = path.join(src, "big.png");
    execFileSync(FFMPEG, ["-v", "error", "-f", "lavfi", "-i", "nullsrc=s=2400x1350,geq=random(1)*255:128:128", "-frames:v", "1", big]);
    const alpha = path.join(src, "alpha.png");
    execFileSync(FFMPEG, ["-v", "error", "-f", "lavfi", "-i", "nullsrc=s=2000x1000,geq=random(1)*255:128:128", "-vf", "format=rgba", "-frames:v", "1", alpha]);
    const small = path.join(src, "small.png");
    execFileSync(FFMPEG, ["-v", "error", "-f", "lavfi", "-i", "color=c=red:size=800x400", "-frames:v", "1", small]);
    const svg = path.join(src, "a.svg");
    writeFileSync(svg, '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');
    const { id } = newDraft(root, { title: "그림" }, [big, alpha, small, svg]);
    const shas = ["big.png", "alpha.png", "small.png", "a.svg"].map((n) => sha(path.join(root, id, "v1", n)));
    previews.scan();
    await previews.idle();
    const d = (await (await get(`/api/drafts/${id}`)).json()) as { draft: { versions: { files: { name: string; preview?: Record<string, unknown> | null }[] }[] } };
    const pv = Object.fromEntries(d.draft.versions[0]!.files.map((f) => [f.name, f.preview]));
    expect(pv["big.png"]).toMatchObject({ w: 2400, h: 1350, thumb: true, view: true });
    expect(pv["small.png"]).toMatchObject({ w: 800, h: 400, view: false });
    expect(pv["alpha.png"]).toMatchObject({ thumb: true });
    expect(pv["a.svg"]).toBeUndefined();
    expect((await get(`/api/drafts/${id}/v/1/big.png?p=view`)).headers.get("content-type")).toBe("image/jpeg");
    expect((await get(`/api/drafts/${id}/v/1/alpha.png?p=thumb`)).headers.get("content-type")).toBe("image/png");
    const thumb = await get(`/api/drafts/${id}/v/1/big.png?p=thumb`);
    expect(Number(thumb.headers.get("content-length"))).toBeLessThan(readFileSync(big).length / 4);
    // 원본 그대로
    expect(["big.png", "alpha.png", "small.png", "a.svg"].map((n) => sha(path.join(root, id, "v1", n)))).toEqual(shas);
    // 모르는 p 는 무시하고 원본
    const odd = await get(`/api/drafts/${id}/v/1/big.png?p=../../x`);
    expect(odd.status).toBe(200);
    expect(odd.headers.get("cache-control")).toContain("immutable");
    expect(Number(odd.headers.get("content-length"))).toBe(readFileSync(big).length);
  }, 60_000);

  it("ffmpeg 이 실패하면 이번 실행 동안은 다시 안 하고 미리보기 없음(원본으로), 로그 한 줄", async () => {
    const { src, root, store, logs } = setup();
    const v = path.join(src, "broken.mp4");
    writeFileSync(v, "이건 영상이 아님");
    const { id } = newDraft(root, { title: "깨짐" }, [v]);
    const previews = new DraftPreviews({ store, dir: previewsDirOf(path.dirname(root)), ffmpeg: FFMPEG, ffprobe: FFPROBE, log: (m) => logs.push(m) });
    previews.scan();
    await previews.idle();
    expect(logs.join("\n")).toContain("미리보기 실패");
    const f = { name: "broken.mp4", size: 0, type: "video/mp4", kind: "video" as const };
    expect(previews.info(id, 1, f)).toEqual({ w: 0, h: 0, dur: null, thumb: false, view: false, poster: false, play: false });
    logs.length = 0;
    previews.scan();
    await previews.idle();
    expect(logs).toEqual([]);
  }, 60_000);
});
