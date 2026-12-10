// 계획 인터뷰 시험(O-26 턴 루프) — 가짜 모델로. 시험 자료는 모두 지어낸 것(실제 목표·이름 없음).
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

beforeEach(() => {
  clock = DEC;
  inputs = [];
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

const make = (model: InterviewerModel | null = null, turnTimeoutMs?: number) => new PlanInterview({ repo, plan, model, now: () => clock, ...(turnTimeoutMs ? { turnTimeoutMs } : {}) });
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

describe("계획 인터뷰 — 실패 회귀(2026-12-10)", () => {
  for (const [name, model] of [
    ["모델 없음(대본)", () => null],
    ["순진한 모델", naive],
  ] as const) {
    it(`${name}: 「글쎄, 잘 모르게」는 방향이, 「…버근가?」는 목표가 되지 않는다 — 확정해도`, async () => {
      const iv = make(model());
      let v = (await iv.start()).interview;
      v = await say(iv, v, ["건강"], "choice");
      v = await say(iv, v, "몸이 가볍고 아침이 개운한 사람");
      expect(v.question!.slot).toBe("direction");
      v = await say(iv, v, FAIL_DIRECTION);
      expect(v.lastKind).toBe("dont_know");
      expect(v.question).toMatchObject({ slot: "direction", mode: "reframe" });
      expect(v.draft.direction).toBe("");
      expect(v.question!.lead).toMatch(/괜찮아요/);
      // 두 번 더 모르겠다 → 가설 칩 → 보류
      v = await say(iv, v, "모르겠어요");
      expect(v.question).toMatchObject({ slot: "direction", mode: "hypotheses" });
      expect(v.question!.choices.length).toBeGreaterThanOrEqual(2);
      v = await say(iv, v, "", "skip").catch(() => say(iv, v, "나중에", "skip"));
      expect(v.draft.directionStatus).toBe("held");
      expect(v.question!.slot).toBe("gate");
      v = await say(iv, v, "2부 시작", "choice");
      expect(v.question).toMatchObject({ slot: "goals", mode: "ask" });
      v = await say(iv, v, FAIL_GOAL);
      expect(v.lastKind).toBe("question_or_meta");
      expect(v.question).toMatchObject({ slot: "goals", mode: "reask" });
      expect(v.draft.yearGoals).toEqual([]);
      if (name === "모델 없음(대본)") {
        expect(v.question!.lead).toBe("오류가 아니에요, 제가 묻는 차례였어요.");
        expect(v.question!.text).toMatch(/^지금은 2027년 안에 이루고 싶은 목표를 여쭙고 있어요\./);
      }
      v = await say(iv, v, "2027년 배드민턴 대회 2번 나가기");
      expect(v.question).toMatchObject({ slot: "goals", mode: "more" });
      v = await say(iv, v, "이 정도면 돼요", "choice");
      expect(v.question!.slot).toBe("measures");
      v = await say(iv, v, "이대로 좋아요", "choice");
      v = await say(iv, v, "나중에", "skip");
      expect(v.step).toBe("draft");
      expect(stored(v)).not.toContain(FAIL_DIRECTION);
      expect(stored(v)).not.toContain("버근가");
      const r = await iv.confirm(v.threadId);
      expect(r.life.direction).toBe("");
      expect(r.goals.map((g) => g.text)).toEqual(["2027년 배드민턴 대회 2번 나가기"]);
      // 대화 기록에는 말로 남는다(무엇이 오갔는지 보이게) — 칸에만 안 들어간다
      const user = repo.listMessages(v.threadId).filter((m) => m.role === "user");
      expect(user.find((m) => m.content === FAIL_GOAL)?.meta).toMatchObject({ interview: { kind: "question_or_meta" } });
    });
  }

  it("모델이 answer 라며 정리 문장에 「모르겠다」를 넣어도 검사가 막는다", async () => {
    const sneaky = fake("sneaky", (i) => ({ kind: "answer", updates: [{ slot: i.target.key, statement: "잘 모르겠음" }], reply: { question: "어떤가요?", target: i.target.key } }));
    const iv = make(sneaky);
    let v = (await iv.start({ scope: "life" })).interview;
    v = await say(iv, v, ["건강"], "choice");
    v = await say(iv, v, "음 뭐랄까 그냥 잘 지냈으면 하는 정도랄까");
    // 모델 정리문은 거절 → 글 그대로 다시 검사 → 그 글은 답으로 받음(모델이 망쳐도 사용자 말은 지킨다)
    expect(v.draft.areas[0]).toMatchObject({ vision: "음 뭐랄까 그냥 잘 지냈으면 하는 정도랄까", status: "set" });
  });
});

describe("계획 인터뷰 — 턴 루프", () => {
  it("모델 없이 끝까지: 영역 → 모습 → 방향 → 1부 요약 → 목표·더 → 세는 법 → 장애물 if-then → 초안 → 확정", async () => {
    plan.saveLife({ direction: "", areas: [{ name: "가족", vision: "있던 모습" }] });
    const iv = make();
    let v = (await iv.start()).interview;
    expect(v).toMatchObject({ step: "areas", phase: 1, year: 2027, question: { slot: "areas", multi: true, preset: ["가족"], by: "script" } });
    expect(v.question!.choices.map((c) => c.label)).toContain("취미·놀이");
    expect(v.question!.text).toContain("지난번엔 가족을 골랐어요");
    expect(repo.getThread(v.threadId)?.title).toBe("계획 인터뷰");
    v = await say(iv, v, ["건강", "가족"], "choice");
    expect(v.question).toMatchObject({ slot: "vision:건강", area: "건강", mode: "ask" });
    expect(v.steps.map((s) => s.key)).toEqual(["areas", "vision:건강", "vision:가족", "direction", "goals"]);
    v = await say(iv, v, "몇 년 안에 체중을 8kg 줄이고 가볍게 뛰는 몸");
    v = await say(iv, v, "화내지 않고 다정한 아빠이자 남편");
    expect(v.draft.areas.map((a) => [a.name, a.vision, a.status])).toEqual([
      ["건강", "몇 년 안에 체중을 8kg 줄이고 가볍게 뛰는 몸", "set"],
      ["가족", "화내지 않고 다정한 아빠이자 남편", "set"],
    ]);
    // 방향에 숫자 → 칸에 쓰지 않고 장면으로 되묻기
    v = await say(iv, v, "3년 안에 모두 이루기");
    expect(v.question).toMatchObject({ slot: "direction", mode: "scene" });
    v = await say(iv, v, "몸과 가족을 먼저 챙기며 여유 있게 산다");
    expect(v.question).toMatchObject({ slot: "gate", mode: "gate", summary: ["영역: 건강, 가족", "· 건강 — 몇 년 안에 체중을 8kg 줄이고 가볍게 뛰는 몸", "· 가족 — 화내지 않고 다정한 아빠이자 남편", "방향: 몸과 가족을 먼저 챙기며 여유 있게 산다"] });
    expect(v.question!.choices.map((c) => c.label)).toEqual(["2부 시작", "오늘은 여기까지"]);
    v = await say(iv, v, "2부 시작", "choice");
    expect(v).toMatchObject({ phase: 2, step: "goals" });
    v = await say(iv, v, "2027년 운동 100번\n2027년 책 12권 읽기");
    expect(v.question).toMatchObject({ slot: "goals", mode: "more" });
    expect(v.question!.choices.at(-1)).toMatchObject({ label: "이 정도면 돼요" });
    v = await say(iv, v, "없어요");
    expect(v.question).toMatchObject({ slot: "measures", goals: [{ text: "2027년 운동 100번" }, { text: "2027년 책 12권 읽기" }] });
    expect(v.question!.goals![0]!.explain).toMatch(/100/);
    v = await say(iv, v, "네");
    const g1 = v.draft.yearGoals[0]!.id;
    expect(v.question).toMatchObject({ slot: `obstacle:${g1}`, step: "obstacles", mode: "ask" });
    // 상황만 → 행동을 묻는다(plan)
    v = await say(iv, v, "야근이 이어질 때");
    expect(v.question).toMatchObject({ slot: `obstacle:${g1}`, mode: "plan" });
    v = await say(iv, v, "점심에 20분 걷는다");
    expect(v.draft.yearGoals[0]!.obstacle).toEqual({ if: "야근이 이어질 때", then: "점심에 20분 걷는다" });
    v = await say(iv, v, "주말에 약속이 생기면 평일 밤에 30쪽 읽는다");
    expect(v.step).toBe("draft");
    expect(v.question).toBeNull();
    expect(v.draft.yearGoals[1]!.obstacle).toEqual({ if: "주말에 약속이 생기면", then: "평일 밤에 30쪽 읽는다" });
    expect(v.progress).toEqual({ done: 8, total: 8 });
    // 확정 전에는 아무것도 쓰지 않음
    expect(goalRows()).toBe(0);
    const r = await iv.confirm(v.threadId);
    expect(r.life).toMatchObject({ direction: "몸과 가족을 먼저 챙기며 여유 있게 산다", areas: [{ name: "건강" }, { name: "가족", vision: "화내지 않고 다정한 아빠이자 남편" }] });
    expect(r.goals.map((g) => [g.text, g.measure.source])).toEqual([
      ["2027년 운동 100번", "workout"],
      ["2027년 책 12권 읽기", "reading"],
    ]);
    expect(JSON.parse(repo.getKv(obstacleKey(r.goals[0]!.id))!)).toMatchObject({ if: "야근이 이어질 때", then: "점심에 20분 걷는다" });
    await expect(iv.confirm(v.threadId)).rejects.toThrow(InterviewError);
    await expect(iv.answer(v.threadId, { answer: "x" })).rejects.toThrow(InterviewError);
    expect(iv.latest()).toBeNull();
  });

  it("깊이 예산: 모르겠어요 → 형식 바꾸기 → 가설 칩(앞 답에서) → 보류, 짧은 답·되풀이는 바로 칩·보류", async () => {
    const iv = make();
    let v = (await iv.start({ scope: "life" })).interview;
    v = await say(iv, v, ["건강", "돈", "마음"], "choice");
    v = await say(iv, v, "잘 모르겠어요", "dont_know");
    expect(v.question).toMatchObject({ slot: "vision:건강", mode: "reframe" });
    expect(v.question!.text).not.toMatch(/왜/);
    v = await say(iv, v, "글쎄");
    expect(v.question).toMatchObject({ slot: "vision:건강", mode: "hypotheses" });
    expect(v.question!.choices.length).toBeGreaterThanOrEqual(2);
    v = await say(iv, v, "모르겠다");
    expect(v.question).toMatchObject({ slot: "vision:돈", mode: "ask" });
    expect(v.draft.held).toEqual([{ key: "vision:건강", label: "건강의 모습" }]);
    // 짧은 답 → 바로 가설 칩, 같은 말 되풀이 → 보류
    v = await say(iv, v, "음");
    expect(v.question).toMatchObject({ slot: "vision:돈", mode: "hypotheses" });
    v = await say(iv, v, "음");
    expect(v.question!.slot).toBe("vision:마음");
    // 가설 칩 고르기는 답
    v = await say(iv, v, "모르겠어", "dont_know");
    v = await say(iv, v, "음..");
    expect(v.question, JSON.stringify(v.steps)).toMatchObject({ slot: "vision:마음", mode: "hypotheses" });
    const pick = v.question!.choices[0]!;
    v = await say(iv, v, pick.value ?? pick.label, "choice");
    expect(v.draft.areas.find((a) => a.name === "마음")).toMatchObject({ vision: pick.value ?? pick.label, status: "set" });
    expect(v.question!.slot).toBe("direction");
    // 방향 가설 칩은 앞 답(마음)에서
    v = await say(iv, v, "몰라", "dont_know");
    v = await say(iv, v, "몰라");
    expect(v.question!.choices.map((c) => c.label)).toContain("마음을 중심에");
  });

  it("질문/메타는 칸을 그대로 두고 다시 묻는다(되묻기로 세지 않음), 세 번이면 넘어간다", async () => {
    const iv = make();
    let v = (await iv.start({ scope: "year" })).interview;
    expect(v.question).toMatchObject({ slot: "goals", step: "goals" });
    for (const t of ["무슨 뜻이에요?", "이거 버그야?"]) {
      v = await say(iv, v, t);
      expect(v.question).toMatchObject({ slot: "goals", mode: "reask" });
      expect(v.question!.text.match(/\?/g)).toHaveLength(1);
    }
    v = await say(iv, v, "질문이 이상한데");
    expect(v.step).toBe("draft");
    expect(v.draft.held.map((h) => h.key)).toEqual(["goals"]);
  });

  it("한 메시지 규칙: 질문 둘·「왜」·충고는 쓰지 않고 write 로 다시, 그래도 어기면 대본", async () => {
    let writes = 0;
    const chatty = fake("chatty", (i) => {
      if (i.task === "write") {
        writes++;
        return { kind: i.decided!.kind, updates: [], reply: { lead: "운동을 자주 하시는군요.", question: "왜 그렇게 하나요?", target: i.decided!.next.key } };
      }
      return {
        kind: "answer",
        updates: [{ slot: "goals", goals: [{ text: "2027년 운동 100번" }] }],
        reply: { lead: "매일 운동해 보세요.", question: "더 있나요? 언제 하나요?", target: "goals" },
      };
    });
    const iv = make(chatty);
    let v = (await iv.start({ scope: "year" })).interview;
    v = await say(iv, v, "운동 많이 하기, 2027년 운동 100번");
    expect(writes).toBe(1);
    expect(v.question).toMatchObject({ slot: "goals", mode: "more", by: "script" });
    expect(v.draft.yearGoals.map((g) => g.text)).toEqual(["2027년 운동 100번"]);
    // 규칙을 지키는 모델이면 그 말을 그대로
    const good = fake("good", (i) => ({
      kind: "answer",
      updates: [{ slot: "goals", goals: [{ text: "2027년 책 12권 읽기", quote: i.user }] }],
      reply: { lead: "읽는 시간을 되찾고 싶으시군요.", question: "올해 목표로 더 넣고 싶은 게 있나요?", target: "goals", choices: [{ label: "이 정도면 돼요" }] },
    }));
    iv.setModel(good);
    v = await say(iv, v, "책 좀 읽고 싶어 한 달에 한 권");
    expect(v.question).toMatchObject({ by: "model", lead: "읽는 시간을 되찾고 싶으시군요.", text: "올해 목표로 더 넣고 싶은 게 있나요?" });
    expect(v.draft.yearGoals[1]).toMatchObject({ text: "2027년 책 12권 읽기", quote: "책 좀 읽고 싶어 한 달에 한 권" });
  });

  it("모델에 주는 맥락: 지난 계획·대화·칸·종류별 다음 차례, 고치기(correction)는 앞 칸을 바꾼다", async () => {
    plan.saveLife({ direction: "예전 방향 문장", areas: [{ name: "건강", vision: "예전 모습" }] });
    await plan.create({ text: "이미 있는 목표", level: "year", date: "2027-02-01" });
    const m = fake("ctx", (i) => {
      if (i.target.key === "vision:일" && /아까/.test(i.user))
        return { kind: "correction", updates: [{ slot: "vision:건강", statement: "다치지 않고 오래 뛰는 몸", quote: i.user }], reply: { lead: "건강의 모습을 고쳐 두었어요.", question: "그럼 일에서는 어떤 모습이면 좋을까요?", target: "vision:일" } };
      if (i.target.key.startsWith("vision:")) return { kind: "answer", updates: [{ slot: i.target.key, statement: i.user }], reply: { question: "다음 모습은 어떤가요?", target: i.branches!.written!.key } };
      return { kind: "answer", updates: [], reply: { question: "어떤가요?", target: i.target.key } };
    });
    const iv = make(m);
    let v = (await iv.start()).interview;
    v = await say(iv, v, ["건강", "일"], "choice");
    v = await say(iv, v, "가볍게 뛰는 몸");
    const last = inputs.at(-1)!;
    expect(last.saved).toEqual({ direction: "예전 방향 문장", areas: [{ name: "건강", vision: "예전 모습" }], yearGoals: ["이미 있는 목표"] });
    expect(last.history.map((h) => h.role)).toContain("assistant");
    expect(last.branches).toMatchObject({ written: { key: "vision:일", mode: "ask" }, dont_know: { key: "vision:건강", mode: "reframe" }, question_or_meta: { mode: "reask" } });
    expect(v.question).toMatchObject({ slot: "vision:일", by: "model" });
    v = await say(iv, v, "아까 건강은 다치지 않고 오래 뛰는 몸으로 바꿔 줘");
    expect(v.lastKind).toBe("correction");
    expect(v.draft.areas[0]!.vision).toBe("다치지 않고 오래 뛰는 몸");
    expect(v.question).toMatchObject({ slot: "vision:일", by: "model", lead: "건강의 모습을 고쳐 두었어요." });
  });

  it("다시 열기: 새 인스턴스에서 이어 가기(3줄 요약), 보류한 칸부터, 1부 끝에서 쉬기", async () => {
    const iv = make();
    let v = (await iv.start()).interview;
    v = await say(iv, v, ["건강"], "choice");
    v = await say(iv, v, "나중에", "skip");
    v = await say(iv, v, "내 일을 내가 고르며 산다");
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
    // 보류한 칸부터
    v = await again.resume(v.threadId, { from: "held" });
    expect(v).toMatchObject({ paused: false, question: { slot: "vision:건강", mode: "ask" } });
    v = await say(again, v, "아프지 않고 오래 움직이는 몸");
    expect(v.question!.slot).toBe("gate");
    v = await again.resume(v.threadId, { from: "here" });
    expect(v.question!.slot).toBe("gate");
    await expect(again.resume(v.threadId, { from: "held" })).rejects.toThrow(InterviewError);
    await expect(again.resume(v.threadId, { from: "x" })).rejects.toThrow(PlanError);
    // 지난 질문 id 로 답하면 막음
    await expect(again.answer(v.threadId, { answer: "x", questionId: "areas#0" })).rejects.toThrow(InterviewError);
  });

  it("초안 고치기(그대로·고치기·빼기) → 확정: 보류한 방향은 저장된 방향을 지킨다, 6개 목표는 overCap", async () => {
    plan.saveLife({ direction: "지켜야 할 방향", areas: [] });
    const iv = make();
    let v = (await iv.start()).interview;
    v = await say(iv, v, ["건강"], "choice");
    v = await say(iv, v, "가벼운 몸");
    v = await say(iv, v, "나중에", "skip");
    v = await say(iv, v, "2부 시작", "choice");
    v = await say(iv, v, ["2027년 운동 100번", "책 24권", "일기 100편", "마음 편히 지내기", "가족 여행 두 번", "새 언어 배우기"].join("\n"));
    expect(v.question!.slot).toBe("measures"); // 다섯을 넘으면 「더?」를 묻지 않는다
    v = await say(iv, v, "이대로 좋아요", "choice");
    for (let i = 0; i < 3; i++) v = await say(iv, v, "나중에", "skip");
    expect(v.step).toBe("draft");
    expect(v.draft.overCap).toBe(true);
    expect(v.draft.yearGoals.map((g) => g.overCap)).toEqual([false, false, false, false, false, true]);
    expect(v.draft.held.map((h) => h.key)).toEqual(["direction", ...v.draft.yearGoals.slice(0, 3).map((g) => `obstacle:${g.id}`)]);
    await expect(iv.editDraft(v.threadId, { areas: [{ name: "건강", vision: "x", target: 70 }] })).rejects.toThrow(PlanError);
    const kept = v.draft.yearGoals.slice(0, 4);
    v = await iv.editDraft(v.threadId, {
      areas: [{ name: "건강", vision: "고친 모습" }],
      yearGoals: kept.map((g, i) => (i === 1 ? { text: "2027년 책 30권" } : { text: g.text, measure: g.measure, obstacle: i === 0 ? { if: "비 오면", then: "실내 자전거" } : null })),
    });
    expect(v.draft.overCap).toBe(false);
    expect(v.draft.yearGoals[0]!.id).toBe(kept[0]!.id);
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
    v = await say(a, v, "가벼운 몸");
    expect(v.question).toMatchObject({ slot: "direction", by: "script" });
    let release: (x: unknown) => void = () => {};
    const slow = fake("slow", () => new Promise((res) => (release = res)));
    const b = make(slow, 30);
    let w = (await b.start({ scope: "life" })).interview;
    w = await say(b, w, ["건강"], "choice");
    const p = say(b, w, "가벼운 몸");
    await expect(b.answer(w.threadId, { answer: "또" })).rejects.toMatchObject({ code: "busy" });
    w = await p;
    expect(w.question).toMatchObject({ slot: "direction", by: "script" });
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
    expect(v.question!.lead).toBe("이미 1개의 2027년 목표가 있어요.");
    v = await say(iv, v, "1. 2027년 운동 100번\n2. 마음 편히 지내기");
    v = await say(iv, v, "이 정도면 돼요", "choice");
    v = await say(iv, v, "네");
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
