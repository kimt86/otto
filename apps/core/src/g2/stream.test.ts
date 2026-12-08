import { describe, expect, it } from "vitest";
import { mulawEncode } from "@otto/shared/mulaw";
import { BYTES_PER_MS, Coverage, decodeFrame, pairCode } from "./stream.ts";

const T0 = Date.parse("2026-10-19T03:00:00.000Z");
const frame = (at: number, ms: number) => {
  const b = Buffer.alloc(8 + ms * BYTES_PER_MS);
  b.writeDoubleLE(at, 0);
  return b;
};

describe("G2 소리 조각", () => {
  it("앞 8바이트는 녹음 시각, 나머지는 PCM. 모양이 이상하면 버린다", () => {
    const f = decodeFrame(frame(T0, 100))!;
    expect(f.at).toBe(T0);
    expect(f.pcm.length).toBe(3200);
    expect(decodeFrame(Buffer.alloc(8))).toBeNull();
    expect(decodeFrame(Buffer.concat([frame(T0, 1), Buffer.alloc(1)]))).toBeNull(); // 홀수 바이트
    const bad = frame(T0, 10);
    bad.writeDoubleLE(42, 0);
    expect(decodeFrame(bad)).toBeNull();
  });

  it("μ-law 프레임(G2U1): 시각을 읽고 소리를 16bit 로 되살린다(길이 두 배)", () => {
    const u = mulawEncode(new Uint8Array(new Int16Array([0, 1000, -1000, 30000]).buffer));
    const b = Buffer.alloc(4 + 8 + u.length);
    b.write("G2U1", 0);
    b.writeDoubleLE(T0, 4);
    Buffer.from(u).copy(b, 12);
    const f = decodeFrame(b)!;
    expect(f.at).toBe(T0);
    expect(f.pcm.length).toBe(8);
    expect(Math.abs(f.pcm.readInt16LE(2) - 1000)).toBeLessThan(40);
    expect(Math.abs(f.pcm.readInt16LE(4) + 1000)).toBeLessThan(40);
    const badAt = Buffer.from(b);
    badAt.writeDoubleLE(42, 4);
    expect(decodeFrame(badAt)).toBeNull();
  });

  it("받은 소리 길이와 끊긴 구간(1.5초 넘게 빈 곳), 받은 비율", () => {
    const c = new Coverage();
    expect(c.add({ at: T0, bytes: 1000 * BYTES_PER_MS })).toBeNull();
    // 조각 사이 짧은 틈은 끊김이 아니다
    expect(c.add({ at: T0 + 1100, bytes: 900 * BYTES_PER_MS })).toBeNull();
    const gap = c.add({ at: T0 + 10_000, bytes: 1000 * BYTES_PER_MS });
    expect(gap).toEqual({ from: T0 + 2000, to: T0 + 10_000, ms: 8000 });
    expect(c.audioMs).toBe(2900);
    expect(c.gapMs).toBe(8000);
    expect(Math.round(c.percent()!)).toBe(26); // 2.9초 / 11초
    // 아무것도 안 오는 동안에도 비율은 떨어진다
    expect(Math.round(c.percent(T0 + 22_000)!)).toBe(13);
  });

  it("다시 붙은 뒤 늦게 온, 이미 센 구간의 조각은 중복으로 버린다", () => {
    const c = new Coverage();
    c.add({ at: T0, bytes: 1000 * BYTES_PER_MS });
    expect(c.add({ at: T0, bytes: 1000 * BYTES_PER_MS })).toBe("dup");
    expect(c.audioMs).toBe(1000);
    // 일부만 겹치면 새 부분만 더한다
    c.add({ at: T0 + 500, bytes: 1000 * BYTES_PER_MS });
    expect(c.audioMs).toBe(1500);
  });

  it("연결 번호는 4자리", () => {
    expect(pairCode(() => 0)).toBe("0000");
    expect(pairCode(() => 0.0421)).toBe("0421");
    expect(pairCode(() => 0.99999)).toBe("9999");
  });
});
