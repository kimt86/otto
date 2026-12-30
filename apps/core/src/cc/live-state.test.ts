// 세션 상태를 Claude Code 가 적는 파일로 정한다(O-119).
import { CcPolicyFile } from "@otto/connector-claude-code";
import type { HerdrPane, HookEvent, LiveSession } from "@otto/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApprovalService } from "../approvals/service.ts";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { PolicyFile } from "../policy/policy.ts";
import { RelayHub } from "./hub.ts";
import { CcService, LIVE_IDLE_WAIT_MS } from "./service.ts";

const H = "mbp", ID = "s1";
const T0 = Date.parse("2026-12-30T10:00:00.000Z");
const iso = (ms: number) => new Date(T0 + ms).toISOString();
let cc: CcService, repo: Repo;
beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
  repo = new Repo(openDb(":memory:"));
  const bus = new EventBus(repo);
  cc = new CcService({ repo, bus, hub: new RelayHub(repo, () => {}), approvals: new ApprovalService({ repo, bus, policy: new PolicyFile("/none") }), policy: new CcPolicyFile("/none") });
});
afterEach(() => vi.useRealTimers());
const hook = (ms: number, h: Partial<HookEvent> & { hook: HookEvent["hook"] }) => cc.hook(H, iso(ms), { sessionId: ID, pane: "w1:p1", cwd: "/w", ...h });
const live = (ms: number, status: LiveSession["status"], since = ms) => cc.liveStates(H, iso(ms), [{ sessionId: ID, status, since: iso(since) }]);
const pane = (status: HerdrPane["status"]): HerdrPane => ({ pane: "w1:p1", tabId: "w1:t1", sessionId: ID, status, cwd: "/w", title: "" });
const state = () => repo.getCcSession(H, ID)?.state;

describe("상태 파일", () => {
  it("허락 창 · 허락 뒤 다시 일함이 바로 보인다", () => {
    hook(0, { hook: "UserPromptSubmit", prompt: "해 줘" });
    live(20, "busy", 5);
    expect(state()).toBe("working");
    live(900, "waiting");
    expect(state()).toBe("needs_attention");
    live(1500, "busy");
    expect(state()).toBe("working");
  });
  it("창이 떠 있는 채 새 글이 와도 「응답 필요」로 돌아온다", () => {
    live(0, "waiting");
    hook(0, { hook: "UserPromptSubmit" });
    live(500, "waiting", 0);
    expect(state()).toBe("needs_attention");
  });
  it("차례 끝은 Stop 을 기다려 「끝냄」이 남고, Esc 는 1초 뒤 「입력 대기」다", () => {
    hook(0, { hook: "UserPromptSubmit" });
    live(1000, "idle", 990);
    expect(state()).toBe("working");
    hook(1000, { hook: "Stop", lastMessage: "끝" });
    vi.advanceTimersByTime(LIVE_IDLE_WAIT_MS * 2);
    live(9000, "idle", 990);
    expect(state()).toBe("done");
    hook(10_000, { hook: "UserPromptSubmit" });
    live(10_020, "busy", 10_005);
    live(12_000, "idle");
    vi.advanceTimersByTime(LIVE_IDLE_WAIT_MS + 1);
    expect(state()).toBe("waiting_input");
  });
  it("Stop 바로 뒤에 온 옛 busy 는 「끝냄」을 덮지 않고, 3초 넘게 어긋나면 파일을 믿는다", () => {
    hook(1000, { hook: "Stop" });
    live(1010, "busy", 0);
    expect(state()).toBe("done");
    live(1000 + 3001, "busy", 0);
    expect(state()).toBe("working");
  });
  it("백그라운드 서브 에이전트를 기다리는 동안은 쉬는 상태로 바꾸지 않는다", () => {
    hook(0, { hook: "Stop", background: [{ type: "subagent", status: "running" }] });
    live(9000, "idle", 10);
    vi.advanceTimersByTime(5000);
    expect(state()).toBe("working");
  });
  it("상태 파일이 있는 세션에는 herdr 의 짐작을 쓰지 않는다", () => {
    hook(0, { hook: "UserPromptSubmit" });
    live(20, "busy", 5);
    cc.herdr(H, iso(60_000), pane("blocked"));
    expect(state()).toBe("working");
    cc.snapshot(H, iso(120_000), true, []); // herdr 목록에 없어도 끝나지 않는다
    expect(state()).toBe("working");
  });
  it("목록에서 없어지면 바로 끝나고, 다시 열면 살아난다. 처음 받은 목록으로는 끝내지 않는다", () => {
    hook(0, { hook: "SessionStart" });
    cc.liveStates(H, iso(10), []);
    expect(state()).toBe("waiting_input");
    live(5000, "idle");
    cc.liveStates(H, iso(6000), []);
    expect(state()).toBe("ended");
    live(9000, "idle", 8900);
    expect(state()).toBe("waiting_input");
  });
  it("relay 가 끊기면 세션을 끝내지 않는다", () => {
    hook(0, { hook: "SessionStart" });
    live(10, "idle");
    cc.hostDown(H);
    cc.liveStates(H, iso(20_000), []);
    expect(state()).toBe("waiting_input");
  });
});
