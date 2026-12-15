// ACP 세션(O-58): 가짜 relay 가 acp.* 를 보내면 같은 세션 표·대화 칸·승인 카드·API 로 나오는지, 명령이 acp.* 로 가는지 본다.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CcPolicyFile } from "@otto/connector-claude-code";
import type { AcpSessionInfo, CoreToRelay, RelayToCore, TranscriptItem } from "@otto/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApprovalService } from "../approvals/service.ts";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { PolicyFile } from "../policy/policy.ts";
import { ccRoutes } from "../api/cc.ts";
import { ACTION_ACP_PERMISSION, AcpService } from "./acp.ts";
import { AgentService } from "./agents.ts";
import { hashToken, RelayHub } from "./hub.ts";
import { CcService } from "./service.ts";

const TOKEN = "t".repeat(43);
const SID = "11111111-2222-4333-8444-555555555555";
let repo: Repo;
let bus: EventBus;
let hub: RelayHub;
let approvals: ApprovalService;
let cc: CcService;
let port: number;
const open: WebSocket[] = [];

beforeEach(async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-acp-core-"));
  writeFileSync(path.join(dir, "policy.yaml"), "auto_approve: []\n");
  writeFileSync(path.join(dir, "cc.yaml"), "auto_allow:\n  tools: [Read]\n");
  repo = new Repo(openDb(":memory:"));
  bus = new EventBus(repo);
  hub = new RelayHub(repo, () => {});
  approvals = new ApprovalService({ repo, bus, policy: new PolicyFile(path.join(dir, "policy.yaml")) });
  cc = new CcService({ repo, bus, hub, approvals, policy: new CcPolicyFile(path.join(dir, "cc.yaml")) });
  cc.setAcp(new AcpService({ repo, bus, hub, approvals }));
  repo.createHost("mbp", hashToken(TOKEN));
  port = await hub.listen(0);
});

afterEach(() => {
  for (const ws of open.splice(0)) ws.close();
  hub.close();
});

/** 가짜 relay. answer 를 주면 acp 명령에 자동으로 답한다 */
async function relay(answer?: (m: CoreToRelay, send: (m: RelayToCore) => void) => void) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`);
  open.push(ws);
  const got: CoreToRelay[] = [];
  const waiters: { pred: (m: CoreToRelay) => boolean; resolve: (m: CoreToRelay) => void }[] = [];
  const send = (m: RelayToCore) => ws.send(JSON.stringify(m));
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(String(e.data)) as CoreToRelay;
    got.push(m);
    answer?.(m, send);
    for (const w of waiters.splice(0)) (w.pred(m) ? w.resolve(m) : waiters.push(w));
  });
  await new Promise((r) => ws.addEventListener("open", r));
  const next = (pred: (m: CoreToRelay) => boolean) =>
    new Promise<CoreToRelay>((resolve) => {
      const hit = got.find(pred);
      if (hit) resolve(hit);
      else waiters.push({ pred, resolve });
    });
  send({ t: "hello", protocol: 1, host: "mbp", token: TOKEN, version: "0.1.0", epoch: "epoch-aaaa" });
  await next((m) => m.t === "welcome");
  return { got, send, next };
}

const sleep = (ms = 40) => new Promise((r) => setTimeout(r, ms));
const AT = "2026-12-15T01:00:00.000Z";
const info = (o: Partial<AcpSessionInfo> = {}): AcpSessionInfo => ({
  sessionId: SID,
  agent: "agy",
  cwd: "/Users/me/demo",
  state: "ready",
  stateAt: AT,
  startedAt: AT,
  running: true,
  models: [
    { id: "gemini-4-neon-high", name: "Gemini 4 Neon (High)" },
    { id: "claude-opus-5-5", name: "Claude Opus 5.5" },
  ],
  modelId: "gemini-4-neon-high",
  modes: [
    { id: "default", name: "Default" },
    { id: "plan", name: "Plan" },
  ],
  modeId: "default",
  commands: [{ name: "plan", description: "Plan first" }],
  lastPrompt: null,
  lastPromptAt: null,
  lastMessage: null,
  lastMessageAt: null,
  error: null,
  turnStartedAt: null,
  activity: null,
  lastTurn: null,
  epoch: "e1",
  rev: 0,
  ...o,
});
const item = (ord: number, rev: number, it: TranscriptItem) => ({ ord, rev, item: it });

describe("ACP 세션(O-58) core", () => {
  it("acp.sessions → 같은 세션 목록(agent·모델 이름·hostConnected), 판 맞추기(acp.sync)", async () => {
    const r = await relay();
    r.send({ t: "acp.sessions", at: AT, sessions: [info({ title: "Greeting", usage: { used: 9852, size: 1048576 } })], perms: [] });
    expect(await r.next((m) => m.t === "acp.sync")).toEqual({ t: "acp.sync", sessionId: SID, epoch: null, rev: 0 });
    const app = ccRoutes({ repo, bus, cc, hub });
    const list = (await (await app.request("/cc/sessions")).json()) as { sessions: Record<string, unknown>[] };
    expect(list.sessions).toHaveLength(1);
    expect(list.sessions[0]).toMatchObject({ sessionId: SID, agent: "agy", state: "waiting_input", title: "Greeting", hostConnected: true, viaHerdr: false, pane: null, model: "Gemini 4 Neon (High)", ctx: { percent: 1 } });
    expect(hub.hasCap("mbp", "acp")).toBe(true);
  });

  it("대화 칸: 쌓고 같은 칸은 바꿔 끼우고, after=rev 는 바뀐 것만, reset 은 처음부터", async () => {
    const r = await relay();
    r.send({ t: "acp.sessions", at: AT, sessions: [info()], perms: [] });
    await r.next((m) => m.t === "acp.sync");
    r.send({ t: "acp.items", sessionId: SID, epoch: "e1", reset: true, rev: 3, items: [item(0, 1, { kind: "user", id: "u1", at: AT, text: "hi", images: [] }), item(1, 3, { kind: "assistant", id: "a2", at: AT, text: "h" })] });
    r.send({ t: "acp.items", sessionId: SID, epoch: "e1", reset: false, rev: 5, items: [item(1, 4, { kind: "assistant", id: "a2", at: AT, text: "hi!" }), item(2, 5, { kind: "thought", id: "h3", at: AT, text: "hmm" })] });
    await sleep();
    const app = ccRoutes({ repo, bus, cc, hub });
    const page = (await (await app.request(`/cc/sessions/mbp/${SID}/transcript`)).json()) as { items: TranscriptItem[]; start: number; end: number; epoch: string };
    expect(page.items.map((x) => [x.kind, (x as { text: string }).text])).toEqual([
      ["user", "hi"],
      ["assistant", "hi!"],
      ["thought", "hmm"],
    ]);
    expect(page).toMatchObject({ start: 0, end: 5, epoch: "e1" });
    const after = (await (await app.request(`/cc/sessions/mbp/${SID}/transcript?after=4`)).json()) as { items: TranscriptItem[] };
    expect(after.items.map((x) => x.id)).toEqual(["h3"]);
    const older = (await (await app.request(`/cc/sessions/mbp/${SID}/transcript?before=2&limit=1`)).json()) as { items: TranscriptItem[]; start: number };
    expect(older).toMatchObject({ start: 1, items: [{ id: "a2" }] });
    // 판이 다른데 reset 이 아니면 버린다
    r.send({ t: "acp.items", sessionId: SID, epoch: "zz", reset: false, rev: 9, items: [item(3, 9, { kind: "notice", id: "n9", at: AT, text: "x" })] });
    // 되살림(새 판)
    r.send({ t: "acp.items", sessionId: SID, epoch: "e2", reset: true, rev: 1, items: [item(0, 1, { kind: "user", id: "u1", at: AT, text: "again", images: [] })] });
    await sleep();
    const p2 = (await (await app.request(`/cc/sessions/mbp/${SID}/transcript`)).json()) as { items: TranscriptItem[]; end: number; epoch: string };
    expect(p2).toMatchObject({ end: 1, epoch: "e2", items: [{ text: "again" }] });
    // 다시 붙으면 core 가 가진 판을 알린다
    r.send({ t: "acp.sessions", at: AT, sessions: [info()], perms: [] });
    expect(await r.next((m) => m.t === "acp.sync" && m.epoch === "e2")).toEqual({ t: "acp.sync", sessionId: SID, epoch: "e2", rev: 1 });
  });

  it("보내기·멈추기·모델·모드·이름·닫기는 acp.* 로, 세션 진행 줄과 명령 목록은 세션 값에서", async () => {
    const r = await relay((m, send) => {
      if (m.t === "acp.prompt" || m.t === "acp.cancel" || m.t === "acp.set" || m.t === "acp.close") send({ t: "prompt.result", cmdId: m.cmdId, ok: true });
    });
    r.send({ t: "acp.sessions", at: AT, sessions: [info()], perms: [] });
    await r.next((m) => m.t === "acp.sync");
    const app = ccRoutes({ repo, bus, cc, hub });
    const post = (p: string, body: unknown) => app.request(`/cc/sessions/mbp/${SID}/${p}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    expect((await post("prompt", { text: "hello" })).status).toBe(200);
    expect(r.got.find((m) => m.t === "acp.prompt")).toMatchObject({ sessionId: SID, text: "hello", images: [] });
    // PDF 는 못 붙인다
    const pdf = await post("prompt", { text: "x", files: [{ name: "a.txt", mime: "text/plain", data: "aGk=" }] });
    expect(pdf.status).toBe(409);
    expect((await post("interrupt", {})).status).toBe(200);
    expect(r.got.some((m) => m.t === "acp.cancel")).toBe(true);
    const mr = await post("model", { modelId: "claude-opus-5-5" });
    expect(await mr.json()).toEqual({ ok: true, model: "Claude Opus 5.5", changed: true });
    expect(r.got.find((m) => m.t === "acp.set" && m.modelId)).toMatchObject({ modelId: "claude-opus-5-5" });
    expect((await post("model", { modelId: "nope" })).status).toBe(409);
    // Claude 모델 고르기 모양은 ACP 세션에서 막힌다(herdr 밖)
    expect((await post("model", { family: "opus" })).status).toBe(409);
    expect(await (await post("mode", { modeId: "plan" })).json()).toEqual({ ok: true, mode: "plan", changed: true });
    expect((await post("rename", { name: "인사" })).status).toBe(200);
    expect(r.got.find((m) => m.t === "acp.set" && m.name)).toMatchObject({ name: "인사" });

    r.send({ t: "acp.session", at: AT, session: info({ state: "working", turnStartedAt: new Date(Date.now() - 5000).toISOString(), activity: "File hello.txt" }) });
    await sleep();
    const live = (await (await app.request(`/cc/sessions/mbp/${SID}/live`)).json()) as Record<string, unknown>;
    expect(live).toMatchObject({ busy: true, verb: "File hello.txt", tokens: null, done: null });
    expect(live.elapsedSec as number).toBeGreaterThanOrEqual(4);
    const cmds = (await (await app.request(`/cc/sessions/mbp/${SID}/commands`)).json()) as { items: unknown[] };
    expect(cmds.items).toEqual([{ name: "/plan", description: "Plan first", argumentHint: null, source: "project", kind: "command" }]);
    r.send({ t: "acp.session", at: AT, session: info({ state: "done", lastTurn: { durationSec: 7, at: AT, stopReason: "end_turn" } }) });
    await sleep();
    expect(await (await app.request(`/cc/sessions/mbp/${SID}/live`)).json()).toMatchObject({ busy: false, done: { durationSec: 7 } });

    expect(await (await app.request(`/cc/sessions/mbp/${SID}/close`)).json()).toEqual({ ok: true });
    expect((await post("close", {})).status).toBe(200);
    expect(repo.getCcSession("mbp", SID)?.state).toBe("ended");
  });

  it("승인: acp.perm → 같은 승인 카드(Claude 카드 줄 모양), 허락은 allow_once·「늘 허락」은 optionId, 거절은 reject_once", async () => {
    const r = await relay((m, send) => {
      if (m.t === "acp.perm.answer") send({ t: "prompt.result", cmdId: m.cmdId, ok: true });
    });
    r.send({ t: "acp.sessions", at: AT, sessions: [info({ name: "데모" })], perms: [] });
    await r.next((m) => m.t === "acp.sync");
    const options = [
      { optionId: "allow", name: "Allow", kind: "allow_once" as const },
      { optionId: "always", name: "Always", kind: "allow_always" as const },
      { optionId: "deny", name: "Deny", kind: "reject_once" as const },
    ];
    const perm = (reqId: string) => ({ reqId, sessionId: SID, at: AT, title: "File hello.txt", tool: "edit", what: "/Users/me/demo/hello.txt\n\nhi\n", options });
    r.send({ t: "acp.perm", perm: perm("acp-req-0001") });
    r.send({ t: "acp.perm", perm: perm("acp-req-0001") });
    await sleep();
    const cards = repo.listPendingCc("mbp");
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ action: ACTION_ACP_PERMISSION, summary: "Antigravity CLI 권한 · 데모: edit File hello.txt" });
    expect(cards[0]!.detail.split("\n")).toEqual(["호스트: mbp", "세션: 데모", "폴더: /Users/me/demo", "에이전트: Antigravity CLI", "모드: Default", "도구: edit", "", "/Users/me/demo/hello.txt", "", "hi", ""]);
    await approvals.approve(cards[0]!.id);
    await r.next((m) => m.t === "acp.perm.answer");
    expect(r.got.find((m) => m.t === "acp.perm.answer")).toMatchObject({ reqId: "acp-req-0001", optionId: "allow" });

    r.send({ t: "acp.perm", perm: perm("acp-req-0002") });
    await sleep();
    const c2 = repo.findPendingCcByReq("acp-req-0002")!;
    await expect(approvals.approve(c2.id, { optionId: "deny" })).rejects.toMatchObject({ code: "bad_input" });
    await approvals.approve(c2.id, { optionId: "always" });
    await r.next((m) => m.t === "acp.perm.answer" && m.reqId === "acp-req-0002");
    expect(r.got.find((m) => m.t === "acp.perm.answer" && m.reqId === "acp-req-0002")).toMatchObject({ optionId: "always" });

    r.send({ t: "acp.perm", perm: perm("acp-req-0003") });
    await sleep();
    approvals.deny(repo.findPendingCcByReq("acp-req-0003")!.id);
    expect(await r.next((m) => m.t === "acp.perm.answer" && m.reqId === "acp-req-0003")).toMatchObject({ optionId: "deny" });

    // relay 가 닫은 승인(멈추기)은 카드도 닫힌다. 다시 붙을 때 relay 에 없는 카드는 거둔다
    r.send({ t: "acp.perm", perm: perm("acp-req-0004") });
    r.send({ t: "acp.perm", perm: perm("acp-req-0005") });
    await sleep();
    r.send({ t: "acp.perm.closed", reqId: "acp-req-0004", reason: "cancelled" });
    await sleep();
    expect(repo.findPendingCcByReq("acp-req-0004")).toBeUndefined();
    r.send({ t: "acp.sessions", at: AT, sessions: [info()], perms: [] });
    await sleep();
    expect(repo.findPendingCcByReq("acp-req-0005")).toBeUndefined();
  });

  it("relay 가 끊겨도 ACP 승인 카드와 세션은 남고, 오래 조용해도 스냅숏이 끝내지 않는다. relay 가 모르는 세션은 끝낸다", async () => {
    const r = await relay();
    r.send({ t: "acp.sessions", at: AT, sessions: [info()], perms: [{ reqId: "acp-req-0009", sessionId: SID, at: AT, title: "t", tool: "edit", what: "w", options: [{ optionId: "a", name: "A", kind: "allow_once" }] }] });
    await sleep();
    cc.hostDown("mbp");
    expect(repo.findPendingCcByReq("acp-req-0009")).toBeDefined();
    cc.snapshot("mbp", "2026-12-16T12:00:00.000Z", true, []);
    expect(repo.getCcSession("mbp", SID)?.state).toBe("waiting_input");
    r.send({ t: "acp.sessions", at: AT, sessions: [], perms: [] });
    await sleep();
    expect(repo.getCcSession("mbp", SID)).toMatchObject({ state: "ended", lastError: "relay 가 이 세션을 더는 알지 못해 끝냈어요" });
  });

  it("새 세션: ACP 를 하는 에이전트는 relay 가 acp 를 알면 acp.start 로(세션 id), 모르면 O-55 herdr 길로", async () => {
    const agents = new AgentService({ repo, bus, hub });
    const r = await relay((m, send) => {
      if (m.t === "acp.start") send({ t: "acp.start.result", cmdId: m.cmdId, ok: true, sessionId: SID });
      if (m.t === "session.start") send({ t: "session.start.result", cmdId: m.cmdId, ok: true, pane: "w1:p3" });
    });
    r.send({ t: "agents.report", at: AT, agents: [{ id: "agy", installed: true, version: "1.5.30", login: "yes" }] });
    await sleep();
    const app = ccRoutes({ repo, bus, cc, hub, agents });
    const start = () => app.request("/cc/hosts/mbp/sessions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ cwd: "/Users/me/demo", agent: "agy", prompt: "hi" }) });
    // relay 가 acp.sessions 를 보내기 전(옛 relay): herdr 탭
    expect(await (await start()).json()).toMatchObject({ ok: true, pane: "w1:p3", sessionId: null, agent: "agy" });
    r.send({ t: "acp.sessions", at: AT, sessions: [], perms: [] });
    await sleep();
    expect(await (await start()).json()).toEqual({ ok: true, pane: null, sessionId: SID, agent: "agy", acp: true });
    expect(r.got.find((m) => m.t === "acp.start")).toMatchObject({ agent: "agy", cwd: "/Users/me/demo", prompt: "hi" });
  });
});
