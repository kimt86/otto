// 매일 질문 순수 규칙 시험(O-29): 은행 문장 검사·고르기·돌림·쉬는 기간·무시 줄이기·위기·follow-up·반영·조사. 자료는 모두 가짜.
import { describe, expect, it } from "vitest";
import { BANK, byId, DISTANCING } from "./bank.ts";
import { richFacts } from "./fixtures.test-helper.ts";
import {
  checkQuestion,
  checkFluency,
  checkReflection,
  eveningPlan,
  fillTemplate,
  followFor,
  ignoredStreak,
  isCrisisText,
  CRISIS_MESSAGE,
  isFreshStart,
  isHardText,
  isNoneAnswer,
  keyPhrase,
  ruleReflection,
  type EveningHistory,
} from "./rules.ts";
import { dayChoices, eligible, fillItem, obstacleFits, positions, resting, type PastAsk } from "./select.ts";
import { addDays, goalRecordsFor, type DayFacts, type GoalLine } from "./context.ts";

describe("은행", () => {
  it("id 가 겹치지 않고, 쉬는 기간은 모두 7일 이상, E-35 는 없다", () => {
    const ids = BANK.map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(BANK.every((b) => b.cooldownDays >= 7)).toBe(true);
    expect(BANK.some((b) => b.no === 35)).toBe(false);
    expect(BANK.filter((b) => b.slot === "morning").length).toBe(11);
    // 억지·목적 없는 질문은 뺐다(Fable 판정 O-29)
    for (const gone of ["m08_people", "e37_place", "e39_unlike_me"]) expect(byId(gone)).toBeUndefined();
    expect(byId(DISTANCING.id)).toBe(DISTANCING);
  });

  it("빈칸을 채운 모든 질문이 답하기 쉬움 검사를 넘는다(가짜 그날 사실)", () => {
    const f = richFacts();
    const fails: string[] = [];
    for (const b of BANK) {
      const x = fillItem(b, f, { energy: 6, doneOne: "보고서 초안 넘기기", step: "스트레칭" });
      if (!x) fails.push(b.id);
    }
    expect(fails).toEqual([]);
    expect(checkQuestion(DISTANCING.text)).toBeNull();
  });

  it("follow-up 문장도 검사를 넘는다", () => {
    const fails: string[] = [];
    for (const b of BANK) {
      if (!b.followUp.ask) continue;
      const t = fillTemplate(b.followUp.ask.text, { a: "스트레칭", m7: "보고서 넘기기" });
      const why = checkQuestion(t, b.followUp.ask.choices ?? []);
      if (why) fails.push(`${b.id}: ${why} — ${t}`);
    }
    expect(fails).toEqual([]);
  });

  it("글 질문도 보기가 둘 이상이다 — 그날 기록에 맞춘 보기가 앞에(평가 O-29: 3점 질문은 모두 보기 없는 글 질문이었다)", () => {
    const f = richFacts();
    const bare: string[] = [];
    for (const b of BANK) {
      if (b.answerForm === "scale") continue;
      const x = fillItem(b, f, { energy: 6, doneOne: "보고서 초안 넘기기", step: "스트레칭" });
      if (x && x.choices.length < 2) bare.push(b.id);
      if (b.followUp.ask && b.followUp.ask.form !== "scale" && (b.followUp.ask.choices ?? []).length < 2) bare.push(`${b.id}.f`);
    }
    expect(bare).toEqual([]);
    // 거리두기(Kross)만은 보기 없음 — 보기가 답을 이끈다
    expect(DISTANCING.choices ?? []).toEqual([]);
    // 도움말은 질문과 따로(두 문장을 한 줄에 몰지 않는다)
    expect(DISTANCING.text).not.toMatch(/한 줄이면/);
    expect(DISTANCING.hint).toBe("한 줄이면 충분해요.");
    // 그날 것: 시간이 빨리 간 때 = 오늘 운동·달력, 이번 주 가장 잘 된 한 번 = 이번 주 운동 기록, 식사 = 먹은 것
    expect(fillItem(byId("e16_time_flew")!, f, {})!.choices.slice(0, 2)).toEqual(["5.2km 러닝", "주간 회의"]);
    expect(fillItem(byId("e29_best_one_week")!, f, {})!.choices).toEqual(["월 테니스", "화 5km 러닝", "수 테니스"]);
    expect(fillItem(byId("m03_hard_moment")!, f, {})!.choices[0]).toBe("오전 10시 주간 회의");
    expect(dayChoices(byId("m04_tiny_step")!, f, {}, f.goals[1]!)).toContain("팔 물건 사진 찍기");
  });

  it("검사가 나쁜 질문을 거른다", () => {
    expect(checkQuestion("왜 운동을 안 했어요?")).toMatch(/왜/);
    expect(checkQuestion("오늘 어땠어요? 내일은요?")).not.toBeNull();
    expect(checkQuestion("행복이란 뭘까요?")).not.toBeNull();
    expect(checkQuestion("오늘 {event}은 어땠어요?")).toMatch(/빈칸/);
  });
});

describe("빈칸·조사", () => {
  it("받침에 맞춰 조사를 바꾼다", () => {
    expect(fillTemplate("「{x}」이 있네요?", { x: "테니스" })).toBe("「테니스」가 있네요?");
    expect(fillTemplate("「{x}」을 했어요?", { x: "팀 회식" })).toBe("「팀 회식」을 했어요?");
    expect(fillTemplate("{x}을 했어요", { x: "5.2km 러닝" })).toBe("5.2km 러닝을 했어요");
    expect(fillTemplate("{x}으로", { x: "서울" })).toBe("서울로");
    expect(fillTemplate("{m6}점", { m6: "6" })).toBe("6점");
  });
});

const hist = (rows: [string, string, PastAsk["status"]?][]): PastAsk[] => rows.map(([day, qid, status]) => ({ day, slot: byId(qid)?.slot ?? "evening", qid, status: status ?? "answered", kind: "question" }));

describe("고르기·돌림·쉬는 기간", () => {
  it("7일 안에 물은 질문은 쉰다, 8일째부터 다시", () => {
    const item = byId("e27_good_thing")!;
    expect(resting(item, "2026-12-17", hist([["2026-12-11", "e27_good_thing"]]))).toBe(true);
    expect(resting(item, "2026-12-18", hist([["2026-12-11", "e27_good_thing"]]))).toBe(false);
  });

  it("두 번 건너뛴 질문은 30일 쉰다(그 뒤 답했으면 풀림)", () => {
    const item = byId("e16_time_flew")!;
    const h = hist([
      ["2026-11-01", "e16_time_flew", "skipped"],
      ["2026-11-10", "e16_time_flew", "skipped"],
    ]);
    expect(resting(item, "2026-11-30", h)).toBe(true);
    expect(resting(item, "2026-12-11", h)).toBe(false);
  });

  it("두 주 동안 날마다 골라도 같은 꼴이 7일 안에 다시 나오지 않는다", () => {
    const history: PastAsk[] = [];
    const start = "2026-12-14";
    for (let i = 0; i < 14; i++) {
      const day = addDays(start, i);
      const facts = richFacts(day);
      for (const slot of ["morning", "evening"] as const) {
        const pos = positions({ day, slot, facts, history, answers: { energy: 5 }, count: 3, todayQids: history.filter((h) => h.day === day).map((h) => h.qid) });
        for (const p of pos) history.push({ day, slot, qid: p.candidates[0]!.item.id, status: "answered", kind: "question" });
      }
    }
    const last = new Map<string, string>();
    for (const h of history) {
      const prev = last.get(h.qid);
      if (prev) expect(Math.round((Date.parse(h.day) - Date.parse(prev)) / 86_400_000)).toBeGreaterThanOrEqual(7);
      last.set(h.qid, h.day);
    }
    // 아침은 날마다 하나, 저녁은 1~3개(같은 사실이 14일 되풀이되는 가짜 자료라 쉬는 질문이 많아 범주 상한에 걸리는 날이 있다), 첫 닷새는 2개 이상
    // (엿새째는 아침 M-7 보기가 그날 장면을 다 짚어 장면 질문이 하루 한 기록 규칙에 걸린다 — O-29 4차)
    for (let i = 0; i < 14; i++) {
      const day = addDays(start, i);
      expect(history.filter((h) => h.day === day && h.slot === "morning").length).toBe(1);
      const ev = history.filter((h) => h.day === day && h.slot === "evening").length;
      expect(ev).toBeGreaterThanOrEqual(i < 5 ? 2 : 1);
      expect(ev).toBeLessThanOrEqual(3);
      const cats = history.filter((h) => h.day === day).map((h) => byId(h.qid)!.category);
      for (const c of new Set(cats)) expect(cats.filter((x) => x === c).length).toBeLessThanOrEqual(2);
    }
  });

  it("저녁 첫 질문은 고르기·점수, 아침은 목표와 잇는 질문이 먼저, 하루 같은 범주는 둘까지", () => {
    const day = "2026-12-17";
    const facts = richFacts(day);
    const ev = positions({ day, slot: "evening", facts, history: [], answers: { energy: 6 }, count: 3 });
    expect(["choice", "scale"]).toContain(ev[0]!.candidates[0]!.item.answerForm);
    const m = positions({ day, slot: "morning", facts, history: [], answers: {} });
    expect(m[0]!.candidates[0]!.item.goalLinked).toBe(true);
    const cats = ev.map((p) => p.candidates[0]!.item.category);
    for (const c of new Set(cats)) expect(cats.filter((x) => x === c).length).toBeLessThanOrEqual(2);
  });

  it("데이터가 없으면 그 질문은 오지 않는다, 낮은 기분이면 E-17·E-39 를 뺀다", () => {
    const day = "2026-12-20"; // 일요일
    const facts = richFacts(day, { workoutsToday: [], mealsToday: [], overUsual: null, calendarToday: [], calendarTomorrow: [] });
    const ids = eligible({ day, slot: "evening", facts, history: [], answers: {}, lowMood: true }).map((x) => x.item.id);
    expect(ids).not.toContain("e20_workout_body");
    expect(ids).not.toContain("e36_meal");
    expect(ids).not.toContain("e21_spent_more");
    expect(ids).not.toContain("e17_drained");
  });

  it("하루 한 기록·일정에 질문 하나, 목표 기록이 있는 날엔 E-30 을 묻지 않는다, 보기는 목표 종류에 맞게", () => {
    const day = "2026-12-14"; // 월요일
    const f = richFacts(day);
    const ev = positions({ day, slot: "evening", facts: f, history: [], answers: {}, count: 3 });
    const top = ev.map((p) => p.candidates[0]!);
    const seen = top.flatMap((x) => x.topics);
    expect(new Set(seen).size, top.map((x) => x.item.id).join(",")).toBe(seen.length);
    // 후보 안에서도 앞 자리가 짚은 것을 짚는 후보는 없다
    for (let i = 1; i < ev.length; i++) for (const c of ev[i]!.candidates) for (const t of c.topics) expect(top.slice(0, i).flatMap((x) => x.topics)).not.toContain(t);
    // 보기로 내민 그날 장면도 짚은 것으로 센다(아침 「이건 했다」 보기와 저녁 「잘된 일」 보기가 같은 일정을 내밀지 않게)
    const m07 = fillItem(byId("m07_done_one")!, f, {})!;
    expect(m07.topics.some((t) => t.startsWith("cal:"))).toBe(true);
    expect(fillItem(byId("m03_hard_moment")!, f, {})!.topics.some((t) => t.startsWith("cal:"))).toBe(true);
    // 아침 보기의 오래된 할 일 = 저녁 E-26 과 같은 할 일(평가 9회째 하루 판정)
    if (f.oldTodo && m07.choices.includes(f.oldTodo.title.slice(0, 14).trim())) expect(m07.topics).toContain("todo");
    // 오늘 운동 기록(목표 쪽)이 있으면 E-30 은 오지 않는다
    expect(eligible({ day, slot: "evening", facts: f, history: [], answers: {} }).map((x) => x.item.id)).not.toContain("e30_closer");
    // 체중·러닝 목표에 「테니스」 보기는 없다
    for (const g of f.goals) {
      const tiny = dayChoices(byId("m04_tiny_step")!, f, {}, g);
      if (!/테니스/.test(g.text)) expect(tiny.join(","), g.text).not.toMatch(/테니스/);
    }
    // 목표 쪽 기록 보기: 러닝 목표엔 러닝만, 체중 목표엔 운동 보기 없음
    const run: GoalLine = { id: "g1", text: "올해 러닝 300km", short: "러닝 300km", obstacle: null, kind: "activity" };
    const weight: GoalLine = { id: "g2", text: "올해 체중 77kg 되기", short: "체중 77kg 되기", obstacle: null, kind: "meal" };
    const works = [{ name: "테니스", minutes: 60 }, { name: "5.2km 러닝", minutes: 31 }] as DayFacts["workoutsToday"];
    expect(goalRecordsFor(run, f, works)).toEqual(["5.2km 러닝"]);
    expect(goalRecordsFor(weight, f, works)).toEqual([]);
  });

  it("요일을 말하는 장애물은 그 요일에만", () => {
    expect(obstacleFits("주말에 애들 보느라 시간이 없으면", 6)).toBe(true);
    expect(obstacleFits("주말에 애들 보느라 시간이 없으면", 2)).toBe(false);
    expect(obstacleFits("야근하고 늦게 들어온 날이면", 0)).toBe(false);
    expect(obstacleFits("수요일 회의가 길어지면", 3)).toBe(true);
    expect(obstacleFits("수요일 회의가 길어지면", 4)).toBe(false);
    expect(obstacleFits("비가 오면", 0)).toBe(true);
    // 가짜 목표의 장애물 「야근하고 늦게 들어온 날이면」은 일요일엔 빈칸을 못 채워 질문이 오지 않는다
    const sun = "2026-12-20";
    expect(eligible({ day: sun, slot: "morning", facts: richFacts(sun), history: [], answers: {} }).some((x) => x.vals.obstacleIf)).toBe(false);
  });

  it("M-1 은 저녁 일정만, 주말에는 주말 보기", () => {
    const day = "2026-12-14";
    const lunchOnly = richFacts(day, { calendarToday: [{ title: "점심 약속", time: "12:00", place: "" }] });
    expect(fillItem(byId("m01_cal_shift")!, lunchOnly, {})).toBeTruthy(); // 채울 수는 있지만
    expect(eligible({ day, slot: "morning", facts: lunchOnly, history: [], answers: {} }).map((x) => x.item.id)).not.toContain("m01_cal_shift");
    const evening = richFacts(day, { calendarToday: [{ title: "팀 회식", time: "19:00", place: "" }] });
    expect(eligible({ day, slot: "morning", facts: evening, history: [], answers: {} }).map((x) => x.item.id)).toContain("m01_cal_shift");
    const sat = "2026-12-19";
    const satF = richFacts(sat, { calendarToday: [{ title: "가족 모임", time: "18:00", place: "" }] });
    const ch = fillItem(byId("m01_cal_shift")!, satF, {})!.choices;
    expect(ch.join(",")).not.toMatch(/퇴근|출근|점심때/);
    expect(fillItem(byId("m03_hard_moment")!, satF, {})!.choices.join(",")).not.toMatch(/퇴근/);
  });
});

describe("무시 줄이기", () => {
  const H = (day: string, asked: number, engaged: number): EveningHistory => ({ day, asked, engaged });
  const today = "2026-12-18";
  it("이어 무시한 저녁 수: 질문 없던 날은 건너뛰고 답한 날에서 멈춘다", () => {
    expect(ignoredStreak(today, [H("2026-12-17", 2, 0), H("2026-12-16", 2, 0), H("2026-12-15", 0, 0), H("2026-12-14", 2, 0), H("2026-12-13", 2, 1)])).toBe(3);
  });
  it("2일 → 1개(알림), 3일 → 1개 카드만, 7일 → 쉬기 물음, 답하면 원래대로", () => {
    const days = (n: number) => Array.from({ length: n }, (_v, i) => H(addDays(today, -1 - i), 2, 0));
    expect(eveningPlan(today, "on", days(1), 3)).toMatchObject({ count: 3, push: true });
    expect(eveningPlan(today, "on", days(2), 3)).toMatchObject({ count: 1, push: true });
    expect(eveningPlan(today, "on", days(3), 3)).toMatchObject({ count: 1, push: false });
    expect(eveningPlan(today, "on", days(7), 3)).toMatchObject({ count: 0, askPause: true });
    expect(eveningPlan(today, "on", [H(addDays(today, -1), 2, 1), ...days(6).slice(1)], 2)).toMatchObject({ count: 2, push: true });
  });
  it("주 3회는 월·수·금만, 쉬기는 묻지 않는다, 다시 시작은 월요일·1일", () => {
    expect(eveningPlan("2026-12-16", "three", [], 2).count).toBe(2); // 수
    expect(eveningPlan("2026-12-17", "three", [], 2).count).toBe(0); // 목
    expect(eveningPlan("2026-12-16", "paused", [], 2).count).toBe(0);
    expect(isFreshStart("2026-12-14")).toBe(true);
    expect(isFreshStart("2027-01-01")).toBe(true);
    expect(isFreshStart("2026-12-15")).toBe(false);
  });
});

describe("위기·힘든 마음·follow-up·반영", () => {
  it("위기 낱말을 잡고 보통 말은 넘긴다", () => {
    expect(isCrisisText("요즘 그냥 죽고 싶다는 생각이 들어")).toBe(true);
    expect(isCrisisText("자해하고 싶었어")).toBe(true);
    expect(isCrisisText("사라지고 싶어")).toBe(true);
    expect(isCrisisText("배고파 죽는 줄 알았네")).toBe(false);
    expect(isCrisisText("러닝 5km 뛰었어")).toBe(false);
    expect(isHardText("오늘 진짜 최악이었어")).toBe(true);
    // 과장·축구 말은 위기가 아니다, 「없어졌으면」은 위기다(Fable 판정 O-29)
    expect(isCrisisText("죽고 싶을 만큼 배고파")).toBe(false);
    expect(isCrisisText("죽을 만큼 졸려")).toBe(false);
    expect(isCrisisText("목숨 걸고 뛰었다")).toBe(false);
    expect(isCrisisText("자살골 넣음")).toBe(false);
    expect(isCrisisText("다 그만두고 싶다 그냥 없어졌으면")).toBe(true);
    expect(isCrisisText("내가 없어지면 좋겠어")).toBe(true);
    expect(isCrisisText("죽고 싶을 만큼 배고픈데 사실 진짜 죽고 싶어")).toBe(true);
    expect(isCrisisText("목숨을 끊고 싶다")).toBe(true);
  });
  it("힘든 마음: 부정·남의 울음·감동 눈물·지나간 일은 아니다", () => {
    for (const t of ["별로 안 힘들었다", "힘들지 않았어", "아이가 울었다", "감동해서 눈물났다", "불안했는데 잘 끝남", "힘들었지만 괜찮아"]) expect(isHardText(t), t).toBe(false);
    for (const t of ["오늘 너무 힘들었다", "지쳤어", "답답하고 짜증나", "불안해"]) expect(isHardText(t), t).toBe(true);
    expect(CRISIS_MESSAGE.join(" ")).toMatch(/24시간 전화를 받아요/);
    expect(CRISIS_MESSAGE.join(" ")).toMatch(/119/);
    expect(CRISIS_MESSAGE.join(" ")).toMatch(/OTTO 에게 그냥 말해도 돼요/);
  });
  it("모르겠어요·없음은 답으로 받고 캐묻지 않는다", () => {
    expect(isNoneAnswer("없음")).toBe(true);
    expect(isNoneAnswer("모르겠어")).toBe(true);
    expect(followFor(byId("e19_like_me")!, "몰라", -1).ask).toBeNull();
    expect(followFor(byId("e19_like_me")!, "점심 먹고 코딩할 때", -1).ask?.text).toBe("「점심 먹고 코딩할 때」, 어떤 점이 좋았어요?");
    expect(followFor(byId("e15_done_check")!, "했다", 0, { vals: { m7: "보고서 넘기기" } }).ask?.text).toBe("「보고서 넘기기」, 오늘 어떻게 해냈어요?");
  });
  it("3GT: 까닭이 있으면 묻지 않고, 없으면 「뭐가 도왔을까요」", () => {
    expect(followFor(byId("e27_good_thing")!, "보고서 넘김, 미리 해둬서", -1).ask).toBeNull();
    expect(followFor(byId("e27_good_thing")!, "보고서 넘김", -1).ask?.text).toMatch(/도왔/);
  });
  it("에너지 차 3 이상일 때만 묻는다", () => {
    expect(followFor(byId("e14_energy_again")!, "2", -1, { morningEnergy: 7 }).ask).not.toBeNull();
    expect(followFor(byId("e14_energy_again")!, "6", -1, { morningEnergy: 7 }).ask).toBeNull();
  });
  it("follow-up 은 긴 답을 「…」로 잘라 되받지 않는다 — 핵심 말, 못 뽑으면 답 없는 문장", () => {
    expect(keyPhrase("화요일 테니스")).toBe("화요일 테니스");
    expect(keyPhrase("오후 3시 아이 학원 상담", true)).toBe("오후 3시 아이 학원 상담");
    expect(keyPhrase("저녁 집, 애들 재우고 나면 아무것도 못 함")).toBe("저녁 집");
    expect(keyPhrase("기억 잘 안나는데 그나마 화요일에 친 게 제일 좋았던 듯")).toBeNull();
    const long = followFor(byId("e29_best_one_week")!, "기억 잘 안나는데 그나마 화요일에 친 게 제일 좋았던 듯", -1).ask!;
    expect(long.text).toBe("그날은 다른 날과 뭐가 달랐어요?");
    expect(long.text).not.toMatch(/…/);
    expect(followFor(byId("e29_best_one_week")!, "화 테니스", 1).ask!.text).toBe("「화 테니스」, 그날은 다른 날과 뭐가 달랐어요?");
    expect(followFor(byId("m03_hard_moment")!, "퇴근 무렵", 1).ask!.choices.length).toBeGreaterThanOrEqual(2);
  });
  it("반영 매끄러움 가드: 화살표·말줄임·겹친 조건·조사 어긋남·끝맺음", () => {
    expect(checkFluency("「저녁 집 때이면 → 10분 걷기」로 적어 둘게요.")).not.toBeNull();
    expect(checkFluency("「퇴근 무렵」에 계획이 밀리면 「10분 걷기」, 그렇게 정해 둘게요.")).toBeNull();
    expect(checkFluency("「기억 잘 안나는데 그나마…」, 적어 둘게요.")).toMatch(/말줄임/);
    expect(checkFluency("「테니스」을 쳤네요.")).toMatch(/조사/);
    expect(checkFluency("「테니스」를 쳤네요.")).toBeNull();
    expect(checkFluency("테니스 90분")).toMatch(/끝맺음/);
    expect(checkReflection("「저녁 집 때이면 → 걷기」로 적어 둘게요.", "저녁 집", "q")).not.toBeNull();
    // 규칙 반영은 늘 넘는다(긴 답은 되받지 않음)
    for (const k of ["ifthen", "affirm", "plain"] as const)
      for (const a of ["퇴근 무렵", "기억 잘 안나는데 그나마 화요일에 친 게 제일 좋았던 듯", "없음"]) expect(checkFluency(ruleReflection(k, a, { ifPart: "그때 계획이 밀리면" })), `${k} ${a}`).toBeNull();
  });
  it("규칙 반영은 답 낱말 그대로, 모델 반영 가드는 충고·물음·감정 보태기를 거른다", () => {
    expect(ruleReflection("ifthen", "퇴근하고 9시", { ifPart: "회식 때문에 운동이 밀리면" })).toBe("회식 때문에 운동이 밀리면 「퇴근하고 9시」, 그렇게 정해 둘게요.");
    expect(checkReflection("러닝 5km를 해내셨네요.", "러닝 5km", "오늘 잘된 일은?")).toBeNull();
    expect(checkReflection("뿌듯하셨겠어요.", "러닝 5km", "오늘 잘된 일은?")).toMatch(/감정/);
    expect(checkReflection("내일은 일찍 자 보세요.", "피곤", "q")).toMatch(/충고/);
    expect(checkReflection("왜 그랬을까요?", "a", "q")).not.toBeNull();
    expect(checkReflection("대단해요.", "a", "q")).toMatch(/칭찬/);
  });
});
