// 프로젝트 API(U20) — 프로젝트 1급(projects/service.ts).
//   GET    /projects?archived=1          보고판 { now, projects, quietOver30d, archived? } — 최근 활동 순, 24시간 조용하면 folded
//   GET    /projects/:id                 방 하나(id 또는 이름) — 요약·목표 태그·저장소·세션(최근 활동 순)
//   POST   /projects                     직접 만들기 { name, repos?, goalIds? } → 201
//   PATCH  /projects/:id                 고치기 { name?, goalTags?: [{ goalId, suggested? }] }(태그는 넣기·고치기)
//   POST   /projects/:id/repos           저장소 붙이기 { host, path }(다른 프로젝트에 붙어 있으면 옮김)
//   DELETE /projects/:id/repos?host=&path=   저장소 떼기
//   DELETE /projects/:id/goals/:goalId   목표 태그 떼기
//   POST   /projects/:id/join            다른 기기의 같은 프로젝트 묶기 { from }(방의 joinable 에 있는 것만 — 아니면 409)
//   POST   /projects/:id/archive|unarchive   보관·되살리기
// 모모 그대로(2026-12-05 프로젝트에 시키기): POST /projects/:key/route { text, sessions? } → 어느 세션에 보낼지(cc/route.ts). 보내지는 않는다 —
//   웹이 기존 POST /api/otto/send-to-session(세션) · POST /api/cc/hosts/:host/sessions(새 세션)로 보낸다.
//   POST /projects/:key/route/log { event, ... } — 웹이 보낸·취소한·새로 띄운 것을 감사 로그에(글은 길이만).
import { MAX_PROMPT_CHARS } from "@otto/shared";
import { Hono, type Context } from "hono";
import { z } from "zod";
import type { ProjectRouter, RouteSession } from "../cc/route.ts";
import type { Repo } from "../db/repo.ts";
import { ProjectError, type ProjectsService } from "../projects/service.ts";
import type { ProjSession } from "../projects/rules.ts";
import { t as tr } from "../i18n.ts";

const RouteBody = z.object({
  text: z.string().trim().min(1, { error: () => tr("coreApi.noTask") }).max(MAX_PROMPT_CHARS),
  /** 웹 띠의 세션들(host/sessionId) — 웹이 함께 주면 그것을 쓴다. 없으면 프로젝트(id·이름)로 찾는다 */
  sessions: z.array(z.string().min(3).max(220)).max(200).optional(),
});

const LogBody = z.object({
  event: z.enum(["sent", "cancelled", "new_session", "failed"]),
  /** auto 5초 뒤 저절로 · pick 후보를 눌러 · new 새 세션 */
  how: z.enum(["auto", "pick", "new"]).optional(),
  host: z.string().max(100).optional(),
  sessionId: z.string().max(100).optional(),
  chars: z.number().int().min(0).max(1_000_000).optional(),
  error: z.string().max(300).optional(),
});

const RepoBody = z.object({ host: z.string().trim().min(1).max(100), path: z.string().trim().min(1).max(1000) });
const CreateBody = z.object({
  name: z.string().trim().min(1, { error: () => tr("coreApi.projectNoName") }).max(80),
  repos: z.array(RepoBody).max(20).optional(),
  goalIds: z.array(z.string().trim().min(1).max(100)).max(20).optional(),
});
const PatchBody = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  /** 폴더 붙이기·떼기(바꾸기 = 둘 다) — 이름과 한 번에 저장된다 */
  addRepos: z.array(RepoBody).max(20).optional(),
  removeRepos: z.array(RepoBody).max(20).optional(),
  goalTags: z.array(z.object({ goalId: z.string().trim().min(1).max(100), suggested: z.boolean().optional() })).max(20).optional(),
});

type LiveSession = ProjSession & { hostConnected: boolean };

export interface ProjectRouteDeps {
  repo: Repo;
  router: ProjectRouter;
  /** CcService.sessions() — 호스트 연결·워크스페이스 포함 */
  sessions: () => LiveSession[];
  displayName: (s: ProjSession) => string;
  now?: () => number;
}

const bad = (c: Context, message: string) => c.json({ error: "bad_request", message }, 400);

async function body<T>(c: Context, schema: z.ZodType<T>): Promise<{ ok: true; data: T } | { ok: false; message: string }> {
  const parsed = schema.safeParse(await c.req.json().catch(() => null));
  return parsed.success ? { ok: true, data: parsed.data } : { ok: false, message: parsed.error.issues[0]?.message ?? tr("coreApi.badFormat") };
}

export function projectsRoutes(projects: ProjectsService, route?: ProjectRouteDeps): Hono {
  const app = new Hono();

  /** 서비스 오류 → 400·404 */
  const guard = async (c: Context, f: () => Response | Promise<Response>): Promise<Response> => {
    try {
      return await f();
    } catch (e) {
      if (e instanceof ProjectError) return c.json({ error: e.status === 404 ? "not_found" : "bad_request", message: e.message }, e.status === 404 ? 404 : e.status === 409 ? 409 : 400);
      throw e;
    }
  };
  const idOf = (c: Context) => projects.find(c.req.param("id") ?? "")?.id ?? null;

  app.get("/projects", async (c) => c.json(await projects.list({ archived: c.req.query("archived") === "1" || c.req.query("archived") === "true" })));

  app.get("/projects/:id", async (c) => {
    const v = await projects.room(c.req.param("id"));
    return v ? c.json(v) : c.json({ error: "not_found" }, 404);
  });

  app.post("/projects", async (c) => {
    const b = await body(c, CreateBody);
    if (!b.ok) return bad(c, b.message);
    return guard(c, async () => {
      const p = projects.create({ name: b.data.name, repos: b.data.repos ?? [], goalIds: b.data.goalIds ?? [], by: "user" });
      return c.json(await projects.room(p.id), 201);
    });
  });

  app.patch("/projects/:id", async (c) => {
    const id = idOf(c);
    if (!id) return c.json({ error: "not_found" }, 404);
    const b = await body(c, PatchBody);
    if (!b.ok) return bad(c, b.message);
    return guard(c, async () => {
      const { name, addRepos, removeRepos } = b.data;
      const { movedFrom } = name || addRepos?.length || removeRepos?.length ? projects.edit(id, { name, add: addRepos, remove: removeRepos }) : { movedFrom: [] };
      for (const t of b.data.goalTags ?? []) projects.setGoalTag(id, t.goalId, !!t.suggested);
      return c.json({ ...(await projects.room(id)), movedFrom });
    });
  });

  app.post("/projects/:id/repos", async (c) => {
    const id = idOf(c);
    if (!id) return c.json({ error: "not_found" }, 404);
    const b = await body(c, RepoBody);
    if (!b.ok) return bad(c, b.message);
    return guard(c, async () => {
      const r = projects.addRepo(id, b.data, "user");
      return c.json({ ...(await projects.room(id)), movedFrom: r.movedFrom });
    });
  });

  app.delete("/projects/:id/repos", async (c) => {
    const id = idOf(c);
    if (!id) return c.json({ error: "not_found" }, 404);
    const host = c.req.query("host");
    const dir = c.req.query("path");
    if (!host || !dir) return bad(c, tr("coreApi.needField", { field: "host·path" }));
    return guard(c, () => (projects.removeRepo(id, host, dir) ? c.json({ ok: true }) : c.json({ error: "not_found" }, 404)));
  });

  app.delete("/projects/:id/goals/:goalId", async (c) => {
    const id = idOf(c);
    if (!id) return c.json({ error: "not_found" }, 404);
    return guard(c, () => (projects.removeGoalTag(id, c.req.param("goalId")) ? c.json({ ok: true }) : c.json({ error: "not_found" }, 404)));
  });

  app.post("/projects/:id/join", async (c) => {
    const id = idOf(c);
    if (!id) return c.json({ error: "not_found" }, 404);
    const b = await body(c, z.object({ from: z.string().trim().min(1).max(100) }));
    if (!b.ok) return bad(c, b.message);
    return guard(c, async () => {
      projects.join(id, b.data.from);
      return c.json(await projects.room(id));
    });
  });

  app.post("/projects/:id/archive", async (c) => {
    const id = idOf(c);
    if (!id) return c.json({ error: "not_found" }, 404);
    return guard(c, () => c.json(projects.archive(id)));
  });

  app.post("/projects/:id/unarchive", async (c) => {
    const id = idOf(c);
    if (!id) return c.json({ error: "not_found" }, 404);
    return guard(c, () => c.json(projects.unarchive(id)));
  });

  if (!route) return app;
  const now = route.now ?? Date.now;

  app.post("/projects/:key/route", async (c) => {
    const key = c.req.param("key");
    const parsed = RouteBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "bad_request", message: parsed.error.issues[0]?.message ?? tr("coreApi.badFormat") }, 400);
    const all = route.sessions();
    let members: LiveSession[];
    if (parsed.data.sessions) {
      const want = new Set(parsed.data.sessions);
      members = all.filter((s) => want.has(`${s.host}/${s.sessionId}`));
    } else {
      projects.syncAll();
      const id = projects.find(key)?.id;
      members = id ? all.filter((s) => projects.projectOf(s) === id) : [];
    }
    const list: RouteSession[] = members.map((s) => ({ ...s, name: route.displayName(s) }));
    const t0 = now();
    const r = await route.router.route(parsed.data.text, list);
    route.repo.audit("me", "project.route", key, {
      chars: parsed.data.text.length,
      sessions: list.length,
      sendable: r.sendable,
      via: r.via,
      confident: r.confident,
      pick: r.pick ? `${r.pick.host}/${r.pick.sessionId}` : null,
      candidates: r.candidates.map((x) => `${x.host}/${x.sessionId}`),
      ms: now() - t0,
    });
    return c.json(r);
  });

  app.post("/projects/:key/route/log", async (c) => {
    const parsed = LogBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "bad_request" }, 400);
    const { event, ...rest } = parsed.data;
    route.repo.audit("me", `project.route.${event}`, c.req.param("key"), rest);
    return c.json({ ok: true });
  });

  return app;
}
