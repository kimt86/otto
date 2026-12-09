import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { AccountService, cswapCli, isLoginFailure, loadAccounts, LOCAL_ACCOUNTS_FILE, recoverySuggestion, resolveAccountsFile, swapRowsFrom, switchAskKey, switchSuggestion, type Account, type AccountUsage, type Keychain, type SwapCli, type SwapRow } from "./accounts.ts";

const AT = "2026-11-03T00:00:00.000Z";
const A: Account = { id: "acct-a", email: "acct-a@example.com", keychain: "otto-claude-oauth-token" };
const B: Account = { id: "acct-b", email: "acct-b@example.com", keychain: "otto-claude-token-acct-b" };
const keys: Record<string, string> = { "otto-claude-oauth-token": "tok-A", "otto-claude-token-acct-b": "tok-B" };
const fakeKc = (reads: string[] = []): Keychain => ({ read: (s) => (reads.push(s), keys[s] ?? null), has: (s) => s in keys });
const tmpFile = () => path.join(mkdtempSync(path.join(os.tmpdir(), "otto-acct-")), "account");
const usage = (session: number, weekly: number): AccountUsage => ({ session: { percent: session, resetsAt: null }, weekly: { percent: weekly, resetsAt: "2026-11-04T14:00:00Z" }, credits: null, at: AT });
const row = (a: Account, active: boolean, o: Partial<SwapRow> = {}): SwapRow => ({ email: a.email, active, status: "ok", usage: usage(active ? 37 : 1, active ? 100 : 47), ...o });

/** 가짜 cswap: 지금 계정을 기억한다 */
function fakeSwap(o: { rows?: () => SwapRow[]; failSwitch?: string; failList?: string } = {}) {
  const s = {
    active: A.email,
    switched: [] as string[],
    lists: 0,
    list: async () => {
      s.lists++;
      if (o.failList) throw new Error(o.failList);
      return o.rows?.() ?? [row(A, s.active === A.email), row(B, s.active === B.email)];
    },
    switchTo: async (email: string) => {
      if (o.failSwitch) throw new Error(o.failSwitch);
      s.switched.push(email);
      s.active = email;
    },
    addCurrent: async () => undefined,
  };
  return s satisfies SwapCli;
}
const svc = (o: { file?: string; swap?: SwapCli; reads?: string[]; fallback?: string; onExternal?: (f: string | null, t: string) => void } = {}) =>
  new AccountService({ accounts: [A, B], file: o.file ?? tmpFile(), keychain: fakeKc(o.reads), fallbackToken: o.fallback, swap: o.swap ?? fakeSwap(), ...(o.onExternal ? { onExternal: o.onExternal } : {}) });

describe("계정 목록·cswap 풀이", () => {
  it("config/accounts.json 을 읽는다(비밀값 없음)", () => {
    const f = path.join(mkdtempSync(path.join(os.tmpdir(), "otto-acc-")), "a.json");
    writeFileSync(f, JSON.stringify({ accounts: [A, B, { id: "BAD ID", email: "x", keychain: "y" }] }));
    expect(loadAccounts(f).map((a) => a.id)).toEqual(["acct-a", "acct-b"]);
    expect(loadAccounts("/없는/파일")).toEqual([]);
    expect(loadAccounts(path.resolve(import.meta.dirname, "../../../config/accounts.json")).map((a) => a.id)).toEqual(["acct-a", "acct-b", "acct-c"]);
  });
  it("실제 계정 파일(accounts.local.json)이 있으면 그것을, 없으면 지금처럼 accounts.json 을 고른다(C3-1)", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "otto-acc-cfg-"));
    writeFileSync(path.join(dir, "accounts.json"), JSON.stringify({ accounts: [A] }));
    expect(resolveAccountsFile(dir)).toBe(path.join(dir, "accounts.json"));
    expect(loadAccounts(resolveAccountsFile(dir)).map((a) => a.id)).toEqual(["acct-a"]);
    writeFileSync(path.join(dir, LOCAL_ACCOUNTS_FILE), JSON.stringify({ accounts: [B] }));
    expect(resolveAccountsFile(dir)).toBe(path.join(dir, "accounts.local.json"));
    expect(loadAccounts(resolveAccountsFile(dir)).map((a) => a.id)).toEqual(["acct-b"]);
  });
  it("cswap list --json → 계정별 5시간·7일·크레딧(달러 → 센트)", () => {
    const rows = swapRowsFrom(
      {
        accounts: [
          { email: A.email, active: true, usageStatus: "ok", usageFetchedAt: "2026-11-02T23:44:48Z", usage: { fiveHour: { pct: 0 }, sevenDay: { pct: 100, resetsAt: "2026-11-04T14:00:00Z" }, spend: { used: 134.43, limit: 300, currency: "USD" } } },
          { email: B.email, active: false, usageStatus: "relogin_required", usage: null },
        ],
      },
      AT,
    );
    expect(rows[0]).toMatchObject({ active: true, status: "ok", usage: { session: { percent: 0 }, weekly: { percent: 100 }, at: "2026-11-02T23:44:48Z", credits: { enabled: true, usedMinor: 13443, limitMinor: 30000, currency: "USD" } } });
    expect(rows[1]).toMatchObject({ active: false, status: "relogin_required", usage: null });
    expect(rows[0]!.usage).not.toHaveProperty("noFiveHour");
    expect(swapRowsFrom({ nope: 1 }, AT)).toEqual([]);
    expect(swapRowsFrom(null, AT)).toEqual([]);
  });
  it("사용량은 읽었는데 5시간 칸이 없으면(울트라 — 11-07 실측 모양) 5시간 제한 없음, 못 읽은 계정은 그냥 없음", () => {
    const rows = swapRowsFrom(
      {
        accounts: [
          { email: A.email, active: true, usageStatus: "ok", usage: { sevenDay: { pct: 17, resetsAt: "2026-11-11T14:00:00+00:00" }, scoped: [{ name: "Fable", pct: 0 }] } },
          { email: B.email, active: false, usageStatus: "ok", usage: { fiveHour: { pct: 0 }, sevenDay: { pct: 3 } } },
          { email: "c@x", active: false, usageStatus: "unavailable", usage: null },
        ],
      },
      AT,
    );
    expect(rows[0]!.usage).toMatchObject({ session: null, noFiveHour: true, weekly: { percent: 17 } });
    expect(rows[1]!.usage).toMatchObject({ session: { percent: 0 }, weekly: { percent: 3 } });
    expect(rows[1]!.usage).not.toHaveProperty("noFiveHour");
    expect(rows[2]!.usage).toBeNull();
  });
  it("로그인 문제 글만 고른다(요금 한도·서버 오류는 아님)", () => {
    for (const s of ["authentication_failed", "invalid_request · Your apiKeyHelper script is failing", "Not logged in · Please run /login", "Login expired · Please run /login"]) expect(isLoginFailure(s)).toBe(true);
    for (const s of ["rate_limit · You've hit your session limit", "server_error", "", undefined]) expect(isLoginFailure(s)).toBe(false);
  });
});

describe("cswap 부르기(가짜 실행 파일)", () => {
  const script = (body: string) => {
    const f = path.join(mkdtempSync(path.join(os.tmpdir(), "otto-cswap-")), "cswap");
    writeFileSync(f, `#!/bin/bash\n${body}\n`);
    chmodSync(f, 0o755);
    return f;
  };
  const env = { PATH: "/usr/bin:/bin", HOME: "/tmp", CLAUDE_CODE_OAUTH_TOKEN: "tok-비밀" } as NodeJS.ProcessEnv;
  it("OTTO 토큰을 환경으로 넘기지 않는다", async () => {
    const f = script('echo "{\\"accounts\\":[{\\"email\\":\\"${CLAUDE_CODE_OAUTH_TOKEN:-none}\\"}]}"');
    expect((await cswapCli(f, env).list())[0]!.email).toBe("none");
  });
  it("실패 이유: 미설치·JSON 오류·종료 코드", async () => {
    await expect(cswapCli("/없는/cswap", env).list()).rejects.toThrow("설치되어 있지 않습니다");
    await expect(cswapCli(script('echo \'{"error":{"message":"No account found"}}\'; exit 1'), env).switchTo("x")).rejects.toThrow("No account found");
    await expect(cswapCli(script("exit 3"), env).switchTo("x")).rejects.toThrow("종료 코드 3");
    await expect(cswapCli(script("echo '잠겼음 sk-ant-oat01-abc' >&2; exit 1"), env).addCurrent()).rejects.toThrow("claude-swap 오류: 잠겼음 ***");
  });
  it("전환은 이메일로 --json", async () => {
    const log = path.join(mkdtempSync(path.join(os.tmpdir(), "otto-cswap-")), "args");
    await cswapCli(script(`echo "$@" > ${log}; echo '{}'`), env).switchTo(B.email);
    expect(readFileSync(log, "utf8").trim()).toBe(`switch ${B.email} --json`);
  });
});

describe("AccountService", () => {
  it("전환: cswap 이 성공해야 파일이 바뀌고, 실패하면 그대로·이유를 던진다(S1)", async () => {
    const file = tmpFile();
    const ok = fakeSwap();
    const s = svc({ file, swap: ok });
    await s.switchTo(B.id);
    expect(ok.switched).toEqual([B.email]);
    expect(readFileSync(file, "utf8")).toBe("acct-b\n");
    expect(s.currentId()).toBe(B.id);
    expect(s.switchFailure()).toBeNull();

    const file2 = tmpFile();
    const bad = svc({ file: file2, swap: fakeSwap({ failSwitch: "claude-swap 오류: 잠김" }) });
    await expect(bad.switchTo(B.id)).rejects.toThrow("잠김");
    expect(bad.currentId()).toBe(A.id);
    expect(bad.switchFailure()).toMatchObject({ to: B.id, message: "claude-swap 오류: 잠김" });
    await expect(svc().switchTo("nobody")).rejects.toThrow("모르는 계정");
  });
  it("열쇠: 지금 계정 것을 계정마다 한 번, 바꾸면 다음부터 새 계정 것, 못 읽으면 기본 열쇠", async () => {
    const reads: string[] = [];
    const s = svc({ reads, fallback: "env-A" });
    expect(s.token()).toBe("tok-A");
    expect(s.token()).toBe("tok-A");
    expect(reads).toEqual(["otto-claude-oauth-token"]);
    await s.switchTo(B.id);
    expect(s.token()).toBe("tok-B");
    const none = new AccountService({ accounts: [A], file: tmpFile(), keychain: { read: () => null, has: () => false }, fallbackToken: "env-A", swap: fakeSwap() });
    expect(none.token()).toBe("env-A");
  });
  it("views: 사용량은 자기 계정 값, 문제 있는 계정은 바꿀 수 없다, 열쇠 값은 없다(S5·S9)", async () => {
    const s = svc({ swap: fakeSwap({ rows: () => [row(A, true), row(B, false, { status: "relogin_required", usage: null })] }) });
    await s.tick();
    const [a, b] = s.views();
    expect(a).toMatchObject({ current: true, swapReady: true, problem: null });
    expect(a!.usage?.weekly?.percent).toBe(100);
    expect(b).toMatchObject({ current: false, registered: true, swapReady: false, problem: "로그인이 만료됐습니다", usage: null });
    expect(JSON.stringify(s.views())).not.toContain("tok-");
    const none = svc({ swap: fakeSwap({ rows: () => [row(A, true)] }) });
    await none.tick();
    expect(none.views()[1]).toMatchObject({ registered: false, swapReady: false, usage: null });
  });
  it("cswap 을 못 읽으면 값을 지우고 이유를 남기며 앱은 돈다, 다시 되면 지운다(S5)", async () => {
    let fail = false;
    const inner = fakeSwap();
    const s = svc({ swap: { ...inner, list: async () => { if (fail) throw new Error("설치되어 있지 않습니다"); return inner.list(); } } });
    await s.tick();
    expect(s.views()[0]!.usage).not.toBeNull();
    fail = true;
    await s.tick();
    expect(s.swapError()).toContain("설치");
    expect(s.views()[0]!.usage).toBeNull();
    fail = false;
    await s.tick();
    expect(s.swapError()).toBeNull();
  });
  it("바깥에서 바꾸면 따라오고 알린다, 내가 바꾸는 도중의 옛 읽기는 무시한다(S7)", async () => {
    const seen: string[] = [];
    const swap = fakeSwap();
    const s = svc({ swap, onExternal: (f, t) => seen.push(`${f}>${t}`) });
    swap.active = B.email;
    await s.tick();
    expect(s.currentId()).toBe(B.id);
    expect(seen).toEqual([`${A.id}>${B.id}`]);
    await s.tick();
    expect(seen).toHaveLength(1);

    // 전환 전에 시작한 읽기가 전환 뒤에 끝나도 되돌리지 않는다
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow = fakeSwap();
    const seen2: string[] = [];
    const s2 = svc({ swap: { ...slow, list: async () => { const rows = await slow.list(); await gate; return rows; }, switchTo: slow.switchTo }, onExternal: (f, t) => seen2.push(`${f}>${t}`) });
    const reading = s2.tick();
    await s2.switchTo(B.id);
    release();
    await reading;
    expect(s2.currentId()).toBe(B.id);
    expect(seen2).toEqual([]);
  });
  it("로그인 문제 기억: 30분 뒤·전환하면 지운다(S6)", async () => {
    let t = Date.parse(AT);
    const s = new AccountService({ accounts: [A, B], file: tmpFile(), keychain: fakeKc(), swap: fakeSwap(), now: () => t });
    s.noteLoginFailure("authentication_failed");
    expect(s.loginTrouble()).toMatchObject({ accountId: A.id, reason: "authentication_failed" });
    t += 31 * 60_000;
    expect(s.loginTrouble()).toBeNull();
    s.noteLoginFailure("x");
    await s.switchTo(B.id);
    expect(s.loginTrouble()).toBeNull();
  });
  it("로그인 문제 뒤에 지금 계정 사용량을 새로 읽으면 알림을 지운다, 옛 값이면 그대로", async () => {
    const t = Date.parse(AT);
    let at = "2026-11-02T00:00:00.000Z";
    const swap = fakeSwap({ rows: () => [row(A, true, { usage: { ...usage(0, 0), at } }), row(B, false)] });
    const s = new AccountService({ accounts: [A, B], file: tmpFile(), keychain: fakeKc(), swap, now: () => t });
    s.noteLoginFailure("authentication_failed");
    await s.tick();
    expect(s.loginTrouble()).not.toBeNull();
    at = "2026-11-03T00:05:00.000Z";
    await s.tick();
    expect(s.loginTrouble()).toBeNull();
  });
  it("평소 읽기는 마지막 읽기가 5분 넘었을 때만 — 앱이 1분마다 물으면 끼어들지 않는다", async () => {
    vi.useFakeTimers();
    try {
      const swap = fakeSwap();
      const s = new AccountService({ accounts: [A], file: tmpFile(), keychain: fakeKc(), swap, now: () => Date.now() });
      s.start(20_000, 300_000);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(swap.lists).toBe(1);
      for (let i = 0; i < 4; i++) {
        await vi.advanceTimersByTimeAsync(60_000);
        await s.refreshIfStale();
      }
      expect(swap.lists).toBe(5);
      await vi.advanceTimersByTimeAsync(290_000);
      expect(swap.lists).toBe(5);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(swap.lists).toBe(6);
      s.stop();
    } finally {
      vi.useRealTimers();
    }
  });
  it("한 주기에 한 번만 묻는 열쇠: 풀리는 때가 1초 안에서 흔들려도 같다", () => {
    expect(switchAskKey("a", "2026-11-04T14:00:00.218590+00:00")).toBe(switchAskKey("a", "2026-11-04T13:59:59.938383+00:00"));
    expect(switchAskKey("a", "2026-11-04T14:00:00Z")).toBe("a:2026-11-04T14:00:00.000Z");
    expect(switchAskKey("a", "2026-11-11T14:00:00Z")).not.toBe(switchAskKey("a", "2026-11-04T14:00:00Z"));
    expect(switchAskKey("a", null)).toBe("a:");
  });
  it("바꿀 계정 제안(C4): 지금 7일 100% 이고 다른 계정이 쓸 수 있고 남았을 때만", () => {
    const u = (w: number) => usage(0, w);
    const v = (id: string, current: boolean, w: number, swapReady = true) => ({ id, current, swapReady, usage: u(w) });
    expect(switchSuggestion([v("a", true, 100), v("b", false, 50)])).toBe("b");
    expect(switchSuggestion([v("a", true, 90), v("b", false, 50)])).toBeNull();
    expect(switchSuggestion([v("a", true, 100), v("b", false, 100)])).toBeNull();
    expect(switchSuggestion([v("a", true, 100), v("b", false, 50, false)])).toBeNull();
  });
  it("복구 제안(S6): 남은 계정 먼저, 다 찼어도 쓸 수 있으면 그 계정, 없으면 null", () => {
    const v = (id: string, current: boolean, w: number, swapReady = true) => ({ id, current, swapReady, usage: usage(0, w) });
    expect(recoverySuggestion([v("a", true, 0), v("b", false, 100), v("c", false, 10)])).toBe("c");
    expect(recoverySuggestion([v("a", true, 0), v("b", false, 100)])).toBe("b");
    expect(recoverySuggestion([v("a", true, 0), v("b", false, 10, false)])).toBeNull();
  });
});

describe("사용 한도 — 안경 실시간 호출은 다른 계정 열쇠(11-05)", () => {
  it("지금 계정이 한도면 realtimeToken 은 다른 계정 것, 풀리면 다시 지금 계정 — 지금 계정·token() 은 그대로", () => {
    let now = Date.parse("2026-11-04T06:00:00Z");
    const s = new AccountService({ accounts: [A, B], file: tmpFile(), keychain: fakeKc(), swap: fakeSwap(), now: () => now });
    expect(s.realtimeAccount()).toBe("acct-a");
    expect(s.realtimeToken()).toBe("tok-A");
    expect(s.accountOfToken("tok-A")).toBe("acct-a");
    expect(s.markLimited("acct-a", now + 60_000, "You've hit your limit")).toBe(true);
    expect(s.markLimited("acct-a", now + 60_000, "again")).toBe(false); // 이미 한도 — 다시 알리지 않음
    expect(s.realtimeAccount()).toBe("acct-b");
    expect(s.realtimeToken()).toBe("tok-B");
    expect(s.accountOfToken("tok-B")).toBe("acct-b");
    expect(s.currentId()).toBe("acct-a");
    expect(s.token()).toBe("tok-A");
    now += 60_001;
    expect(s.limitedUntil("acct-a")).toBeNull();
    expect(s.realtimeToken()).toBe("tok-A");
    expect(s.markLimited("acct-a", now + 1000, "x")).toBe(true); // 풀린 뒤 다시 걸리면 새로 알림
  });

  it("두 계정 모두 한도면 지금 계정, 다른 계정 열쇠가 없으면 지금 계정", () => {
    const now = Date.parse("2026-11-04T06:00:00Z");
    const s = new AccountService({ accounts: [A, B], file: tmpFile(), keychain: fakeKc(), swap: fakeSwap(), now: () => now });
    s.markLimited("acct-a", now + 60_000, "x");
    s.markLimited("acct-b", now + 60_000, "x");
    expect(s.realtimeAccount()).toBe("acct-a");
    const noB = new AccountService({ accounts: [A, B], file: tmpFile(), keychain: { read: (k) => (k === A.keychain ? "tok-A" : null), has: () => true }, swap: fakeSwap(), now: () => now });
    noB.markLimited("acct-a", now + 60_000, "x");
    expect(noB.realtimeAccount()).toBe("acct-a");
    expect(noB.realtimeToken()).toBe("tok-A");
  });

  it("accountOfToken: 모르는 열쇠는 null, 기본 열쇠는 첫 계정", () => {
    const s = svc({ fallback: "tok-fallback" });
    expect(s.accountOfToken(undefined)).toBeNull();
    expect(s.accountOfToken("tok-?")).toBeNull();
    expect(s.accountOfToken("tok-fallback")).toBe("acct-a");
  });
});
