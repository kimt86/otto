// Claude 계정 모듈(U10) 시험: 실제 core(포트 0·임시 데이터·메모리 비밀) + 가짜 cswap·고정 시각.
// - 자동 전환: A 의 5시간·7일 중 하나가 99% 면 C 로, A 가 풀리면(초기화 +1분) A 로, B 는 손으로만(카드로 묻기)
// - 시험 core(OTTO_SECRETS=memory·OTTO_BACKGROUND=off)는 실제 Keychain·cswap·~/.otto-relay/account 를 부르지 않는다
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ACCOUNT_SWITCH, type AccountUsage, type SwapCli, type SwapRow } from "../accounts.ts";
import { startCore, type RunningCore } from "../core.ts";
import { MODULES } from "./index.ts";
import { accountPaths, AccountsController, createAccountsModule, kstShort, type AccountsModuleOptions } from "./accounts.ts";

const T0 = Date.parse("2026-12-08T03:00:00.000Z");
const running: RunningCore[] = [];
afterEach(async () => {
  for (const c of running.splice(0)) await c.stop();
});

const EMAIL = { a: "acct-a@example.com", b: "acct-b@example.com", c: "acct-c@example.com" };
const tmp = (p: string) => mkdtempSync(path.join(tmpdir(), p));

function testEnv(dataDir = tmp("otto-acc-mod-")): NodeJS.ProcessEnv {
  return {
    OTTO_DATA_DIR: dataDir,
    OTTO_WEB_PORT: "0",
    OTTO_MACHINE_PORT: "0",
    OTTO_RELAY_PORT: "0",
    OTTO_SECRETS: "memory",
    OTTO_TEST_MODE: "1",
    OTTO_ACCESS: "off",
    OTTO_BACKGROUND: "off",
    OTTO_CC_POLICY_FILE: path.join(tmp("otto-cc-pol-"), "none.yaml"),
    OTTO_POLICY_FILE: path.join(tmp("otto-pol-"), "none.yaml"),
  };
}

async function start(o: AccountsModuleOptions = {}, dataDir?: string): Promise<{ core: RunningCore; ctl: AccountsController; dataDir: string }> {
  const env = testEnv(dataDir);
  const modules = MODULES.map((m) => (m.name === "accounts" ? createAccountsModule(o) : m));
  const core = await startCore({ env, modules, log: () => {} });
  running.push(core);
  return { core, ctl: core.ctx.services.get("accounts")!, dataDir: env.OTTO_DATA_DIR! };
}

const win = (percent: number, resetsAt: string | null) => ({ percent, resetsAt });
const usage = (session: number, weekly: number, o: { sessionResets?: string; weeklyResets?: string } = {}): AccountUsage => ({
  session: win(session, o.sessionResets ?? new Date(T0 + 2 * 3600_000).toISOString()),
  weekly: win(weekly, o.weeklyResets ?? new Date(T0 + 3 * 86_400_000).toISOString()),
  credits: null,
  at: new Date(T0).toISOString(),
});

/** 가짜 cswap: 계정마다 사용량을 시험이 바꾼다. 부른 것을 적는다 */
function fakeSwap(use: Record<"a" | "b" | "c", AccountUsage | null>, active: "a" | "b" | "c" = "a") {
  const s = {
    use,
    active: EMAIL[active],
    switched: [] as string[],
    calls: 0,
    list: async (): Promise<SwapRow[]> => {
      s.calls++;
      return (["a", "b", "c"] as const).map((k) => ({ email: EMAIL[k], active: s.active === EMAIL[k], status: "ok", usage: s.use[k] }));
    },
    switchTo: async (email: string) => {
      s.calls++;
      s.switched.push(email);
      s.active = email;
    },
    addCurrent: async () => undefined,
  };
  return s satisfies SwapCli & Record<string, unknown>;
}

const audits = (core: RunningCore, action: string) => core.ctx.repo.listAudit(200).filter((e) => e.action === action);
const pendingSwitches = (core: RunningCore) => core.ctx.repo.listApprovals({ status: "pending", limit: 50 }).filter((a) => a.action === ACCOUNT_SWITCH);

describe("계정 자동 전환(시각 고정)", () => {
  it("A 의 5시간이 99% 면 C 로, A 가 풀리면(초기화 +1분) A 로 돌아온다", async () => {
    let now = T0;
    const swap = fakeSwap({ a: usage(99, 40), b: usage(0, 0), c: usage(10, 20) });
    const { core, ctl, dataDir } = await start({ swap, now: () => now });
    ctl.setRunning(true);
    await ctl.service.tick();
    await vi.waitFor(() => expect(swap.switched).toEqual([EMAIL.c]));
    await vi.waitFor(() => expect(ctl.service.currentId()).toBe("acct-c"));
    expect(readFileSync(path.join(dataDir, "account"), "utf8")).toBe("acct-c\n");
    await vi.waitFor(() => expect(audits(core, "account.auto_switch")[0]).toMatchObject({ target: "acct-c", detail: { reason: "fallback", from: "acct-a" } }));
    // 초기화 시각 직후(+1분 전)에는 옛 99% 값이 남아 있어도 그대로 C
    now = T0 + 2 * 3600_000 + 30_000;
    await ctl.service.tick();
    expect(swap.switched).toHaveLength(1);
    // 초기화 +1분이 지나면(옛 값이 남아 있어도 풀린 것으로) A 로
    now = T0 + 2 * 3600_000 + 61_000;
    await ctl.service.tick();
    await vi.waitFor(() => expect(swap.switched).toEqual([EMAIL.c, EMAIL.a]));
    expect(ctl.service.currentId()).toBe("acct-a");
    await vi.waitFor(() => expect(audits(core, "account.auto_switch")[0]).toMatchObject({ target: "acct-a", detail: { reason: "back" } }));
  });

  it("A 의 7일이 99% 여도 C 로(여유 있을 때만), C 도 막히면 그대로 둔다", async () => {
    const now = T0;
    const swap = fakeSwap({ a: usage(10, 99), b: usage(0, 0), c: usage(99, 10) });
    const { core, ctl } = await start({ swap, now: () => now });
    ctl.setRunning(true);
    await ctl.service.tick();
    expect(swap.switched).toEqual([]);
    // C 가 풀리면 옮긴다
    swap.use.c = usage(5, 10);
    await ctl.service.tick();
    await vi.waitFor(() => expect(swap.switched).toEqual([EMAIL.c]));
    await vi.waitFor(() => expect(audits(core, "account.auto_switch")).toHaveLength(1));
  });

  it("B 는 손으로만: A·C 가 다 막혀도 자동으로 B 로 가지 않고 카드로 묻는다. 손으로 B 로 바꿔도 A 가 풀리면 A 로", async () => {
    let now = T0;
    const swap = fakeSwap({ a: usage(10, 100), b: usage(0, 5), c: usage(100, 100) }, "c");
    const { core, ctl } = await start({ swap, now: () => now });
    ctl.setRunning(true);
    await ctl.service.tick();
    expect(swap.switched).toEqual([]);
    // 지금 계정(C)의 7일이 다 찼고 B 가 남아 있어 「바꿀까요」 카드(B 로) — 자동은 아님
    await vi.waitFor(() => expect(pendingSwitches(core)).toHaveLength(1));
    expect(pendingSwitches(core)[0]!.payload).toMatchObject({ from: "acct-c", to: "acct-b" });
    // 사용자가 손으로 B 로
    await ctl.switchAccount("acct-b", "me");
    expect(ctl.service.currentId()).toBe("acct-b");
    expect(audits(core, "account.switch")[0]).toMatchObject({ actor: "me", target: "acct-b" });
    // A 가 풀리면(초기화 지나 +1분) 손으로 바꿔 둔 B 에서도 A 로 돌아온다
    swap.use.a = usage(10, 20);
    now = T0 + 61_000;
    await ctl.service.tick();
    await vi.waitFor(() => expect(swap.switched.at(-1)).toBe(EMAIL.a));
  });

  it("OTTO_BACKGROUND=off(running 아님)면 사용량을 읽어도 바꾸지도 묻지도 알리지도 않는다", async () => {
    const swap = fakeSwap({ a: usage(100, 100), b: usage(0, 0), c: usage(0, 0) });
    const { core, ctl } = await start({ swap, now: () => T0 });
    await ctl.service.tick();
    ctl.onStopFailure("You've hit your limit · resets 3pm");
    await new Promise((r) => setTimeout(r, 30));
    expect(swap.switched).toEqual([]);
    expect(pendingSwitches(core)).toHaveLength(0);
    expect(audits(core, "account.limit")).toHaveLength(0);
    // 표본은 DB 만 건드리므로 쌓인다
    expect(ctl.subUsage.cycleStart()).not.toBeUndefined();
  });

  it("승인 카드로 계정을 바꾸면 cswap 으로 바꾸고 감사 로그에 남는다", async () => {
    const swap = fakeSwap({ a: usage(1, 1), b: usage(1, 1), c: usage(1, 1) });
    const { core, ctl } = await start({ swap, now: () => T0 });
    const a = await core.ctx.approvals.propose({ source: "agent", threadId: null, action: ACCOUNT_SWITCH, payload: { from: "acct-a", to: "acct-b" }, summary: "x", detail: "y" });
    expect(a.status).toBe("pending"); // alwaysAsk
    await core.ctx.approvals.approve(a.id);
    expect(swap.switched).toEqual([EMAIL.b]);
    expect(ctl.service.currentId()).toBe("acct-b");
  });
});

describe("한도 알림", () => {
  it("지금 계정이 100% 에 닿으면 같은 주기에 한 번만 알린다", async () => {
    const swap = fakeSwap({ a: usage(100, 50), b: usage(0, 0), c: usage(100, 100) });
    const { core, ctl } = await start({ swap, now: () => T0 });
    ctl.setRunning(true);
    await ctl.service.tick();
    await ctl.service.tick();
    expect(audits(core, "account.limit")).toHaveLength(1);
  });

  it("세션이 한도 글로 멈추면(StopFailure) 알리고, 로그인 문제 글이면 복구 카드", async () => {
    const swap = fakeSwap({ a: usage(10, 10), b: usage(0, 0), c: usage(0, 0) });
    const { core, ctl } = await start({ swap, now: () => T0 });
    ctl.setRunning(true);
    ctl.onStopFailure("You've hit your limit · resets 3pm");
    await vi.waitFor(() => expect(audits(core, "account.limit")).toHaveLength(1));
    expect(audits(core, "account.limit")[0]!.detail).toMatchObject({ stop: expect.stringContaining("hit your limit") });
    ctl.onStopFailure("authentication_failed");
    await vi.waitFor(() => expect(ctl.service.loginTrouble()).not.toBeNull());
  });

  it("모델 호출이 한도 글을 받으면 그 계정을 한도로 적고 안경 쪽 알림을 부른다", async () => {
    const swap = fakeSwap({ a: usage(10, 10), b: usage(0, 0), c: usage(0, 0) });
    const { core, ctl } = await start({ swap, now: () => T0 });
    const notices: string[] = [];
    // g2 모듈(U14b)이 g2.limitNotice 를 내준다 — 그 안경 서비스의 limitNotice 가 불리는지 본다
    vi.spyOn(core.ctx.services.get("g2")!, "limitNotice").mockImplementation((text) => void notices.push(text));
    ctl.onModelLimit("You've hit your limit · resets 6:30pm (Asia/Seoul)", undefined);
    expect(ctl.service.limitedUntil("acct-a")).toBeGreaterThan(T0);
    expect(audits(core, "model.limit")).toHaveLength(1);
    expect(notices).toHaveLength(1);
    ctl.onModelLimit("again", undefined); // 이미 한도 — 다시 알리지 않음
    expect(audits(core, "model.limit")).toHaveLength(1);
  });
});

describe("시험 core 는 실제 Keychain·cswap 을 부르지 않는다", () => {
  it("경로: memory 면 dataDir 안 가짜, keychain 이면 ~/.otto-relay/account·~/.local/bin/cswap", () => {
    expect(accountPaths({ secrets: "memory", dataDir: "/d" }, "/h")).toEqual({ fake: true, accountFile: "/d/account", cswap: "/d/fake-cswap" });
    expect(accountPaths({ secrets: "keychain", dataDir: "/d" }, "/h")).toEqual({ fake: false, accountFile: "/h/.otto-relay/account", cswap: "/h/.local/bin/cswap" });
  });

  it("뒤 작업 끔 core 는 가짜 실행기를 한 번도 안 부르고, 가짜 Keychain 은 「있음」 으로만 보인다", async () => {
    const dataDir = tmp("otto-acc-fake-");
    const record = path.join(dataDir, "cswap-calls.log");
    const fake = path.join(dataDir, "fake-cswap");
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(fake, `#!/bin/sh\necho "$@" >> ${JSON.stringify(record)}\necho '{"accounts":[]}'\n`, { mode: 0o755 });
    const { core, ctl } = await start({}, dataDir);
    await new Promise((r) => setTimeout(r, 100));
    const res = await core.web.request("/api/accounts");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { accounts: { id: string; hasKey: boolean; current: boolean }[] };
    expect(body.accounts.map((a) => [a.id, a.hasKey])).toEqual([["acct-a", true], ["acct-b", true], ["acct-c", true]]);
    expect(body.accounts.find((a) => a.current)!.id).toBe("acct-a");
    expect(existsSync(record)).toBe(false); // 가짜 실행기 기록 0건
    expect(ctl.service.token()).toBe(core.cfg.claudeOauthToken);
    expect(existsSync(path.join(dataDir, "account"))).toBe(false); // 읽기만 — 파일도 안 만듦
  });

  it("cfg.claudeOauthToken 은 지금 계정 열쇠를 따라간다", async () => {
    const swap = fakeSwap({ a: usage(1, 1), b: usage(1, 1), c: usage(1, 1) });
    const keys: Record<string, string> = { "otto-claude-oauth-token": "tok-a", "otto-claude-token-acct-b": "tok-b" };
    const { core, ctl } = await start({ swap, keychain: { read: (s) => keys[s] ?? null, has: (s) => s in keys } });
    expect(core.cfg.claudeOauthToken).toBe("tok-a");
    await ctl.switchAccount("acct-b", "me");
    expect(core.cfg.claudeOauthToken).toBe("tok-b");
  });
});

describe("API", () => {
  it("/api/usage·/api/cc/tokens·/api/cc/sub-usage 가 core 에 붙어 있다", async () => {
    const swap = fakeSwap({ a: usage(10, 20), b: usage(0, 0), c: usage(0, 0) });
    const { core } = await start({ swap, now: () => T0 });
    const u = (await (await core.web.request("/api/usage")).json()) as { accounts: { id: string; sevenDay: { percent: number } }[] };
    expect(u.accounts[0]).toMatchObject({ id: "acct-a", sevenDay: { percent: 20 } });
    expect((await core.web.request("/api/cc/tokens?range=7d")).status).toBe(200);
    expect((await core.web.request("/api/cc/tokens?range=bad")).status).toBe(400);
    expect((await core.web.request("/api/cc/sub-usage?range=cycle")).status).toBe(200);
  });

  it("모듈 background 가 돌 때만 자동 동작을 켜고, 끄면 다시 멈춘다", async () => {
    const swap = fakeSwap({ a: usage(10, 10), b: usage(0, 0), c: usage(0, 0) });
    const { core, ctl } = await start({ swap, now: () => T0 });
    const mod = core.modules.find((m) => m.name === "accounts")!;
    ctl.onStopFailure("You've hit your limit"); // background 전 — 아무것도 안 함
    await new Promise((r) => setTimeout(r, 20));
    expect(audits(core, "account.limit")).toHaveLength(0);
    const stop = (await mod.background!(core.ctx)) as () => void;
    ctl.onStopFailure("You've hit your limit");
    await vi.waitFor(() => expect(audits(core, "account.limit")).toHaveLength(1));
    stop();
    ctl.onStopFailure("You've hit your limit again"); // 끈 뒤 — 같은 시간 키는 이미 알렸지만 이전에 running 이 꺼져 아예 안 부른다
    expect(audits(core, "account.limit")).toHaveLength(1);
  });

  it("kstShort", () => {
    expect(kstShort("2026-11-04T14:00:00Z")).toBe("11/4(수) 23:00");
  });
});
