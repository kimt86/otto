// 슬래시 명령 목록 API(2차 B): GET /api/cc/sessions/:host/:sessionId/commands → { items: CmdItem[] }.
// 내장 7개가 앞(이름·순서 = BUILTIN_COMMANDS), cwd 는 core 가 아는 세션 폴더, 호스트·폴더별 60초 캐시, 옛 relay 409, 모르는·끝난 세션 404. 실제 WebSocket 가짜 relay.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CcPolicyFile } from "@otto/connector-claude-code";
import { BUILTIN_COMMANDS, MAX_CMD_ITEMS, type CmdItem, type CoreToRelay, type RelayToCore } from "@otto/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApprovalService } from "../approvals/service.ts";
import { ccRoutes } from "../api/cc.ts";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { MemorySecrets } from "../memory-secrets.ts";
import { PolicyFile } from "../policy/policy.ts";
import { PushService } from "../push/service.ts";
import { COMMANDS_WAIT_MS, hashToken, LIVE_OLD_RELAY, RelayHub } from "./hub.ts";
import { CcService, COMMANDS_CACHE_MS } from "./service.ts";

const TOKEN = "t".repeat(43);
const SID = "0b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const SID2 = "1b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const SID3 = "2b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const CAPS = ["prompt.files", "prompt.anyfile", "status.doc", "refresh", "cc.live", "cc.commands"];
const DEVICE: CmdItem[] = [
  { name: "/build", description: "Set up an isolated workspace", argumentHint: null, source: "user", kind: "skill" },
  { name: "/anthropic-skills:skill-creator", description: "Create new skills", argumentHint: null, source: "user", kind: "skill" },
  { name: "/momo:check", description: "점검", argumentHint: "<무엇>", source: "project", kind: "command" },
];

let repo: Repo;
let hub: RelayHub;
let cc: CcService;
let port: number;
let logs: string[];
const open: WebSocket[] = [];

beforeEach(async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "momo-cmds-"));
  writeFileSync(path.join(dir, "policy.yaml"), "auto_approve: []\n");
  writeFileSync(path.join(dir, "cc.yaml"), "auto_allow:\n  tools: [Read]\n");
  repo = new Repo(openDb(":memory:"));
  const bus = new EventBus(repo);
  logs = [];
  hub = new RelayHub(repo, (m) => logs.push(m));
  const approvals = new ApprovalService({ repo, bus, policy: new PolicyFile(path.join(dir, "policy.yaml")) });
  cc = new CcService({ repo, bus, hub, approvals, policy: new CcPolicyFile(path.join(dir, "cc.yaml")) });
  repo.createHost("mbp", hashToken(TOKEN));
  port = await hub.listen(0);
});

afterEach(() => {
  vi.useRealTimers();
  for (const ws of open.splice(0)) ws.close();
  hub.close();
});

const sleep = (ms = 40) => new Promise((r) => setTimeout(r, ms));
const at = new Date(Date.UTC(2026, 9, 26, 3, 0, 0)).toISOString();
const routes = () => ccRoutes({ repo, bus: new EventBus(repo), cc, hub });
const herdrPane = (sessionId: string, pane: string, cwd: string) => ({ pane, tabId: null, sessionId, status: "idle" as const, cwd, title: "시험" });

async function relay(caps: string[] | undefined = CAPS) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`);
  open.push(ws);
  const got: CoreToRelay[] = [];
  ws.addEventListener("message", (e) => got.push(JSON.parse(String(e.data)) as CoreToRelay));
  await new Promise((r) => ws.addEventListener("open", r));
  const send = (m: RelayToCore) => ws.send(JSON.stringify(m));
  send({ t: "hello", protocol: 1, host: "mbp", token: TOKEN, version: "0.1.0", epoch: "epoch-aaaa", ...(caps ? { caps } : {}) });
  while (!got.some((m) => m.t === "welcome")) await sleep(5);
  const asks = () => got.filter((m) => m.t === "commands") as Extract<CoreToRelay, { t: "commands" }>[];
  const nth = async (n: number) => {
    while (asks().length < n) await sleep(5);
    return asks()[n - 1]!;
  };
  return { got, send, asks, nth };
}

async function withSessions(caps?: string[]) {
  const r = await relay(caps);
  r.send({ t: "herdr", at, pane: herdrPane(SID, "w1:p1", "/p/momo") });
  r.send({ t: "herdr", at, pane: herdrPane(SID2, "w1:p2", "/p/momo") });
  r.send({ t: "herdr", at, pane: herdrPane(SID3, "w1:p3", "/p/other") });
  await sleep();
  return r;
}

describe("GET /cc/sessions/:host/:sessionId/commands", () => {
  it("core 가 아는 세션 폴더로 relay 에 묻고, 내장 7개(이름·순서 그대로) 뒤에 장비 것을 붙여 준다 — 감사 로그·로그 없음", async () => {
    const r = await withSessions();
    const auditBefore = repo.listAudit(500).length;
    const logBefore = logs.length;
    const res = routes().request(`/cc/sessions/mbp/${SID}/commands?cwd=/etc`);
    const q = await r.nth(1);
    expect(q).toEqual({ t: "commands", cmdId: q.cmdId, cwd: "/p/momo" });
    r.send({ t: "commands.result", cmdId: q.cmdId, ok: true, items: DEVICE });
    const out = await res;
    expect(out.status).toBe(200);
    const body = (await out.json()) as { items: CmdItem[] };
    expect(body.items.slice(0, 7)).toEqual([...BUILTIN_COMMANDS]);
    expect(body.items.slice(0, 7).map((x) => x.name)).toEqual(["/compact", "/clear", "/init", "/context", "/model", "/effort", "/security-review"]);
    expect(body.items.slice(7)).toEqual(DEVICE);
    expect(repo.listAudit(500).length).toBe(auditBefore);
    expect(logs.length).toBe(logBefore);
  });

  it("장비 목록에 내장과 같은 이름이 와도 내장이 남고, 전체는 300개까지", async () => {
    const r = await withSessions();
    const res = cc.commands("mbp", SID);
    const q = await r.nth(1);
    const many: CmdItem[] = [{ name: "/compact", description: "가짜", argumentHint: null, source: "user", kind: "command" }];
    for (let i = 0; i < 299; i++) many.push({ name: `/c${i}`, description: null, argumentHint: null, source: "project", kind: "command" });
    r.send({ t: "commands.result", cmdId: q.cmdId, ok: true, items: many.slice(0, MAX_CMD_ITEMS) });
    const out = await res;
    if (!out.ok) throw new Error("실패");
    expect(out.items).toHaveLength(MAX_CMD_ITEMS);
    expect(out.items[0]).toEqual(BUILTIN_COMMANDS[0]);
    expect(out.items.filter((x) => x.name === "/compact")).toHaveLength(1);
  });

  it("60초 캐시는 세션 폴더별: 같은 폴더의 다른 세션은 다시 묻지 않고, 다른 폴더·60초 뒤는 다시 묻는다, 실패는 기억하지 않는다", async () => {
    const r = await withSessions();
    const a = cc.commands("mbp", SID);
    const b = cc.commands("mbp", SID2);
    const q = await r.nth(1);
    r.send({ t: "commands.result", cmdId: q.cmdId, ok: true, items: DEVICE });
    expect((await a).ok).toBe(true);
    expect(await b).toEqual(await a);
    expect((await cc.commands("mbp", SID2, Date.now() + COMMANDS_CACHE_MS - 1000)).ok).toBe(true);
    await sleep(20);
    expect(r.asks()).toHaveLength(1);
    // 다른 폴더
    const c = cc.commands("mbp", SID3);
    const q2 = await r.nth(2);
    expect(q2.cwd).toBe("/p/other");
    r.send({ t: "commands.result", cmdId: q2.cmdId, ok: false, error: "세션 폴더를 찾지 못했습니다" });
    expect(await c).toEqual({ ok: false, error: "세션 폴더를 찾지 못했습니다" });
    // 실패는 기억하지 않는다
    const c2 = cc.commands("mbp", SID3);
    const q3 = await r.nth(3);
    r.send({ t: "commands.result", cmdId: q3.cmdId, ok: true, items: [] });
    expect(await c2).toEqual({ ok: true, items: [...BUILTIN_COMMANDS] });
    // 60초 뒤
    const d = cc.commands("mbp", SID, Date.now() + COMMANDS_CACHE_MS + 1);
    const q4 = await r.nth(4);
    expect(q4.cwd).toBe("/p/momo");
    r.send({ t: "commands.result", cmdId: q4.cmdId, ok: true, items: DEVICE.slice(0, 1) });
    expect(await d).toMatchObject({ ok: true, items: [...BUILTIN_COMMANDS, DEVICE[0]] });
  });

  it("옛 relay(caps 에 cc.commands 없음): relay 에 묻지 않고 409 「relay 업데이트가 필요합니다」", async () => {
    const r = await withSessions(["prompt.files", "status.doc", "cc.live"]);
    const res = await routes().request(`/cc/sessions/mbp/${SID}/commands`);
    expect(res.status).toBe(409);
    const body = (await res.json()) as { error: string; message: string };
    expect(body.error).toBe("old_relay");
    expect(body.message).toContain(LIVE_OLD_RELAY);
    await sleep(20);
    expect(r.got.some((m) => m.t === "commands")).toBe(false);
  });

  it("모르는 세션·끝난 세션 404, 형식이 틀리면 400, 세션 폴더를 모르면 409", async () => {
    const r = await withSessions();
    const app = routes();
    expect((await app.request(`/cc/sessions/mbp/3b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b/commands`)).status).toBe(404);
    expect((await app.request(`/cc/sessions/mbp/모름/commands`)).status).toBe(400);
    expect((await app.request(`/cc/sessions/MBP!/${SID}/commands`)).status).toBe(400);
    r.send({ t: "event", seq: 1, at, ev: { hook: "SessionEnd", sessionId: SID, pane: "w1:p1", cwd: "/p/momo" } });
    await sleep();
    expect(repo.getCcSession("mbp", SID)?.state).toBe("ended");
    expect((await app.request(`/cc/sessions/mbp/${SID}/commands`)).status).toBe(404);
    // cwd 없는 세션(hook 만, cwd 빈 값)
    const NOCWD = "4b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
    r.send({ t: "event", seq: 2, at, ev: { hook: "SessionStart", sessionId: NOCWD, pane: null, cwd: "" } });
    await sleep();
    expect(repo.getCcSession("mbp", NOCWD)?.cwd ?? "").toBe("");
    expect((await app.request(`/cc/sessions/mbp/${NOCWD}/commands`)).status).toBe(409);
    expect(r.got.some((m) => m.t === "commands")).toBe(false);
  });

  it("relay 실패는 500 과 까닭, relay 끊김은 409", async () => {
    const r = await withSessions();
    const res = routes().request(`/cc/sessions/mbp/${SID}/commands`);
    const q = await r.nth(1);
    r.send({ t: "commands.result", cmdId: q.cmdId, ok: false, error: "세션 폴더를 찾지 못했습니다" });
    const out = await res;
    expect(out.status).toBe(500);
    expect(((await out.json()) as { message: string }).message).toContain("세션 폴더를 찾지 못했습니다");
    for (const ws of open.splice(0)) ws.close();
    await sleep(50);
    expect((await routes().request(`/cc/sessions/mbp/${SID}/commands`)).status).toBe(409);
  });

  it("relay 가 10초 안에 답하지 않으면 실패로 돌려준다", async () => {
    const r = await withSessions();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const p = cc.commands("mbp", SID);
    await vi.advanceTimersByTimeAsync(COMMANDS_WAIT_MS - 10);
    let settled = false;
    void p.then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(20);
    expect(await p).toEqual({ ok: false, error: "mbp relay 응답 없음" });
    vi.useRealTimers();
    expect(r.asks()).toHaveLength(1);
  });

  it("relay 가 보낸 목록의 모양이 틀리면(본문 같은 큰 글·빈칸 있는 이름) 메시지째 버린다 — 뒤에 온 바른 답이 쓰인다", async () => {
    const r = await withSessions();
    const p = cc.commands("mbp", SID);
    const q = await r.nth(1);
    r.send({ t: "commands.result", cmdId: q.cmdId, ok: true, items: [{ name: "/a b", description: "x".repeat(5000), argumentHint: null, source: "user", kind: "command" }] } as RelayToCore);
    await sleep(30);
    r.send({ t: "commands.result", cmdId: q.cmdId, ok: true, items: DEVICE });
    expect(await p).toEqual({ ok: true, items: [...BUILTIN_COMMANDS, ...DEVICE] });
    expect(logs.some((l) => l.includes("형식 오류"))).toBe(true);
  });
});
