// 넓은 화면 왼쪽 목록 폭(12-04): 범위 · 키 · 끌기 · 저장값 읽기
import { describe, expect, it } from "vitest";
import { clampNav, loadNav, NAV_KEY, NAV_MIN, navDragWidth, navKeyWidth, navMax } from "./nav-width.ts";

describe("왼쪽 목록 폭", () => {
  it("범위: 최소 240, 최대 min(600, 창 − 544)", () => {
    expect(navMax(1440)).toBe(600);
    expect(navMax(1000)).toBe(456);
    expect(navMax(700)).toBe(NAV_MIN);
    expect(clampNav(100, 1440)).toBe(240);
    expect(clampNav(999, 1440)).toBe(600);
    expect(clampNav(333.4, 1440)).toBe(333);
  });
  it("키: → 넓힘 · ← 좁힘(Shift 64) · Home 최소 · End 최대, 다른 키는 null", () => {
    expect(navKeyWidth("ArrowRight", false, 300, 1440)).toBe(316);
    expect(navKeyWidth("ArrowLeft", true, 300, 1440)).toBe(240);
    expect(navKeyWidth("Home", false, 300, 1440)).toBe(240);
    expect(navKeyWidth("End", false, 300, 1440)).toBe(600);
    expect(navKeyWidth("a", false, 300, 1440)).toBeNull();
  });
  it("끌기: 포인터 x − 목록 왼쪽 끝", () => {
    expect(navDragWidth(64 + 420, 64, 1440)).toBe(420);
    expect(navDragWidth(64 + 50, 64, 1440)).toBe(240);
  });
  it("저장값: 숫자이고 최소 이상일 때만", () => {
    const st = (v: string | null) => ({ getItem: (k: string) => (k === NAV_KEY ? v : null) });
    expect(loadNav(st("420"))).toBe(420);
    expect(loadNav(st("100"))).toBeNull();
    expect(loadNav(st("x"))).toBeNull();
    expect(loadNav(st(null))).toBeNull();
    expect(loadNav(null)).toBeNull();
  });
});
