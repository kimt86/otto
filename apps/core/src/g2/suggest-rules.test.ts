import { describe, expect, it } from "vitest";
import { commitmentRule, sentenceAt } from "./suggest-rules.ts";

describe("들은 제안 1차 규칙", () => {
  it.each([
    ["목요일까지 시안 보내기로 했어", ["deadline", "promise", "todo"]],
    ["네, 그럼 목요일까지 시안 보내 드릴게요", ["deadline", "promise", "todo"]],
    ["내일 오전에 엄마한테 전화해야 돼", ["todo"]],
    ["잊지 말고 우유 사 와", ["remind"]],
    ["다음 주 화요일 3시에 미팅 잡자", ["todo"]],
    ["보고서 마감이 금요일이에요", ["deadline"]],
    ["3시 전에 회의실 예약해 줘", ["deadline", "todo"]],
    ["I'll send the draft by Friday", ["deadline", "promise", "todo"]],
  ])("걸림: %s", (text, rules) => {
    expect(commitmentRule(text)?.rules).toEqual(rules);
  });

  it.each([
    "오늘 날씨 진짜 좋다",
    "어제 그 영화 봤어? 완전 재밌더라",
    "점심 뭐 먹을까",
    "응 그래 맞아",
    "지금까지 재밌었어요",
    "메일 보냈어",
    "아 진짜 배고프다",
    "커피 한잔 하실래요?",
    "주말에 뭐 했어?",
    "그게 그렇게 된 거구나",
    "that movie was really good",
  ])("잡담은 안 걸림: %s", (text) => {
    expect(commitmentRule(text)).toBeNull();
  });

  it("걸린 곳의 한 문장만 고른다", () => {
    const text = "아 그거요. 그럼 목요일까지 시안 보내 드릴게요. 감사합니다!";
    const hit = commitmentRule(text)!;
    expect(sentenceAt(text, hit.at)).toBe("그럼 목요일까지 시안 보내 드릴게요.");
    expect(sentenceAt("마침표 없는 한 문장", 3)).toBe("마침표 없는 한 문장");
  });
});
