// 다른 회사 에이전트(O-55): relay ↔ core 를 실제 WebSocket 으로 붙여(가짜 relay — 실제 CLI·herdr 없음) 표지·가드·API 를 본다.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CcPolicyFile } from "@otto/connector-claude-code";
import type { CoreToRelay, RelayToCore } from "@otto/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApprovalService } from "../approvals/service.ts";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { PolicyFile } from "../policy/policy.ts";
import { hashToken, RelayHub } from "./hub.ts";
import { CcService } from "./service.ts";
import { AgentService } from "./agents.ts";
import { ccRoutes } from "../api/cc.ts";

const TOKEN = "t".repeat(43);
const AT = "2026-12-15T00:00:00.000Z";
let repo: Repo;
let bus: EventBus;
let hub: RelayHub;
let cc: CcService;
let agents: AgentService;
let port: number;
const open: WebSocket[] = [];

beforeEach(async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-agents-"));
  writeFileSync(path.join(dir, "policy.yaml"), "auto_approve: []\n");
  writeFileSync(path.join(dir, "cc.yaml"), "auto_allow:\n  tools: []\n");
  repo = new Repo(openDb(":memory:"));
  bus = new EventBus(repo);
  hub = new RelayHub(repo, () => {});
  const approvals = new ApprovalService({ repo, bus, policy: new PolicyFile(path.join(dir, "policy.yaml")) });
  cc = new CcService({ repo, bus, hub, approvals, policy: new CcPolicyFile(path.join(dir, "cc.yaml")) });
  agents = new AgentService({ repo, bus, hub });
  repo.createHost("mbp", hashToken(TOKEN));
  port = await hub.listen(0);
});

afterEach(() => {
  for (const ws of open.splice(0)) ws.close();
  hub.close();
});

/** 가짜 relay: 받은 명령에 answer 로 답한다 */
async function relay(answer: (m: CoreToRelay, send: (r: RelayToCore) => void) => void = () => {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`);
  open.push(ws);
  const got: CoreToRelay[] = [];
  const send = (m: RelayToCore) => ws.send(JSON.stringify(m));
  let welcomed: () => void;
  const welcome = new Promise<void>((r) => (welcomed = r));
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(String(e.data)) as CoreToRelay;
    got.push(m);
    if (m.t === "welcome") welcomed();
    else answer(m, send);
  });
  await new Promise((r) => ws.addEventListener("open", r));
  send({ t: "hello", protocol: 1, host: "mbp", token: TOKEN, version: "0.2.0", epoch: "epoch-aaaa" });
  await welcome;
  return { got, send };
}

const until = async (f: () => boolean) => {
  for (let i = 0; i < 100 && !f(); i++) await new Promise((r) => setTimeout(r, 10));
};

const report = (agentsList: { id: string; installed: boolean; version: string | null; login: "yes" | "no" | "unknown" }[]): RelayToCore => ({ t: "agents.report", at: AT, agents: agentsList });
const agyPane = { pane: "w2:p1", tabId: "w2:t1", agent: "agy", status: "blocked" as const, cwd: "/tmp/x", title: "agy" };

describe("다른 에이전트(O-55)", () => {
  it("옛 relay(agents.report 없음)에는 agent 명령을 보내지 않고, session.start 에 agent 를 싣지 않는다", async () => {
    const r = await relay();
    expect(agents.view(cc.hosts())[0]).toMatchObject({ host: "mbp", connected: true, ready: false, agents: [] });
    expect(await hub.agentScreen("mbp", "w2:p1")).toMatchObject({ ok: false, oldRelay: true });
    expect(await hub.startSession("mbp", "/tmp/x", undefined, undefined, undefined, "agy")).toMatchObject({ ok: false });
    expect(r.got.filter((m) => m.t !== "welcome")).toEqual([]);
  });

  it("agents.report 를 받으면 표지가 붙고, 모르는 id 는 버리며 kv 에 남긴다", async () => {
    const r = await relay();
    r.send(report([{ id: "agy", installed: true, version: "1.5.30", login: "yes" }, { id: "future-agent", installed: true, version: null, login: "unknown" }]));
    await until(() => agents.view(cc.hosts())[0]!.ready);
    const v = agents.view(cc.hosts())[0]!;
    expect(v).toMatchObject({ ready: true, at: AT, agents: [{ id: "agy", installed: true, version: "1.5.30", login: "yes" }] });
    expect(v.agents).toHaveLength(1);
    expect(repo.getKv("agents.probe:mbp")).toContain("1.5.30");
  });

  it("새 세션: 설치·로그인을 보고 relay 에 agent 를 실어 보낸다. 설치 안 됨·로그인 필요·모르는 id 는 relay 에 묻지 않는다", async () => {
    const r = await relay((m, send) => {
      if (m.t === "session.start") send({ t: "session.start.result", cmdId: m.cmdId, ok: true, pane: "w2:p1", note: "asking" });
    });
    r.send(report([{ id: "agy", installed: true, version: "1.5.30", login: "yes" }, { id: "codex", installed: false, version: null, login: "unknown" }, { id: "gemini", installed: true, version: "1.0.0", login: "no" }]));
    await until(() => agents.view(cc.hosts())[0]!.ready);
    const app = ccRoutes({ repo, bus, cc, hub, agents });
    const post = (body: unknown) => app.request("/cc/hosts/mbp/sessions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const ok = await post({ cwd: "/tmp/x", agent: "agy", prompt: "hi" });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true, pane: "w2:p1", sessionId: null, agent: "agy", note: "asking" });
    const start = r.got.find((m) => m.t === "session.start");
    expect(start).toMatchObject({ cwd: "/tmp/x", agent: "agy", prompt: "hi" });
    expect((await post({ cwd: "/tmp/x", agent: "codex" })).status).toBe(409);
    expect((await post({ cwd: "/tmp/x", agent: "gemini" })).status).toBe(409);
    expect((await post({ cwd: "/tmp/x", agent: "devin" })).status).toBe(400);
    expect(r.got.filter((m) => m.t === "session.start")).toHaveLength(1);
    expect(repo.listAudit().map((a) => a.action)).toContain("cc.agent.started");
  });

  it("칸 목록은 Claude 세션과 따로, 모르는 칸은 relay 에 묻지 않고, 화면·키·글·닫기를 relay 로", async () => {
    const r = await relay((m, send) => {
      if (m.t === "agent.screen") send({ t: "agent.screen.result", cmdId: m.cmdId, ok: true, screen: "\u001b[1mtrust?\u001b[0m", status: "blocked" });
      if (m.t === "agent.keys" || m.t === "agent.text" || m.t === "agent.close") send({ t: "prompt.result", cmdId: m.cmdId, ok: true });
    });
    r.send(report([]));
    r.send({ t: "agents.panes", at: AT, available: true, panes: [agyPane, { ...agyPane, pane: "w3:p1", agent: "devin" }] });
    await until(() => agents.paneList().length > 0);
    expect(agents.paneList()).toEqual([{ ...agyPane, host: "mbp", name: "Antigravity CLI", vendor: "Google" }]);
    expect(cc.sessions()).toEqual([]);
    const app = ccRoutes({ repo, bus, cc, hub, agents });
    const enc = encodeURIComponent("w2:p1");
    expect(await (await app.request(`/agents/panes/mbp/${enc}/screen`)).json()).toMatchObject({ ok: true, status: "blocked" });
    expect((await app.request(`/agents/panes/mbp/${encodeURIComponent("w9:p9")}/screen`)).status).toBe(404);
    const post = (what: string, body?: unknown) => app.request(`/agents/panes/mbp/${enc}/${what}`, { method: "POST", headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
    expect((await post("keys", { keys: ["down", "enter"] })).status).toBe(200);
    expect((await post("keys", { keys: ["ctrl-c"] })).status).toBe(400);
    expect((await post("text", { text: "hello" })).status).toBe(200);
    expect((await post("close")).status).toBe(200);
    expect(r.got.filter((m) => m.t.startsWith("agent.")).map((m) => m.t)).toEqual(["agent.screen", "agent.keys", "agent.text", "agent.close"]);
    expect(agents.paneList()).toEqual([]);
    // herdr 에 못 붙은 소식은 아는 칸을 지우지 않는다, relay 가 끊기면 지운다
    r.send({ t: "agents.panes", at: AT, available: true, panes: [agyPane] });
    await until(() => agents.paneList().length === 1);
    r.send({ t: "agents.panes", at: AT, available: false, panes: [] });
    await new Promise((x) => setTimeout(x, 30));
    expect(agents.paneList()).toHaveLength(1);
  });

  it("GET /agents 는 호스트마다", async () => {
    const app = ccRoutes({ repo, bus, cc, hub, agents });
    expect(await (await app.request("/agents")).json()).toEqual({ hosts: [{ host: "mbp", connected: false, ready: false, at: null, agents: [] }] });
  });
});
