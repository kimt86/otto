// 화면 진행 상태 API(1차 A+C): GET /api/cc/sessions/:host/:sessionId/live → LiveState.
// 0.5초 캐시·묻는 중 나눠 쓰기, relay 5초 기다림, 옛 relay 409, 끝난·herdr 밖 세션 404, 성공 로그·감사 로그 없음. 실제 WebSocket 가짜 relay.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CcPolicyFile } from "@otto/connector-claude-code";
import { EMPTY_LIVE, type CoreToRelay, type LiveState, type RelayToCore } from "@otto/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApprovalService } from "../approvals/service.ts";
import { ccRoutes } from "../api/cc.ts";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { MemorySecrets } from "../memory-secrets.ts";
import { PolicyFile } from "../policy/policy.ts";
import { PushService } from "../push/service.ts";
import { hashToken, liveOldRelay, LIVE_WAIT_MS, RelayHub } from "./hub.ts";
import { CcService, LIVE_CACHE_MS } from "./service.ts";

const TOKEN = "t".repeat(43);
const SID = "0b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const SID2 = "1b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const CAPS = ["prompt.files", "prompt.anyfile", "status.doc", "refresh", "cc.live"];
const LIVE: LiveState = { ...EMPTY_LIVE, busy: true, verb: "Wrangling", elapsedSec: 94, tokens: "↓ 4.1k", tips: ["new task? /clear to save 164.2k tokens"] };

let repo: Repo;
let hub: RelayHub;
let cc: CcService;
let bus: EventBus;
let port: number;
let logs: string[];
const open: WebSocket[] = [];

beforeEach(async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "momo-live-"));
  writeFileSync(path.join(dir, "policy.yaml"), "auto_approve: []\n");
  writeFileSync(path.join(dir, "cc.yaml"), "auto_allow:\n  tools: [Read]\n");
  repo = new Repo(openDb(":memory:"));
  bus = new EventBus(repo);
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

async function relay(caps?: string[]) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`);
  open.push(ws);
  const got: CoreToRelay[] = [];
  ws.addEventListener("message", (e) => got.push(JSON.parse(String(e.data)) as CoreToRelay));
  await new Promise((r) => ws.addEventListener("open", r));
  const send = (m: RelayToCore) => ws.send(JSON.stringify(m));
  send({ t: "hello", protocol: 1, host: "mbp", token: TOKEN, version: "0.1.0", epoch: "epoch-aaaa", ...(caps ? { caps } : {}) });
  while (!got.some((m) => m.t === "welcome")) await sleep(5);
  const lives = () => got.filter((m) => m.t === "live") as Extract<CoreToRelay, { t: "live" }>[];
  /** n 번째 live 명령을 기다렸다가 돌려준다 */
  const nthLive = async (n: number) => {
    while (lives().length < n) await sleep(5);
    return lives()[n - 1]!;
  };
  return { got, send, lives, nthLive };
}

const sleep = (ms = 40) => new Promise((r) => setTimeout(r, ms));
const at = new Date(Date.UTC(2026, 9, 26, 3, 0, 0)).toISOString();
const routes = () => ccRoutes({ repo, bus: new EventBus(repo), cc, hub });
const herdrPane = (sessionId: string, pane: string) => ({ pane, tabId: null, sessionId, status: "working" as const, cwd: "/p/momo", title: "시험" });

async function withSession(caps: string[] | undefined = CAPS) {
  const r = await relay(caps);
  r.send({ t: "herdr", at, pane: herdrPane(SID, "w1:p1") });
  await sleep();
  return r;
}

describe("GET /cc/sessions/:host/:sessionId/live", () => {
  it("relay 에 그 세션 pane 으로 live 를 묻고, 푼 값(LiveState)을 그대로 준다 — 감사 로그·로그 없음", async () => {
    const r = await withSession();
    const auditBefore = repo.listAudit(500).length;
    const logBefore = logs.length;
    const res = routes().request(`/cc/sessions/mbp/${SID}/live`);
    const q = await r.nthLive(1);
    // 세션 ID 는 늘 싣는다 — relay 가 그 기록에서 도는 쉘을 읽는다(2026-11-02)
    expect(q).toEqual({ t: "live", cmdId: q.cmdId, pane: "w1:p1", sessionId: SID });
    r.send({ t: "live.result", cmdId: q.cmdId, ok: true, live: LIVE });
    const out = await res;
    expect(out.status).toBe(200);
    expect(await out.json()).toEqual(LIVE);
    expect(repo.listAudit(500).length).toBe(auditBefore);
    expect(logs.length).toBe(logBefore);
  });

  it("0.5초 캐시: 묻는 중이거나 0.5초 안이면 relay 에 다시 묻지 않는다, 지나면 다시 묻는다", async () => {
    const r = await withSession();
    const a = cc.live("mbp", SID);
    const b = cc.live("mbp", SID);
    const q = await r.nthLive(1);
    r.send({ t: "live.result", cmdId: q.cmdId, ok: true, live: LIVE });
    expect(await a).toEqual({ ok: true, live: LIVE });
    expect(await b).toEqual({ ok: true, live: LIVE });
    expect(await cc.live("mbp", SID, Date.now() + LIVE_CACHE_MS - 50)).toEqual({ ok: true, live: LIVE });
    await sleep(20);
    expect(r.lives()).toHaveLength(1);
    const c = cc.live("mbp", SID, Date.now() + LIVE_CACHE_MS + 1);
    const q2 = await r.nthLive(2);
    r.send({ t: "live.result", cmdId: q2.cmdId, ok: true, live: { ...LIVE, elapsedSec: 95 } });
    expect(await c).toMatchObject({ ok: true, live: { elapsedSec: 95 } });
    // 세션마다 따로 센다
    r.send({ t: "herdr", at, pane: herdrPane(SID2, "w1:p2") });
    await sleep();
    const d = cc.live("mbp", SID2);
    const q3 = await r.nthLive(3);
    expect(q3.pane).toBe("w1:p2");
    r.send({ t: "live.result", cmdId: q3.cmdId, ok: true, live: EMPTY_LIVE });
    expect(await d).toEqual({ ok: true, live: EMPTY_LIVE });
  });

  it("지킴이 칸이면 답에 push 를 붙이고 바뀔 때마다 지나가는 소식으로 온다(O-120). herdr 칸은 그대로", async () => {
    const r = await relay([...CAPS, "term"]);
    r.send({ t: "herdr", at, pane: herdrPane(SID, "wkabc123:p1") });
    await sleep();
    const res = routes().request(`/cc/sessions/mbp/${SID}/live`);
    r.send({ t: "live.result", cmdId: (await r.nthLive(1)).cmdId, ok: true, live: LIVE });
    expect(await (await res).json()).toEqual({ ...LIVE, push: true });
    await sleep();
    expect(r.got.at(-1)).toEqual({ t: "live.watch", pane: "wkabc123:p1", sessionId: SID, ttlMs: 60_000 });
    const seen: unknown[] = [];
    bus.onPassing((t, d) => seen.push([t, d]));
    const last = bus.lastId();
    r.send({ t: "live.push", at, pane: "wkabc123:p1", sessionId: SID, live: LIVE });
    await sleep();
    expect(seen).toEqual([["cc.live", { host: "mbp", sessionId: SID, live: LIVE }]]);
    expect(bus.lastId()).toBe(last);
  });

  it("옛 relay(caps 에 cc.live 없음): relay 에 묻지 않고 409 「relay 업데이트가 필요합니다」", async () => {
    const r = await withSession(["prompt.files", "status.doc"]);
    const res = await routes().request(`/cc/sessions/mbp/${SID}/live`);
    expect(res.status).toBe(409);
    const body = (await res.json()) as { error: string; message: string };
    expect(body.error).toBe("old_relay");
    expect(body.message).toContain(liveOldRelay());
    await sleep(20);
    expect(r.got.some((m) => m.t === "live")).toBe(false);
  });

  it("모르는 세션·끝난 세션·herdr 밖 세션 404, 형식이 틀리면 400", async () => {
    const r = await withSession();
    const app = routes();
    expect((await app.request(`/cc/sessions/mbp/${SID2}/live`)).status).toBe(404);
    expect((await app.request(`/cc/sessions/mbp/모름/live`)).status).toBe(400);
    expect((await app.request(`/cc/sessions/MBP!/${SID}/live`)).status).toBe(400);
    // herdr 밖(hook 만 온 세션)
    r.send({ t: "event", seq: 1, at, ev: { hook: "SessionStart", sessionId: SID2, pane: null, cwd: "/p/x" } });
    await sleep();
    expect(repo.getCcSession("mbp", SID2)).toBeTruthy();
    const off = await app.request(`/cc/sessions/mbp/${SID2}/live`);
    expect(off.status).toBe(404);
    // 끝남
    r.send({ t: "event", seq: 2, at, ev: { hook: "SessionEnd", sessionId: SID, pane: "w1:p1", cwd: "/p/momo" } });
    await sleep();
    expect(repo.getCcSession("mbp", SID)?.state).toBe("ended");
    expect((await app.request(`/cc/sessions/mbp/${SID}/live`)).status).toBe(404);
    expect(r.got.some((m) => m.t === "live")).toBe(false);
  });

  it("relay 실패(그 pane 이 Claude Code 가 아님 등)는 500 과 까닭, relay 끊김은 409", async () => {
    const r = await withSession();
    const res = routes().request(`/cc/sessions/mbp/${SID}/live`);
    const q = await r.nthLive(1);
    r.send({ t: "live.result", cmdId: q.cmdId, ok: false, error: "그 pane 은 Claude Code 화면이 아닙니다" });
    const out = await res;
    expect(out.status).toBe(500);
    expect(((await out.json()) as { message: string }).message).toContain("Claude Code 화면이 아닙니다");
    for (const ws of open.splice(0)) ws.close();
    await sleep(50);
    const down = await routes().request(`/cc/sessions/mbp/${SID}/live`);
    expect(down.status).toBe(409);
  });

  it("relay 가 5초 안에 답하지 않으면 실패로 돌려준다", async () => {
    const r = await withSession();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const p = cc.live("mbp", SID);
    await vi.advanceTimersByTimeAsync(LIVE_WAIT_MS - 10);
    let settled = false;
    void p.then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(20);
    expect(await p).toEqual({ ok: false, error: "mbp relay 응답 없음" });
    vi.useRealTimers();
    expect(r.lives()).toHaveLength(1);
  });
});
