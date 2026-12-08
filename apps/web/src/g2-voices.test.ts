// 목소리 칸 무리 이름(확인 칸 V6 — 모델 짐작을 숨김)
import { describe, expect, it } from "vitest";
import { BASE_NAMES, groupLabel } from "./g2-voices.tsx";

describe("목소리 칸 무리 이름", () => {
  it("확인 칸은 짐작 없이 「확인」, 작은 무리·보통 무리는 그대로", () => {
    expect(groupLabel("check", 0)).toBe("확인 — 다른 대화에서 고른 조각");
    expect(groupLabel("etc", 0)).toBe("작은 무리·안 묶인 것");
    expect(groupLabel("g3", 181)).toBe("무리 3, 조각 181개");
  });
});

describe("늘 먼저 보이는 이름", () => {
  it("본인은 「나」, 그다음 「모름」 — 실제 이름을 코드에 두지 않는다(core g2/voices.ts 는 붙인 글을 그대로 저장)", () => {
    expect(BASE_NAMES).toEqual(["나", "모름"]);
  });
});
