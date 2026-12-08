// 계획 인터뷰 시험(U33) — 가짜 모델로. 시험 자료는 모두 가짜(실제 목표·이름 없음).
// 시계는 2026-12-09(수) 10:00 KST — 12월이라 기본 해는 2027.
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { migrate } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { RecordRegistry } from "../records/registry.ts";
import { RecordStore } from "../records/store.ts";
import { WORKOUT_APP } from "../records/workout.ts";
import { acceptRefined, InterviewError, parseAreas, parseGoals, PlanInterview, QUESTIONS, type InterviewModel } from "./interview.ts";
import { PlanError, PlanStore } from "./store.ts";

const DEC = Date.parse("2026-12-09T10:00:00+09:00");
let clock = DEC;
let repo: Repo;
let plan: PlanStore;
let calls: Parameters<InterviewModel["refine"]>[0][];

/** 가짜 모델: 영역 모습 질문에 앞 답을 붙여 다듬는다(숫자 없이) */
const fakeModel: InterviewModel = {
  name: "fake",
  async refine(input) {
    calls.push(input);
    if (input.step === "vision") return `「${input.area}」은 어떤 모습이면 좋을까요?${input.lastAnswer ? " 앞 답도 떠올리며." : ""}`;
    if (input.step === "goals") return `방향 「${input.answers.direction}」에 맞춰 ${input.year}년 목표를 한 줄에 하나씩 적어 주세요.`;
    return null;
  },
};

function make(model: InterviewModel | null = fakeModel, refineTimeoutMs?: number): PlanInterview {
  return new PlanInterview({ repo, plan, model, now: () => clock, ...(refineTimeoutMs ? { refineTimeoutMs } : {}) });
}

beforeEach(() => {
  clock = DEC;
  calls = [];
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  migrate(db);
  repo = new Repo(db);
  const bus = new EventBus(repo);
  const registry = new RecordRegistry();
  registry.register(WORKOUT_APP);
  const records = new RecordStore(repo, registry, bus);
  plan = new PlanStore({ repo, bus, now: () => clock, records: () => records });
});

const lifeRows = () => (repo.db.prepare("SELECT COUNT(*) AS n FROM life_plan").get() as { n: number }).n;
const goalRows = () => (repo.db.prepare("SELECT COUNT(*) AS n FROM goals").get() as { n: number }).n;

/** 정해진 답들로 초안까지 */
async function runToDraft(iv: PlanInterview, goals = "올해 운동 100번\n책 24권 읽기\n마음 편히 지내기") {
  const { interview } = await iv.start();
  const id = interview.threadId;
  await iv.answer(id, { answer: "건강, 일" });
  await iv.answer(id, { answer: "가볍고 튼튼한 몸" });
  await iv.answer(id, { answer: "즐겁게 만드는 일" });
  await iv.answer(id, { answer: "몸과 일을 함께 가꾼다" });
  const m = await iv.answer(id, { answer: goals });
  expect(m.step).toBe("measures");
  return { id, last: await iv.answer(id, { answer: "맞아요" }) };
}

describe("계획 인터뷰", () => {
  it("시작하면 첫 질문은 영역 고르기(보기 포함)이고 대화 메시지로도 남는다. 기본 해는 12월이면 다음 해", async () => {
    const iv = make();
    const { resumed, interview } = await iv.start();
    expect(resumed).toBe(false);
    expect(interview).toMatchObject({ step: "areas", scope: "all", year: 2027, question: { step: "areas", text: QUESTIONS.areas, by: "list" } });
    expect(interview.question!.choices).toContain("건강");
    expect(repo.getThread(interview.threadId)?.title).toBe("계획 인터뷰");
    expect(repo.listMessages(interview.threadId).map((m) => [m.role, m.content])).toEqual([["assistant", QUESTIONS.areas]]);
    clock = Date.parse("2026-06-10T10:00:00+09:00");
    expect((await make().start()).interview.year).toBe(2026);
    await expect(make().start({ year: 2030 })).rejects.toThrow(PlanError);
  });

  it("정해진 답들 → 초안 {direction, areas[], yearGoals[]}; 확정 전 life_plan·goals 는 비고, 확정하면 써진다", async () => {
    const iv = make();
    const { id, last } = await runToDraft(iv);
    expect(last.step).toBe("draft");
    expect(last.question).toBeNull();
    const d = last.draft!;
    expect(d.direction).toBe("몸과 일을 함께 가꾼다");
    expect(d.areas).toEqual([
      { name: "건강", vision: "가볍고 튼튼한 몸" },
      { name: "일", vision: "즐겁게 만드는 일" },
    ]);
    expect(d.yearGoals.map((g) => [g.text, g.measure.source, g.overCap])).toEqual([
      ["올해 운동 100번", "workout", false],
      ["책 24권 읽기", "reading", false],
      ["마음 편히 지내기", "check", false],
    ]);
    expect(d.yearGoals[0]!.measure).toMatchObject({ period: "year", target: 100 });
    expect(d.overCap).toBe(false);
    // 가짜 모델이 다듬은 질문을 썼다(영역 모습 · 올해 목표)
    const msgs = repo.listMessages(id).filter((m) => m.role === "assistant").map((m) => m.content);
    expect(msgs).toContain("「건강」은 어떤 모습이면 좋을까요? 앞 답도 떠올리며.");
    expect(msgs).toContain("방향 「몸과 일을 함께 가꾼다」에 맞춰 2027년 목표를 한 줄에 하나씩 적어 주세요.");
    expect(calls.some((c) => c.step === "measures")).toBe(false);
    // 확정 전
    expect(lifeRows()).toBe(0);
    expect(plan.life().updatedAt).toBeNull();
    expect(goalRows()).toBe(0);
    const r = await iv.confirm(id);
    expect(r.life).toMatchObject({ direction: "몸과 일을 함께 가꾼다", areas: [{ name: "건강" }, { name: "일" }] });
    expect(lifeRows()).toBe(1);
    expect(r.goals.map((g) => [g.level, g.periodStart, g.text])).toEqual([
      ["year", "2027-01-01", "올해 운동 100번"],
      ["year", "2027-01-01", "책 24권 읽기"],
      ["year", "2027-01-01", "마음 편히 지내기"],
    ]);
    expect(r.interview.step).toBe("confirmed");
    await expect(iv.confirm(id)).rejects.toThrow(InterviewError);
    await expect(iv.answer(id, { answer: "x" })).rejects.toThrow(InterviewError);
    expect(iv.latest()).toBeNull();
  });

  it("초안 고치기로 바꾼 글이 확정 결과에 들어간다(목표 문장을 바꾸면 세는 법을 다시 초안)", async () => {
    const iv = make();
    const { id } = await runToDraft(iv);
    const edited = await iv.editDraft(id, {
      direction: "고친 방향 문장",
      areas: [
        { name: "건강", vision: "고친 건강 모습" },
        { name: "배움", vision: "새 영역 모습" },
      ],
      yearGoals: [{ text: "올해 운동 100번" }, { text: "올해 책 30권" }],
    });
    expect(edited.draft!.yearGoals.map((g) => [g.text, g.measure.source])).toEqual([
      ["올해 운동 100번", "workout"],
      ["올해 책 30권", "reading"],
    ]);
    expect(lifeRows()).toBe(0);
    const r = await iv.confirm(id);
    expect(plan.life()).toMatchObject({ direction: "고친 방향 문장", areas: [{ name: "건강", vision: "고친 건강 모습" }, { name: "배움", vision: "새 영역 모습" }] });
    expect(r.goals.map((g) => g.text)).toEqual(["올해 운동 100번", "올해 책 30권"]);
    expect(r.goals[1]!.measure).toMatchObject({ source: "reading", target: 30, period: "year" });
    // 질문이 남았을 때는 초안 고치기 안 됨
    const other = (await iv.start()).interview.threadId;
    await expect(iv.editDraft(other, { direction: "x" })).rejects.toThrow(InterviewError);
  });

  it("중간에 멈췄다 같은 thread 로 이어 가면(새 인스턴스 — 다시 켠 core) 다음 질문부터", async () => {
    const iv = make();
    const id = (await iv.start()).interview.threadId;
    await iv.answer(id, { answer: ["건강", "일", "가족"] });
    const second = await iv.answer(id, { answer: "가볍고 튼튼한 몸" });
    expect(second.question).toMatchObject({ step: "vision", area: "일" });
    const before = repo.listMessages(id).length;
    const again = make();
    const r = await again.start({ threadId: id });
    expect(r.resumed).toBe(true);
    expect(r.interview.question).toEqual(second.question);
    expect(r.interview.progress).toEqual({ done: 2, total: 1 + 3 + 1 + 2 });
    expect(repo.listMessages(id).length).toBe(before);
    expect(again.latest()?.threadId).toBe(id);
    // 지난 질문 id 로 답하면 막음
    await expect(again.answer(id, { answer: "x", questionId: "areas:0" })).rejects.toThrow(InterviewError);
    const third = await again.answer(id, { answer: "즐겁게 만드는 일", questionId: second.question!.id });
    expect(third.question).toMatchObject({ step: "vision", area: "가족" });
  });

  it("올해 목표 6개 초안은 overCap(6번째 자리에 표시), 세는 법 확인 질문에 상한 한 마디", async () => {
    const iv = make();
    const six = ["운동 100번", "책 24권", "일기 200편", "마음 편히", "가족 여행", "새 언어 배우기"].join("\n");
    const { interview } = await iv.start();
    const id = interview.threadId;
    await iv.answer(id, { answer: "건강" });
    await iv.answer(id, { answer: "가벼운 몸" });
    await iv.answer(id, { answer: "가볍게 산다" });
    const m = await iv.answer(id, { answer: six });
    expect(m.question!.text).toContain("권장 상한 5개를 넘어요");
    expect(m.question!.goals).toHaveLength(6);
    const d = (await iv.answer(id, { answer: true })).draft!;
    expect(d.overCap).toBe(true);
    expect(d.cap).toMatchObject({ cap: 5, count: 6, overCap: true });
    expect(d.yearGoals.map((g) => g.overCap)).toEqual([false, false, false, false, false, true]);
    // 이미 있는 올해 목표도 센다
    await plan.create({ text: "이미 있는 목표", level: "year", date: "2027-03-01" });
    const d2 = (await iv.editDraft(id, { yearGoals: [{ text: "a" }, { text: "b" }, { text: "c" }, { text: "d" }, { text: "e" }] })).draft!;
    expect(d2.cap).toMatchObject({ count: 6, overCap: true });
    expect(d2.yearGoals.map((g) => g.overCap)).toEqual([false, false, false, false, true]);
  });

  it("인생 층 초안에 숫자 목표가 없다: 영역은 {name, vision} 만, 숫자가 든 다듬은 질문은 버림, 숫자 칸 고치기는 400", async () => {
    const numeric: InterviewModel = { name: "numeric", refine: async (i) => (i.step === "goals" ? "2027년 목표 3개를 적어 주세요" : "체중을 몇 kg 으로 줄일까요? 70kg?") };
    const iv = make(numeric);
    const { interview } = await iv.start({ scope: "life" });
    expect(interview.question).toMatchObject({ by: "list", text: QUESTIONS.areas });
    const id = interview.threadId;
    const v = await iv.answer(id, { answer: "건강" });
    expect(v.question).toMatchObject({ step: "vision", by: "list" });
    expect(v.question!.text).not.toMatch(/\d/);
    await iv.answer(id, { answer: "가벼운 몸" });
    const d = await iv.answer(id, { answer: "가볍게 산다" });
    expect(d.step).toBe("draft");
    expect(d.draft!.yearGoals).toEqual([]);
    for (const a of d.draft!.areas) expect(Object.keys(a).sort()).toEqual(["name", "vision"]);
    expect(JSON.stringify({ direction: d.draft!.direction, areas: d.draft!.areas })).not.toMatch(/target|measure|"source"/);
    await expect(iv.editDraft(id, { areas: [{ name: "건강", vision: "x", target: 70 }] })).rejects.toThrow(PlanError);
    await expect(iv.editDraft(id, { yearGoals: [{ text: "x" }] })).rejects.toThrow(PlanError);
    const r = await iv.confirm(id);
    expect(r.goals).toEqual([]);
    expect(goalRows()).toBe(0);
    expect(plan.life().areas).toEqual([expect.objectContaining({ name: "건강", vision: "가벼운 몸" })]);
    // 올해 목표 질문은 숫자가 들어도 다듬은 글을 쓴다
    const y = await make(numeric).start({ scope: "year" });
    expect(y.interview.question).toMatchObject({ step: "goals", by: "model", text: "2027년 목표 3개를 적어 주세요" });
  });

  it("다시 하기(올해 계획만): 인생 층은 그대로 보여 주기만 하고, 같은 문장 목표는 겹쳐 만들지 않는다", async () => {
    plan.saveLife({ direction: "있던 방향", areas: [{ name: "건강", vision: "있던 모습" }] });
    await plan.create({ text: "올해 운동 100번", level: "year", date: "2027-01-01" });
    const iv = make(null);
    const { interview } = await iv.start({ scope: "year" });
    expect(interview.question).toMatchObject({ step: "goals", text: QUESTIONS.goals.replace("{year}", "2027") });
    expect(repo.getThread(interview.threadId)?.title).toBe("2027년 계획 인터뷰");
    const id = interview.threadId;
    await iv.answer(id, { answer: "1. 올해 운동 100번\n2. 마음 편히 지내기" });
    const d = await iv.answer(id, { answer: { measures: [null, { source: "todos", agg: "count", period: "week", target: 50 }] } });
    expect(d.draft).toMatchObject({ direction: "있던 방향", areas: [{ name: "건강", vision: "있던 모습" }] });
    expect(d.draft!.yearGoals[1]!.measure).toMatchObject({ source: "todos", period: "year", target: 50 });
    await expect(iv.editDraft(id, { direction: "x" })).rejects.toThrow(PlanError);
    const lifeBefore = plan.life();
    const r = await iv.confirm(id);
    expect(r.skipped).toEqual(["올해 운동 100번"]);
    expect(r.goals.map((g) => g.text)).toEqual(["마음 편히 지내기"]);
    expect(plan.life()).toEqual(lifeBefore);
    expect(plan.list({ level: "year", date: "2027-06-01" }).map((g) => g.text).sort()).toEqual(["마음 편히 지내기", "올해 운동 100번"]);
  });

  it("모델이 실패하거나 늦으면 바탕 질문, 같은 thread 에 겹친 답은 busy", async () => {
    const broken: InterviewModel = { name: "broken", refine: async () => Promise.reject(new Error("가짜 실패")) };
    const a = make(broken);
    const id = (await a.start()).interview.threadId;
    expect((await a.answer(id, { answer: "건강" })).question).toMatchObject({ by: "list", text: QUESTIONS.vision.replace("{area}", "건강") });
    let release: (v: string | null) => void = () => {};
    const slow: InterviewModel = { name: "slow", refine: () => new Promise((res) => (release = res)) };
    const b = make(slow, 20);
    const id2 = (await b.start()).interview.threadId;
    expect((await b.answer(id2, { answer: "건강" })).question!.by).toBe("list");
    release(null);
    const hang: InterviewModel = { name: "hang", refine: () => new Promise((res) => setTimeout(() => res("늦은 질문?"), 50)) };
    const c = make(hang, 1000);
    const id3 = (await c.start({ scope: "life" })).interview.threadId;
    const p = c.answer(id3, { answer: "건강" });
    await expect(c.answer(id3, { answer: "일" })).rejects.toMatchObject({ code: "busy" });
    expect((await p).question).toMatchObject({ by: "model", text: "늦은 질문?" });
  });

  it("답 읽기: 영역 글 나누기·겹침 뺌·상한, 목표 글머리 뺌, 빈 답은 invalid, 그만두기", async () => {
    expect(parseAreas("건강, 일 · 가족/건강")).toEqual(["건강", "일", "가족"]);
    expect(parseAreas(["취미·놀이"])).toEqual(["취미·놀이"]);
    expect(() => parseAreas("")).toThrow(PlanError);
    expect(() => parseAreas(Array.from({ length: 13 }, (_, i) => `영역${i}`))).toThrow(PlanError);
    expect(parseGoals("- 운동 100번\n2) 책 24권\n\n• 마음 편히")).toEqual(["운동 100번", "책 24권", "마음 편히"]);
    expect(acceptRefined("vision", "  「몸은 어떤가요?」 ")).toBe("몸은 어떤가요?");
    expect(acceptRefined("direction", "3년 뒤는?")).toBeNull();
    expect(acceptRefined("goals", "2027년 목표는?")).toBe("2027년 목표는?");
    const iv = make(null);
    const id = (await iv.start()).interview.threadId;
    await expect(iv.answer(id, { answer: 3 })).rejects.toThrow(PlanError);
    await iv.answer(id, { answer: "건강" });
    await expect(iv.answer(id, { answer: "   " })).rejects.toThrow(PlanError);
    await expect(iv.answer("nope", { answer: "x" })).rejects.toThrow(PlanError);
    expect(iv.cancel(id)).toBe(true);
    expect(iv.get(id)).toBeNull();
    expect(iv.latest()).toBeNull();
    expect(iv.cancel(id)).toBe(false);
  });
});
