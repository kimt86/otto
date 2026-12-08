// 모모 api/momo-tab.test 의 cc 의존분(U09): 실제 WebSocket 가짜 relay 로
// 대화에서 세션에 바로 보내기(@, M4)와 OTTO 도구 cc_read_status_doc(M5).
// U20 이 되살림: cc_projects(M5)·/api/projects 의 CURRENT.md 읽기(M1) — 새 프로젝트 서비스(projects/service.ts)로.
// 「OTTO 가 맡은 세션」 확인(Reporter.isManaged)은 U30 이 되살림(notify/reporter.ts) — 맡은 세션 신호(cc.managed)와 함께 본다.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CcPolicyFile } from "@otto/connector-claude-code";
import type { CoreToRelay, RelayToCore } from "@otto/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApprovalService } from "../approvals/service.ts";
import { hashToken, RelayHub } from "../cc/hub.ts";
import { CcService } from "../cc/service.ts";
import { createClaudeCodeServer } from "../cc/tools.ts";
import { openDb } from "../db/db.ts";
import { Repo, type StoredEvent } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { Reporter } from "../notify/reporter.ts";
import { OttoLine } from "../otto/line.ts";
import { PolicyFile } from "../policy/policy.ts";
import { ProjectsService } from "../projects/service.ts";
import { ccProjectsTool } from "../projects/tools.ts";
import { ottoRoutes } from "./otto.ts";
import { projectsRoutes } from "./projects.ts";

const TOKEN = "t".repeat(43);
let repo: Repo;
let bus: EventBus;
let hub: RelayHub;
let cc: CcService;
let line: OttoLine;
let port: number;
let events: StoredEvent[];
const open: WebSocket[] = [];

beforeEach(async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-tab-"));
  writeFileSync(path.join(dir, "policy.yaml"), "auto_approve: []\n");
  writeFileSync(path.join(dir, "cc.yaml"), "auto_allow:\n  tools: [Read]\n");
  repo = new Repo(openDb(path.join(dir, "otto.db")));
  bus = new EventBus(repo);
  events = [];
  bus.subscribe((e) => void events.push(e));
  hub = new RelayHub(repo, () => {});
  const approvals = new ApprovalService({ repo, bus, policy: new PolicyFile(path.join(dir, "policy.yaml")) });
  cc = new CcService({ repo, bus, hub, approvals, policy: new CcPolicyFile(path.join(dir, "cc.yaml")) });
  line = new OttoLine({ repo, bus, ask: null, promptHash: "h", backupDir: path.join(dir, "backups") });
  repo.createHost("mbp", hashToken(TOKEN));
  port = await hub.listen(0);
});

afterEach(() => {
  for (const ws of open.splice(0)) ws.close();
  hub.close();
});

async function relay(caps?: string[]) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`);
  open.push(ws);
  const got: CoreToRelay[] = [];
  const waiters: { pred: (m: CoreToRelay) => boolean; resolve: (m: CoreToRelay) => void }[] = [];
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(String(e.data)) as CoreToRelay;
    got.push(m);
    for (const w of waiters.splice(0)) (w.pred(m) ? w.resolve(m) : waiters.push(w));
  });
  await new Promise((r) => ws.addEventListener("open", r));
  const send = (m: RelayToCore) => ws.send(JSON.stringify(m));
  const next = (pred: (m: CoreToRelay) => boolean) =>
    new Promise<CoreToRelay>((resolve) => {
      const hit = got.find(pred);
      if (hit) resolve(hit);
      else waiters.push({ pred, resolve });
    });
  send({ t: "hello", protocol: 1, host: "mbp", token: TOKEN, version: "0.1.0", epoch: "epoch-aaaa", ...(caps ? { caps } : {}) });
  await next((m) => m.t === "welcome");
  return { ws, got, send, next };
}

const sleep = (ms = 40) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date().toISOString();
const pane = (n: number, o: { workspace?: string; status?: "idle" | "working"; cwd?: string } = {}) => ({
  pane: `w${n}:p1`,
  tabId: `w${n}:t1`,
  sessionId: `s${n}`,
  status: o.status ?? ("idle" as const),
  cwd: o.cwd ?? "/Users/tkuser/Projects/momo",
  title: "main",
  ...(o.workspace ? { workspace: o.workspace } : {}),
});
const routes = () => ottoRoutes(repo, { isBusy: () => false } as never, line, { bus, cc });
const post = (body: unknown) =>
  routes().request("/otto/send-to-session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("대화에서 세션에 바로 보내기(@, M4)", () => {
  it("그 세션에 글 그대로 → { ok, messageId }, OTTO 대화에 role user + meta.ccSent, 감사 로그 cc.prompt.sent actor me, OTTO가 맡은 세션", async () => {
    const reporter = new Reporter({ repo, bus, runtime: { isBusy: () => false, send: () => null } as never, threadId: line.threadId });
    reporter.attach(bus);
    const r = await relay();
    r.send({ t: "herdr", at: now(), pane: pane(9, { workspace: "momo" }) });
    await sleep();
    const res = post({ host: "mbp", sessionId: "s9", text: "테스트 돌려 줘\n둘째 줄" });
    const p = (await r.next((m) => m.t === "prompt")) as Extract<CoreToRelay, { t: "prompt" }>;
    expect(p).toMatchObject({ pane: "w9:p1", text: "테스트 돌려 줘\n둘째 줄" });
    r.send({ t: "prompt.result", cmdId: p.cmdId, ok: true });
    const out = await res;
    expect(out.status).toBe(200);
    const j = (await out.json()) as { ok: boolean; messageId: string };
    expect(j.ok).toBe(true);

    const msg = repo.listMessages(line.threadId).find((m) => m.id === j.messageId)!;
    expect(msg).toMatchObject({ role: "user", content: "테스트 돌려 줘\n둘째 줄", meta: { ccSent: { host: "mbp", sessionId: "s9", name: "momo · main" } } });
    expect(repo.listAudit().find((a) => a.action === "cc.prompt.sent")).toMatchObject({ actor: "me", target: "mbp/s9" });
    expect(events.find((e) => e.type === "cc.managed")?.data).toEqual({ host: "mbp", sessionId: "s9", why: "direct" });
    expect(reporter.isManaged("mbp", "s9")).toBe(true);
    expect(reporter.isManaged("mbp", "s1")).toBe(false);
    expect(events.find((e) => e.type === "chat.turn_completed")?.data).toMatchObject({ threadId: line.threadId, messageId: j.messageId, kind: "cc_sent" });
  });

  it("threadId 를 주면 그 대화에 남고(소식 줄엔 안 남음) 이름 없는 대화면 이름을 붙인다. 지운·모르는 대화면 404(보내지 않음)", async () => {
    const r = await relay();
    r.send({ t: "herdr", at: now(), pane: pane(9, { workspace: "momo" }) });
    await sleep();
    const conv = repo.createThread();
    const res = post({ host: "mbp", sessionId: "s9", text: "테스트 돌려 줘", threadId: conv.id });
    const p = (await r.next((m) => m.t === "prompt")) as Extract<CoreToRelay, { t: "prompt" }>;
    r.send({ t: "prompt.result", cmdId: p.cmdId, ok: true });
    const j = (await (await res).json()) as { ok: boolean; messageId: string };
    expect(j.ok).toBe(true);
    expect(repo.listMessages(conv.id).map((m) => m.id)).toEqual([j.messageId]);
    expect(repo.listMessages(line.threadId).some((m) => m.id === j.messageId)).toBe(false);
    expect(repo.getThread(conv.id)!.title).toBe("@momo · main 테스트 돌려 줘");
    expect(events.find((e) => e.type === "chat.turn_completed")?.data).toMatchObject({ threadId: conv.id, kind: "cc_sent" });
    const gone = repo.createThread("x");
    repo.archiveThread(gone.id);
    for (const threadId of [gone.id, "nope"]) expect((await post({ host: "mbp", sessionId: "s9", text: "y", threadId })).status).toBe(404);
  });

  it("끝난 세션·herdr 밖·모르는 세션·relay 끊김은 409 { ok:false, message } 이고 대화에 남기지 않는다", async () => {
    const r = await relay();
    r.send({ t: "herdr", at: now(), pane: pane(9) });
    r.send({ t: "event", seq: 1, at: now(), ev: { hook: "UserPromptSubmit", sessionId: "s5", pane: null, cwd: "/p/x", prompt: "밖" } as never });
    await sleep();
    const before = repo.listMessages(line.threadId).length;

    repo.putCcSession({ ...repo.getCcSession("mbp", "s9")!, state: "ended", endedAt: now() });
    const ended = await post({ host: "mbp", sessionId: "s9", text: "x" });
    expect(ended.status).toBe(409);
    expect(await ended.json()).toEqual({ ok: false, message: "끝난 세션입니다" });

    const outside = await post({ host: "mbp", sessionId: "s5", text: "x" });
    expect(outside.status).toBe(409);
    expect(((await outside.json()) as { message: string }).message).toContain("herdr 밖");

    const unknown = await post({ host: "mbp", sessionId: "nope", text: "x" });
    expect(unknown.status).toBe(409);

    r.send({ t: "herdr", at: now(), pane: pane(7) });
    await sleep();
    r.ws.close();
    await sleep();
    const down = await post({ host: "mbp", sessionId: "s7", text: "x" });
    expect(down.status).toBe(409);
    expect(((await down.json()) as { ok: boolean }).ok).toBe(false);

    expect(repo.listMessages(line.threadId)).toHaveLength(before);
    expect(repo.listAudit().filter((a) => a.action === "cc.prompt.failed").every((a) => a.actor === "me")).toBe(true);
  });

  it("빈 글·형식이 틀리면 400 과 한국어 까닭", async () => {
    const res = await post({ host: "mbp", sessionId: "s9", text: "   " });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { message: string }).message).toBe("보낼 글이 없습니다");
    expect((await post(null)).status).toBe(400);
  });
});

/** SDK 도구 서버의 도구를 직접 부른다 */
type Handler = (args: Record<string, unknown>, extra: unknown) => Promise<{ content: { text: string }[]; isError?: boolean }>;
const toolsOf = (projects?: ProjectsService) =>
  (createClaudeCodeServer(cc, line.threadId, undefined, projects ? [ccProjectsTool(projects)] : []).instance as unknown as { _registeredTools: Record<string, { handler: Handler }> })._registeredTools;
const projectsOf = () => new ProjectsService({ repo, bus, sessions: () => cc.sessions(), statusDoc: (h, cwd) => hub.statusDoc(h, cwd), displayName: (s) => cc.displayName(s) });

describe("OTTO 도구 cc_read_status_doc (M5)", () => {
  const CURRENT = "# 지금\n\n## 진행 중\n- OTTO 탭 개선: 서버 A\n\n## 남은 일\n- 배포";

  it("도구 목록에 있고, 읽기만(승인 카드 없음) — CURRENT.md 전문", async () => {
    const r = await relay(["status.doc"]);
    r.send({ t: "herdr", at: now(), pane: pane(9, { workspace: "momo", status: "working" }) });
    await sleep();
    const tools = toolsOf();
    expect(Object.keys(tools)).toEqual(expect.arrayContaining(["cc_read_status_doc", "cc_list_sessions", "cc_send_prompt"]));

    const docP = tools.cc_read_status_doc!.handler({ host: "mbp", session_id: "s9" }, {});
    const q = (await r.next((m) => m.t === "status.doc")) as Extract<CoreToRelay, { t: "status.doc" }>;
    expect(q.cwd).toBe("/Users/tkuser/Projects/momo");
    r.send({ t: "status.doc.result", cmdId: q.cmdId, ok: true, doc: { path: "/Users/tkuser/Projects/momo/CURRENT.md", text: CURRENT, mtime: now() } });
    const doc = await docP;
    expect(doc.isError).toBeUndefined();
    expect(doc.content[0]!.text).toContain("파일: /Users/tkuser/Projects/momo/CURRENT.md");
    expect(doc.content[0]!.text).toContain("## 남은 일\n- 배포");

    expect(repo.listApprovals({ limit: 10 })).toHaveLength(0);
    expect(r.got.some((m) => m.t === "prompt")).toBe(false);
  });

  it("cc_read_status_doc: 2만 자 넘으면 앞부분과 잘림 표시, 옛 relay 면 까닭, 모르는 세션은 오류", async () => {
    const r = await relay(["status.doc"]);
    r.send({ t: "herdr", at: now(), pane: pane(9) });
    await sleep();
    const tools = toolsOf();
    expect(tools.cc_projects).toBeUndefined();
    const p = tools.cc_read_status_doc!.handler({ host: "mbp", session_id: "s9" }, {});
    const q = (await r.next((m) => m.t === "status.doc")) as Extract<CoreToRelay, { t: "status.doc" }>;
    r.send({ t: "status.doc.result", cmdId: q.cmdId, ok: true, doc: { path: "/x/CURRENT.md", text: "가".repeat(25_000), mtime: now() } });
    const long = (await p).content[0]!.text;
    expect(long).toContain("잘림 — 전체 25000자 중 앞 20000자");
    expect(long.length).toBeLessThan(20_300);
    expect((await tools.cc_read_status_doc!.handler({ host: "mbp", session_id: "nope" }, {})).isError).toBe(true);

    r.ws.close();
    await sleep();
    const old = await relay(); // caps 없음 = 옛 relay
    void old;
    const res = await tools.cc_read_status_doc!.handler({ host: "mbp", session_id: "s9" }, {});
    expect(res.isError).toBe(true);
    expect(res.content[0]!.text).toContain("옛 버전");
  });
});

describe("OTTO 도구 cc_projects (M5, U20)", () => {
  const CURRENT = "# 지금\n\n## 진행 중\n- OTTO 탭 개선: 서버 A\n\n## 남은 일\n- 배포";

  it("도구 목록에 있고, 읽기만(승인 카드 없음) — 프로젝트 글(CURRENT.md 진행 중)", async () => {
    const r = await relay(["status.doc"]);
    r.send({ t: "herdr", at: now(), pane: pane(9, { workspace: "momo", status: "working" }) });
    await sleep();
    const tools = toolsOf(projectsOf());
    expect(Object.keys(tools)).toEqual(expect.arrayContaining(["cc_projects", "cc_read_status_doc", "cc_list_sessions", "cc_send_prompt"]));

    // relay 가 status.doc 을 받으면 CURRENT.md 를 돌려준다
    const answer = async () => {
      const q = (await r.next((m) => m.t === "status.doc")) as Extract<CoreToRelay, { t: "status.doc" }>;
      r.send({ t: "status.doc.result", cmdId: q.cmdId, ok: true, doc: { path: `${q.cwd}/CURRENT.md`, text: CURRENT, mtime: now() } });
      return q;
    };
    const [listed, q] = await Promise.all([tools.cc_projects!.handler({}, {}), answer()]);
    expect(q.cwd).toBe("/Users/tkuser/Projects/momo");
    expect(listed.content[0]!.text).toContain("- momo (작업 중 1)");
    expect(listed.content[0]!.text).toContain("CURRENT.md 진행 중: OTTO 탭 개선: 서버 A");
    expect(repo.listApprovals({ limit: 10 })).toHaveLength(0);
    expect(r.got.some((m) => m.t === "prompt")).toBe(false);
  });
});

describe("/api/projects 와 relay (M1, 섞임 — U20)", () => {
  it("옛 relay(status.doc 모름)면 묻지 않고 마지막 요청으로 — 같은 워크스페이스 세션 둘은 하나로", async () => {
    const old = await relay();
    old.send({ t: "herdr", at: now(), pane: pane(8, { workspace: "momo", status: "working" }) });
    old.send({ t: "herdr", at: now(), pane: { ...pane(9, { workspace: "momo" }), cwd: "/Users/tkuser/Projects/momo/apps/web" } });
    old.send({ t: "event", seq: 1, at: now(), ev: { hook: "UserPromptSubmit", sessionId: "s8", pane: "w8:p1", cwd: "/Users/tkuser/Projects/momo", prompt: "웹 빌드 고쳐 줘" } as never });
    await sleep();
    const app = projectsRoutes(projectsOf());
    const j = (await (await app.request("/projects")).json()) as { projects: { name: string; kind: string; doing: string; doingFrom: string; sessions: unknown[] }[] };
    expect(j.projects).toHaveLength(1);
    expect(j.projects[0]).toMatchObject({ name: "momo", kind: "workspace", doing: "웹 빌드 고쳐 줘", doingFrom: "request" });
    expect(j.projects[0]!.sessions).toHaveLength(2);
    expect(old.got.some((m) => m.t === "status.doc")).toBe(false);
  });
});
