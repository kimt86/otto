// 시험용 가짜 그림 바이트(U24): 형식 머리(서명·크기)만 맞추고 나머지는 씨앗 글자. 실제 사진이 아니다.
/** 가짜 PNG: 서명 + IHDR(가로·세로) + 씨앗 바이트 */
export function fakePng(w: number, h: number, seed = "a"): Buffer {
  const head = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(head, 0);
  head.writeUInt32BE(13, 8);
  head.write("IHDR", 12, "latin1");
  head.writeUInt32BE(w, 16);
  head.writeUInt32BE(h, 20);
  return Buffer.concat([head, Buffer.from(`가짜 그림 ${seed}`)]);
}

/** 가짜 JPEG: SOI + APP0 + SOF0(세로·가로) */
export function fakeJpeg(w: number, h: number, seed = "a"): Buffer {
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x04, 0x00, 0x00]);
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x0b, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x01, 0x01, 0x11, 0x00]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof, Buffer.from(`가짜 ${seed}`)]);
}
