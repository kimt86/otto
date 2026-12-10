// 매일 질문 순수 규칙 시험(O-29): 은행 문장 검사·고르기·돌림·쉬는 기간·무시 줄이기·위기·follow-up·반영·조사. 자료는 모두 가짜.
import { describe, expect, it } from "vitest";
import { BANK, byId, DISTANCING } from "./bank.ts";
import { richFacts } from "./fixtures.test-helper.ts";
import {
  checkQuestion,
  checkReflection,
  eveningPlan,
  fillTemplate,
  followFor,
  ignoredStreak,
  isCrisisText,
  isFreshStart,
  isHardText,
  isNoneAnswer,
  ruleReflection,
  type EveningHistory,
} from "./rules.ts";
import { eligible, fillItem, positions, resting, type PastAsk } from "./select.ts";
import { addDays } from "./context.ts";

describe("은행", () => {
  it("id 가 겹치지 않고, 쉬는 기간은 모두 7일 이상, E-35 는 없다", () => {
    const ids = BANK.map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(BANK.every((b) => b.cooldownDays >= 7)).toBe(true);
    expect(BANK.some((b) => b.no === 35)).toBe(false);
    expect(BANK.filter((b) => b.slot === "morning").length).toBe(12);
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
      const t = fillTemplate(b.followUp.ask.text, { a: "스트레칭" });
      const why = checkQuestion(t, b.followUp.ask.choices ?? []);
      if (why) fails.push(`${b.id}: ${why} — ${t}`);
    }
    expect(fails).toEqual([]);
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
    // 아침은 날마다 하나, 저녁은 1~3개(같은 사실이 14일 되풀이되는 가짜 자료라 쉬는 질문이 많아 범주 상한에 걸리는 날이 있다), 첫 엿새는 2개 이상
    for (let i = 0; i < 14; i++) {
      const day = addDays(start, i);
      expect(history.filter((h) => h.day === day && h.slot === "morning").length).toBe(1);
      const ev = history.filter((h) => h.day === day && h.slot === "evening").length;
      expect(ev).toBeGreaterThanOrEqual(i < 6 ? 2 : 1);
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
    expect(ids).not.toContain("e39_unlike_me");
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
  });
  it("모르겠어요·없음은 답으로 받고 캐묻지 않는다", () => {
    expect(isNoneAnswer("없음")).toBe(true);
    expect(isNoneAnswer("모르겠어")).toBe(true);
    expect(followFor(byId("e16_time_flew")!, "몰라", -1).ask).toBeNull();
    expect(followFor(byId("e16_time_flew")!, "점심 먹고 코딩할 때", -1).ask?.text).toBe("그때 뭘 하고 있었어요?");
  });
  it("3GT: 까닭이 있으면 묻지 않고, 없으면 「뭐가 도왔을까요」", () => {
    expect(followFor(byId("e27_good_thing")!, "보고서 넘김, 미리 해둬서", -1).ask).toBeNull();
    expect(followFor(byId("e27_good_thing")!, "보고서 넘김", -1).ask?.text).toMatch(/도왔/);
  });
  it("에너지 차 3 이상일 때만 묻는다", () => {
    expect(followFor(byId("e14_energy_again")!, "2", -1, { morningEnergy: 7 }).ask).not.toBeNull();
    expect(followFor(byId("e14_energy_again")!, "6", -1, { morningEnergy: 7 }).ask).toBeNull();
  });
  it("규칙 반영은 답 낱말 그대로, 모델 반영 가드는 충고·물음·감정 보태기를 거른다", () => {
    expect(ruleReflection("ifthen", "퇴근하고 9시", { ifPart: "회식 때문에 운동이 밀리면" })).toBe("「회식 때문에 운동이 밀리면 → 퇴근하고 9시」로 적어 둘게요.");
    expect(checkReflection("러닝 5km를 해내셨네요.", "러닝 5km", "오늘 잘된 일은?")).toBeNull();
    expect(checkReflection("뿌듯하셨겠어요.", "러닝 5km", "오늘 잘된 일은?")).toMatch(/감정/);
    expect(checkReflection("내일은 일찍 자 보세요.", "피곤", "q")).toMatch(/충고/);
    expect(checkReflection("왜 그랬을까요?", "a", "q")).not.toBeNull();
    expect(checkReflection("대단해요.", "a", "q")).toMatch(/칭찬/);
  });
});
