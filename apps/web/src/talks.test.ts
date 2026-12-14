// 하루 대화 기록 계산(talks.ts — F1-4): 날짜 글·오늘/어제, 첫 문장, 대화 묶음 → 줄. 시험 자료는 모두 가짜.
import { describe, expect, it } from "vitest";
import type { GlanceTalk } from "./api.ts";
import { sayText } from "./talk-lines.ts";
import { dayRel, dayShort, dayTitle, isDay, kstDay, talkLines, talksSay } from "./talks.ts";

const NOW = Date.parse("2026-10-24T05:30:00.000Z"); // 14:30 KST 토요일

const talk = (o: Partial<GlanceTalk> = {}): GlanceTalk => ({
  id: 38,
  startedAt: "2026-10-24T01:12:00.000Z",
  endedAt: "2026-10-24T01:41:00.000Z",
  conversations: 1,
  segments: 40,
  chars: 900,
  state: "done",
  summary: "다음 달 4일 새 장비가 들어온다.",
  summaryState: "ready",
  counts: { points: 2, decisions: 1, todos: 1, questions: 0, hints: 2 },
  ...o,
});

describe("날짜 글", () => {
  it("짧은 날짜·긴 날짜·오늘/어제·한국 날짜", () => {
    expect(dayShort("2026-10-28")).toBe("10/28(수)");
    expect(dayShort("2027-01-24")).toBe("1/24(일)");
    expect(dayTitle("2026-10-26")).toBe("10월 26일 월요일");
    expect(dayTitle("2026-10-24")).toBe("10월 24일 토요일");
    expect(dayRel("2026-10-24", NOW)).toBe("today");
    expect(dayRel("2026-10-23", NOW)).toBe("yesterday");
    expect(dayRel("2026-10-20", NOW)).toBeNull();
    expect(isDay("2026-10-26")).toBe(true);
    expect(isDay("2026-10")).toBe(false);
    // 한국 자정 직후(UTC 로는 전날)
    expect(kstDay(Date.parse("2026-10-23T15:10:00.000Z"))).toBe("2026-10-24");
  });
});

describe("첫 문장(talksSay — 코드가 만든다)", () => {
  it("오늘·어제·다른 날, 0개", () => {
    expect(sayText(talksSay({ date: "2026-10-24", rel: "today", count: 5 }))).toBe("오늘 대화 5개를 들었습니다.");
    expect(talksSay({ date: "2026-10-24", rel: "today", count: 5 })[1]).toEqual({ text: "5개", tone: "accent" });
    expect(sayText(talksSay({ date: "2026-10-24", rel: "today", count: 0 }))).toBe("오늘은 아직 들은 대화가 없습니다.");
    expect(sayText(talksSay({ date: "2026-10-23", rel: "yesterday", count: 1 }))).toBe("어제 대화 1개를 들었습니다.");
    expect(sayText(talksSay({ date: "2026-10-20", rel: null, count: 2 }))).toBe("10월 20일 화요일에 대화 2개를 들었습니다.");
    expect(sayText(talksSay({ date: "2026-10-20", rel: null, count: 0 }))).toBe("10월 20일 화요일에는 들은 대화가 없습니다.");
  });
});

describe("대화 묶음 → 줄(talkLines)", () => {
  it("새 것부터 — 시각·길이·한 줄 요약·힌트 수·상세 주소", () => {
    const later = talk({ id: 80, startedAt: "2026-10-24T03:05:00.000Z", endedAt: "2026-10-24T03:08:00.000Z", summary: "금요일 15:00\n가능하다고 함", counts: null });
    expect(talkLines([talk(), later])).toEqual([
      { key: 80, at: "12:05", took: "3분", text: "금요일 15:00 가능하다고 함", dim: false, hints: 0, href: "#/heard/talks/80" },
      { key: 38, at: "10:12", took: "29분", text: "다음 달 4일 새 장비가 들어온다.", dim: false, hints: 2, href: "#/heard/talks/38" },
    ]);
  });
  it("요약 전·이어지는 중은 상태 글(흐리게), 이어지는 중 길이는 「지금」", () => {
    const [live] = talkLines([talk({ state: "live", summary: null, summaryState: "pending" })]);
    expect(live).toMatchObject({ took: "지금", text: "이어지는 중 — 끝나면 요점을 붙일게요", dim: true });
    const [short] = talkLines([talk({ summary: null, summaryState: "short", segments: 3 })]);
    expect(short).toMatchObject({ text: "짧은 대화, 3문장", dim: true });
  });
});
