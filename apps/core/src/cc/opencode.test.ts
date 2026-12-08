// opencode 로 이어 하기(2026-11-04, research/2026-11-04-opencode-이어하기/계획.md): DB v21 · OcState · prompt 갈림 · 첫 명령에만 옮김 ·
// 권한 카드 허용/거절/기한/끄기 → reply · 서버 꺼짐·401 409 글 · 비밀값이 응답에 안 나옴.
// 진짜 opencode·모델은 부르지 않는다 — 가짜 서버(fetchImpl)는 opencode 2.2.5 실측 모양(11-04)을 흉내 낸다.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { CcPolicyFile, type CcSession } from "@otto/connector-claude-code";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApprovalService } from "../approvals/service.ts";
import { ccRoutes } from "../api/cc.ts";
import { ccOpencodeRoutes } from "../api/cc-opencode.ts";
import { migrate, MIGRATIONS, openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { MemorySecrets } from "../memory-secrets.ts";
import { PolicyFile } from "../policy/policy.ts";
import { PushService } from "../push/service.ts";
import { RelayHub } from "./hub.ts";
import { ACTION_OC_PERMISSION, modelErrorLine, OpencodeService, type OcPermissionPayload, type OcState } from "./opencode.ts";
import { findTranscriptOrNull, SAFE_PERMISSIONS } from "./opencode-handoff.ts";
import { CcService } from "./service.ts";

const A = "0b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b"; // 이 맥 세션(기록 파일 있음)
const B = "1b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b"; // 기록 파일 없음(다른 맥)
const PW = "pw-0123456789abcdef-test"; // 가짜 서버 암호
const FAKE_KEY = ["sk", "or", "v1", "abcdefghijklmnopqrstuvwxyz0123"].join("-"); // 가짜 키(비밀값 검사에 안 걸리게 나눠 씀)
const MODEL = "openrouter/deepseek/deepseek-v4.1-flash";

const session = (sessionId: string, o: Partial<CcSession> = {}): CcSession => ({
  host: "mbp",
  sessionId,
  pane: "w1:p1",
  tabId: null,
  title: "빌드",
  cwd: "/p/momo",
  state: "waiting_input",
  stateAt: new Date().toISOString(),
  lastPrompt: null,
  lastPromptAt: null,
  lastMessage: null,
  lastMessageAt: null,
  lastError: null,
  viaHerdr: true,
  startedAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  endedAt: null,
  ...o,
});

// ── 가짜 opencode serve ─────────────────────────────
type Msg = Record<string, unknown>;
interface FakeSession {
  id: string;
  body: Record<string, unknown>;
  cost: number;
  updated: number;
  messages: Msg[];
  inbox: Msg[];
  perms: { id: string; action: string; resources: string[]; metadata?: unknown }[];
  active: boolean;
}
class FakeOpencode {
  sessions = new Map<string, FakeSession>();
  calls: { method: string; path: string; body: unknown; auth: string | null }[] = [];
  replies: { ses: string; per: string; decision: string }[] = [];
  down = false;
  wrongPassword = false;
  private n = 0;
  readonly fetch = async (url: string, init: RequestInit): Promise<Response> => {
    if (this.down) throw new TypeError("fetch failed", { cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }) });
    const u = new URL(url);
    const method = init.method ?? "GET";
    const body = typeof init.body === "string" ? (JSON.parse(init.body) as unknown) : undefined;
    const auth = (init.headers as Record<string, string>).authorization ?? null;
    this.calls.push({ method, path: u.pathname + u.search, body, auth });
    if (this.wrongPassword || auth !== `Basic ${Buffer.from(`opencode:${PW}`).toString("base64")}`) return json({ _tag: "UnauthorizedError", message: "Unauthorized" }, 401);
    const p = u.pathname;
    const now = Date.now() + this.n++;
    if (method === "POST" && p === "/api/session") {
      const id = `ses_fake${this.sessions.size + 1}`;
      this.sessions.set(id, { id, body: body as Record<string, unknown>, cost: 0, updated: now, messages: [], inbox: [], perms: [], active: false });
      return json({ data: { id, cost: 0 } });
    }
    if (method === "GET" && p === "/api/session/active") return json({ data: Object.fromEntries([...this.sessions.values()].filter((s) => s.active).map((s) => [s.id, { type: "running" }])) });
    const m = /^\/api\/session\/(ses_[a-z0-9]+)(\/.*)?$/.exec(p);
    const s = m ? this.sessions.get(m[1]!) : undefined;
    if (!s) return json({ _tag: "SessionNotFoundError", message: "not found" }, 404);
    const rest = m![2] ?? "";
    if (method === "GET" && rest === "") return json({ data: { id: s.id, cost: s.cost, time: { updated: s.updated }, location: { directory: (s.body.location as { directory?: string } | undefined)?.directory } } });
    if (method === "POST" && rest === "/synthetic") {
      s.inbox.push({ id: `msg_s${now}`, type: "synthetic", text: (body as { text: string }).text, metadata: (body as { metadata: unknown }).metadata });
      return json({ data: { id: `msg_s${now}`, type: "synthetic" } });
    }
    if (method === "POST" && rest === "/prompt") {
      // 실측: 대기열(synthetic)은 prompt 때 모델에 같이 들어가 메시지 목록에 나타난다
      for (const x of s.inbox.splice(0)) s.messages.push({ ...x, time: { created: now } });
      s.messages.push({ id: `msg_u${now}`, type: "user", text: (body as { text: string }).text, time: { created: now } });
      s.active = true;
      s.updated = now;
      return json({ data: { id: `msg_u${now}`, type: "user" } });
    }
    if (method === "GET" && rest === "/message") {
      const order = u.searchParams.get("order") ?? "desc";
      const limit = Number(u.searchParams.get("limit") ?? 50);
      const type = u.searchParams.get("type");
      let list = s.messages.filter((x) => !type || x.type === type);
      list = order === "desc" ? list.slice().reverse() : list.slice();
      return json({ data: list.slice(0, limit), cursor: { previous: null, next: null } });
    }
    if (method === "GET" && rest === "/permission") return json({ data: s.perms.map((x) => ({ ...x, sessionID: s.id })) });
    const r = /^\/permission\/(per_[a-z0-9]+)\/reply$/.exec(rest);
    if (method === "POST" && r) {
      const i = s.perms.findIndex((x) => x.id === r[1]);
      if (i < 0) return json({ _tag: "NotFound", message: "permission not found" }, 404);
      s.perms.splice(i, 1);
      this.replies.push({ ses: s.id, per: r[1]!, decision: (body as { decision: string }).decision });
      return new Response(null, { status: 204 });
    }
    if (method === "POST" && rest === "/interrupt") {
      s.active = false;
      return json({ interrupted: true });
    }
    return json({ _tag: "NotFound", message: rest }, 404);
  };
  only(): FakeSession {
    expect(this.sessions.size).toBe(1);
    return [...this.sessions.values()][0]!;
  }
}
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });

// ── 준비 ─────────────────────────────
let dir: string;
let projects: string;
let repo: Repo;
let bus: EventBus;
let hub: RelayHub;
let cc: CcService;
let approvals: ApprovalService;
let fake: FakeOpencode;
let oc: OpencodeService;
let events: { type: string; data: unknown }[];

const jl = (o: unknown) => JSON.stringify(o);
const transcript = [
  jl({ type: "user", cwd: "/w/old", message: { content: "압축 전" } }),
  jl({ type: "system", subtype: "compact_boundary" }),
  jl({ type: "user", cwd: "/w/repo", message: { content: `B 해 줘 — 키 ${FAKE_KEY}` } }),
  jl({ type: "assistant", message: { content: [{ type: "thinking", thinking: "생각" }, { type: "text", text: "B 를 하겠습니다" }] } }),
];

function makeOc(o: { url?: string | null; password?: string | null } = {}): OpencodeService {
  // 행동은 한 번만 등록된다 — 다시 만들 땐(설정 바꿈·core 재시작 흉내) 승인 서비스도 새로
  approvals = new ApprovalService({ repo, bus, policy: new PolicyFile(path.join(dir, "policy.yaml")) });
  return new OpencodeService({
    repo,
    bus,
    approvals,
    cc,
    url: o.url === undefined ? "http://127.0.0.1:4196" : o.url,
    password: () => (o.password === undefined ? PW : o.password),
    model: MODEL,
    projectsRoot: projects,
    fetchImpl: fake.fetch,
    pollMs: 0,
  });
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "momo-oc-"));
  projects = path.join(dir, "projects");
  mkdirSync(path.join(projects, "-w-repo"), { recursive: true });
  writeFileSync(path.join(projects, "-w-repo", `${A}.jsonl`), transcript.join("\n"));
  writeFileSync(path.join(dir, "policy.yaml"), "auto_approve: []\n");
  writeFileSync(path.join(dir, "cc.yaml"), "auto_allow:\n  tools: [Read]\n");
  repo = new Repo(openDb(":memory:"));
  bus = new EventBus(repo);
  events = [];
  bus.subscribe((e) => events.push({ type: e.type, data: e.data }));
  hub = new RelayHub(repo, () => {});
  approvals = new ApprovalService({ repo, bus, policy: new PolicyFile(path.join(dir, "policy.yaml")) });
  cc = new CcService({ repo, bus, hub, approvals, policy: new CcPolicyFile(path.join(dir, "cc.yaml")) });
  repo.putCcSession(session(A));
  repo.putCcSession(session(B));
  fake = new FakeOpencode();
  oc = makeOc();
});

afterEach(() => {
  hub.close();
  rmSync(dir, { recursive: true, force: true });
});

const routes = () => {
  const push = new PushService({ repo, secrets: new MemorySecrets(), subject: "https://x" });
  const app = ccRoutes({ repo, bus, cc, hub, opencode: oc });
  app.route("/", ccOpencodeRoutes({ opencode: oc }));
  return app;
};
const post = (body: unknown) => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
};
const state = async (sid = A): Promise<OcState> => (await (await routes().request(`/cc/sessions/mbp/${sid}/opencode`)).json()) as OcState;

describe("DB v21 — cc_opencode", () => {
  it("v20 DB 를 올리면 표가 생기고, 켜기·세션 적기·끄기가 행 하나로", () => {
    const db = new DatabaseSync(":memory:");
    db.exec(MIGRATIONS.slice(0, 20).join("\n"));
    db.exec("PRAGMA user_version = 20");
    migrate(db);
    expect((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version).toBe(MIGRATIONS.length);
    expect(MIGRATIONS[20]).toContain("CREATE TABLE cc_opencode");
    expect(MIGRATIONS[20]).not.toMatch(/\bALTER\b|\bDROP\b/);
    const r = new Repo(db);
    expect(r.setCcOpencodeEnabled("mbp", A, true, MODEL, "2026-11-04T00:00:00.000Z")).toMatchObject({ enabled: true, ocSessionId: null, model: MODEL, handoffTurns: null });
    expect(r.setCcOpencodeSession("mbp", A, { ocSessionId: "ses_1", model: MODEL, turns: 3, chars: 120 })).toMatchObject({ ocSessionId: "ses_1", handoffTurns: 3, handoffChars: 120 });
    // 끄고 다른 모델로 다시 켜도 처음 모델·세션은 그대로
    r.setCcOpencodeEnabled("mbp", A, false, "x/y");
    expect(r.listCcOpencodeEnabled()).toEqual([]);
    expect(r.setCcOpencodeEnabled("mbp", A, true, "x/y")).toMatchObject({ enabled: true, ocSessionId: "ses_1", model: MODEL });
    expect(r.listCcOpencodeEnabled().map((x) => x.sessionId)).toEqual([A]);
  });
});

describe("OcState", () => {
  it("이 맥 기록 파일이 없으면 available false, 기능 꺼짐(off)도 까닭 한 줄", async () => {
    expect(findTranscriptOrNull(A, projects)).toContain(`${A}.jsonl`);
    expect(findTranscriptOrNull(B, projects)).toBeNull();
    expect(await state(B)).toMatchObject({ available: false, reason: "이 맥의 세션이 아닙니다", on: false, status: "off", messages: [] });
    expect(await state(A)).toMatchObject({ available: true, on: false, status: "off", model: MODEL, ocSessionId: null, cost: 0 });
    oc = makeOc({ url: null });
    expect(await state(A)).toMatchObject({ available: false, reason: "opencode 기능이 꺼져 있습니다(OTTO_OPENCODE_URL=off)" });
    expect(oc.enabled("mbp", A)).toBe(false);
    // 다른 맥 세션을 켜려 하면 409
    oc = makeOc();
    const r = await routes().request(`/cc/sessions/mbp/${B}/opencode`, post({ on: true }));
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ ok: false, message: "이 맥의 세션이 아닙니다" });
  });

  it("켜기는 옮기지 않는다(서버에 세션을 안 만듦) — ready, 감사 로그 cc.opencode.on", async () => {
    const r = await routes().request(`/cc/sessions/mbp/${A}/opencode`, post({ on: true }));
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ available: true, on: true, status: "ready", ocSessionId: null });
    expect(fake.sessions.size).toBe(0);
    expect(auditActions()).toContain("cc.opencode.on");
    expect(events.some((e) => e.type === "cc.opencode_updated" && jl(e.data) === jl({ host: "mbp", sessionId: A }))).toBe(true);
  });

  it("메시지 모양(실측): 넘길 글 → handoff 300자, reasoning 빠짐, 도구 이름·한 줄·상태, 비용, 끝남 — 상태 busy/permission/error", async () => {
    await oc.setOn("mbp", A, true);
    expect((await oc.sendPrompt("mbp", A, "touch made.txt 해 줘", "me")).ok).toBe(true);
    const s = fake.only();
    const t0 = Date.now();
    s.messages.push({
      id: "msg_a1",
      type: "assistant",
      time: { created: t0, completed: t0 + 5 },
      content: [
        { type: "reasoning", text: "속생각" },
        { type: "tool", id: "c1", name: "read", state: { status: "completed", input: { path: "README.md" }, content: [{ type: "text", text: "…" }] } },
        { type: "tool", id: "c2", name: "shell", state: { status: "running", input: { command: `echo ${FAKE_KEY}` }, metadata: {} } },
      ],
      cost: 0.0028,
      finish: "tool-calls",
    });
    s.perms.push({ id: "per_1", action: "shell", resources: ["touch made.txt"] });
    s.cost = 0.0031;
    let st = await state();
    expect(st.status).toBe("permission");
    expect(st.messages.map((m) => m.role)).toEqual(["handoff", "user", "assistant"]);
    expect(st.messages[0]!.text.length).toBeLessThanOrEqual(301);
    expect(st.messages[1]!.text).toBe("touch made.txt 해 줘");
    expect(st.messages[2]).toMatchObject({ text: "", cost: 0.0028, done: true, tools: [{ name: "read", line: "README.md", status: "completed" }, { name: "shell", status: "running" }] });
    expect(st.messages[2]!.tools![1]!.line).toBe("echo [가림]");
    expect(JSON.stringify(st)).not.toContain("속생각");
    expect(st.cost).toBe(0.0031);
    expect(st.handoff).toMatchObject({ turns: 2 });
    expect(st.handoff!.at).toBe(st.messages[0]!.at);
    s.perms.length = 0;
    expect((await state()).status).toBe("busy");
    s.active = false;
    s.messages.push({ id: "msg_a2", type: "assistant", time: { created: t0 + 6 }, content: [{ type: "text", text: "만들었습니다" }], cost: 0.0003 });
    expect((await state()).status).toBe("ready");
    expect((await state()).messages.at(-1)).toMatchObject({ role: "assistant", text: "만들었습니다", done: false });
    // OpenRouter 오류(실측 provider.auth 401) → error 한 줄. 새 명령을 보내면 다시 busy
    const err = { type: "provider.auth", message: "User not found.", status: 401, response: { body: "{}" } };
    s.messages.push({ id: "msg_a3", type: "assistant", time: { created: t0 + 7, completed: t0 + 8 }, content: [], finish: "error", error: err });
    s.messages.push({ id: "msg_i3", type: "idle", time: { created: t0 + 9 }, outcome: "failed", error: err });
    st = await state();
    expect(st).toMatchObject({ status: "error", error: "OpenRouter 가 키를 받지 않습니다(401) — 키체인 otto-openrouter 를 확인하세요" });
    expect(st.messages.at(-1)!.text).toContain("(오류) OpenRouter 가 키를 받지 않습니다");
    await oc.sendPrompt("mbp", A, "다시", "me");
    expect((await state()).status).toBe("busy");
  });

  it("모델 오류 한 줄: no-route(키 없음·모델 틀림), 거절(aborted)은 오류 아님", () => {
    expect(modelErrorLine({ type: "provider.no-route", message: "Model unavailable: x" }, MODEL)).toBe(`모델을 쓸 수 없습니다(${MODEL}) — OpenRouter 키가 없거나 모델 이름이 틀렸습니다`);
    expect(modelErrorLine({ type: "aborted", message: "The user declined this tool call" }, MODEL)).toBeNull();
    expect(modelErrorLine({ type: "provider.rate", message: "느림" }, MODEL)).toBe("모델 오류(provider.rate): 느림");
  });
});

describe("prompt 갈림 · 옮기기", () => {
  it("켜지 않은 세션은 지금 길 그대로(Claude Code) — opencode 를 부르지 않는다", async () => {
    const spy = vi.spyOn(cc, "sendPrompt").mockResolvedValue({ ok: true });
    const r = await routes().request(`/cc/sessions/mbp/${A}/prompt`, post({ text: "안녕" }));
    expect(r.status).toBe(200);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(fake.calls).toEqual([]);
    const i = vi.spyOn(cc, "interruptSession").mockResolvedValue({ ok: true });
    await routes().request(`/cc/sessions/mbp/${A}/interrupt`, { method: "POST" });
    expect(i).toHaveBeenCalledTimes(1);
  });

  it("켠 세션: 첫 명령에만 세션 만들기(작업 폴더·모델·안전 권한) → 넘길 글(resume:false, 비밀값 가림) → 명령, 다음 명령은 같은 세션에 명령만", async () => {
    const spy = vi.spyOn(cc, "sendPrompt");
    const hubSend = vi.spyOn(hub, "sendPrompt");
    await routes().request(`/cc/sessions/mbp/${A}/opencode`, post({ on: true }));
    const r1 = await routes().request(`/cc/sessions/mbp/${A}/prompt`, post({ text: "C 해 줘" }));
    expect(r1.status).toBe(200);
    expect(fake.calls.filter((c) => c.method === "POST").map((c) => c.path)).toEqual(["/api/session", "/api/session/ses_fake1/synthetic", "/api/session/ses_fake1/prompt"]);
    const posts = fake.calls.filter((c) => c.method === "POST");
    const create = posts[0]!.body as Record<string, unknown>;
    expect(create.location).toEqual({ directory: "/w/repo" });
    expect(create.model).toEqual({ providerID: "openrouter", id: "deepseek/deepseek-v4.1-flash" });
    expect(create.permissions).toEqual(SAFE_PERMISSIONS);
    const syn = posts[1]!.body as { text: string; resume: boolean; metadata: unknown };
    expect(syn.resume).toBe(false);
    expect(syn.metadata).toEqual({ kind: "claude-code-handoff" });
    expect(syn.text).toContain("B 해 줘");
    expect(syn.text).not.toContain("압축 전");
    expect(syn.text).not.toContain(FAKE_KEY);
    expect(posts[2]!.body).toEqual({ text: "C 해 줘" });
    expect(repo.getCcOpencode("mbp", A)).toMatchObject({ ocSessionId: "ses_fake1", handoffTurns: 2, handoffChars: syn.text.length });
    fake.calls.length = 0;
    await routes().request(`/cc/sessions/mbp/${A}/prompt`, post({ text: "D 도" }));
    expect(fake.calls.filter((c) => c.method === "POST").map((c) => c.path)).toEqual(["/api/session/ses_fake1/prompt"]);
    // 원래 Claude Code 세션에는 아무것도 안 보냄
    expect(spy).not.toHaveBeenCalled();
    expect(hubSend).not.toHaveBeenCalled();
    // 감사 로그: handoff 한 번, prompt 두 번
    const audit = auditActions();
    expect(audit.filter((a) => a === "cc.opencode.handoff")).toHaveLength(1);
    expect(audit.filter((a) => a === "cc.opencode.prompt")).toHaveLength(2);
    // 멈추기도 opencode 로
    const ir = await routes().request(`/cc/sessions/mbp/${A}/interrupt`, { method: "POST" });
    expect(ir.status).toBe(200);
    expect(fake.calls.at(-1)!.path).toBe("/api/session/ses_fake1/interrupt");
  });

  it("끝난·herdr 밖 Claude Code 세션도 켰으면 opencode 로 간다(Claude Code 쪽 상태를 먼저 보지 않음 — 메인 보충 2)", async () => {
    repo.putCcSession(session(A, { state: "ended", endedAt: new Date().toISOString(), viaHerdr: false, pane: null }));
    const spy = vi.spyOn(cc, "sendPrompt");
    await oc.setOn("mbp", A, true);
    const r = await routes().request(`/cc/sessions/mbp/${A}/prompt`, post({ text: "이어서" }));
    expect(r.status).toBe(200);
    expect(spy).not.toHaveBeenCalled();
    expect(fake.only().messages.at(-1)).toMatchObject({ type: "user", text: "이어서" });
    // relay 가 없어도(hub 미연결) 멈추기도 opencode 로
    expect((await routes().request(`/cc/sessions/mbp/${A}/interrupt`, { method: "POST" })).status).toBe(200);
  });

  it("OTTO가 보내는 길(CcService.sendPrompt — @ 직접·cc_send_prompt·결정 카드 답)도 켠 세션이면 opencode 로", async () => {
    cc.setPromptRoute({ enabled: (h, s) => oc.enabled(h, s), send: (h, s, t, a, att) => oc.sendPrompt(h, s, t, a, att) });
    const relay = vi.spyOn(hub, "sendPrompt");
    await oc.setOn("mbp", A, true);
    expect(await cc.sendPrompt("mbp", A, "OTTO가 시킴", "core")).toEqual({ ok: true });
    expect(relay).not.toHaveBeenCalled();
    expect(fake.only().messages.at(-1)).toMatchObject({ type: "user", text: "OTTO가 시킴" });
    // 켜지 않은 세션은 그대로 Claude Code 길(여기선 relay 가 없어 실패 글)
    expect(oc.enabled("mbp", B)).toBe(false);
  });

  it("되돌아가기: 끄면 Claude Code 길, 다시 켜면 앞 opencode 세션을 이어 씀(다시 옮기지 않음)", async () => {
    await oc.setOn("mbp", A, true);
    await oc.sendPrompt("mbp", A, "첫", "me");
    await routes().request(`/cc/sessions/mbp/${A}/opencode`, post({ on: false }));
    const spy = vi.spyOn(cc, "sendPrompt").mockResolvedValue({ ok: true });
    await routes().request(`/cc/sessions/mbp/${A}/prompt`, post({ text: "Claude 에게" }));
    expect(spy).toHaveBeenCalledTimes(1);
    const st = (await (await routes().request(`/cc/sessions/mbp/${A}/opencode`, post({ on: true }))).json()) as OcState;
    expect(st).toMatchObject({ on: true, ocSessionId: "ses_fake1" });
    await routes().request(`/cc/sessions/mbp/${A}/prompt`, post({ text: "다시 opencode" }));
    expect(fake.sessions.size).toBe(1);
    expect(fake.calls.filter((c) => c.path.endsWith("/synthetic"))).toHaveLength(1);
    expect(auditActions()).toEqual(expect.arrayContaining(["cc.opencode.on", "cc.opencode.off"]));
  });

  it("사진·파일은 409 「글만」, 서버 꺼짐·암호 틀림·암호 없음은 409 한국어 한 줄(글은 웹이 입력칸에 남김)", async () => {
    await oc.setOn("mbp", A, true);
    const img = { mime: "image/png", data: Buffer.from("x").toString("base64") };
    const r0 = await routes().request(`/cc/sessions/mbp/${A}/prompt`, post({ text: "봐", images: [img] }));
    expect(r0.status).toBe(409);
    expect(await r0.json()).toEqual({ ok: false, message: "opencode 모드에서는 글만 보냅니다" });
    fake.down = true;
    const r1 = await routes().request(`/cc/sessions/mbp/${A}/prompt`, post({ text: "C" }));
    expect(r1.status).toBe(409);
    expect(await r1.json()).toEqual({ ok: false, message: "opencode 서버가 꺼져 있습니다(127.0.0.1:4196)" });
    expect(await state()).toMatchObject({ on: true, status: "error", error: "opencode 서버가 꺼져 있습니다(127.0.0.1:4196)" });
    // 실패해도 옮긴 것으로 적지 않는다(다음에 다시 옮김)
    expect(repo.getCcOpencode("mbp", A)!.ocSessionId).toBeNull();
    fake.down = false;
    fake.wrongPassword = true;
    const r2 = await routes().request(`/cc/sessions/mbp/${A}/prompt`, post({ text: "C" }));
    expect(await r2.json()).toEqual({ ok: false, message: "opencode 서버 암호가 맞지 않습니다(401)" });
    fake.wrongPassword = false;
    oc = makeOc({ password: null });
    const r3 = await routes().request(`/cc/sessions/mbp/${A}/prompt`, post({ text: "C" }));
    expect(await r3.json()).toEqual({ ok: false, message: "opencode 서버 암호가 없습니다(키체인 otto-opencode-server)" });
    expect(auditActions().filter((a) => a === "cc.opencode.prompt_failed")).toHaveLength(4);
  });
});

describe("권한 카드", () => {
  async function withPerm(id = "per_1") {
    await oc.setOn("mbp", A, true);
    await oc.sendPrompt("mbp", A, "만들어 줘", "me");
    const s = fake.only();
    s.perms.push({ id, action: "shell", resources: ["touch made.txt"] });
    await oc.tick();
    const cards = repo.listPendingCc("mbp").filter((a) => a.action === ACTION_OC_PERMISSION);
    expect(cards).toHaveLength(1);
    return { s, card: cards[0]! };
  }

  it("새 요청마다 카드 하나(payload host·sessionId — 메인 보충 1), 또 살펴도 겹치지 않음, 허용 → reply once", async () => {
    const { s, card } = await withPerm();
    expect(card.source).toBe("cc");
    expect(card.summary).toBe("opencode 권한 · momo · 빌드: shell touch made.txt");
    expect(card.detail).toContain("도구: shell");
    expect(card.detail).toContain("폴더: /w/repo");
    expect(card.detail).toContain("touch made.txt");
    expect(card.payload).toMatchObject({ host: "mbp", sessionId: A, ocSessionId: "ses_fake1", permId: "per_1", toolName: "shell" } satisfies Partial<OcPermissionPayload>);
    await oc.tick();
    expect(repo.listPendingCc("mbp").filter((a) => a.action === ACTION_OC_PERMISSION)).toHaveLength(1);
    // 정책 auto 없음: 설정 화면 목록·policy.yaml 자동 실행 대상이 아님
    expect(approvals.listActions().map((a) => a.id)).not.toContain(ACTION_OC_PERMISSION);
    const done = await approvals.approve(card.id);
    expect(done).toMatchObject({ status: "approved", execStatus: "succeeded" });
    expect(fake.replies).toEqual([{ ses: s.id, per: "per_1", decision: "once" }]);
    expect(auditActions()).toEqual(expect.arrayContaining(["approval.proposed", "approval.approved", "cc.opencode.permission_reply"]));
  });

  it("opencode 카드는 Claude Code 세션 닫기를 막지 않는다(closeCheck 가 세지 않음)", async () => {
    repo.putCcSession(session(A, { viaHerdr: true, pane: "p1", state: "done" }));
    await withPerm();
    expect(cc.closeCheck("mbp", A) ?? "").not.toContain("카드");
  });

  it("거절 → reply reject", async () => {
    const { s, card } = await withPerm();
    approvals.deny(card.id);
    await flush();
    expect(fake.replies).toEqual([{ ses: s.id, per: "per_1", decision: "reject" }]);
    await oc.tick();
    expect(fake.replies).toHaveLength(1);
  });

  it("기한 지남 → reject, 모드 끄기 → 카드 닫고 reject, opencode 쪽에서 먼저 정해지면 카드 닫음", async () => {
    const { card } = await withPerm("per_1");
    repo.expireDue(new Date(Date.now() + 8 * 24 * 3600_000).toISOString());
    expect(repo.getApproval(card.id)!.status).toBe("expired");
    await oc.tick();
    expect(fake.replies.map((r) => [r.per, r.decision])).toEqual([["per_1", "reject"]]);

    const s = fake.only();
    s.perms.push({ id: "per_2", action: "edit", resources: ["README.md"], metadata: { files: [{ file: "README.md", patch: "+안녕" }] } });
    await oc.tick();
    const c2 = repo.listPendingCc("mbp").find((a) => a.action === ACTION_OC_PERMISSION)!;
    expect(c2.detail).toContain("+안녕");
    await oc.setOn("mbp", A, false);
    expect(repo.getApproval(c2.id)!.status).toBe("withdrawn");
    expect(fake.replies.map((r) => [r.per, r.decision])).toEqual([["per_1", "reject"], ["per_2", "reject"]]);

    await oc.setOn("mbp", A, true);
    s.perms.push({ id: "per_3", action: "shell", resources: ["ls"] });
    await oc.tick();
    const c3 = repo.listPendingCc("mbp").find((a) => a.action === ACTION_OC_PERMISSION)!;
    s.perms.length = 0; // 다른 화면(opencode attach)에서 답함
    await oc.tick();
    expect(repo.getApproval(c3.id)!.status).toBe("withdrawn");
    expect(fake.replies).toHaveLength(2);
  });

  it("relay 끊김·core 재시작이 opencode 카드를 닫지 않는다, 재시작 뒤 이어 살핌", async () => {
    const { card } = await withPerm();
    cc.hostDown("mbp");
    cc.recover();
    expect(repo.getApproval(card.id)!.status).toBe("pending");
  });

  it("core 재시작: 켠 세션을 이어 살펴 남은 요청에 카드를 하나만", async () => {
    await oc.setOn("mbp", A, true);
    await oc.sendPrompt("mbp", A, "만들어 줘", "me");
    fake.only().perms.push({ id: "per_9", action: "shell", resources: ["rm -rf x"] });
    const again = makeOc();
    again.start();
    await again.tick();
    await again.tick();
    expect(repo.listPendingCc("mbp").filter((a) => a.action === ACTION_OC_PERMISSION).map((a) => (a.payload as OcPermissionPayload).permId)).toEqual(["per_9"]);
    again.stop();
  });
});

describe("비밀값", () => {
  it("서버 암호·키가 응답·감사 로그·이벤트에 안 나온다", async () => {
    await oc.setOn("mbp", A, true);
    await oc.sendPrompt("mbp", A, "해 줘", "me");
    const s = fake.only();
    s.messages.push({ id: "msg_x", type: "assistant", time: { created: Date.now() }, content: [{ type: "text", text: `암호는 ${PW}, 키는 ${FAKE_KEY}` }] });
    s.perms.push({ id: "per_p", action: "shell", resources: ["env"] });
    await oc.tick();
    const st = JSON.stringify(await state());
    expect(st).toContain("암호는 [가림]");
    const everything = [st, JSON.stringify(repo.listPendingCc()), JSON.stringify(events), JSON.stringify(dumpAudit())].join("\n");
    expect(everything).not.toContain(PW);
    expect(everything).not.toContain(FAKE_KEY);
    // 서버 부르기에는 Basic 인증(사용자 opencode)으로만
    expect(fake.calls.every((c) => c.auth === `Basic ${Buffer.from(`opencode:${PW}`).toString("base64")}`)).toBe(true);
  });
});

function dumpAudit(): { action: string; detail: unknown }[] {
  return repo.listAudit(1000).reverse();
}
function auditActions(): string[] {
  return dumpAudit().map((a) => a.action);
}
