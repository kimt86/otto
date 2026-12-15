// 공유 입구(O-60). machine POST /ingest/share — Authorization: Bearer <iPhone 알림 입구 토큰>(같은 폰·같은 단축어 앱이라 토큰 하나).
// 몸 { url?, text?, title? }. 답은 바로 { threadId, started } — OTTO 답은 뒤에서 만들어 푸시로 알린다.
import { Hono } from "hono";
import type { NotifyToken } from "../phone-notify/store.ts";
import { MAX_SHARE_TEXT, parseShare, SHARE_PATH, ShareInputError, type ShareService } from "./service.ts";

export const VIDEO_SHARE_PATH = "/ingest/video";

/** 영상 글 서비스 중 공유가 쓰는 것(videos/service.ts VideoBlog.requestUrl) */
export interface VideoRequester {
  requestUrl(text: string, mode?: "auto", actor?: string): { ok: true; job: { title: string } } | { ok: false; error: "bad_url" | "has_post" | "busy"; job?: { title: string } };
}

export function shareIngestRoutes(svc: ShareService, token: NotifyToken, log: (m: string) => void = () => {}, videos: () => VideoRequester | null = () => null): Hono {
  const app = new Hono();
  /** 「OTTO 영상 → 글」 공유(O-61): 링크를 바로 영상 → 글 차례에. 글이 다 되면 영상 글 쪽이 푸시한다 */
  app.post(VIDEO_SHARE_PATH, async (c) => {
    if (!token.check(c.req.header("authorization"))) {
      log("[otto-core] 영상 공유 입구 401");
      return c.json({ error: "unauthorized" }, 401);
    }
    let url: string | null;
    try {
      url = parseShare(await c.req.json().catch(() => null)).url;
    } catch (e) {
      if (!(e instanceof ShareInputError)) throw e;
      url = null;
    }
    if (!url) return c.json({ error: "invalid", message: "영상 링크가 없다" }, 400); // i18n-ignore — 기계 입구 답
    const vb = videos();
    if (!vb) return c.json({ error: "unavailable", message: "영상 글이 꺼져 있다" }, 503); // i18n-ignore
    const r = vb.requestUrl(url, "auto", "phone");
    log(`[otto-core] 영상 공유 받음 → ${r.ok ? "차례에 넣음" : r.error}`);
    if (r.ok) return c.json({ ok: true, title: r.job.title }, 202);
    return c.json({ ok: false, error: r.error }, r.error === "bad_url" ? 400 : 409);
  });
  app.post(SHARE_PATH, async (c) => {
    if (!token.check(c.req.header("authorization"))) {
      log("[otto-core] 공유 입구 401");
      return c.json({ error: "unauthorized" }, 401);
    }
    const text = await c.req.text();
    if (Buffer.byteLength(text) > MAX_SHARE_TEXT * 4) return c.json({ error: "too_large" }, 413);
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      log(`[otto-core] 공유 입구 400 — JSON 아님(${Buffer.byteLength(text)}바이트)`);
      return c.json({ error: "invalid", message: "not json" }, 400);
    }
    try {
      const r = svc.share(body);
      log(`[otto-core] 공유 받음 → 대화 ${r.threadId}${r.started ? "" : "(OTTO 꺼짐 — 답 없음)"}`);
      return c.json(r, 201);
    } catch (e) {
      if (e instanceof ShareInputError) {
        log(`[otto-core] 공유 입구 400 — ${e.message}`);
        return c.json({ error: "invalid", message: e.message }, 400);
      }
      throw e;
    }
  });
  return app;
}
