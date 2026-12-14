// 비밀 보관함 암호(U24, docs/decisions.md O-16): AES-256-GCM(node:crypto). DB 에는 암호문·iv·tag·열쇠 판만 둔다.
// 열쇠는 Keychain otto-vault-key 에 글자 "v<판>:<base64 32바이트>" 로 있다(SecretStore 값 — keychain.ts 가 그 글자를 다시 base64 로 담는다).
// 이 파일은 core(vault/service.ts)와 사용자가 돌리는 scripts/vault-key.mjs 가 같이 쓴다 — 노드 타입 지우기로 바로 import 되게
// 지워지는 TS 문법만 쓴다(enum·생성자 매개변수 속성 없음).
//
// 복구 문구(열쇠 백업, docs/open-items.md 「비밀 보관함 열쇠 백업」): "OTTO<판>-" + Crockford base32(열쇠 32바이트 + 검사 2바이트)를
// 다섯 글자씩 '-' 로 끊은 것. 종이에 옮겨 적기 쉽게 헷갈리는 글자(I·L·O·U)가 없고, 읽을 때 I·L→1, O→0 으로 받는다.
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** Keychain 비밀값 이름 */
export const VAULT_KEY_NAME = "otto-vault-key";
/** 지금 만드는 열쇠 판 */
export const VAULT_KEY_VERSION = 1;
const KEY_BYTES = 32;
const IV_BYTES = 12;
const CHECK_BYTES = 2;
/** 암호문을 이 보관함·이 판에 묶는 추가 인증 자료(다른 곳에 옮겨 붙인 암호문은 안 열림) */
const aad = (version: number) => Buffer.from(`otto-vault:v${version}`, "utf8");

export interface VaultKey {
  version: number;
  key: Buffer;
}

export interface Sealed {
  ciphertext: Buffer;
  iv: Buffer;
  tag: Buffer;
  keyVersion: number;
}

/** 열쇠 모양이 틀림(Keychain 값이 망가짐 등) */
export class VaultKeyFormatError extends Error {}
/** 열 수 없음(다른 열쇠·망가진 암호문·판이 다름). versions: 판이 다를 때 — 화면 글은 vault/service.ts 가 다시 만든다 */
export class VaultDecryptError extends Error {
  versions?: { value: number; key: number };
}

/** 새 열쇠(무작위 32바이트) */
export function generateKey(version = VAULT_KEY_VERSION, rand: (n: number) => Buffer = randomBytes): VaultKey {
  const key = rand(KEY_BYTES);
  if (key.length !== KEY_BYTES) throw new VaultKeyFormatError("무작위 바이트 길이가 틀림"); // i18n-ignore — 열쇠 모양 오류: 운영 CLI(scripts/vault-key.mjs) 글, API 는 bad_key 로 바꿔 냄
  return { version, key: Buffer.from(key) };
}

/** 열쇠 → Keychain 에 둘 글자 */
export function formatKey(k: VaultKey): string {
  return `v${k.version}:${k.key.toString("base64")}`;
}

/** Keychain 글자 → 열쇠. 모양이 틀리면 VaultKeyFormatError(값은 메시지에 넣지 않는다) */
export function parseKey(s: string): VaultKey {
  const m = /^v(\d{1,4}):([A-Za-z0-9+/]{43}=)$/.exec(s.trim());
  if (!m) throw new VaultKeyFormatError("열쇠 모양이 틀려요(v<판>:<base64 32바이트>)"); // i18n-ignore — 열쇠 모양 오류: 운영 CLI(scripts/vault-key.mjs) 글, API 는 bad_key 로 바꿔 냄
  const key = Buffer.from(m[2]!, "base64");
  if (key.length !== KEY_BYTES) throw new VaultKeyFormatError("열쇠 길이가 32바이트가 아니에요"); // i18n-ignore — 열쇠 모양 오류: 운영 CLI(scripts/vault-key.mjs) 글, API 는 bad_key 로 바꿔 냄
  return { version: Number(m[1]), key };
}

/** 열쇠 지문(kv 에 두고 다른 열쇠로 바뀌었나 본다 — 열쇠 자체는 되살릴 수 없는 해시) */
export function keyFingerprint(k: VaultKey): string {
  return createHash("sha256").update("otto-vault-fp\0").update(String(k.version)).update("\0").update(k.key).digest("hex").slice(0, 16);
}

export function encrypt(k: VaultKey, plaintext: string): Sealed {
  const iv = randomBytes(IV_BYTES);
  const c = createCipheriv("aes-256-gcm", k.key, iv);
  c.setAAD(aad(k.version));
  const ciphertext = Buffer.concat([c.update(plaintext, "utf8"), c.final()]);
  return { ciphertext, iv, tag: c.getAuthTag(), keyVersion: k.version };
}

export function decrypt(k: VaultKey, s: Sealed): string {
  if (s.keyVersion !== k.version) {
    const e = new VaultDecryptError(`열쇠 판이 달라요(값 v${s.keyVersion}, 열쇠 v${k.version})`); // i18n-ignore — API 글은 vault/service.ts 가 t() 로 다시 냄(이 파일은 운영 CLI 도 node 로 바로 읽음)
    e.versions = { value: s.keyVersion, key: k.version };
    throw e;
  }
  try {
    const d = createDecipheriv("aes-256-gcm", k.key, s.iv);
    d.setAAD(aad(k.version));
    d.setAuthTag(s.tag);
    return Buffer.concat([d.update(s.ciphertext), d.final()]).toString("utf8");
  } catch {
    throw new VaultDecryptError("열 수 없어요(다른 열쇠이거나 암호문이 망가졌어요)"); // i18n-ignore — API 글은 vault/service.ts 가 t() 로 다시 냄(이 파일은 운영 CLI 도 node 로 바로 읽음)
  }
}

// ── 복구 문구 ─────────────────────────────

const B32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

function b32encode(buf: Buffer): string {
  let bits = 0;
  let acc = 0;
  let out = "";
  for (const b of buf) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(acc >>> (bits - 5)) & 31];
      bits -= 5;
    }
    acc &= (1 << bits) - 1;
  }
  if (bits > 0) out += B32[(acc << (5 - bits)) & 31];
  return out;
}

function b32decode(s: string): Buffer {
  let bits = 0;
  let acc = 0;
  const out: number[] = [];
  for (const ch of s) {
    const v = B32.indexOf(ch);
    if (v < 0) throw new VaultKeyFormatError("복구 문구에 쓸 수 없는 글자가 있어요"); // i18n-ignore — 열쇠 모양 오류: 운영 CLI(scripts/vault-key.mjs) 글, API 는 bad_key 로 바꿔 냄
    acc = (acc << 5) | v;
    bits += 5;
    if (bits >= 8) {
      out.push((acc >>> (bits - 8)) & 255);
      bits -= 8;
    }
    acc &= (1 << bits) - 1;
  }
  return Buffer.from(out);
}

const check = (key: Buffer) => createHash("sha256").update(key).digest().subarray(0, CHECK_BYTES);

/** 열쇠 → 복구 문구(예: OTTO1-XXXXX-XXXXX-… 11묶음) */
export function toRecoveryPhrase(k: VaultKey): string {
  const body = b32encode(Buffer.concat([k.key, check(k.key)]));
  const groups = body.match(/.{1,5}/g) ?? [];
  return [`OTTO${k.version}`, ...groups].join("-");
}

/** 복구 문구 → 열쇠. 빈칸·소문자·I/L/O 를 받아 주고, 검사 바이트가 틀리면 VaultKeyFormatError */
export function fromRecoveryPhrase(phrase: string): VaultKey {
  const p = phrase.trim().toUpperCase().replace(/\s+/g, "");
  const m = /^OTTO(\d{1,4})-([0-9A-Z-]+)$/.exec(p);
  if (!m) throw new VaultKeyFormatError("복구 문구는 OTTO<판>- 로 시작해요"); // i18n-ignore — 열쇠 모양 오류: 운영 CLI(scripts/vault-key.mjs) 글, API 는 bad_key 로 바꿔 냄
  const body = m[2]!.replace(/-/g, "").replace(/[IL]/g, "1").replace(/O/g, "0");
  const raw = b32decode(body);
  if (raw.length < KEY_BYTES + CHECK_BYTES) throw new VaultKeyFormatError("복구 문구가 짧아요"); // i18n-ignore — 열쇠 모양 오류: 운영 CLI(scripts/vault-key.mjs) 글, API 는 bad_key 로 바꿔 냄
  const key = raw.subarray(0, KEY_BYTES);
  const sum = raw.subarray(KEY_BYTES, KEY_BYTES + CHECK_BYTES);
  if (!timingSafeEqual(sum, check(key))) throw new VaultKeyFormatError("복구 문구 검사가 맞지 않아요(옮겨 적은 글자를 확인해 주세요)"); // i18n-ignore — 열쇠 모양 오류: 운영 CLI(scripts/vault-key.mjs) 글, API 는 bad_key 로 바꿔 냄
  return { version: Number(m[1]), key: Buffer.from(key) };
}
