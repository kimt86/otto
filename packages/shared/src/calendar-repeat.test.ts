// 일정 반복·기간 펼치기 시험 — 모모 나날로그 lib calendar/calendar.test.ts 「반복」 시험을 OTTO 반복 값으로 옮김(G1-2).
import { describe, expect, it } from "vitest";
import { addDays, occurrences, repeatCode, spanOn, spansIn } from "./calendar-repeat.ts";

describe("반복 펼치기", () => {
  it("매주·매달·매년, 없는 날은 건너뛴다(모모 시험 그대로)", () => {
    expect(occurrences("2026-10-05", "weekly", "2026-10-01", "2026-10-31")).toEqual(["2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26"]);
    expect(occurrences("2026-01-31", "monthly", "2026-01-01", "2026-05-31")).toEqual(["2026-01-31", "2026-03-31", "2026-05-31"]);
    expect(occurrences("2000-03-15", "yearly", "2026-01-01", "2026-12-31")).toEqual(["2026-03-15"]);
    expect(occurrences("2026-10-05", "", "2026-10-01", "2026-10-31")).toEqual(["2026-10-05"]);
    expect(occurrences("2026-12-05", "weekly", "2026-10-01", "2026-10-31")).toEqual([]);
  });
  it("화면 글(매주·매달·매년)도 받는다, 모르는 값은 반복 없음", () => {
    expect(repeatCode("매주")).toBe("weekly");
    expect(repeatCode("monthly")).toBe("monthly");
    expect(repeatCode("격주")).toBeNull();
    expect(occurrences("2026-10-05", "매주", "2026-10-10", "2026-10-20")).toEqual(["2026-10-12", "2026-10-19"]);
  });
  it("오래된 매주 일정도 범위 근처에서 바로 시작한다", () => {
    expect(occurrences("2001-01-01", "weekly", "2026-12-07", "2026-12-13")).toEqual(["2026-12-07"]); // 월요일
  });
  it("2월 29일 매년은 윤년만", () => {
    expect(occurrences("2024-02-29", "yearly", "2025-01-01", "2028-12-31")).toEqual(["2028-02-29"]);
  });
});

describe("기간·반복 번", () => {
  it("여러 날 일정은 앞에서 시작해도 이 범위에 걸치면 든다", () => {
    expect(spansIn({ date: "2026-09-29", endDate: "2026-10-02" }, "2026-10-01", "2026-10-31")).toEqual([{ start: "2026-09-29", end: "2026-10-02" }]);
    expect(spanOn({ date: "2026-12-10", endDate: "2026-12-12" }, "2026-12-11")).toEqual({ start: "2026-12-10", end: "2026-12-12" });
    expect(spanOn({ date: "2026-12-10", endDate: "2026-12-12" }, "2026-12-13")).toBeNull();
  });
  it("종료일이 시작일보다 빠르거나 없으면 하루", () => {
    expect(spanOn({ date: "2026-12-10", endDate: "2026-12-01" }, "2026-12-10")).toEqual({ start: "2026-12-10", end: "2026-12-10" });
    expect(spanOn({ date: "2026-12-10", endDate: null }, "2026-12-11")).toBeNull();
  });
  it("반복 기간 일정은 번마다 같은 길이", () => {
    const e = { date: "2026-11-30", endDate: "2026-12-01", repeat: "weekly" }; // 월~화
    expect(spanOn(e, "2026-12-08")).toEqual({ start: "2026-12-07", end: "2026-12-08" });
    expect(spanOn(e, "2026-12-09")).toBeNull();
    expect(spanOn(e, "2026-11-29")).toBeNull(); // 시작일 앞
  });
  it("날짜가 아니면 없음", () => {
    expect(spansIn({ date: "" }, "2026-12-01", "2026-12-31")).toEqual([]);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});
