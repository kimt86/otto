// 구독 사용량 집계(cc/sub-usage.ts)
import { describe, expect, it } from "vitest";
import type { TokenRecord } from "@otto/shared";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { modelPrice, SubUsageStore, tokenWeight, UNTRACKED } from "./sub-usage.ts";
import { TokenStore } from "./tokens.ts";

const NOW = Date.parse("2026-11-18T03:00:00Z"); // KST 11-18 12:00
const RESET = "2026-11-20T00:00:00.000Z"; // 창 시작 11-13T00:00Z
const rec = (id: string, at: string, o: Partial<TokenRecord> = {}): TokenRecord => ({ id, sessionId: "s1", project: "demo-app", model: "claude-opus-5-5", at, input: 0, cacheWrite: 0, cacheRead: 0, output: 100, sub: false, ...o });
const setup = () => {
  const repo = new Repo(openDb(":memory:"));
  return { tokens: new TokenStore(repo, () => NOW), sub: new SubUsageStore(repo, () => NOW) };
};
const r1 = (n: number) => Math.round(n * 10) / 10;

describe("구독 사용량(SubUsageStore)", () => {
  it("견적 무게: 모델 단가 × 토큰, Claude 가 아닌 모델은 0", () => {
    expect(modelPrice("deepseek/deepseek-v4-pro")).toBeNull();
    expect(tokenWeight("<synthetic>", { input: 1, cacheWrite: 1, cacheRead: 1, output: 1 })).toBe(0);
    expect(tokenWeight("claude-opus-5-5", { input: 100, cacheWrite: 100, cacheRead: 1000, output: 10 })).toBe(4 * (100 + 125) + 0.2 * 1000 + 20 * 10);
    expect(tokenWeight("claude-fable-5-2", { input: 0, cacheWrite: 0, cacheRead: 0, output: 1 })).toBe(40);
  });

  it("표본: 값이 바뀔 때만 새 줄, 초기화 시각이 없거나 옛 시각이면 넣지 않는다", () => {
    const { sub } = setup();
    expect(sub.sample("a", { percent: 10, resetsAt: RESET }, "2026-11-17T00:00:00.000Z", true)).toBe(true);
    expect(sub.sample("a", { percent: 10.3, resetsAt: RESET }, "2026-11-17T00:10:00.000Z", true)).toBe(false);
    expect(sub.sample("a", { percent: 12, resetsAt: null }, "2026-11-17T00:20:00.000Z", true)).toBe(false);
    expect(sub.sample("a", { percent: 12, resetsAt: RESET }, "2026-11-16T00:00:00.000Z", true)).toBe(false);
    expect(sub.sample("a", { percent: 12, resetsAt: RESET }, "2026-11-17T00:30:00.000Z", true)).toBe(true);
    // cswap 이 주는 시각 모양(밀리초 없음·마이크로초 + 오프셋)도 같은 모양으로 맞춰 넣는다
    expect(sub.sample("c", { percent: 5, resetsAt: "2026-11-20T00:00:00.845485+00:00" }, "2026-11-17T00:40:34Z", false)).toBe(true);
    expect(sub.summary("7d").accounts.find((a) => a.account === "c")).toEqual({ account: "c", percent: 5, resetsAt: "2026-11-20T00:00:00.845Z", at: "2026-11-17T00:40:34.000Z" });
    const s = sub.summary("7d");
    expect(s.accounts.filter((a) => a.account === "a")).toEqual([{ account: "a", percent: 12, resetsAt: RESET, at: "2026-11-17T00:30:00.000Z" }]);
    expect(s.since).toBe("2026-11-17T00:00:00.000Z");
  });

  it("오른 % 를 그 사이 토큰 기록에 나눈다 — 날·프로젝트·세션별, 쌓기 전 구간은 추정 표시, 기록이 없으면 「기록 없는 사용」", () => {
    const { tokens, sub } = setup();
    tokens.add("mbp", [
      // 쌓기 전(창 시작 11-13 ~ 첫 표본 11-17T00:00Z): demo-app 300 · acmeco 100 → 20% 를 15 · 5
      rec("a", "2026-11-14T01:00:00.000Z", { output: 300 }),
      rec("b", "2026-11-15T01:00:00.000Z", { output: 100, project: "acmeco", sessionId: "s2" }),
      // 두 번째 구간(11-17T00:00 ~ 06:00Z): 4% → demo-app s1 1 · demo-app s3 3, Claude 가 아닌 모델은 몫 없음
      rec("c", "2026-11-17T01:00:00.000Z", { output: 100 }),
      rec("d", "2026-11-17T02:00:00.000Z", { output: 300, sessionId: "s3" }),
      rec("e", "2026-11-17T03:00:00.000Z", { output: 9999, model: "deepseek/deepseek-v4-pro", project: "oc", sessionId: "s4" }),
    ]);
    sub.sample("a", { percent: 20, resetsAt: RESET }, "2026-11-17T00:00:00.000Z", true);
    // 그때 지금 계정이 아니던 계정의 쌓기 전 구간은 나누지 않는다
    sub.sample("b", { percent: 50, resetsAt: RESET }, "2026-11-17T00:00:00.000Z", false);
    sub.sample("a", { percent: 24, resetsAt: RESET }, "2026-11-17T06:00:00.000Z", true);
    // 토큰 기록이 없는 사이에 2% 오름
    sub.sample("a", { percent: 26, resetsAt: RESET }, "2026-11-18T01:00:00.000Z", true);
    const s = sub.summary("7d");
    expect(r1(s.total)).toBe(26);
    expect(r1(s.untracked)).toBe(2);
    const day = (d: string) => s.byDay.find((x) => x.date === d)!;
    expect(s.byDay).toHaveLength(7);
    expect(day("2026-11-14")).toMatchObject({ percent: 15, est: true, projects: { "demo-app": 15 } });
    expect(day("2026-11-15")).toMatchObject({ percent: 5, est: true });
    expect(day("2026-11-17")).toMatchObject({ percent: 4, est: false, projects: { "demo-app": 4 } });
    expect(day("2026-11-18")).toMatchObject({ percent: 2, projects: { [UNTRACKED]: 2 } });
    expect(s.byProject).toEqual([
      { project: "demo-app", percent: 19, sessions: 2 },
      { project: "acmeco", percent: 5, sessions: 1 },
    ]);
    expect(s.topSessions.map((x) => [x.sessionId, r1(x.percent)])).toEqual([
      ["s1", 16],
      ["s2", 5],
      ["s3", 3],
    ]);
    // 오늘만: 11-18 의 2%
    expect(r1(sub.summary("today").total)).toBe(2);
  });

  it("새 7일 창의 첫 표본은 0% 에서 오른 것으로 본다(앞 창의 값에서 빼지 않는다)", () => {
    const { tokens, sub } = setup();
    tokens.add("mbp", [rec("a", "2026-11-17T12:00:00.000Z")]);
    sub.sample("a", { percent: 90, resetsAt: "2026-11-17T10:00:00.000Z" }, "2026-11-17T09:00:00.000Z", true);
    sub.sample("a", { percent: 3, resetsAt: "2026-11-24T10:00:00.000Z" }, "2026-11-17T13:00:00.000Z", true);
    const s = sub.summary("today");
    expect(s.byDay).toEqual([{ date: "2026-11-18", percent: 0, est: false, projects: {} }]);
    expect(sub.summary("7d").byDay.find((d) => d.date === "2026-11-17")).toMatchObject({ percent: 3, est: false });
  });

  it("이번 주기(cycle): 지금 계정의 창 시작 시각부터 — 몫을 더하면 지금 사용률, 모델별·세션 토큰, 토큰 집계도 같은 시각부터", () => {
    const { tokens, sub } = setup();
    tokens.add("mbp", [
      // 창 시작(11-13T00:00Z) 직전 — 같은 KST 날(11-13)이지만 주기 밖
      rec("old", "2026-11-12T23:00:00.000Z", { output: 5000 }),
      rec("a", "2026-11-14T01:00:00.000Z", { output: 300 }),
      rec("b", "2026-11-15T01:00:00.000Z", { output: 100, project: "acmeco", sessionId: "s2", model: "claude-sonnet-5-5" }),
      rec("c", "2026-11-17T01:00:00.000Z", { output: 100, input: 50 }),
    ]);
    sub.sample("a", { percent: 20, resetsAt: RESET }, "2026-11-17T00:00:00.000Z", true);
    sub.sample("a", { percent: 24, resetsAt: RESET }, "2026-11-17T06:00:00.000Z", true);
    // 다른 계정의 % 는 더하지 않는다
    sub.sample("b", { percent: 50, resetsAt: RESET }, "2026-11-17T07:00:00.000Z", false);
    expect(sub.cycleStart()).toBe("2026-11-13T00:00:00.000Z");
    const s = sub.summary("cycle");
    expect([s.from, s.to, s.start, s.fallback, s.account]).toEqual(["2026-11-13", "2026-11-18", "2026-11-13T00:00:00.000Z", false, "a"]);
    expect(s.byDay.map((d) => d.date)).toEqual(["2026-11-13", "2026-11-14", "2026-11-15", "2026-11-16", "2026-11-17", "2026-11-18"]);
    expect(r1(s.total)).toBe(24);
    expect(r1(s.byProject.reduce((a, p) => a + p.percent, 0) + s.untracked)).toBe(24);
    // 쌓기 전 20% 를 opus 300(무게 6000) · sonnet 100(무게 1000) 에 → 17.1 · 2.9, 뒤 4% 는 opus
    expect(s.byModel.map((m) => [m.model, r1(m.percent)])).toEqual([
      ["claude-opus-5-5", 21.1],
      ["claude-sonnet-5-5", 2.9],
    ]);
    expect(s.topSessions.map((x) => [x.sessionId, x.fresh])).toEqual([
      ["s1", 450],
      ["s2", 100],
    ]);
    expect(s.cycles).toBeUndefined();
    // 토큰 집계도 같은 시각부터(창 시작 앞의 11-13 기록은 빠짐)
    const t = tokens.summary("cycle", sub.cycleStart());
    expect([t.from, t.start, t.fallback, t.totals.output]).toEqual(["2026-11-13", "2026-11-13T00:00:00.000Z", false, 500]);
    expect(t.byDay).toHaveLength(6);
  });

  it("오늘(today)은 오늘 0시와 창 시작 중 늦은 쪽부터 — 초기화 날 앞 창 몫을 섞지 않는다", () => {
    const { tokens, sub } = setup();
    // 앞 창: 11-18T01:00Z(KST 10:00) 초기화. 오늘(KST 11-18) 0시는 11-17T15:00Z
    tokens.add("mbp", [rec("a", "2026-11-17T16:00:00.000Z"), rec("b", "2026-11-18T02:00:00.000Z", { sessionId: "s2" })]);
    sub.sample("a", { percent: 50, resetsAt: "2026-11-18T01:00:00.000Z" }, "2026-11-17T14:00:00.000Z", true);
    sub.sample("a", { percent: 60, resetsAt: "2026-11-18T01:00:00.000Z" }, "2026-11-17T17:00:00.000Z", true);
    sub.sample("a", { percent: 3, resetsAt: "2026-11-25T01:00:00.000Z" }, "2026-11-18T02:30:00.000Z", true);
    const s = sub.summary("today");
    expect(s.start).toBe("2026-11-18T01:00:00.000Z");
    expect(r1(s.total)).toBe(3);
    expect(s.topSessions.map((x) => x.sessionId)).toEqual(["s2"]);
    expect(r1(sub.summary("cycle").total)).toBe(3);
  });

  it("초기화가 지났는데 새 표본이 없으면 주기를 7일 앞으로, 표본이 없으면 최근 7일(fallback)", () => {
    const { tokens, sub } = setup();
    expect(sub.cycleStart()).toBeNull();
    const none = sub.summary("cycle");
    expect([none.fallback, none.account, none.total, none.start]).toEqual([true, null, 0, "2026-11-11T03:00:00.000Z"]);
    expect(tokens.summary("cycle", null)).toMatchObject({ fallback: true, start: "2026-11-11T03:00:00.000Z", from: "2026-11-11" });
    sub.sample("a", { percent: 80, resetsAt: "2026-11-17T10:00:00.000Z" }, "2026-11-17T09:00:00.000Z", true);
    expect(sub.cycleStart()).toBe("2026-11-17T10:00:00.000Z");
    expect(sub.summary("cycle").total).toBe(0);
  });

  it("30일: 주기마다 끝 % 와 새로 처리한 토큰, 표본 전 주기는 7일씩 거슬러 % 없이", () => {
    const { tokens, sub } = setup();
    tokens.add("mbp", [
      rec("a", "2026-10-25T00:00:00.000Z", { output: 10 }),
      rec("b", "2026-11-01T00:00:00.000Z", { output: 20, input: 5, cacheRead: 999 }),
      rec("c", "2026-11-14T00:00:00.000Z", { output: 30 }),
    ]);
    // 앞 창(11-13 초기화)에 표본 둘, 이번 창(11-20 초기화)에 하나 — 초기화 시각이 1초 안에서 흔들려도 같은 창
    sub.sample("a", { percent: 40, resetsAt: "2026-11-13T00:00:00.400Z" }, "2026-11-10T00:00:00.000Z", true);
    sub.sample("a", { percent: 77, resetsAt: "2026-11-13T00:00:00.900Z" }, "2026-11-12T00:00:00.000Z", true);
    sub.sample("a", { percent: 12, resetsAt: RESET }, "2026-11-15T00:00:00.000Z", true);
    const s = sub.summary("30d");
    expect(s.cycles!.map((c) => [c.start.slice(0, 10), c.end.slice(0, 10), c.percent, c.fresh, c.current])).toEqual([
      ["2026-11-13", "2026-11-20", 12, 30, true],
      ["2026-11-06", "2026-11-13", 77, 0, false],
      ["2026-10-30", "2026-11-06", null, 25, false],
      ["2026-10-23", "2026-10-30", null, 10, false],
      ["2026-10-16", "2026-10-23", null, 0, false],
    ]);
    // 30일 기간(KST 10-20 0시 = 10-19T15:00Z) 앞에서 끝나는 주기는 없다
    expect(s.cycles!.every((c) => Date.parse(c.end) > Date.parse("2026-10-19T15:00:00Z"))).toBe(true);
  });
});
