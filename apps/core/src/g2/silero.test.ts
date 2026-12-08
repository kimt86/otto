import { describe, expect, it } from "vitest";
import { SileroStream, type Region, type SileroRunner } from "./silero.ts";

const T0 = 1_800_000_000_000;

/** 가짜 모델: 시각(조각 순서)에 따라 정한 확률. 받은 상태가 처음(0)인지도 센다 */
function fake(prob: (frame: number) => number) {
  let n = 0;
  const m = {
    fresh: [] as number[],
    async run(_x: Float32Array, state: Float32Array) {
      if (n > 0 && state.every((v) => v === 0)) m.fresh.push(n);
      const p = prob(n++);
      return { p, state: new Float32Array(256).fill(0.1) };
    },
  };
  return m satisfies SileroRunner;
}

/** ms 길이만큼 100ms 조각으로 넣는다 */
function feed(v: SileroStream, from: number, ms: number) {
  for (let t = 0; t < ms; t += 100) v.push(new Int16Array(1600), from + t);
}

describe("Silero 말 구간", () => {
  it("확률 0.5 이상이면 말 시작, 0.35 아래가 0.3초 이어지면 끝 — 짧은 쉼은 이어 붙인다", async () => {
    // 조각 32ms: 30~60 말, 61~63 쉼(0.1초), 64~90 말, 그 뒤 조용
    const m = fake((i) => (i >= 30 && i <= 60) || (i >= 64 && i <= 90) ? 0.9 : 0.05);
    const out: Region[] = [];
    const v = new SileroStream(m, (r) => out.push(r));
    feed(v, T0, 5000);
    await v.idle();
    expect(out).toHaveLength(1);
    expect(out[0]!.from).toBeCloseTo(T0 + 30 * 32, 0);
    expect(out[0]!.to).toBeCloseTo(T0 + 91 * 32, 0);
    expect(v.isSpeaking).toBe(false);
    expect(v.lastSpeechAt).toBe(out[0]!.to);
    expect(v.processedUntil).toBeGreaterThan(T0 + 4800);
  });

  it("말 없이 5초가 지나면 모델 상태를 새로 시작한다(오래 돌리면 '말 없음'으로 굳는 것을 푼다)", async () => {
    const m = fake(() => 0.01);
    const v = new SileroStream(m);
    feed(v, T0, 12_000);
    await v.idle();
    // 5초 = 156.25 조각 → 157번째, 314번째 부근에서 새로
    expect(m.fresh.length).toBe(2);
    expect(m.fresh[0]).toBeGreaterThanOrEqual(156);
    expect(m.fresh[0]).toBeLessThanOrEqual(158);
  });

  it("소리가 끊겼다 이어지면 하던 말 구간을 닫는다(그 뒤 상태는 새로)", async () => {
    const m = fake((i) => (i < 40 ? 0.9 : 0.05));
    const out: Region[] = [];
    const v = new SileroStream(m, (r) => out.push(r));
    feed(v, T0, 1000); // 31 조각 모두 말
    feed(v, T0 + 60_000, 1000);
    await v.idle();
    expect(out[0]).toMatchObject({ from: T0 });
    expect(out[0]!.to).toBeLessThanOrEqual(T0 + 1000);
  });
});
