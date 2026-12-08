// 운동·건강 입구·직접 만드는 앱 모듈 API 시험(U23): 실제 모듈 목록으로 core 를 만들고 web /api 와 machine /ingest/health 를 부른다.
// 리스너는 열지 않는다(Hono request). 시험 자료는 모두 가짜.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildCore, type Core } from "../core.ts";
import { MODULES } from "./index.ts";

let core: Core;
beforeEach(async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-workout-"));
  core = await buildCore({
    env: { OTTO_DATA_DIR: dir, OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off" },
    modules: MODULES,
    log: () => {},
  });
});
afterEach(() => core.ctx.repo.db.close());

const call = async (method: string, url: string, body?: unknown) => {
  const r = await core.web.request(`/api${url}`, {
    method,
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, body: (await r.json()) as Record<string, any> };
};

const ingest = async (body: unknown, auth?: string) => {
  const r = await core.machine.request("/ingest/health", {
    method: "POST",
    headers: { "content-type": "application/json", ...(auth === undefined ? {} : { authorization: auth }) },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return { status: r.status, body: (await r.json()) as Record<string, any> };
};

const RUN = { source: "health", workouts: [{ id: "FAKE-1", type: "Running", start: "2026-12-08T07:00:00+09:00", durationS: 1920, distanceM: 5000 }] };

describe("운동 API", () => {
  it("레지스트리에 운동이 더해지고 /api/records/workout 공통 경로가 돈다", async () => {
    expect(core.modules.map((m) => m.name)).toEqual(expect.arrayContaining(["records", "workout", "custom-apps"]));
    const apps = (await call("GET", "/records/apps")).body.apps.map((a: { app: string }) => a.app);
    expect(apps).toEqual(["ledger", "diary", "calendar", "meal", "reading", "travel", "memo", "workout", "videos"]);
    const made = await call("POST", "/records/workout", { date: "2026-12-08", kind: "run", distanceM: 10000, durationS: "50:00" });
    expect(made.status).toBe(201);
    expect(made.body.record.paceLabel).toBe("5'00\"/km");
    expect((await call("GET", "/records/workout?from=2026-12-01&to=2026-12-31")).body.records).toHaveLength(1);
  });

  it("웨이트 + 세트 만들기 → 읽기(순서대로) → 세트 바꾸기, 주 횟수", async () => {
    const made = await call("POST", "/workouts", {
      fields: { date: "2026-12-08", kind: "weight", title: "가짜 상체" },
      sets: [
        { exercise: "벤치프레스", weightKg: 50, reps: 8 },
        { exercise: "벤치프레스", weightKg: 55, reps: 6 },
        { exercise: "딥스", reps: 10 },
      ],
    });
    expect(made.status).toBe(201);
    const id = made.body.workout.id as number;
    const got = await call("GET", `/workouts/${id}`);
    expect(got.body.workout.sets.map((s: { seq: number; exercise: string; weightKg: number | null; reps: number }) => [s.seq, s.exercise, s.weightKg, s.reps])).toEqual([
      [1, "벤치프레스", 50, 8],
      [2, "벤치프레스", 55, 6],
      [3, "딥스", null, 10],
    ]);
    expect((await call("PUT", `/workouts/${id}/sets`, { sets: [{ exercise: "푸시업", reps: 20 }] })).body.workout.sets).toHaveLength(1);
    expect((await call("PUT", `/workouts/${id}/sets`, { sets: [{ reps: 20 }] })).status).toBe(400);
    expect((await call("PUT", "/workouts/9999/sets", { sets: [] })).status).toBe(404);
    expect((await call("GET", "/workouts/9999")).status).toBe(404);
    await call("POST", "/records/workout", { date: "2026-12-10", kind: "other", title: "가짜 수영" });
    await call("POST", "/records/workout", { date: "2026-12-10", kind: "body", weightKg: 70 });
    expect((await call("GET", "/workouts/week?date=2026-12-09")).body).toMatchObject({ from: "2026-12-07", to: "2026-12-13", count: 2, byKind: { weight: 1, other: 1, body: 0 } });
    expect((await call("GET", "/workouts/week?date=어제")).status).toBe(400);
  });
});

describe("건강 입구 /ingest/health", () => {
  it("토큰 없거나 틀리면 401, 토큰을 만들기 전에도 401", async () => {
    expect((await ingest(RUN)).status).toBe(401);
    expect((await ingest(RUN, "Bearer wrong-token")).status).toBe(401);
    expect((await call("GET", "/health/ingest")).body).toMatchObject({ configured: false });
    const { token } = (await call("POST", "/health/ingest/token")).body as { token: string };
    expect((await call("GET", "/health/ingest")).body).toMatchObject({ configured: true });
    expect((await ingest(RUN)).status).toBe(401);
    expect((await ingest(RUN, `Bearer ${token}wrong`)).status).toBe(401);
    expect((await ingest(RUN, token)).status).toBe(401);
    expect((await ingest(RUN, `Bearer ${token}`)).status).toBe(200);
    await call("DELETE", "/health/ingest/token");
    expect((await ingest(RUN, `Bearer ${token}`)).status).toBe(401);
    expect(core.ctx.repo.db.prepare("SELECT COUNT(*) AS n FROM rec_workout").get()).toEqual({ n: 1 });
  });

  it("같은 ext_id 를 두 번 보내면 한 줄만 남는다", async () => {
    const { token } = (await call("POST", "/health/ingest/token")).body as { token: string };
    const auth = `Bearer ${token}`;
    expect((await ingest(RUN, auth)).body).toMatchObject({ received: 1, created: 1, updated: 0 });
    expect((await ingest(RUN, auth)).body).toMatchObject({ received: 1, created: 0, updated: 1 });
    const rows = (await call("GET", "/records/workout")).body.records;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ extId: "health:FAKE-1", kind: "run", source: "health", paceSecPerKm: 384 });
    expect((await ingest("{깨진", auth)).status).toBe(400);
    expect((await ingest({ workouts: 1 }, auth)).status).toBe(400);
    // 앱 API 는 machine 리스너에 없다
    expect((await core.machine.request("/api/workouts/week")).status).toBe(404);
  });
});

describe("직접 만드는 앱 API", () => {
  it("칸 두 개로 만들고 줄 넣기, 정의에 없는 칸은 400, 같은 ext_id 두 번 = 한 줄", async () => {
    const made = await call("POST", "/custom-apps", {
      name: "가짜 물 마시기",
      spec: { cols: [{ key: "date", header: "날짜", kind: "date" }, { key: "ml", header: "양", kind: "number", unit: "ml" }], date: "date" },
    });
    expect(made.status).toBe(201);
    const id = made.body.app.id as number;
    expect((await call("POST", `/custom-apps/${id}/rows`, { date: "2026-12-08", ml: 300 })).status).toBe(201);
    const bad = await call("POST", `/custom-apps/${id}/rows`, { data: { date: "2026-12-08", cups: 2 } });
    expect(bad.status).toBe(400);
    expect(bad.body.problems).toEqual(["정의에 없는 칸: cups"]);
    expect((await call("PUT", `/custom-apps/${id}/rows/ext/sheet-1`, { data: { date: "2026-12-07", ml: 100 } })).status).toBe(201);
    expect((await call("PUT", `/custom-apps/${id}/rows/ext/sheet-1`, { data: { ml: 150 } })).status).toBe(200);
    const rows = (await call("GET", `/custom-apps/${id}/rows`)).body.rows;
    expect(rows.map((r: { data: { ml: number } }) => r.data.ml)).toEqual([300, 150]);
    const rowId = rows[0].id as number;
    expect((await call("PATCH", `/custom-apps/${id}/rows/${rowId}`, { ml: 350 })).body.row.data.ml).toBe(350);
    expect((await call("DELETE", `/custom-apps/${id}/rows/${rowId}`)).status).toBe(200);
    expect((await call("GET", `/custom-apps/${id}/rows/${rowId}`)).status).toBe(404);
    expect((await call("GET", "/custom-apps/9999/rows")).status).toBe(404);
    expect((await call("POST", `/custom-apps/${id}/archive`)).body.app.archivedAt).not.toBeNull();
    expect((await call("GET", "/custom-apps")).body.apps).toEqual([]);
    expect((await call("POST", "/custom-apps", { name: "x", spec: { cols: [] } })).status).toBe(400);
  });
});
