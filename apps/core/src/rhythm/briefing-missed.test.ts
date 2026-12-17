// 브리핑·정리의 놓친 알림 단락 시험(O-65 D) — 지어낸 방·글.
import { describe, expect, it } from "vitest";
import type { MissedNotify } from "../phone-notify/reads.ts";
import { missedPrompt, missedRules } from "./briefing.ts";

const M: MissedNotify = {
  total: 9,
  rooms: [
    { roomId: 1, name: "김가짜", app: "카카오톡", isGroup: false, level: "high", count: 2, lines: ["내일 저녁 7시 어때?", "답 줘"] },
    { roomId: 2, name: "가짜 단톡", app: "카카오톡", isGroup: true, level: "normal", count: 6, lines: ["가: 사진 올렸어요"] },
    { roomId: 3, name: "가짜팀", app: "Gmail", isGroup: true, level: "normal", count: 1, lines: ["나: 회의 자료 공유"] },
    { roomId: 4, name: "네이버 메일", app: "네이버 메일", isGroup: false, level: "normal", count: 1, lines: ["주문 안내"] },
  ],
  more: 2,
  questions: [{ id: 5, room: "김가짜", sender: "", text: "내일 저녁 7시 어때?", at: "2030-03-04T01:00:00.000Z" }],
};

describe("놓친 알림 단락", () => {
  it("규칙 글: 머리 한 줄 + 앞 셋 방 펼침 + 물음", () => {
    expect(missedRules(M)).toEqual([
      "놓친 알림 9건 — 김가짜 2 · 가짜 단톡 6 · 가짜팀 1 · 네이버 메일 1 외 2곳.",
      "- 김가짜: 내일 저녁 7시 어때? / 답 줘",
      "- 가짜 단톡: 가: 사진 올렸어요",
      "- 가짜팀: 나: 회의 자료 공유",
      "답 기다리는 물음 1개 — 김가짜.",
    ]);
    expect(missedRules(undefined)).toEqual([]);
  });

  it("코치 재료: 방마다 한 줄 + 물음", () => {
    const p = missedPrompt(M).join("\n");
    expect(p).toContain("## 놓친 iPhone 알림 9건");
    expect(p).toContain("- 가짜 단톡(단톡) 6건: 가: 사진 올렸어요");
    expect(p).toContain("- 김가짜: 내일 저녁 7시 어때?");
  });
});
