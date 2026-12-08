import { describe, expect, it } from "vitest";
import { mulawDecode, mulawDecodeSample, mulawEncode, mulawEncodeSample } from "./mulaw.ts";

describe("μ-law(G.711)", () => {
  it("표준 값: 0 → 0xFF, 가장 큰 소리 → 0x80/0x00, 되살리면 거의 그대로(큰 소리일수록 오차가 커지는 로그 눈금)", () => {
    expect(mulawEncodeSample(0)).toBe(0xff);
    expect(mulawEncodeSample(32767)).toBe(0x80);
    expect(mulawEncodeSample(-32768)).toBe(0x00);
    for (const s of [0, 5, -5, 100, -100, 1000, -1000, 8000, -8000, 30000, -30000]) {
      const back = mulawDecodeSample(mulawEncodeSample(s));
      expect(Math.abs(back - s)).toBeLessThanOrEqual(Math.max(8, Math.abs(s) * 0.04));
    }
  });

  it("바이트 단위: 절반 크기, 되살린 말소리의 오차는 신호의 약 2% 안", () => {
    const n = 1600;
    const pcm = new Uint8Array(n * 2);
    const dv = new DataView(pcm.buffer);
    for (let i = 0; i < n; i++) dv.setInt16(i * 2, Math.round(6000 * Math.sin(i / 7) + 1500 * Math.sin(i / 2.3)), true);
    const u = mulawEncode(pcm);
    expect(u.length).toBe(n);
    const back = new DataView(mulawDecode(u).buffer);
    let err = 0;
    let sig = 0;
    for (let i = 0; i < n; i++) {
      const a = dv.getInt16(i * 2, true);
      err += (back.getInt16(i * 2, true) - a) ** 2;
      sig += a * a;
    }
    expect(Math.sqrt(err / sig)).toBeLessThan(0.02);
  });
});
