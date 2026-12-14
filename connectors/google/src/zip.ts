// 메일 첨부 zip 을 메모리에서 푼다(디스크에 쓰지 않음). 저장(0)·deflate(8), 암호는 옛 zip 암호(ZipCrypto)만.
// i18n-ignore-file — 첨부 zip 풀기 오류 — 모델이 읽는 글. 지시문 정책(decisions O-51 ②-2a)대로 한국어 그대로, 모델이 주인 언어로 옮겨 말한다(O-51 ②-2b).
// AES(WinZip, 방식 99)·zip64·여러 디스크는 거절한다. 형식: APPNOTE.TXT 6.3.10 (4.3.7 지역 머리·4.3.12 중앙 목록·6.1 ZipCrypto).
// 지키는 것: 항목 수·한 파일·전체 풀린 크기 상한, 압축률(zip 폭탄), 풀 때 maxOutputLength, 이름의 ../·절대 경로, CRC 확인.
import { crc32, inflateRawSync } from "node:zlib";

export class ZipError extends Error {
  override name = "ZipError";
}
/** 비밀번호가 없거나 틀림(메시지에 비밀번호를 넣지 않는다) */
export class ZipPasswordError extends ZipError {
  override name = "ZipPasswordError";
}

export interface ZipLimits {
  maxEntries: number;
  /** 한 파일 풀린 크기 */
  maxEntryBytes: number;
  /** 모든 파일 풀린 크기 합 */
  maxTotalBytes: number;
  /** 풀린 크기 / 압축 크기 상한(이보다 크면 zip 폭탄으로 본다) */
  maxRatio: number;
}
export const ZIP_LIMITS: ZipLimits = { maxEntries: 200, maxEntryBytes: 30_000_000, maxTotalBytes: 60_000_000, maxRatio: 200 };

export interface ZipEntry {
  name: string;
  /** 폴더 항목 */
  dir: boolean;
  encrypted: boolean;
  method: number;
  compressedSize: number;
  size: number;
  crc: number;
  flags: number;
  modTime: number;
  localOffset: number;
}

const SIG_EOCD = 0x06054b50;
const SIG_CEN = 0x02014b50;
const SIG_LOC = 0x04034b50;

/** 중앙 목록을 읽는다(내용은 풀지 않음) */
export function listZip(buf: Buffer, limits: ZipLimits = ZIP_LIMITS): ZipEntry[] {
  // 끝 머리(EOCD)는 마지막 22바이트 + 주석(최대 65535) 안에 있다
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === SIG_EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ZipError("zip 파일이 아니거나 깨졌습니다");
  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOff = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || cdOff === 0xffffffff) throw new ZipError("zip64 는 읽지 않습니다");
  if (buf.readUInt16LE(eocd + 4) !== 0 || buf.readUInt16LE(eocd + 6) !== 0) throw new ZipError("여러 조각으로 나뉜 zip 은 읽지 않습니다");
  if (count > limits.maxEntries) throw new ZipError(`zip 안 항목이 너무 많습니다(${count}개, 상한 ${limits.maxEntries})`);
  if (cdOff + cdSize > eocd) throw new ZipError("zip 목록이 깨졌습니다");
  const out: ZipEntry[] = [];
  let total = 0;
  let o = cdOff;
  for (let i = 0; i < count; i++) {
    if (o + 46 > buf.length || buf.readUInt32LE(o) !== SIG_CEN) throw new ZipError("zip 목록이 깨졌습니다");
    const flags = buf.readUInt16LE(o + 8);
    const method = buf.readUInt16LE(o + 10);
    const modTime = buf.readUInt16LE(o + 12);
    const crc = buf.readUInt32LE(o + 16);
    const compressedSize = buf.readUInt32LE(o + 20);
    const size = buf.readUInt32LE(o + 24);
    const nl = buf.readUInt16LE(o + 28);
    const xl = buf.readUInt16LE(o + 30);
    const cl = buf.readUInt16LE(o + 32);
    const localOffset = buf.readUInt32LE(o + 42);
    const raw = buf.subarray(o + 46, o + 46 + nl);
    // 이름: UTF-8 표시(비트 11)가 없으면 옛 zip 도구는 대개 CP437 이지만, 한국 서비스는 UTF-8 을 표시 없이 쓰기도 해 UTF-8 로 읽어 본다
    const name = raw.toString("utf8");
    o += 46 + nl + xl + cl;
    if (compressedSize === 0xffffffff || size === 0xffffffff || localOffset === 0xffffffff) throw new ZipError("zip64 는 읽지 않습니다");
    if (unsafeName(name)) throw new ZipError(`zip 안 이름이 폴더 밖을 가리켜 거절합니다: ${name.slice(0, 80)}`);
    const dir = name.endsWith("/");
    if (!dir) {
      if (size > limits.maxEntryBytes) throw new ZipError(`zip 안 파일이 너무 큽니다: ${name} (${size}바이트, 상한 ${limits.maxEntryBytes})`);
      total += size;
      if (total > limits.maxTotalBytes) throw new ZipError(`zip 을 풀면 너무 큽니다(상한 ${limits.maxTotalBytes}바이트)`);
      if (size > 1_000_000 && size / Math.max(1, compressedSize) > limits.maxRatio) throw new ZipError(`압축률이 비정상이라(zip 폭탄 의심) 거절합니다: ${name}`);
    }
    out.push({ name, dir, encrypted: (flags & 1) === 1, method, compressedSize, size, crc, flags, modTime, localOffset });
  }
  return out;
}

/** ../ 조각·절대 경로·드라이브 문자·NUL */
export function unsafeName(name: string): boolean {
  if (!name || name.includes("\0") || name.startsWith("/") || name.startsWith("\\") || /^[A-Za-z]:/.test(name)) return true;
  return name.split(/[\\/]/).some((p) => p === "..");
}

/** 항목 하나를 푼다. 암호 항목은 password 가 있어야 한다. 풀린 크기·CRC 를 확인한다 */
export function readEntry(buf: Buffer, e: ZipEntry, password?: string): Buffer {
  if (e.dir) return Buffer.alloc(0);
  const o = e.localOffset;
  if (o + 30 > buf.length || buf.readUInt32LE(o) !== SIG_LOC) throw new ZipError(`zip 항목이 깨졌습니다: ${e.name}`);
  const start = o + 30 + buf.readUInt16LE(o + 26) + buf.readUInt16LE(o + 28);
  if (start + e.compressedSize > buf.length) throw new ZipError(`zip 항목이 깨졌습니다: ${e.name}`);
  let data = buf.subarray(start, start + e.compressedSize);
  if (e.encrypted) {
    if (e.method === 99) throw new ZipError("AES 로 잠긴 zip 은 아직 읽지 못합니다(옛 zip 암호만)");
    if (e.flags & 0x40) throw new ZipError("강한 암호화(strong encryption) zip 은 읽지 못합니다");
    if (!password) throw new ZipPasswordError("비밀번호가 걸린 zip 입니다 — password 를 주세요");
    // 데이터 기술자(비트 3)가 있으면 확인 바이트는 수정 시각의 위 바이트, 없으면 CRC 의 위 바이트(APPNOTE 6.1.6)
    data = zipCryptoDecrypt(data, password, e.flags & 8 ? (e.modTime >>> 8) & 0xff : (e.crc >>> 24) & 0xff);
  }
  let out: Buffer;
  try {
    if (e.method === 0) out = Buffer.from(data);
    else if (e.method === 8) out = inflateRawSync(data, { maxOutputLength: Math.max(1, e.size) });
    else throw new ZipError(`이 압축 방식(${e.method})은 읽지 못합니다: ${e.name}`);
  } catch (err) {
    if (err instanceof ZipError) throw err;
    // 확인 바이트는 1/256 로 우연히 맞을 수 있다 — 그 뒤 풀기가 깨지면 비밀번호가 틀린 것
    if (e.encrypted) throw new ZipPasswordError("비밀번호가 틀렸습니다");
    throw new ZipError(`풀지 못했습니다(크기가 목록과 다르거나 깨짐): ${e.name}`);
  }
  if (out.length !== e.size || (crc32(out) >>> 0) !== e.crc) {
    if (e.encrypted) throw new ZipPasswordError("비밀번호가 틀렸습니다");
    throw new ZipError(`풀린 내용이 목록과 다릅니다(CRC): ${e.name}`);
  }
  return out;
}

// ── ZipCrypto(APPNOTE 6.1) ──

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
const crcByte = (crc: number, b: number) => (CRC_TABLE[(crc ^ b) & 0xff]! ^ (crc >>> 8)) >>> 0;

class ZipCryptoKeys {
  k0 = 0x12345678;
  k1 = 0x23456789;
  k2 = 0x34567890;
  constructor(password: Buffer) {
    for (const b of password) this.update(b);
  }
  update(b: number): void {
    this.k0 = crcByte(this.k0, b);
    this.k1 = (Math.imul((this.k1 + (this.k0 & 0xff)) >>> 0, 134775813) + 1) >>> 0;
    this.k2 = crcByte(this.k2, this.k1 >>> 24);
  }
  stream(): number {
    const t = (this.k2 | 2) & 0xffff;
    return (Math.imul(t, t ^ 1) >>> 8) & 0xff;
  }
}

/** 12바이트 암호 머리를 확인하고 뗀 나머지를 푼다 */
export function zipCryptoDecrypt(data: Buffer, password: string, check: number): Buffer {
  if (data.length < 12) throw new ZipError("암호 머리가 짧습니다");
  const keys = new ZipCryptoKeys(Buffer.from(password, "utf8"));
  const out = Buffer.allocUnsafe(data.length);
  for (let i = 0; i < data.length; i++) {
    const c = data[i]! ^ keys.stream();
    keys.update(c);
    out[i] = c;
  }
  if (out[11] !== check) throw new ZipPasswordError("비밀번호가 틀렸습니다");
  return out.subarray(12);
}

/** 시험·고정 자료용: 같은 방식으로 잠근다(머리 12바이트 중 마지막이 확인 바이트) */
export function zipCryptoEncrypt(plain: Buffer, password: string, check: number, head: Buffer = Buffer.alloc(11, 0x5a)): Buffer {
  const keys = new ZipCryptoKeys(Buffer.from(password, "utf8"));
  const src = Buffer.concat([head.subarray(0, 11), Buffer.from([check]), plain]);
  const out = Buffer.allocUnsafe(src.length);
  for (let i = 0; i < src.length; i++) {
    const p = src[i]!;
    out[i] = p ^ keys.stream();
    keys.update(p);
  }
  return out;
}
