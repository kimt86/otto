import { describe, expect, it } from "vitest";
import { acpArgs, AGENT_ID_PATTERN, AGENT_IDS, AGENTS, agentByHerdr, agentSpec, canStartAgent, isAgentKey } from "./agents.ts";
import { CoreToRelay, CORE_CAPS, RelayToCore, RELAY_CAPS } from "./relay.ts";

describe("에이전트 목록(O-55)", () => {
  it("id 가 겹치지 않고 표 순서가 AGENT_IDS 와 같으며 모두 id 모양에 맞다", () => {
    expect(AGENTS.map((a) => a.id)).toEqual([...AGENT_IDS]);
    for (const a of AGENTS) expect(AGENT_ID_PATTERN.test(a.id)).toBe(true);
  });

  it("herdr 가 아는 kind 만 쓴다(herdr 0.7.5 agent start --help)", () => {
    const herdr = ["pi", "claude", "codex", "gemini", "cursor", "devin", "agy", "cline", "omp", "mastracode", "opencode", "copilot", "kimi", "kiro", "droid", "amp", "grok", "hermes", "kilo", "qodercli", "maki"];
    for (const a of AGENTS) expect(herdr).toContain(a.herdrKind);
  });

  it("문서 주소는 https, 설치·로그인 명령은 비었거나 글이 있다", () => {
    for (const a of AGENTS) {
      expect(a.docs).toMatch(/^https:\/\//);
      for (const c of a.install ?? []) expect(c.trim().length).toBeGreaterThan(5);
      expect(a.bins.length).toBeGreaterThan(0);
    }
  });

  it("Claude 와 ACP 에이전트만 대화·승인을 하고, 나머지는 화면 보기로 다룬다(O-58)", () => {
    expect(agentSpec("claude")!.features).toEqual(expect.arrayContaining(["chat", "approvals", "accounts"]));
    for (const a of AGENTS.filter((x) => x.id !== "claude")) {
      expect(a.features).toContain("screen");
      if (a.acp) expect(a.features).toEqual(expect.arrayContaining(["chat", "approvals"]));
      else expect(a.features).not.toContain("chat");
    }
    expect(acpArgs("agy")).toEqual(["acp"]);
    expect(acpArgs("claude")).toBeNull();
    expect(acpArgs("gemini")).toBeNull();
  });

  it("herdr 이름으로 찾고, 모르는 이름은 null", () => {
    expect(agentByHerdr("agy")?.name).toBe("Antigravity CLI");
    expect(agentByHerdr("devin")).toBeNull();
    expect(agentByHerdr(null)).toBeNull();
  });

  it("띄울 수 있나: 설치됨 + 로그인 필요가 아님 + 표에 있음", () => {
    expect(canStartAgent({ id: "agy", installed: true, login: "yes" })).toBe(true);
    expect(canStartAgent({ id: "opencode", installed: true, login: "unknown" })).toBe(true);
    expect(canStartAgent({ id: "agy", installed: true, login: "no" })).toBe(false);
    expect(canStartAgent({ id: "agy", installed: false, login: "yes" })).toBe(false);
    expect(canStartAgent({ id: "devin", installed: true, login: "yes" })).toBe(false);
    expect(canStartAgent(null)).toBe(false);
  });

  it("키 허용 목록", () => {
    expect(isAgentKey("enter")).toBe(true);
    expect(isAgentKey("3")).toBe(true);
    expect(isAgentKey("ctrl-c")).toBe(false);
    expect(isAgentKey("q")).toBe(false);
  });
});

describe("에이전트 메시지(O-55)", () => {
  // core 는 O-55(421efdb)부터 hello caps 40 까지 받는다 — 21번째(dirs.browse, 12-17)부터는 core 를 먼저 올린다
  it("relay caps 는 core 상한 40 을 넘지 않고, core 는 agents 를 알린다", () => {
    expect(RELAY_CAPS.length).toBeLessThanOrEqual(40);
    expect(RELAY_CAPS).not.toContain("agents");
    expect(CORE_CAPS).toContain("agents");
  });

  it("새 core 는 hello caps 40 까지 받는다", () => {
    const hello = { t: "hello", protocol: 1, host: "mbp", token: "x".repeat(20), version: "1", epoch: "e".repeat(8) };
    expect(RelayToCore.safeParse({ ...hello, caps: Array.from({ length: 30 }, (_, i) => `c${i}`) }).success).toBe(true);
    expect(RelayToCore.safeParse({ ...hello, caps: Array.from({ length: 41 }, (_, i) => `c${i}`) }).success).toBe(false);
  });

  it("agents.report·agents.panes·agent.screen.result 를 받는다", () => {
    const at = "2026-12-15T00:00:00.000Z";
    expect(RelayToCore.parse({ t: "agents.report", at, agents: [{ id: "agy", installed: true, version: "1.5.30", login: "yes" }] })).toMatchObject({ t: "agents.report" });
    expect(RelayToCore.safeParse({ t: "agents.report", at, agents: [{ id: "Bad Id", installed: true, version: null, login: "yes" }] }).success).toBe(false);
    expect(RelayToCore.parse({ t: "agents.panes", at, available: true, panes: [{ pane: "w1-p2", tabId: "w1-t2", agent: "agy", status: "blocked", cwd: "/tmp/x", title: "agy" }] })).toMatchObject({ panes: [{ agent: "agy" }] });
    expect(RelayToCore.parse({ t: "agent.screen.result", cmdId: "c1", ok: true, screen: "\u001b[1mhi\u001b[0m", status: "idle" })).toMatchObject({ ok: true });
  });

  it("session.start 의 agent 는 선택 칸, 키는 허용 목록만", () => {
    const base = { t: "session.start", cmdId: "c", cwd: "/tmp/x" };
    expect(CoreToRelay.parse(base)).not.toHaveProperty("agent");
    expect(CoreToRelay.parse({ ...base, agent: "agy" })).toMatchObject({ agent: "agy" });
    expect(CoreToRelay.safeParse({ t: "agent.keys", cmdId: "c", pane: "p", keys: ["enter", "down"] }).success).toBe(true);
    expect(CoreToRelay.safeParse({ t: "agent.keys", cmdId: "c", pane: "p", keys: ["ctrl-c"] }).success).toBe(false);
    expect(CoreToRelay.safeParse({ t: "agent.keys", cmdId: "c", pane: "p", keys: [] }).success).toBe(false);
    expect(CoreToRelay.safeParse({ t: "agent.text", cmdId: "c", pane: "p", text: "" }).success).toBe(false);
    expect(CoreToRelay.parse({ t: "agent.close", cmdId: "c", pane: "p" })).toMatchObject({ t: "agent.close" });
    expect(CoreToRelay.parse({ t: "agents.probe", cmdId: "c" })).toMatchObject({ t: "agents.probe" });
  });
});
