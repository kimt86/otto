// 계획 인터뷰 API(U33 → O-26 턴 루프 → O-28 구체 → 추상) — web 리스너 /api/plan/interview 아래(Access 뒤). 사용자가 앱에서 직접 하는 일이라 승인 없이, 쓰기는 감사 로그(actor me).
//   GET    /plan/interview                         마지막 인터뷰(확정 안 한 것) {interview|null} — 화면의 「이어 하기」
//   POST   /plan/interview                         시작 {threadId?, scope?(all·life·year), year?} → 201 새로 · 200 이어 가기 {resumed, interview}
//   GET    /plan/interview/:threadId               지금 상태 {interview}
//   POST   /plan/interview/:threadId/answer        말 {answer(글|영역 배열 — recap 화면이면 다시 볼 영역·「전부 그대로」), intent?(choice·dont_know·skip), questionId?} → {interview}(다음 질문 또는 초안)
//   POST   /plan/interview/:threadId/resume        다시 열기 {from: held(보류 칸부터)|here(쉬던 자리)} → {interview}
//   PATCH  /plan/interview/:threadId/draft         초안 고치기 {direction?, areas?:[{name,vision}], yearGoals?:[{text, measure?, obstacle?}]} → {interview}
//   POST   /plan/interview/:threadId/confirm       확정 → {interview, life, goals, skipped, cap}(이때만 life_plan·life_areas·goals 에 씀)
//   DELETE /plan/interview/:threadId               그만두기(상태만 지움)
// interview 모양: plan/interview.ts InterviewView — {threadId, scope, year, step, phase, question{id, slot, mode(ask·explore·propose·recap·…), lead, text, choices[{label,description?,value?}], multi, preset, by(model·script·fixed), summary,
//   proposal(OTTO 가 내민 모습 초안 — 고쳐 쓸 수 있음)|null, source(데이터 출처 한 줄)|null}|null,
//   draft(실시간){direction, areas[{name,vision,quote,status}], yearGoals[{id,text,measure,explain,overCap,obstacle}], held[]}, steps[], recap[3], paused, lastKind, progress}
import { Hono, type Context } from "hono";
import { InterviewError, type PlanInterview } from "../plan/interview.ts";
import { PlanError } from "../plan/store.ts";
import { t } from "../i18n.ts";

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
    if (!parsed) return c.json({ error: "invalid", message: t("coreApi.needJsonBody") }, 400);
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
    if (!b || !("answer" in b)) return c.json({ error: "invalid", message: t("coreApi.needFieldYo", { field: "answer" }) }, 400);
    return run(c, async () => c.json({ interview: await iv.answer(c.req.param("threadId"), b) }));
  });

  app.post("/plan/interview/:threadId/resume", async (c) => {
    const b = await body(c);
    if (!b) return c.json({ error: "invalid", message: t("coreApi.needJsonBody") }, 400);
    return run(c, async () => c.json({ interview: await iv.resume(c.req.param("threadId"), b) }));
  });

  app.patch("/plan/interview/:threadId/draft", async (c) => {
    const b = await body(c);
    if (!b) return c.json({ error: "invalid", message: t("coreApi.needJsonBody") }, 400);
    return run(c, async () => c.json({ interview: await iv.editDraft(c.req.param("threadId"), b) }));
  });

  app.post("/plan/interview/:threadId/confirm", (c) => run(c, async () => c.json(await iv.confirm(c.req.param("threadId")))));

  app.delete("/plan/interview/:threadId", (c) => (iv.cancel(c.req.param("threadId")) ? c.json({ ok: true }) : c.json({ error: "not_found" }, 404)));

  return app;
}
