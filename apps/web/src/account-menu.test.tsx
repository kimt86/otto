import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AccountNotice, AccountRows, AccountSetup } from "./account-menu.tsx";
import type { AccountsState } from "./api.ts";

const at = "2026-11-01T13:00:00.000Z";
const state: AccountsState = {
  askOnFull: true,
  swapError: null,
  trouble: null,
  switchFailed: null,
  accounts: [
    { id: "acct-alpha", email: "acct-alpha@example.com", keychain: "otto-claude-oauth-token", current: true, hasKey: true, registered: true, problem: null, swapReady: true, fiveHour: { percent: 37 }, sevenDay: { percent: 100 }, credits: { enabled: true, usedMinor: 4809, limitMinor: null, currency: "USD", at }, at },
    { id: "acct-beta", email: "acct-beta@example.com", keychain: "otto-claude-token-acct-beta", current: false, hasKey: false, registered: false, problem: null, swapReady: false, fiveHour: null, sevenDay: null, credits: null, at: null },
  ],
};

describe("계정 목록(C1)", () => {
  it("두 계정·표지·지금 계정·사용량 요약, 지금 계정은 누를 수 없다", () => {
    const h = renderToStaticMarkup(<AccountRows state={state} switchTo={async () => true} />);
    expect(h).toContain("acct-alpha@example.com");
    expect(h).toContain("acct-beta@example.com");
    expect(h).toContain("5시간 37%, 7일 100%, 크레딧 $48.09");
    expect(h).toContain("세션 로그인 없음 — 설정 › 계정에서 준비, 사용량 확인 안 됨");
    expect(h).toContain("acct-row__usage--full");
    // 지금 계정 + 로그인 없는 B
    expect(h.match(/<button[^>]*disabled/g)).toHaveLength(2);
    const ready = renderToStaticMarkup(<AccountRows state={{ ...state, accounts: [state.accounts[0]!, { ...state.accounts[1]!, swapReady: true }] }} switchTo={async () => true} />);
    expect(ready.match(/<button[^>]*disabled/g)).toHaveLength(1);
    expect(h).toMatch(/aria-label="B 계정 acct-beta@example.com — 이 계정으로 바꾸기/);
  });
  afterEach(() => vi.useRealTimers());
  it("5시간 제한이 없는 계정(울트라)은 메뉴 줄에 「5시간」이 없다", () => {
    // 시계를 시험 시각에 고정 — 아니면 「185시간 전」 같은 지난 시간 글에 「5시간」이 들어가 날짜에 따라 실패한다
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(at));
    const ultra = { ...state, accounts: [{ ...state.accounts[0]!, fiveHour: null, noFiveHour: true }, state.accounts[1]!] };
    const h = renderToStaticMarkup(<AccountRows state={ultra} switchTo={async () => true} />);
    expect(h).toContain("7일 100%, 크레딧 $48.09");
    expect(h).not.toContain("5시간");
  });
});

describe("설정 › 계정 준비(S8)", () => {
  it("없는 것만 사용자가 할 명령(키체인 항목 이름, 값 없음)", () => {
    const b = renderToStaticMarkup(<AccountSetup a={{ ...state.accounts[1]!, hasKey: false }} />);
    expect(b).toContain("<code>/login</code>");
    expect(b).toContain("<code>cswap add</code>");
    expect(b).toContain("<code>claude setup-token</code>");
    expect(b).toContain("<code>security add-generic-password -U -a &quot;$USER&quot; -s otto-claude-token-acct-beta -w</code>");
    const a = renderToStaticMarkup(<AccountSetup a={state.accounts[0]!} />);
    expect(a).not.toContain("<code>");
  });
  it("도구를 못 부르면 로그인을 다시 하라고 하지 않는다", () => {
    const b = renderToStaticMarkup(<AccountSetup a={state.accounts[1]!} swapBroken />);
    expect(b).not.toContain("/login");
  });
  it("로그인 문제 이유가 보인다", () => {
    const b = renderToStaticMarkup(<AccountSetup a={{ ...state.accounts[1]!, registered: true, problem: "로그인이 만료됐습니다" }} />);
    expect(b).toContain("로그인이 만료됐습니다");
  });
});

describe("알림(S1·S6)", () => {
  it("도구 실패·세션 로그인 문제를 보여 주고, 문제 없으면 아무것도 안 그린다", () => {
    expect(renderToStaticMarkup(<AccountNotice state={state} />)).toBe("");
    const h = renderToStaticMarkup(<AccountNotice state={{ ...state, swapError: "claude-swap 이 설치되어 있지 않습니다", trouble: { accountId: "acct-alpha", reason: "authentication_failed", at } }} />);
    expect(h).toContain("설치되어 있지 않습니다");
    expect(h).toContain("uv tool install");
    expect(h).toContain("authentication_failed");
    expect(h).toContain("지금 로그인을 등록");
    const f = renderToStaticMarkup(<AccountNotice state={{ ...state, switchFailed: { to: "acct-beta", message: "claude-swap 오류: 잠김", at } }} />);
    expect(f).toContain("계정을 바꾸지 못했습니다: claude-swap 오류: 잠김");
  });
});
