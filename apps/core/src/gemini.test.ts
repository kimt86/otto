// 제미나이 사용량(O-53) — agy usage 꼴 읽기 · 바로 내고 뒤에서 읽기 · 실패 때 앞 값. 실제 CLI 는 부르지 않는다.
import { describe, expect, it } from "vitest";
import { GEMINI_STALE_MS, GeminiUsageService, parseAgyUsage } from "./gemini.ts";

const out = (week: number, five?: number) => ({
  command: {
    data: {
      groups: [
        { name: "Claude and GPT models", buckets: [{ window: "weekly", remaining_fraction: 0.1 }] },
        {
          name: "Gemini Models",
          buckets: [{ window: "weekly", remaining_fraction: week, reset_time: "2026-12-20T09:30:00Z" }, ...(five === undefined ? [] : [{ window: "5h", remaining_fraction: five }])],
        },
      ],
    },
  },
});

describe("parseAgyUsage", () => {
  it("제미나이 묶음만, 남은 몫 → 쓴 몫. 아직 안 써 초기화 때가 없으면 뺀다", () => {
    expect(parseAgyUsage(out(0.7, 1))).toEqual({ fiveHour: { percent: 0 }, sevenDay: { percent: 30, resetsAt: "2026-12-20T09:30:00Z" } });
    expect(parseAgyUsage(out(0.985))).toEqual({ fiveHour: null, sevenDay: { percent: 1.5, resetsAt: "2026-12-20T09:30:00Z" } });
  });
  it("꼴이 다르면 null", () => {
    for (const x of [null, {}, { command: { data: { groups: [] } } }, { command: { data: { groups: [{ name: "Gemini Models", buckets: [{ window: "5h" }] }] } } }]) expect(parseAgyUsage(x)).toBeNull();
  });
});

describe("GeminiUsageService", () => {
  it("아는 값을 바로 내고 뒤에서 읽는다 · 5분 안에는 다시 안 부름 · 실패하면 앞 값", async () => {
    const o = { now: Date.parse("2026-12-15T00:00:00Z"), calls: 0, fail: false };
    const kv: { v?: string } = {};
    const logs: string[] = [];
    const deps = { run: async () => (o.calls++, o.fail ? Promise.reject(new Error("x")) : out(0.7, 0.5)), load: () => kv.v, save: (v: string) => void (kv.v = v), now: () => o.now, log: (m: string) => void logs.push(m) };
    const svc = new GeminiUsageService(deps);
    expect(svc.view()).toMatchObject({ available: true, sevenDay: null, refreshing: true });
    await svc.refreshIfStale();
    expect(svc.view()).toMatchObject({ fiveHour: { percent: 50 }, noFiveHour: false, at: "2026-12-15T00:00:00.000Z", refreshing: false, failed: false });
    expect(o.calls).toBe(1);
    o.now += GEMINI_STALE_MS;
    o.fail = true;
    svc.view();
    await svc.refreshIfStale();
    expect(svc.view()).toMatchObject({ fiveHour: { percent: 50 }, at: "2026-12-15T00:00:00.000Z", failed: true });
    expect(logs).toHaveLength(1);
    expect(new GeminiUsageService({ ...deps, run: null }).view()).toMatchObject({ available: false, fiveHour: { percent: 50 } });
  });
});
