import { describe, expect, it } from "vitest";
import { ruleVerdict, wordCount } from "./relevance-rules.ts";

const v = (...texts: string[]) => ruleVerdict(texts);

describe("폐기 판단 규칙(Omi + 한국어)", () => {
  it("한국어 추임새·인사뿐이면 버린다(길이와 상관없이)", () => {
    expect(v("응.", "아, 그래요?", "음음", "ㅋㅋㅋ")).toEqual(["discard", "filler_only"]);
    expect(v("안녕하세요.", "네, 감사합니다.")).toEqual(["discard", "filler_only"]);
    expect(v(...Array(60).fill("어어 그래 맞아"))).toEqual(["discard", "filler_only"]);
  });

  it("네·예·아니요 단독은 대답이라 모델로", () => {
    expect(v("네.")[0]).toBeNull();
    expect(v("아니요.")[0]).toBeNull();
    expect(v("yes")[0]).toBeNull();
  });

  it("내용어·숫자가 하나라도 있으면 규칙으로 버리지 않는다", () => {
    expect(v("응, 엄마한테 전화해")).toEqual([null, "korean_content"]);
    expect(v("네, 3시요")).toEqual([null, "ambiguous"]);
    expect(v("파크 하얏트 호텔.")[0]).toBeNull();
  });

  it("분명한 '잊지 마·메모해'는 남긴다", () => {
    expect(v("아 그거 잊지 말고 챙겨")).toEqual(["keep", "explicit_reminder"]);
    expect(v("내일 일정에 넣어 줘")).toEqual(["keep", "explicit_reminder"]);
    expect(v("remind me to call Sarah")).toEqual(["keep", "explicit_reminder"]);
  });

  it("마이크 시험은 버린다", () => {
    expect(v("마이크 테스트 하나 둘 셋")).toEqual(["discard", "mic_check"]);
    expect(v("아아 마이크 들려요?")).toEqual(["discard", "mic_check"]);
    expect(v("testing one two three")).toEqual(["discard", "mic_check"]);
  });

  it("길면(100어절 넘게) 모델 없이 남긴다", () => {
    const long = Array(120).fill("회의").join(" ");
    expect(wordCount([long])).toBe(120);
    expect(v(long)).toEqual(["keep", "substantial_length"]);
  });

  it("영어: Omi 규칙 그대로 — 기능어뿐이면 버리고, 문장 중간 대문자(이름)는 막는다", () => {
    expect(v("yeah okay sure")).toEqual(["discard", "filler_only"]);
    expect(v("i think so too")).toEqual(["discard", "no_content_words"]);
    expect(v("i think Mark said so")[0]).toBeNull();
    expect(v("buy milk")).toEqual([null, "ambiguous"]);
  });

  it("빈 글은 버리고, 못 읽는 글자는 모델로", () => {
    expect(v("", "  ")).toEqual(["discard", "empty_transcript"]);
    expect(v("我们明天开会")).toEqual([null, "non_latin_content"]);
    expect(v("嗯嗯", "好的")).toEqual(["discard", "filler_only"]);
  });
});
