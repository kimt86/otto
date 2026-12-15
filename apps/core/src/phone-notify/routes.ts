// iPhone 알림 입구 API(O-57 N5).
// web(Access 뒤):
//   GET    /phone-notify              { configured, path, recent: 최근 20 }
//   POST   /phone-notify/token        새 토큰(값은 이 답에서 한 번만 — 옛 토큰은 바로 못 씀)
//   DELETE /phone-notify/token        토큰 지우기(입구 닫힘)
// machine:
//   POST   /ingest/notify             Authorization: Bearer <토큰>, 몸은 docs/notify-ingest.md
import { Hono } from "hono";
import { MAX_BODY_BYTES, NOTIFY_PATH, NotifyInputError, type NotifyToken, type PhoneNotifyStore } from "./store.ts";

export function phoneNotifyRoutes(store: PhoneNotifyStore, token: NotifyToken): Hono {
  const app = new Hono();
  app.get("/phone-notify", (c) => c.json({ configured: token.configured(), path: NOTIFY_PATH, recent: store.recent(20) }));
  app.post("/phone-notify/token", (c) => c.json({ token: token.issue("me"), path: NOTIFY_PATH }, 201));
  app.delete("/phone-notify/token", (c) => {
    token.revoke("me");
    return c.json({ ok: true });
  });
  return app;
}

/** machine: 토큰이 없거나 틀리면 401(까닭 같게) */
export function phoneNotifyIngestRoutes(store: PhoneNotifyStore, token: NotifyToken): Hono {
  const app = new Hono();
  app.post(NOTIFY_PATH, async (c) => {
    if (!token.check(c.req.header("authorization"))) return c.json({ error: "unauthorized" }, 401);
    if (Number(c.req.header("content-length") ?? 0) > MAX_BODY_BYTES) return c.json({ error: "too_large" }, 413);
    const text = await c.req.text();
    if (Buffer.byteLength(text) > MAX_BODY_BYTES) return c.json({ error: "too_large" }, 413);
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return c.json({ error: "invalid", message: "not json" }, 400);
    }
    try {
      return c.json(store.ingest(body));
    } catch (e) {
      if (e instanceof NotifyInputError) return c.json({ error: "invalid", message: e.message }, 400);
      throw e;
    }
  });
  return app;
}
