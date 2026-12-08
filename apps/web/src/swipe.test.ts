import { describe, expect, it } from "vitest";
import { backOffset, isSwipeDown, settleBack } from "./swipe.ts";

describe("폰 손짓", () => {
  const W = 390;
  it("왼쪽 가장자리 밀기 → 뒤로: 폭의 1/3 넘게 밀었거나 빠르게 튕기면, 조금 밀다 말면 그대로", () => {
    expect(settleBack(140, 0.1, W)).toBe(true);
    expect(settleBack(60, 0.1, W)).toBe(false);
    expect(settleBack(60, 0.8, W)).toBe(true);
    // 오른쪽으로 갔다가 왼쪽으로 되돌아오며 놓음 — 멀리 갔으면 뒤로, 조금이면 그대로
    expect(settleBack(140, -0.6, W)).toBe(true);
    expect(settleBack(20, -0.6, W)).toBe(false);
    expect(settleBack(-50, 0, W)).toBe(false);
  });

  it("손가락을 따라가는 위치는 0 ~ 화면 폭", () => {
    expect(backOffset(-30, W)).toBe(0);
    expect(backOffset(100, W)).toBe(100);
    expect(backOffset(999, W)).toBe(390);
  });

  it("터미널 창 내려 두기: 아래로 충분히, 대체로 세로로", () => {
    expect(isSwipeDown(10, 90)).toBe(true);
    expect(isSwipeDown(0, 40)).toBe(false);
    expect(isSwipeDown(80, 90)).toBe(false);
    expect(isSwipeDown(0, -90)).toBe(false);
  });
});
