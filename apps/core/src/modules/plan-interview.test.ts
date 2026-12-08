// 계획 인터뷰 API 시험(U33): 실제 모듈 목록으로 core 를 만들고 /api/plan/interview 를 부른다. 모델은 가짜(서비스에 바로 붙임).
// 시계는 실제 시각이라 해는 응답의 interview.year 를 쓴다. 시험 자료는 모두 가짜.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildCore, type Core } from "../core.ts";
import type { InterviewModel } from "../plan/interview.ts";
import { MODULES } from "./index.ts";

let core: Core | null = null;
afterEach(async () => {
  for (const m of core?.modules ?? []) await m.close?.();
  core?.ctx.repo.db.close();
  core = null;
});

async function make(): Promise<Core> {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-interview-"));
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

const fake: InterviewModel = { name: "fake", refine: async (i) => (i.step === "direction" ? "두 영역을 한 문장으로 묶어 볼까요?" : null) };

describe("계획 인터뷰 API", () => {
  it("시작 → 답 → 초안 고치기 → 확정, 확정 전에는 /plan/life 가 비어 있다, 같은 thread 로 이어 가기", async () => {
    const c = await make();
    c.ctx.services.get("plan.interview")!.setModel(fake);
    expect((await call(c, "GET", "/plan/interview")).body.interview).toBeNull();
    const s = await call(c, "POST", "/plan/interview");
    expect(s.status).toBe(201);
    const iv = s.body.interview;
    expect(iv.question).toMatchObject({ step: "areas" });
    const id = iv.threadId as string;
    const year = iv.year as number;
    let q = (await call(c, "POST", `/plan/interview/${id}/answer`, { answer: ["건강", "일"], questionId: iv.question.id })).body.interview;
    expect(q.question).toMatchObject({ step: "vision", area: "건강" });
    q = (await call(c, "POST", `/plan/interview/${id}/answer`, { answer: "가벼운 몸" })).body.interview;
    // 멈췄다 이어 가기
    const resumed = await call(c, "POST", "/plan/interview", { threadId: id });
    expect(resumed.status).toBe(200);
    expect(resumed.body).toMatchObject({ resumed: true, interview: { question: { step: "vision", area: "일" } } });
    expect((await call(c, "GET", "/plan/interview")).body.interview.threadId).toBe(id);
    q = (await call(c, "POST", `/plan/interview/${id}/answer`, { answer: "즐거운 일" })).body.interview;
    expect(q.question).toMatchObject({ step: "direction", by: "model", text: "두 영역을 한 문장으로 묶어 볼까요?" });
    expect((await call(c, "POST", `/plan/interview/${id}/answer`, { answer: "x", questionId: "areas:0" })).status).toBe(409);
    await call(c, "POST", `/plan/interview/${id}/answer`, { answer: "가볍고 즐겁게" });
    const goals = ["운동 100번", "책 24권", "일기 100편", "마음 편히", "가족 여행", "새 언어"];
    q = (await call(c, "POST", `/plan/interview/${id}/answer`, { answer: goals.join("\n") })).body.interview;
    expect(q.step).toBe("measures");
    const d = (await call(c, "POST", `/plan/interview/${id}/answer`, { answer: "맞아요" })).body.interview;
    expect(d.step).toBe("draft");
    expect(Object.keys(d.draft).sort()).toEqual(["areas", "cap", "direction", "overCap", "scope", "year", "yearGoals"]);
    expect(d.draft.overCap).toBe(true);
    expect(d.draft.yearGoals[5].overCap).toBe(true);
    // 확정 전
    expect((await call(c, "GET", "/plan/life")).body).toMatchObject({ direction: "", areas: [], updatedAt: null });
    expect((await call(c, "GET", "/plan/goals?level=year&status=all")).body.goals).toEqual([]);
    // 초안 고치기(숫자 칸은 400)
    expect((await call(c, "PATCH", `/plan/interview/${id}/draft`, { areas: [{ name: "건강", vision: "x", target: 1 }] })).status).toBe(400);
    const e = await call(c, "PATCH", `/plan/interview/${id}/draft`, {
      direction: "고친 방향",
      areas: [{ name: "건강", vision: "고친 모습" }],
      yearGoals: d.draft.yearGoals.slice(0, 4).map((g: { text: string; measure: unknown }, i: number) => (i === 0 ? { text: "올해 운동 120번" } : { text: g.text, measure: g.measure })),
    });
    expect(e.status).toBe(200);
    expect(e.body.interview.draft.overCap).toBe(false);
    const done = await call(c, "POST", `/plan/interview/${id}/confirm`);
    expect(done.status).toBe(200);
    expect(done.body.goals.map((g: { text: string }) => g.text)).toEqual(["올해 운동 120번", "책 24권", "일기 100편", "마음 편히"]);
    expect(done.body.goals[0].measure).toMatchObject({ source: "workout", target: 120, period: "year" });
    expect((await call(c, "GET", "/plan/life")).body).toMatchObject({ direction: "고친 방향", areas: [{ name: "건강", vision: "고친 모습" }] });
    expect((await call(c, "GET", `/plan/goals?level=year&date=${year}-06-01`)).body.goals).toHaveLength(4);
    expect((await call(c, "POST", `/plan/interview/${id}/confirm`)).status).toBe(409);
    expect((await call(c, "GET", `/plan/interview/${id}`)).body.interview.step).toBe("confirmed");
    expect((await call(c, "GET", "/plan/interview/nope")).status).toBe(404);
    expect((await call(c, "POST", "/plan/interview", { threadId: "nope" })).status).toBe(404);
    expect((await call(c, "POST", "/plan/interview", { scope: "decade" })).status).toBe(400);
    expect((await call(c, "POST", "/plan/interview/nope/answer", {})).status).toBe(400);
  });
});
