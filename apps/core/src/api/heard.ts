// 들은 것 재개편 API(O-59) — web 리스너 /api 아래(Access 뒤). 사용자가 앱에서 직접 하는 일이라 승인 없이.
//   POST /heard/ask                  {q: 1~200자, scope: today|week|30d|talk:<묶음 번호>} 묻기 → 글자 그대로 찾은 자리 + 근거 번호 붙은 답(heard/ask.ts)
//   GET  /heard/week?end=YYYY-MM-DD&q=  주간 막대(7일, 정리를 부르지 않음) {from, to, minDate, days, hits}
//   PUT  /heard/talks/:id/speakers   {speaker: "1"~"999", name: 20자까지(빈 글은 지움)} 화자 이름 → {speakers}(감사 로그에 이름 글은 안 넣음)
// 오늘 고를 것(GET /heard/picks)은 후보함 경로(api/candidates.ts)에 있다.
import { Hono } from "hono";
import { ASK_MAX_Q, isAskScope, type HeardAsk } from "../heard/ask.ts";
import { MAX_QUERY, MAX_SPEAKER_NAME, SPEAKER_RE, type InsightsService } from "../insights.ts";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function heardRoutes(d: { insights: InsightsService; ask: HeardAsk }): Hono {
  const app = new Hono();

  app.post("/heard/ask", async (c) => {
    const b = await c.req.json().catch(() => null);
    const q = isObj(b) && typeof b.q === "string" ? b.q.trim() : "";
    const scope = isObj(b) ? b.scope : null;
    if (!q || q.length > ASK_MAX_Q || !isAskScope(scope)) return c.json({ error: "invalid" }, 400);
    const r = await d.ask.run(q, scope);
    return r ? c.json(r) : c.json({ error: "not_found" }, 404);
  });

  app.get("/heard/week", (c) => {
    const end = c.req.query("end") || undefined;
    const q = c.req.query("q") || undefined;
    if ((end && !DAY.test(end)) || (q && q.length > MAX_QUERY)) return c.json({ error: "invalid" }, 400);
    const r = d.insights.week({ end, q });
    return r ? c.json(r) : c.json({ error: "invalid" }, 400);
  });

  app.put("/heard/talks/:id/speakers", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "not_found" }, 404);
    const b = await c.req.json().catch(() => null);
    const speaker = isObj(b) && typeof b.speaker === "string" ? b.speaker : "";
    const name = isObj(b) && typeof b.name === "string" ? b.name.trim() : null;
    if (!SPEAKER_RE.test(speaker) || name === null || name.length > MAX_SPEAKER_NAME) return c.json({ error: "invalid" }, 400);
    const r = d.insights.setSpeaker(id, speaker, name, "me");
    return r ? c.json({ speakers: r }) : c.json({ error: "not_found" }, 404);
  });

  return app;
}
