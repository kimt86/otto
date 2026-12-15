// 공유 입구(O-60). machine POST /ingest/share — Authorization: Bearer <iPhone 알림 입구 토큰>(같은 폰·같은 단축어 앱이라 토큰 하나).
// 몸 { url?, text?, title? }. 답은 바로 { threadId, started } — OTTO 답은 뒤에서 만들어 푸시로 알린다.
import { Hono } from "hono";
import type { NotifyToken } from "../phone-notify/store.ts";
import { MAX_SHARE_TEXT, SHARE_PATH, ShareInputError, type ShareService } from "./service.ts";

export function shareIngestRoutes(svc: ShareService, token: NotifyToken, log: (m: string) => void = () => {}): Hono {
  const app = new Hono();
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
