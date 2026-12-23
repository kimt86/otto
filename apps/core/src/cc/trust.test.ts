// 새 세션 신뢰 질문 카드(2026-10-26, research/2026-10-26-신뢰카드/계획.md R1~R8) — core 쪽.
// relay 는 실제 WebSocket 으로 붙는 가짜(받은 메시지를 모아 두고 답을 보낸다). relay 쪽(화면·키·탭)은 apps/relay/src/new-session.test.ts.
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CcPolicyFile } from "@otto/connector-claude-code";
import { CAP_TRUST, RELAY_CAPS, type CoreToRelay, type RelayToCore, type TrustAsk } from "@otto/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApprovalService } from "../approvals/service.ts";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { PolicyFile } from "../policy/policy.ts";
import { PushService } from "../push/service.ts";
import { MemorySecrets } from "../memory-secrets.ts";
import { ccRoutes } from "../api/cc.ts";
import { hashToken, RelayHub } from "./hub.ts";
import { ACTION_TRUST, CcService, trustTitle, type TrustPayload } from "./service.ts";
import { createClaudeCodeServer } from "./tools.ts";

const TOKEN = "t".repeat(43);
let repo: Repo;
let bus: EventBus;
let hub: RelayHub;
let approvals: ApprovalService;
let cc: CcService;
let port: number;
let policyFile: string;
const open: WebSocket[] = [];

beforeEach(async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "momo-trust-"));
  policyFile = path.join(dir, "policy.yaml");
  // R5: policy auto_approve 에 넣어도 자동 수락되지 않아야 한다
  writeFileSync(policyFile, `auto_approve: [${ACTION_TRUST}]\n`);
  writeFileSync(path.join(dir, "cc.yaml"), "auto_allow:\n  tools: [Read]\n");
  repo = new Repo(openDb(":memory:"));
  bus = new EventBus(repo);
  hub = new RelayHub(repo, () => {});
  approvals = new ApprovalService({ repo, bus, policy: new PolicyFile(policyFile) });
  cc = new CcService({ repo, bus, hub, approvals, policy: new CcPolicyFile(path.join(dir, "cc.yaml")) });
  repo.createHost("mbp", hashToken(TOKEN));
  port = await hub.listen(0);
});

afterEach(() => {
  for (const ws of open.splice(0)) ws.close();
  hub.close();
});

/** 가짜 relay: 받은 메시지를 모아 두고, 오간 relay→core 메시지도 기록한다(R1 화면 원문 확인) */
async function relay(caps: string[] | undefined = [...RELAY_CAPS]) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`);
  open.push(ws);
  const got: CoreToRelay[] = [];
  const sent: string[] = [];
  const waiters: { pred: (m: CoreToRelay) => boolean; resolve: (m: CoreToRelay) => void }[] = [];
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(String(e.data)) as CoreToRelay;
    got.push(m);
    for (const w of waiters.splice(0)) (w.pred(m) ? w.resolve(m) : waiters.push(w));
  });
  await new Promise((r) => ws.addEventListener("open", r));
  const send = (m: RelayToCore) => {
    const text = JSON.stringify(m);
    sent.push(text);
    ws.send(text);
  };
  const next = (pred: (m: CoreToRelay) => boolean) =>
    new Promise<CoreToRelay>((resolve) => {
      const hit = got.find(pred);
      if (hit) resolve(hit);
      else waiters.push({ pred, resolve });
    });
  send({ t: "hello", protocol: 1, host: "mbp", token: TOKEN, version: "0.1.0", epoch: "epoch-aaaa", ...(caps ? { caps } : {}) });
  await next((m) => m.t === "welcome");
  return { ws, got, sent, send, next };
}

const sleep = (ms = 40) => new Promise((r) => setTimeout(r, ms));
const spot = (over: Partial<TrustAsk["spots"][number]> = {}): TrustAsk["spots"][number] => ({
  dir: "/Users/a/Projects/new",
  settings: [],
  hooks: [],
  mcpServers: null,
  unreadable: [],
  commands: 0,
  agents: 0,
  skills: 0,
  claudeMd: null,
  ...over,
});
const ask = (over: Partial<TrustAsk> = {}): TrustAsk => ({
  id: "trust-aaaa-1111",
  cwd: "/Users/a/Projects/new",
  pane: "w1:p20",
  expiresAt: new Date(Date.now() + 600_000).toISOString(),
  spots: [spot()],
  ...over,
});
const actions = () => repo.listAudit(200).map((a) => a.action);

/** 새 세션을 띄우고 relay 가 신뢰 질문 대기로 답하게 한다 → 카드 */
async function startWithTrust(r: Awaited<ReturnType<typeof relay>>, t: TrustAsk = ask(), o: { prompt?: string; name?: string } = { prompt: "첫 일" }) {
  const seen = new Set(r.got.filter((x) => x.t === "session.start"));
  const starting = cc.startSession("mbp", "/Users/a/Projects/new", o, "me", 200);
  const m = (await r.next((x) => x.t === "session.start" && !seen.has(x))) as { cmdId: string };
  r.send({ t: "session.start.result", cmdId: m.cmdId, ok: false, error: "처음 여는 폴더라 신뢰 질문", pane: t.pane, trust: t });
  const res = await starting;
  if (!res.ok || !res.trust) throw new Error(`신뢰 카드가 아님: ${JSON.stringify(res)}`);
  return { res, card: repo.getApproval(res.trust.approvalId)! };
}

describe("신뢰 질문 카드(R1~R8 core 쪽)", () => {
  it("R1 신뢰 질문 대기 → 카드: 제목·경로·호스트·살펴본 것(hooks·MCP 는 경고), 감사 로그 cc.trust.asked", async () => {
    const r = await relay();
    const t = ask({ spots: [spot({ settings: [{ name: "settings.json", bytes: 120 }], hooks: ["settings.json"], mcpServers: 2, commands: 1, claudeMd: 7 })] });
    const { res, card } = await startWithTrust(r, t);
    expect(res).toMatchObject({ ok: true, pane: "w1:p20", sessionId: null, note: expect.stringContaining("신뢰 카드") });
    expect(card).toMatchObject({ source: "cc", action: ACTION_TRUST, status: "pending", threadId: null });
    expect(card.summary).toBe("Claude Code 폴더 신뢰 · mbp: /Users/a/Projects/new");
    expect(card.detail).toContain(trustTitle());
    expect(card.detail).toContain("폴더: /Users/a/Projects/new");
    expect(card.detail).toContain("호스트: mbp");
    expect(card.detail).toContain("⚠ hooks 있음 (.claude/settings.json)");
    expect(card.detail).toContain("⚠ MCP 서버 2개 (.mcp.json)");
    const p = card.payload as TrustPayload;
    expect(p).toMatchObject({ host: "mbp", trustId: t.id, cwd: t.cwd, pane: "w1:p20", risky: true, requestedBy: "me", hasPrompt: true });
    // 만료는 relay 가 정한 시각(10분)
    expect(Math.abs(Date.parse(card.expiresAt) - Date.parse(t.expiresAt))).toBeLessThan(2000);
    expect(actions()).toContain("cc.trust.asked");
    expect(actions()).not.toContain("cc.session.start_failed");
    // relay→core 메시지에 화면 원문·파일 본문 칸이 없다(살펴본 것은 개수·크기만)
    const wire = r.sent.join("\n");
    expect(wire).not.toMatch(/Quick safety check|Accessing workspace|I trust this folder/);
  });

  it("R2 수락: session.trust(accept) 하나 → relay 가 accepted 면 세션이 뜨고 감사 로그 cc.trust.accepted·cc.session.started", async () => {
    const r = await relay();
    const { card } = await startWithTrust(r);
    const approving = approvals.approve(card.id);
    const m = (await r.next((x) => x.t === "session.trust")) as Extract<CoreToRelay, { t: "session.trust" }>;
    expect(m).toMatchObject({ trustId: "trust-aaaa-1111", accept: true });
    r.send({ t: "session.trust.result", cmdId: m.cmdId, ok: true, outcome: "accepted", pane: "w1:p20" });
    await sleep();
    r.send({ t: "herdr", at: new Date().toISOString(), pane: { pane: "w1:p20", tabId: "w1:t20", sessionId: "s20", status: "idle", cwd: "/Users/a/Projects/new", title: "" } });
    const done = await approving;
    expect(done).toMatchObject({ status: "approved", execStatus: "succeeded", execResult: { text: expect.stringContaining("s20") } });
    expect(r.got.filter((x) => x.t === "session.trust")).toHaveLength(1);
    expect(actions()).toEqual(expect.arrayContaining(["cc.trust.accepted", "cc.session.started"]));
    expect(repo.listAudit(200).find((a) => a.action === "cc.trust.accepted")).toMatchObject({ actor: "me", target: "mbp/w1:p20", detail: expect.objectContaining({ key: "down+enter" }) });
    // 세션은 herdr 안 세션(보낼 수 있음)
    expect(repo.getCcSession("mbp", "s20")).toMatchObject({ viaHerdr: true, pane: "w1:p20" });
  });

  it("R3 거절: session.trust(accept=false), 카드 거절, 감사 로그 cc.trust.declined", async () => {
    const r = await relay();
    const { card } = await startWithTrust(r);
    expect(approvals.deny(card.id)).toMatchObject({ status: "denied" });
    const m = (await r.next((x) => x.t === "session.trust")) as Extract<CoreToRelay, { t: "session.trust" }>;
    expect(m).toMatchObject({ accept: false });
    r.send({ t: "session.trust.result", cmdId: m.cmdId, ok: true, outcome: "declined", pane: "w1:p20" });
    await sleep();
    expect(repo.listAudit(200).find((a) => a.action === "cc.trust.declined")).toMatchObject({ actor: "me", detail: expect.objectContaining({ tabClosed: true }) });
  });

  it("R3 만료: 시간이 다 되면 카드는 만료, relay 에 거절(키 없이 닫기)을 보내고 감사 로그 cc.trust.expired", async () => {
    const r = await relay();
    const { card } = await startWithTrust(r, ask({ expiresAt: new Date(Date.now() + 300).toISOString() }));
    // ttl 은 최소 10초 — 시험에서는 만료 처리를 직접 부른다(카드 만료 시각을 지난 것으로)
    repo.db.prepare("UPDATE approvals SET expires_at = ? WHERE id = ?").run(new Date(Date.now() - 1000).toISOString(), card.id);
    (cc as unknown as { expireTrust(id: string): void }).expireTrust(card.id);
    const m = (await r.next((x) => x.t === "session.trust")) as Extract<CoreToRelay, { t: "session.trust" }>;
    expect(m).toMatchObject({ accept: false });
    r.send({ t: "session.trust.result", cmdId: m.cmdId, ok: true, outcome: "declined", pane: "w1:p20" });
    await sleep();
    expect(repo.getApproval(card.id)).toMatchObject({ status: "expired" });
    expect(repo.listAudit(200).find((a) => a.action === "cc.trust.expired")).toMatchObject({ actor: "timeout", detail: expect.objectContaining({ tabClosed: true }) });
    // 만료 처리는 한 번만(타이머·주기 정리가 겹쳐도)
    const n = r.got.filter((x) => x.t === "session.trust").length;
    (cc as unknown as { expireTrust(id: string): void }).expireTrust(card.id);
    await sleep();
    expect(r.got.filter((x) => x.t === "session.trust").length).toBe(n);
  });

  it("R4 화면이 바뀜: relay 가 mismatch → 카드 실행 실패, 감사 로그 cc.trust.mismatch", async () => {
    const r = await relay();
    const { card } = await startWithTrust(r);
    const approving = approvals.approve(card.id);
    const m = (await r.next((x) => x.t === "session.trust")) as Extract<CoreToRelay, { t: "session.trust" }>;
    r.send({ t: "session.trust.result", cmdId: m.cmdId, ok: false, outcome: "mismatch", pane: "w1:p20" });
    expect(await approving).toMatchObject({ execStatus: "failed", execResult: { text: expect.stringContaining("아무 키도 누르지 않았습니다") } });
    expect(actions()).toContain("cc.trust.mismatch");
    expect(actions()).not.toContain("cc.trust.accepted");
  });

  it("R5 자동 승인 불가: policy auto_approve 에 넣어도 대기, 설정 목록에 없음, OTTO 도구에 답하는 길 없음, propose 로 올릴 수 없음", async () => {
    const r = await relay();
    const { card } = await startWithTrust(r);
    expect(card.status).toBe("pending");
    expect(r.got.some((x) => x.t === "session.trust")).toBe(false);
    expect(approvals.listActions().some((a) => a.id === ACTION_TRUST)).toBe(false);
    expect(approvals.policyStatus().unknownAutoApprove).toContain(ACTION_TRUST);
    await expect(approvals.propose({ source: "agent", threadId: null, action: ACTION_TRUST, summary: "x", detail: "x", payload: {} })).rejects.toThrow(/이 경로로 올릴 수 없는 행동/);
    // OTTO 도구(cc_*): 승인·거절·신뢰에 답하는 도구가 없다
    const server = createClaudeCodeServer(cc, "thread-1");
    const names = Object.keys((server.instance as unknown as { _registeredTools: Record<string, unknown> })._registeredTools);
    expect(names.length).toBeGreaterThan(0);
    for (const n of names) expect(n).not.toMatch(/approv|deny|trust|decide|answer/i);
    // 승인·거절을 부르는 곳은 웹 API(api/approvals.ts) 하나뿐(g2 의 approve 는 연결 번호)
    const callers: string[] = [];
    const walk = (d: string) => {
      for (const f of readdirSync(d)) {
        const p = path.join(d, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.ts$/.test(f) && !/\.test\.ts$/.test(f) && /approvals\.(approve|deny)\(/.test(readFileSync(p, "utf8"))) callers.push(path.relative(path.join(import.meta.dirname, ".."), p));
      }
    };
    walk(path.join(import.meta.dirname, ".."));
    expect(callers).toEqual(["api/approvals.ts"]);
  });

  it("R6 감사 로그 다섯 가지 이름: asked·accepted·declined·expired·mismatch", async () => {
    const r = await relay();
    // asked + accepted
    const a1 = await startWithTrust(r, ask({ id: "trust-aaaa-0001" }));
    const p1 = approvals.approve(a1.card.id);
    const m1 = (await r.next((x) => x.t === "session.trust" && x.trustId === "trust-aaaa-0001")) as { cmdId: string };
    r.send({ t: "session.trust.result", cmdId: m1.cmdId, ok: true, outcome: "accepted", pane: "w1:p20" });
    await sleep();
    r.send({ t: "herdr", at: new Date().toISOString(), pane: { pane: "w1:p20", tabId: "w1:t20", sessionId: "s21", status: "idle", cwd: "/Users/a/Projects/new", title: "" } });
    await p1;
    // declined
    const a2 = await startWithTrust(r, ask({ id: "trust-aaaa-0002" }));
    approvals.deny(a2.card.id);
    const m2 = (await r.next((x) => x.t === "session.trust" && x.trustId === "trust-aaaa-0002")) as { cmdId: string };
    r.send({ t: "session.trust.result", cmdId: m2.cmdId, ok: true, outcome: "declined" });
    // mismatch
    const a3 = await startWithTrust(r, ask({ id: "trust-aaaa-0003" }));
    const p3 = approvals.approve(a3.card.id);
    const m3 = (await r.next((x) => x.t === "session.trust" && x.trustId === "trust-aaaa-0003")) as { cmdId: string };
    r.send({ t: "session.trust.result", cmdId: m3.cmdId, ok: false, outcome: "mismatch" });
    await p3;
    // expired
    const a4 = await startWithTrust(r, ask({ id: "trust-aaaa-0004" }));
    repo.db.prepare("UPDATE approvals SET expires_at = ? WHERE id = ?").run(new Date(Date.now() - 1000).toISOString(), a4.card.id);
    (cc as unknown as { expireTrust(id: string): void }).expireTrust(a4.card.id);
    const m4 = (await r.next((x) => x.t === "session.trust" && x.trustId === "trust-aaaa-0004")) as { cmdId: string };
    r.send({ t: "session.trust.result", cmdId: m4.cmdId, ok: true, outcome: "declined" });
    await sleep(80);
    const got = new Set(actions().filter((a) => a.startsWith("cc.trust.")));
    expect([...got].sort()).toEqual(["cc.trust.accepted", "cc.trust.asked", "cc.trust.declined", "cc.trust.expired", "cc.trust.mismatch"]);
  });

  it("R7 옛 relay(cap 없음): 신뢰 실패는 예전처럼 실패로, 카드 없음. 옛 relay 에 session.trust 를 보내지 않는다", async () => {
    const r = await relay(["prompt.files", "status.doc"]);
    const starting = cc.startSession("mbp", "/tmp/x", {}, "me", 100);
    const m = (await r.next((x) => x.t === "session.start")) as { cmdId: string };
    r.send({ t: "session.start.result", cmdId: m.cmdId, ok: false, error: "이 폴더는 아직 Claude Code 에서 신뢰하지 않았습니다" });
    expect(await starting).toMatchObject({ ok: false, error: expect.stringContaining("신뢰하지 않았습니다") });
    expect(repo.listApprovals({ status: "pending" })).toHaveLength(0);
    expect(await hub.answerTrust("mbp", "trust-aaaa-1111", true)).toMatchObject({ ok: false, error: expect.stringContaining("옛 버전") });
    expect(r.got.some((x) => x.t === "session.trust")).toBe(false);
    expect(hub.hasCap("mbp", CAP_TRUST)).toBe(false);
  });

  it("R7 옛 web + 새 core: 새 세션 API 는 200 에 ok·pane·sessionId(null)·note 를 그대로 주고 trust 는 덧붙인 칸", async () => {
    const r = await relay();
    const app = ccRoutes({ repo, bus, cc, hub });
    const res = app.request("/cc/hosts/mbp/sessions", { method: "POST", body: JSON.stringify({ cwd: "/Users/a/Projects/new" }), headers: { "content-type": "application/json" } });
    const m = (await r.next((x) => x.t === "session.start")) as { cmdId: string };
    r.send({ t: "session.start.result", cmdId: m.cmdId, ok: false, error: "신뢰 질문", pane: "w1:p20", trust: ask() });
    const out = await res;
    expect(out.status).toBe(200);
    const body = (await out.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ ok: true, pane: "w1:p20", sessionId: null, note: expect.any(String), trust: { approvalId: expect.any(String) } });
    // 옛 웹은 cc 카드를 「허용」·「거절」로 그린다: detail 이 사람이 읽는 글이다
    const card = repo.getApproval((body.trust as { approvalId: string }).approvalId)!;
    expect(card.detail.split("\n")[0]).toBe("호스트: mbp");
  });

  it("OTTO·팀장이 띄운 새 세션에 신뢰 질문이 뜨면: 카드는 사용자에게, 시킨 쪽에는 실패로", async () => {
    const r = await relay();
    const starting = cc.startSession("mbp", "/Users/a/Projects/new", { name: "x" }, "core", 100);
    const m = (await r.next((x) => x.t === "session.start")) as { cmdId: string };
    r.send({ t: "session.start.result", cmdId: m.cmdId, ok: false, error: "신뢰 질문", trust: ask() });
    const res = await starting;
    expect(res).toMatchObject({ ok: false, error: expect.stringContaining("사용자가 카드로 답합니다") });
    const card = repo.listApprovals({ status: "pending" })[0]!;
    expect(card).toMatchObject({ action: ACTION_TRUST });
    expect((card.payload as TrustPayload).requestedBy).toBe("core");
    expect(card.detail).toContain("시킨 쪽: OTTO");
  });

  it("relay 연결이 잠깐 끊겨도 신뢰 카드는 남는다(권한 카드는 닫힘). core 재시작(recover)에는 닫힌다", async () => {
    const r = await relay();
    const { card } = await startWithTrust(r);
    r.ws.close();
    await sleep(80);
    expect(repo.getApproval(card.id)).toMatchObject({ status: "pending" });
    cc.recover();
    expect(repo.getApproval(card.id)).toMatchObject({ status: "withdrawn" });
  });

  it("푸시: 신뢰 카드는 「Claude Code 신뢰 질문」으로 세션 목록의 그 카드를 연다", async () => {
    const r = await relay();
    const { card } = await startWithTrust(r);
    const push = new PushService({ repo, secrets: new MemorySecrets(), subject: "https://x" });
    const msg = push.messageFor({ id: 1, type: "approval.created", data: { approvalId: card.id, status: "pending" }, at: new Date().toISOString() } as never);
    expect(msg).toMatchObject({ title: "Claude Code 신뢰 질문", url: expect.stringMatching(/^\/#\/workshop\/sessions\?card=./) });
    expect(msg!.body).toContain("/Users/a/Projects/new");
  });
});
