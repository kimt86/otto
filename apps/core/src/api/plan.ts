// 계획 API(U26) — web 리스너 /api/plan 아래(Access 뒤). 사용자가 앱에서 직접 하는 일이라 승인 없이, 쓰기는 모두 감사 로그(actor me).
//   GET    /plan?date=                     한눈: 그 날이 든 주·달·해 목표(진척·상한)와 인생 층
//                                            + upcoming.year: 다음 해 목표(그 날이 12월이거나 다음 해 목표가 있을 때 — F1-1)
//   GET    /plan/beats?date=               진척의 결: 셀 수 있는 목표마다 눈금 칸 값(주 요일 7 · 달 주 칸 · 해 12달, 안 온 칸 null — D2-2)
//   GET    /plan/goals?level=&date=&status=   목록(status live 기본 · all · 상태 하나)
//   GET    /plan/goals/:id                 목표 하나 + 붙은 프로젝트(확인·권함)
//   POST   /plan/goals                     만들기 {text, level?, date?, parentId?, measure?, sort?} → 201 {goal, cap{overCap…}, draft, suggested}
//                                            measure 를 안 주면 초안(규칙 → 모델 → check). 상한을 넘어도 만든다(overCap 만)
//   PATCH  /plan/goals/:id                 고치기 {text?, parentId?, measure?, status?, sort?}
//   DELETE /plan/goals/:id                 지우기(묶인 할 일은 떼고 프로젝트 태그는 지움)
//   POST   /plan/measure/draft             세는 법 초안 {text, level?} → {measure, explain, by, level}
//   GET    /plan/sources                   셀 수 있는 기록(source 레지스트리)
//   GET    /plan/life · PUT /plan/life     인생 층 {direction, areas:[{name, vision}]}(숫자 칸 없음)
//   GET    /plan/caps · PUT /plan/caps     층마다 권장 상한 {week?, month?, year?}
//   POST   /plan/tags/confirm              프로젝트 목표 태그 권함 확인 {projectId, goalId}(suggested=0)
//   POST   /plan/tags/dismiss              권함 떼기 {projectId, goalId}(다시 권하지 않음)
import { Hono, type Context } from "hono";
import { ProjectError } from "../projects/service.ts";
import { LEVELS, type Level } from "../plan/period.ts";
import { SOURCE_IDS, SOURCES } from "../plan/measure.ts";
import { GOAL_STATUSES, PlanError, type GoalStatus, type PlanStore } from "../plan/store.ts";
import { t as tr } from "../i18n.ts";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function fail(c: Context, e: unknown) {
  if (e instanceof PlanError) return c.json({ error: e.code, message: e.message }, e.code === "invalid" ? 400 : 404);
  if (e instanceof ProjectError) return c.json({ error: e.status === 404 ? "not_found" : "invalid", message: e.message }, e.status === 404 ? 404 : 400);
  throw e;
}

const levelOf = (v: string | undefined): Level | undefined | null => (v === undefined ? undefined : (LEVELS as string[]).includes(v) ? (v as Level) : null);

export function planRoutes(store: PlanStore): Hono {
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

  app.get("/plan", (c) => run(c, () => c.json(store.overview(c.req.query("date") || undefined))));

  app.get("/plan/beats", (c) => run(c, () => c.json(store.beats(c.req.query("date") || undefined))));

  app.get("/plan/goals", (c) =>
    run(c, () => {
      const q = c.req.query();
      const level = levelOf(q.level);
      if (level === null) return c.json({ error: "invalid", message: tr("coreApi.fieldIsEun", { field: "level", values: "year·month·week" }) }, 400);
      const status = q.status ?? "live";
      if (status !== "live" && status !== "all" && !GOAL_STATUSES.includes(status as GoalStatus)) return c.json({ error: "invalid", message: tr("coreApi.fieldIsNeun", { field: "status", values: `live·all·${GOAL_STATUSES.join("·")}` }) }, 400);
      return c.json({ goals: store.list({ ...(level ? { level } : {}), ...(q.date ? { date: q.date } : {}), status: status as GoalStatus | "live" | "all" }) });
    }),
  );

  app.get("/plan/goals/:id", (c) => {
    const g = store.get(c.req.param("id"));
    return g ? c.json({ goal: g, projects: store.projectsOf(g.id) }) : c.json({ error: "not_found" }, 404);
  });

  app.post("/plan/goals", async (c) => {
    const b = await body(c);
    if (!b) return c.json({ error: "invalid", message: tr("coreApi.needJsonBody") }, 400);
    return run(c, async () => c.json(await store.create(b, "me"), 201));
  });

  app.patch("/plan/goals/:id", async (c) => {
    const b = await body(c);
    if (!b) return c.json({ error: "invalid", message: tr("coreApi.needJsonBody") }, 400);
    return run(c, () => c.json({ goal: store.update(c.req.param("id"), b, "me") }));
  });

  app.delete("/plan/goals/:id", (c) => run(c, () => (store.remove(c.req.param("id"), "me") ? c.json({ ok: true }) : c.json({ error: "not_found" }, 404))));

  app.post("/plan/measure/draft", async (c) => {
    const b = await body(c);
    if (!b || typeof b.text !== "string") return c.json({ error: "invalid", message: tr("coreApi.needFieldYo", { field: "text" }) }, 400);
    const level = levelOf(b.level === undefined ? undefined : String(b.level));
    if (level === null) return c.json({ error: "invalid", message: tr("coreApi.fieldIsEun", { field: "level", values: "year·month·week" }) }, 400);
    return run(c, async () => c.json(await store.draft(b.text as string, level)));
  });

  app.get("/plan/sources", (c) =>
    c.json({
      sources: SOURCE_IDS.map((id) => {
        const d = SOURCES[id];
        const m = { source: id, agg: d.aggs[0]!, period: "week" as const, target: 1 };
        return { id, label: d.label(m), unit: d.unit(m), aggs: d.aggs, filters: d.filters };
      }),
    }),
  );

  app.get("/plan/life", (c) => c.json(store.life()));
  app.put("/plan/life", async (c) => {
    const b = await body(c);
    if (!b) return c.json({ error: "invalid", message: tr("coreApi.needJsonBody") }, 400);
    return run(c, () => c.json(store.saveLife(b, "me")));
  });

  app.get("/plan/caps", (c) => c.json({ caps: store.caps() }));
  app.put("/plan/caps", async (c) => {
    const b = await body(c);
    if (!b) return c.json({ error: "invalid", message: tr("coreApi.needJsonBody") }, 400);
    return run(c, () => c.json({ caps: store.setCaps(b) }));
  });

  const tagBody = async (c: Context) => {
    const b = await body(c);
    return b && typeof b.projectId === "string" && typeof b.goalId === "string" && b.projectId && b.goalId ? { projectId: b.projectId, goalId: b.goalId } : null;
  };
  app.post("/plan/tags/confirm", async (c) => {
    const t = await tagBody(c);
    if (!t) return c.json({ error: "invalid", message: tr("coreApi.needFieldYo", { field: "projectId·goalId" }) }, 400);
    return run(c, () => {
      store.confirmTag(t.projectId, t.goalId, "me");
      return c.json({ ok: true, projects: store.projectsOf(t.goalId) });
    });
  });
  app.post("/plan/tags/dismiss", async (c) => {
    const t = await tagBody(c);
    if (!t) return c.json({ error: "invalid", message: tr("coreApi.needFieldYo", { field: "projectId·goalId" }) }, 400);
    return run(c, () => (store.dismissTag(t.projectId, t.goalId, "me") ? c.json({ ok: true }) : c.json({ error: "not_found" }, 404)));
  });

  return app;
}
