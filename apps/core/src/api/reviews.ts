// 주·월 돌아보기 API(U32, web 리스너 /api 아래 — Access 뒤). 사용자가 앱에서 직접 하는 일이라 승인 없이, 쓰기는 감사 로그(actor me).
//   GET  /plan/reviews?level=week|month&date=        그 날(기본 오늘)이 든 기간의 돌아보기 {review, pending} — 없으면 만들고, draft 면 초안을 다시 만듦.
//        review.early·daysLeft: 기간 마지막 날 전이면 중간 보기(고르기·저장·끝내기 409). pending: 끝났는데 안 끝낸 바로 앞 주·달
//        [{level, periodStart, periodEnd, url}] — 지금 연 기간은 뺀다(G3-1)
//   GET  /plan/reviews/pending                       {pending} — 안 끝낸 바로 앞 주·달만(돌아보기 줄을 만들지 않는다 — 계획 지면의 인주 점)
//   GET  /plan/reviews/:id                           {review}
//   POST /plan/reviews/:id/goals/:goalId             못 이룬 목표 고르기 {choice: carry|shrink|drop, target?} → {review, goal, next}
//   POST /plan/reviews/:id/learnings/:key/save       알게 된 것 → 기억(memory_facts) {review, factId, created}
//   POST /plan/reviews/:id/finish                    끝내기 {note?} → {review}
import { Hono, type Context } from "hono";
import { PlanError } from "../plan/store.ts";
import { isDay } from "../plan/period.ts";
import { REVIEW_LEVELS, ReviewError, type ReviewLevel, type ReviewService } from "../rhythm/review.ts";
import { t } from "../i18n.ts";

const STATUS = { not_found: 404, invalid: 400, conflict: 409, unavailable: 503 } as const;

function fail(c: Context, e: unknown) {
  if (e instanceof ReviewError) return c.json({ error: e.code, message: e.message }, STATUS[e.code]);
  if (e instanceof PlanError) return c.json({ error: e.code, message: e.message }, e.code === "invalid" ? 400 : 404);
  throw e;
}

const idOf = (s: string) => {
  const n = Number(s);
  return Number.isInteger(n) && n > 0 ? n : null;
};

export function reviewRoutes(svc: ReviewService): Hono {
  const app = new Hono();
  const run = async (c: Context, f: () => Response | Promise<Response>) => {
    try {
      return await f();
    } catch (e) {
      return fail(c, e);
    }
  };
  const body = async (c: Context): Promise<Record<string, unknown>> => {
    const b = await c.req.json().catch(() => null);
    return typeof b === "object" && b !== null && !Array.isArray(b) ? (b as Record<string, unknown>) : {};
  };

  app.get("/plan/reviews", (c) =>
    run(c, () => {
      const level = (c.req.query("level") ?? "week") as ReviewLevel;
      if (!REVIEW_LEVELS.includes(level)) return c.json({ error: "invalid", message: t("coreApi.fieldIsEun", { field: "level", values: "week·month" }) }, 400);
      const date = c.req.query("date");
      if (date !== undefined && !isDay(date)) return c.json({ error: "invalid", message: t("coreApi.fieldIsNeun", { field: "date", values: "YYYY-MM-DD" }) }, 400);
      const review = svc.open(level, date);
      const pending = svc.pending().filter((p) => !(p.level === review.level && p.periodStart === review.periodStart));
      return c.json({ review, pending });
    }),
  );

  app.get("/plan/reviews/pending", (c) => run(c, () => c.json({ pending: svc.pending() })));

  app.get("/plan/reviews/:id", (c) => {
    const id = idOf(c.req.param("id"));
    const r = id ? svc.get(id) : null;
    return r ? c.json({ review: r }) : c.json({ error: "not_found" }, 404);
  });

  app.post("/plan/reviews/:id/goals/:goalId", (c) =>
    run(c, async () => {
      const id = idOf(c.req.param("id"));
      if (!id) return c.json({ error: "not_found" }, 404);
      const b = await body(c);
      return c.json(await svc.decide(id, c.req.param("goalId"), { choice: b.choice, ...(b.target !== undefined ? { target: b.target } : {}) }, "me"));
    }),
  );

  app.post("/plan/reviews/:id/learnings/:key/save", (c) =>
    run(c, () => {
      const id = idOf(c.req.param("id"));
      const key = c.req.param("key");
      if (!id || !/^l[0-9a-f]{8}$/.test(key)) return c.json({ error: "not_found" }, 404);
      return c.json(svc.saveLearning(id, key));
    }),
  );

  app.post("/plan/reviews/:id/finish", (c) =>
    run(c, async () => {
      const id = idOf(c.req.param("id"));
      if (!id) return c.json({ error: "not_found" }, 404);
      const b = await body(c);
      return c.json({ review: svc.finish(id, b.note, "me") });
    }),
  );

  return app;
}
