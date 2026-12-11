// 계획 처음부터 다시 · 지난 계획(O-41, plan/archive.ts) — web 리스너 /api 아래. 사용자가 앱에서 직접 하는 일이라 승인 없이, 감사 로그 actor me.
//   GET    /plan/reset                       확인 시트 셈 {counts, empty, label}
//   POST   /plan/reset                       지금 계획을 보관하고 비움 → 201 {archive}. 비울 것이 없으면 400
//   GET    /plan/archives                    지난 계획 목록(최근 것 먼저) {archives}
//   POST   /plan/archives/:id/restore {replace?}   되살리기 → {restored, replaced}. 지금 계획이 있는데 replace 가 아니면 409 {counts}
import { Hono, type Context } from "hono";
import { ArchiveConflict, type PlanArchive } from "../plan/archive.ts";
import { PlanError } from "../plan/store.ts";

function fail(c: Context, e: unknown) {
  if (e instanceof ArchiveConflict) return c.json({ error: "conflict", message: e.message, counts: e.counts }, 409);
  if (e instanceof PlanError) return c.json({ error: e.code, message: e.message }, e.code === "invalid" ? 400 : 404);
  throw e;
}

export function planArchiveRoutes(archive: PlanArchive): Hono {
  const app = new Hono();
  const run = async (c: Context, f: () => Response | Promise<Response>) => {
    try {
      return await f();
    } catch (e) {
      return fail(c, e);
    }
  };
  app.get("/plan/reset", (c) => run(c, () => c.json(archive.preview())));
  app.post("/plan/reset", (c) => run(c, () => c.json({ archive: archive.reset("me") }, 201)));
  app.get("/plan/archives", (c) => run(c, () => c.json({ archives: archive.list() })));
  app.post("/plan/archives/:id/restore", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { replace?: unknown } | null;
    return run(c, () => c.json(archive.restore(c.req.param("id"), { replace: b?.replace === true }, "me")));
  });
  return app;
}
