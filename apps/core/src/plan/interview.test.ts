// 계획 인터뷰 시험(O-26 턴 루프 → O-28 구체 → 추상) — 가짜 모델로. 시험 자료는 모두 지어낸 것(실제 목표·이름 없음).
// 시계는 2026-12-09(수) 10:00 KST — 12월이라 기본 해는 2027.
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { migrate } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { RecordRegistry } from "../records/registry.ts";
import { RecordStore } from "../records/store.ts";
import { WORKOUT_APP } from "../records/workout.ts";
import { InterviewError, obstacleKey, PlanInterview, type InterviewView } from "./interview.ts";
import type { InterviewerInput, InterviewerModel } from "./interview-model.ts";
import { PlanError, PlanStore } from "./store.ts";

/** 실제 실패 두 문장(interview-rules.test.ts 와 같은 글 — 시험 파일끼리 import 하면 시험이 두 번 돈다) */
const FAIL_DIRECTION = "글쎄, 잘 모르게";
const FAIL_GOAL = "이건 나한테 하는 말이 아닌것 같은데... 버근가?";

const DEC = Date.parse("2026-12-09T10:00:00+09:00");
let clock = DEC;
let repo: Repo;
let plan: PlanStore;
let inputs: InterviewerInput[];
let logs: string[];

beforeEach(() => {
  clock = DEC;
  inputs = [];
  logs = [];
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

const make = (model: InterviewerModel | null = null, turnTimeoutMs?: number) =>
  new PlanInterview({ repo, plan, model, now: () => clock, log: (m) => logs.push(m), ...(turnTimeoutMs ? { turnTimeoutMs } : {}) });
const fake = (name: string, f: (i: InterviewerInput) => unknown): InterviewerModel => ({
  name,
  async turn(i) {
    inputs.push(i);
    return f(i);
  },
});
const lifeRows = () => (repo.db.prepare("SELECT COUNT(*) AS n FROM life_plan").get() as { n: number }).n;
const goalRows = () => (repo.db.prepare("SELECT COUNT(*) AS n FROM goals").get() as { n: number }).n;
const say = (iv: PlanInterview, v: InterviewView, answer: string | string[], intent?: "choice" | "dont_know" | "skip") =>
  iv.answer(v.threadId, { answer, questionId: v.question!.id, ...(intent ? { intent } : {}) });
/** 답으로 받을 글: 대본 길이면 「이렇게 적어 둘까요?」가 나오고 그대로 적기를 골라야 칸에 들어간다 */
const put = async (iv: PlanInterview, v: InterviewView, answer: string | string[]) => {
  const r = await say(iv, v, answer);
  return r.question?.mode === "confirm" ? say(iv, r, "그대로 적기", "choice") : r;
};
/**
 * 영역 하나를 모델 없이 지나기(O-28): 구체 질문(explore)마다 answers 를 차례로(모자라면 마지막 것) → 모습 초안(propose)을 「이대로 좋아요」.
 * 대본 질문열은 영역마다 3~4개라 그만큼 답한다. 돌려주는 값은 초안을 받아들인 뒤의 화면.
 */
const visionVia = async (iv: PlanInterview, v: InterviewView, answers: string[]) => {
  const slot = v.question!.slot;
  let i = 0;
  while (v.question?.slot === slot && v.question.mode !== "propose") v = await say(iv, v, answers[Math.min(i++, answers.length - 1)]!);
  expect(v.question, `${slot} 초안`).toMatchObject({ slot, mode: "propose" });
  return say(iv, v, v.question!.choices[0]!.value ?? v.question!.choices[0]!.label, "choice");
};
/** O-28 WOOP: 세는 법 뒤 「연말에 제일 좋은 것」 한 번 — 보기 하나 고르고 지나간다 */
const pastOutcome = async (iv: PlanInterview, v: InterviewView) => {
  if (v.question?.slot !== "outcome") return v;
  expect(v.question.text).toMatch(/년 말이라면, 제일 좋은 건 뭘까요\?$/);
  return say(iv, v, v.question.choices[0]!.label, "choice");
};
/** 저장된 모든 글(상태 JSON + 초안) — 실패 문장이 어디에도 칸으로 들어가지 않았나 */
const stored = (v: InterviewView) => JSON.stringify(v.draft);

/**
 * 순진한 가짜 모델: 무엇이든 answer 라고 하고 사용자 글을 그대로 칸에 넣으려 한다(실패를 다시 만드는 모델).
 * 서버 가드·검사가 막아야 한다.
 */
const naive = () =>
  fake("naive", (i) => {
    const k = i.target.key;
    const up = k === "goals" ? { slot: k, goals: [{ text: i.user }] } : k === "areas" ? { slot: k, names: [i.user] } : { slot: k, statement: i.user };
    return { kind: "answer", updates: [up], reply: { lead: null, question: "다음은 무엇일까요?", target: i.branches?.written?.key ?? k, choices: [] } };
  });


/** 모델 없는 영역 하나 답(구체 장면) — 지어낸 말 */
const HEALTH = ["주말에 뛴 날", "야근이 이어진 주", "4~6점", "아침에 개운하게 일어나 아이들 등교를 챙김"];
const FAMILY = ["주말 저녁마다 같이 밥 먹으며 웃는 집"];

describe("계획 인터뷰 — 실패 회귀(2026-12-10, O-26)", () => {
  for (const [name, model] of [
    ["모델 없음(대본)", () => null],
    ["순진한 모델", naive],
  ] as const) {
    it(`${name}: 「글쎄, 잘 모르게」는 방향이, 「…버근가?」는 목표가 되지 않는다 — 확정해도`, async () => {
      const iv = make(model());
      let v = (await iv.start()).interview;
      expect(v.question).toMatchObject({ slot: "areas", by: "fixed" });
      v = await say(iv, v, ["건강"], "choice");
      expect(v.question).toMatchObject({ slot: "vision:건강", mode: "explore" });
      v = await visionVia(iv, v, HEALTH);
      expect(v.question).toMatchObject({ slot: "direction", mode: "propose" });
      v = await say(iv, v, FAIL_DIRECTION);
      expect(v.lastKind).toBe("dont_know");
      expect(v.question).toMatchObject({ slot: "direction", mode: "reframe" });
      expect(v.draft.direction).toBe("");
      expect(v.question!.lead).toMatch(/괜찮아요/);
      v = await say(iv, v, "모르겠어요");
      expect(v.question).toMatchObject({ slot: "direction", mode: "hypotheses" });
      expect(v.question!.choices.length).toBeGreaterThanOrEqual(2);
      v = await say(iv, v, "나중에", "skip");
      expect(v.draft.directionStatus).toBe("held");
      expect(v.question!.slot).toBe("gate");
      v = await say(iv, v, "2부 시작", "choice");
      expect(v.question).toMatchObject({ slot: "goals", mode: "ask" });
      v = await say(iv, v, FAIL_GOAL);
      expect(v.lastKind).toBe("question_or_meta");
      expect(v.question).toMatchObject({ slot: "goals", mode: "reask" });
      expect(v.draft.yearGoals).toEqual([]);
      if (name === "모델 없음(대본)") {
        expect(v.question!.lead).toBe("오류가 아니에요, 제가 묻는 차례였어요. 지금은 2027년 안에 이루고 싶은 목표를 여쭙고 있어요.");
        expect(v.question!.text).toBe("2027년에 꼭 해내고 싶은 일 하나는 무엇인가요?");
      }
      v = await put(iv, v, "2027년 배드민턴 대회 2번 나가기");
      // O-28: 영역(건강) 하나에 목표 하나를 적으면 남은 영역이 없어 목표 칸을 마친다
      expect(v.question!.slot).toBe("measures");
      v = await say(iv, v, "이대로 좋아요", "choice");
      v = await pastOutcome(iv, v);
      v = await say(iv, v, "나중에", "skip");
      expect(v.step).toBe("draft");
      expect(stored(v)).not.toContain(FAIL_DIRECTION);
      expect(stored(v)).not.toContain("버근가");
      const r = await iv.confirm(v.threadId);
      expect(r.life.direction).toBe("");
      expect(r.goals.map((g) => g.text)).toEqual(["2027년 배드민턴 대회 2번 나가기"]);
      const user = repo.listMessages(v.threadId).filter((m) => m.role === "user");
      expect(user.find((m) => m.content === FAIL_GOAL)?.meta).toMatchObject({ interview: { kind: "question_or_meta" } });
    });
  }

  it("모델이 answer 라며 정리 문장에 「모르겠다」를 넣어도 검사가 막는다(초안 고쳐 쓰기 글)", async () => {
    const sneaky = fake("sneaky", (i) => ({ kind: "answer", updates: [{ slot: i.target.key, statement: "잘 모르겠음" }], reply: { question: "어떤가요?", target: i.target.key } }));
    const iv = make(sneaky);
    let v = (await iv.start({ scope: "life" })).interview;
    v = await say(iv, v, ["건강"], "choice");
    v = await visionVia(iv, v, HEALTH).then(() => v); // 첫 영역 답만 쓰고 초안 앞에서 멈추려고 아래에서 다시
    const iv2 = make(sneaky);
    let w = (await iv2.start({ scope: "life" })).interview;
    w = await say(iv2, w, ["건강"], "choice");
    while (w.question!.mode !== "propose") w = await say(iv2, w, HEALTH[0]!);
    // 초안 대신 사용자가 글로 고쳐 씀 → 모델 정리문(「잘 모르겠음」)은 버리고 글 그대로 「이렇게 적어 둘까요?」
    w = await say(iv2, w, "음 뭐랄까 그냥 잘 지냈으면 하는 정도랄까");
    expect(w.question).toMatchObject({ slot: "vision:건강", mode: "confirm", by: "script" });
    expect(w.question!.choices.map((c) => c.label)).toEqual(["그대로 적기", "다시 말하기"]);
    expect(w.draft.areas[0]).toMatchObject({ vision: "", status: "open" });
    w = await say(iv2, w, "그대로 적기", "choice");
    expect(w.draft.areas[0]).toMatchObject({ vision: "음 뭐랄까 그냥 잘 지냈으면 하는 정도랄까", status: "set" });
    expect(logs.some((l) => /모델 정리 버림\(vision:건강\)/.test(l))).toBe(true);
  });
});

describe("계획 인터뷰 — 구체 → 추상(O-28)", () => {
  it("모델 없이 끝까지: 영역 → 영역마다 최근 장면·반대쪽·내년 이맘때 → OTTO 초안 → 방향 후보 → 1부 요약 → 목표 → 세는 법 → if-then → 확정", async () => {
    const iv = make();
    let v = (await iv.start()).interview;
    expect(v).toMatchObject({ step: "areas", phase: 1, year: 2027, question: { slot: "areas", multi: true, by: "fixed" } });
    expect(v.question!.text).toBe("지난 한 달 마음이 쓰인 쪽부터 고른다면 어느 쪽일까요?");
    expect(v.question!.choices.map((c) => c.label)).toContain("취미·놀이");
    v = await say(iv, v, ["건강", "가족"], "choice");
    expect(v.steps.map((s) => s.key)).toEqual(["areas", "vision:건강", "vision:가족", "direction", "goals", "measures", "obstacles"]); // 세는 법·장애물 자리 미리(O-28)
    // 첫 질문은 지난 2주의 장면(기간 닻 + 보기) — 「어떤 모습을 바라나요?」가 아니다
    expect(v.question).toMatchObject({ slot: "vision:건강", mode: "explore", by: "script", text: "지난 2주 중 몸이 제일 가벼웠던 날은 언제였어요?" });
    expect(v.question!.choices.map((c) => c.label)).toEqual(["운동한 날", "푹 잔 다음 날", "주말"]);
    v = await say(iv, v, "주말에 뛴 날");
    v = await say(iv, v, "야근이 이어진 주");
    // 척도는 양 끝을 말로(C9), 그다음 내년 이맘때 하루(C10)
    expect(v.question!.text).toBe("10은 몸이 제일 가벼웠던 그날, 0은 병원에 가야 할 정도라면 지금 건강은 몇 점이에요?");
    v = await say(iv, v, "4~6점", "choice");
    expect(v.question!.text).toMatch(/^내년 이맘때 어느 평일 아침/);
    v = await say(iv, v, "아침에 개운하게 일어나 아이들 등교를 챙김");
    // 들은 답으로 OTTO 가 초안 — 확인 차례(「이렇게 적어 둘까요?」) 없이 고르면 바로 칸에
    expect(v.question).toMatchObject({ slot: "vision:건강", mode: "propose", proposal: "아침에 개운하게 일어나 아이들 등교를 챙김." });
    expect(v.question!.choices[0]).toMatchObject({ label: "이대로 좋아요", value: "아침에 개운하게 일어나 아이들 등교를 챙김." });
    expect(v.draft.areas[0]!.vision).toBe("");
    v = await say(iv, v, "맞아");
    expect(v.draft.areas[0]).toMatchObject({ vision: "아침에 개운하게 일어나 아이들 등교를 챙김.", status: "set" });
    expect(v.question).toMatchObject({ slot: "vision:가족", mode: "explore" });
    v = await visionVia(iv, v, FAMILY);
    // 방향: OTTO 가 후보 문장을 내민다(영역으로 묶고 숫자 없음)
    expect(v.question).toMatchObject({ slot: "direction", mode: "propose" });
    expect(v.question!.choices.map((c) => c.label)).toEqual(["건강을 먼저", "가족을 먼저", "건강과 가족 함께"]);
    v = await say(iv, v, "건강과 가족을 함께 아끼며 산다", "choice");
    expect(v.question).toMatchObject({ slot: "gate", mode: "gate", by: "fixed" });
    expect(v.question!.summary).toEqual(["영역: 건강, 가족", "· 건강 — 아침에 개운하게 일어나 아이들 등교를 챙김.", "· 가족 — 주말 저녁마다 같이 밥 먹으며 웃는 집.", "방향: 건강과 가족을 함께 아끼며 산다"]);
    v = await say(iv, v, "2부 시작", "choice");
    // 2부 첫 질문: 앞 모습에서 뽑은 후보 + 「올해는 안 정하기」
    expect(v).toMatchObject({ phase: 2, step: "goals", question: { slot: "goals", mode: "ask" } });
    expect(v.question!.choices.at(-1)).toMatchObject({ label: "올해는 안 정하기" });
    v = await put(iv, v, "2027년 운동 100번\n2027년 책 12권 읽기");
    expect(v.question).toMatchObject({ slot: "goals", mode: "more" });
    v = await say(iv, v, "없어요");
    expect(v.question).toMatchObject({ slot: "measures", by: "fixed", goals: [{ text: "2027년 운동 100번" }, { text: "2027년 책 12권 읽기" }] });
    v = await say(iv, v, "네");
    v = await pastOutcome(iv, v);
    const g1 = v.draft.yearGoals[0]!.id;
    // 장애물: 보기로 고를 수 있는 막히는 때
    expect(v.question).toMatchObject({ slot: `obstacle:${g1}`, step: "obstacles", mode: "ask" });
    expect(v.question!.choices.length).toBeGreaterThanOrEqual(2);
    v = await put(iv, v, "야근이 이어질 때");
    expect(v.question).toMatchObject({ slot: `obstacle:${g1}`, mode: "plan" });
    v = await put(iv, v, "점심에 20분 걷는다");
    expect(v.draft.yearGoals[0]!.obstacle).toEqual({ if: "야근이 이어질 때", then: "점심에 20분 걷는다" });
    v = await put(iv, v, "주말에 약속이 생기면 → 평일 밤에 30쪽 읽는다");
    expect(v.step).toBe("draft");
    expect(v.draft.yearGoals[1]!.obstacle).toEqual({ if: "주말에 약속이 생기면", then: "평일 밤에 30쪽 읽는다" });
    // 끝맺음(플레이북 규칙 34): 들은 장면 인정 · 방향 확인 · 이번 주 하나
    expect(v.closing).toEqual([
      "「아침에 개운하게 일어나 아이들 등교를 챙김」 같은 장면을 꺼내 주셔서 건강의 모습을 쓸 수 있었어요.",
      "바라는 쪽은 「건강과 가족을 함께 아끼며 산다」로 적었어요.",
      "이번 주엔 막히는 날 「점심에 20분 걷는다」를 한 번 해 보는 것부터요.",
    ]);
    expect(goalRows()).toBe(0);
    const r = await iv.confirm(v.threadId);
    expect(r.life).toMatchObject({ direction: "건강과 가족을 함께 아끼며 산다", areas: [{ name: "건강" }, { name: "가족", vision: "주말 저녁마다 같이 밥 먹으며 웃는 집." }] });
    expect(r.goals.map((g) => [g.text, g.measure.source])).toEqual([
      ["2027년 운동 100번", "workout"],
      ["2027년 책 12권 읽기", "reading"],
    ]);
    expect(JSON.parse(repo.getKv(obstacleKey(r.goals[0]!.id))!)).toMatchObject({ if: "야근이 이어질 때", then: "점심에 20분 걷는다" });
    await expect(iv.confirm(v.threadId)).rejects.toThrow(InterviewError);
    await expect(iv.answer(v.threadId, { answer: "x" })).rejects.toThrow(InterviewError);
    expect(iv.latest()).toBeNull();
  });

  it("지난 계획이 있으면 첫 화면은 「그대로 / 다시 보기」: 전부 그대로 → 모습·방향을 지키고 바로 1부 요약", async () => {
    plan.saveLife({ direction: "몸과 가족을 먼저 챙기며 산다", areas: [{ name: "건강", vision: "아프지 않은 몸" }, { name: "가족", vision: "다정한 아빠" }] });
    for (const a of [["전부 그대로"], "그대로야"] as const) {
      const iv = make();
      let v = (await iv.start()).interview;
      expect(v).toMatchObject({ step: "recap", question: { slot: "recap", mode: "recap", by: "fixed", multi: true } });
      expect(v.question!.choices.map((c) => c.label)).toEqual(["전부 그대로", "건강", "가족"]);
      v = await say(iv, v, a as string | string[], Array.isArray(a) ? "choice" : undefined);
      expect(v.question!.slot, String(a)).toBe("gate");
      expect(v.draft).toMatchObject({ direction: "몸과 가족을 먼저 챙기며 산다", areas: [{ name: "건강", vision: "아프지 않은 몸", status: "set" }, { name: "가족", vision: "다정한 아빠", status: "set" }] });
    }
    // 답이 아닌 말은 같은 화면을 다시
    const iv = make();
    let v = (await iv.start()).interview;
    v = await say(iv, v, "몰라");
    expect(v.question).toMatchObject({ slot: "recap", mode: "recap" });
    expect(v.question!.lead).toMatch(/전부 그대로/);
  });

  it("「이것도 그대로야」「지난번이랑 같아」: 지난 값이 있으면 확인 차례 없이 지키고 넘어간다", async () => {
    plan.saveLife({ direction: "몸과 가족을 먼저 챙기며 산다", areas: [{ name: "건강", vision: "아프지 않은 몸" }, { name: "가족", vision: "다정한 아빠" }] });
    const iv = make();
    let v = (await iv.start()).interview;
    v = await say(iv, v, ["가족"], "choice");
    // 고르지 않은 건강은 그대로, 고른 가족은 지난 모습을 짚고 장면부터
    expect(v.draft.areas[0]).toMatchObject({ name: "건강", vision: "아프지 않은 몸", status: "set" });
    expect(v.question).toMatchObject({ slot: "vision:가족", mode: "explore", lead: "지난번엔 「다정한 아빠」라고 적었어요." });
    v = await say(iv, v, "이것도 그대로야");
    expect(v.question).toMatchObject({ slot: "direction", mode: "propose" });
    expect(v.question!.choices[0]).toMatchObject({ label: "지난번 방향 그대로", value: "몸과 가족을 먼저 챙기며 산다" });
    expect(v.draft.areas[1]).toMatchObject({ vision: "다정한 아빠", status: "set" });
    v = await say(iv, v, "지난번이랑 같아");
    expect(v.question!.slot).toBe("gate");
    expect(v.draft.direction).toBe("몸과 가족을 먼저 챙기며 산다");
    const kinds = repo.listMessages(v.threadId).filter((m) => m.role === "user").map((m) => (m.meta as { interview?: { kind?: string } })?.interview?.kind);
    expect(kinds).toEqual(["answer", "keep", "keep"]);
    // 지난 값이 없는 칸의 「그대로야」는 지킬 것이 없다 — 칸에 「그대로야」를 적지 않는다
  });

  it("지난 값이 없는 칸의 「그대로야」는 지킬 것이 없다 — 들은 답·칸에 「그대로야」를 적지 않는다", async () => {
    const iv = make();
    let v = (await iv.start({ scope: "life" })).interview;
    v = await say(iv, v, ["마음"], "choice");
    v = await say(iv, v, "그대로야");
    expect(v.question!.slot).toBe("vision:마음");
    v = await visionVia(iv, v, ["회의 끝난 저녁", "일요일 밤", "6점", "저녁에 일 생각 없이 아이들과 웃음"]);
    expect(JSON.stringify(v.draft)).not.toContain("그대로야");
    expect(v.draft.areas[0]!.vision).toBe("저녁에 일 생각 없이 아이들과 웃음.");
  });

  it("깊이 예산: 모르겠어요 → 형식 바꾸기 → 가설 칩 → 보류, 자모·영역 이름은 들은 답이 되지 않는다", async () => {
    const iv = make();
    let v = (await iv.start({ scope: "life" })).interview;
    v = await say(iv, v, ["건강", "돈"], "choice");
    v = await say(iv, v, "잘 모르겠어요", "dont_know");
    expect(v.question).toMatchObject({ slot: "vision:건강", mode: "reframe" });
    expect(v.question!.text).not.toMatch(/왜/);
    v = await say(iv, v, "ㅇㅇ");
    expect(v.question).toMatchObject({ slot: "vision:건강", mode: "hypotheses" });
    v = await say(iv, v, "건강");
    expect(v.question).toMatchObject({ slot: "vision:돈", mode: "explore" });
    expect(v.draft.held).toEqual([{ key: "vision:건강", label: "건강의 모습" }]);
    // 들은 답이 있는 영역의 모르겠어요: 한 번 형식을 바꾸고, 그다음엔 들은 것으로 초안
    v = await say(iv, v, "외식이랑 배달");
    v = await say(iv, v, "몰라", "dont_know");
    expect(v.question).toMatchObject({ slot: "vision:돈", mode: "reframe" });
    v = await say(iv, v, "몰라", "dont_know");
    expect(v.question!.slot).toBe("vision:돈");
    expect(["propose", "hypotheses"]).toContain(v.question!.mode);
    expect(JSON.stringify(v.draft)).not.toMatch(/ㅇㅇ|몰라/);
  });

  it("모델: 데이터 요약·들은 답·질문열을 받고, 충분하면(ready) 초안을 내민다 — 「맞아」면 초안 그대로, 출처 줄은 화면에", async () => {
    const at = "2026-12-01T00:00:00.000Z";
    repo.db.prepare("INSERT INTO rec_workout (date, kind, title, distance_m, metrics_json, created_at, updated_at) VALUES (?, 'run', '', 5000, '{}', ?, ?)").run("2026-12-05", at, at);
    plan.saveLife({ direction: "", areas: [{ name: "건강", vision: "체중 8kg 줄이고 가볍게 뛰는 몸" }] });
    let turns = 0;
    const m = fake("m", (i) => {
      const k = i.decided?.next.key ?? i.branches?.written?.key ?? i.target.key;
      // 들은 답 수(turn 이면 지금 답까지) — 둘이면 초안
      const heard = (i.explore?.heard ?? 0) + (i.task === "turn" ? 1 : 0);
      if (k === "vision:건강" && heard < 2)
        return { kind: "answer", updates: [], reply: { lead: "운동 기록을 보면 지난 4주에 1번이었어요.", question: "그중 뛰고 나서 제일 개운했던 날은 언제였어요?", target: "vision:건강", mode: "explore", source: "운동 기록 · 지난 4주", choices: [{ label: "주말 아침" }, { label: "퇴근 뒤" }] } };
      if (k === "vision:건강") {
        turns++;
        return { kind: "answer", ready: true, updates: [], reply: { lead: "주말 아침 뛰고 나면 하루가 가볍다고 들었어요.", question: "이렇게 들렸는데, 맞게 들었어요?", target: "vision:건강", mode: "propose", proposal: "체중 8kg 줄이고 주말 아침마다 가볍게 뛰는 몸" } };
      }
      return { kind: "answer", updates: [], reply: { question: "어느 쪽이 가까워요?", target: k, choices: [] } };
    });
    const iv = make(m);
    let v = (await iv.start()).interview;
    v = await say(iv, v, ["건강"], "choice");
    expect(v.question).toMatchObject({ slot: "vision:건강", mode: "explore", by: "model", source: "운동 기록 · 지난 4주" });
    const first = inputs.at(-1)!;
    expect(first.brief).toMatch(/\[건강·운동 기록\] 지난 4주 운동 1번/);
    expect(first.saved.areas).toEqual([{ name: "건강", vision: "체중 8kg 줄이고 가볍게 뛰는 몸" }]);
    v = await say(iv, v, "주말 아침", "choice");
    expect(inputs.at(-1)!.notes).toEqual([{ q: "운동 기록을 보면 지난 4주에 1번이었어요. 그중 뛰고 나서 제일 개운했던 날은 언제였어요?", a: "주말 아침" }]);
    v = await say(iv, v, "뛰고 나면 하루가 가벼워");
    // 8kg 는 사용자가 이번에 말하지 않았지만 지난 계획에 있던 숫자 — 버리지 않는다(O-28 숫자 가드)
    expect(v.question).toMatchObject({ slot: "vision:건강", mode: "propose", by: "model", proposal: "체중 8kg 줄이고 주말 아침마다 가볍게 뛰는 몸" });
    expect(turns).toBe(1);
    v = await say(iv, v, "맞아");
    expect(v.draft.areas[0]).toMatchObject({ vision: "체중 8kg 줄이고 주말 아침마다 가볍게 뛰는 몸", status: "set" });
    expect(v.question!.slot).toBe("direction");
  });

  it("모델의 맨손 추상 질문은 쓰지 않는다 — 까닭을 붙여 write 로 다시, 그래도면 대본(로그에 까닭)", async () => {
    let writes = 0;
    const abstract = fake("abstract", (i) => {
      if (i.task === "write") writes++;
      const k = i.decided?.next.key ?? i.target.key;
      return { kind: i.decided?.kind ?? "answer", updates: [], reply: { lead: null, question: "건강 측면에서 어떤 모습을 바라나요?", target: k, mode: "explore" } };
    });
    const iv = make(abstract);
    let v = (await iv.start({ scope: "life" })).interview;
    v = await say(iv, v, ["건강"], "choice");
    expect(v.question).toMatchObject({ slot: "vision:건강", by: "script", text: "지난 2주 중 몸이 제일 가벼웠던 날은 언제였어요?" });
    expect(writes).toBe(1);
    expect(logs.at(-1)).toMatch(/^계획 인터뷰 대본으로\(vision:건강·explore\): write: 맨손 추상/);
    // 글 답 뒤: turn 답이 걸린 까닭을 write 에 넘긴다
    v = await say(iv, v, "주말에 뛴 날");
    expect(writes).toBe(2);
    expect(inputs.at(-1)!.decided!.note).toMatch(/turn: 맨손 추상/);
    expect(v.question!.by).toBe("script");
  });

  it("모델 초안이 들은 말·지난 계획·데이터에 없는 숫자를 넣으면 버린다", async () => {
    const m = fake("m", (i) => {
      const k = i.decided?.next.key ?? i.branches?.written?.key ?? i.target.key;
      if (k === "vision:건강" && (i.explore?.heard ?? 0) + (i.task === "turn" ? 1 : 0) >= 2)
        return { kind: "answer", ready: true, updates: [], reply: { question: "맞게 들었어요?", target: k, mode: "propose", proposal: "12kg 빼고 매일 뛰는 몸" } };
      return { kind: "answer", updates: [], reply: { question: "지난 2주 중 제일 개운했던 날은 언제였어요?", target: k, mode: "explore", choices: [{ label: "주말" }, { label: "평일" }] } };
    });
    const iv = make(m);
    let v = (await iv.start({ scope: "life" })).interview;
    v = await say(iv, v, ["건강"], "choice");
    v = await say(iv, v, "주말");
    v = await say(iv, v, "푹 잔 다음 날 아침");
    expect(v.question!.mode).toBe("propose");
    expect(v.question!.proposal).not.toMatch(/12kg/);
    expect(logs.join("\n")).toMatch(/모습 초안이 들은 말을 넘음/);
  });

  it("목표: 한 영역씩 후보, 「올해는 안 정하기」는 목표로 적지 않고 다음으로", async () => {
    const iv = make();
    let v = (await iv.start()).interview;
    v = await say(iv, v, ["건강"], "choice");
    v = await visionVia(iv, v, HEALTH);
    v = await say(iv, v, v.question!.choices[0]!.value!, "choice");
    v = await say(iv, v, "2부 시작", "choice");
    expect(v.question!.multi).toBe(false);
    v = await say(iv, v, "올해는 안 정하기", "choice");
    expect(v.draft.yearGoals).toEqual([]);
    expect(v.step).toBe("draft");
    expect(JSON.stringify(v.draft)).not.toContain("안 정하기");
  });

  it("목표에서 「귀찮아 대충 해줘」「모르겠어」는 목표 칸을 닫지 않는다 — 남은 영역마다 추천 하나(이대로·고치기·안 정하기, C24-3)", async () => {
    plan.saveLife({ direction: "몸과 가족을 먼저 챙기며 산다", areas: [{ name: "건강", vision: "가볍게 뛰는 몸" }, { name: "돈", vision: "월급 밖 수입이 있는 살림" }, { name: "가족", vision: "다정한 아빠" }] });
    const iv = make();
    let v = (await iv.start()).interview;
    v = await say(iv, v, ["전부 그대로"], "choice");
    v = await say(iv, v, "2부 시작", "choice");
    // 한 영역씩: 먼저 건강 후보
    expect(v.question).toMatchObject({ slot: "goals", mode: "ask", lead: "이제 2027년 한 해 몫을 정해요, 먼저 건강이에요." });
    expect(v.question!.choices.at(-1)!.label).toBe("올해는 안 정하기");
    v = await say(iv, v, v.question!.choices[0]!.value!, "choice");
    expect(v.draft.yearGoals).toHaveLength(1);
    expect(v.question).toMatchObject({ slot: "goals", mode: "more", lead: "다음은 돈이에요." });
    expect(v.question!.choices.map((c) => c.label)).toContain("월급 밖 수입 4번");
    // 귀찮아 → 돈 추천 하나(초안) — 목표 칸이 닫히지 않는다
    v = await say(iv, v, "귀찮아 대충 해줘");
    expect(v.lastKind).toBe("dont_know");
    expect(v.question).toMatchObject({ slot: "goals", mode: "propose", proposal: "2027년 월급 밖 수입 4번 만들기" });
    expect(v.question!.choices.map((c) => c.label)).toEqual(["이대로 좋아요", "올해는 안 정하기"]);
    v = await say(iv, v, "응 그걸로");
    expect(v.draft.yearGoals.map((g) => g.text)).toEqual([expect.any(String), "2027년 월급 밖 수입 4번 만들기"]);
    expect(v.draft.yearGoals[1]!.measure).toMatchObject({ source: "income", filter: { except: "월급" }, target: 4 });
    expect(v.question).toMatchObject({ slot: "goals", mode: "more", lead: "다음은 가족이에요." });
    // 모르겠어 → 가족 추천, 또 모르겠어 → 가족은 안 정하기, 남은 영역이 없어 목표를 마친다(적은 둘은 그대로)
    v = await say(iv, v, "모르겠어");
    expect(v.question).toMatchObject({ slot: "goals", mode: "propose" });
    v = await say(iv, v, "모르겠어");
    expect(v.question!.slot).toBe("measures");
    expect(v.draft.yearGoals).toHaveLength(2);
    expect(JSON.stringify(v.draft)).not.toMatch(/귀찮|모르겠/);
  });

  it("목표: 「이 정도면 돼요」·나중에만 목표 칸을 마친다", async () => {
    plan.saveLife({ direction: "", areas: [{ name: "건강", vision: "가볍게 뛰는 몸" }, { name: "돈", vision: "월급 밖 수입이 있는 살림" }] });
    const iv = make();
    let v = (await iv.start()).interview;
    v = await say(iv, v, ["전부 그대로"], "choice");
    while (v.question!.slot !== "gate") v = await say(iv, v, "나중에", "skip");
    v = await say(iv, v, "2부 시작", "choice");
    v = await say(iv, v, v.question!.choices[0]!.value!, "choice");
    expect(v.question).toMatchObject({ slot: "goals", mode: "more" });
    v = await say(iv, v, "이 정도면 돼요", "choice");
    expect(v.question!.slot).toBe("measures");
  });

  it("세는 법: 「주 2회 30분 운동」은 한 해 104번, 화면에 「확정 화면에서 고치기」, 장애물 앞 연말 결과 한 번", async () => {
    const iv = make();
    let v = (await iv.start({ scope: "year" })).interview;
    v = await put(iv, v, "2027년 주 2회 30분 운동");
    v = await say(iv, v, "이 정도면 돼요", "choice");
    expect(v.question).toMatchObject({ slot: "measures" });
    expect(v.question!.goals![0]!.explain).toBe("운동 기록 횟수, 1월~12월, 104번이면 달성");
    expect(v.question!.choices.map((c) => c.label)).toEqual(["이대로 좋아요", "확정 화면에서 고치기"]);
    v = await say(iv, v, "확정 화면에서 고치기", "choice");
    expect(v.question).toMatchObject({ slot: "outcome", step: "obstacles" });
    v = await say(iv, v, "몸이 가볍고 아침이 개운함");
    expect(v.question!.slot).toMatch(/^obstacle:/);
    expect(JSON.stringify(v.draft)).not.toContain("아침이 개운함");
  });

  it("장애물(O-28 평가): 상황만 적힌 보기는 통째로 if, 할 일 질문의 「대충 해줘」는 첫 후보를 이대로/빼기로", async () => {
    const iv = make();
    let v = (await iv.start({ scope: "year" })).interview;
    v = await put(iv, v, "2027년 주 2회 운동");
    v = await put(iv, v, "2027년 책 12권 읽기");
    v = await say(iv, v, "이 정도면 돼요", "choice");
    v = await say(iv, v, "이대로 좋아요", "choice");
    v = await pastOutcome(iv, v);
    const [g1, g2] = v.draft.yearGoals.map((g) => g.id);
    // (a) 「→」 없는 보기를 고르면 쪼개지 않는다 — then 은 다음 턴에 묻는다
    v = await put(iv, v, "한 주 내내 늦게 들어와 주말엔 지쳐서 눕고만 싶은 날이면");
    expect(v.draft.yearGoals[0]!.obstacle).toEqual({ if: "한 주 내내 늦게 들어와 주말엔 지쳐서 눕고만 싶은 날이면", then: "" });
    expect(v.question).toMatchObject({ slot: `obstacle:${g1}`, mode: "plan" });
    const first = v.question!.choices[0]!.value ?? v.question!.choices[0]!.label;
    // (b) 「대충 해줘」 → 첫 후보를 내민다(이대로 좋아요 · 빼기), 받으면 then
    v = await say(iv, v, "대충 해줘", "dont_know");
    expect(v.question).toMatchObject({ slot: `obstacle:${g1}`, mode: "propose", proposal: first });
    expect(v.question!.choices.map((c) => c.label)).toEqual(["이대로 좋아요", "빼기"]);
    v = await say(iv, v, "응");
    expect(v.draft.yearGoals[0]!.obstacle).toEqual({ if: "한 주 내내 늦게 들어와 주말엔 지쳐서 눕고만 싶은 날이면", then: first });
    // 두 번째 목표: 「빼기」면 then 은 비우고 넘어간다(화살표 없이 보인다)
    expect(v.question!.slot).toBe(`obstacle:${g2}`);
    v = await say(iv, v, "지치고 하기 싫을 때", "choice");
    expect(v.question).toMatchObject({ slot: `obstacle:${g2}`, mode: "plan" });
    v = await say(iv, v, "모르겠어", "dont_know");
    expect(v.question).toMatchObject({ slot: `obstacle:${g2}`, mode: "propose" });
    v = await say(iv, v, "할 일은 비워 두기", "choice");
    expect(v.step).toBe("draft");
    expect(v.draft.yearGoals[1]!.obstacle).toEqual({ if: "지치고 하기 싫을 때", then: "" });
  });

  it("다시 열기: 새 인스턴스에서 이어 가기(3줄 요약), 보류한 칸부터, 1부 끝에서 쉬기", async () => {
    const iv = make();
    let v = (await iv.start()).interview;
    v = await say(iv, v, ["건강"], "choice");
    v = await say(iv, v, "나중에", "skip");
    expect(v.question).toMatchObject({ slot: "direction" });
    v = await put(iv, v, "내 일을 내가 고르며 산다");
    expect(v.question!.choices.map((c) => c.label)).toEqual(["2부 시작", "보류한 칸 먼저", "오늘은 여기까지"]);
    v = await say(iv, v, "이거 버그야?");
    expect(v).toMatchObject({ lastKind: "question_or_meta", question: { slot: "gate" } });
    v = await say(iv, v, "오늘은 여기까지", "choice");
    expect(v.paused).toBe(true);
    const before = repo.listMessages(v.threadId).length;
    const again = make();
    const r = await again.start({ threadId: v.threadId });
    expect(r.resumed).toBe(true);
    expect(r.interview.recap).toEqual(["방향 「내 일을 내가 고르며 산다」 · 영역 1개 중 모습 0개", "2027년 목표는 아직이에요", "보류 1칸: 건강의 모습"]);
    expect(repo.listMessages(v.threadId).length).toBe(before);
    expect(again.latest()?.threadId).toBe(v.threadId);
    v = await again.resume(v.threadId, { from: "held" });
    expect(v).toMatchObject({ paused: false, question: { slot: "vision:건강", mode: "explore" } });
    v = await visionVia(again, v, HEALTH);
    expect(v.question!.slot).toBe("gate");
    v = await again.resume(v.threadId, { from: "here" });
    expect(v.question!.slot).toBe("gate");
    await expect(again.resume(v.threadId, { from: "held" })).rejects.toThrow(InterviewError);
    await expect(again.resume(v.threadId, { from: "x" })).rejects.toThrow(PlanError);
    await expect(again.answer(v.threadId, { answer: "x", questionId: "areas#0" })).rejects.toThrow(InterviewError);
  });

  it("초안 고치기(그대로·고치기·빼기) → 확정: 보류한 방향은 저장된 방향을 지킨다, 6개 목표는 overCap", async () => {
    plan.saveLife({ direction: "지켜야 할 방향", areas: [] });
    const iv = make();
    let v = (await iv.start()).interview;
    v = await say(iv, v, ["건강"], "choice");
    v = await visionVia(iv, v, HEALTH);
    v = await say(iv, v, "나중에", "skip");
    v = await say(iv, v, "2부 시작", "choice");
    v = await put(iv, v, ["2027년 운동 100번", "책 24권", "일기 100편", "마음 편히 지내기", "가족 여행 두 번", "새 언어 배우기"].join("\n"));
    expect(v.question!.slot).toBe("measures");
    v = await say(iv, v, "이대로 좋아요", "choice");
    v = await pastOutcome(iv, v);
    for (let i = 0; i < 3; i++) v = await say(iv, v, "나중에", "skip");
    expect(v.step).toBe("draft");
    expect(v.draft.overCap).toBe(true);
    expect(v.draft.yearGoals.map((g) => g.overCap)).toEqual([false, false, false, false, false, true]);
    await expect(iv.editDraft(v.threadId, { areas: [{ name: "건강", vision: "x", target: 70 }] })).rejects.toThrow(PlanError);
    const kept = v.draft.yearGoals.slice(0, 4);
    v = await iv.editDraft(v.threadId, {
      areas: [{ name: "건강", vision: "고친 모습" }],
      yearGoals: kept.map((g, i) => (i === 1 ? { text: "2027년 책 30권" } : { text: g.text, measure: g.measure, obstacle: i === 0 ? { if: "비 오면", then: "실내 자전거" } : null })),
    });
    expect(v.draft.overCap).toBe(false);
    const r = await iv.confirm(v.threadId);
    expect(r.life).toMatchObject({ direction: "지켜야 할 방향", areas: [{ name: "건강", vision: "고친 모습" }] });
    expect(r.goals.map((g) => g.text)).toEqual(["2027년 운동 100번", "2027년 책 30권", "일기 100편", "마음 편히 지내기"]);
    expect(r.goals[1]!.measure).toMatchObject({ source: "reading", target: 30, period: "year" });
    expect(lifeRows()).toBe(1);
  });

  it("모델이 실패·늦음이면 대본, 같은 thread 에 겹친 말은 busy, 빈 말·없는 대화는 invalid·not_found, 그만두기", async () => {
    const broken = fake("broken", () => Promise.reject(new Error("가짜 실패")));
    const a = make(broken);
    let v = (await a.start({ scope: "life" })).interview;
    v = await say(a, v, ["건강"], "choice");
    expect(v.question).toMatchObject({ slot: "vision:건강", mode: "explore", by: "script" });
    v = await say(a, v, "가벼운 몸");
    expect(v.question).toMatchObject({ slot: "vision:건강", mode: "explore", by: "script" });
    let release: (x: unknown) => void = () => {};
    const slow = fake("slow", () => new Promise((res) => (release = res)));
    const b = make(slow, 30);
    let w = (await b.start({ scope: "life" })).interview;
    w = await say(b, w, ["건강"], "choice");
    const p = say(b, w, "주말에 뛴 날");
    await expect(b.answer(w.threadId, { answer: "또" })).rejects.toMatchObject({ code: "busy" });
    w = await p;
    expect(w.question).toMatchObject({ slot: "vision:건강", by: "script" });
    release(null);
    await expect(a.answer(v.threadId, { answer: "   " })).rejects.toThrow(PlanError);
    await expect(a.answer(v.threadId, { answer: 3 })).rejects.toThrow(PlanError);
    await expect(a.answer("nope", { answer: "x" })).rejects.toThrow(PlanError);
    clock = Date.parse("2026-06-10T10:00:00+09:00");
    expect((await make().start()).interview.year).toBe(2026);
    await expect(make().start({ year: 2030 })).rejects.toThrow(PlanError);
    expect(a.cancel(v.threadId)).toBe(true);
    expect(a.get(v.threadId)).toBeNull();
    expect(a.cancel(v.threadId)).toBe(false);
  });

  it("다시 하기(올해만): 인생 층은 보여 주기만, 같은 문장 목표는 겹쳐 만들지 않는다", async () => {
    plan.saveLife({ direction: "있던 방향", areas: [{ name: "건강", vision: "있던 모습" }] });
    await plan.create({ text: "2027년 운동 100번", level: "year", date: "2027-01-01" });
    const iv = make();
    let v = (await iv.start({ scope: "year" })).interview;
    expect(repo.getThread(v.threadId)?.title).toBe("2027년 계획 인터뷰");
    expect(v.question!.lead).toMatch(/^이미 1개의 2027년 목표가 있어요/);
    v = await put(iv, v, "1. 2027년 운동 100번\n2. 마음 편히 지내기");
    v = await say(iv, v, "이 정도면 돼요", "choice");
    v = await say(iv, v, "네");
    v = await pastOutcome(iv, v);
    v = await say(iv, v, "나중에", "skip");
    v = await say(iv, v, "나중에", "skip");
    expect(v.draft).toMatchObject({ direction: "있던 방향", areas: [{ name: "건강", vision: "있던 모습" }] });
    await expect(iv.editDraft(v.threadId, { direction: "x" })).rejects.toThrow(PlanError);
    const lifeBefore = plan.life();
    const r = await iv.confirm(v.threadId);
    expect(r.skipped).toEqual(["2027년 운동 100번"]);
    expect(r.goals.map((g) => g.text)).toEqual(["마음 편히 지내기"]);
    expect(plan.life()).toEqual(lifeBefore);
  });
});

/** 검토(2026-12-10 Fable)가 모델 없는 길에서 칸에 들어가는 것을 본 말들(interview-rules.test.ts 와 같은 글 — 지어낸 시험 글) */
const R = {
  longDontKnow: "글쎄 솔직히 잘 모르겠는데 그냥 지금처럼만 살면 되는 거 아닌가 싶기도 하고 그래",
  defer: "음... 그건 좀 더 생각해봐야 할 것 같아 지금 당장은 답하기가 어렵네",
  jamo: "ㅇㅇ",
  noise: "asdf",
  lunch: "오늘 점심 뭐 먹지",
  next: "그건 됐고 다음",
  none: "없어",
  abstract: "질문이 너무 추상적이라 답을 못하겠어 좀 쉽게 물어봐줘",
  saved: "잠깐만 이거 저장되는 거야…",
};
const ALL_R = Object.values(R);

describe("계획 인터뷰 — 검토 회귀(2026-12-10): 모델 없음·모델 늦음 길", () => {
  const never = () => fake("never", () => new Promise(() => {}));
  for (const [name, model, ms] of [
    ["모델 없음(대본)", () => null, undefined],
    ["모델 늦음(시간 초과 두 번)", never, 20],
  ] as const) {
    it(`${name}: 검토 문장은 어느 칸에도(들은 답에도) 들어가지 않고, 짧은 답(영역 이름·「살 빼기」·「행복하게 산다」)은 되묻는다`, async () => {
      const iv = make(model(), ms);
      let v = (await iv.start()).interview;
      v = await say(iv, v, ["건강", "가족"], "choice");
      v = await say(iv, v, R.longDontKnow);
      expect(v).toMatchObject({ lastKind: "dont_know", question: { slot: "vision:건강", mode: "reframe" } });
      v = await say(iv, v, R.jamo);
      expect(v.question).toMatchObject({ slot: "vision:건강", mode: "hypotheses" });
      for (const c of v.question!.choices) expect(c.description).toBe(c.value);
      v = await say(iv, v, "건강");
      expect(v.question!.slot).toBe("vision:가족");
      expect(v.draft.areas[0]).toMatchObject({ vision: "", status: "held" });
      v = await say(iv, v, R.defer);
      expect(v).toMatchObject({ lastKind: "dont_know", question: { slot: "vision:가족", mode: "reframe" } });
      v = await visionVia(iv, v, FAMILY);
      expect(v.draft.areas[1]).toMatchObject({ vision: "주말 저녁마다 같이 밥 먹으며 웃는 집.", status: "set" });
      // 방향: 지향 없는 「살 빼기」는 칸에 쓰지 않는다
      v = await say(iv, v, "살 빼기");
      expect(v.question!.slot).toBe("direction");
      for (const c of v.question!.choices) expect(c.value).not.toMatch(/\d/);
      expect(v.draft.direction).toBe("");
      v = await say(iv, v, R.abstract);
      expect(v.question).toMatchObject({ slot: "direction", mode: "reask" });
      if (name === "모델 없음(대본)") expect(v.question!.lead).toMatch(/^더 쉽게 여쭐게요\. 지금은 /);
      v = await say(iv, v, "나중에", "skip");
      expect(v.question!.slot).toBe("gate");
      for (const t of [R.abstract, R.saved, "음", R.longDontKnow]) {
        v = await say(iv, v, t);
        expect(v.question!.slot, t).toBe("gate");
        expect(v.question!.choices.map((c) => c.label)).toContain("2부 시작");
      }
      expect(v.question!.lead).toMatch(/2부에서는/);
      v = await say(iv, v, "2부 시작", "choice");
      expect(v.question).toMatchObject({ slot: "goals", mode: "ask" });
      for (const t of [R.noise, R.lunch, "행복하게 산다", R.saved]) {
        v = await say(iv, v, t);
        expect(v.question!.mode, t).not.toBe("confirm");
        expect(v.draft.yearGoals, t).toEqual([]);
        if (v.question!.slot !== "goals") break;
      }
      if (v.question!.slot !== "goals") v = await iv.resume(v.threadId, { from: "held" });
      while (v.question!.slot !== "goals") v = await say(iv, v, "나중에", "skip");
      v = await put(iv, v, "2027년 가족 여행 두 번");
      expect(v.question).toMatchObject({ slot: "goals", mode: "more" });
      v = await say(iv, v, R.next);
      expect(v.question!.slot).toBe("measures");
      v = await say(iv, v, R.saved);
      expect(v.question).toMatchObject({ slot: "measures", mode: "reask" });
      if (name === "모델 없음(대본)") expect(v.question!.lead).toMatch(/아직 아무 데도 저장하지 않아요/);
      v = await say(iv, v, "어려워");
      expect(v.question!.slot).toBe("measures");
      v = await say(iv, v, "이대로 좋아요", "choice");
      v = await pastOutcome(iv, v);
      expect(v.question!.slot).toMatch(/^obstacle:/);
      v = await say(iv, v, R.none);
      expect(v.step).toBe("draft");
      expect(v.draft.yearGoals[0]!.obstacle).toEqual({ if: "장애물 없음", then: "" });
      const all = JSON.stringify(v.draft);
      for (const t of ALL_R) if (t !== R.none) expect(all, t).not.toContain(t);
      expect(all).not.toContain("살 빼기");
      expect(all).not.toContain("행복하게 산다");
      const r = await iv.confirm(v.threadId);
      expect(r.goals.map((g) => g.text)).toEqual(["2027년 가족 여행 두 번"]);
      expect(repo.getKv(obstacleKey(r.goals[0]!.id)) ?? null).toBeNull();
    });
  }

  it("「이렇게 적어 둘까요?」(방향 글): 다시 말하기는 같은 칸을 다시, 다른 말은 새 답으로 다시 확인, 모르겠어요는 되묻기", async () => {
    const iv = make();
    let v = (await iv.start({ scope: "life" })).interview;
    v = await say(iv, v, ["마음"], "choice");
    v = await visionVia(iv, v, ["회의 끝난 저녁", "쉽게 흔들리지 않는 마음"]);
    v = await say(iv, v, "쉽게 흔들리지 않고 내 속도로 산다");
    expect(v.question).toMatchObject({ slot: "direction", mode: "confirm", lead: "방향 — 「쉽게 흔들리지 않고 내 속도로 산다」", text: "이렇게 적어 둘까요?" });
    v = await say(iv, v, "다시 말하기", "choice");
    expect(v.question).toMatchObject({ slot: "direction", mode: "propose", lead: "좋아요, 다시 들을게요." });
    expect(v.draft.direction).toBe("");
    v = await say(iv, v, "급하지 않게 내 속도로 산다");
    v = await say(iv, v, "아니 흔들려도 금방 돌아오며 산다");
    expect(v.question).toMatchObject({ mode: "confirm", lead: "방향 — 「아니 흔들려도 금방 돌아오며 산다」" });
    v = await say(iv, v, "잘 모르겠어요", "dont_know");
    expect(v.question!.slot).toBe("direction");
    expect(v.question!.mode).not.toBe("confirm");
    expect(v.draft.direction).toBe("");
  });

  it("모델이 gate 보기를 지어내도 gate 는 앱 보기, 기계 낱말(done)·칸 검사를 못 넘는 보기는 빼고 설명 = 적힐 글", async () => {
    const m = fake("m", (i) => {
      const k = i.decided?.next.key ?? i.branches?.written?.key ?? i.target.key;
      if (k === "gate") return { kind: "answer", updates: [], reply: { lead: "정리했어요.", question: "2부로 갈까요?", target: "gate", choices: [{ label: "2부로 넘어가기", description: "next" }, { label: "더 다듬기", value: "stay" }] } };
      if (i.target.key === "goals")
        return {
          kind: "answer",
          updates: [{ slot: "goals", goals: [{ text: "2027년 하프 마라톤 1번 나가기" }] }],
          reply: { lead: "하프 마라톤을 적어 두었어요.", question: "올해 더 해 보고 싶은 일은 이 가운데 있나요?", target: "goals", choices: [{ label: "살 빼기", description: "1부 모습에서" }, { label: "가족 여행", value: "2027년 가족 여행 두 번 가기" }, { label: "이제 됐어요", value: "done" }] },
        };
      return { kind: "answer", updates: [], reply: { question: "지난 2주 중 언제였어요?", target: k, choices: [{ label: "주말" }, { label: "평일" }] } };
    });
    const iv = make(m);
    let v = (await iv.start({ scope: "year" })).interview;
    v = await say(iv, v, "올해는 하프 마라톤 하나 나가보고 싶어");
    // 「하나」→「1번」은 사용자 말을 넘은 게 아니다
    expect(v.draft.yearGoals.map((g) => g.text)).toEqual(["2027년 하프 마라톤 1번 나가기"]);
    expect(v.question!.choices.map((c) => c.label)).toEqual(["가족 여행", "올해는 안 정하기", "이 정도면 돼요"]);
    expect(v.question!.choices[0]).toMatchObject({ value: "2027년 가족 여행 두 번 가기", description: "2027년 가족 여행 두 번 가기" });
    const iv2 = make(m);
    let w = (await iv2.start()).interview;
    w = await say(iv2, w, ["건강"], "choice");
    w = await visionVia(iv2, w, HEALTH);
    w = await say(iv2, w, w.question!.choices[0]!.value!, "choice");
    expect(w.question).toMatchObject({ slot: "gate", by: "fixed" });
    expect(w.question!.choices.map((c) => c.label)).toEqual(["2부 시작", "오늘은 여기까지"]);
  });

  it("보기 고르기(choice)는 지금 차례의 보기일 때만 — 「그대로 적기」「이대로 좋아요」를 다른 칸에 보내도 칸에 쓰지 않는다, 잡담은 질문으로", async () => {
    const iv = make();
    let v = (await iv.start({ scope: "life" })).interview;
    v = await say(iv, v, ["건강", "가족"], "choice");
    v = await visionVia(iv, v, HEALTH);
    expect(v.question!.slot).toBe("vision:가족");
    for (const t of ["그대로 적기", "다시 말하기", "2부 시작", "이 정도면 돼요", "이대로 좋아요"]) {
      v = await say(iv, v, t, "choice");
      expect(v.question!.mode, t).not.toBe("confirm");
      expect(v.draft.areas[1]!.vision, t).toBe("");
      if (v.question!.slot !== "vision:가족") break;
    }
    expect(JSON.stringify(v.draft)).not.toMatch(/그대로 적기|다시 말하기|2부 시작|이 정도면|이대로 좋아요/);
    const iv2 = make();
    let w = (await iv2.start({ scope: "life" })).interview;
    w = await say(iv2, w, ["건강"], "choice");
    w = await say(iv2, w, "야 너 사람이야 기계야");
    expect(w).toMatchObject({ lastKind: "question_or_meta", question: { slot: "vision:건강", mode: "reask" } });
  });
});
