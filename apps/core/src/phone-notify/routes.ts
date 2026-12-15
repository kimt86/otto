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
export function phoneNotifyIngestRoutes(store: PhoneNotifyStore, token: NotifyToken, log: (m: string) => void = () => {}): Hono {
  const app = new Hono();
  app.post(NOTIFY_PATH, async (c) => {
    const auth = c.req.header("authorization");
    if (!token.check(auth)) {
      // 연결 확인용(단축어가 보내는데 토큰이 틀린지, 아예 안 오는지) — 토큰 값·본문은 남기지 않고 꼴만
      log(`[otto-core] iPhone 알림 입구 401 — 머리 ${!auth ? "없음" : /^Bearer\s+otto_n_\S+$/i.test(auth) ? "Bearer otto_n_(틀린 토큰)" : /^Bearer\s/i.test(auth) ? "Bearer(다른 꼴)" : "Bearer 없음(값만)"}`);
      return c.json({ error: "unauthorized" }, 401);
    }
    if (Number(c.req.header("content-length") ?? 0) > MAX_BODY_BYTES) return c.json({ error: "too_large" }, 413);
    const text = await c.req.text();
    if (Buffer.byteLength(text) > MAX_BODY_BYTES) return c.json({ error: "too_large" }, 413);
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      log(`[otto-core] iPhone 알림 입구 400 — JSON 아님(content-type ${c.req.header("content-type") ?? "없음"}, ${Buffer.byteLength(text)}바이트)`);
      return c.json({ error: "invalid", message: "not json" }, 400);
    }
    try {
      const r = store.ingest(body);
      const why = [...new Set(r.failed.map((f) => f.problem))].join(" / ");
      log(`[otto-core] iPhone 알림 입구 받음 ${r.received} · 저장 ${r.stored} · 같음 ${r.duplicate} · 거름 ${r.skipped} · 실패 ${r.failed.length}${why ? ` (${why})` : ""}`);
      return c.json(r);
    } catch (e) {
      if (e instanceof NotifyInputError) {
        log(`[otto-core] iPhone 알림 입구 400 — ${e.message}`);
        return c.json({ error: "invalid", message: e.message }, 400);
      }
      throw e;
    }
  });
  return app;
}
