import { getTextWidth } from "@evenrealities/pretext";
import { describe, expect, it } from "vitest";
import { recapBlock, wrapText } from "./text.ts";

/** 가운데 칸 글 폭(576 - 여백 4×2 - 여유 16) */
const W = 552;

describe("가운데 칸 글", () => {
  it("지금 대화 요점(0.3.13): 머리글 없이 요점 하나에 한 줄(indent 들여쓰기), lines 개까지, 넘치면 「…」, 폭 안", () => {
    const ind = "      ";
    expect(recapBlock(["견적 320만 원 합의", "다음 회의 화 3시"], W, 4, undefined, ind)).toEqual([`${ind}견적 320만 원 합의`, `${ind}다음 회의 화 3시`]);
    const long = recapBlock(["가".repeat(80), "둘", "셋", "넷", "다섯"], W, 4, undefined, ind);
    expect(long).toHaveLength(4);
    expect(long[0]!.endsWith("…")).toBe(true);
    for (const l of long) expect(getTextWidth(l)).toBeLessThanOrEqual(W);
  });

  it("긴 글 나누기: 띄어쓰기에서 끊고, 띄어쓰기 없는 긴 글도 폭 안에서 자른다", () => {
    const long = wrapText("가".repeat(100), W, 2);
    expect(long).toHaveLength(2);
    expect(long[1]!.endsWith("…")).toBe(true);
    for (const l of long) expect(getTextWidth(l)).toBeLessThanOrEqual(W);
    expect(wrapText("짧은 글", W, 3)).toEqual(["짧은 글"]);
    const words = wrapText("가나다라 ".repeat(60), W, 4);
    expect(words).toHaveLength(4);
    expect(words.at(-1)!.endsWith("…")).toBe(true);
  });
});
