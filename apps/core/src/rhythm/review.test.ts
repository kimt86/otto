// 리듬 2 순수 함수 시험(U32): 주 지난 비율·늦음 판단·줄인 목표 문장·권하는 선택.
import { describe, expect, it } from "vitest";
import type { Goal } from "../plan/store.ts";
import { lateGoals, weekFraction } from "./midweek.ts";
import { recommendFor, shrinkText } from "./review.ts";
import { sentenceTopic } from "./amount.ts";

const KST = (s: string) => Date.parse(`${s}+09:00`);

function countGoal(text: string, current: number | null, target: number, o: Partial<Goal> & { direction?: "atLeast" | "atMost"; over?: boolean } = {}): Goal {
  const direction = o.direction ?? "atLeast";
  return {
    id: text,
    level: "week",
    periodStart: "2026-12-07",
    periodEnd: "2026-12-13",
    text,
    parentId: null,
    measure: { source: "workout", agg: "count", period: "week", target, ...(o.direction ? { direction } : {}) },
    explain: "",
    status: o.status ?? "active",
    doneAt: null,
    sort: 0,
    createdAt: "",
    updatedAt: "",
    progress: { kind: "count", current, target, direction, achieved: direction === "atLeast" && current !== null && current >= target, over: o.over ?? false, text: `${current ?? "?"}/${target}` },
    source: o.source ?? null,
    fromId: null, obstacle: null,
  };
}

describe("주 중반 점검 판단", () => {
  it("수요일 12:00 은 주의 2.5/7", () => {
    expect(weekFraction("2026-12-09", KST("2026-12-09T12:00:00"))).toBeCloseTo(2.5 / 7, 6);
    expect(weekFraction("2026-12-07", KST("2026-12-07T00:00:00"))).toBe(0);
    expect(weekFraction("2026-12-13", KST("2026-12-14T03:00:00"))).toBe(1);
  });

  it("기대치보다 1 이상 모자라면 늦음 — 4번 목표는 0 이면 늦고 1·2 면 아님, 이하 목표는 넘었을 때만", () => {
    const f = 2.5 / 7;
    expect(lateGoals([countGoal("운동 4번", 0, 4)], f).map((g) => g.id)).toEqual(["운동 4번"]);
    expect(lateGoals([countGoal("운동 4번", 1, 4)], f)).toEqual([]);
    expect(lateGoals([countGoal("운동 4번", 2, 4)], f)).toEqual([]);
    expect(lateGoals([countGoal("운동 4번", 0, 4, { status: "dropped" })], f)).toEqual([]);
    expect(lateGoals([countGoal("운동 4번", null, 4)], f)).toEqual([]);
    expect(lateGoals([countGoal("지출 30만원 이하", 350_000, 300_000, { direction: "atMost", over: true })], f).map((g) => g.over)).toEqual([true]);
    expect(lateGoals([countGoal("지출 30만원 이하", 10_000, 300_000, { direction: "atMost" })], f)).toEqual([]);
  });
});

describe("돌아보기 권하는 선택", () => {
  it("줄인 문장은 목표 숫자가 한 번 나올 때만 바꾼다", () => {
    expect(shrinkText("운동 4번", 4, 3)).toBe("운동 3번");
    expect(shrinkText("주 4회 4km 달리기", 4, 3)).toBe("주 4회 4km 달리기");
    expect(shrinkText("운동 네 번", 4, 3)).toBe("운동 네 번");
    expect(shrinkText("책 14권", 4, 3)).toBe("책 14권");
  });

  it("G1-6 횟수 목표 글에 세는 말(번·권·편)과 받침에 맞는 조사가 붙는다", () => {
    const why = (g: Goal) => recommendFor(g).why;
    const w = why(countGoal("이번 주 운동 4번", 1, 4));
    expect(w).toContain("4번은 버거웠어요. 3번으로 줄여 이어가요.");
    expect(w).not.toMatch(/4은|3로/);
    const withSource = (g: Goal, source: "reading" | "videos"): Goal => ({ ...g, measure: { ...g.measure, source } as Goal["measure"] });
    expect(why(withSource(countGoal("이번 주 책 4권", 1, 4), "reading"))).toContain("4권은 버거웠어요. 3권으로 줄여");
    expect(why(withSource(countGoal("이번 주 영상 글 4편", 1, 4), "videos"))).toContain("4편은 버거웠어요. 3편으로 줄여");
  });

  it("거의 닿으면 이어가기, 중간이면 줄이기(4→3), 이어 온 목표를 또 거의 못 하면 내려놓기", () => {
    expect(recommendFor(countGoal("운동 4번", 3, 4))).toMatchObject({ recommend: "carry", shrinkTo: 3 });
    expect(recommendFor(countGoal("운동 4번", 1, 4))).toMatchObject({ recommend: "shrink", shrinkTo: 3, choices: ["carry", "shrink", "drop"] });
    expect(recommendFor(countGoal("운동 4번", 0, 4))).toMatchObject({ recommend: "shrink", shrinkTo: 3 });
    expect(recommendFor(countGoal("운동 4번", 0, 4, { source: "carried" }))).toMatchObject({ recommend: "drop" });
    expect(recommendFor(countGoal("운동 10번", 3, 10))).toMatchObject({ recommend: "shrink", shrinkTo: 8 });
    expect(recommendFor(countGoal("운동 1번", 0, 1))).toMatchObject({ recommend: "drop", shrinkTo: null, choices: ["carry", "drop"] });
    expect(recommendFor(countGoal("지출 30만원 이하", 350_000, 300_000, { direction: "atMost", over: true }))).toMatchObject({ recommend: "carry", choices: ["carry", "drop"] });
  });
});

describe("목표 문장 뒤 은/는", () => {
  it("세는 말로 끝나면 그 말의 소리로, 아니면 끝 글자 받침으로", () => {
    expect(sentenceTopic("이번 주 러닝 20km", "km")).toBe("는");
    expect(sentenceTopic("이번 주 운동 4시간", "시간")).toBe("은");
    expect(sentenceTopic("이번 주 운동 4번", "번")).toBe("은");
    expect(sentenceTopic("이번 주 운동 4번 하기", "번")).toBe("는");
    expect(sentenceTopic("이번 주 운동 4", "번")).toBe("는");
    expect(sentenceTopic("책 읽기", "")).toBe("는");
    expect(sentenceTopic("책 2권 읽음", "권")).toBe("은");
  });
});
