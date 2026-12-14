// 두뇌 설정 API(O-51 ①) — web 리스너 /api 아래(Access 뒤, 다른 /api 와 같은 인증).
//   GET    /api/brain              제공자·프리셋·역할 고름·열쇠 있음(참/거짓)·CLI 설치 여부. 열쇠 값은 어디에도 없다.
//   PUT    /api/brain              { chat?: 고름, light?: 고름 } → 바뀐 고름. 틀리면 400
//   PUT    /api/brain/keys/:preset { value } → { ok, keySet: true }(값은 돌려주지 않음)
//   DELETE /api/brain/keys/:preset → { ok, keySet: false }
import { Hono } from "hono";
import type { BrainService } from "../brain/service.ts";
import { t } from "../i18n.ts";

export function brainRoutes(brain: BrainService): Hono {
  const app = new Hono();
  app.get("/brain", async (c) => c.json(await brain.status()));
  app.put("/brain", async (c) => {
    const b = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!b || typeof b !== "object" || Array.isArray(b)) return c.json({ error: "bad_request", message: t("coreApi.needJson") }, 400);
    const extra = Object.keys(b).filter((k) => k !== "chat" && k !== "light");
    if (extra.length) return c.json({ error: "bad_request", message: t("coreApi.unknownRole", { roles: extra.join(", ") }) }, 400);
    try {
      return c.json({ selection: brain.update({ chat: b.chat, light: b.light }).roles });
    } catch (e) {
      return c.json({ error: "bad_request", message: e instanceof Error ? e.message : String(e) }, 400);
    }
  });
  app.put("/brain/keys/:preset", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { value?: unknown } | null;
    if (typeof b?.value !== "string") return c.json({ error: "bad_request", message: t("coreApi.needField", { field: "value" }) }, 400);
    try {
      await brain.setKey(c.req.param("preset"), b.value);
      return c.json({ ok: true, keySet: true });
    } catch (e) {
      return c.json({ error: "bad_request", message: e instanceof Error ? e.message : String(e) }, 400);
    }
  });
  app.delete("/brain/keys/:preset", async (c) => {
    try {
      await brain.deleteKey(c.req.param("preset"));
      return c.json({ ok: true, keySet: false });
    } catch (e) {
      return c.json({ error: "bad_request", message: e instanceof Error ? e.message : String(e) }, 400);
    }
  });
  return app;
}
