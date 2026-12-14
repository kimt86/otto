// 아침 브리핑·저녁 정리 API(U31, web 리스너 /api 아래 — Access 뒤). 사용자가 앱에서 직접 하는 일이라 승인 없이.
//   GET  /briefings/today?kind=morning|evening       오늘 것(확정 전이면 규칙 미리 보기) {briefing}
//   GET  /briefings/:id                              {briefing}
//   POST /briefings/:id/suggestions/:key/accept      아침 제안 하나(열쇠 — 번호 아님) → 오늘 할 일(source=briefing) {briefing, todo, created}
// 후보 일괄 넣기·버리기는 /api/candidates/bulk(api/candidates.ts).
import { Hono, type Context } from "hono";
import { BriefingError, type BriefingKind, type BriefingService } from "../rhythm/briefing.ts";
import { t } from "../i18n.ts";

function fail(c: Context, e: unknown) {
  if (e instanceof BriefingError) return c.json({ error: e.code, message: e.message }, e.code === "not_found" ? 404 : e.code === "invalid" ? 400 : 503);
  throw e;
}

export function briefingRoutes(svc: BriefingService): Hono {
  const app = new Hono();

  app.get("/briefings/today", async (c) => {
    const kind = (c.req.query("kind") ?? "morning") as BriefingKind;
    if (kind !== "morning" && kind !== "evening") return c.json({ error: "invalid", message: t("coreApi.fieldIsNeun", { field: "kind", values: "morning·evening" }) }, 400);
    return c.json({ briefing: await svc.preview(kind, svc.today()) });
  });

  app.get("/briefings/:id", (c) => {
    const id = Number(c.req.param("id"));
    const b = Number.isInteger(id) && id > 0 ? svc.get(id) : null;
    return b ? c.json({ briefing: b }) : c.json({ error: "not_found" }, 404);
  });

  app.post("/briefings/:id/suggestions/:key/accept", (c) => {
    const id = Number(c.req.param("id"));
    const key = c.req.param("key");
    // 열쇠만 받는다 — 번호로 받으면 다시 쓴 뒤 옛 목록의 번호가 다른 제안을 가리킨다
    if (!(Number.isInteger(id) && id > 0 && /^s[0-9a-f]{8}$/.test(key))) return c.json({ error: "not_found" }, 404);
    try {
      return c.json(svc.accept(id, key, "me"));
    } catch (e) {
      return fail(c, e);
    }
  });

  return app;
}
