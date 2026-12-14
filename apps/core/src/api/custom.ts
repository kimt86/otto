// 직접 만드는 앱 API(U23) — web 리스너 /api/custom-apps 아래(Access 뒤). 사용자가 앱에서 직접 하는 일이라 승인 없이, 쓰기는 감사 로그(actor me).
//   GET    /custom-apps?archived=1                  앱 목록(보관한 것만은 archived=1)
//   POST   /custom-apps                             만들기 {name, spec, extId?}
//   GET    /custom-apps/:id
//   PATCH  /custom-apps/:id                         {name?, spec?} — 있던 칸은 못 지움(hidden 으로)·종류 못 바꿈
//   POST   /custom-apps/:id/archive · /unarchive
//   DELETE /custom-apps/:id                         앱과 줄 모두 지움
//   GET    /custom-apps/:id/rows?from&to&line&limit&offset
//   POST   /custom-apps/:id/rows                    {data, extId?, sourceLineId?} 또는 칸을 바로 담은 몸
//   PUT    /custom-apps/:id/rows/ext/:extId         ext_id 로 넣거나 고치기 {data}
//   GET·PATCH·DELETE /custom-apps/:id/rows/:rowId
import { Hono, type Context } from "hono";
import type { CustomStore } from "../records/custom.ts";
import { RecordError } from "../records/store.ts";
import { t } from "../i18n.ts";

function fail(c: Context, e: unknown) {
  if (e instanceof RecordError) {
    const status = e.code === "invalid" ? 400 : 404;
    return c.json({ error: e.code, message: e.message, problems: e.problems }, status);
  }
  throw e;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const idOf = (s: string | undefined): number => {
  const n = Number(s);
  if (!Number.isInteger(n) || n <= 0) throw new RecordError("not_found", t("coreApi.badNumber"));
  return n;
};

/** 몸 → {data, extId, sourceLineId}. {data:{…}} 꼴과 칸을 바로 담은 꼴 둘 다 */
function splitRow(b: Record<string, unknown>): { data: Record<string, unknown>; extId?: unknown; sourceLineId?: unknown } {
  const { data, extId, sourceLineId, ...rest } = b;
  return { data: isObj(data) ? data : rest, extId, sourceLineId };
}

export function customRoutes(store: CustomStore): Hono {
  const app = new Hono();
  const body = async (c: Context) => {
    const b = await c.req.json().catch(() => null);
    if (!isObj(b)) throw new RecordError("invalid", t("coreApi.needJsonBody"));
    return b;
  };

  app.get("/custom-apps", (c) => c.json({ apps: store.listApps({ archived: c.req.query("archived") === "1" }) }));

  app.post("/custom-apps", async (c) => {
    try {
      const b = await body(c);
      return c.json({ app: store.createApp({ name: b.name, spec: b.spec, extId: b.extId }, "me") }, 201);
    } catch (e) {
      return fail(c, e);
    }
  });

  app.get("/custom-apps/:id", (c) => {
    try {
      return c.json({ app: store.app(idOf(c.req.param("id"))) });
    } catch (e) {
      return fail(c, e);
    }
  });

  app.patch("/custom-apps/:id", async (c) => {
    try {
      const b = await body(c);
      return c.json({ app: store.updateApp(idOf(c.req.param("id")), { ...(b.name !== undefined ? { name: b.name } : {}), ...(b.spec !== undefined ? { spec: b.spec } : {}) }, "me") });
    } catch (e) {
      return fail(c, e);
    }
  });

  for (const [path, archived] of [
    ["archive", true],
    ["unarchive", false],
  ] as const) {
    app.post(`/custom-apps/:id/${path}`, (c) => {
      try {
        return c.json({ app: store.setArchived(idOf(c.req.param("id")), archived, "me") });
      } catch (e) {
        return fail(c, e);
      }
    });
  }

  app.delete("/custom-apps/:id", (c) => {
    try {
      return store.deleteApp(idOf(c.req.param("id")), "me") ? c.json({ ok: true }) : c.json({ error: "not_found" }, 404);
    } catch (e) {
      return fail(c, e);
    }
  });

  app.get("/custom-apps/:id/rows", (c) => {
    try {
      const q = c.req.query();
      const line = q.line ? Number(q.line) : undefined;
      if (line !== undefined && !(Number.isInteger(line) && line > 0)) return c.json({ error: "invalid", message: t("coreApi.lineIsLineNo") }, 400);
      const rows = store.listRows(idOf(c.req.param("id")), {
        ...(q.from ? { from: q.from } : {}),
        ...(q.to ? { to: q.to } : {}),
        ...(line ? { sourceLineId: line } : {}),
        ...(q.limit ? { limit: Number(q.limit) || 500 } : {}),
        ...(q.offset ? { offset: Number(q.offset) || 0 } : {}),
      });
      return c.json({ rows });
    } catch (e) {
      return fail(c, e);
    }
  });

  app.post("/custom-apps/:id/rows", async (c) => {
    try {
      const { data, extId, sourceLineId } = splitRow(await body(c));
      return c.json({ row: store.createRow(idOf(c.req.param("id")), data, { actor: "me", extId, sourceLineId }) }, 201);
    } catch (e) {
      return fail(c, e);
    }
  });

  app.put("/custom-apps/:id/rows/ext/:extId", async (c) => {
    try {
      const { data, sourceLineId } = splitRow(await body(c));
      const r = store.upsertRowByExtId(idOf(c.req.param("id")), c.req.param("extId"), data, { actor: "me", sourceLineId });
      return c.json(r, r.created ? 201 : 200);
    } catch (e) {
      return fail(c, e);
    }
  });

  app.get("/custom-apps/:id/rows/:rowId", (c) => {
    try {
      const r = store.getRow(idOf(c.req.param("id")), idOf(c.req.param("rowId")));
      return r ? c.json({ row: r }) : c.json({ error: "not_found" }, 404);
    } catch (e) {
      return fail(c, e);
    }
  });

  app.patch("/custom-apps/:id/rows/:rowId", async (c) => {
    try {
      const { data } = splitRow(await body(c));
      const r = store.updateRow(idOf(c.req.param("id")), idOf(c.req.param("rowId")), data, { actor: "me" });
      return r ? c.json({ row: r }) : c.json({ error: "not_found" }, 404);
    } catch (e) {
      return fail(c, e);
    }
  });

  app.delete("/custom-apps/:id/rows/:rowId", (c) => {
    try {
      return store.deleteRow(idOf(c.req.param("id")), idOf(c.req.param("rowId")), { actor: "me" }) ? c.json({ ok: true }) : c.json({ error: "not_found" }, 404);
    } catch (e) {
      return fail(c, e);
    }
  });

  return app;
}
