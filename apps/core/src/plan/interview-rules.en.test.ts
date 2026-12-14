// 계획 인터뷰 대본·데이터 요약·기간·보관 이름의 영어판(O-51 ②-2b). 시험 자료는 지어낸 것.
// ko 는 지금 글과 한 바이트도 다르지 않아야 한다 — 아래 ko 시험이 몇 줄을 못박고, 나머지는 interview-rules.test.ts·interview-brief.test.ts 가 본다.
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { migrate } from "../db/db.ts";
import { setLanguage } from "../i18n.ts";
import { archiveLabel } from "./archive.ts";
import { briefHeadline, buildBrief, daysBefore, factsFor, won } from "./interview-brief.ts";
import { areaGoalCandidates, areaLabel, areaSeq, isDontKnowText, isSkipText, isYesText, scriptHypotheses, scriptTurn, validateDirection, type ScriptContext } from "./interview-rules.ts";
import { LEVEL_LABEL, PERIOD_SPAN } from "./period.ts";

const ON = "2026-12-11";
const AT = "2026-12-11T00:00:00.000Z";
const ctx: ScriptContext = {
  year: 2027,
  visions: [
    { area: "건강", statement: "아프지 않고 오래 움직이는 몸" },
    { area: "가족", statement: "집에 오면 마음이 놓이는 모습" },
  ],
  saved: { direction: "", areas: [], yearGoals: [] },
  goals: [],
  heldInPhase1: 2,
};

function seeded(): DatabaseSync {
  const d = new DatabaseSync(":memory:");
  migrate(d);
  const w = d.prepare("INSERT INTO rec_workout (date, kind, title, distance_m, metrics_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)");
  w.run(daysBefore(ON, 2), "run", "", 5200, "{}", AT, AT);
  w.run(daysBefore(ON, 9), "other", "테니스", null, "{}", AT, AT);
  w.run(daysBefore(ON, 20), "run", "", 8100, "{}", AT, AT);
  const l = d.prepare("INSERT INTO rec_ledger (date, amount, kind, category, memo, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)");
  l.run("2026-11-03", 1_200_000, "expense", "교육", "학원비", AT, AT);
  l.run("2026-11-20", 300_000, "expense", "식비", "장보기", AT, AT);
  l.run(daysBefore(ON, 30), 120_000, "income", "부수입", "블로그", AT, AT);
  return d;
}

describe("계획 인터뷰 영어판", () => {
  afterEach(() => {
    setLanguage("ko");
  });

  it("ko: 지금 글 그대로(보관 이름·층 이름·gate 보기)", () => {
    expect(archiveLabel("2026-12-14")).toBe("12월 14일까지의 계획");
    expect(LEVEL_LABEL.week).toBe("이번 주");
    expect(PERIOD_SPAN.month).toBe("1일~말일");
    const g = scriptTurn({ key: "gate", label: "", explain: "" }, "gate", ctx);
    expect(g.lead).toBe("1부를 마쳤어요, 영역 2개 가운데 2개의 모습을 적었어요.");
    expect(g.choices).toEqual([
      { label: "2부 시작", description: "2027년 목표·세는 법·장애물" },
      { label: "보류한 칸 먼저", description: "1부에서 미룬 2칸을 다시 봐요" },
      { label: "오늘은 여기까지", description: "다음에 열면 여기서 이어져요" },
    ]);
    expect(scriptTurn({ key: "goals", label: "", explain: "" }, "more", ctx).choices).toEqual([{ label: "이 정도면 돼요", value: "이 정도면 돼요" }]);
    expect(areaLabel("건강")).toBe("건강");
  });

  it("en: 기간·보관 이름·층 이름", () => {
    setLanguage("en");
    expect(archiveLabel("2026-12-14")).toBe("Plan through 12/14");
    expect(LEVEL_LABEL.year).toBe("This year");
    expect(PERIOD_SPAN.week).toBe("Mon–Sun");
    expect(won(3_120_000)).toBe("₩3.1M");
  });

  it("en: gate 보기 — 이름은 영어, 고르면 가는 값은 한국어 조작 낱말", () => {
    setLanguage("en");
    const g = scriptTurn({ key: "gate", label: "", explain: "" }, "gate", ctx);
    expect(g.lead).toBe("Part 1 is done — you described 2 of 2 areas.");
    expect(g.choices.map((c) => c.label)).toEqual(["Start part 2", "Skipped items first", "That's it for today"]);
    expect(g.choices.map((c) => c.value)).toEqual(["2부 시작", "보류한 칸 먼저", "오늘은 여기까지"]);
    expect(g.choices[1]!.description).toBe("Revisit the 2 items you skipped in part 1");
    const more = scriptTurn({ key: "goals", label: "", explain: "" }, "more", ctx);
    expect(more.choices).toEqual([{ label: "That's enough", value: "이 정도면 돼요" }]);
  });

  it("en: 질문열 — 영어 질문, 척도는 1년 뒤 장면 앞", () => {
    setLanguage("en");
    const seq = areaSeq("건강", []);
    expect(seq[0]!.question).toBe("In the past 2 weeks, which day did your body feel lightest?");
    expect(seq.map((q) => q.question.slice(0, 9))).toEqual(["In the pa", "On the fl", "If 10 is ", "On a week"]);
    const ask = scriptTurn({ key: "vision:가족", label: "", explain: "", area: "가족" }, "ask", { ...ctx, notes: [] });
    expect(ask.question).toMatch(/family/i);
    expect(areaLabel("취미·놀이")).toBe("Hobbies & play");
    expect(areaLabel("반려견")).toBe("반려견");
  });

  it("en: 방향 가설 칩이 방향 검사를 넘고 영역은 영어 이름", () => {
    setLanguage("en");
    const hyp = scriptHypotheses({ key: "direction", label: "", explain: "" }, ctx);
    expect(hyp.length).toBeGreaterThanOrEqual(2);
    expect(hyp[0]).toMatchObject({ label: "Health first", value: "Live with Health as my first priority" });
    for (const c of hyp) expect(validateDirection(c.value, ["건강", "가족"]).ok).toBe(true);
  });

  it("en: 데이터 요약이 영어이고, 목표 후보가 영어 사실 글에서 숫자를 꺼낸다", () => {
    setLanguage("en");
    const b = buildBrief(seeded(), ON);
    expect(factsFor(b, "건강")[0]).toMatchObject({ text: "3 workouts in the last 4 weeks (Running 2, 테니스 1), about 0.8/week, last on 12/9. 0 in the 4 weeks before", source: "Workout log" });
    expect(factsFor(b, "돈")[0]!.text).toBe("November spending ₩1.5M (2 entries), biggest category 교육 ₩1.2M");
    expect(briefHeadline(b)?.line).toBe("3 workouts in the last 4 weeks · November spending ₩1.5M · 테니스 1 time in the last 3 months");
    const health = areaGoalCandidates("건강", factsFor(b, "건강"), 2027);
    expect(health[0]).toMatchObject({ label: "Work out 1×/week", value: "Work out 1 times a week in 2027", description: "Now about 0.8/week (workout log) → 1/week" });
    const money = areaGoalCandidates("돈", factsFor(b, "돈"), 2027);
    expect(money[0]!.description).toBe("Now 1 in 3 months (ledger) → 4 in a year");
    const hobby = areaGoalCandidates("취미·놀이", factsFor(b, "취미·놀이"), 2027);
    expect(hobby[0]!.label).toBe("테니스 twice a month");
  });

  it("en: 가드가 영어 「모르겠어요·나중에·네」도 알아본다(한국어 판정은 그대로)", () => {
    expect(isDontKnowText("I don't know")).toBe(true);
    expect(isDontKnowText("잘 모르겠어요")).toBe(true);
    expect(isSkipText("later")).toBe(true);
    expect(isYesText("yes")).toBe(true);
    expect(isYesText("네")).toBe(true);
  });
});
