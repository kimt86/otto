// 할 일 API(U21) — web 리스너 /api/todos 아래(Access 뒤). 사용자가 앱에서 직접 하는 일이라 승인 없이, 쓰기는 모두 감사 로그(actor me).
//   GET    /todos?view=today|open|done|dropped&project=&goal=&from=&to=&limit=   (기본 today: 날짜 없음 + 오늘 마감 + 지난 마감)
//   GET    /todos/:id
//   POST   /todos                     만들기 {title, notes?, dueDate?, dueTime?, remindAt?, repeat?, goalId?, projectId?, sort?, source?, sourceRef?}
//                                      → 201 새로 · 200 같은 (source, sourceRef) 가 이미 있음(그 줄)
//   PATCH  /todos/:id                 고치기(준 칸만, null 은 비우기)
//   POST   /todos/:id/done            완료 → {todo, next}(반복이면 다음 할 일)
//   POST   /todos/:id/reopen          되살리기
//   POST   /todos/:id/drop            버리기
//   DELETE /todos/:id                 지우기
//   POST   /todos/:id/link            목표·프로젝트 묶기 {goalId?, projectId?}(null 은 떼기, 프로젝트는 하나)
//   GET    /todos/:id/suggest         어울리는 목표·프로젝트 후보 {goals, projects, by}
import { Hono, type Context } from "hono";
import { TODO_SOURCES, TodoError, type TodoSource, type TodoStore } from "../todos/store.ts";
import { t as tr } from "../i18n.ts";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function fail(c: Context, e: unknown) {
  if (e instanceof TodoError) return c.json({ error: e.code, message: e.message }, e.code === "invalid" ? 400 : 404);
  throw e;
}

const idOf = (c: Context): number | null => {
  const n = Number(c.req.param("id"));
  return Number.isInteger(n) && n > 0 ? n : null;
};

export function todoRoutes(store: TodoStore): Hono {
  const app = new Hono();

  app.get("/todos", (c) => {
    const q = c.req.query();
    const limit = q.limit ? Number(q.limit) || undefined : undefined;
    try {
      switch (q.view ?? "today") {
        case "today":
          return c.json({ view: "today", date: store.today(), todos: store.listToday() });
        case "open":
          return c.json({ view: "open", todos: store.listOpen({ ...(q.project ? { projectId: q.project } : {}), ...(q.goal ? { goalId: q.goal } : {}), ...(limit ? { limit } : {}) }) });
        case "done":
        case "dropped":
          return c.json({
            view: q.view,
            todos: store.listFinished({ status: q.view === "dropped" ? "dropped" : "done", ...(q.from ? { from: q.from } : {}), ...(q.to ? { to: q.to } : {}), ...(q.project ? { projectId: q.project } : {}), ...(limit ? { limit } : {}) }),
          });
        default:
          return c.json({ error: "invalid", message: tr("coreApi.fieldIsNeun", { field: "view", values: "today·open·done·dropped" }) }, 400);
      }
    } catch (e) {
      return fail(c, e);
    }
  });

  app.get("/todos/:id", (c) => {
    const id = idOf(c);
    const t = id ? store.get(id) : null;
    return t ? c.json({ todo: t }) : c.json({ error: "not_found" }, 404);
  });

  app.post("/todos", async (c) => {
    const b = await c.req.json().catch(() => null);
    if (!isObj(b)) return c.json({ error: "invalid", message: tr("coreApi.needJsonBody") }, 400);
    const { source, sourceRef, ...fields } = b;
    if (source !== undefined && !TODO_SOURCES.includes(source as TodoSource)) return c.json({ error: "invalid", message: tr("coreApi.fieldIsNeun", { field: "source", values: TODO_SOURCES.join("·") }) }, 400);
    if (sourceRef !== undefined && sourceRef !== null && typeof sourceRef !== "string") return c.json({ error: "invalid", message: tr("coreApi.sourceRefText") }, 400);
    try {
      const r = store.create(fields, { actor: "me", ...(source ? { source: source as TodoSource } : {}), sourceRef: (sourceRef as string | null | undefined) ?? null });
      return c.json({ todo: r.todo, created: r.created }, r.created ? 201 : 200);
    } catch (e) {
      return fail(c, e);
    }
  });

  const withId = (f: (id: number, c: Context) => Response | Promise<Response>) => async (c: Context) => {
    const id = idOf(c);
    if (!id) return c.json({ error: "not_found" }, 404);
    try {
      return await f(id, c);
    } catch (e) {
      return fail(c, e);
    }
  };

  app.patch(
    "/todos/:id",
    withId(async (id, c) => {
      const b = await c.req.json().catch(() => null);
      if (!isObj(b)) return c.json({ error: "invalid", message: tr("coreApi.needJsonBody") }, 400);
      return c.json({ todo: store.update(id, b, "me") });
    }),
  );
  app.post("/todos/:id/done", withId((id, c) => c.json(store.complete(id, "me"))));
  app.post("/todos/:id/reopen", withId((id, c) => c.json({ todo: store.reopen(id, "me") })));
  app.post("/todos/:id/drop", withId((id, c) => c.json({ todo: store.drop(id, "me") })));
  app.delete("/todos/:id", withId((id, c) => (store.remove(id, "me") ? c.json({ ok: true }) : c.json({ error: "not_found" }, 404))));
  app.post(
    "/todos/:id/link",
    withId(async (id, c) => {
      const b = await c.req.json().catch(() => null);
      if (!isObj(b)) return c.json({ error: "invalid", message: tr("coreApi.needJsonBody") }, 400);
      return c.json({ todo: store.link(id, b, "me") });
    }),
  );
  app.get("/todos/:id/suggest", withId(async (id, c) => c.json(await store.suggest(id))));

  return app;
}
