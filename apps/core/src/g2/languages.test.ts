import { describe, expect, it } from "vitest";
import { DEFAULT_LANGS, LISTEN_LANGS, normalizeLangs } from "./languages.ts";
import { LANGUAGE_HINTS } from "./soniox.ts";

// Soniox 실시간 받아쓰기 지원 언어 코드(docs.soniox.com/stt/concepts/supported-languages, 11-06 확인 — 60개)
const SONIOX = "af sq ar az eu be bn bs bg ca zh hr cs da nl en et fi fr gl de el gu he hi hu id it ja kn kk ko lv lt mk ms ml mr no fa pl pt pa ro ru sr sk sl es sw sv tl ta te th tr uk ur vi cy".split(" ");

describe("들릴 수 있는 언어(11-06)", () => {
  it("후보 11개(한국어 + 많이 쓰는 언어)는 모두 Soniox 지원, 기본은 한국어·영어", () => {
    expect(SONIOX).toHaveLength(60);
    expect(LISTEN_LANGS).toHaveLength(11);
    for (const l of LISTEN_LANGS) expect(SONIOX, l.code).toContain(l.code);
    expect(new Set(LISTEN_LANGS.map((l) => l.code)).size).toBe(11);
    expect(DEFAULT_LANGS).toEqual(["ko", "en"]);
    expect(LANGUAGE_HINTS).toEqual(["ko", "en"]);
  });

  it("읽기: 후보만·후보 차례·겹침 없이, 하나도 없으면 null", () => {
    expect(normalizeLangs(["ja", "ko", "xx", "ja"])).toEqual(["ko", "ja"]);
    expect(normalizeLangs("en,ko")).toEqual(["ko", "en"]);
    expect(normalizeLangs("")).toBeNull();
    expect(normalizeLangs([])).toBeNull();
    expect(normalizeLangs(["xx", 3])).toBeNull();
    expect(normalizeLangs(null)).toBeNull();
    expect(normalizeLangs({})).toBeNull();
  });
});
