// 세션 화면 오른쪽 패널 폭 손잡이의 값 규칙(설계서 §5.4 · §8.3 7번, S3 고침 2)
import { describe, expect, it } from "vitest";
import { clampSide, dragWidth, keyWidth, loadSide, saveSide, SIDE_KEY, SIDE_MIN, sideMax } from "./side-width.ts";

const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
};
const broken = {
  getItem: () => {
    throw new Error("SecurityError");
  },
  setItem: () => {
    throw new Error("QuotaExceeded");
  },
  removeItem: () => {
    throw new Error("SecurityError");
  },
};

describe("패널 폭", () => {
  it("범위: 최소 260, 최대 max(260, min(860, 본문 − 420))", () => {
    expect(sideMax(1048)).toBe(628);
    expect(sideMax(2000)).toBe(860);
    expect(sideMax(600)).toBe(SIDE_MIN);
    expect(clampSide(100, 1048)).toBe(260);
    expect(clampSide(900, 1048)).toBe(628);
    expect(clampSide(333.4, 1048)).toBe(333);
  });
  it("키: ← 넓힘 · → 좁힘 16px(Shift 64px), Home 최대, End 최소, 다른 키는 그대로", () => {
    expect(keyWidth("ArrowLeft", false, 340, 1048)).toBe(356);
    expect(keyWidth("ArrowLeft", true, 340, 1048)).toBe(404);
    expect(keyWidth("ArrowRight", false, 340, 1048)).toBe(324);
    expect(keyWidth("ArrowRight", true, 270, 1048)).toBe(260);
    expect(keyWidth("ArrowLeft", true, 620, 1048)).toBe(628);
    expect(keyWidth("Home", false, 340, 1048)).toBe(628);
    expect(keyWidth("End", false, 340, 1048)).toBe(260);
    expect(keyWidth("Enter", false, 340, 1048)).toBeNull();
  });
  it("끌기: 본문 오른쪽 끝 − 포인터 x − 손잡이 반", () => {
    expect(dragWidth(1000, 1400, 1048)).toBe(396);
    expect(dragWidth(1390, 1400, 1048)).toBe(260);
  });
  it("저장: 이 브라우저에만, 지우면 기본 폭, 저장소가 막혀도 오류 없이 null", () => {
    const s = mem();
    expect(loadSide(s)).toBeNull();
    saveSide(400, s);
    expect(s.m.get(SIDE_KEY)).toBe("400");
    expect(loadSide(s)).toBe(400);
    saveSide(null, s);
    expect(loadSide(s)).toBeNull();
    s.setItem(SIDE_KEY, "abc");
    expect(loadSide(s)).toBeNull();
    s.setItem(SIDE_KEY, "100");
    expect(loadSide(s)).toBeNull();
    expect(loadSide(broken)).toBeNull();
    expect(() => saveSide(400, broken)).not.toThrow();
    expect(() => saveSide(null, broken)).not.toThrow();
    expect(loadSide(null)).toBeNull();
  });
});
