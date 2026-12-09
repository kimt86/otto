// 작업실 「사용량」(usage.tsx — J1-4 지면 말투 한 장) 첫 그리기·주소·숫자 줄임·기간 기억
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { SubUsageSummary, TokenSummary } from "@otto/shared/cc-tokens";
import type { UsageStatus } from "../api.ts";
import { parseHash } from "../nav.ts";
import { dayBars, fit, howLines, pct, readRange, tokenShort, USAGE_RANGES, UsageBody, UsagePane, type UsageData } from "./usage.tsx";

const NOW = Date.parse("2026-11-18T03:00:00Z"); // KST 11-18(수) 12:00
const sums = (input: number, cacheWrite: number, cacheRead: number, output: number, responses = 1) => ({ input, cacheWrite, cacheRead, output, responses });
const tokens: TokenSummary = {
  range: "cycle",
  from: "2026-11-11",
  to: "2026-11-18",
  start: "2026-11-11T14:00:00.000Z",
  fallback: false,
  totals: sums(100, 150_000_000, 7_900_000_000, 26_000_000, 30256),
  byProject: [
    { project: "sample", sessions: 13, ...sums(0, 85_700_000, 4_757_000_000, 15_600_000) },
    { project: "otto", sessions: 46, ...sums(0, 46_300_000, 2_113_000_000, 5_700_000) },
    { project: "oc", sessions: 1, ...sums(0, 0, 0, 900_000) },
  ],
  byDay: ["2026-11-11", "2026-11-12", "2026-11-18"].map((date, i) => ({ date, ...sums(0, i * 1e7, i * 1e8, i * 1e6), projects: {} })),
  byModel: [
    { model: "claude-opus-5-5", ...sums(0, 1e8, 1e9, 1e7) },
    { model: "deepseek/deepseek-v4-pro", ...sums(0, 0, 0, 900_000) },
  ],
  topSessions: [
    { host: "mbp", sessionId: "s1", project: "sample", name: "sample-client", workspace: "sample", lastAt: "2026-11-18T01:00:00Z", ...sums(0, 3e7, 1e9, 1e6) },
    { host: "OTTO", sessionId: "m1", project: "OTTO 앱", name: null, workspace: null, lastAt: "2026-11-18T01:00:00Z", ...sums(0, 1e6, 1e6, 1e5) },
  ],
  hosts: [{ host: "mbp", lastAt: "2026-11-18T01:00:00Z" }],
};
const sub: SubUsageSummary = {
  range: "cycle",
  from: "2026-11-11",
  to: "2026-11-18",
  start: "2026-11-11T14:00:00.000Z",
  fallback: false,
  account: "acct-a",
  total: 92,
  untracked: 2,
  byDay: [
    { date: "2026-11-11", percent: 0.5, est: true, projects: {} },
    { date: "2026-11-12", percent: 60, est: true, projects: {} },
    { date: "2026-11-18", percent: 31.5, est: false, projects: {} },
  ],
  byProject: [
    { project: "sample", percent: 60, sessions: 2 },
    { project: "otto", percent: 29.96, sessions: 1 },
    { project: "tiny", percent: 0.04, sessions: 1 },
  ],
  byModel: [{ model: "claude-opus-5-5", percent: 90 }],
  topSessions: [
    { host: "mbp", sessionId: "s1", project: "sample", name: "sample-client", workspace: "sample", percent: 50, fresh: 31_000_000 },
    { host: "OTTO", sessionId: "m1234567890", project: "OTTO 앱", name: null, workspace: null, percent: 0.02, fresh: 1_100_000 },
  ],
  accounts: [{ account: "acct-a", percent: 92, resetsAt: "2026-11-18T14:00:00.000Z", at: "2026-11-18T02:40:00.000Z" }],
  since: "2026-11-18T02:40:34.000Z",
};
const usage: UsageStatus = {
  fiveHour: null,
  noFiveHour: true,
  sevenDay: { percent: 92, resetsAt: "2026-11-18T14:00:00.000Z" },
  at: "2026-11-18T02:59:00.000Z",
  accounts: [
    { id: "acct-a", email: "acct-a@example.com", current: true, fiveHour: null, noFiveHour: true, sevenDay: { percent: 92 }, credits: null, at: null },
    { id: "acct-b", email: "acct-b@example.com", current: false, fiveHour: null, sevenDay: { percent: 40 }, credits: null, at: null },
  ],
};
const cycle: UsageData = { range: "cycle", tokens, sub };
const html = (d: UsageData, u: UsageStatus | null = usage, split?: "project" | "session" | "model") => renderToStaticMarkup(<UsageBody data={d} usage={u} now={NOW} {...(split ? { split } : {})} />);
const has = (h: string, ts: string[]) => {
  for (const t of ts) expect([t, h.includes(t)]).toEqual([t, true]);
};

describe("작업실 사용량(J1-4 지면 한 장)", () => {
  it("이번 주기: 큰 % · 남은 % · 진척 선(80 경고 인주 점) · 초기화 한 줄 · 「어디에 썼나」 줄(한도 %·새로 처리·세션 수) · 기록 없는 사용 · 그 밖", () => {
    const h = html(cycle);
    has(h, ["7일 한도에서 씀", 'aria-label="92%"', "8%</span> 남음", "80 경고", "오늘 오후 11:00에 0%로", "· 11시간 남음", "어디에 썼나", "새로 처리 101M", "세션 13개", "60%", "30%", "기록 없는 사용", "그 밖 2개", "tiny, oc"]);
    // 진척 선(화면 읽기)에 프로젝트 몫, 쓴 만큼이 먹(ccu-meter__fill) — 92 칸
    has(h, ["7일 한도 100% 중 92% 사용 — sample 60%, otto 30%", 'class="ccu-meter__fill" x="0" y="2" width="92"', "ccu-meter__warn"]);
    // 남은 몫이 경고(80 넘음)면 인주
    expect(h).toContain('class="ccu-hero__left t-seal"');
    // 나눠 보기는 LensRail(밑줄 세그먼트 탭 없음), 초록·빨강 점 없음
    expect(h).toContain('aria-label="나눠 보기"');
    expect(h).not.toContain("ccu-tabs");
    expect(h).not.toMatch(/ccu-sw|var\(--pine\)/);
    // 5시간 한도가 없는 계정이면 5시간 줄이 없다
    expect(h).not.toContain("5시간");
    // 날마다: % 위·토큰 아래, 시작·초기화 시각
    has(h, ["한도 %와 토큰", "11/11(수) 23:00 시작", "11/18(수) 23:00 초기화"]);
    // 토큰 내역 · 추정 안내는 caption 두 문장 + 「어떻게 셈하나」(구현 말투는 펼쳐야 보인다)
    has(h, ["캐시 쓰기", "7.9B", "30,256개", "프로젝트·세션·날·모델의 %는 추정이에요. 계정 사용률이 오른 만큼을 토큰 기록에 나눴어요.", "어떻게 셈하나"]);
    expect(h).not.toMatch(/no-session-persistence|마지막 기록|OTTO 앱/);
    const how = howLines(cycle.tokens, cycle.sub, true, true, "2026-11-18T02:40:00Z").join(" ");
    has(how, ["11/18(수) 11:40부터 쌓았어요", "「기록 없는 사용」은", "캐시 읽기는"]);
    // CSP: style 속성 없음
    expect(h).not.toMatch(/ style="/);
  });

  it("세션 줄: % 순 + 그 세션 토큰, 이름 있는 세션만 링크 / 모델 줄: Claude 아닌 모델은 0%", () => {
    const s = html(cycle, usage, "session");
    has(s, ["많이 쓴 세션 10개", "sample · sample-client", 'href="#/workshop/session/mbp/s1"', "새로 처리 31.0M", "OTTO 대화 · m1234567", "0.1% 미만", "새로 처리 1.1M"]);
    expect(s).not.toContain("#/workshop/session/OTTO");
    const m = html(cycle, usage, "model");
    has(m, ["opus-5-5", "90%", "deepseek/deepseek-v4-pro", "0%"]);
  });

  it("5시간 한도가 있으면 한 줄", () => {
    const h = html(cycle, { ...usage, noFiveHour: false, fiveHour: { percent: 46, resetsAt: "2026-11-18T05:13:00.000Z" } });
    has(h, ["5시간 한도", "46%", "오늘 오후 2:13에 풀립니다(2시간 13분 남음)"]);
  });

  it("오늘: 오늘 쓴 몫(추정) — 진척 선에서 어제까지는 ink-3, 오늘 몫이 먹. 날마다는 이번 주기 막대", () => {
    const todaySub: SubUsageSummary = { ...sub, range: "today", from: "2026-11-18", total: 4.1, untracked: 0, byDay: [{ date: "2026-11-18", percent: 4.1, est: false, projects: {} }], byProject: [{ project: "sample", percent: 4.1, sessions: 1 }] };
    const h = html({ range: "today", tokens: { ...tokens, range: "today", from: "2026-11-18" }, sub: todaySub, cycleTokens: tokens, cycleSub: sub });
    // 선 아래 한 줄이 선의 뜻을 말한다(큰 숫자 4.1% 와 선의 끝 92% 가 어긋나 보이지 않게)
    has(h, ["이번 주기 92% 가운데", "오늘 4.1%"]);
    has(h, ['aria-label="4.1%"', "오늘 쓴 몫 · 추정", "어제까지 88%", "8%</span> 남음", "11/11(수) 23:00 시작", 'class="ccu-meter__past"', 'class="ccu-meter__fill" x="87.9" y="2" width="4.1"']);
  });

  it("30일: 큰 토큰 수 + 주기마다 끝 % 와 그 % 의 선, 표본 전 주기는 「% 기록 없음」", () => {
    const sub30: SubUsageSummary = {
      ...sub,
      range: "30d",
      cycles: [
        { start: "2026-11-11T14:00:00.000Z", end: "2026-11-18T14:00:00.000Z", percent: 92, fresh: 216_000_000, current: true },
        { start: "2026-11-04T14:00:00.000Z", end: "2026-11-11T14:00:00.000Z", percent: null, fresh: 194_000_000, current: false },
      ],
    };
    const h = html({ range: "30d", tokens: { ...tokens, range: "30d" }, sub: sub30 });
    has(h, ["176M", "30일 동안 새로 처리한 토큰", "11/11 – 11/18", "이번 주기", "새로 처리 216M", "92%", "11/4 – 11/11", "% 기록 없음", "11/18부터 쌓기 시작해", "새로 처리한 토큰"]);
    expect(h).not.toContain("%는 추정이에요");
  });

  it("사용률 표본이 없으면(옛 core 포함) 토큰만, 이번 주기 대신 최근 7일이면 그렇게 적는다", () => {
    const h = html({ range: "cycle", tokens: { ...tokens, fallback: true }, sub: null }, { ...usage, accounts: [] });
    has(h, ['aria-label="92%"', "나눈 기록 없음", "최근 7일로 셉니다", "새로 처리한 토큰"]);
    const none = html({ range: "cycle", tokens: { ...tokens, totals: sums(0, 0, 0, 0, 0), byProject: [], topSessions: [], byModel: [], byDay: [] }, sub: null }, null);
    has(none, ["이 기간엔 기록이 없습니다"]);
  });

  it("날마다: 값이 하나도 없으면(0% 만 늘어선 날) 막대를 그리지 않고 한 문장", () => {
    const zero: SubUsageSummary = { ...sub, byDay: sub.byDay.map((d) => ({ ...d, percent: 0 })) };
    const flat: TokenSummary = { ...tokens, byDay: tokens.byDay.map((d) => ({ ...d, ...sums(0, 0, 0, 0, 0) })) };
    expect(dayBars({ range: "cycle", tokens: flat, sub: zero })).toBeNull();
    // 한도 % 가 다 0 이어도 토큰이 있으면 토큰 막대로
    expect(dayBars({ range: "cycle", tokens, sub: zero })?.usePct).toBe(false);
    const h = html({ range: "cycle", tokens: flat, sub: zero });
    expect(h).toContain("이 기간엔 아직 날마다 나눌 만큼 쌓이지 않았어요.");
    expect(h).not.toContain("ccu-days__svg");
  });

  it("주소 #/workshop/usage(옛 #/cc/usage 는 옮겨 적음), 숫자 줄임, % 글, 기간 기억(옛 7d → 이번 주기), 띠 이름 자르기", () => {
    expect(parseHash("#/workshop/usage").route).toEqual({ view: "tab", tab: "workshop", path: ["usage"] });
    expect(parseHash("#/cc/usage").canonical).toBe("#/workshop/usage");
    expect([999, 1234, 123_456, 12_345_678, 8_131_900_000].map(tokenShort)).toEqual(["999", "1.2K", "123K", "12.3M", "8.1B"]);
    expect([26.04, 5.04, 0.02, 0].map(pct)).toEqual(["26%", "5.0%", "0.1% 미만", "0%"]);
    expect(["7d", "today", "30d", "cycle", null, "x"].map(readRange)).toEqual(["cycle", "today", "30d", "cycle", "cycle", "cycle"]);
    expect(fit("sample (자동)", 200, 13)).toBe("sample (자동)");
    expect(fit("some-photo", 50, 13)).toBe("some…");
    expect(fit("some-photo", 10, 13)).toBe("");
  });
});

describe("기간 고르기(U40 받아들임)", () => {
  it("사용량 화면은 기간 「이번 주기·오늘·30일」 LensRail 을 이 차례로 내고, 처음엔 이번 주기. 계정은 색 점 없이 「지금」 낱말", () => {
    expect([...USAGE_RANGES]).toEqual(["cycle", "today", "30d"]);
    const h = renderToStaticMarkup(<UsagePane refreshKey={0} now={NOW} onError={() => {}} />);
    expect(h).toContain('<h1 class="t-display ccu-head__title">사용량</h1>');
    const opts = [...h.matchAll(/<button[^>]*role="tab"[^>]*aria-selected="(true|false)"[^>]*>([^<]+)<\/button>/g)].map((m) => [m[2], m[1]]);
    expect(opts).toEqual([
      ["이번 주기", "true"],
      ["오늘", "false"],
      ["30일", "false"],
    ]);
  });
});
