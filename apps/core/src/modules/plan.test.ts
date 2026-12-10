// 계획 모듈·API 시험(U26): 실제 모듈 목록으로 core 를 만들고 /api/plan·/api/records·/api/projects·/api/todos 를 함께 부른다.
// 시험 자료는 모두 가짜. 시계는 실제 시각이라 날짜는 서버의 오늘(KST)이 든 주로 넣는다.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "../config.ts";
import { buildCore, type Core } from "../core.ts";
import { periodOf, today } from "../plan/period.ts";
import { MODULES } from "./index.ts";
import { measureModelFor } from "./plan.ts";

let core: Core | null = null;
afterEach(async () => {
  for (const m of core?.modules ?? []) await m.close?.();
  core?.ctx.repo.db.close();
  core = null;
});

async function make(now?: () => number): Promise<Core> {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-plan-"));
  core = await buildCore({
    env: { OTTO_DATA_DIR: dir, OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off", OTTO_POLICY_FILE: path.join(dir, "none.yaml") },
    modules: MODULES,
    log: () => {},
    ...(now ? { now } : {}),
  });
  return core;
}

const call = async (c: Core, method: string, url: string, body?: unknown) => {
  const r = await c.web.request(`/api${url}`, {
    method,
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, body: (await r.json()) as Record<string, any> };
};

describe("계획 API", () => {
  it("모듈이 등록되고, '이번 주 운동 4번' 은 규칙 세는 법 + 설명 줄, 운동 3개면 3/4, 4개면 달성", async () => {
    const c = await make();
    expect(c.modules.map((m) => m.name)).toContain("plan");
    const draft = await call(c, "POST", "/plan/measure/draft", { text: "이번 주 운동 4번" });
    expect(draft.body).toMatchObject({ measure: { source: "workout", agg: "count", period: "week", target: 4 }, explain: "운동 기록 횟수, 월~일, 4번이면 달성", by: "rule" });
    const made = await call(c, "POST", "/plan/goals", { text: "이번 주 운동 4번", measure: draft.body.measure });
    expect(made.status).toBe(201);
    const id = made.body.goal.id as string;
    expect(made.body.goal).toMatchObject({ level: "week", explain: "운동 기록 횟수, 월~일, 4번이면 달성", progress: { current: 0, target: 4 } });
    const week = periodOf("week", today());
    for (const d of [week.start, week.start, week.end]) expect((await call(c, "POST", "/records/workout", { date: d, kind: "run" })).status).toBe(201);
    expect((await call(c, "GET", `/plan/goals/${id}`)).body.goal.progress).toMatchObject({ current: 3, target: 4, achieved: false, text: "3/4" });
    await call(c, "POST", "/records/workout", { date: week.end, kind: "weight" });
    expect((await call(c, "GET", `/plan/goals/${id}`)).body.goal.progress).toMatchObject({ current: 4, achieved: true });
    const o = (await call(c, "GET", "/plan")).body;
    expect(o.levels.week.goals.map((g: { id: string }) => g.id)).toEqual([id]);
    expect((await call(c, "GET", "/plan/sources")).body.sources.map((s: { id: string }) => s.id)).toEqual(["workout", "expense", "income", "diary", "reading", "videos", "todos", "meal", "travel", "body"]);
  });

  it("'마음 편히 지내기' 는 check, 주 목표 6번째는 201 + overCap=true, 월 목표 위 묶음은 하나만", async () => {
    const c = await make();
    const calm = await call(c, "POST", "/plan/goals", { text: "마음 편히 지내기" });
    expect(calm.body.goal.measure).toEqual({ source: "check" });
    expect(calm.body.draft).toMatchObject({ by: "none" });
    for (let i = 2; i <= 5; i++) expect((await call(c, "POST", "/plan/goals", { text: `주 목표 ${i}`, level: "week" })).body.cap.overCap).toBe(false);
    const sixth = await call(c, "POST", "/plan/goals", { text: "주 목표 6", level: "week" });
    expect(sixth.status).toBe(201);
    expect(sixth.body.cap).toMatchObject({ overCap: true, count: 6, cap: 5 });
    const y1 = (await call(c, "POST", "/plan/goals", { text: "올해 건강", level: "year" })).body.goal.id;
    const y2 = (await call(c, "POST", "/plan/goals", { text: "올해 공부", level: "year" })).body.goal.id;
    const two = await call(c, "POST", "/plan/goals", { text: "이번 달 운동 12번", parentId: [y1, y2] });
    expect(two.status).toBe(400);
    expect(two.body.message).toContain("하나만");
    const one = await call(c, "POST", "/plan/goals", { text: "이번 달 운동 12번", parentId: y1 });
    expect(one.status).toBe(201);
    expect(one.body.goal).toMatchObject({ level: "month", parentId: y1 });
    expect((await call(c, "PATCH", `/plan/goals/${one.body.goal.id}`, { parentId: [y1, y2] })).status).toBe(400);
    expect((await call(c, "PATCH", "/plan/goals/nope", { text: "x" })).status).toBe(404);
    expect((await call(c, "PUT", "/plan/caps", { week: 7 })).body.caps).toEqual({ week: 7, month: 3, year: 5 });
    expect((await call(c, "GET", "/plan/goals?level=week")).body.goals).toHaveLength(6);
    expect((await call(c, "GET", "/plan/goals?level=day")).status).toBe(400);
  });

  it("인생 층 저장: 방향·영역만, 숫자 칸(target)은 400", async () => {
    const c = await make();
    expect((await call(c, "PUT", "/plan/life", { direction: "가짜 방향", areas: [{ name: "건강", vision: "가벼운 몸", target: 70 }] })).status).toBe(400);
    const ok = await call(c, "PUT", "/plan/life", { direction: "가짜 방향", areas: [{ name: "건강", vision: "가벼운 몸" }] });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ direction: "가짜 방향", areas: [{ name: "건강", vision: "가벼운 몸" }] });
    expect(JSON.stringify((await call(c, "GET", "/plan/life")).body.areas)).not.toMatch(/target|measure/);
  });

  it("목표 'otto 출시' → 프로젝트 otto 에 권함, 나중에 만든 프로젝트 'otto' 에도 권함, 확인하면 suggested=false, 겹치지 않으면 없음", async () => {
    const c = await make();
    const before = (await call(c, "POST", "/projects", { name: "otto" })).body;
    const goal = (await call(c, "POST", "/plan/goals", { text: "otto 출시", level: "month" })).body;
    expect(goal.suggested).toEqual([before.id]);
    expect((await call(c, "GET", `/projects/${before.id}`)).body.goalTags).toEqual([{ goalId: goal.goal.id, suggested: true }]);
    // 나중에 생긴 프로젝트(이름이 같은 다른 프로젝트)
    const after = (await call(c, "POST", "/projects", { name: "otto" })).body;
    expect((await call(c, "GET", `/projects/${after.id}`)).body.goalTags).toEqual([{ goalId: goal.goal.id, suggested: true }]);
    const trip = (await call(c, "POST", "/projects", { name: "가족 여행" })).body;
    expect((await call(c, "GET", `/projects/${trip.id}`)).body.goalTags).toEqual([]);
    expect((await call(c, "POST", "/plan/tags/confirm", { projectId: after.id, goalId: goal.goal.id })).status).toBe(200);
    expect((await call(c, "GET", `/projects/${after.id}`)).body.goalTags).toEqual([{ goalId: goal.goal.id, suggested: false }]);
    expect((await call(c, "POST", "/plan/tags/dismiss", { projectId: before.id, goalId: goal.goal.id })).status).toBe(200);
    expect((await call(c, "GET", `/projects/${before.id}`)).body.goalTags).toEqual([]);
    expect((await call(c, "GET", `/plan/goals/${goal.goal.id}`)).body.projects).toEqual([{ projectId: after.id, name: "otto", suggested: false }]);
  });

  it("고치기·내려놓기·지우기, 12월이면 다음 해 목표가 GET /plan upcoming.year 에(시계 2026-12-15 고정 — F1-1)", async () => {
    const c = await make(() => Date.parse("2026-12-15T09:00:00+09:00"));
    const y = (await call(c, "POST", "/plan/goals", { text: "올해 건강", level: "year" })).body.goal;
    const next = await call(c, "POST", "/plan/goals", { text: "새해 책 읽기", level: "year", date: "2027-03-01" });
    expect(next.status).toBe(201);
    let o = (await call(c, "GET", "/plan")).body;
    expect(o.date).toBe("2026-12-15");
    expect(o.levels.year.goals.map((g: { id: string }) => g.id)).toEqual([y.id]);
    expect(o.upcoming.year.period).toEqual({ start: "2027-01-01", end: "2027-12-31" });
    expect(o.upcoming.year.goals.map((g: { text: string }) => g.text)).toEqual(["새해 책 읽기"]);
    // 글·세는 법·위 목표 고치기
    const m = (await call(c, "POST", "/plan/goals", { text: "이번 달 운동 12번", level: "month", measure: { source: "workout", agg: "count", period: "month", target: 12 } })).body.goal;
    const fixed = await call(c, "PATCH", `/plan/goals/${m.id}`, { text: "이번 달 운동 10번", measure: { source: "workout", agg: "count", period: "month", target: 10 }, parentId: y.id });
    expect(fixed.status).toBe(200);
    expect(fixed.body.goal).toMatchObject({ text: "이번 달 운동 10번", parentId: y.id, measure: { target: 10 }, explain: "운동 기록 횟수, 1일~말일, 10번이면 달성" });
    expect((await call(c, "PATCH", `/plan/goals/${m.id}`, { parentId: null })).body.goal.parentId).toBeNull();
    // 내려놓기 → 한눈에서 빠짐, 지우기 → 404
    expect((await call(c, "PATCH", `/plan/goals/${m.id}`, { status: "dropped" })).body.goal.status).toBe("dropped");
    o = (await call(c, "GET", "/plan")).body;
    expect(o.levels.month.goals).toEqual([]);
    expect((await call(c, "DELETE", `/plan/goals/${next.body.goal.id}`)).status).toBe(200);
    expect((await call(c, "GET", `/plan/goals/${next.body.goal.id}`)).status).toBe(404);
    expect((await call(c, "GET", "/plan")).body.upcoming.year.goals).toEqual([]);
  });

  it("할 일: 계획 목표가 권하기 후보가 되고, goalId 로 묶으면 그 목표를 지울 때 묶음만 빠진다", async () => {
    const c = await make();
    const g = (await call(c, "POST", "/plan/goals", { text: "이번 주 운동 4번" })).body.goal;
    const t = (await call(c, "POST", "/todos", { title: "운동 30분" })).body.todo;
    expect((await call(c, "GET", `/todos/${t.id}/suggest`)).body.goals.map((x: { id: string }) => x.id)).toEqual([g.id]);
    expect((await call(c, "POST", `/todos/${t.id}/link`, { goalId: g.id })).body.todo.goalId).toBe(g.id);
    expect((await call(c, "DELETE", `/plan/goals/${g.id}`)).status).toBe(200);
    expect((await call(c, "GET", `/todos/${t.id}`)).body.todo.goalId).toBeNull();
  });

  it("H2-2: 저축·비상금은 check, 부수입은 수입 합, 지출 금액은 이하, 여행 횟수 — 시험 모드·열쇠 없음이면 세는 법 모델이 안 붙는다", async () => {
    const c = await make();
    expect(c.ctx.services.get("plan")!.modelName()).toBeNull();
    const draft = async (text: string) => (await call(c, "POST", "/plan/measure/draft", { text })).body;
    expect(await draft("저축 500만원")).toMatchObject({ measure: { source: "check" }, by: "rule" });
    expect(await draft("비상금 300만원 모으기")).toMatchObject({ measure: { source: "check" }, by: "rule" });
    expect(await draft("부수입 50만원 벌기")).toMatchObject({ measure: { source: "income", agg: "sum", target: 500_000 }, explain: "가계부 수입 합(월급 밖), 월~일, 50만원이면 달성", by: "rule" });
    expect(await draft("이번 주 지출 20만원")).toMatchObject({ measure: { source: "expense", direction: "atMost" }, explain: "가계부 지출 합, 월~일, 20만원 이하면 달성" });
    // 바깥(모델) 없이 규칙 → check
    expect(await draft("이번 달 외식 5번 이하")).toMatchObject({ measure: { source: "check" }, by: "none" });
    // 수입 합·여행 횟수는 기록에서 센다
    const income = (await call(c, "POST", "/plan/goals", { text: "부수입 50만원 벌기" })).body.goal;
    const trip = (await call(c, "POST", "/plan/goals", { text: "올해 여행 3번" })).body.goal;
    expect(trip).toMatchObject({ level: "year", measure: { source: "travel", agg: "count", period: "year", target: 3 }, explain: "여행 횟수, 1월~12월, 3번이면 달성" });
    const d = today();
    await call(c, "POST", "/records/ledger", { date: d, kind: "income", amount: 120_000, memo: "가짜 부업" });
    await call(c, "POST", "/records/ledger", { date: d, kind: "expense", amount: 90_000, memo: "가짜 장보기" });
    await call(c, "POST", "/records/travel", { title: "가짜 여행", startDate: d });
    expect((await call(c, "GET", `/plan/goals/${income.id}`)).body.goal.progress).toMatchObject({ current: 120_000, achieved: false });
    expect((await call(c, "GET", `/plan/goals/${trip.id}`)).body.goal.progress).toMatchObject({ current: 1 });
  });

  it("measureModelFor: 열쇠가 있고 시험 모드가 아닐 때만 모델(만들기만 — 바깥 호출 없음)", () => {
    expect(measureModelFor(loadConfig({ OTTO_DATA_DIR: "/nonexistent-otto" }))).toBeNull();
    expect(measureModelFor(loadConfig({ OTTO_DATA_DIR: "/nonexistent-otto", CLAUDE_CODE_OAUTH_TOKEN: "fake-token", OTTO_TEST_MODE: "1" }))).toBeNull();
    const cfg = loadConfig({ OTTO_DATA_DIR: "/nonexistent-otto", CLAUDE_CODE_OAUTH_TOKEN: "fake-token" });
    expect(measureModelFor(cfg)?.name).toBe(cfg.models.light);
  });
});
