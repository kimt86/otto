// 보관함 암호 시험(U24): AES-256-GCM 왕복, 다른 열쇠·판·망가진 암호문은 실패, 열쇠 글자·복구 문구 왕복. 열쇠는 시험에서 만든 무작위 값.
import { describe, expect, it } from "vitest";
import { decrypt, encrypt, formatKey, fromRecoveryPhrase, generateKey, keyFingerprint, parseKey, toRecoveryPhrase, VaultDecryptError, VaultKeyFormatError } from "./crypto.ts";

describe("보관함 암호", () => {
  it("같은 열쇠로 열면 평문이 나오고, 암호문에 평문이 없다", () => {
    const k = generateKey();
    const plain = "가짜-비밀-값-1234";
    const s = encrypt(k, plain);
    expect(s.ciphertext.toString("utf8")).not.toContain("가짜");
    expect(s.iv.length).toBe(12);
    expect(s.tag.length).toBe(16);
    expect(decrypt(k, s)).toBe(plain);
    // 같은 평문도 iv 가 달라 암호문이 다르다
    expect(encrypt(k, plain).ciphertext.equals(s.ciphertext)).toBe(false);
  });

  it("다른 열쇠·다른 판·망가진 암호문은 실패한다", () => {
    const k = generateKey();
    const s = encrypt(k, "가짜 값");
    expect(() => decrypt(generateKey(), s)).toThrow(VaultDecryptError);
    expect(() => decrypt({ version: 2, key: k.key }, s)).toThrow(VaultDecryptError);
    const broken = { ...s, ciphertext: Buffer.from(s.ciphertext) };
    broken.ciphertext[0] = broken.ciphertext[0]! ^ 1;
    expect(() => decrypt(k, broken)).toThrow(VaultDecryptError);
    expect(() => decrypt(k, { ...s, tag: Buffer.alloc(16) })).toThrow(VaultDecryptError);
  });

  it("열쇠 글자 왕복, 틀린 모양은 값 없이 거절", () => {
    const k = generateKey();
    const s = formatKey(k);
    expect(s).toMatch(/^v1:[A-Za-z0-9+/]{43}=$/);
    const back = parseKey(s);
    expect(back.version).toBe(1);
    expect(back.key.equals(k.key)).toBe(true);
    for (const bad of ["", "v1:짧음", "1:" + k.key.toString("base64"), `v1:${Buffer.alloc(16).toString("base64")}`]) {
      expect(() => parseKey(bad)).toThrow(VaultKeyFormatError);
    }
    try {
      parseKey("v1:abc");
    } catch (e) {
      expect((e as Error).message).not.toContain("abc");
    }
  });

  it("복구 문구 왕복 — 소문자·빈칸·헷갈리는 글자를 받고, 한 글자 틀리면 거절", () => {
    const k = generateKey();
    const p = toRecoveryPhrase(k);
    expect(p).toMatch(/^OTTO1(-[0-9A-HJKMNP-TV-Z]{1,5}){11}$/);
    expect(p).not.toContain(k.key.toString("base64"));
    expect(fromRecoveryPhrase(p).key.equals(k.key)).toBe(true);
    expect(fromRecoveryPhrase(`  ${p.toLowerCase().replace(/-/g, " - ")}\n`).key.equals(k.key)).toBe(true);
    const zeroOne = p.replace(/0/g, "O").replace(/1/g, "l");
    expect(fromRecoveryPhrase(zeroOne.replace(/^OTTOl/, "OTTO1")).key.equals(k.key)).toBe(true);
    // 마지막 묶음 첫 글자 바꾸기 → 검사 바이트가 안 맞음
    const i = p.lastIndexOf("-") + 1;
    const wrong = p.slice(0, i) + (p[i] === "A" ? "B" : "A") + p.slice(i + 1);
    expect(() => fromRecoveryPhrase(wrong)).toThrow(VaultKeyFormatError);
    expect(() => fromRecoveryPhrase("hello")).toThrow(VaultKeyFormatError);
  });

  it("열쇠 지문은 열쇠마다 다르고 열쇠 글자를 담지 않는다", () => {
    const a = generateKey();
    const b = generateKey();
    expect(keyFingerprint(a)).toMatch(/^[0-9a-f]{16}$/);
    expect(keyFingerprint(a)).toBe(keyFingerprint({ version: 1, key: Buffer.from(a.key) }));
    expect(keyFingerprint(a)).not.toBe(keyFingerprint(b));
  });
});
