// S2a 서버 계약(2026-10-21) core 쪽: 브랜치·서브 에이전트(1·2), AI 요약(3), 상태 문서(4), 목록에서 지우기(5),
// 아무 파일 첨부와 옛/새 relay 섞임(6), 새로고침(8), 정적 응답 CSP(9). 실제 WebSocket 가짜 relay 로 붙여 본다.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CcPolicyFile } from "@otto/connector-claude-code";
import type { CoreToRelay, RelayToCore, TranscriptItem } from "@otto/shared";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { ApprovalService } from "../approvals/service.ts";
import { ccRoutes } from "../api/cc.ts";
import { CONTENT_SECURITY_POLICY, contentSecurityPolicy, createWebApp } from "../apps.ts";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { MemorySecrets } from "../memory-secrets.ts";
import { PolicyFile } from "../policy/policy.ts";
import { PushService } from "../push/service.ts";
import { hashToken, RelayHub } from "./hub.ts";
import { CcService } from "./service.ts";
import { CcSummarizer, SUMMARY_MAX_CHARS, transcriptDigest } from "./summary.ts";

const TOKEN = "t".repeat(43);
const SID = "0b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
// 가짜 토큰(검사 스크립트가 진짜로 오인하지 않게 나눠 쓴다)
const FAKE = ["sk", "ant", "oat01", "ABCDEFGHIJKLMNOPQRSTUV"].join("-");
let repo: Repo;
let bus: EventBus;
let hub: RelayHub;
let cc: CcService;
let port: number;
const open: WebSocket[] = [];

beforeEach(async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "momo-s2a-"));
  writeFileSync(path.join(dir, "policy.yaml"), "auto_approve: []\n");
  writeFileSync(path.join(dir, "cc.yaml"), "auto_allow:\n  tools: [Read]\n");
  repo = new Repo(openDb(":memory:"));
  bus = new EventBus(repo);
  hub = new RelayHub(repo, () => {});
  const approvals = new ApprovalService({ repo, bus, policy: new PolicyFile(path.join(dir, "policy.yaml")) });
  cc = new CcService({ repo, bus, hub, approvals, policy: new CcPolicyFile(path.join(dir, "cc.yaml")) });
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
  return { got, send, next };
}

const sleep = (ms = 40) => new Promise((r) => setTimeout(r, ms));
const T = (s: number) => new Date(Date.UTC(2026, 9, 21, 3, 0, s)).toISOString();
const ALL_CAPS = ["prompt.files", "prompt.anyfile", "status.doc", "refresh"];
const routes = (summarizer?: CcSummarizer) =>
  ccRoutes({ repo, bus, cc, hub, ...(summarizer ? { summarizer } : {}) });
let seq = 0;
const ev = (r: Awaited<ReturnType<typeof relay>>, at: string, e: Record<string, unknown>) =>
  r.send({ t: "event", seq: ++seq, at, ev: { sessionId: SID, pane: "w1:p1", cwd: "/p/momo", ...e } as never });

describe("계약 1·2 브랜치·서브 에이전트", () => {
  it("welcome 에 core 기능(hooks.subagent)을 알린다", async () => {
    const r = await relay();
    expect(r.got.find((m) => m.t === "welcome")).toMatchObject({ caps: ["hooks.subagent", "cc.tokens", "shell.bin", "agents", "acp", "cc.live_state", "term"] });
  });

  it("hook·herdr 의 branch 와 SubagentStart·Stop 이 세션 목록에 실리고, 바뀔 때마다 cc.session_updated", async () => {
    seq = 0;
    const r = await relay(ALL_CAPS);
    ev(r, T(1), { hook: "SessionStart", branch: "main" });
    ev(r, T(2), { hook: "UserPromptSubmit", prompt: "조사해" });
    await sleep();
    const before = repo.eventsAfter(0).filter((e) => e.type === "cc.session_updated").length;
    ev(r, T(3), { hook: "SubagentStart", agentId: "a1", agentType: "Explore", agentDescription: "hook 사양 조사" });
    await sleep();
    expect(repo.eventsAfter(0).filter((e) => e.type === "cc.session_updated").length).toBe(before + 1);
    let s = cc.sessions().find((x) => x.sessionId === SID)!;
    expect(s).toMatchObject({ branch: "main", state: "working", subagents: [{ id: "a1", type: "Explore", description: "hook 사양 조사", state: "running", startedAt: T(3) }] });
    ev(r, T(5), { hook: "SubagentStop", agentId: "a1", agentType: "Explore" });
    r.send({ t: "herdr", at: T(20), pane: { pane: "w1:p1", tabId: null, sessionId: SID, status: "working", cwd: "/p/momo", title: "x", branch: "feat/s2a" } });
    await sleep();
    s = cc.sessions().find((x) => x.sessionId === SID)!;
    expect(s.subagents).toEqual([{ id: "a1", type: "Explore", description: "hook 사양 조사", state: "done", startedAt: T(3), endedAt: T(5) }]);
    expect(s.branch).toBe("feat/s2a");
  });

  it("지시문 12: 시작 없는 SubagentStop 에 설명(meta.json)이 없으면 목록에 안 들어가고 cc.session_updated 도 없다", async () => {
    seq = 0;
    const r = await relay(ALL_CAPS);
    ev(r, T(1), { hook: "UserPromptSubmit", prompt: "배포해" });
    await sleep();
    const before = repo.eventsAfter(0).filter((e) => e.type === "cc.session_updated").length;
    for (let i = 0; i < 5; i++) ev(r, T(2 + i), { hook: "SubagentStop", agentId: `afc12ebe2d71ad52${i}` });
    await sleep();
    expect(repo.eventsAfter(0).filter((e) => e.type === "cc.session_updated").length).toBe(before);
    expect(cc.sessions().find((x) => x.sessionId === SID)!.subagents).toBeUndefined();
    ev(r, T(8), { hook: "SubagentStop", agentId: "ae459629a13ecbc78", agentType: "general-purpose", agentDescription: "Deploy redesign to production" });
    await sleep();
    expect(cc.sessions().find((x) => x.sessionId === SID)!.subagents).toEqual([
      { id: "ae459629a13ecbc78", type: "general-purpose", description: "Deploy redesign to production", state: "done", startedAt: T(8), endedAt: T(8) },
    ]);
  });
});

describe("계약 3 AI 요약", () => {
  const items: TranscriptItem[] = [
    { kind: "user", id: "1", at: T(1), text: `배포해 줘. 토큰은 ${FAKE} 야`, images: [] },
    { kind: "tool", id: "2", at: T(2), toolUseId: "t1", name: "Bash", summary: "export GITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123", input: "{}" },
    { kind: "result", id: "3", at: T(3), toolUseId: "t1", text: "x".repeat(5000), isError: false },
    { kind: "assistant", id: "4", at: T(4), text: "배포 끝" },
  ];

  it("기록 → 모델 글: 비밀값은 가리고 긴 도구 출력은 자르고, 끝에서부터 상한까지", () => {
    const d = transcriptDigest(items);
    expect(d).not.toContain(FAKE);
    expect(d).not.toContain("ghp_abc");
    expect(d).toContain("[가림]");
    expect(d.length).toBeLessThan(1000);
    expect(d.split("\n").at(-1)).toBe("[Claude] 배포 끝");
    const many = Array.from({ length: 200 }, (_, i): TranscriptItem => ({ kind: "assistant", id: String(i), at: T(1), text: `${i} ${"가".repeat(500)}` }));
    const big = transcriptDigest(many);
    expect(big.length).toBeLessThanOrEqual(SUMMARY_MAX_CHARS);
    expect(big.split("\n").at(-1)).toMatch(/^\[Claude\] 199 /);
  });

  it("같은 세션 요청이 겹치면 모델은 한 번, 결과는 GET 으로 다시. 감사 로그엔 글자 수만", async () => {
    seq = 0;
    const r = await relay(ALL_CAPS);
    ev(r, T(1), { hook: "SessionStart" });
    await sleep();
    let calls = 0;
    let release!: () => void;
    const gate = new Promise<void>((res) => (release = res));
    const prompts: string[] = [];
    const s = new CcSummarizer({
      repo,
      cc,
      ask: async (_sys, prompt) => {
        calls++;
        prompts.push(prompt);
        await gate;
        return "- 배포 중\n- 끝남";
      },
    });
    const app = routes(s);
    // 아직 한 번도 안 만들었으면 200 + summary: null(오류 아님)
    const none = await app.request(`/cc/sessions/mbp/${SID}/summary`);
    expect(none.status).toBe(200);
    expect(await none.json()).toEqual({ summary: null });
    const a = app.request(`/cc/sessions/mbp/${SID}/summary`, { method: "POST" });
    const q = (await r.next((m) => m.t === "transcript")) as Extract<CoreToRelay, { t: "transcript" }>;
    expect(q.limit).toBe(120);
    const b = app.request(`/cc/sessions/mbp/${SID}/summary`, { method: "POST" });
    r.send({ t: "transcript.result", cmdId: q.cmdId, ok: true, page: { items, start: 0, end: 100 } });
    await sleep();
    release();
    const [ra, rb] = await Promise.all([a, b]);
    const ja = (await ra.json()) as { summary: string; at: string };
    expect(ja.summary).toBe("- 배포 중\n- 끝남");
    expect(await rb.json()).toEqual(ja);
    expect(calls).toBe(1);
    expect(r.got.filter((m) => m.t === "transcript")).toHaveLength(1);
    expect(prompts[0]).not.toContain(FAKE);
    expect(await (await app.request(`/cc/sessions/mbp/${SID}/summary`)).json()).toEqual({ summary: ja });
    const audit = repo.listAudit().filter((x) => x.action.startsWith("cc.summary."));
    expect(audit.map((x) => x.action).sort()).toEqual(["cc.summary.done", "cc.summary.joined", "cc.summary.requested"]);
    expect(JSON.stringify(audit)).not.toMatch(/배포|oat01/);
  });

  it("모르는 세션 404, 토큰 없으면 409, 모델 실패 502(감사 로그)", async () => {
    const none = routes(new CcSummarizer({ repo, cc, ask: null }));
    expect((await none.request(`/cc/sessions/mbp/${SID}/summary`, { method: "POST" })).status).toBe(404);
    // GET 은 요약기가 없거나 모르는 세션이어도 "아직 없음"(200 + null)
    expect(await (await routes().request(`/cc/sessions/mbp/${SID}/summary`)).json()).toEqual({ summary: null });
    seq = 0;
    const r = await relay(ALL_CAPS);
    ev(r, T(1), { hook: "SessionStart" });
    await sleep();
    expect((await none.request(`/cc/sessions/mbp/${SID}/summary`, { method: "POST" })).status).toBe(409);
    const boom = routes(new CcSummarizer({ repo, cc, ask: async () => Promise.reject(new Error("rate")) }));
    const p = boom.request(`/cc/sessions/mbp/${SID}/summary`, { method: "POST" });
    const q = (await r.next((m) => m.t === "transcript")) as Extract<CoreToRelay, { t: "transcript" }>;
    r.send({ t: "transcript.result", cmdId: q.cmdId, ok: true, page: { items, start: 0, end: 1 } });
    expect((await p).status).toBe(502);
    expect(repo.listAudit()[0]).toMatchObject({ action: "cc.summary.failed" });
  });
});

describe("계약 4 상태 문서", () => {
  it("relay 가 status.doc 을 알면 세션 폴더(core 가 아는 cwd)로 묻고, 있으면 {doc}, 없으면 200 {doc:null}, 못 읽으면 409, 모르는 세션 404", async () => {
    seq = 0;
    const r = await relay(ALL_CAPS);
    ev(r, T(1), { hook: "SessionStart" });
    await sleep();
    const app = routes();
    const p = app.request(`/cc/sessions/mbp/${SID}/status-doc`);
    const q = (await r.next((m) => m.t === "status.doc")) as Extract<CoreToRelay, { t: "status.doc" }>;
    expect(q.cwd).toBe("/p/momo");
    const doc = { path: "/p/momo/CURRENT.md", text: "# 지금", mtime: T(9) };
    r.send({ t: "status.doc.result", cmdId: q.cmdId, ok: true, doc });
    const r1 = await p;
    expect(r1.status).toBe(200);
    // summary(G8): 「## 요약」 칸이 없고 haiku 쪽도 없으면 null
    expect(await r1.json()).toEqual({ doc, summary: null });
    // 없음: relay 의 notFound → 200 + doc: null
    const p2 = app.request(`/cc/sessions/mbp/${SID}/status-doc`);
    const q2 = (await r.next((m) => m.t === "status.doc" && m.cmdId !== q.cmdId)) as Extract<CoreToRelay, { t: "status.doc" }>;
    r.send({ t: "status.doc.result", cmdId: q2.cmdId, ok: false, notFound: true });
    const r2 = await p2;
    expect(r2.status).toBe(200);
    expect(await r2.json()).toEqual({ doc: null, summary: null });
    // 진짜 실패(폴더 밖 링크 등): 409 와 까닭 그대로
    const p3 = app.request(`/cc/sessions/mbp/${SID}/status-doc`);
    const q3 = (await r.next((m) => m.t === "status.doc" && m.cmdId !== q.cmdId && m.cmdId !== q2.cmdId)) as Extract<CoreToRelay, { t: "status.doc" }>;
    r.send({ t: "status.doc.result", cmdId: q3.cmdId, ok: false, error: "CURRENT.md 가 세션 폴더 밖을 가리켜서 읽지 않았습니다" });
    const r3 = await p3;
    expect(r3.status).toBe(409);
    expect(((await r3.json()) as { message: string }).message).toContain("폴더 밖");
    expect((await app.request("/cc/sessions/mbp/모름/status-doc")).status).toBe(404);
  });

  it("옛 relay(caps 에 status.doc 없음)에는 묻지 않고 409 와 까닭", async () => {
    seq = 0;
    const r = await relay(["prompt.files"]);
    ev(r, T(1), { hook: "SessionStart" });
    await sleep();
    const res = await routes().request(`/cc/sessions/mbp/${SID}/status-doc`);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { message: string }).message).toContain("옛 버전");
    expect(r.got.some((m) => m.t === "status.doc")).toBe(false);
  });
});

describe("계약 5 목록에서 지우기", () => {
  it("끝난 세션만(그 밖 409), 숨기면 목록에서 빠지고 다시 살아나면 보인다. 감사 로그", async () => {
    // 끝난 세션은 최근(24시간) 것만 목록에 보이는데, 기준이 실제 시각(Date.now)이다 — 실제 날짜와 상관없이 시험 시각(T, 10-21) 바로 뒤로 고정
    vi.useFakeTimers({ now: Date.parse(T(10)), toFake: ["Date"] });
    onTestFinished(() => void vi.useRealTimers());
    seq = 0;
    const r = await relay(ALL_CAPS);
    ev(r, T(1), { hook: "SessionStart" });
    await sleep();
    const app = routes();
    const hide = () => app.request(`/cc/sessions/mbp/${SID}/hide`, { method: "POST" });
    expect((await hide()).status).toBe(409);
    expect((await app.request("/cc/sessions/mbp/없음/hide", { method: "POST" })).status).toBe(404);
    ev(r, T(2), { hook: "SessionEnd" });
    await sleep();
    expect(cc.sessions().some((s) => s.sessionId === SID)).toBe(true);
    expect((await hide()).status).toBe(200);
    expect(cc.sessions().some((s) => s.sessionId === SID)).toBe(false);
    expect(((await (await app.request("/cc/sessions")).json()) as { sessions: unknown[] }).sessions).toHaveLength(0);
    expect((await hide()).status).toBe(409);
    expect(repo.listAudit().find((a) => a.action === "cc.session.hidden")).toMatchObject({ actor: "me", target: `mbp/${SID}` });
    expect(repo.listAudit().filter((a) => a.action === "cc.session.hide_failed")).toHaveLength(3);
    expect(repo.eventsAfter(0).at(-1)).toMatchObject({ type: "cc.session_updated", data: { hidden: true } });
    // 끝난 채로 다시 저장돼도 숨김 그대로, resume(SessionStart)으로 살아나면 다시 보인다
    ev(r, T(3), { hook: "SessionEnd" });
    await sleep();
    expect(cc.sessions().some((s) => s.sessionId === SID)).toBe(false);
    ev(r, T(4), { hook: "SessionStart", source: "resume" });
    await sleep();
    expect(cc.sessions().some((s) => s.sessionId === SID)).toBe(true);
  });
});

describe("계약 6 아무 파일 첨부 — 옛/새 relay 섞임", () => {
  const b64 = (s: string) => Buffer.from(s).toString("base64");
  const md = { mime: "text/markdown", name: "메모.md", data: b64("# 메모 비밀내용") };
  const pdfFile = { mime: "application/pdf", name: "설계서.pdf", data: b64("%PDF-1.7 내용") };
  const pdfByName = { mime: "", name: "이름만.pdf", data: b64("%PDF-1.4 x") };
  const setup = async (caps?: string[]) => {
    const r = await relay(caps);
    r.send({ t: "herdr", at: T(1), pane: { pane: "w1:p9", tabId: null, sessionId: "s9", status: "idle", cwd: "/p", title: "시험" } });
    await sleep();
    return { r, post: (files: unknown[]) => routes().request("/cc/sessions/mbp/s9/prompt", { method: "POST", body: JSON.stringify({ text: "봐 줘", files }) }) };
  };
  const answer = async (r: Awaited<ReturnType<typeof relay>>, n: number) => {
    const ps = () => r.got.filter((m) => m.t === "prompt") as Extract<CoreToRelay, { t: "prompt" }>[];
    while (ps().length < n) await sleep(5);
    const p = ps()[n - 1]!;
    r.send({ t: "prompt.result", cmdId: p.cmdId, ok: true });
    return p;
  };

  it("옛 relay(caps 없음): PDF·.md 모두 보내지 않고 409 '옛 버전'", async () => {
    const { r, post } = await setup();
    for (const f of [md, pdfFile]) {
      const res = await post([f]);
      expect(res.status).toBe(409);
      expect(((await res.json()) as { message: string }).message).toContain("옛 버전");
    }
    expect(r.got.some((m) => m.t === "prompt")).toBe(false);
  });

  it("PDF 만 아는 relay(prompt.files): PDF 는 보내고(이름으로만 PDF 면 mime 을 맞춰), .md 는 보내지 않고 409", async () => {
    const { r, post } = await setup(["prompt.files"]);
    const res = await post([md]);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { message: string }).message).toMatch(/옛 버전.*메모\.md/);
    expect(r.got.some((m) => m.t === "prompt")).toBe(false);
    const sending = post([pdfFile, pdfByName]);
    const p = await answer(r, 1);
    expect(p.files!.map((f) => f.mime)).toEqual(["application/pdf", "application/pdf"]);
    expect((await sending).status).toBe(200);
  });

  it("새 relay(prompt.anyfile): 아무 파일이나 원래 mime 그대로. PDF 라는데 내용이 아니면 400. 감사 로그엔 이름·형식·크기만", async () => {
    const { r, post } = await setup(ALL_CAPS);
    const fake = await post([{ mime: "", name: "가짜.pdf", data: b64("not pdf") }]);
    expect(fake.status).toBe(400);
    const sending = post([md, { mime: "", name: "data.zip", data: b64("PK") }, pdfFile]);
    const p = await answer(r, 1);
    expect(p.files!.map((f) => [f.name, f.mime])).toEqual([
      ["메모.md", "text/markdown"],
      ["data.zip", ""],
      ["설계서.pdf", "application/pdf"],
    ]);
    expect((await sending).status).toBe(200);
    const a = repo.listAudit().find((x) => x.action === "cc.prompt.sent")!;
    expect(a.detail).toMatchObject({ files: [{ name: "메모.md", mime: "text/markdown", size: 21 }, { name: "data.zip", size: 2 }, { name: "설계서.pdf", mime: "application/pdf" }] });
    expect(JSON.stringify(a)).not.toContain("비밀내용");
    expect(JSON.stringify(a)).not.toContain(md.data);
  });
});

describe("계약 8 새로고침", () => {
  it("relay 마다 refresh 명령, 옛 relay 는 까닭과 함께 실패로", async () => {
    const r = await relay(ALL_CAPS);
    const app = routes();
    const p = app.request("/cc/refresh", { method: "POST" });
    const q = (await r.next((m) => m.t === "refresh")) as Extract<CoreToRelay, { t: "refresh" }>;
    r.send({ t: "prompt.result", cmdId: q.cmdId, ok: true });
    expect(await (await p).json()).toEqual({ ok: true, hosts: [{ host: "mbp", ok: true }] });
    expect((await app.request("/cc/refresh", { method: "POST", body: JSON.stringify({ host: "BAD!" }) })).status).toBe(400);
  });

  it("옛 relay·끊긴 호스트", async () => {
    repo.createHost("other", hashToken("o".repeat(43)));
    const r = await relay(["prompt.files"]);
    const res = (await (await routes().request("/cc/refresh", { method: "POST" })).json()) as { ok: boolean; hosts: { host: string; ok: boolean; error?: string }[] };
    expect(res.ok).toBe(false);
    expect(res.hosts.find((h) => h.host === "mbp")).toMatchObject({ ok: false, error: expect.stringContaining("옛 버전") });
    expect(res.hosts.find((h) => h.host === "other")).toMatchObject({ ok: false, error: expect.stringContaining("연결되어 있지 않습니다") });
    expect(r.got.some((m) => m.t === "refresh")).toBe(false);
  });
});

describe("계약 9 CSP", () => {
  it("정적 응답(파일·SPA 대체·없는 파일)에 CSP·nosniff·no-referrer·frame DENY, API 응답엔 안 붙인다", async () => {
    const dist = mkdtempSync(path.join(tmpdir(), "otto-dist-"));
    mkdirSync(path.join(dist, "assets"));
    writeFileSync(path.join(dist, "index.html"), "<!doctype html><title>OTTO</title>");
    writeFileSync(path.join(dist, "assets/app-abcdef12.js"), "1");
    const web = createWebApp({
      guard: async (_c, next) => next(),
      webDistDir: dist,
      status: () => ({}),
    });
    for (const p of ["/", "/assets/app-abcdef12.js", "/cc/sessions/x"]) {
      const res = await web.request(p);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-security-policy")).toBe(CONTENT_SECURITY_POLICY);
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(res.headers.get("referrer-policy")).toBe("no-referrer");
      expect(res.headers.get("x-frame-options")).toBe("DENY");
    }
    expect(CONTENT_SECURITY_POLICY).toMatch(/style-src 'self'(;|$)/);
    // <style> 요소만 inline 허용(xterm, 2026-10-21 메인 세션 결정), 속성 style 은 style-src 'self' 로 막힘(style-src-attr 따로 없음)
    expect(CONTENT_SECURITY_POLICY).toContain("style-src-elem 'self' 'unsafe-inline'");
    expect(CONTENT_SECURITY_POLICY).not.toContain("style-src-attr");
    expect(CONTENT_SECURITY_POLICY.split("; ").filter((d) => d.includes("unsafe-inline"))).toEqual(["style-src-elem 'self' 'unsafe-inline'"]);
    expect(CONTENT_SECURITY_POLICY).toContain("img-src 'self' data: blob:");
    // 틀은 자기 출처 + 유튜브 재생 틀 하나만(11-10), 다른 사이트가 OTTO를 틀에 넣는 것은 그대로 막음
    expect(CONTENT_SECURITY_POLICY.split("; ").find((d) => d.startsWith("frame-src"))).toBe("frame-src 'self' https://www.youtube-nocookie.com");
    expect(CONTENT_SECURITY_POLICY).toContain("frame-ancestors 'none'");
    // 파일 탭 열쇠 보기(machine 출처, O-24)는 틀·연결에만 더한다
    const withView = contentSecurityPolicy(["https://otto-api.example"]).split("; ");
    expect(withView.find((d) => d.startsWith("frame-src"))).toBe("frame-src 'self' https://www.youtube-nocookie.com https://otto-api.example");
    expect(withView.find((d) => d.startsWith("connect-src"))).toBe("connect-src 'self' https://otto-api.example");
    expect(withView.filter((d) => d.includes("otto-api")).length).toBe(2);
    expect((await web.request("/api/status")).headers.get("content-security-policy")).toBeNull();
  });
});
