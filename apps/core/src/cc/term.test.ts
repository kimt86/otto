// 지킴이 터미널 core 쪽(O-120): 목록·표·붙기·보기↔맞추기·입력·흐름·끝, 진행 화면 밀어 주기, 세션 ID 싣기, CLI 신호 길.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { CAP_LIVE, CAP_TERM, MAX_TERM_INPUT, type CoreToRelay, type RelayToCore, type TermInfo } from "@otto/shared";
import { decodeTermServer, encodeInput, encodeMode, encodePause, encodeRelayTerm, encodeResize, encodeResume, TERM_WS_PATH } from "@otto/shared/shell-wire";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ccRoutes } from "../api/cc.ts";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { hashToken, RelayHub } from "./hub.ts";
import { TermService } from "./term.ts";
import { splitInput, TermSocketServer } from "./term-ws.ts";

const TOKEN = "t".repeat(43);
const PANE = "wkabc123:p1";
let repo: Repo;
let hub: RelayHub;
let terms: TermService;
let passed: string[];
let web: Server;
let relayPort: number;
const sockets: WebSocket[] = [];
const opened = (ws: WebSocket) => (sockets.push(ws), new Promise((r) => ws.addEventListener("open", r)));

beforeEach(async () => {
  repo = new Repo(openDb(":memory:"));
  hub = new RelayHub(repo, () => {});
  repo.createHost("mbp", hashToken(TOKEN));
  relayPort = await hub.listen(0);
  const bus = new EventBus(repo);
  passed = [];
  bus.onPassing((t, d) => passed.push(`${t} ${JSON.stringify(d)}`));
  terms = new TermService({ repo, hub, bus });
  const sws = new TermSocketServer(terms);
  web = createServer((_q, r) => r.writeHead(404).end());
  web.on("upgrade", (q, s, h) => void (sws.upgrade(q, s, h) || s.destroy()));
  await new Promise<void>((r) => web.listen(0, "127.0.0.1", r));
});
afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.close();
  hub.close();
  await new Promise((r) => web.close(r));
});

async function relay(caps: string[] = [CAP_TERM, CAP_LIVE]) {
  const ws = new WebSocket(`ws://127.0.0.1:${relayPort}/relay`);
  const got: CoreToRelay[] = [];
  ws.addEventListener("message", (e) => got.push(JSON.parse(String(e.data)) as CoreToRelay));
  await opened(ws);
  const send = (m: RelayToCore) => ws.send(JSON.stringify(m));
  send({ t: "hello", protocol: 1, host: "mbp", token: TOKEN, version: "0.1.0", epoch: "epoch-aaaa", caps });
  const last = async <T extends CoreToRelay["t"]>(t: T) => {
    await vi.waitFor(() => expect(got.some((m) => m.t === t)).toBe(true));
    return got.filter((m) => m.t === t).at(-1) as Extract<CoreToRelay, { t: T }>;
  };
  await last("welcome");
  return { ws, got, send, last };
}

const td = new TextDecoder();
async function viewer(hello: object) {
  const ws = new WebSocket(`ws://127.0.0.1:${(web.address() as AddressInfo).port}${TERM_WS_PATH}`);
  ws.binaryType = "arraybuffer";
  const seen: string[] = [];
  ws.addEventListener("message", (e) => {
    const f = decodeTermServer(new Uint8Array(e.data as ArrayBuffer))!;
    seen.push(f.t === "event" ? JSON.stringify(f.event) : f.t === "snapshot" ? `S${f.cols}x${f.rows} ${td.decode(f.data)}` : `O ${td.decode(f.data)}`);
  });
  const closed = new Promise<number>((r) => ws.addEventListener("close", (e) => r(e.code)));
  await opened(ws);
  ws.send(JSON.stringify(hello));
  return { ws, seen, closed };
}

const info: TermInfo = { pane: PANE, kind: "shell", agent: null, sessionId: null, label: null, title: "셸", cwd: "/w", startedAt: "2026-12-30T00:00:00.000Z", cols: 80, rows: 24, busy: false, lastOutputAt: null, exited: null, restored: false, locked: false };

describe("터미널 화면", () => {
  it("표는 한 번만. 스냅숏·출력이 그대로 오고 끝나면 까닭과 함께 닫힌다. 감사에는 횟수만", async () => {
    const r = await relay();
    const token = terms.issueTicket({ host: "mbp", pane: PANE });
    const v = await viewer({ token, cols: 90, rows: 30, view: false });
    const a = await r.last("term.attach");
    expect(a).toMatchObject({ pane: PANE, cols: 90, rows: 30, view: false, scrollback: 1000 });
    expect(await (await viewer({ token, cols: 90, rows: 30 })).closed).toBe(4001);
    r.send({ t: "term.state", viewId: a.viewId, view: false, cols: 90, rows: 30, locked: false });
    r.ws.send(encodeRelayTerm(a.viewId, new TextEncoder().encode("화면"), { cols: 90, rows: 30 }));
    r.ws.send(encodeRelayTerm(a.viewId, new TextEncoder().encode("바로")));
    await vi.waitFor(() => expect(v.seen).toEqual([`{"t":"ready","pane":"${PANE}","view":false}`, '{"t":"state","view":false,"cols":90,"rows":30,"locked":false}', "S90x30 화면", "O 바로"]));
    v.ws.send(encodeInput("비밀글"));
    expect((await r.last("term.input")).data).toBe("비밀글");
    v.ws.send(encodeResize(100, 40));
    expect(await r.last("term.resize")).toMatchObject({ cols: 100, rows: 40 });
    v.ws.send(encodePause());
    expect((await r.last("term.flow")).paused).toBe(true);
    v.ws.send(encodeResume());
    await vi.waitFor(() => expect(r.got.at(-1)).toMatchObject({ t: "term.flow", paused: false }));
    r.send({ t: "term.closed", viewId: a.viewId, reason: "ended", code: 1, closed: true });
    expect(await v.closed).toBe(1000);
    expect(v.seen.at(-1)).toBe('{"t":"exit","code":1,"signal":null,"closed":true}');
    const log = JSON.stringify(repo.listAudit(50));
    expect(log).toContain("cc.term.typed");
    expect(log).not.toContain("비밀글");
  });

  it("보기로 붙으면 칠 수는 있어도 크기는 못 바꾸고, 맞추기로 바꾸면 같은 화면으로 다시 붙는다. 떠나면 알린다", async () => {
    const r = await relay();
    const v = await viewer({ token: terms.issueTicket({ host: "mbp", pane: PANE }), cols: 40, rows: 30 });
    const a = await r.last("term.attach");
    expect(a.view).toBe(true);
    v.ws.send(encodeInput("x"));
    v.ws.send(encodeResize(50, 50));
    v.ws.send(encodeMode(false, 44, 33));
    await vi.waitFor(() => expect(r.got.at(-1)).toMatchObject({ t: "term.attach", viewId: a.viewId, view: false, cols: 44, rows: 33 }));
    expect(r.got.filter((m) => m.t === "term.input" || m.t === "term.resize").map((m) => m.t)).toEqual(["term.input"]);
    v.ws.close();
    expect((await r.last("term.detach")).viewId).toBe(a.viewId);
  });

  it("relay 가 끊기면 다시 붙으라고 닫는다. 옛 relay 면 붙지 않는다", async () => {
    const r = await relay();
    const v = await viewer({ token: terms.issueTicket({ host: "mbp", pane: PANE }), cols: 40, rows: 30 });
    await r.last("term.attach");
    r.ws.close();
    expect(await v.closed).toBe(1000);
    expect(v.seen.at(-1)).toContain('"retry":true');
    await relay([]);
    const w = await viewer({ token: terms.issueTicket({ host: "mbp", pane: PANE }), cols: 40, rows: 30 });
    expect(await w.closed).toBe(1000);
    expect(await terms.open("mbp", { cols: 80, rows: 24 }, "me")).toMatchObject({ ok: false, oldRelay: true });
  });

  it("목록은 기기마다 들고 있다가, 바뀌면 지나가는 소식만 낸다. 끊기면 못 읽음", async () => {
    const r = await relay();
    r.send({ t: "term.sessions", at: "2026-12-30T00:00:00.000Z", available: true, sessions: [info] });
    await vi.waitFor(() => expect(passed).toEqual(['cc.terms {"host":"mbp"}']));
    const hosts = [{ name: "mbp", connected: true }, { name: "old", connected: true }];
    expect(terms.view(hosts)).toEqual([{ host: "mbp", connected: true, available: true, terms: [info] }, { host: "old", connected: true, available: false, terms: [] }]);
    const p = terms.open("mbp", { cwd: "/w", command: "tool --key 비밀", cols: 80, rows: 24 }, "me");
    r.send({ t: "term.open.result", cmdId: (await r.last("term.open")).cmdId, ok: true, pane: PANE });
    expect(await p).toEqual({ ok: true, pane: PANE });
    expect(JSON.stringify(repo.listAudit(50))).not.toContain("비밀");
    r.ws.close();
    await vi.waitFor(() => expect(terms.view(hosts)[0]).toMatchObject({ available: false, terms: [] }));
  });
});

describe("relay 로 가는 것", () => {
  it("세션 ID 는 아는 relay 에만 싣는다. 신호는 보여 준 token 으로만 쓴다", async () => {
    const r = await relay();
    void hub.sendPrompt("mbp", PANE, "안녕", [], [], "s1");
    expect((await r.last("prompt")).sessionId).toBe("s1");
    void hub.interrupt("mbp", PANE, "s1");
    expect((await r.last("interrupt")).sessionId).toBe("s1");
    expect(hub.sendTerm("mbp", { t: "live.watch", pane: PANE, sessionId: "s1", ttlMs: 60_000 })).toBe(true);
    const plan = hub.signals("mbp", "gemini", true);
    r.send({ t: "signals.result", cmdId: (await r.last("signals.plan")).cmdId, ok: true, state: "off", files: ["~/x"], changes: [], token: "tok" });
    expect(await plan).toMatchObject({ ok: true, token: "tok" });
    void hub.signals("mbp", "gemini", true, "tok");
    expect(await r.last("signals.apply")).toMatchObject({ on: true, token: "tok" });
    r.ws.close();
    await vi.waitFor(() => expect(hub.isConnected("mbp")).toBe(false));
    const old = await relay([CAP_LIVE]);
    void hub.sendPrompt("mbp", PANE, "안녕", [], [], "s1");
    expect("sessionId" in (await old.last("prompt"))).toBe(false);
    expect(await hub.signals("mbp", "gemini", true)).toMatchObject({ ok: false, oldRelay: true });
  });

  it("API: 목록·새 터미널(아는 세션의 폴더)·표·이름·끝내기·신호", async () => {
    const r = await relay();
    r.send({ t: "term.sessions", at: "2026-12-30T00:00:00.000Z", available: true, sessions: [info] });
    await vi.waitFor(() => expect(passed).toHaveLength(1));
    const app = ccRoutes({ repo, bus: new EventBus(repo), hub, terms, agents: {} as never, cc: { hosts: () => [{ name: "mbp", connected: true }] } as never });
    const call = (method: string, url: string, body?: object) => app.request(url, { method, ...(body ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}) });
    const at = `/cc/terms/mbp/${encodeURIComponent(PANE)}`;
    expect(await (await call("GET", "/cc/terms")).json()).toEqual({ hosts: [{ host: "mbp", connected: true, available: true, terms: [info] }] });
    expect((await call("POST", "/cc/terms/mbp", { session: "0b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b", cols: 80, rows: 24 })).status).toBe(409);
    expect((await call("POST", "/cc/terms/mbp", { cwd: "/w", command: "a\nb", cols: 80, rows: 24 })).status).toBe(400);
    const open = call("POST", "/cc/terms/mbp", { cwd: "/w", key: "k1", cols: 80, rows: 24 });
    const m = await r.last("term.open");
    expect(m).toMatchObject({ cwd: "/w", key: "k1" });
    r.send({ t: "term.open.result", cmdId: m.cmdId, ok: true, pane: PANE });
    expect(await (await open).json()).toEqual({ ok: true, pane: PANE });
    const ticket = (await (await call("POST", `${at}/ticket`)).json()) as { token: string; path: string };
    expect(ticket.path).toBe(TERM_WS_PATH);
    expect(terms.takeTicket(ticket.token)).toEqual({ host: "mbp", pane: PANE });
    expect((await app.request(`${at}/ticket`, { method: "POST", headers: { "sec-fetch-site": "cross-site" } })).status).toBe(403);
    const label = call("PATCH", at, { label: "이름" });
    r.send({ t: "prompt.result", cmdId: (await r.last("term.label")).cmdId, ok: true });
    expect(await (await label).json()).toEqual({ ok: true });
    const close = call("DELETE", at);
    r.send({ t: "prompt.result", cmdId: (await r.last("term.close")).cmdId, ok: false, error: "없음" });
    expect(await (await close).json()).toEqual({ ok: false, message: "없음" });
    expect((await call("DELETE", "/cc/terms/mbp/w1%3Ap1")).status).toBe(400);
    const plan = call("GET", "/agents/mbp/gemini/signals?on=0");
    const p = await r.last("signals.plan");
    expect(p).toMatchObject({ agent: "gemini", on: false });
    r.send({ t: "signals.result", cmdId: p.cmdId, ok: true, state: "on", files: ["~/x"], changes: [], token: "tok" });
    expect(await (await plan).json()).toMatchObject({ ok: true, state: "on", token: "tok" });
    expect((await call("POST", "/agents/mbp/gemini/signals", { on: true })).status).toBe(400);
  });
});

it("긴 붙여넣기는 relay 한도 안으로 나누고 짝 글자는 가르지 않는다", () => {
  const s = "a".repeat(MAX_TERM_INPUT - 1) + "😀" + "b".repeat(10);
  const parts = splitInput(s);
  expect(parts.join("")).toBe(s);
  expect(parts.every((p) => p.length <= MAX_TERM_INPUT)).toBe(true);
  expect(parts[0]!.endsWith("a")).toBe(true);
});
