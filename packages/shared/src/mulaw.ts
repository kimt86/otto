// G.711 μ-law: 16bit 소리를 8bit 로(절반 크기). 전화 음성 표준이라 받아쓰기엔 충분하다.
// 왜: 폰 → 모모 올리기가 실시간 소리(16kHz 16bit = 256kbps)를 못 따라가 밀림이 계속 커졌다(2026-10-19: 10초에 7.6초분만 도착, 자막 52초 지연).
// 플러그인이 encode, core 가 decode — 프레임 모양은 apps/core/src/g2/stream.ts.

const BIAS = 0x84;
const CLIP = 32635;

export function mulawEncodeSample(sample: number): number {
  let s = Math.max(-32768, Math.min(32767, Math.round(sample)));
  const sign = s < 0 ? 0x80 : 0;
  if (sign) s = -s;
  if (s > CLIP) s = CLIP;
  s += BIAS;
  let exponent = 7;
  for (let mask = 0x4000; (s & mask) === 0 && exponent > 0; exponent--, mask >>= 1);
  const mantissa = (s >> (exponent + 3)) & 0x0f;
  return ~(sign | (exponent << 4) | mantissa) & 0xff;
}

export function mulawDecodeSample(u: number): number {
  const v = ~u & 0xff;
  const sign = v & 0x80;
  const exponent = (v >> 4) & 0x07;
  const mantissa = v & 0x0f;
  const s = (((mantissa << 3) + BIAS) << exponent) - BIAS;
  return sign ? -s : s;
}

/** s16le 바이트 → μ-law 바이트(샘플당 1바이트) */
export function mulawEncode(pcm: Uint8Array): Uint8Array {
  const n = pcm.length >> 1;
  const out = new Uint8Array(n);
  const dv = new DataView(pcm.buffer, pcm.byteOffset, n * 2);
  for (let i = 0; i < n; i++) out[i] = mulawEncodeSample(dv.getInt16(i * 2, true));
  return out;
}

/** μ-law 바이트 → s16le 바이트 */
export function mulawDecode(u: Uint8Array): Uint8Array {
  const out = new Uint8Array(u.length * 2);
  const dv = new DataView(out.buffer);
  for (let i = 0; i < u.length; i++) dv.setInt16(i * 2, mulawDecodeSample(u[i]!), true);
  return out;
}
