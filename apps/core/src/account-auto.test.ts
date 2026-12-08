// 계정 자동 전환 정책(11-18 사용자): 평소 A, A 가 99% 면 C(여유 있을 때만), A 가 풀리면(초기화 +1분) A, B 는 손으로만
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { autoMove, backWakeAt, blockedUntil, fullWindows, loadAutoPolicy, type AutoView } from "./account-auto.ts";
import type { AccountUsage } from "./accounts.ts";

const NOW = Date.parse("2026-11-18T05:00:00.000Z");
const H = 3_600_000;
const P = { primary: "a", fallback: "c" };
const use = (five: number, seven: number, o: { fiveAt?: number | null; sevenAt?: number | null } = {}): AccountUsage => ({
  session: { percent: five, resetsAt: o.fiveAt === null ? null : new Date(o.fiveAt ?? NOW + 2 * H).toISOString() },
  weekly: { percent: seven, resetsAt: o.sevenAt === null ? null : new Date(o.sevenAt ?? NOW + 50 * H).toISOString() },
  credits: null,
  at: new Date(NOW).toISOString(),
});
const v = (id: string, cur: string, usage: AccountUsage | null, swapReady = true): AutoView => ({ id, current: id === cur, swapReady, usage });
const views = (cur: string, a: AccountUsage | null, b: AccountUsage | null, c: AccountUsage | null, o: { cReady?: boolean; aReady?: boolean } = {}) => [
  v("a", cur, a, o.aReady ?? true),
  v("b", cur, b),
  v("c", cur, c, o.cReady ?? true),
];

describe("막힘 판단", () => {
  it("5시간·7일 중 하나라도 99% 이상이면 막힘 — 풀리는 때는 그 칸 초기화 시각 + 1분(둘 다면 늦은 쪽)", () => {
    expect(blockedUntil(use(98, 98), NOW)).toBeNull();
    expect(blockedUntil(use(99, 10), NOW)).toBe(NOW + 2 * H + 60_000);
    expect(blockedUntil(use(10, 99.5), NOW)).toBe(NOW + 50 * H + 60_000);
    expect(blockedUntil(use(100, 100), NOW)).toBe(NOW + 50 * H + 60_000);
  });
  it("초기화 시각 + 1분이 지났으면(옛 % 가 남아 있어도) 풀린 것, 시각을 모르면 막힌 채(Infinity)", () => {
    expect(blockedUntil(use(100, 10, { fiveAt: NOW - 61_000 }), NOW)).toBeNull();
    expect(blockedUntil(use(100, 10, { fiveAt: NOW - 30_000 }), NOW)).toBe(NOW + 30_000);
    expect(blockedUntil(use(100, 10, { fiveAt: null }), NOW)).toBe(Infinity);
  });
  it("막힌 칸 글", () => {
    expect(fullWindows(use(99.4, 100))).toBe("5시간 99% · 7일 100%");
    expect(fullWindows(use(10, 99))).toBe("7일 99%");
  });
});

describe("자동 전환", () => {
  it("A 에 여유가 있으면 A 그대로", () => {
    expect(autoMove(views("a", use(50, 98), use(0, 0), use(0, 0)), P, NOW)).toBeNull();
  });
  it("A 가 99% 면 C 로 — B 가 비어 있어도 B 로는 안 간다, 돌아올 때를 함께", () => {
    expect(autoMove(views("a", use(99, 40), use(0, 0), use(10, 10)), P, NOW)).toEqual({ to: "c", reason: "fallback", until: NOW + 2 * H + 60_000 });
  });
  it("C 도 막혔거나 바꿀 수 없거나(로그인 등록 전) 사용량을 모르면 A 그대로", () => {
    expect(autoMove(views("a", use(99, 40), use(0, 0), use(99, 10)), P, NOW)).toBeNull();
    expect(autoMove(views("a", use(99, 40), use(0, 0), use(10, 10), { cReady: false }), P, NOW)).toBeNull();
    expect(autoMove(views("a", use(99, 40), use(0, 0), null), P, NOW)).toBeNull();
  });
  it("C 를 쓰는 중 A 가 풀리면(초기화 +1분) A 로, 아직이면 그대로 — C 가 다 차도 B 로 안 가고 기다린다", () => {
    const aFull = use(100, 40, { fiveAt: NOW + 10 * 60_000 });
    expect(autoMove(views("c", aFull, use(0, 0), use(100, 100)), P, NOW)).toBeNull();
    expect(autoMove(views("c", aFull, use(0, 0), use(10, 10)), P, NOW + 10 * 60_000 + 59_000)).toBeNull();
    expect(autoMove(views("c", aFull, use(0, 0), use(10, 10)), P, NOW + 10 * 60_000 + 61_000)).toEqual({ to: "a", reason: "back", until: null });
  });
  it("손으로 B·C 로 바꿔 둬도 A 에 여유가 있으면 A 로(사용자 11-18 「A 사용량이 있으면 무조건 A」)", () => {
    expect(autoMove(views("b", use(10, 10), use(0, 0), use(0, 0)), P, NOW)).toEqual({ to: "a", reason: "back", until: null });
    expect(autoMove(views("c", use(10, 10), use(0, 0), use(0, 0)), P, NOW)).toEqual({ to: "a", reason: "back", until: null });
  });
  it("A 사용량을 모르거나 A 로 바꿀 수 없으면 아무것도 안 한다", () => {
    expect(autoMove(views("c", null, null, use(0, 0)), P, NOW)).toBeNull();
    expect(autoMove(views("c", use(10, 10), null, use(0, 0), { aReady: false }), P, NOW)).toBeNull();
    expect(autoMove(views("a", null, null, use(0, 0)), P, NOW)).toBeNull();
  });
  it("깨울 때: A 가 아닌 계정을 쓰고 A 가 막혀 있으면 A 가 풀리는 때, 아니면 null", () => {
    expect(backWakeAt(views("c", use(100, 40), null, use(0, 0)), P, NOW)).toBe(NOW + 2 * H + 60_000);
    expect(backWakeAt(views("a", use(100, 40), null, use(0, 0)), P, NOW)).toBeNull();
    expect(backWakeAt(views("c", use(100, 40, { fiveAt: null }), null, use(0, 0)), P, NOW)).toBeNull();
    expect(backWakeAt(views("c", use(10, 40), null, use(0, 0)), P, NOW)).toBeNull();
  });
});

describe("정책 읽기", () => {
  const file = (o: unknown) => {
    const f = path.join(mkdtempSync(path.join(os.tmpdir(), "otto-auto-")), "a.json");
    writeFileSync(f, JSON.stringify(o));
    return f;
  };
  it("auto 칸의 primary·fallback — 목록에 없거나 같거나 없으면 null(자동 전환 안 함)", () => {
    expect(loadAutoPolicy(file({ auto: { primary: "a", fallback: "c" } }), ["a", "b", "c"])).toEqual({ primary: "a", fallback: "c" });
    expect(loadAutoPolicy(file({ auto: { primary: "a", fallback: "z" } }), ["a", "b", "c"])).toBeNull();
    expect(loadAutoPolicy(file({ auto: { primary: "a", fallback: "a" } }), ["a", "c"])).toBeNull();
    expect(loadAutoPolicy(file({ accounts: [] }), ["a"])).toBeNull();
    expect(loadAutoPolicy("/없는/파일", ["a"])).toBeNull();
  });
  it("실제 설정: A(acct-a) → C(acct-c)", () => {
    expect(loadAutoPolicy(path.resolve(import.meta.dirname, "../../../config/accounts.json"), ["acct-a", "acct-b", "acct-c"])).toEqual({ primary: "acct-a", fallback: "acct-c" });
  });
});
