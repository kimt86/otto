// 웹 푸시 구독 API (web 리스너 /api/push*, Access 뒤). 모모는 api/cc.ts 끝에 있던 것을 U03 에서 따로 뗐다 —
// 푸시는 cc 만이 아니라 승인·알림 모두가 쓰는 바탕이라 cc(U09)를 기다리지 않게.
import { Hono } from "hono";
import { z } from "zod";
import type { Repo } from "../db/repo.ts";
import type { PushService } from "../push/service.ts";
import { t } from "../i18n.ts";

const SubscribeBody = z.object({
  endpoint: z.url().max(2000),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
  label: z.string().max(80).default(""),
});

export function pushRoutes(repo: Repo, push: PushService): Hono {
  const app = new Hono();

  app.get("/push", async (c) =>
    c.json({
      publicKey: await push.publicKey(),
      sessionDone: push.sessionDone,
      devices: repo.listPushSubscriptions().map((s) => ({ endpoint: s.endpoint, label: s.label, createdAt: s.createdAt, lastOkAt: s.lastOkAt })),
    }),
  );

  app.post("/push/subscribe", async (c) => {
    const parsed = SubscribeBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "bad_request" }, 400);
    const { endpoint, keys, label } = parsed.data;
    repo.upsertPushSubscription({ endpoint, p256dh: keys.p256dh, auth: keys.auth, label });
    // i18n-ignore — 감사 로그 대상 이름
    repo.audit("me", "push.subscribed", label || "기기", { host: new URL(endpoint).host });
    return c.json({ ok: true });
  });

  app.post("/push/unsubscribe", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { endpoint?: unknown } | null;
    if (typeof body?.endpoint !== "string") return c.json({ error: "bad_request" }, 400);
    let host = "";
    try {
      host = new URL(body.endpoint).host;
    } catch {
      return c.json({ error: "bad_request" }, 400);
    }
    // i18n-ignore — 감사 로그 대상 이름
    if (repo.deletePushSubscription(body.endpoint)) repo.audit("me", "push.unsubscribed", "기기", { host });
    return c.json({ ok: true });
  });

  app.post("/push/test", async (c) => c.json(await push.notify({ title: "OTTO", body: t("coreApi.pushTestBody"), url: "/#/settings/push", tag: "test" })));

  app.put("/push/prefs", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { sessionDone?: unknown } | null;
    if (typeof body?.sessionDone !== "boolean") return c.json({ error: "bad_request" }, 400);
    push.sessionDone = body.sessionDone;
    return c.json({ sessionDone: push.sessionDone });
  });

  return app;
}
