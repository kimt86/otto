// 대화 정리(docs/insights.md §7): 묶음 목록(기간·찾기·더 보기)·하루 묶음(날짜 목록·그날 대화 — F1-4)·상세(요약·항목·힌트·원문)·다시 정리.
// 할 일·약속은 여기서 보내지 않는다 — 후보함(/api/candidates, /api/talks/:id/candidates)에서 넣기·버리기로만 OTTO 할 일이 된다.
import { Hono } from "hono";
import type { InsightsService } from "../insights.ts";
import { t as tr } from "../i18n.ts";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function insightsRoutes(insights: InsightsService): Hono {
  const app = new Hono();
  app.get("/insights/talks", (c) => {
    const from = c.req.query("from") || undefined;
    const to = c.req.query("to") || undefined;
    const before = c.req.query("before") || undefined;
    if ((from && !DAY.test(from)) || (to && !DAY.test(to)) || (before && Number.isNaN(Date.parse(before)))) return c.json({ error: "bad_request" }, 400);
    const limit = Number(c.req.query("limit") ?? "") || undefined;
    return c.json(insights.list({ from, to, q: c.req.query("q") || undefined, before, limit }));
  });
  app.get("/insights/talks/:id", (c) => {
    const id = Number(c.req.param("id"));
    const t = Number.isInteger(id) && id > 0 ? insights.detail(id) : null;
    return t ? c.json(t) : c.json({ error: "not_found" }, 404);
  });
  // 하루 묶음: 대화가 있는 날 목록(새 날부터)과 그날 대화(앞뒤 날 포함)
  app.get("/insights/days", (c) => c.json(insights.days(Number(c.req.query("limit") ?? "") || undefined)));
  app.get("/insights/days/:date", (c) => {
    const d = c.req.param("date");
    const r = DAY.test(d) ? insights.day(d) : null;
    return r ? c.json(r) : c.json({ error: "bad_request" }, 400);
  });
  // "다시 정리": 실패·정리할 것 없음일 때만 바로 다시(항목이 있는 묶음은 409)
  app.post("/insights/talks/:id/retry", (c) => {
    const id = Number(c.req.param("id"));
    const r = Number.isInteger(id) && id > 0 ? insights.retry(id) : null;
    if (r === null) return c.json({ error: "not_found" }, 404);
    return r ? c.json({ queued: true }, 202) : c.json({ error: "not_needed", message: tr("coreApi.insightsNotNeeded") }, 409);
  });
  return app;
}
