// 주인 시간대(O-51 ②-1): 서울은 옛 +9시간 고정 셈과 같고, 다른 시간대는 Intl 로 서머타임까지 맞는다.
import { afterEach, describe, expect, it } from "vitest";
import { dayBounds, isoOffset, isTimeZone, localDay, localDayNumber, localHm, localHms, localIso, ownerTimeZone, setOwnerTimeZone, tzLabel, tzOffsetMs, wallClock, zonedIso, zonedMs } from "./tz.ts";

afterEach(() => void setOwnerTimeZone(null));

describe("주인 시간대", () => {
  it("기본은 Asia/Seoul — 옛 +09:00 셈과 같다", () => {
    expect(ownerTimeZone()).toBe("Asia/Seoul");
    const KST = 9 * 3600_000;
    for (const ms of [Date.parse("2026-12-14T14:59:59Z"), Date.parse("2026-12-14T15:00:00Z"), Date.parse("2026-03-08T07:30:00Z")]) {
      expect(localDay(ms)).toBe(new Date(ms + KST).toISOString().slice(0, 10));
      expect(localHm(ms)).toBe(new Date(ms + KST).toISOString().slice(11, 16));
      expect(wallClock(ms).getTime()).toBe(ms + KST);
    }
    expect(zonedMs("2026-12-14", "09:30")).toBe(Date.parse("2026-12-14T09:30:00+09:00"));
    expect(dayBounds("2026-12-31")).toEqual([Date.parse("2026-12-31T00:00:00+09:00"), Date.parse("2027-01-01T00:00:00+09:00")]);
    expect(isoOffset(Date.now())).toBe("+09:00");
  });

  it("다른 시간대 — 서머타임 앞뒤", () => {
    expect(setOwnerTimeZone("America/New_York")).toBe(true);
    // 2026-03-08 미국 서머타임 시작(02:00 → 03:00)
    expect(tzOffsetMs(Date.parse("2026-03-08T06:00:00Z"))).toBe(-5 * 3600_000);
    expect(tzOffsetMs(Date.parse("2026-03-08T08:00:00Z"))).toBe(-4 * 3600_000);
    expect(zonedMs("2026-07-01", "09:00")).toBe(Date.parse("2026-07-01T09:00:00-04:00"));
    expect(zonedMs("2026-12-01", "09:00")).toBe(Date.parse("2026-12-01T09:00:00-05:00"));
    expect(localDay(Date.parse("2026-12-02T04:59:00Z"))).toBe("2026-12-01");
    expect(isoOffset(Date.parse("2026-07-01T12:00:00Z"))).toBe("-04:00");
    const [a, b] = dayBounds("2026-03-08");
    expect((b - a) / 3600_000).toBe(23);
  });

  it("틀린 이름은 받지 않는다", () => {
    expect(isTimeZone("Mars/Base")).toBe(false);
    expect(setOwnerTimeZone("Mars/Base")).toBe(false);
    expect(ownerTimeZone()).toBe("Asia/Seoul");
    expect(isTimeZone("Europe/Berlin")).toBe(true);
  });
});

describe("덧붙인 도우미(O-51 ②-2a)", () => {
  const KST = 9 * 3600_000;
  it("서울 — 옛 +9시간 글과 같다", () => {
    for (const ms of [Date.parse("2026-12-14T14:59:59Z"), Date.parse("2026-12-14T15:00:00Z")]) {
      expect(localHms(ms)).toBe(new Date(ms + KST).toISOString().slice(11, 19));
      expect(localDayNumber(ms)).toBe(Math.floor((ms + KST) / 86_400_000));
      expect(localIso(ms)).toBe(`${new Date(ms + KST).toISOString().slice(0, 19)}+09:00`);
    }
    expect(zonedIso("2026-12-08", "09:00")).toBe("2026-12-08T09:00:00+09:00");
    expect(tzLabel()).toBe("KST");
  });
  it("뉴욕 — 그곳 벽시계·오프셋·이름", () => {
    setOwnerTimeZone("America/New_York");
    const ms = Date.parse("2026-12-02T04:59:30Z");
    expect(localHms(ms)).toBe("23:59:30");
    expect(localDayNumber(ms)).toBe(Math.floor(Date.parse("2026-12-01T00:00:00Z") / 86_400_000));
    expect(localIso(ms)).toBe("2026-12-01T23:59:30-05:00");
    expect(zonedIso("2026-07-01", "09:00")).toBe("2026-07-01T09:00:00-04:00");
    expect(tzLabel()).toBe("America/New_York");
  });
});
