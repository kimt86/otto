import { describe, expect, it } from "vitest";
import type { UsageStatus } from "./api.ts";
import { barStage, clockText, resetClock, resetShort, creditsChip, level, moneyText, tokensText, untilText, usageBar, usageGlance } from "./usage.ts";

describe("사용량 글자", () => {
  const now = Date.parse("2026-10-19T02:00:00.000Z");
  it("초기화까지 남은 시간", () => {
    expect(untilText("2026-10-21T09:30:00.000Z", now)).toBe("2일 7시간");
    expect(untilText("2026-10-20T02:00:00.000Z", now)).toBe("1일");
    expect(untilText("2026-10-19T04:50:00.000Z", now)).toBe("2시간 50분");
    expect(untilText("2026-10-19T05:00:00.000Z", now)).toBe("3시간");
    expect(untilText("2026-10-19T02:12:30.000Z", now)).toBe("12분");
    expect(untilText("2026-10-19T02:00:30.000Z", now)).toBe("1분 안");
    expect(untilText("2026-10-19T01:59:00.000Z", now)).toBeNull();
  });
  it("토큰 수와 경고 단계", () => {
    expect(tokensText(466171)).toBe("466k");
    expect(tokensText(1_000_000)).toBe("1M");
    expect(tokensText(1_500_000)).toBe("1.5M");
    expect(tokensText(200_000)).toBe("200k");
    expect(tokensText(950)).toBe("950");
    expect([level(10), level(50), level(79), level(80)]).toEqual(["ok", "warn", "warn", "high"]);
  });
});

describe("앱 맨 아래 사용량 줄", () => {
  // 2026-10-20 14:00 한국 시각
  const now = Date.parse("2026-10-20T05:00:00.000Z");
  const status = (o: Partial<UsageStatus> = {}): UsageStatus => ({
    fiveHour: { percent: 42.4, resetsAt: "2026-10-20T07:10:00.000Z" },
    sevenDay: { percent: 61, resetsAt: "2026-10-22T05:00:00.000Z" },
    at: "2026-10-20T04:55:00.000Z",
    ...o,
  });

  it("단계: 80% 부터 경고, 100%(Anthropic 한도)면 stop — 팀장 멈춤 한도는 없다(10-28)", () => {
    expect([barStage(79.9), barStage(80), barStage(99.9), barStage(100)]).toEqual(["ok", "warn", "warn", "stop"]);
  });

  it("시각: 오늘이면 시:분, 아니면 날짜도(한국 시각)", () => {
    expect(clockText("2026-10-20T04:55:00.000Z", now)).toBe("13:55");
    // 한국 날짜 경계(10-20 00:00 KST = 10-19 15:00 UTC)
    expect(clockText("2026-10-19T15:00:00.000Z", now)).toBe("00:00");
    expect(clockText("2026-10-19T14:59:00.000Z", now)).toBe("10/19 23:59");
  });

  it("보통: 5시간·7일 %, 초기화까지, 기준 시각", () => {
    const m = usageBar(status(), { now, failed: false });
    expect(m.windows.map((w) => [w.label, w.text, w.stage, w.reset])).toEqual([
      ["5시간", "42%", "ok", "2시간 10분 뒤 초기화"],
      ["7일", "61%", "ok", "2일 뒤 초기화"],
    ]);
    expect(m).toMatchObject({ stage: "ok", time: "13:55 기준" });
    expect(m.windows[0]!.title).toBe("5시간 42%, 2시간 10분 뒤 초기화");
    expect(m.label).toBe("Claude 사용량, 5시간 42%, 7일 61%, 13:55 기준");
  });

  it("경고: 가장 높은 단계가 줄 색, 「가드 걸림」·「팀장 쉬는 중」 글은 없다", () => {
    expect(usageBar(status({ sevenDay: { percent: 91 } }), { now, failed: false })).toMatchObject({ stage: "warn" });
    const g = usageBar(status({ fiveHour: { percent: 100 } }), { now, failed: false });
    expect(g.stage).toBe("stop");
    expect(g.label).not.toMatch(/가드|쉬는 중/);
  });

  it("못 읽으면 확인 안 됨 + 마지막 갱신 시각", () => {
    // 요청 실패: 그 전 값은 믿지 않는다
    const f = usageBar(status(), { now, failed: true });
    expect(f.windows.map((w) => w.text)).toEqual(["확인 안 됨", "확인 안 됨"]);
    expect(f).toMatchObject({ stage: "unknown", time: "마지막 갱신 13:55" });
    // 처음부터 실패
    expect(usageBar(null, { now, failed: true })).toMatchObject({ stage: "unknown", time: "갱신 기록 없음", windows: [{ label: "5시간", text: "확인 안 됨" }] });
    // core 가 상태줄 값을 한 번도 못 받음
    expect(usageBar(status({ fiveHour: null, sevenDay: null, at: null }), { now, failed: false })).toMatchObject({ time: "갱신 기록 없음", windows: [{ text: "확인 안 됨" }] });
    // 5시간 창이 초기화된 뒤 새 값 없음 — 7일은 그대로
    const p = usageBar(status({ fiveHour: { percent: 88, resetsAt: "2026-10-20T04:00:00.000Z" }, at: "2026-10-20T00:30:00.000Z" }), { now, failed: false });
    expect(p.windows.map((w) => [w.text, w.stage])).toEqual([["확인 안 됨", "unknown"], ["61%", "ok"]]);
    expect(p.windows[0]!.title).toBe("5시간 사용량 확인 안 됨 — 13:00 초기화 뒤 새 값 없음");
    expect(p).toMatchObject({ stage: "ok", time: "마지막 갱신 09:30" });
  });

  it("7일 값이 없으면 5시간만, 불러오는 중엔 …", () => {
    expect(usageBar(status({ sevenDay: null }), { now, failed: false }).windows.map((w) => w.label)).toEqual(["5시간"]);
    expect(usageBar(null, { now, failed: false })).toMatchObject({ time: "", windows: [{ text: "…" }] });
  });

  it("5시간 제한이 없는 계정(울트라 — noFiveHour)은 「5시간」 칸이 아예 없고 7일만(7일을 못 읽었으면 7일 확인 안 됨)", () => {
    const m = usageBar(status({ fiveHour: null, noFiveHour: true }), { now, failed: false });
    expect(m.windows.map((w) => [w.label, w.text])).toEqual([["7일", "61%"]]);
    expect(m.label).not.toContain("5시간");
    expect(m.time).toBe("13:55 기준");
    expect(usageBar(status({ fiveHour: null, noFiveHour: true, sevenDay: null }), { now, failed: false }).windows.map((w) => [w.label, w.text])).toEqual([["7일", "확인 안 됨"]]);
    // 못 읽은 것(noFiveHour 아님)은 지금처럼 「5시간 확인 안 됨」
    expect(usageBar(status({ fiveHour: null }), { now, failed: false }).windows[0]).toMatchObject({ label: "5시간", text: "확인 안 됨" });
  });
});

describe("크레딧 칸(2026-11-01)", () => {
  const base = { fiveHour: { percent: 38 }, sevenDay: { percent: 100 }, at: "2026-11-01T12:00:00Z" };
  it("이번 달 지출 · 한도 없음 · 7일 100% 면 쓰는 중", () => {
    const c = creditsChip({ ...base, credits: { enabled: true, usedMinor: 2381, limitMinor: null, currency: "USD", at: "x" } });
    expect(c).toMatchObject({ text: "크레딧 $23.81", limit: "한도 없음", active: true });
    expect(c!.title).toContain("남은 잔액은 claude.ai 설정에서");
  });
  it("한도가 있으면 「/ $40.00」, 7일이 남았으면 쓰는 중 아님, 다른 통화", () => {
    expect(creditsChip({ ...base, sevenDay: { percent: 60 }, credits: { enabled: true, usedMinor: 1439, limitMinor: 4000, currency: "USD", at: "x" } })).toMatchObject({ text: "크레딧 $14.39", limit: "/ $40.00", active: false });
    expect(moneyText(1234, "EUR")).toBe("12.34 EUR");
  });
  it("값이 없거나 꺼졌으면 칸 없음(옛 core 포함)", () => {
    expect(creditsChip(base)).toBeNull();
    expect(creditsChip({ ...base, credits: null })).toBeNull();
    expect(creditsChip({ ...base, credits: { enabled: false, usedMinor: 0, limitMinor: null, currency: "USD", at: "x" } })).toBeNull();
    expect(creditsChip(null)).toBeNull();
  });
});

describe("초기화 시각(11-17)", () => {
  // 2026-11-17 09:47 KST(화)
  const now = Date.parse("2026-11-17T00:47:00.000Z");
  it("오늘·내일은 말로, 그 뒤는 날짜(요일) — 한국 시각 오전/오후", () => {
    expect(resetClock("2026-11-17T03:01:00.000Z", now)).toBe("오늘 오후 12:01");
    expect(resetClock("2026-11-17T01:05:00.000Z", now)).toBe("오늘 오전 10:05");
    expect(resetClock("2026-11-17T15:00:00.000Z", now)).toBe("내일 오전 12:00");
    expect(resetClock("2026-11-19T04:48:00.000Z", now)).toBe("11/19(목) 오후 1:48");
    expect(resetClock("nope", now)).toBeNull();
  });
  it("아이콘 줄용 짧은 꼴: 오늘 「12:01」 · 내일 「내일 0:00」 · 그 뒤 요일 · 7일 넘으면 날짜(11-18)", () => {
    expect(resetShort("2026-11-17T03:01:00.000Z", now)).toBe("12:01");
    expect(resetShort("2026-11-17T15:00:00.000Z", now)).toBe("내일 0:00");
    expect(resetShort("2026-11-19T04:48:00.000Z", now)).toBe("목 13:48");
    expect(resetShort("2026-11-24T00:00:00.000Z", now)).toBe("11/24 9:00");
    expect(resetShort("nope", now)).toBeNull();
  });
  it("usageBar 칸에 남은 시간·초기화 시각, 지났거나 모르면 null", () => {
    const m = usageBar({ at: new Date(now).toISOString(), fiveHour: { percent: 46, resetsAt: "2026-11-17T03:01:00.000Z" }, sevenDay: { percent: 71 } } as Parameters<typeof usageBar>[0], { now, failed: false });
    expect(m.windows[0]).toMatchObject({ until: "2시간 14분", resetAt: "오늘 오후 12:01", resetShort: "12:01" });
    expect(m.windows[1]).toMatchObject({ until: null, resetAt: null, resetShort: null });
  });
});

describe("늘 보이는 사용량(O-40)", () => {
  // 2026-10-20 14:00 한국 시각
  const now = Date.parse("2026-10-20T05:00:00.000Z");
  const s = (five: number, seven: number, o: Partial<UsageStatus> = {}): UsageStatus => ({
    fiveHour: { percent: five, resetsAt: "2026-10-20T08:20:00.000Z" },
    sevenDay: { percent: seven, resetsAt: "2026-10-22T00:00:00.000Z" },
    at: "2026-10-20T04:55:00.000Z",
    ...o,
  });
  it("보통: 두 칸 글, 막대는 높은 쪽, 초기화 시각은 title 에", () => {
    const m = usageGlance(s(42, 61), { now, failed: false });
    expect(m.text).toBe("5시간 42% · 7일 61%");
    expect(m.percent).toBe(61);
    expect(m.stage).toBe("ok");
    expect(m.title).toContain("5시간 42%, 17:20 초기화");
    expect(m.title).toContain("7일 61%, 목 9:00 초기화");
    expect(m.title).toContain("13:55 기준");
    // 초기화까지 남은 시간(14:00 기준: 5시간 창 17:20 → 3시간 20분, 7일 창 10/22 9:00 → 1일 19시간)
    expect(m.reset).toBe("초기화 3시간 20분 뒤 · 1일 19시간 뒤");
  });
  it("높음: 80% 부터 warn, 한마디는 높은 칸", () => {
    const m = usageGlance(s(84, 61), { now, failed: false });
    expect(m.stage).toBe("warn");
    expect(m.short).toBe("5시간 84% · 3시간 20분 뒤");
    expect(usageGlance(s(100, 20), { now, failed: false }).stage).toBe("stop");
  });
  it("계정이 여럿이면 지금 계정 값 + title 에 다른 계정 요약", () => {
    const acc = (id: string, current: boolean, f: number, w: number) => ({ id, email: `${id}@example.com`, current, fiveHour: { percent: f }, sevenDay: { percent: w }, credits: null, at: null });
    const m = usageGlance(s(10, 20, { accounts: [acc("a", true, 10, 20), acc("b", false, 90, 95)] }), { now, failed: false });
    expect(m.text).toBe("5시간 10% · 7일 20%");
    expect(m.title).toContain("사용량(a)");
    expect(m.title).toContain("다른 계정 b 5시간 90% · 7일 95%");
  });
  it("못 읽음·불러오는 중", () => {
    expect(usageGlance(null, { now, failed: true })).toMatchObject({ text: "확인 안 됨", percent: null, stage: "unknown" });
    expect(usageGlance(null, { now, failed: false }).text).toBe("…");
    expect(usageGlance(null, { now, failed: true }).reset).toBe("");
  });
});
