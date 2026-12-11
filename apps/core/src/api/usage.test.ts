// 사용량 줄·계정 API(2026-11-03 claude-swap, research/2026-11-03-계정-설정폴더/기준-swap.md S1·S5·S8) — 가짜 키체인·가짜 cswap.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ACCOUNT_SWITCH_ASK_KEY, AccountService, type Account, type SwapCli, type SwapRow } from "../accounts.ts";
import { usageRoutes } from "./usage.ts";

const AT = "2026-11-01T13:00:00.000Z";
const A: Account = { id: "acct-a", email: "acct-a@example.com", keychain: "k.a" };
const B: Account = { id: "acct-b", email: "acct-b@example.com", keychain: "k.b" };
const usage = (s: number, w: number) => ({ session: { percent: s, resetsAt: "2026-11-01T18:00:00Z" }, weekly: { percent: w, resetsAt: null }, credits: null, at: AT });
const fakeSwap = (rows: () => SwapRow[], o: { failSwitch?: string } = {}): SwapCli => ({
  list: async () => rows(),
  switchTo: async () => {
    if (o.failSwitch) throw new Error(o.failSwitch);
  },
  addCurrent: async () => undefined,
});
const statusLine = { fiveHour: { percent: 50 }, sevenDay: { percent: 60 }, at: "2026-11-01T12:00:00.000Z" };

function setup(o: { failB?: boolean; failSwitch?: string; ultraA?: boolean } = {}) {
  const kv = new Map<string, string>();
  const audits: string[] = [];
  let active = A.email;
  const swap = fakeSwap(
    () => [
      { email: A.email, active: active === A.email, status: "ok", usage: o.ultraA ? { session: null, noFiveHour: true, weekly: { percent: 17, resetsAt: null }, credits: null, at: AT } : usage(37, 100) },
      ...(o.failB ? [{ email: B.email, active: active === B.email, status: "unavailable", usage: null }] : [{ email: B.email, active: active === B.email, status: "ok", usage: usage(1, 0) }]),
    ],
    o,
  );
  const service = new AccountService({
    accounts: [A, B],
    file: path.join(mkdtempSync(path.join(os.tmpdir(), "otto-usage-")), "account"),
    keychain: { read: () => "secret-value", has: (s) => s === "k.a" },
    swap: { ...swap, switchTo: async (e) => (await swap.switchTo(e), void (active = e)) },
    now: () => Date.parse(AT),
  });
  const switched: string[] = [];
  const app = usageRoutes({ limits: () => statusLine as never }, {
    service,
    switchTo: async (id) => {
      await service.switchTo(id);
      switched.push(id);
    },
    repo: { getKv: (k: string) => kv.get(k), setKv: (k: string, v: string) => void kv.set(k, v), audit: (_: unknown, action: string) => void audits.push(action) } as never,
  });
  return { app, service, kv, switched, audits, setActive: (e: string) => (active = e) };
}
const json = async (r: Response | Promise<Response>) => (await r).json() as Promise<any>;
const post = (body: unknown) => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("GET /usage", () => {
  it("물을 때 읽기가 오래됐으면 읽기를 기다려 이번 응답에 지금 계정 값 + 다른 계정 요약", async () => {
    const { app } = setup();
    const u = await json(app.request("/usage"));
    expect(u.fiveHour).toEqual({ percent: 37, resetsAt: "2026-11-01T18:00:00Z" });
    expect(u.sevenDay).toEqual({ percent: 100 });
    expect(u.accounts.map((a: any) => [a.id, a.current, a.sevenDay?.percent])).toEqual([["acct-a", true, 100], ["acct-b", false, 0]]);
  });
  it("?cached=1 은 cswap 을 새로 부르지 않고 읽어 둔 값만(O-40 늘 보이는 사용량 줄)", async () => {
    const { app, service } = setup();
    let calls = 0;
    const list = (service as any).swap.list;
    (service as any).swap.list = async () => (calls++, list());
    const empty = await json(app.request("/usage?cached=1"));
    expect(calls).toBe(0);
    expect(empty).toMatchObject({ fiveHour: null, sevenDay: null });
    await service.tick();
    expect(calls).toBe(1);
    const u = await json(app.request("/usage?cached=1"));
    expect(calls).toBe(1);
    expect(u.fiveHour).toEqual({ percent: 37, resetsAt: "2026-11-01T18:00:00Z" });
  });
  it("B 로 바꿔도 A 칸은 A 값(S5), 못 읽은 계정만 확인 안 됨, 상태줄 값을 빌리지 않음", async () => {
    const { app, service } = setup({ failB: true });
    const u = await json(app.request("/usage"));
    expect(u.accounts[0].sevenDay.percent).toBe(100);
    expect(u.accounts[1].sevenDay).toBeNull();
    expect(u.accounts[1].at).toBeNull();
    await service.switchTo("acct-b");
    await service.tick();
    const b = await json(app.request("/usage"));
    expect(b).toMatchObject({ fiveHour: null, sevenDay: null, at: null });
    expect(b.accounts[0].sevenDay.percent).toBe(100);
  });
  it("5시간 제한이 없는 계정(울트라)은 noFiveHour — 상태줄의 옛 5시간으로 메꾸지 않음, 다른 계정·못 읽은 계정은 그대로", async () => {
    const { app } = setup({ ultraA: true, failB: true });
    const u = await json(app.request("/usage"));
    expect(u).toMatchObject({ fiveHour: null, noFiveHour: true, sevenDay: { percent: 17 } });
    expect(u.accounts[0]).toMatchObject({ id: "acct-a", fiveHour: null, noFiveHour: true });
    expect(u.accounts[1]).toMatchObject({ id: "acct-b", fiveHour: null, noFiveHour: false, at: null });
    const b = await json(setup().app.request("/usage"));
    expect(b.noFiveHour).toBe(false);
    expect(b.accounts.map((a: any) => a.noFiveHour)).toEqual([false, false]);
    const ua = setup({ ultraA: true }).app;
    await ua.request("/usage"); // /accounts 는 읽어 둔 값을 보인다
    const list = await json(ua.request("/accounts"));
    expect(list.accounts.map((a: any) => a.noFiveHour)).toEqual([true, false]);
  });
  it("계정 서비스 없이 상태줄 값만 있을 때: 7일만 있으면 noFiveHour", async () => {
    const only7 = usageRoutes({ limits: () => ({ sevenDay: { percent: 17 }, at: AT, host: "m" }) as never });
    expect(await json(only7.request("/usage"))).toMatchObject({ fiveHour: null, noFiveHour: true, sevenDay: { percent: 17 } });
    const both = usageRoutes({ limits: () => statusLine as never });
    expect((await json(both.request("/usage"))).noFiveHour).toBe(false);
    const none = usageRoutes({ limits: () => null });
    expect(await json(none.request("/usage"))).toMatchObject({ fiveHour: null, noFiveHour: false });
  });
  it("cswap 을 못 부르면 앱은 응답하고 모두 확인 안 됨(S5)", async () => {
    const service = new AccountService({
      accounts: [A, B],
      file: path.join(mkdtempSync(path.join(os.tmpdir(), "otto-usage-")), "account"),
      keychain: { read: () => null, has: () => true },
      swap: { ...fakeSwap(() => []), list: async () => { throw new Error("claude-swap 이 설치되어 있지 않습니다"); } },
    });
    const app = usageRoutes({ limits: () => statusLine as never }, { service, switchTo: async () => undefined });
    const u = await json(app.request("/usage"));
    expect(u).toMatchObject({ fiveHour: null, sevenDay: null });
    const l = await json(app.request("/accounts"));
    expect(l.swapError).toContain("설치되어 있지 않습니다");
    expect(l.accounts[0].registered).toBe(false);
  });
  it("계정 서비스 없이도 예전처럼 상태줄 값", async () => {
    const u = await json(usageRoutes({ limits: () => statusLine as never }).request("/usage"));
    expect(u).toMatchObject({ fiveHour: { percent: 50 }, sevenDay: { percent: 60 }, accounts: [] });
  });
});

describe("계정 API", () => {
  it("목록: 세션 로그인·OTTO 열쇠·묻기 켬, 열쇠 값은 없다", async () => {
    const { app, service } = setup();
    await service.tick();
    const r = await app.request("/accounts");
    const text = await r.text();
    expect(text).not.toContain("secret-value");
    const l = JSON.parse(text);
    expect(l.accounts.map((a: any) => [a.id, a.hasKey, a.registered, a.swapReady])).toEqual([["acct-a", true, true, true], ["acct-b", false, true, true]]);
    expect(l).toMatchObject({ askOnFull: true, swapError: null, trouble: null });
  });
  it("전환: 아는 계정만, 바꾸면 목록의 지금 계정이 바뀐다", async () => {
    const { app, switched } = setup();
    expect((await app.request("/accounts/current", post({ id: "nobody" }))).status).toBe(400);
    expect((await app.request("/accounts/current", post({}))).status).toBe(400);
    const l = await json(app.request("/accounts/current", post({ id: "acct-b" })));
    expect(l.accounts.find((a: any) => a.current).id).toBe("acct-b");
    expect(switched).toEqual(["acct-b"]);
  });
  it("전환 실패: 이유를 돌려주고 지금 계정은 그대로(S1)", async () => {
    const { app } = setup({ failSwitch: "claude-swap 오류: 잠김" });
    const r = await app.request("/accounts/current", post({ id: "acct-b" }));
    expect(r.status).toBe(400);
    expect(await r.json()).toMatchObject({ error: "switch_failed", message: "claude-swap 오류: 잠김" });
    expect((await json(app.request("/accounts"))).accounts.find((a: any) => a.current).id).toBe("acct-a");
  });
  it("지금 로그인 등록: 감사 로그가 남는다", async () => {
    const { app, audits } = setup();
    expect((await app.request("/accounts/register", { method: "POST" })).status).toBe(200);
    expect(audits).toEqual(["account.register"]);
  });
  it("묻기 끄기·켜기", async () => {
    const { app, kv } = setup();
    expect((await app.request("/accounts/ask", post({ on: "x" }))).status).toBe(400);
    expect((await json(app.request("/accounts/ask", post({ on: false })))).askOnFull).toBe(false);
    expect(kv.get(ACCOUNT_SWITCH_ASK_KEY)).toBe("off");
    expect((await json(app.request("/accounts/ask", post({ on: true })))).askOnFull).toBe(true);
  });
  it("다시 확인: 사용량을 다시 읽어 돌려준다", async () => {
    const { app } = setup();
    const l = await json(app.request("/accounts/recheck", { method: "POST" }));
    expect(l.accounts[1].sevenDay.percent).toBe(0);
  });
});
