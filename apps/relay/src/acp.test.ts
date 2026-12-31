// ACP 세션(O-58): 실측 모양(acp-agy.fixture.ts)으로 대화 칸 바꾸기를, 가짜 에이전트(fixtures/fake-acp-agent.mjs)로 호스트 흐름을 본다. 실제 CLI 는 부르지 않는다.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { CoreToRelay, RelayToCore, type AcpItem, type TranscriptItem } from "@otto/shared";
import { AcpLog, permWhat } from "./acp-items.ts";
import { AcpHost, capsOf, modelsModesOf } from "./acp-host.ts";
import { AcpHolds, nodeBin } from "./acp-link.ts";
import { AGY_INITIALIZE, AGY_LIVE, AGY_LOAD, AGY_LOAD_RESULT, AGY_SESSION_NEW } from "./fixtures/acp-agy.fixture.ts";

const FAKE = path.join(import.meta.dirname, "fixtures", "fake-acp-agent.mjs");
const items = (log: AcpLog): TranscriptItem[] => log.since(0).map((x) => x.item);

describe("ACP 원문 → 대화 칸(agy 실측)", () => {
  it("살아 있는 턴: 답 글 · 생각 · 거절한 도구(실패 결과)", () => {
    const log = new AcpLog();
    for (const m of AGY_LIVE) if (m.method === "session/update") log.apply((m.params as { update: unknown }).update, "2026-12-15T00:00:00.000Z");
    const perm = AGY_LIVE.find((m) => m.method === "session/request_permission")!;
    const it = items(log);
    expect(it.map((x) => x.kind)).toEqual(["assistant", "thought", "tool", "result"]);
    expect(it[0]).toMatchObject({ kind: "assistant", text: "hi" });
    expect(it[2]).toMatchObject({ kind: "tool", name: "write_file", summary: "File hello.txt", toolUseId: "call_2935380380164768280" });
    expect(it[3]).toMatchObject({ kind: "result", isError: true });
    expect((it[3] as { text: string }).text).toContain("user denied permission");
    expect(log.meta.title).toBe("Responding To Greeting Request");
    expect(log.meta.usage).toEqual({ used: 9852, size: 1048576 });
    expect(log.meta.commands?.length).toBeGreaterThan(3);
    // 승인 카드 본문: 경로 + 바뀔 글(diff)
    expect(permWhat((perm.params as { toolCall: Record<string, unknown> }).toolCall)).toBe("/Users/me/demo/hello.txt\n\nhi\n");
  });

  it("session/load 재생: 내 말 둘이 차례로, 도구는 처음부터 실패", () => {
    const log = new AcpLog();
    for (const m of AGY_LOAD) log.apply((m.params as { update: unknown }).update, "2026-12-15T00:00:00.000Z");
    const it = items(log);
    expect(it.map((x) => x.kind)).toEqual(["user", "assistant", "user", "thought", "tool", "result"]);
    expect(it[0]).toMatchObject({ kind: "user", text: "hi 라고만 답해" });
    expect(it[2]).toMatchObject({ kind: "user", text: "hello.txt 에 hi 를 써" });
  });

  it("같은 칸이 바뀌면 rev 가 올라 since 로 다시 나온다(글 조각·도구 상태)", () => {
    const log = new AcpLog();
    const at = "2026-12-15T00:00:00.000Z";
    log.apply({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "a" }, messageId: "m" }, at);
    const r1 = log.rev;
    log.apply({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "b" }, messageId: "m" }, at);
    const changed = log.since(r1);
    expect(changed).toHaveLength(1);
    expect(changed[0]).toMatchObject({ ord: 0, item: { kind: "assistant", text: "ab" } });
    // 다른 messageId 면 새 칸
    log.apply({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "c" }, messageId: "n" }, at);
    expect(items(log).map((x) => (x as { text: string }).text)).toEqual(["ab", "c"]);
  });

  it("계획은 TodoWrite 꼴 칸 하나(이어 온 계획은 그 자리에서 바뀜)", () => {
    const log = new AcpLog();
    const at = "2026-12-15T00:00:00.000Z";
    log.apply({ sessionUpdate: "plan", entries: [{ content: "a", priority: "high", status: "pending" }] }, at);
    log.apply({ sessionUpdate: "plan", entries: [{ content: "a", priority: "high", status: "completed" }, { content: "b", priority: "low", status: "in_progress" }] }, at);
    const it = items(log);
    expect(it.map((x) => x.kind)).toEqual(["tool", "result"]);
    expect(JSON.parse((it[0] as { input: string }).input)).toEqual({ todos: [{ content: "a", status: "completed" }, { content: "b", status: "in_progress" }] });
  });

  it("모델·모드·능력(실측 session/new · initialize · load 답)", () => {
    const mm = modelsModesOf(AGY_SESSION_NEW);
    expect(mm.models).toHaveLength(20);
    expect(mm.models[0]).toEqual({ id: "gemini-4-neon-high", name: "Gemini 4 Neon (High)" });
    expect(mm.modelId).toBe("gemini-4-neon-high");
    expect(mm.modes.map((m) => m.id)).toEqual(["default", "accept-edits", "auto", "plan"]);
    expect(mm.modeId).toBe("default");
    expect(capsOf(AGY_INITIALIZE)).toEqual({ load: true, resume: true, close: true });
    expect(modelsModesOf(AGY_LOAD_RESULT).models).toHaveLength(20);
    // models·modes 가 없으면 configOptions 의 model·mode 고르기로
    const cfgOnly = modelsModesOf({ configOptions: (AGY_SESSION_NEW as unknown as { configOptions: unknown }).configOptions });
    expect(cfgOnly.models.map((m) => m.id)).toContain("claude-opus-5-5");
    expect(cfgOnly.modes).toHaveLength(4);
  });

  it("relay ↔ core 스키마: acp 메시지가 검사를 지난다", () => {
    const log = new AcpLog();
    for (const m of AGY_LOAD) log.apply((m.params as { update: unknown }).update, "2026-12-15T00:00:00.000Z");
    const msg = { t: "acp.items", sessionId: "11111111-2222-4333-8444-555555555555", epoch: log.epoch, reset: true, rev: log.rev, items: log.since(0) };
    expect(RelayToCore.safeParse(msg).success).toBe(true);
    expect(CoreToRelay.safeParse({ t: "acp.perm.answer", cmdId: "c", reqId: "acp-12345678", optionId: null }).success).toBe(true);
    expect(CoreToRelay.safeParse({ t: "acp.set", cmdId: "c", sessionId: "11111111-2222-4333-8444-555555555555", modelId: "x" }).success).toBe(true);
  });
});

// ── 호스트(가짜 에이전트) ──
type Sent = RelayToCore;
const dirs: string[] = [];
const hosts: AcpHost[] = [];
afterEach(async () => {
  for (const h of hosts.splice(0)) h.stopAll();
  for (const d of dirs) {
    const left = new AcpHolds(d);
    for (const k of left.keys()) (await left.attach(k))?.link.kill();
  }
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function setup(env: Record<string, string> = {}, o: { dir?: string; cwd?: string; ready?: boolean; hold?: boolean } = {}) {
  const dir = o.dir ?? mkdtempSync(path.join(os.tmpdir(), "otto-acp-relay-"));
  const cwd = o.cwd ?? mkdtempSync(path.join(os.tmpdir(), "otto-acp-cwd-"));
  if (!o.dir) dirs.push(dir);
  if (!o.cwd) dirs.push(cwd);
  const sent: Sent[] = [];
  const state = { ready: o.ready ?? true };
  const host = new AcpHost({
    dir,
    send: (m) => {
      if (!state.ready) return false;
      // core 쪽 스키마 검사(형식이 틀리면 core 가 버린다)
      expect(RelayToCore.safeParse(JSON.parse(JSON.stringify(m))).success).toBe(true);
      sent.push(m);
      return true;
    },
    ready: () => state.ready,
    binOf: () => (o.hold ? FAKE : "fake"),
    home: os.homedir(),
    version: "test",
    ...(o.hold ? {} : { spawn: (_bin: string, _args: readonly string[], c: string) => spawn(process.execPath, [FAKE], { cwd: c, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, ...env } }) as ChildProcessWithoutNullStreams }),
    flushMs: 5,
  });
  hosts.push(host);
  return { host, sent, dir, cwd, state };
}

const until = async (f: () => boolean, ms = 4000) => {
  const end = Date.now() + ms;
  while (!f()) {
    if (Date.now() > end) throw new Error("기다리다 시간 초과");
    await new Promise((r) => setTimeout(r, 10));
  }
};
const lastInfo = (sent: Sent[], id: string) => sent.filter((m): m is Extract<Sent, { t: "acp.session" }> => m.t === "acp.session" && m.session.sessionId === id).at(-1)?.session;
/** core 가 받은 칸을 쌓은 모양(reset 이면 비우고, 같은 id 는 바꿔 끼움) */
function coreItems(sent: Sent[], id: string): TranscriptItem[] {
  const map = new Map<string, AcpItem>();
  for (const m of sent) {
    if (m.t !== "acp.items" || m.sessionId !== id) continue;
    if (m.reset) map.clear();
    for (const x of m.items) map.set(x.item.id, x);
  }
  return [...map.values()].sort((a, b) => a.ord - b.ord).map((x) => x.item);
}

describe("ACP 호스트(가짜 에이전트 프로세스)", () => {
  it("새 세션 → 첫 요청 → 글 조각이 칸 하나로, 턴이 끝나면 done", async () => {
    const { host, sent, cwd } = setup();
    const r = await host.start({ agent: "agy", cwd, prompt: "hi", name: "인사" });
    expect(r.sessionId).toMatch(/^[0-9a-f-]{36}$/);
    await until(() => lastInfo(sent, r.sessionId)?.state === "done");
    // 명령 목록은 첫 차례보다 늦게 올 수 있다(가짜 에이전트가 따로 5ms 뒤에 보낸다)
    await until(() => !!lastInfo(sent, r.sessionId)?.commands.length);
    const info = lastInfo(sent, r.sessionId)!;
    expect(info).toMatchObject({ agent: "agy", name: "인사", modelId: "fake-pro", modeId: "default", running: true, lastPrompt: "hi", lastMessage: "hi", title: "Greeting" });
    expect(info.models.map((m) => m.id)).toEqual(["fake-pro", "fake-flash"]);
    expect(info.commands).toEqual([{ name: "plan", description: "Plan first" }]);
    expect(info.lastTurn?.stopReason).toBe("end_turn");
    await until(() => coreItems(sent, r.sessionId).length === 3);
    expect(coreItems(sent, r.sessionId).map((x) => [x.kind, (x as { text?: string }).text])).toEqual([
      ["user", "hi"],
      ["thought", "thinking"],
      ["assistant", "hi"],
    ]);
    // 세션 목록 파일
    const saved = JSON.parse(readFileSync(path.join(host["d"].dir, "acp-sessions.json"), "utf8")) as { id: string; name: string }[];
    expect(saved).toMatchObject([{ id: r.sessionId, name: "인사" }]);
  });

  it("승인: request_permission → acp.perm(선택지 그대로) → 허락 답 → 도구 완료", async () => {
    const { host, sent, cwd } = setup();
    const { sessionId } = await host.start({ agent: "agy", cwd });
    await host.prompt(sessionId, "write it", []);
    await until(() => sent.some((m) => m.t === "acp.perm"));
    const perm = sent.find((m): m is Extract<Sent, { t: "acp.perm" }> => m.t === "acp.perm")!.perm;
    expect(perm).toMatchObject({ sessionId, title: "File hello.txt", tool: "edit", what: "/tmp/x/hello.txt\n\nhi\n" });
    expect(perm.options.map((o) => o.kind)).toEqual(["allow_once", "allow_always", "reject_once"]);
    await until(() => lastInfo(sent, sessionId)?.state === "waiting");
    host.answer(perm.reqId, "allow");
    await until(() => lastInfo(sent, sessionId)?.state === "done");
    expect(sent.some((m) => m.t === "acp.perm.closed" && m.reqId === perm.reqId && m.reason === "answered")).toBe(true);
    await until(() => coreItems(sent, sessionId).some((x) => x.kind === "assistant"));
    const it = coreItems(sent, sessionId);
    expect(it.map((x) => x.kind)).toEqual(["user", "tool", "result", "assistant"]);
    expect(it[2]).toMatchObject({ kind: "result", isError: false, text: "wrote" });
    // 모르는 선택지·끝난 승인은 거절
    expect(() => host.answer(perm.reqId, "allow")).toThrow();
  });

  it("거절하면 도구가 실패로, 멈추기는 기다리던 승인을 cancelled 로 닫는다", async () => {
    const { host, sent, cwd } = setup();
    const { sessionId } = await host.start({ agent: "agy", cwd });
    await host.prompt(sessionId, "write", []);
    await until(() => sent.some((m) => m.t === "acp.perm"));
    host.answer(sent.find((m): m is Extract<Sent, { t: "acp.perm" }> => m.t === "acp.perm")!.perm.reqId, "deny");
    await until(() => lastInfo(sent, sessionId)?.state === "done");
    await until(() => coreItems(sent, sessionId).some((x) => x.kind === "result"));
    expect(coreItems(sent, sessionId).find((x) => x.kind === "result")).toMatchObject({ isError: true });

    await host.prompt(sessionId, "write again", []);
    await until(() => sent.filter((m) => m.t === "acp.perm").length === 2);
    const second = sent.filter((m): m is Extract<Sent, { t: "acp.perm" }> => m.t === "acp.perm")[1]!.perm;
    host.cancel(sessionId);
    expect(sent.some((m) => m.t === "acp.perm.closed" && m.reqId === second.reqId && m.reason === "cancelled")).toBe(true);
    await until(() => lastInfo(sent, sessionId)?.lastTurn?.stopReason === "cancelled");
  });

  it("일하는 중에는 보내기를 거절하고, 멈추기로 턴이 cancelled 로 끝난다", async () => {
    const { host, sent, cwd } = setup();
    const { sessionId } = await host.start({ agent: "agy", cwd });
    await host.prompt(sessionId, "slow", []);
    await until(() => lastInfo(sent, sessionId)?.state === "working");
    expect(lastInfo(sent, sessionId)?.turnStartedAt).toBeTruthy();
    await expect(host.prompt(sessionId, "more", [])).rejects.toThrow();
    host.cancel(sessionId);
    await until(() => lastInfo(sent, sessionId)?.state === "done");
    expect(lastInfo(sent, sessionId)?.lastTurn?.stopReason).toBe("cancelled");
  });

  it("프로세스가 턴 중에 끝나면 error, 다음 보내기 때 session/load 로 되살려 기록을 다시 받는다(reset)", async () => {
    const { host, sent, cwd } = setup();
    const { sessionId } = await host.start({ agent: "agy", cwd, prompt: "hi" });
    await until(() => lastInfo(sent, sessionId)?.state === "done");
    await host.prompt(sessionId, "die", []);
    await until(() => lastInfo(sent, sessionId)?.state === "error");
    expect(lastInfo(sent, sessionId)?.running).toBe(false);
    expect(lastInfo(sent, sessionId)?.error).toContain("exit 3");
    const before = sent.length;
    await host.prompt(sessionId, "hi", []);
    await until(() => lastInfo(sent, sessionId)?.state === "done" && lastInfo(sent, sessionId)!.lastTurn!.at > lastInfo(sent.slice(0, before), sessionId)!.stateAt);
    const resets = sent.slice(before).filter((m) => m.t === "acp.items" && m.reset);
    expect(resets.length).toBeGreaterThan(0);
    await until(() => coreItems(sent, sessionId).filter((x) => x.kind === "user").length === 3);
    expect(coreItems(sent, sessionId).filter((x) => x.kind === "user").map((x) => (x as { text: string }).text)).toEqual(["hi", "die", "hi"]);
  });

  it("relay 를 다시 켜면 목록 파일의 세션은 쉬는 세션 — 칸은 보내지 않고(core 기록을 지우지 않게), 명령이 오면 되살린다", async () => {
    const a = setup();
    const { sessionId } = await a.host.start({ agent: "agy", cwd: a.cwd, prompt: "hi" });
    await until(() => lastInfo(a.sent, sessionId)?.state === "done");
    a.host.stopAll();
    const b = setup({}, { dir: a.dir, cwd: a.cwd });
    b.host.onReady();
    const snap = b.sent.find((m): m is Extract<Sent, { t: "acp.sessions" }> => m.t === "acp.sessions")!;
    expect(snap.sessions).toMatchObject([{ sessionId, state: "done", running: false, lastPrompt: "hi" }]);
    b.host.sync(sessionId, "old-epoch", 9);
    b.host.flush();
    expect(b.sent.some((m) => m.t === "acp.items")).toBe(false);
    await b.host.set(sessionId, { modeId: "auto" });
    await until(() => lastInfo(b.sent, sessionId)?.modeId === "auto");
    await until(() => coreItems(b.sent, sessionId).length === 3);
    expect(b.sent.find((m) => m.t === "acp.items")).toMatchObject({ reset: true });
  });

  it("다시 붙음: acp.sync 의 판이 같으면 그 뒤만, 다르면 처음부터", async () => {
    const { host, sent, cwd, state } = setup();
    const { sessionId } = await host.start({ agent: "agy", cwd, prompt: "hi" });
    await until(() => lastInfo(sent, sessionId)?.state === "done");
    await until(() => coreItems(sent, sessionId).length === 3);
    const info = lastInfo(sent, sessionId)!;
    state.ready = false;
    state.ready = true;
    sent.length = 0;
    host.onReady();
    expect(sent[0]).toMatchObject({ t: "acp.sessions", perms: [] });
    host.sync(sessionId, info.epoch, info.rev);
    host.flush();
    expect(sent.filter((m) => m.t === "acp.items")).toHaveLength(0);
    host.sync(sessionId, "other", 0);
    host.flush();
    const again = sent.filter((m): m is Extract<Sent, { t: "acp.items" }> => m.t === "acp.items");
    expect(again).toHaveLength(1);
    expect(again[0]).toMatchObject({ reset: true });
    expect(again[0]!.items).toHaveLength(3);
  });

  it("core 가 acp 를 모르면 아무것도 보내지 않는다", async () => {
    const { host, sent, cwd } = setup({}, { ready: false });
    await host.start({ agent: "agy", cwd, prompt: "hi" });
    host.onReady();
    host.flush();
    expect(sent).toHaveLength(0);
  });

  it("uuid 가 아닌 세션 id 는 OTTO id 를 지어 짝짓고, 모델·이름 바꾸기·닫기", async () => {
    const { host, sent, cwd } = setup({ FAKE_ACP_PLAIN_ID: "1" });
    const { sessionId } = await host.start({ agent: "agy", cwd });
    expect(sessionId).toMatch(/^[0-9a-f]{8}-/);
    await host.set(sessionId, { modelId: "fake-flash", name: "새 이름" });
    await until(() => lastInfo(sent, sessionId)?.modelId === "fake-flash" && lastInfo(sent, sessionId)?.name === "새 이름");
    await host.close(sessionId);
    expect(lastInfo(sent, sessionId)?.state).toBe("ended");
    expect(JSON.parse(readFileSync(path.join(host["d"].dir, "acp-sessions.json"), "utf8"))).toEqual([]);
    await expect(host.prompt(sessionId, "hi", [])).rejects.toThrow();
  });

  it("로그인 오류·ACP 를 모르는 에이전트·없는 폴더는 까닭을 돌려준다", async () => {
    const { host, cwd } = setup({ FAKE_ACP_AUTH: "1" });
    await expect(host.start({ agent: "agy", cwd })).rejects.toThrow(/로그인/);
    await expect(host.start({ agent: "codex", cwd })).rejects.toThrow(/ACP/);
    await expect(host.start({ agent: "agy", cwd: path.join(cwd, "nope") })).rejects.toThrow(/폴더/);
    expect(existsSync(path.join(cwd, "nope"))).toBe(false);
  });
});

describe("relay 를 다시 켜도 에이전트가 남는다(acp-hold)", () => {
  const perms = (sent: Sent[]) => sent.filter((m): m is Extract<Sent, { t: "acp.perm" }> => m.t === "acp.perm").map((m) => m.perm);
  const snap = (sent: Sent[]) => sent.find((m): m is Extract<Sent, { t: "acp.sessions" }> => m.t === "acp.sessions");
  const socks = (dir: string) => readdirSync(path.join(dir, "acp")).filter((f) => f.endsWith(".sock"));
  /** relay 가 죽고 새로 뜬다. meanwhile: 꺼진 동안 할 일 */
  async function again(a: ReturnType<typeof setup>, wait = 0) {
    a.host.stopAll();
    if (wait) await new Promise((r) => setTimeout(r, wait));
    const b = setup({}, { dir: a.dir, cwd: a.cwd, hold: true });
    b.host.onReady();
    await until(() => !!snap(b.sent));
    const s = snap(b.sent)!;
    for (const x of s.sessions) b.host.sync(x.sessionId, null, 0);
    return { ...b, snap: s };
  }

  it("기다리는 승인: 같은 reqId 로 이어지고, 답하면 턴이 끝까지 간다", async () => {
    const a = setup({}, { hold: true });
    const { sessionId } = await a.host.start({ agent: "agy", cwd: a.cwd, name: "이음" });
    await a.host.prompt(sessionId, "write it", [{ mime: "image/png", data: "A".repeat(30_000) }]);
    await until(() => perms(a.sent).length === 1);
    const b = await again(a);
    expect(b.snap.sessions).toMatchObject([{ sessionId, name: "이음", state: "waiting", running: true, lastPrompt: "write it", modelId: "fake-pro" }]);
    expect(b.snap.sessions[0]!.turnStartedAt).toBeTruthy();
    expect(b.snap.perms.map((p) => p.reqId)).toEqual([perms(a.sent)[0]!.reqId]);
    // 한 번 더 다시 켜도 같다
    const c = await again(b);
    c.host.answer(c.snap.perms[0]!.reqId, "allow");
    await until(() => lastInfo(c.sent, sessionId)?.state === "done");
    await until(() => coreItems(c.sent, sessionId).some((x) => x.kind === "assistant"));
    expect(coreItems(c.sent, sessionId).map((x) => x.kind)).toEqual(["user", "tool", "result", "assistant"]);
    expect(coreItems(c.sent, sessionId)[0]).toMatchObject({ images: [{ mime: "image/png" }] });
    // 답한 승인은 다시 뜨지 않고, 이어서 말할 수 있다
    const d = await again(c);
    expect(d.snap.perms).toEqual([]);
    expect(d.snap.sessions).toMatchObject([{ state: "done", running: true, lastMessage: "done" }]);
    await d.host.prompt(sessionId, "hi", []);
    await until(() => lastInfo(d.sent, sessionId)?.lastMessage === "hi");
    await d.host.close(sessionId);
    await until(() => socks(a.dir).length === 0);
  });

  it("꺼진 동안 끝난 턴·죽은 에이전트를 안다", async () => {
    const a = setup({}, { hold: true });
    const { sessionId } = await a.host.start({ agent: "agy", cwd: a.cwd });
    await a.host.prompt(sessionId, "hi", []);
    const b = await again(a, 400);
    await until(() => coreItems(b.sent, sessionId).length === 3);
    expect(b.snap.sessions).toMatchObject([{ state: "done", lastMessage: "hi", title: "Greeting" }]);
    await b.host.prompt(sessionId, "die", []);
    const c = await again(b, 400);
    expect(c.snap.sessions).toMatchObject([{ state: "error", running: false }]);
    expect(c.snap.sessions[0]!.error).toContain("exit 3");
    await until(() => socks(a.dir).length === 0);
    // 다음 말에는 기록을 다시 불러 잇는다
    await c.host.prompt(sessionId, "hi", []);
    await until(() => coreItems(c.sent, sessionId).filter((x) => x.kind === "user").length === 3);
    await c.host.close(sessionId);
    await until(() => socks(a.dir).length === 0);
  });

  it("도는 턴을 이어 받아 멈출 수 있다. 임자 없는 것은 끝낸다", async () => {
    const a = setup({}, { hold: true });
    const { sessionId } = await a.host.start({ agent: "agy", cwd: a.cwd, prompt: "slow" });
    const other = await a.host.start({ agent: "agy", cwd: a.cwd });
    const file = path.join(a.dir, "acp-sessions.json");
    a.host.stopAll();
    writeFileSync(file, JSON.stringify((JSON.parse(readFileSync(file, "utf8")) as { id: string }[]).filter((x) => x.id !== other.sessionId)));
    const b = await again(a);
    expect(b.snap.sessions).toMatchObject([{ sessionId, state: "working" }]);
    await until(() => socks(a.dir).length === 1);
    b.host.cancel(sessionId);
    await until(() => lastInfo(b.sent, sessionId)?.lastTurn?.stopReason === "cancelled");
    await b.host.close(sessionId);
    await until(() => socks(a.dir).length === 0);
  });

  it("오간 것이 너무 많아 앞을 버렸으면 칸을 지우지 않고, 도는 턴이 끝난 뒤 기록을 다시 불러 그린다", async () => {
    process.env.OTTO_ACP_JOURNAL_MAX = "1500";
    try {
      const a = setup({}, { hold: true });
      const { sessionId } = await a.host.start({ agent: "agy", cwd: a.cwd, prompt: "hi" });
      await until(() => lastInfo(a.sent, sessionId)?.state === "done");
      await a.host.prompt(sessionId, "slow", []);
      const b = await again(a);
      expect(b.snap.sessions).toMatchObject([{ state: "working" }]);
      b.host.flush();
      expect(b.sent.some((m) => m.t === "acp.items")).toBe(false);
      b.host.cancel(sessionId);
      await until(() => coreItems(b.sent, sessionId).filter((x) => x.kind === "user").length === 2);
      await b.host.close(sessionId);
      await until(() => socks(a.dir).length === 0);
    } finally {
      delete process.env.OTTO_ACP_JOURNAL_MAX;
    }
  });

  it("relay 가 도는 사이 brew upgrade 로 제 node 가 지워져도 새 에이전트를 띄운다", async () => {
    expect(nodeBin({ execPath: "/gone/Cellar/node/1/bin/node", argv0: "/opt/homebrew/bin/node" })).toBe("/opt/homebrew/bin/node");
    expect(nodeBin()).toBe(process.execPath);
    const was = process.execPath;
    process.execPath = "/gone/Cellar/node/1/bin/node";
    try {
      const a = setup({}, { hold: true });
      const { sessionId } = await a.host.start({ agent: "agy", cwd: a.cwd });
      await a.host.close(sessionId);
      await until(() => socks(a.dir).length === 0);
    } finally {
      process.execPath = was;
    }
  });

  it("에이전트를 띄우지 못하면 까닭을 돌려준다", async () => {
    const a = setup({}, { hold: true });
    a.host["d"].binOf = () => "/nonexistent/agent";
    await expect(a.host.start({ agent: "agy", cwd: a.cwd })).rejects.toThrow(/ENOENT/);
    await until(() => socks(a.dir).length === 0);
  });
});
