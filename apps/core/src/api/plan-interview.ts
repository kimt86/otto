// 계획 인터뷰 API(U33) — web 리스너 /api/plan/interview 아래(Access 뒤). 사용자가 앱에서 직접 하는 일이라 승인 없이, 쓰기는 감사 로그(actor me).
//   GET    /plan/interview                         마지막 인터뷰(확정 안 한 것) {interview|null} — 화면의 「이어 하기」
//   POST   /plan/interview                         시작 {threadId?, scope?(all·life·year), year?} → 201 새로 · 200 이어 가기 {resumed, interview}
//   GET    /plan/interview/:threadId               지금 상태 {interview}
//   POST   /plan/interview/:threadId/answer        답 {answer, questionId?} → {interview}(다음 질문 또는 초안)
//   PATCH  /plan/interview/:threadId/draft         초안 고치기 {direction?, areas?:[{name,vision}], yearGoals?:[{text, measure?}]} → {interview}
//   POST   /plan/interview/:threadId/confirm       확정 → {interview, life, goals, skipped, cap}(이때만 life_plan·life_areas·goals 에 씀)
//   DELETE /plan/interview/:threadId               그만두기(상태만 지움)
// interview 모양: {threadId, scope, year, step, question{id, step, text, choices?, area?, goals?}, draft{direction, areas[], yearGoals[{…, overCap}], cap, overCap}, progress}
import { Hono, type Context } from "hono";
import { InterviewError, type PlanInterview } from "../plan/interview.ts";
import { PlanError } from "../plan/store.ts";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function fail(c: Context, e: unknown) {
  if (e instanceof PlanError) return c.json({ error: e.code, message: e.message }, e.code === "invalid" ? 400 : 404);
  if (e instanceof InterviewError) return c.json({ error: e.code, message: e.message }, 409);
  throw e;
}

export function planInterviewRoutes(iv: PlanInterview): Hono {
  const app = new Hono();
  const body = async (c: Context): Promise<Record<string, unknown> | null> => {
    const b = await c.req.json().catch(() => null);
    return isObj(b) ? b : null;
  };
  const run = async (c: Context, f: () => Response | Promise<Response>) => {
    try {
      return await f();
    } catch (e) {
      return fail(c, e);
    }
  };

  app.get("/plan/interview", (c) => c.json({ interview: iv.latest() }));

  // 몸 없이 불러도 시작(기본: 새 대화·범위 all)
  app.post("/plan/interview", async (c) => {
    const raw = await c.req.text();
    let parsed: Record<string, unknown> | null = {};
    if (raw.trim()) {
      try {
        const j = JSON.parse(raw) as unknown;
        parsed = isObj(j) ? j : null;
      } catch {
        parsed = null;
      }
    }
    if (!parsed) return c.json({ error: "invalid", message: "JSON 몸이 필요해요" }, 400);
    const input = parsed;
    return run(c, async () => {
      const r = await iv.start(input);
      return c.json(r, r.resumed ? 200 : 201);
    });
  });

  app.get("/plan/interview/:threadId", (c) => {
    const v = iv.get(c.req.param("threadId"));
    return v ? c.json({ interview: v }) : c.json({ error: "not_found" }, 404);
  });

  app.post("/plan/interview/:threadId/answer", async (c) => {
    const b = await body(c);
    if (!b || !("answer" in b)) return c.json({ error: "invalid", message: "answer 가 필요해요" }, 400);
    return run(c, async () => c.json({ interview: await iv.answer(c.req.param("threadId"), { answer: b.answer, questionId: b.questionId }) }));
  });

  app.patch("/plan/interview/:threadId/draft", async (c) => {
    const b = await body(c);
    if (!b) return c.json({ error: "invalid", message: "JSON 몸이 필요해요" }, 400);
    return run(c, async () => c.json({ interview: await iv.editDraft(c.req.param("threadId"), b) }));
  });

  app.post("/plan/interview/:threadId/confirm", (c) => run(c, async () => c.json(await iv.confirm(c.req.param("threadId")))));

  app.delete("/plan/interview/:threadId", (c) => (iv.cancel(c.req.param("threadId")) ? c.json({ ok: true }) : c.json({ error: "not_found" }, 404)));

  return app;
}
