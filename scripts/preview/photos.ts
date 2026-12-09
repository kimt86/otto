// 미리 보기 가짜 사진(D2-5 — 사진 렌즈 모자이크가 비어 보이지 않게). 실제 사진이 아니라 하늘·물·땅 색 띠로 그린 작은 PNG 다.
// 장면마다 위(하늘) → 수평선 → 아래(물·땅) 그러데이션 + 해·불빛 점 + 옅은 알갱이. 의존성 없이 zlib 으로 PNG 를 만든다.
import { deflateSync } from "node:zlib";

type RGB = [number, number, number];
export interface Scene {
  caption: string;
  sky: [RGB, RGB];
  ground: [RGB, RGB];
  /** 수평선 높이(0~1) */
  horizon: number;
  sun?: { x: number; y: number; r: number; c: RGB };
  /** 밤 불빛 점 */
  lights?: RGB;
  w?: number;
  h?: number;
}

export const SCENES: Scene[] = [
  { caption: "한강 노을", sky: [[64, 56, 110], [238, 140, 92]], ground: [[58, 52, 84], [24, 22, 40]], horizon: 0.62, sun: { x: 0.68, y: 0.58, r: 0.06, c: [255, 196, 120] } },
  { caption: "새벽 러닝", sky: [[120, 140, 168], [210, 200, 196]], ground: [[92, 104, 118], [48, 56, 66]], horizon: 0.55 },
  { caption: "강릉 겨울 바다", sky: [[118, 168, 214], [214, 228, 236]], ground: [[38, 104, 132], [20, 60, 84]], horizon: 0.48, w: 640, h: 400 },
  { caption: "경주 오후", sky: [[236, 214, 170], [246, 232, 204]], ground: [[150, 120, 82], [96, 72, 48]], horizon: 0.66, sun: { x: 0.24, y: 0.3, r: 0.08, c: [255, 240, 210] } },
  { caption: "카페 창가", sky: [[214, 196, 170], [190, 160, 126]], ground: [[120, 88, 62], [70, 50, 36]], horizon: 0.7 },
  { caption: "눈 오는 아침", sky: [[206, 212, 220], [236, 238, 240]], ground: [[226, 228, 232], [196, 200, 208]], horizon: 0.58 },
  { caption: "숲길", sky: [[170, 198, 160], [120, 156, 110]], ground: [[62, 96, 58], [30, 52, 32]], horizon: 0.42, w: 360, h: 480 },
  { caption: "밤 산책", sky: [[16, 22, 48], [40, 50, 92]], ground: [[22, 24, 36], [8, 10, 16]], horizon: 0.64, lights: [255, 214, 140] },
  { caption: "", sky: [[150, 190, 226], [230, 236, 240]], ground: [[110, 150, 96], [70, 104, 60]], horizon: 0.6, sun: { x: 0.8, y: 0.2, r: 0.05, c: [255, 250, 230] } },
  { caption: "", sky: [[244, 186, 140], [250, 222, 190]], ground: [[196, 132, 96], [120, 70, 52]], horizon: 0.5, w: 640, h: 360 },
  { caption: "", sky: [[90, 110, 150], [160, 170, 196]], ground: [[60, 70, 96], [30, 34, 50]], horizon: 0.45 },
  { caption: "", sky: [[220, 226, 214], [200, 210, 190]], ground: [[150, 170, 120], [100, 120, 80]], horizon: 0.72, w: 360, h: 480 },
];

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** 장면 → PNG 바이트. seed 로 알갱이·불빛 자리가 바뀐다(같은 장면도 다른 파일) */
export function scenePng(s: Scene, seed: number): Buffer {
  const w = s.w ?? 480;
  const h = s.h ?? 480;
  let r = seed >>> 0 || 1;
  const rnd = () => ((r = (r * 1664525 + 1013904223) >>> 0) / 4294967296);
  const lights = s.lights ? Array.from({ length: 26 }, () => ({ x: rnd() * w, y: (s.horizon + rnd() * 0.08) * h, r: 1.2 + rnd() * 2.2 })) : [];
  const raw = Buffer.alloc((w * 3 + 1) * h);
  const hz = s.horizon * h;
  for (let y = 0; y < h; y++) {
    const row = y * (w * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < w; x++) {
      let c = y < hz ? mix(s.sky[0], s.sky[1], y / hz) : mix(s.ground[0], s.ground[1], (y - hz) / (h - hz));
      if (s.sun) {
        const d = Math.hypot(x - s.sun.x * w, y - s.sun.y * h) / (s.sun.r * w);
        if (d < 1) c = s.sun.c;
        else if (d < 3.2) c = mix(s.sun.c, c, Math.min(1, (d - 1) / 2.2) ** 0.6);
        // 물에 비친 해
        if (y > hz && Math.abs(x - s.sun.x * w) < s.sun.r * w * (1 - (y - hz) / (h - hz)) && (y >> 2) % 2 === 0) c = mix(c, s.sun.c, 0.45);
      }
      for (const l of lights) {
        const d = Math.hypot(x - l.x, y - l.y);
        if (d < l.r * 3) c = mix(s.lights!, c, Math.min(1, d / (l.r * 3)));
      }
      const n = (rnd() - 0.5) * 10;
      const o = row + 1 + x * 3;
      raw[o] = Math.max(0, Math.min(255, Math.round(c[0] + n)));
      raw[o + 1] = Math.max(0, Math.min(255, Math.round(c[1] + n)));
      raw[o + 2] = Math.max(0, Math.min(255, Math.round(c[2] + n)));
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}
