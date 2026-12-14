// 운동 API(U23) — web 리스너 /api 아래(Access 뒤)와 machine 리스너 /ingest/health(Bearer 토큰).
// 운동 줄 목록·고치기·지우기·ext_id 는 /api/records/workout(U22 공통 경로)이 그대로 하고, 여기는 세트·주 횟수·건강 입구만.
//   POST   /workouts                    운동 + 세트 만들기 {fields, sets?, extId?, sourceLineId?}
//   GET    /workouts/week?date=         그 날이 든 주(월~일) 운동 횟수(몸 빼고)
//   GET    /workouts/:id                운동 + 세트(순서대로)
//   PUT    /workouts/:id/sets           세트 통째로 바꾸기 {sets:[{exercise, weightKg?, reps?, note?}]}
//   GET    /health/ingest               입구 상태 {configured}
//   POST   /health/ingest/token         새 토큰(값은 이 답에서 한 번만 — 옛 토큰은 바로 못 씀)
//   DELETE /health/ingest/token         토큰 지우기(입구 닫힘)
// machine:
//   POST   /ingest/health               Authorization: Bearer <토큰>, 몸은 docs/health-ingest.md 의 JSON
import { Hono, type Context } from "hono";
import { HealthToken, ingestHealth, MAX_BODY_BYTES } from "../records/health.ts";
import { RecordError, type RecordStore } from "../records/store.ts";
import type { Repo } from "../db/repo.ts";
import type { WorkoutStore } from "../records/workout.ts";
import { t } from "../i18n.ts";

function fail(c: Context, e: unknown) {
  if (e instanceof RecordError) {
    const status = e.code === "invalid" ? 400 : 404;
    return c.json({ error: e.code, message: e.message, problems: e.problems }, status);
  }
  throw e;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const intParam = (s: string | undefined): number | undefined => {
  const n = Number(s);
  return Number.isInteger(n) && n > 0 ? n : undefined;
};

export function workoutRoutes(workouts: WorkoutStore, token: HealthToken): Hono {
  const app = new Hono();

  app.post("/workouts", async (c) => {
    const b = await c.req.json().catch(() => null);
    if (!isObj(b)) return c.json({ error: "invalid", message: t("coreApi.needJsonBody") }, 400);
    try {
      const { fields, sets, extId, sourceLineId, ...rest } = b;
      const input = isObj(fields) ? fields : rest;
      return c.json({ workout: workouts.create(input, { actor: "me", sets, extId, sourceLineId }) }, 201);
    } catch (e) {
      return fail(c, e);
    }
  });

  app.get("/workouts/week", (c) => {
    try {
      const date = c.req.query("date");
      return c.json(workouts.weekCount(date || undefined));
    } catch (e) {
      return fail(c, e);
    }
  });

  app.get("/workouts/:id", (c) => {
    const id = intParam(c.req.param("id"));
    const w = id ? workouts.get(id) : undefined;
    return w ? c.json({ workout: w }) : c.json({ error: "not_found" }, 404);
  });

  app.put("/workouts/:id/sets", async (c) => {
    const b = await c.req.json().catch(() => null);
    if (!isObj(b)) return c.json({ error: "invalid", message: t("coreApi.needJsonBody") }, 400);
    try {
      const id = intParam(c.req.param("id"));
      const w = id ? workouts.setSets(id, b.sets, "me") : undefined;
      return w ? c.json({ workout: w }) : c.json({ error: "not_found" }, 404);
    } catch (e) {
      return fail(c, e);
    }
  });

  app.get("/health/ingest", (c) => c.json({ configured: token.configured(), path: "/ingest/health" }));
  app.post("/health/ingest/token", (c) => c.json({ token: token.issue("me"), path: "/ingest/health" }, 201));
  app.delete("/health/ingest/token", (c) => {
    token.revoke("me");
    return c.json({ ok: true });
  });

  return app;
}

/** machine 리스너: 건강 입구. 토큰이 없거나 틀리면 401(까닭 글은 같게 — 토큰이 있는지 알려 주지 않음) */
export function healthIngestRoutes(records: RecordStore, repo: Repo, token: HealthToken): Hono {
  const app = new Hono();
  app.post("/ingest/health", async (c) => {
    if (!token.check(c.req.header("authorization"))) return c.json({ error: "unauthorized" }, 401);
    const len = Number(c.req.header("content-length") ?? 0);
    if (len > MAX_BODY_BYTES) return c.json({ error: "too_large" }, 413);
    const text = await c.req.text();
    if (Buffer.byteLength(text) > MAX_BODY_BYTES) return c.json({ error: "too_large" }, 413);
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return c.json({ error: "invalid", message: t("coreApi.notJson") }, 400);
    }
    try {
      return c.json(ingestHealth(records, repo, body));
    } catch (e) {
      return fail(c, e);
    }
  });
  return app;
}
