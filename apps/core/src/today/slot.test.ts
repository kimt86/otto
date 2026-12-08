// Slot(받아 둔 값 먼저) 시험 — 모모 today.test.ts 의 캐시·실패·늦음 시험을 칸 하나로 옮김(모모 NOTES 36행).
import { describe, expect, it } from "vitest";
import { Slot } from "./slot.ts";

function setup(load: () => Promise<string>) {
  let now = 1_000_000;
  const slot = new Slot({ ttlMs: 5 * 60_000, retryMs: 60_000, timeoutMs: 50, now: () => now, slow: "늦습니다" }, load);
  return { slot, advance: (ms: number) => void (now += ms) };
}

describe("Slot", () => {
  it("ttl 안에는 다시 부르지 않는다, 지나면 다시", async () => {
    let n = 0;
    const s = setup(async () => `v${++n}`);
    expect(await s.slot.get()).toEqual({ value: "v1", error: null });
    s.advance(4 * 60_000);
    expect(await s.slot.get()).toEqual({ value: "v1", error: null });
    expect(n).toBe(1);
    s.advance(2 * 60_000);
    // 받아 둔 값을 먼저 주고 뒤에서 받는다
    expect(await s.slot.get()).toEqual({ value: "v1", error: null });
    await new Promise((r) => setTimeout(r, 0));
    expect(n).toBe(2);
    expect(await s.slot.get()).toEqual({ value: "v2", error: null });
  });

  it("실패는 까닭과 함께, retryMs 뒤 다시", async () => {
    let fail = true;
    const s = setup(async () => {
      if (fail) throw new Error("Calendar 500");
      return "ok";
    });
    expect(await s.slot.get()).toEqual({ value: null, error: "Calendar 500" });
    fail = false;
    s.advance(30_000);
    expect(await s.slot.get()).toEqual({ value: null, error: "Calendar 500" });
    s.advance(31_000);
    expect(await s.slot.get()).toEqual({ value: "ok", error: null });
  });

  it("ttl 이 지나도 받아 둔 값이 있으면 기다리지 않는다(느린 받기는 뒤에서)", async () => {
    let slow = false;
    let loads = 0;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const s = setup(async () => (loads++, slow && (await gate), "값"));
    await s.slot.get();
    slow = true;
    s.advance(6 * 60_000);
    const t0 = performance.now();
    expect(await s.slot.get()).toEqual({ value: "값", error: null });
    expect(performance.now() - t0).toBeLessThan(40);
    expect(loads).toBe(2);
    // 같이 들어온 요청은 한 번만 부른다
    await s.slot.get();
    expect(loads).toBe(2);
    release();
  });

  it("받아 둔 값이 없고 늦으면 timeout 까지만 기다리고 늦음 까닭, 다음엔 받아 둔 값", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const s = setup(async () => (await gate, "늦은 값"));
    expect(await s.slot.get()).toEqual({ value: null, error: "늦습니다" });
    release();
    await new Promise((r) => setTimeout(r, 0));
    expect(await s.slot.get()).toEqual({ value: "늦은 값", error: null });
  });

  it("load 가 바로 throw 해도 실패로 받는다", async () => {
    const s = setup(() => {
      throw new Error("바로 실패");
    });
    expect(await s.slot.get()).toEqual({ value: null, error: "바로 실패" });
  });
});
