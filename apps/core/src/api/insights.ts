// 대화 정리(docs/insights.md §7): 묶음 목록(기간·찾기·더 보기)·상세(요약·항목·힌트·원문)·다시 정리·할 일 → 승인 카드(늘 pending, 실행은 승인 뒤).
import { Hono } from "hono";
import type { InsightsService } from "../insights.ts";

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
  // "다시 정리": 실패·정리할 것 없음일 때만 바로 다시(항목이 있는 묶음은 409)
  app.post("/insights/talks/:id/retry", (c) => {
    const id = Number(c.req.param("id"));
    const r = Number.isInteger(id) && id > 0 ? insights.retry(id) : null;
    if (r === null) return c.json({ error: "not_found" }, 404);
    return r ? c.json({ queued: true }, 202) : c.json({ error: "not_needed", message: "다시 정리할 상태가 아닙니다" }, 409);
  });
  app.post("/insights/talks/:id/todos/:n", async (c) => {
    const id = Number(c.req.param("id"));
    const n = Number(c.req.param("n"));
    if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(n) || n < 0) return c.json({ error: "not_found" }, 404);
    const r = await insights.proposeTodo(id, n);
    if (r.ok) return c.json({ approval: r.approval });
    const status = r.code === "not_found" ? 404 : r.code === "not_mine" ? 400 : r.code === "exists" ? 409 : 503;
    return c.json({ error: r.code, message: r.message, approval: r.approval ?? null }, status);
  });
  return app;
}
