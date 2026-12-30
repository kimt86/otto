import { describe, expect, it } from "vitest";
import { PidCheck, sameProcess, startOf } from "./claude-pid.ts";

const START = Date.parse("Mon Dec 28 14:11:33 2026 UTC");

describe("유령 pid 가리기", () => {
  it("시작 시각이 같아야 같은 프로세스다", () => {
    expect(sameProcess(START, { procStart: "Mon Dec 28 14:11:33 2026" })).toBe(true);
    expect(sameProcess(START + 60_000, { procStart: "Mon Dec 28 14:11:33 2026" })).toBe(false);
    expect(sameProcess(null, { procStart: "Mon Dec 28 14:11:33 2026" })).toBe(false);
  });
  it("procStart 가 없으면 적은 때보다 늦게 시작한 것만 남이다. 못 보면 산 것으로 둔다", () => {
    expect(sameProcess(START, { startedAt: START + 5000 })).toBe(true);
    expect(sameProcess(START + 60_000, { startedAt: START })).toBe(false);
    expect(sameProcess(undefined, { procStart: "Mon Dec 28 14:11:33 2026" })).toBe(true);
    expect(sameProcess(START, { procStart: "모르는 모양" })).toBe(true);
  });
  it("확인은 1분에 한 번만, 죽으면 바로 안다", () => {
    let asked = 0;
    let up = true;
    let now = 0;
    const c = new PidCheck({ exists: () => up, startOf: () => (asked++, START), now: () => now });
    const id = { procStart: "Mon Dec 28 14:11:33 2026" };
    expect(c.alive(7, id) && c.alive(7, id)).toBe(true);
    expect(asked).toBe(1);
    // 같은 pid 인데 파일이 다른 프로세스를 적었으면 다시 본다
    expect(c.alive(7, { procStart: "Tue Dec 29 00:00:00 2026" })).toBe(false);
    now = 61_000;
    c.alive(7, id);
    expect(asked).toBe(3);
    up = false;
    expect(c.alive(7, id)).toBe(false);
  });
  it("이 프로세스의 시작 시각을 읽고, 없는 pid 는 null", () => {
    const mine = startOf(process.pid);
    expect(Math.abs(Date.now() - process.uptime() * 1000 - (mine ?? 0))).toBeLessThan(5000);
    expect(startOf(2 ** 22 + 12345)).toBeNull();
  });
});
