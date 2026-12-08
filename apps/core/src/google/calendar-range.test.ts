// Google 일정 → 기록 캘린더 모양 시험(G1-2) — 모모 나날로그 lib calendar/calendar.test.ts 「구글 캘린더」 시험을 core 로 옮김(시각은 한국 시각으로).
import { describe, expect, it } from "vitest";
import { fromGoogle, rangeOf } from "./calendar-range.ts";

describe("Google 일정 → 달력 것", () => {
  it("종일 일정의 끝(다음 날)을 그날로, 취소·거절은 뺀다", () => {
    expect(fromGoogle({ id: "1", summary: "휴가", start: { date: "2026-10-20" }, end: { date: "2026-10-23" } })).toEqual({ id: "1", title: "휴가", start: "2026-10-20", end: "2026-10-22" });
    expect(fromGoogle({ id: "2", status: "cancelled", start: { date: "2026-10-20" } })).toBeNull();
    expect(fromGoogle({ id: "3", summary: "거절", start: { date: "2026-10-20" }, attendees: [{ self: true, responseStatus: "declined" }] })).toBeNull();
  });
  it("시각 일정은 한국 시각으로, 장소·링크(https 만)", () => {
    expect(fromGoogle({ id: "4", summary: "회의", location: "가짜 회의실", htmlLink: "https://calendar.example/4", start: { dateTime: "2026-10-20T06:00:00Z" }, end: { dateTime: "2026-10-20T07:30:00Z" } })).toEqual({
      id: "4",
      title: "회의",
      start: "2026-10-20",
      end: "2026-10-20",
      time: "15:00",
      endTime: "16:30",
      place: "가짜 회의실",
      href: "https://calendar.example/4",
    });
    expect(fromGoogle({ id: "5", htmlLink: "javascript:alert(1)", start: { dateTime: "2026-10-20T15:00:00+09:00" } })).toEqual({ id: "5", title: "(제목 없음)", start: "2026-10-20", end: "2026-10-20", time: "15:00", endTime: "15:00" });
  });
  it("자정에 끝나는 일정은 다음 날로 넘기지 않고, 밤을 넘는 일정은 두 날에 걸친다", () => {
    expect(fromGoogle({ id: "6", start: { dateTime: "2026-10-20T23:00:00+09:00" }, end: { dateTime: "2026-10-21T00:00:00+09:00" } })).toMatchObject({ start: "2026-10-20", end: "2026-10-20" });
    expect(fromGoogle({ id: "7", start: { dateTime: "2026-10-20T23:00:00+09:00" }, end: { dateTime: "2026-10-21T01:00:00+09:00" } })).toMatchObject({ start: "2026-10-20", end: "2026-10-21" });
  });
});

describe("범위", () => {
  it("한국 0시 ~ 끝 날 다음 0시, 62일까지", () => {
    expect(rangeOf("2026-12-01", "2026-12-31")).toEqual({ timeMin: "2026-11-30T15:00:00.000Z", timeMax: "2026-12-31T15:00:00.000Z" });
    expect(rangeOf("2026-12-31", "2026-12-01")).toContain("빠릅니다");
    expect(rangeOf("2026-12-01", "2027-02-01")).toContain("62일");
    expect(rangeOf("12/01", "2026-12-31")).toContain("YYYY-MM-DD");
  });
});
