// Remote Control 켜 두기(O-54): 가짜 세션·가짜 pane 으로 — 실제 세션에는 아무것도 치지 않는다
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { HerdrPane } from "@otto/shared";
import { describe, expect, it } from "vitest";
import { inProjects, policyRefusals, readAccountKey, readSessions, RemoteControlKeeper, type RcSession } from "./remote-control.ts";

const RULE = "─".repeat(40);
const screen = (input: string) => `⏺ 답\n\n${RULE}\n❯ ${input}\n${RULE}\n  mac │ otto\n  ⏵⏵ auto mode on`;

function setup(o: { input?: string; works?: boolean; panel?: boolean; refused?: boolean; oldRefusal?: boolean } = {}) {
  const x = { now: 0, input: o.input ?? "", works: o.works ?? true, panel: false };
  const s: RcSession = { pid: 1, sessionId: "s1", cwd: "/Users/me/Projects/otto", name: "otto", on: false };
  const calls: string[] = [];
  const logs: string[] = [];
  const k = new RemoteControlKeeper({
    projects: ["otto"],
    home: "/Users/me",
    sessions: () => [{ ...s }, { ...s, pid: 2, sessionId: "s2", cwd: "/Users/me/Projects/other" }],
    account: () => "a/personal",
    log: (m) => void logs.push(m),
    now: () => x.now,
    sleep: async (ms) => void (x.now += ms),
    herdr: {
      list: async () => [{ pane: "p1", sessionId: "s1" }, { pane: "p2", sessionId: "s2" }] as HerdrPane[],
      prompt: async (pane, text) => {
        calls.push(`${pane} ${text}`);
        if (o.panel) x.panel = true;
        if (x.works) s.on = true;
      },
      sendKeys: async (pane, keys) => {
        calls.push(`${pane} ${keys.join()}`);
        x.panel = false;
      },
      readVisibleAnsi: async () => screen(x.input),
      readVisible: async () => (x.panel ? "Remote Control\n  Disconnect this session\n ❯ Continue\n enter to select · esc to close" : `${o.oldRefusal || (o.refused && calls.length) ? "❯ /remote-control\n  ⎿  /remote-control requires a claude.ai subscription. Run /login to sign in\n" : ""}${screen(x.input)}`),
    },
  });
  return { x, s, calls, logs, k };
}

describe("Remote Control 켜 두기", () => {
  it("꺼진 세션에만 치고, 켜져 있으면 그대로 · 꺼지면 다시 · 목록 밖 프로젝트는 안 건드림", async () => {
    const { x, s, calls, logs, k } = setup();
    await k.check();
    await k.check();
    expect(calls).toEqual(["p1 /remote-control"]);
    x.now += 10 * 60_000;
    await k.check();
    s.on = false;
    await k.check();
    expect(calls).toHaveLength(2);
    expect(logs).toEqual(["Remote Control 켬: otto", "Remote Control 꺼짐: otto", "Remote Control 켬: otto"]);
  });
  it("쓰던 글이 있으면 치지 않고 기다린다(흐린 추천 글은 괜찮음)", async () => {
    const { x, calls, logs, k } = setup({ input: "쓰던 글" });
    await k.check();
    await k.check();
    expect(calls).toEqual([]);
    expect(logs).toHaveLength(1);
    x.input = "\x1b[2m추천 글\x1b[0m";
    await k.check();
    expect(calls).toEqual(["p1 /remote-control"]);
  });
  it("안 켜지면 사이를 벌려 다시 · 이미 켜진 창이 뜨면 Esc", async () => {
    const a = setup({ works: false });
    await a.k.check();
    await a.k.check();
    expect(a.calls).toHaveLength(1);
    a.x.now += 60_000;
    await a.k.check();
    a.x.now += 60_000;
    await a.k.check();
    expect(a.calls).toHaveLength(2);
    const b = setup({ panel: true });
    await b.k.check();
    expect(b.calls).toEqual(["p1 /remote-control", "p1 esc"]);
  });
  it("로그인 거절이면 그 프로세스엔 더 치지 않고, 다시 띄우면 친다", async () => {
    const { x, s, calls, k } = setup({ works: false, refused: true });
    await k.check();
    x.now += 24 * 3600_000;
    await k.check();
    expect(calls).toHaveLength(1);
    s.pid = 9;
    await k.check();
    expect(calls).toHaveLength(2);
  });
  it("화면에 남은 지난 거절은 이번 거절로 보지 않는다", async () => {
    const { x, s, calls, logs, k } = setup({ works: false, oldRefusal: true });
    await k.check();
    expect(logs.at(-1)).toContain("못 켬");
    x.now += 60_000;
    x.works = true;
    await k.check();
    expect(calls).toHaveLength(2);
    expect(s.on).toBe(true);
  });
  it("프로젝트 맞추기 · 자동 실행과 죽은 세션은 뺀다", () => {
    const on = (c: string) => inProjects(c, "/Users/me", ["wakka", "otto"]);
    expect([on("/Users/me/Projects/wakka"), on("/Users/me/Projects/otto/apps"), on("/Users/me/Projects/otto-wt-x")]).toEqual([true, true, true]);
    expect([on("/Users/me/Projects/wakka-bot"), on("/Users/me/otto"), on("/Users/me/Projects/otto-voice")]).toEqual([false, false, false]);
    const dir = mkdtempSync(path.join(tmpdir(), "otto-rc-"));
    const put = (pid: number, o: object) => writeFileSync(path.join(dir, `${pid}.json`), JSON.stringify({ pid, sessionId: `s${pid}`, cwd: "/x", name: "n", kind: "interactive", entrypoint: "cli", ...o }));
    put(1, { bridgeSessionId: "session_a" });
    put(2, { bridgeSessionId: null });
    put(3, { entrypoint: "sdk-cli" });
    put(4, {});
    writeFileSync(path.join(dir, "5.json"), "{");
    expect(readSessions(dir, (p) => p !== 4).map((s) => [s.pid, s.on])).toEqual([[1, true], [2, false]]);
  });
});

describe("조직 정책으로 막힘", () => {
  const LINE = "❯ /remote-control\n  ⎿  Remote Control is disabled by your organization's policy. Contact your organization admin for access.\n";
  function policy() {
    const x = { now: 0, account: "a/company" as string | null, blocked: true };
    const ss: RcSession[] = [1, 2, 3].map((n) => ({ pid: n, sessionId: `s${n}`, cwd: "/Users/me/Projects/otto", name: `otto-${n}`, on: false }));
    const typed: string[] = [];
    const logs: string[] = [];
    const shown = new Map<string, string>();
    const k = new RemoteControlKeeper({
      projects: ["otto"],
      home: "/Users/me",
      sessions: () => ss.map((s) => ({ ...s })),
      account: () => x.account,
      log: (m) => void logs.push(m),
      now: () => x.now,
      sleep: async (ms) => void (x.now += ms),
      herdr: {
        list: async () => ss.map((s) => ({ pane: `p${s.pid}`, sessionId: s.sessionId })) as HerdrPane[],
        prompt: async (pane) => {
          typed.push(pane);
          if (x.blocked) shown.set(pane, (shown.get(pane) ?? "") + LINE);
          else ss.find((s) => `p${s.pid}` === pane)!.on = true;
        },
        sendKeys: async () => {},
        readVisibleAnsi: async () => screen(""),
        readVisible: async (pane) => `${shown.get(pane) ?? ""}${screen("")}`,
      },
    });
    return { x, typed, logs, k };
  }
  it("한 세션에서 거절되면 모든 세션에서 멈추고, 계정이 바뀌면 모두 다시 켠다", async () => {
    const { x, typed, logs, k } = policy();
    await k.check();
    x.now += 24 * 3600_000;
    await k.check();
    x.account = null; // 파일을 잠깐 못 읽어도 풀리지 않는다
    await k.check();
    expect(typed).toEqual(["p1"]);
    expect(logs).toHaveLength(1);
    Object.assign(x, { account: "a/personal", blocked: false });
    await k.check();
    expect(typed).toEqual(["p1", "p1", "p2", "p3"]);
  });
  it("계정이 막 바뀐 뒤의 거절은 10분 뒤 한 번 더 본다", async () => {
    const { x, typed, k } = policy();
    await k.check();
    x.account = "a/personal"; // 세션은 아직 옛 계정으로 답한다
    await k.check();
    await k.check();
    expect(typed).toHaveLength(2);
    x.now += 11 * 60_000;
    x.blocked = false;
    await k.check();
    expect(typed).toEqual(["p1", "p1", "p1", "p2", "p3"]);
  });
  it("줄이 바뀐 거절도 알아보고, 계정 열쇠는 없는 파일이면 null", () => {
    expect(policyRefusals("Remote Control is disabled by\n     your organization's policy.")).toBe(1);
    const f = path.join(mkdtempSync(path.join(tmpdir(), "rc-acct-")), "c.json");
    expect(readAccountKey(f)).toBeNull();
    writeFileSync(f, JSON.stringify({ oauthAccount: { accountUuid: "u", organizationUuid: "o" } }));
    expect(readAccountKey(f)).toBe("u/o");
  });
});
