// 「영상 글」 API(2026-11-10): 받아 둔 새 영상·글 만들기·글 읽기·채널 설정. 사용자가 직접 하는 일이라 승인 카드 없이, 쓰기는 감사 로그(videos.*).
// 썸네일은 OTTO CSP(img-src 'self')라 core 가 i.ytimg.com(링크 영상 u-… 은 영상 정보의 썸네일 주소 — O-61)에서 받아 data/videos/thumbs 에 두고 내준다.
import fs from "node:fs";
import path from "node:path";
import { Hono } from "hono";
import { z } from "zod";
import { Channel, ChannelFile } from "../videos/channels.ts";
import type { VideoBlog } from "../videos/service.ts";
import { t } from "../i18n.ts";

const VIDEO_ID = /^[\w-]{11}$/;

export type ThumbFetch = (url: string) => Promise<Uint8Array | null>;

export const fetchThumb: ThumbFetch = async (url) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!r.ok) return null;
  const type = r.headers.get("content-type") ?? "";
  if (!type.startsWith("image/")) return null;
  return new Uint8Array(await r.arrayBuffer());
};

const SettingsBody = ChannelFile;
const AddBody = z.object({ text: z.string().trim().min(1).max(300) });
const LinkBody = z.object({ text: z.string().trim().min(1).max(500), mode: z.enum(["subtitle", "video", "auto"]).optional() });

export function videoRoutes(vb: VideoBlog, thumbFetch: ThumbFetch = fetchThumb): Hono {
  const app = new Hono();

  /** 첫 화면: 새 영상(채널별 최근 15개를 합친 것) + 글 만들기 차례 + 채널 상태 */
  app.get("/videos", (c) =>
    c.json({
      videos: vb.videos(),
      jobs: vb.jobList().filter((j) => j.status !== "done").slice(0, 50),
      settings: vb.settings(),
      channels: vb.channelStatus(),
    }),
  );

  /** 지금 확인(켜진 채널 모두, ?channel=<id> 면 그 채널만) — 다 받을 때까지 기다린다 */
  app.post("/videos/refresh", async (c) => {
    const id = c.req.query("channel") || undefined;
    if (id && !vb.settings().channels.some((ch) => ch.id === id)) return c.json({ error: "not_found" }, 404);
    await vb.refreshNow(id);
    return c.json({ ok: true, channels: vb.channelStatus() });
  });

  /** 「글로 만들기」 */
  app.post("/videos/:id/write", (c) => {
    const id = c.req.param("id");
    if (!VIDEO_ID.test(id)) return c.json({ error: "bad_request" }, 400);
    const r = vb.request(id);
    if (!r.ok) {
      const message = r.error === "not_found" ? t("coreApi.videoNotListed") : r.error === "has_post" ? t("coreApi.videoHasPost") : t("coreApi.videoBusy");
      return c.json({ ...r, message }, r.error === "not_found" ? 404 : 409);
    }
    return c.json(r, 202);
  });

  /** 「취소」: 안 된 일·차례인 일을 목록에서 뺀다(만드는 중이면 409) */
  app.delete("/videos/jobs/:id", (c) => {
    const id = c.req.param("id");
    if (!id || id.length > 300) return c.json({ error: "bad_request" }, 400);
    const r = vb.dismiss(id);
    if (!r.ok) return c.json({ ...r, message: r.error === "running" ? t("coreApi.videoBusy") : t("coreApi.videoNotListed") }, r.error === "running" ? 409 : 404);
    return c.json(r);
  });

  /** 「링크로 글 만들기」(O-39 → O-61 영상 → 글): 아무 영상 주소(유튜브는 ID 도) 하나 → 받아 둔 목록 밖이어도 글로. 누름 = 승인 */
  app.post("/videos/link", async (c) => {
    const b = LinkBody.safeParse(await c.req.json().catch(() => null));
    if (!b.success) return c.json({ error: "bad_request", message: t("coreApi.videoNeedUrl") }, 400);
    const r = vb.requestUrl(b.data.text, b.data.mode ?? "auto");
    if (!r.ok) {
      if (r.error === "bad_url") return c.json({ error: "bad_request", message: t("coreApi.videoBadUrl") }, 400);
      return c.json({ ...r, message: r.error === "has_post" ? t("coreApi.videoHasPost") : t("coreApi.videoBusy") }, 409);
    }
    return c.json(r, 202);
  });

  app.get("/videos/thumb/:id", async (c) => {
    const id = c.req.param("id");
    if (!VIDEO_ID.test(id)) return c.json({ error: "bad_request" }, 400);
    const file = path.join(vb.thumbDir, `${id}.jpg`);
    let bytes: Uint8Array | null = null;
    try {
      bytes = fs.readFileSync(file);
    } catch {
      const src = vb.thumbUrl(id);
      bytes = src ? await thumbFetch(src).catch(() => null) : null;
      if (bytes) {
        fs.mkdirSync(vb.thumbDir, { recursive: true });
        fs.writeFileSync(file, bytes);
      }
    }
    if (!bytes) return c.body(null, 404);
    // 미리 보기 가짜 데이터는 PNG 를 같은 이름으로 둔다(scripts/preview/build.ts) — 앞 바이트로 가린다
    const type = bytes[0] === 0x89 && bytes[1] === 0x50 ? "image/png" : bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50 ? "image/webp" : "image/jpeg";
    return c.body(bytes as Uint8Array<ArrayBuffer>, 200, { "Content-Type": type, "Cache-Control": "private, max-age=604800" });
  });

  /** 글 목록(머리말만) */
  app.get("/videos/posts", (c) => c.json({ posts: vb.posts() }));

  /** 글 하나 — 마크다운(머리말 뺀 것) */
  app.get("/videos/posts/:folder/:file", (c) => {
    const p = vb.library.read(c.req.param("folder"), c.req.param("file"));
    if (!p) return c.json({ error: "not_found" }, 404);
    return c.json(p);
  });

  /** 글 속 장면 그림 */
  app.get("/videos/assets/:folder/:id/:file", (c) => {
    const p = vb.library.asset(c.req.param("folder"), c.req.param("id"), c.req.param("file"));
    if (!p) return c.body(null, 404);
    const ext = path.extname(p).toLowerCase();
    const type = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
    return c.body(fs.readFileSync(p) as Uint8Array<ArrayBuffer>, 200, { "Content-Type": type, "Cache-Control": "private, max-age=604800" });
  });

  /** 채널 설정 통째로 저장 */
  app.put("/videos/settings", async (c) => {
    const b = SettingsBody.safeParse(await c.req.json().catch(() => null));
    if (!b.success) {
      const detail = b.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`);
      return c.json({ error: "bad_request", detail, message: t("coreApi.videoBadSettings", { detail: detail.join(" / ") }) }, 400);
    }
    for (const ch of b.data.channels) if (!ch.every && ch.times.length === 0) return c.json({ error: "bad_request", detail: [t("coreApi.channelNoTimes", { name: ch.name })], message: t("coreApi.channelNoCheckTimes", { name: ch.name }) }, 400);
    try {
      return c.json({ settings: vb.saveSettings(b.data), channels: vb.channelStatus() });
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      return c.json({ error: "bad_request", detail: [m], message: m }, 400);
    }
  });

  /** 채널 찾기(더하기 전에 이름 확인): @핸들·채널 주소 */
  app.post("/videos/channels/lookup", async (c) => {
    const b = AddBody.safeParse(await c.req.json().catch(() => null));
    if (!b.success) return c.json({ error: "bad_request" }, 400);
    try {
      const r = await vb.lookup(b.data.text);
      const ch: Channel = { id: `youtube:${r.handle}`, name: r.name.slice(0, 40), handle: r.handle, enabled: true, mode: "auto", every: 60, times: [], days: [0, 1, 2, 3, 4, 5, 6] };
      return c.json({ channel: ch, latest: r.latest });
    } catch (e) {
      return c.json({ error: "lookup_failed", message: (e instanceof Error ? e.message : String(e)).slice(-300) }, 422);
    }
  });

  return app;
}
