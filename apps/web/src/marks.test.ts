import { describe, expect, it } from "vitest";
import { countMarks } from "./marks.ts";

describe("사이드바 승인 표시", () => {
  it("세션 권한 요청은 세션 줄에, 대화 승인은 대화 줄에, 나머지는 다른 승인으로", () => {
    const m = countMarks(
      [
        { source: "cc", threadId: null, payload: { host: "mbp", sessionId: "s1" } },
        { source: "cc", threadId: null, payload: { host: "mbp", sessionId: "s1" } },
        { source: "agent", threadId: "t1", payload: {} },
        // 모모가 대화에서 만든 Claude Code 프롬프트 승인(세션 정보 없음) → 대화 줄
        { source: "cc", threadId: "t1", payload: { host: "mbp" } },
        // 목록에서 빠진 세션 → 다른 승인
        { source: "cc", threadId: null, payload: { host: "mbp", sessionId: "gone" } },
        // 지워진 대화 → 다른 승인
        { source: "agent", threadId: "t-old", payload: undefined },
      ],
      new Set(["mbp/s1"]),
      new Set(["t1"]),
    );
    expect([...m.bySession]).toEqual([["mbp/s1", 2]]);
    expect([...m.byThread]).toEqual([["t1", 2]]);
    expect(m.other).toBe(2);
  });
});
