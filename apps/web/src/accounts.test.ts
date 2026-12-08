import { describe, expect, it } from "vitest";
import { accountMark, accountUsageLine, otherShort, otherTitle, shortName, weeklyFull } from "./accounts.ts";

const at = "2026-11-01T13:00:00.000Z";
describe("계정 글자", () => {
  it("표지·짧은 이름", () => {
    expect([0, 1].map(accountMark)).toEqual(["A", "B"]);
    expect(shortName("acct-beta@example.com")).toBe("acct-beta");
  });
  it("사용량 한 줄: 5시간·7일·크레딧(켜진 때만), 못 읽으면 확인 안 됨", () => {
    const credits = { enabled: true, usedMinor: 4809, limitMinor: null, currency: "USD", at };
    expect(accountUsageLine({ fiveHour: { percent: 37.4 }, sevenDay: { percent: 100 }, credits, at }, Date.parse(at))).toBe("5시간 37%, 7일 100%, 크레딧 $48.09");
    expect(accountUsageLine({ fiveHour: { percent: 1 }, sevenDay: null, credits: { ...credits, enabled: false }, at }, Date.parse(at))).toBe("5시간 1%, 7일 확인 안 됨, 크레딧 꺼짐");
    expect(accountUsageLine({ fiveHour: null, sevenDay: null, credits: null, at: null })).toBe("사용량 확인 안 됨");
    // 오래된 숫자는 나이를 붙인다(10분부터)
    const u = { fiveHour: { percent: 1 }, sevenDay: { percent: 47 }, credits: null, at };
    expect(accountUsageLine(u, Date.parse(at) + 9 * 60_000)).toBe("5시간 1%, 7일 47%");
    expect(accountUsageLine(u, Date.parse(at) + 50 * 60_000)).toBe("5시간 1%, 7일 47%, 50분 전");
    expect(accountUsageLine(u, Date.parse(at) + 130 * 60_000)).toBe("5시간 1%, 7일 47%, 2시간 전");
  });
  it("5시간 제한이 없는 계정(울트라)은 「5시간」 없이, 못 읽은 계정은 그대로 확인 안 됨", () => {
    expect(accountUsageLine({ fiveHour: null, noFiveHour: true, sevenDay: { percent: 17 }, credits: null, at }, Date.parse(at))).toBe("7일 17%");
    expect(accountUsageLine({ fiveHour: null, sevenDay: { percent: 17 }, credits: null, at }, Date.parse(at))).toBe("5시간 확인 안 됨, 7일 17%");
    expect(otherTitle({ email: "a@x", fiveHour: null, noFiveHour: true, sevenDay: { percent: 17 }, at })).toBe("a@x — 7일 17%");
    expect(otherTitle({ email: "b@x", fiveHour: { percent: 2 }, sevenDay: { percent: 3 }, at })).toBe("b@x — 5시간 2%, 7일 3%");
    expect(otherTitle({ email: "b@x", fiveHour: null, sevenDay: null, at: null })).toBe("b@x — 5시간 확인 안 됨, 확인 안 됨");
  });
  it("다른 계정 짧게·다 찼나", () => {
    expect(otherShort({ sevenDay: { percent: 0 }, at })).toBe("7일 0%");
    expect(otherShort({ sevenDay: null, at: null })).toBe("확인 안 됨");
    expect(weeklyFull({ sevenDay: { percent: 100 } })).toBe(true);
    expect(weeklyFull({ sevenDay: null })).toBe(false);
  });
});
