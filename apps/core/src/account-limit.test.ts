// 구독 사용량 한도 알림(2026-11-14): 한도에 닿은 창 · 한 주기에 한 번 · 알림 글
import { describe, expect, it } from "vitest";
import { kstWhen, limitHits, limitMessage, LimitNotices } from "./account-limit.ts";
import type { AccountUsage } from "./accounts.ts";

const now = Date.parse("2026-11-14T05:00:00Z"); // 한국 14:00
const usage = (session: number | null, weekly: number | null, o: { sessionReset?: string | null; weeklyReset?: string | null } = {}): AccountUsage => ({
  session: session === null ? null : { percent: session, resetsAt: o.sessionReset === undefined ? "2026-11-14T06:00:00.218Z" : o.sessionReset },
  weekly: weekly === null ? null : { percent: weekly, resetsAt: o.weeklyReset === undefined ? "2026-11-16T00:00:00Z" : o.weeklyReset },
  credits: null,
  at: new Date(now).toISOString(),
});

describe("한도에 닿은 창", () => {
  it("100% 이상인 창만(5시간·7일 따로), 아래면 없음", () => {
    expect(limitHits({ id: "a", usage: usage(99.4, 71) }, now)).toEqual([]);
    expect(limitHits({ id: "a", usage: usage(100, 71) }, now).map((h) => [h.window, h.label])).toEqual([["session", "5시간"]]);
    expect(limitHits({ id: "a", usage: usage(100, 103) }, now).map((h) => h.label)).toEqual(["5시간", "7일"]);
    expect(limitHits({ id: "a", usage: null }, now)).toEqual([]);
    // 울트라(5시간 칸 없음)
    expect(limitHits({ id: "a", usage: usage(null, 100) }, now).map((h) => h.label)).toEqual(["7일"]);
  });
  it("열쇠는 계정 + 창 + 풀리는 때(시간 단위) — resets_at 이 1초 안에서 흔들려도 같다", () => {
    const a = limitHits({ id: "a", usage: usage(100, 0, { sessionReset: "2026-11-14T06:00:00.2186Z" }) }, now)[0]!.key;
    const b = limitHits({ id: "a", usage: usage(100, 0, { sessionReset: "2026-11-14T05:59:59.9383Z" }) }, now)[0]!.key;
    expect(a).toBe(b);
    expect(a).toBe("a:session:2026-11-14T06:00:00.000Z");
    // 다음 주기(풀리는 때가 다름)·다른 계정은 다른 열쇠
    expect(limitHits({ id: "a", usage: usage(100, 0, { sessionReset: "2026-11-14T11:00:00Z" }) }, now)[0]!.key).not.toBe(a);
    expect(limitHits({ id: "b", usage: usage(100, 0) }, now)[0]!.key).not.toBe(a);
  });
  it("풀리는 때가 이미 지난 옛 숫자는 한도로 보지 않는다. 풀리는 때를 모르면 한도로 본다", () => {
    expect(limitHits({ id: "a", usage: usage(100, 0, { sessionReset: "2026-11-14T04:00:00Z" }) }, now)).toEqual([]);
    expect(limitHits({ id: "a", usage: usage(100, 0, { sessionReset: null }) }, now).map((h) => h.key)).toEqual(["a:session:"]);
  });
});

describe("한 주기에 한 번만", () => {
  it("보낸 열쇠는 다시 안 나오고, 20개까지만 기억한다", () => {
    let kv: string | null = null;
    const n = new LimitNotices(
      () => kv,
      (v) => (kv = v),
    );
    const hit = { key: "a:session:2026-11-14T06:00:00.000Z" };
    expect(n.fresh([hit])).toEqual([hit]);
    n.mark([hit.key]);
    expect(n.fresh([hit])).toEqual([]);
    expect(n.fresh([{ key: "a:weekly:x" }])).toHaveLength(1);
    n.mark(Array.from({ length: 25 }, (_, i) => `k${i}`));
    expect(JSON.parse(kv!)).toHaveLength(20);
    // 깨진 값이어도 죽지 않는다
    kv = "{";
    expect(n.fresh([hit])).toEqual([hit]);
  });
});

describe("알림 글", () => {
  it("어느 계정·어느 한도·언제 풀림 + 다른 계정 사용량", () => {
    const m = limitMessage(
      { email: "acct-a@example.com" },
      [{ label: "5시간", resetsAt: "2026-11-14T06:00:00Z" }],
      [{ email: "acct-b@example.com", swapReady: true, usage: usage(12, 40) }],
      now,
    );
    expect(m.title).toBe("OTTO · Claude 구독 한도");
    expect(m.body).toBe("acct-a 계정이 5시간 한도(15:00 에 풀림)에 걸렸습니다. acct-b 는 5시간 12% · 7일 40%.");
  });
  it("둘 다 걸리면 함께, 다른 날 풀리면 날짜까지, 다른 계정이 없거나 사용량을 모르면 그 말은 뺀다", () => {
    const m = limitMessage(
      { email: "a@x.com" },
      [
        { label: "5시간", resetsAt: "2026-11-14T06:00:00Z" },
        { label: "7일", resetsAt: "2026-11-16T00:00:00Z" },
      ],
      [{ email: "b@x.com", swapReady: false, usage: null }],
      now,
    );
    expect(m.body).toBe("a 계정이 5시간 한도(15:00 에 풀림) · 7일 한도(11/16(월) 09:00 에 풀림)에 걸렸습니다.");
    expect(limitMessage({ email: "a@x.com" }, [{ label: "7일", resetsAt: null }], [], now).body).toBe("a 계정이 7일 한도에 걸렸습니다.");
  });
  it("한국 시각: 오늘이면 시:분, 다른 날이면 날짜(요일)", () => {
    expect(kstWhen("2026-11-14T14:30:00Z", now)).toBe("23:30");
    expect(kstWhen("2026-11-14T15:30:00Z", now)).toBe("11/15(일) 00:30");
  });
});
