// 힉스필드 크레딧(O-52) — 초기화 셈 · 거래 기록 이어 읽기 · 실패 때 옛 값. 실제 CLI 는 부르지 않는다.
import { describe, expect, it } from "vitest";
import { addMonth, HIGGS_STALE_MS, HiggsfieldService, isLoginTrouble, nextReset } from "./higgsfield.ts";

const g = (...at: string[]) => at.map((a) => ({ at: new Date(a).toISOString(), credits: 3000 }));
const tx = (action: string, at: string, credits: number, display_name = "작업") => ({ action, created_at: at, credits, display_name });

describe("다음 초기화 예상", () => {
  it("11월(30일)은 월·연 구독이 같은 날, 31일 달은 못 가리면 이른 쪽", () => {
    expect(nextReset(g("2026-11-20T05:10:26Z"))).toBe("2026-12-20T05:10:26.000Z");
    expect(nextReset(g("2026-12-20T05:10:26Z", "2026-11-20T05:10:26Z"))).toBe("2027-01-19T05:10:26.000Z");
    expect(nextReset([])).toBeNull();
  });
  it("지난 간격으로 월·연을 가리고, 요금제를 바꾼 5일 간격은 건너뛴다", () => {
    expect(nextReset(g("2027-01-20T03:00:00Z", "2026-12-20T03:00:00Z"))).toBe("2027-02-20T03:00:00.000Z");
    expect(nextReset(g("2027-01-19T03:00:00Z", "2026-12-20T03:00:00Z", "2026-11-20T03:00:00Z", "2026-11-15T03:00:00Z"))).toBe("2027-02-18T03:00:00.000Z");
  });
  it("그 날이 없는 달은 말일", () => {
    expect(new Date(addMonth("2027-01-31T00:00:00Z")).toISOString()).toBe("2027-02-28T00:00:00.000Z");
  });
});

function make(pages: unknown[][], kv: { v?: string } = {}) {
  const calls: string[] = [];
  const logs: string[] = [];
  const o = { credits: 1240.5, fail: null as string | null, now: Date.parse("2026-12-14T06:40:00Z") };
  const svc = new HiggsfieldService({
    run: async (a) => {
      calls.push(a.slice(0, 2).join(" ") + (a.includes("--cursor") ? ` @${a[a.indexOf("--cursor") + 1]}` : ""));
      if (o.fail) throw new Error(o.fail);
      if (a[1] === "status") return { credits: o.credits, subscription_plan_type: "ultra", email: "me@example.com" };
      const i = a.includes("--cursor") ? Number(a[a.indexOf("--cursor") + 1]) : 0;
      return { items: pages[i], cursor: i + 1 < pages.length ? String(i + 1) : undefined };
    },
    load: () => kv.v,
    save: (v) => (kv.v = v),
    now: () => o.now,
    log: (m) => logs.push(m),
  });
  return { svc, calls, logs, kv, o };
}

describe("HiggsfieldService", () => {
  const pages = [
    [tx("spend", "2026-12-14T06:30:00.147352Z", -2), tx("refund", "2026-12-11T06:00:00Z", 2)],
    [tx("grant", "2026-11-20T05:10:26.487813Z", 3000, "Subscription Credits"), tx("deduct", "2026-11-20T05:10:26.470412Z", -1.5, "Subscription Credits Reset"), tx("grant", "2026-11-11T00:00:00Z", 10, "Registration Credits")],
  ];
  it("잔액·이번 주기 충전·초기화를 내고 이메일은 남기지 않는다. 5분 안에는 다시 부르지 않는다", async () => {
    const { svc, calls, kv } = make(pages);
    await Promise.all([svc.refreshIfStale(), svc.refreshIfStale()]);
    expect(svc.view()).toEqual({ available: true, credits: 1240.5, plan: "ultra", granted: 3000, grantedAt: "2026-11-20T05:10:26.487Z", resetAt: "2026-12-20T05:10:26.000Z", at: "2026-12-14T06:40:00.000Z", trouble: null });
    expect(kv.v).not.toContain("example.com");
    await svc.refreshIfStale();
    expect(calls).toEqual(["account status", "account transactions", "account transactions @1"]);
  });
  it("다시 켜진 뒤에는 읽은 데까지만 보고, 새 충전이 오면 앞에 더한다", async () => {
    const first = make(pages);
    await first.svc.refreshIfStale();
    const next = make([[tx("grant", "2026-12-20T05:10:30Z", 3000, "Subscription Credits"), ...pages[0]!], pages[1]!], first.kv);
    expect(next.svc.view().credits).toBe(1240.5);
    await next.svc.refreshIfStale();
    expect(next.calls).toEqual(["account status", "account transactions"]);
    expect(next.svc.view().grantedAt).toBe("2026-12-20T05:10:30.000Z");
  });
  it("실패하면 옛 값을 두고 까닭만 바꾼다 — 로그에 CLI 글을 남기지 않는다", async () => {
    const { svc, o, logs } = make(pages);
    await svc.refreshIfStale();
    o.now += HIGGS_STALE_MS;
    o.fail = "me@example.com: not logged in. Run `higgsfield auth login`";
    await svc.refreshIfStale();
    expect(svc.view()).toMatchObject({ credits: 1240.5, trouble: "login", at: "2026-12-14T06:40:00.000Z" });
    expect(logs.join()).not.toContain("example.com");
    expect(isLoginTrouble("timeout")).toBe(false);
  });
  it("CLI 가 없으면 available false, 아무것도 부르지 않는다", async () => {
    const svc = new HiggsfieldService({ run: null, load: () => undefined, save: () => {}, now: () => 0, log: () => {} });
    await svc.refreshIfStale();
    expect(svc.view()).toMatchObject({ available: false, credits: null });
  });
});
