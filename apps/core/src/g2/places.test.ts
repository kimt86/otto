import { describe, expect, it } from "vitest";
import { distM, parseLoc, stays } from "./places.ts";

const T0 = Date.parse("2026-10-27T05:00:00.000Z");
const iso = (min: number) => new Date(T0 + min * 60_000).toISOString();
// 역삼역 근처, 동쪽으로 약 0.0011도 = 약 100m
const A = { lat: 37.5007, lon: 127.0365 };

describe("위치 점 받기·머문 곳", () => {
  it("점 읽기: 범위 밖·(0,0)·시각 이상은 버리고, 음수 정확도·속도는 없음으로", () => {
    expect(parseLoc({ lat: 37.5, lon: 127, acc: 12, speed: 0.4, at: T0 }, T0)).toEqual({ at: iso(0), lat: 37.5, lon: 127, acc: 12, speed: 0.4 });
    expect(parseLoc({ lat: 37.5, lon: 127, acc: -1, speed: -1, at: iso(0) }, T0)).toMatchObject({ acc: null, speed: null });
    expect(parseLoc({ lat: 91, lon: 127, at: T0 }, T0)).toBeNull();
    expect(parseLoc({ lat: 0, lon: 0, at: T0 }, T0)).toBeNull();
    expect(parseLoc({ lat: 37.5, lon: 127, at: T0 - 3 * 86_400_000 }, T0)).toBeNull();
    expect(parseLoc({ lat: "37.5", lon: 127, at: T0 }, T0)).toBeNull();
    expect(parseLoc(null, T0)).toBeNull();
  });

  it("거리: 위도 0.001도 ≈ 111m", () => {
    expect(Math.round(distM(A, { lat: A.lat + 0.001, lon: A.lon }))).toBe(111);
  });

  it("100m 안에서 5분 넘게 = 머문 곳, 짧게 지나친 곳·정확도 나쁜 점은 뺀다, 3시간 넘게 비면 끊는다", () => {
    const p = (min: number, dLat: number, acc: number | null = 15) => ({ at: iso(min), lat: A.lat + dLat, lon: A.lon, acc });
    const out = stays([
      p(0, 0),
      p(5, 0.0002),
      p(30, -0.0001),
      p(31, 0.05, 1500), // 정확도 나쁨 — 무시
      p(40, 0.01), // 1km 떨어짐: 앞 무리 닫고 새 무리(2분만 — 머문 곳 아님)
      p(42, 0.0101),
      p(50, 0.02),
      p(60, 0.02),
      p(60 + 200, 0.02), // 3시간 넘게 빔 — 끊고 새로
      p(60 + 210, 0.02),
    ]);
    expect(out.map((s) => [s.from.slice(11, 16), s.to.slice(11, 16), s.points])).toEqual([
      ["05:00", "05:30", 3],
      ["05:50", "06:00", 2],
      ["09:20", "09:30", 2],
    ]);
    expect(out[0]!.lat).toBeCloseTo(A.lat + 0.0000333, 5);
  });
});
