import { describe, expect, it } from "vitest";
import { HighPass } from "./filter.ts";

const sine = (hz: number, ms: number, amp = 10_000) =>
  Int16Array.from({ length: (16_000 * ms) / 1000 }, (_, i) => Math.round(amp * Math.sin((2 * Math.PI * hz * i) / 16_000)));
const rms = (a: Int16Array, from = 0) => Math.sqrt(a.slice(from).reduce((s, v) => s + v * v, 0) / (a.length - from));

describe("낮은 소리 걸러 내기", () => {
  it("50Hz 진동은 거의 없애고, 1kHz 말소리는 그대로 둔다", () => {
    const low = new HighPass().process(sine(50, 1000));
    const mid = new HighPass().process(sine(1000, 1000));
    // 앞 0.1초(필터가 자리 잡는 동안)는 빼고 잰다
    expect(rms(low, 1600) / rms(sine(50, 1000), 1600)).toBeLessThan(0.03);
    expect(rms(mid, 1600) / rms(sine(1000, 1000), 1600)).toBeGreaterThan(0.97);
  });

  it("조각으로 나눠 넣어도 한 번에 넣은 것과 같다", () => {
    const x = sine(300, 500);
    const whole = new HighPass().process(x);
    const f = new HighPass();
    const parts = [f.process(x.subarray(0, 1234)), f.process(x.subarray(1234, 5000)), f.process(x.subarray(5000))];
    expect(Int16Array.from(parts.flatMap((p) => [...p]))).toEqual(whole);
  });
});
