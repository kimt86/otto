// 계획 처음부터 다시 · 지난 계획 되살리기 시험(O-41): 실제 모듈 목록으로 core 를 만들고 /api/plan/reset·/api/plan/archives 를 부른다.
// 시험 자료는 모두 가짜. 시계는 실제 시각 — 날짜는 서버의 오늘(KST)로 넣는다.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildCore, type Core } from "../core.ts";
import { periodOf, today } from "../plan/period.ts";
import { MODULES } from "./index.ts";

let core: Core | null = null;
afterEach(async () => {
  for (const m of core?.modules ?? []) await m.close?.();
  core?.ctx.repo.db.close();
  core = null;
});

async function make(): Promise<Core> {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-plan-archive-"));
  core = await buildCore({
    env: { OTTO_DATA_DIR: dir, OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off", OTTO_POLICY_FILE: path.join(dir, "none.yaml") },
    modules: MODULES,
    log: () => {},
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

const CHECK = { source: "check" };
const dayBefore = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/** 가짜 계획 한 벌: 인생 층·올해·이번 달·이번 주 목표(묶음)·장애물·묶인 할 일·프로젝트 태그·지난 주 목표(이번 달에 묶임)·열린 인터뷰 */
async function seedPlan(c: Core) {
  const on = today();
  expect((await call(c, "PUT", "/plan/life", { direction: "가볍게 오래 가기", areas: [{ name: "몸", vision: "계단이 가볍다" }, { name: "일", vision: "" }] })).status).toBe(200);
  const year = (await call(c, "POST", "/plan/goals", { text: "가짜 연 목표 걷기", level: "year", measure: CHECK })).body.goal;
  const month = (await call(c, "POST", "/plan/goals", { text: "가짜 달 목표", level: "month", measure: CHECK, parentId: year.id })).body.goal;
  const week = (await call(c, "POST", "/plan/goals", { text: "가짜 주 목표", level: "week", measure: CHECK, parentId: month.id })).body.goal;
  // 지난 주 목표(기간이 끝난 것 — 남아야 한다). 이번 달이 지난 주와 겹칠 때만 묶는다
  const lastWeekDay = dayBefore(periodOf("week", on).start);
  const pastParent = periodOf("month", lastWeekDay).start === periodOf("month", on).start ? month.id : null;
  const past = (await call(c, "POST", "/plan/goals", { text: "가짜 지난 주 목표", level: "week", date: lastWeekDay, measure: CHECK, ...(pastParent ? { parentId: pastParent } : {}) })).body.goal;
  c.ctx.repo.setKv(`plan.goal.obstacle.${year.id}`, JSON.stringify({ if: "비 오면", then: "실내 자전거" }));
  const todo = (await call(c, "POST", "/todos", { title: "가짜 할 일", goalId: week.id })).body.todo;
  const project = (await call(c, "POST", "/projects", { name: "주말 공방", goalIds: [year.id] })).body;
  const started = await call(c, "POST", "/plan/interview", {});
  expect(started.status).toBe(201);
  return { year, month, week, past, pastParent, todo, projectId: (project.project ?? project).id as string, threadId: started.body.interview.threadId as string };
}

describe("계획 처음부터 다시(O-41)", () => {
  it("확인 셈 → 보관하고 비움 → 기대는 모듈이 빈 계획에서 오류 없음 → 되살리기로 그대로 돌아옴", async () => {
    const c = await make();
    const s = await seedPlan(c);

    const pre = (await call(c, "GET", "/plan/reset")).body;
    expect(pre).toMatchObject({ empty: false, counts: { year: 1, month: 1, week: 1, direction: true, areas: 2, interviews: 1, todos: 1, tags: 1 } });
    expect(pre.label).toMatch(/^\d+월 \d+일까지의 계획$/);

    const before = (await call(c, "GET", "/plan")).body;
    const r = await call(c, "POST", "/plan/reset");
    expect(r.status).toBe(201);
    const archiveId = r.body.archive.id as string;
    expect(r.body.archive).toMatchObject({ label: pre.label, counts: pre.counts, lines: ["가볍게 오래 가기", "가짜 연 목표 걷기"] });

    // 빈 계획
    const after = (await call(c, "GET", "/plan")).body;
    for (const l of ["year", "month", "week"]) expect(after.levels[l].goals).toEqual([]);
    expect(after.life).toMatchObject({ direction: "", areas: [] });
    expect((await call(c, "GET", "/plan/interview")).body.interview).toBeNull();
    expect((await call(c, "GET", "/plan/reset")).body.empty).toBe(true);
    expect((await call(c, "POST", "/plan/reset")).status).toBe(400);
    // 지난 주 목표는 남고(위 묶음만 풀림), 할 일은 남되 떼어짐, 프로젝트 태그는 빠짐
    expect((await call(c, "GET", `/plan/goals/${s.past.id}`)).body.goal).toMatchObject({ text: "가짜 지난 주 목표", parentId: null });
    expect((await call(c, "GET", "/todos?view=open")).body.todos.find((t: { id: unknown }) => t.id === s.todo.id)).toMatchObject({ title: "가짜 할 일", goalId: null });
    const tagCount = () => (c.ctx.repo.db.prepare("SELECT COUNT(*) AS n FROM project_goal_tags WHERE project_id = ?").get(s.projectId) as { n: number }).n;
    expect(tagCount()).toBe(0);
    expect(c.ctx.repo.getKv(`plan.goal.obstacle.${s.year.id}`)).toBeUndefined();

    // 계획에 기대는 것: 오늘·매일 질문·브리핑·돌아보기·눈금·비서 목표 목록이 빈 계획에서 200
    const today_ = await call(c, "GET", "/today");
    expect(today_.status).toBe(200);
    expect(today_.body.errors?.ladder).toBeUndefined();
    for (const l of today_.body.ladder.levels) expect(l.goals).toEqual([]);
    expect((await call(c, "GET", "/daily/today")).status).toBe(200);
    expect((await call(c, "GET", "/briefings/today")).status).toBeLessThan(500);
    expect((await call(c, "GET", "/plan/reviews/pending")).status).toBe(200);
    expect((await call(c, "GET", "/plan/beats")).body.beats).toEqual({});
    expect(c.ctx.services.get("daily")!.goals()).toEqual([]);

    // 인터뷰는 지난 계획 없이 처음부터(recap 이 아님)
    const fresh = (await call(c, "POST", "/plan/interview", {})).body.interview;
    expect(fresh.step).not.toBe("recap");
    expect((await call(c, "DELETE", `/plan/interview/${fresh.threadId}`)).status).toBe(200);

    // 지난 계획 목록 → 되살리기
    const list = (await call(c, "GET", "/plan/archives")).body.archives;
    expect(list.map((a: { id: string }) => a.id)).toEqual([archiveId]);
    // 처음부터 시작한 인터뷰를 그만두었으므로 지금 계획이 비어 있다 — 바로 되살린다
    const back = await call(c, "POST", `/plan/archives/${archiveId}/restore`, {});
    expect(back.status).toBe(200);
    expect(back.body.replaced).toBeNull();
    const restored = (await call(c, "GET", "/plan")).body;
    for (const l of ["year", "month", "week"]) expect(restored.levels[l].goals.map((g: { id: string; parentId: string | null }) => [g.id, g.parentId])).toEqual(before.levels[l].goals.map((g: { id: string; parentId: string | null }) => [g.id, g.parentId]));
    expect(restored.life).toMatchObject({ direction: "가볍게 오래 가기", areas: [{ name: "몸", vision: "계단이 가볍다" }, { name: "일" }] });
    expect(restored.levels.year.goals[0].obstacle).toEqual({ if: "비 오면", then: "실내 자전거" });
    expect((await call(c, "GET", `/plan/goals/${s.past.id}`)).body.goal.parentId).toBe(s.pastParent);
    expect((await call(c, "GET", "/todos?view=open")).body.todos.find((t: { id: unknown }) => t.id === s.todo.id).goalId).toBe(s.week.id);
    expect((await call(c, "GET", `/plan/goals/${s.year.id}`)).body.projects).toMatchObject([{ projectId: s.projectId, suggested: false }]);
    expect((await call(c, "GET", "/plan/interview")).body.interview?.threadId).toBe(s.threadId);
    expect((await call(c, "GET", "/plan/archives")).body.archives).toEqual([]);

    // 감사 로그
    const acts = (c.ctx.repo.db.prepare("SELECT action FROM audit_log WHERE action IN ('plan.reset', 'plan.restore') ORDER BY id").all() as { action: string }[]).map((x) => x.action);
    expect(acts).toEqual(["plan.reset", "plan.restore"]);
  });

  it("새 계획이 있으면 되살리기는 409(지금 셈과 함께), replace 면 새 계획도 지난 계획으로 보관된다", async () => {
    const c = await make();
    await call(c, "POST", "/plan/goals", { text: "가짜 옛 연 목표", level: "year", measure: CHECK });
    const first = (await call(c, "POST", "/plan/reset")).body.archive.id as string;
    const fresh = (await call(c, "POST", "/plan/goals", { text: "가짜 새 주 목표", level: "week", measure: CHECK })).body.goal;

    const no = await call(c, "POST", `/plan/archives/${first}/restore`, {});
    expect(no.status).toBe(409);
    expect(no.body).toMatchObject({ error: "conflict", counts: { week: 1, year: 0 } });
    expect((await call(c, "GET", "/plan")).body.levels.week.goals.map((g: { id: string }) => g.id)).toEqual([fresh.id]);

    const yes = await call(c, "POST", `/plan/archives/${first}/restore`, { replace: true });
    expect(yes.status).toBe(200);
    const replaced = yes.body.replaced as string;
    expect(replaced).toBeTruthy();
    const ov = (await call(c, "GET", "/plan")).body;
    expect(ov.levels.year.goals.map((g: { text: string }) => g.text)).toEqual(["가짜 옛 연 목표"]);
    expect(ov.levels.week.goals).toEqual([]);
    const list = (await call(c, "GET", "/plan/archives")).body.archives;
    expect(list).toMatchObject([{ id: replaced, counts: { week: 1 } }]);
    expect((await call(c, "POST", "/plan/archives/없는것/restore", {})).status).toBe(404);
  });

  it("목표 0 · 인생 층 1줄 · 인터뷰 초안 2개(하나는 확정, 하나는 열림) + latest — 운영과 같은 꼴(O-42): 셈이 비지 않고, 보관·비움 → 인터뷰 처음부터 → 되살리면 그대로", async () => {
    const c = await make();
    expect((await call(c, "PUT", "/plan/life", { direction: "가짜 방향 한 줄", areas: [{ name: "몸", vision: "가짜 몸 모습" }, { name: "돈", vision: "" }] })).status).toBe(200);
    const open = (await call(c, "POST", "/plan/interview", {})).body.interview;
    expect(open.threadId).toBeTruthy();
    // 확정한 옛 인터뷰 초안: 열린 것과 같은 꼴에 confirmedAt 만 채운 가짜 줄
    const openRaw = c.ctx.repo.getKv(`plan.interview.${open.threadId}`)!;
    const doneId = "00000000-0000-4000-8000-00000000d0e0";
    c.ctx.repo.setKv(`plan.interview.${doneId}`, JSON.stringify({ ...JSON.parse(openRaw), threadId: doneId, confirmedAt: "2026-12-01T00:00:00.000Z" }));
    const kvKeys = () => (c.ctx.repo.db.prepare("SELECT key FROM kv WHERE key LIKE 'plan.interview.%' ORDER BY key").all() as { key: string }[]).map((r) => r.key);
    const keysBefore = kvKeys();
    expect(keysBefore).toHaveLength(3); // 초안 둘 + latest
    const goalsCount = () => (c.ctx.repo.db.prepare("SELECT COUNT(*) AS n FROM goals").get() as { n: number }).n;
    expect(goalsCount()).toBe(0);

    const pre = (await call(c, "GET", "/plan/reset")).body;
    expect(pre).toMatchObject({ empty: false, counts: { year: 0, month: 0, week: 0, direction: true, areas: 2, interviews: 1, todos: 0, tags: 0 } });

    const r = await call(c, "POST", "/plan/reset");
    expect(r.status).toBe(201);
    const archiveId = r.body.archive.id as string;
    expect(kvKeys()).toEqual([]);
    expect((c.ctx.repo.db.prepare("SELECT COUNT(*) AS n FROM life_plan").get() as { n: number }).n).toBe(0);
    expect((await call(c, "GET", "/plan")).body.life).toMatchObject({ direction: "", areas: [] });
    expect((await call(c, "GET", "/plan/interview")).body.interview).toBeNull();
    expect((await call(c, "GET", "/plan/reset")).body.empty).toBe(true);

    // 인터뷰는 처음부터(지난 방향 recap 없음)
    const fresh = (await call(c, "POST", "/plan/interview", {})).body.interview;
    expect(fresh.threadId).not.toBe(open.threadId);
    expect(fresh.step).not.toBe("recap");
    expect((await call(c, "DELETE", `/plan/interview/${fresh.threadId}`)).status).toBe(200);

    const back = await call(c, "POST", `/plan/archives/${archiveId}/restore`, {});
    expect(back.status).toBe(200);
    expect((await call(c, "GET", "/plan")).body.life).toMatchObject({ direction: "가짜 방향 한 줄", areas: [{ name: "몸", vision: "가짜 몸 모습" }, { name: "돈" }] });
    expect(kvKeys()).toEqual(keysBefore);
    expect((await call(c, "GET", "/plan/interview")).body.interview?.threadId).toBe(open.threadId);
    expect(goalsCount()).toBe(0);
  });
});
