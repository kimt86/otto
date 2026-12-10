// 계획 인터뷰 API 시험(U33 → O-26 → O-28): 실제 모듈 목록으로 core 를 만들고 /api/plan/interview 를 부른다. 모델은 가짜(서비스에 바로 붙임).
// 시계는 실제 시각이라 해는 응답의 interview.year 를 쓴다. 시험 자료는 모두 가짜.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildCore, type Core } from "../core.ts";
import type { InterviewerModel } from "../plan/interview.ts";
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

/** 가짜 인터뷰어(O-28): 「일」 영역에서 들은 답이 하나 넘으면 모습 초안을 내민다(나머지는 대본) */
const fake: InterviewerModel = {
  name: "fake",
  turn: async (i) =>
    i.task === "turn" && i.target.key === "vision:일" && (i.explore?.heard ?? 0) >= 1
      ? {
          kind: "answer",
          ready: true,
          updates: [],
          reply: { lead: "만드는 일에서 시간 가는 줄 모르셨군요.", question: "이렇게 들렸는데, 맞게 들었어요?", target: "vision:일", mode: "propose", proposal: "뭔가 만들며 시간 가는 줄 모르고 일하는 모습" },
        }
      : null,
};

describe("계획 인터뷰 API", () => {
  it("시작 → 말 → 1부 정리 → 2부 → 초안 고치기 → 확정, 확정 전에는 /plan/life 가 비어 있다, 이어 가기·보류부터", async () => {
    const c = await make();
    c.ctx.services.get("plan.interview")!.setModel(fake);
    expect((await call(c, "GET", "/plan/interview")).body.interview).toBeNull();
    const s = await call(c, "POST", "/plan/interview");
    expect(s.status).toBe(201);
    const iv = s.body.interview;
    expect(iv.question).toMatchObject({ slot: "areas", multi: true });
    const id = iv.threadId as string;
    const year = iv.year as number;
    const ans = async (answer: unknown, extra: Record<string, unknown> = {}) => (await call(c, "POST", `/plan/interview/${id}/answer`, { answer, ...extra })).body.interview;
    /** 모델 없이 받은 글은 「이렇게 적어 둘까요?」 → 그대로 적기 */
    const put = async (answer: unknown) => {
      const r = await ans(answer);
      return r.question?.mode === "confirm" ? ans("그대로 적기", { intent: "choice" }) : r;
    };
    let q = await ans(["건강", "일"], { intent: "choice", questionId: iv.question.id });
    expect(q.question).toMatchObject({ slot: "vision:건강", area: "건강" });
    q = await ans("나중에", { intent: "skip" });
    // 멈췄다 이어 가기
    const resumed = await call(c, "POST", "/plan/interview", { threadId: id });
    expect(resumed.status).toBe(200);
    expect(resumed.body).toMatchObject({ resumed: true, interview: { question: { slot: "vision:일" } } });
    expect(resumed.body.interview.recap).toHaveLength(3);
    expect((await call(c, "GET", "/plan/interview")).body.interview.threadId).toBe(id);
    q = await ans("뭔가 만들 때", { intent: "choice" });
    expect(q.question).toMatchObject({ slot: "vision:일", mode: "explore", by: "script" });
    q = await ans("회의 없이 만드는 데만 몰두한 날");
    expect(q.question).toMatchObject({ slot: "vision:일", mode: "propose", by: "model", lead: "만드는 일에서 시간 가는 줄 모르셨군요.", proposal: "뭔가 만들며 시간 가는 줄 모르고 일하는 모습" });
    expect((await call(c, "POST", `/plan/interview/${id}/answer`, { answer: "x", questionId: "areas#0" })).status).toBe(409);
    q = await ans("맞아");
    expect(q.question).toMatchObject({ slot: "direction", mode: "propose" });
    q = await ans("글쎄, 잘 모르게");
    expect(q).toMatchObject({ lastKind: "dont_know", question: { slot: "direction", mode: "reframe" } });
    q = await ans("즐겁게 일하며 가볍게 산다");
    expect(q.question).toMatchObject({ slot: "direction", mode: "confirm" });
    q = await ans("그대로 적기", { intent: "choice" });
    expect(q.question.slot).toBe("gate");
    // 보류한 칸 먼저(건강의 모습) — 장면부터 다시
    q = (await call(c, "POST", `/plan/interview/${id}/resume`, { from: "held" })).body.interview;
    expect(q.question).toMatchObject({ slot: "vision:건강", mode: "explore" });
    for (const t of ["주말에 뛴 날", "야근한 주", "4~6점", "아침에 가볍게 일어나는 몸"]) if (q.question.mode === "explore") q = await ans(t);
    expect(q.question).toMatchObject({ slot: "vision:건강", mode: "propose", proposal: "아침에 가볍게 일어나는 몸." });
    q = await ans("좋아");
    expect(q.question.slot).toBe("gate");
    q = await ans("2부 시작", { intent: "choice" });
    q = await put(["운동 100번", "책 24권", "일기 100편", "마음 편히", "가족 여행", "새 언어 배우기"].join("\n"));
    expect(q.question.slot).toBe("measures");
    q = await ans("이대로 좋아요", { intent: "choice" });
    // O-28 WOOP: 연말 결과 한 번
    expect(q.question.slot).toBe("outcome");
    q = await ans("마음이 놓임", { intent: "choice" });
    for (let i = 0; i < 3; i++) q = await ans("나중에", { intent: "skip" });
    const d = q;
    expect(d.step).toBe("draft");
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
      yearGoals: d.draft.yearGoals.slice(0, 4).map((g: { text: string; measure: unknown }, i: number) => (i === 0 ? { text: "올해 운동 120번", obstacle: { if: "비 오면", then: "실내 자전거" } } : { text: g.text, measure: g.measure })),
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
    expect((await call(c, "POST", `/plan/interview/${id}/resume`, { from: "held" })).status).toBe(409);
  });
});
