// 주인 시간대(O-51 ②-2a): 웹의 서울 고정(+9시간)을 걷어 낸 곳들 — 서울(기본)이면 옛 값 그대로, 뉴욕이면 그곳 날짜·시각.
import { setOwnerTimeZone } from "@otto/shared/tz";
import { afterEach, describe, expect, it } from "vitest";
import { routineTime } from "./errands-model.ts";
import { dayHead, hhmm } from "./otto/conversation-model.ts";
import { kstNow, kstToday } from "./shell/route-line.ts";
import { remindIso, remindParts } from "./today/todo-model.ts";
import { kstDate, kstMinute } from "./today/today-model.ts";
import { clockText, resetClock, resetShort } from "./usage.ts";

afterEach(() => void setOwnerTimeZone(null));

// 2026-12-15 03:30Z = 서울 12/15 12:30 · 뉴욕 12/14 22:30
const AT = Date.parse("2026-12-15T03:30:00Z");

describe("서울(기본) — 옛 +9시간 셈과 같은 값", () => {
  it("오늘·지금·할 일 알림 두 칸", () => {
    expect([kstDate(AT), kstToday(AT), kstNow(AT)]).toEqual(["2026-12-15", "2026-12-15", "12:30"]);
    expect(kstMinute(AT)).toBe(12 * 60 + 30);
    expect(remindIso("2026-12-08", "09:00", "2026-12-01")).toBe("2026-12-08T09:00:00+09:00");
    expect(remindIso("", "09:00", "2026-12-01")).toBe("2026-12-01T09:00:00+09:00");
    expect(remindParts("2026-12-08T00:00:00Z")).toEqual({ date: "2026-12-08", time: "09:00" });
  });

  it("사용량 초기화 시각·대화 날 머리", () => {
    expect(clockText("2026-12-15T05:05:00Z", AT)).toBe("14:05");
    expect(resetClock("2026-12-15T07:20:00Z", AT)).toBe("오늘 오후 4:20");
    expect(resetShort("2026-12-16T00:00:00Z", AT)).toBe("내일 9:00");
    expect(hhmm("2026-12-15T00:05:00Z")).toBe("09:05");
    expect(dayHead("2026-12-14T03:00:00Z", AT)).toBe("어제");
    expect(routineTime("2026-12-15T05:00:00Z", AT)).toContain("14:00");
  });
});

describe("America/New_York — 그곳 날짜·시각(서머타임 포함)", () => {
  it("오늘·지금·할 일 알림 두 칸", () => {
    setOwnerTimeZone("America/New_York");
    expect([kstDate(AT), kstToday(AT), kstNow(AT)]).toEqual(["2026-12-14", "2026-12-14", "22:30"]);
    expect(kstMinute(AT)).toBe(22 * 60 + 30);
    expect(remindIso("2026-12-08", "09:00", "2026-12-01")).toBe("2026-12-08T09:00:00-05:00");
    expect(remindIso("2026-07-01", "09:00", "2026-12-01")).toBe("2026-07-01T09:00:00-04:00");
    expect(remindParts("2026-12-08T14:00:00Z")).toEqual({ date: "2026-12-08", time: "09:00" });
  });

  it("사용량 초기화 시각·대화 날 머리", () => {
    setOwnerTimeZone("America/New_York");
    expect(clockText("2026-12-15T04:05:00Z", AT)).toBe("23:05");
    expect(resetClock("2026-12-15T14:00:00Z", AT)).toBe("내일 오전 9:00");
    expect(resetShort("2026-12-15T04:30:00Z", AT)).toBe("23:30");
    expect(hhmm("2026-12-15T00:05:00Z")).toBe("19:05");
    expect(dayHead("2026-12-14T03:00:00Z", AT)).toBe("어제");
    expect(routineTime("2026-12-15T04:00:00Z", AT)).toContain("23:00");
  });
});
