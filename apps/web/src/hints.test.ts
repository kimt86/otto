import { describe, expect, it } from "vitest";
import type { HintStats } from "./api.ts";
import { daysLeft, dueText, INTERVALS, intervalText, kindText, modeText, periodText, SCENES, statRows, toggleAll } from "./hints.ts";

describe("힌트 기록 화면 글", () => {
  it("날짜·종류 글", () => {
    expect(dueText({ due: "2026-10-22", dueTime: null })).toBe("10/22 (목)");
    expect(dueText({ due: "2026-10-27", dueTime: "15:00" })).toBe("10/27 (화) 15:00");
    expect(dueText({ due: null, dueTime: null })).toBeNull();
    expect(kindText({ scene: "commitment", kind: "event" })).toBe("일정");
    expect(kindText({ scene: "commitment", kind: "task" })).toBe("할 일");
    expect(kindText({ scene: "nudge", kind: "x" })).toBe("nudge");
    expect(kindText({ scene: "curious", kind: "answer" })).toBe("궁금증 답");
  });

  it("머리 글: 안경에 띄우기·빈도만(장면별 켬/끔은 없앴다 — 2026-10-27)", () => {
    expect(SCENES).toEqual(["commitment", "curious"]);
    expect(modeText({ glasses: true, intervalMin: 0 })).toBe("안경에 바로, 제한 없음");
    expect(modeText({ glasses: true, intervalMin: 3 })).toBe("안경에 바로, 3분에 1개");
    expect(modeText({ glasses: false, intervalMin: 0 })).toBe("안경엔 안 띄움, 기록만");
  });

  it("빈도 글: 0 은 제한 없음(맨 앞 보기), 나머지는 n분에 1개", () => {
    expect(INTERVALS[0]).toBe(0);
    expect(intervalText(0)).toBe("제한 없음");
    expect(intervalText(3)).toBe("3분에 1개");
  });

  it("지우기까지 남은 날: 점수도 담음도 없으면 7일, 점수 매김·담음은 30일", () => {
    const keep = { bare: 7, scored: 30 };
    const created = "2026-10-20T06:00:00.000Z";
    const now = Date.parse(created) + 2 * 86_400_000;
    expect(daysLeft({ createdAt: created, score: null, acceptedAt: null }, keep, now)).toBe(5);
    expect(daysLeft({ createdAt: created, score: "ok", acceptedAt: null }, keep, now)).toBe(28);
    expect(daysLeft({ createdAt: created, score: null, acceptedAt: created }, keep, now)).toBe(28);
    expect(daysLeft({ createdAt: created, score: null, acceptedAt: null }, keep, now + 30 * 86_400_000)).toBe(0);
  });

  it("집계 표: 최근 기간 먼저, 빈 기간은 뺀다, 주는 월~일", () => {
    const zero = { total: 0, good: 0, ok: 0, bad: 0, unscored: 0, shown: 0, accepted: 0 };
    const s: HintStats = {
      by: "week",
      from: "2026-10-05",
      to: "2026-10-20",
      buckets: [
        { ...zero, start: "2026-10-05", end: "2026-10-11", total: 2, good: 2 },
        { ...zero, start: "2026-10-12", end: "2026-10-18" },
        { ...zero, start: "2026-10-19", end: "2026-10-20", total: 1, bad: 1 },
      ],
      total: { ...zero, total: 3, good: 2, bad: 1 },
    };
    expect(statRows(s).map((b) => b.start)).toEqual(["2026-10-19", "2026-10-05"]);
    expect(periodText(s.buckets[0]!, "week")).toBe("10/5 (월) ~ 10/11 (일)");
    expect(periodText({ start: "2026-10-20", end: "2026-10-20" }, "day")).toBe("10/20 (화)");
  });

  it("보이는 것 모두 고르기 / 다 골랐으면 모두 풀기(안 보이는 고른 것은 그대로)", () => {
    expect([...toggleAll(new Set([9]), [1, 2])].sort()).toEqual([1, 2, 9]);
    expect([...toggleAll(new Set([1, 2, 9]), [1, 2])]).toEqual([9]);
    expect([...toggleAll(new Set(), [])]).toEqual([]);
  });
});
