// zip 읽기(공유한 폴더·압축 파일, xlsx·pptx·hwpx). 디스크에 풀지 않는다 — 경로 탈출·심볼릭 링크 걱정이 없다.
// 중앙 목록을 읽고 부를 때마다 하나씩 푼다(푼 크기 상한). 암호·zip64 는 받지 않는다.
import { inflateRawSync } from "node:zlib";

export interface ZipEntry {
  name: string;
  /** 푼 크기(목록에 적힌 값 — 믿지 않고 읽을 때 상한을 건다) */
  size: number;
  read: (max: number) => Buffer;
}

function decodeName(b: Buffer): string {
  for (const enc of ["utf-8", "euc-kr"]) {
    try {
      return new TextDecoder(enc, { fatal: true }).decode(b).normalize("NFC");
    } catch {
      /* 다음 */
    }
  }
  return b.toString("latin1");
}

/** zip 이 아니거나 깨졌으면 throw */
export function zipEntries(z: Buffer): ZipEntry[] {
  let end = -1;
  for (let i = z.length - 22; i >= Math.max(0, z.length - 22 - 65_535); i--)
    if (z.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  if (end < 0) throw new Error("zip end not found");
  const count = z.readUInt16LE(end + 10);
  let p = z.readUInt32LE(end + 16);
  const out: ZipEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (z.readUInt32LE(p) !== 0x02014b50) throw new Error("zip directory broken");
    const flags = z.readUInt16LE(p + 8);
    const method = z.readUInt16LE(p + 10);
    const packed = z.readUInt32LE(p + 20);
    const size = z.readUInt32LE(p + 24);
    const nameLen = z.readUInt16LE(p + 28);
    const at = z.readUInt32LE(p + 42);
    const name = decodeName(z.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + z.readUInt16LE(p + 30) + z.readUInt16LE(p + 32);
    if (name.endsWith("/")) continue;
    out.push({
      name,
      size,
      read: (max) => {
        if (flags & 1) throw new Error("encrypted");
        if (size > max) throw new Error("too large");
        const start = at + 30 + z.readUInt16LE(at + 26) + z.readUInt16LE(at + 28);
        const raw = z.subarray(start, start + packed);
        if (method === 0) return Buffer.from(raw);
        if (method === 8) return inflateRawSync(raw, { maxOutputLength: Math.max(1, max) });
        throw new Error(`method ${method}`);
      },
    });
  }
  return out;
}
