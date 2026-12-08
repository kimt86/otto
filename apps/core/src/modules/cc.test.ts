// 코드 세션 모듈(U09) 시험: 실제 core(포트 0·임시 데이터·메모리 비밀)의 relay 리스너에 가짜 relay 를 붙여
// hello 토큰 확인·(host, seq) 한 번만 처리·OTTO 가 띄우거나 보내면 승인 카드·사용자가 직접 보내면 카드 없이 감사 로그·
// cc 도구 등록·OTTO_BACKGROUND=off 면 opencode serve 를 부르지 않음을 본다.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { CoreToRelay, RelayToCore } from "@otto/shared";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket as WsClient } from "ws";
import { toolPolicy } from "../agent/tool-gate.ts";
import { hashToken } from "../cc/hub.ts";
import { ACTION_SEND_PROMPT, ACTION_START_SESSION } from "../cc/service.ts";
import { CC_GROUP } from "../cc/tools.ts";
import { startCore, type RunningCore } from "../core.ts";
import { createCcModule, type CcModuleOptions } from "./cc.ts";
import { MODULES } from "./index.ts";

const TOKEN = "t".repeat(43);
const running: RunningCore[] = [];
const sockets: WebSocket[] = [];
afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.close();
  for (const c of running.splice(0)) await c.stop();
});

function testEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    OTTO_DATA_DIR: mkdtempSync(path.join(tmpdir(), "otto-cc-mod-")),
    OTTO_WEB_PORT: "0",
    OTTO_MACHINE_PORT: "0",
    OTTO_RELAY_PORT: "0",
    OTTO_SECRETS: "memory",
    OTTO_TEST_MODE: "1",
    OTTO_ACCESS: "off",
    OTTO_BACKGROUND: "off",
    OTTO_CC_POLICY_FILE: path.join(mkdtempSync(path.join(tmpdir(), "otto-cc-pol-")), "none.yaml"),
    OTTO_POLICY_FILE: path.join(mkdtempSync(path.join(tmpdir(), "otto-pol-")), "none.yaml"),
    ...extra,
  };
}

/** 이 시험의 cc 모듈(옵션)로 MODULES 의 cc 를 바꾼 core */
async function start(o: { env?: Record<string, string>; cc?: CcModuleOptions } = {}): Promise<RunningCore> {
  const modules = MODULES.map((m) => (m.name === "cc" ? createCcModule(o.cc ?? {}) : m));
  const c = await startCore({ env: testEnv(o.env), modules, log: () => {} });
  running.push(c);
  return c;
}

async function relay(port: number, o: { token?: string; caps?: string[] } = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`);
  sockets.push(ws);
  const got: CoreToRelay[] = [];
  const waiters: { pred: (m: CoreToRelay) => boolean; resolve: (m: CoreToRelay) => void }[] = [];
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(String(e.data)) as CoreToRelay;
    got.push(m);
    for (const w of waiters.splice(0)) (w.pred(m) ? w.resolve(m) : waiters.push(w));
  });
  const closed = new Promise<number>((r) => ws.addEventListener("close", (e) => r(e.code)));
  await new Promise((r) => ws.addEventListener("open", r));
  const send = (m: RelayToCore) => ws.send(JSON.stringify(m));
  const next = (pred: (m: CoreToRelay) => boolean) =>
    new Promise<CoreToRelay>((resolve) => {
      const hit = got.find(pred);
      if (hit) resolve(hit);
      else waiters.push({ pred, resolve });
    });
  send({ t: "hello", protocol: 1, host: "mbp", token: o.token ?? TOKEN, version: "0.1.0", epoch: "epoch-aaaa", ...(o.caps ? { caps: o.caps } : {}) });
  return { ws, got, send, next, closed };
}

const sleep = (ms = 50) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date().toISOString();
const pane = (n: number) => ({ pane: `w${n}:p1`, tabId: `w${n}:t1`, sessionId: `s${n}`, status: "idle" as const, cwd: "/p/app", title: "main", workspace: "app" });

describe("relay 리스너(core relay 포트의 /relay)", () => {
  it("hello 토큰을 DB 해시와 비교해 틀리면 4001 로 끊고 감사 로그, 맞으면 welcome", async () => {
    const c = await start();
    c.ctx.repo.createHost("mbp", hashToken(TOKEN));
    const bad = await relay(c.ports.relay, { token: "x".repeat(43) });
    expect(await bad.closed).toBe(4001);
    expect(c.ctx.repo.listAudit().find((a) => a.action === "relay.auth_failed")).toMatchObject({ target: "mbp" });
    expect(c.ctx.services.get("cc.hub")!.isConnected("mbp")).toBe(false);

    const good = await relay(c.ports.relay);
    expect(await good.next((m) => m.t === "welcome")).toMatchObject({ t: "welcome", lastSeq: 0 });
    expect(c.ctx.services.get("cc.hub")!.isConnected("mbp")).toBe(true);
  });

  it("브라우저(Origin)·다른 경로의 upgrade 는 받지 않는다", async () => {
    const c = await start();
    const tryOpen = (p: string, origin?: string) =>
      new Promise<string>((r) => {
        const ws = new WsClient(`ws://127.0.0.1:${c.ports.relay}${p}`, origin ? { origin } : {});
        ws.on("error", () => r("error"));
        ws.on("open", () => {
          ws.close();
          r("open");
        });
      });
    expect(await tryOpen("/nope")).toBe("error");
    expect(await tryOpen("/relay", "https://evil.example")).toBe("error");
    expect(await tryOpen("/relay")).toBe("open");
  });

  it("같은 (host, seq) 는 한 번만 처리하고 둘 다 ack 한다", async () => {
    const c = await start();
    c.ctx.repo.createHost("mbp", hashToken(TOKEN));
    const r = await relay(c.ports.relay);
    await r.next((m) => m.t === "welcome");
    const ev = { hook: "UserPromptSubmit" as const, sessionId: "s1", pane: "w1:p1", cwd: "/p/app", prompt: "처음" };
    r.send({ t: "event", seq: 1, at: now(), ev });
    r.send({ t: "event", seq: 1, at: now(), ev: { ...ev, prompt: "중복" } });
    await r.next((m) => m.t === "ack" && r.got.filter((x) => x.t === "ack").length === 2);
    expect(r.got.filter((x) => x.t === "ack")).toEqual([
      { t: "ack", seq: 1 },
      { t: "ack", seq: 1 },
    ]);
    expect(c.ctx.repo.getCcSession("mbp", "s1")).toMatchObject({ lastPrompt: "처음" });
  });
});

describe("보내기: OTTO 는 승인 카드, 사용자는 감사 로그만(모모 NOTES 13행)", () => {
  async function withSession() {
    const c = await start();
    c.ctx.repo.createHost("mbp", hashToken(TOKEN));
    const r = await relay(c.ports.relay);
    await r.next((m) => m.t === "welcome");
    r.send({ t: "herdr", at: now(), pane: pane(9) });
    await sleep();
    return { c, r };
  }

  it("OTTO 비서가 cc_send_prompt 를 부르면 승인 카드(pending, source agent)만 생기고 relay 에는 보내지 않는다", async () => {
    const { c, r } = await withSession();
    const agent = c.ctx.services.get("agent")!;
    const thread = c.ctx.repo.createThread();
    const out = await agent.tools.invoke(CC_GROUP, "cc_send_prompt", { host: "mbp", session_id: "s9", text: "테스트 돌려 줘" }, { threadId: thread.id }, { approvals: c.ctx.approvals });
    expect(out.isError).toBeUndefined();
    expect(out.content[0]!.text).toContain("승인 요청을 올렸어요");
    const [card] = c.ctx.repo.listApprovals({ status: "pending", limit: 10 });
    expect(card).toMatchObject({ source: "agent", action: ACTION_SEND_PROMPT, threadId: thread.id, summary: "Claude Code 세션에 보내기: app · main" });
    await sleep();
    expect(r.got.some((m) => m.t === "prompt")).toBe(false);

    // 승인하면 그때 relay 로 간다(감사 로그 actor core)
    const approving = c.ctx.approvals.approve(card!.id);
    const p = (await r.next((m) => m.t === "prompt")) as Extract<CoreToRelay, { t: "prompt" }>;
    expect(p).toMatchObject({ pane: "w9:p1", text: "테스트 돌려 줘" });
    r.send({ t: "prompt.result", cmdId: p.cmdId, ok: true });
    expect(await approving).toMatchObject({ status: "approved", execStatus: "succeeded" });
    expect(c.ctx.repo.listAudit().find((a) => a.action === "cc.prompt.sent")).toMatchObject({ actor: "core", target: "mbp/s9" });
  });

  it("OTTO 비서가 cc_start_session 을 부르면 신뢰한 폴더인지 본 뒤 승인 카드만 생긴다(세션을 띄우지 않음)", async () => {
    const { c, r } = await withSession();
    const agent = c.ctx.services.get("agent")!;
    const thread = c.ctx.repo.createThread();
    const invoking = agent.tools.invoke(CC_GROUP, "cc_start_session", { host: "mbp", cwd: "/p/app", name: "app-tests", prompt: "테스트 정리" }, { threadId: thread.id }, { approvals: c.ctx.approvals });
    const q = (await r.next((m) => m.t === "session.folders")) as Extract<CoreToRelay, { t: "session.folders" }>;
    r.send({ t: "session.folders.result", cmdId: q.cmdId, folders: [{ path: "/p/app", recent: true }] });
    expect((await invoking).content[0]!.text).toContain("승인 요청을 올렸어요");
    expect(c.ctx.repo.listApprovals({ status: "pending", limit: 10 })).toMatchObject([{ source: "agent", action: ACTION_START_SESSION, summary: "Claude Code 새 세션: app-tests" }]);
    await sleep();
    expect(r.got.some((m) => m.t === "session.start")).toBe(false);
  });

  it("사용자가 앱에서 직접 보내면(/api/cc/…/prompt) 카드 없이 바로 보내고 감사 로그 actor me 만", async () => {
    const { c, r } = await withSession();
    const res = c.web.request("/api/cc/sessions/mbp/s9/prompt", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "직접 보냄" }) });
    const p = (await r.next((m) => m.t === "prompt")) as Extract<CoreToRelay, { t: "prompt" }>;
    expect(p.text).toBe("직접 보냄");
    r.send({ t: "prompt.result", cmdId: p.cmdId, ok: true });
    expect((await res).status).toBe(200);
    expect(c.ctx.repo.listApprovals({ limit: 10 })).toHaveLength(0);
    expect(c.ctx.repo.listAudit().find((a) => a.action === "cc.prompt.sent")).toMatchObject({ actor: "me", target: "mbp/s9" });
  });

  it("대화에서 세션에 바로 보내기(/api/otto/send-to-session)도 cc 모듈이 붙어 켜지고, 카드 없이 감사 로그 actor me", async () => {
    const { c, r } = await withSession();
    expect(((await (await c.web.request("/api/otto")).json()) as { features: { sendToSession: boolean } }).features.sendToSession).toBe(true);
    const res = c.web.request("/api/otto/send-to-session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ host: "mbp", sessionId: "s9", text: "대화에서 보냄" }) });
    const p = (await r.next((m) => m.t === "prompt")) as Extract<CoreToRelay, { t: "prompt" }>;
    r.send({ t: "prompt.result", cmdId: p.cmdId, ok: true });
    expect((await res).status).toBe(200);
    expect(c.ctx.repo.listApprovals({ limit: 10 })).toHaveLength(0);
    expect(c.ctx.repo.listAudit().find((a) => a.action === "cc.prompt.sent")).toMatchObject({ actor: "me" });
  });
});

describe("cc 도구 등록(U04 레지스트리)", () => {
  it("claude_code 묶음이 안내와 함께 등록되고, 쓰기 셋은 write(정책 ask), 승인·신뢰에 답하는 도구는 없다", async () => {
    const c = await start();
    const reg = c.ctx.services.get("agent")!.tools;
    expect(reg.names()).toContain(CC_GROUP);
    expect(reg.guides().find((g) => g.name === CC_GROUP)?.guide).toContain("승인 카드");
    const tools = reg.tools(CC_GROUP);
    const kinds = Object.fromEntries(tools.map((t) => [t.name, t.kind]));
    expect(kinds).toMatchObject({ cc_list_sessions: "read", cc_read_session: "read", cc_read_status_doc: "read", cc_list_files: "read", cc_read_file: "read", cc_list_folders: "read", cc_send_prompt: "write", cc_start_session: "write", cc_rename_session: "write" });
    for (const t of tools) expect(t.name).not.toMatch(/approv|deny|trust|decide|answer/i);
    // cc_projects 는 프로젝트 모듈(U20)이 이 묶음에 붙인다(읽기)
    expect(kinds.cc_projects).toBe("read");
    expect(toolPolicy("mcp__claude_code__cc_send_prompt", reg, c.ctx.policy)).toEqual({ kind: "ask" });
    expect(toolPolicy("mcp__claude_code__cc_list_sessions", reg, c.ctx.policy)).toEqual({ kind: "allow" });
  });

  it("cc/tools.ts 는 projects 를 import 하지 않는다(cc_projects 는 프로젝트 모듈이 addTools 로 붙임)", () => {
    const src = readFileSync(path.join(import.meta.dirname, "../cc/tools.ts"), "utf8");
    const imports = src.split("\n").filter((l) => /^\s*import\b/.test(l));
    expect(imports.some((l) => /projects/.test(l))).toBe(false);
    expect(src).not.toMatch(/ProjectsService|formatProjects/);
  });
});

describe("opencode serve 와 뒤 작업 스위치", () => {
  async function withEnabled(background: "on" | "off") {
    const calls: string[] = [];
    const fetchSpy = async (url: string) => {
      calls.push(url);
      return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
    };
    const dataDir = mkdtempSync(path.join(tmpdir(), "otto-cc-oc-"));
    // 켠 세션(opencode 세션 있음)을 먼저 DB 에 넣어 둔다 — start() 가 살피기를 시작할 거리
    const { Repo } = await import("../db/repo.ts");
    const { openDb } = await import("../db/db.ts");
    const pre = new Repo(openDb(path.join(dataDir, "otto.db")));
    pre.setCcOpencodeEnabled("mbp", "s1", true, "openrouter/x");
    pre.setCcOpencodeSession("mbp", "s1", { ocSessionId: "ses_1", model: "openrouter/x", turns: 0, chars: 0 });
    pre.db.close();
    await start({ env: { OTTO_DATA_DIR: dataDir, OTTO_BACKGROUND: background, OTTO_OPENCODE_URL: "http://127.0.0.1:9", OTTO_OPENCODE_PASSWORD: "pw" }, cc: { opencodeFetch: fetchSpy, opencodePollMs: 10 } });
    await sleep(150);
    return calls;
  }

  it("OTTO_BACKGROUND=off 면 opencode serve 를 한 번도 부르지 않는다", async () => {
    expect(await withEnabled("off")).toEqual([]);
  });

  it("켜져 있으면 켠 세션을 살피러 opencode serve 를 부른다(대조)", async () => {
    expect((await withEnabled("on")).length).toBeGreaterThan(0);
  });
});
