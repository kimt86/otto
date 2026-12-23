import { describe, expect, it } from "vitest";
import { keyboardUp, viewportBox } from "./viewport.ts";

describe("보이는 창 따라가기(자판 위 입력 — 2026-12-14)", () => {
  it("자판이 올라와 보이는 창이 줄고 아래로 밀리면 앱도 그 자리·높이로", () => {
    expect(viewportBox({ height: 452, offsetTop: 300, scale: 1 }, 844)).toEqual({ top: 300, height: 452 });
  });
  it("자판 없음: 창 그대로", () => {
    expect(viewportBox({ height: 844, offsetTop: 0, scale: 1 }, 844)).toEqual({ top: 0, height: 844 });
  });
  it("손으로 확대한 때(scale>1)는 따라가지 않는다 · visualViewport 없으면 창 높이", () => {
    expect(viewportBox({ height: 400, offsetTop: 120, scale: 2 }, 844)).toEqual({ top: 0, height: 844 });
    expect(viewportBox(null, 700)).toEqual({ top: 0, height: 700 });
  });
  it("자판이 올라온 동안만 아래 메뉴가 비킨다(O-100) — 주소 막대가 접히는 만큼은 자판이 아니다", () => {
    expect(keyboardUp({ top: 300, height: 452 }, 844)).toBe(true);
    expect(keyboardUp({ top: 0, height: 844 }, 844)).toBe(false);
    expect(keyboardUp({ top: 0, height: 744 }, 844)).toBe(false);
  });
  it("음수 offsetTop(고무줄 튕김)은 0, 소수는 반올림", () => {
    expect(viewportBox({ height: 451.6, offsetTop: -12.2 }, 844)).toEqual({ top: 0, height: 452 });
  });
});
