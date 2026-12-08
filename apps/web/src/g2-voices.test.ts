// 목소리 칸 무리 이름(확인 칸 V6 — 모델 짐작을 숨김)
import { describe, expect, it } from "vitest";
import { groupLabel } from "./g2-voices.tsx";

describe("목소리 칸 무리 이름", () => {
  it("확인 칸은 짐작 없이 「확인」, 작은 무리·보통 무리는 그대로", () => {
    expect(groupLabel("check", 0)).toBe("확인 — 다른 대화에서 고른 조각");
    expect(groupLabel("etc", 0)).toBe("작은 무리·안 묶인 것");
    expect(groupLabel("g3", 181)).toBe("무리 3, 조각 181개");
  });
});
