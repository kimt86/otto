// 영어판(O-51 ②-2b) 갈래 planData: 세는 법 한 줄 설명·진척 글·오류·도구 글·인터뷰 끝맺음이 주인 언어를 따르는지.
// ko 는 지금 글 그대로(바이트 같음)를 몇 개 박아 둔다.
import { afterEach, describe, expect, it } from "vitest";
import { setLanguage } from "../i18n.ts";
import { closingLines } from "./interview.ts";
import { checkMeasure, explain, MeasureError, progressText, SOURCES, type CountMeasure } from "./measure.ts";
import { goalLine } from "./tools.ts";
import type { Goal } from "./store.ts";

const run4: CountMeasure = { source: "workout", filter: { kind: "run" }, agg: "count", period: "week", target: 4 };
const budget: CountMeasure = { source: "expense", agg: "sum", period: "month", target: 300_000, direction: "atMost" };
const goal = (over: Partial<Goal> = {}): Goal =>
  ({ id: "g1", text: "주 4회 러닝", status: "active", explain: "x", parentId: null, progress: { kind: "check", done: false }, ...over }) as unknown as Goal;

afterEach(() => {
  setLanguage("ko");
});

describe("planData — ko 는 지금 글 그대로", () => {
  it("세는 법 설명·진척 글·오류", () => {
    expect(explain({ source: "check" })).toBe("셀 수 있는 기록이 없어 완료 체크로 확인");
    expect(explain(budget)).toMatch(/^가계부 지출 합, .+, 30만원 이하면 달성$/);
    expect(SOURCES.workout.label(run4)).toBe("러닝 기록 횟수");
    expect(progressText({ ...budget }, 12_000)).toBe("12,000/300,000원");
    expect(() => checkMeasure({ ...run4, field: "nope" })).toThrow("모르는 칸: nope");
    expect(goalLine(goal())).toBe("- [g1] 주 4회 러닝 — 체크 전 · 세는 법: x");
  });
});

describe("planData — en", () => {
  it("세는 법 설명·진척 글", () => {
    setLanguage("en");
    expect(explain({ source: "check" })).toBe("No record to count — check it off when done");
    expect(SOURCES.workout.label(run4)).toBe("Number of running sessions");
    expect(explain(run4)).toMatch(/^Number of running sessions, .+, reached at 4 times$/);
    expect(explain(budget)).toMatch(/^Total spending, .+, reached if 300,000 KRW or less$/);
    expect(progressText(budget, 12_000)).toBe("12,000/300,000 KRW");
    expect(progressText({ source: "workout", agg: "sum", field: "duration", period: "week", target: 4 }, 1.5)).toBe("1.5/4h");
    expect(SOURCES.meal.label({ source: "meal", agg: "count", period: "week", target: 3, filter: { slot: "breakfast" } })).toBe("Meals logged (breakfast)");
  });

  it("오류 글", () => {
    setLanguage("en");
    let err: unknown = null;
    try {
      checkMeasure({ ...run4, field: "nope" });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(MeasureError);
    expect((err as Error).message).toBe("Unknown field: nope");
  });

  it("도구 글·인터뷰 끝맺음", () => {
    setLanguage("en");
    expect(goalLine(goal({ status: "dropped", progress: { kind: "check", done: true } } as Partial<Goal>))).toBe("- [g1] 주 4회 러닝 — done · dropped · Tracking: x");
    const lines = closingLines({ areas: [], notes: {}, direction: { statement: "몸을 아끼며 산다", quote: "", by: "edit" }, goals: [] } as unknown as Parameters<typeof closingLines>[0]);
    expect(lines).toEqual(["I wrote down where you want to head as “몸을 아끼며 산다”."]);
    for (const l of lines) expect(l).not.toMatch(/[가-힣]{2,}을|적었어요/);
  });
});
