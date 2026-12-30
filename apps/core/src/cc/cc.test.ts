// relay ↔ core 를 실제 WebSocket 으로 붙여 확인한다: 인증, 이벤트 중복 제거, 세션 상태, 권한 요청 흐름, 프롬프트 전송.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CcPolicyFile } from "@otto/connector-claude-code";
import { CAP_MODE, CAP_MODEL, CAP_REPO_ROOT, CAP_MODEL_LABEL, CAP_EFFORT, CAP_RESTART, type CoreToRelay, type RelayToCore } from "@otto/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApprovalService } from "../approvals/service.ts";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { PolicyFile } from "../policy/policy.ts";
import { hashToken, RelayHub } from "./hub.ts";
import { ACTION_PERMISSION, CcService, closeBlock, describeTool } from "./service.ts";
import { ShellService, type ShellEvent } from "./shell.ts";
import { ccRoutes } from "../api/cc.ts";
import { PushService } from "../push/service.ts";
import { MemorySecrets } from "../memory-secrets.ts";
import { Reporter } from "../notify/reporter.ts";
import { createClaudeCodeServer } from "./tools.ts";

const TOKEN = "t".repeat(43);
let repo: Repo;
let bus: EventBus;
let hub: RelayHub;
let approvals: ApprovalService;
let cc: CcService;
let port: number;
const open: WebSocket[] = [];
const stopFailures: string[] = [];
/** 설치해서 붙인 다른 기기로 칠 이름 */
const others = new Set<string>();

beforeEach(async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "momo-cc-"));
  writeFileSync(path.join(dir, "policy.yaml"), "auto_approve: []\n");
  writeFileSync(
    path.join(dir, "cc.yaml"),
    "auto_allow:\n  tools: [Read]\n  bash: [ls, pnpm test]\nalways_ask:\n  bash_patterns: ['\\bgit\\s+push\\b']\n",
  );
  repo = new Repo(openDb(":memory:"));
  bus = new EventBus(repo);
  hub = new RelayHub(repo, () => {});
  approvals = new ApprovalService({ repo, bus, policy: new PolicyFile(path.join(dir, "policy.yaml")) });
  stopFailures.length = 0;
  others.clear();
  cc = new CcService({ repo, bus, hub, approvals, policy: new CcPolicyFile(path.join(dir, "cc.yaml")), onStopFailure: (e) => stopFailures.push(e), otherMachine: (h) => others.has(h) });
  repo.createHost("mbp", hashToken(TOKEN));
  port = await hub.listen(0);
});

afterEach(() => {
  for (const ws of open.splice(0)) ws.close();
  hub.close();
});

/** 가짜 relay: 받은 메시지를 모아 두고, 조건에 맞는 메시지를 기다릴 수 있다 */
async function relay(opts: { token?: string; epoch?: string; caps?: string[] } = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`);
  open.push(ws);
  const got: CoreToRelay[] = [];
  const waiters: { pred: (m: CoreToRelay) => boolean; resolve: (m: CoreToRelay) => void }[] = [];
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(String(e.data)) as CoreToRelay;
    got.push(m);
    for (const w of waiters.splice(0)) (w.pred(m) ? w.resolve(m) : waiters.push(w));
  });
  // 끊김은 정한 시간(sleep)이 아니라 close 이벤트로 기다린다 — 부하가 크면 40ms 안에 안 올 때가 있었다(F1)
  const closing = new Promise<number>((resolve) =>
    ws.addEventListener("close", (e) => resolve(e.code)),
  );
  await new Promise((r) => ws.addEventListener("open", r));
  const send = (m: RelayToCore) => ws.send(JSON.stringify(m));
  const next = (pred: (m: CoreToRelay) => boolean) =>
    new Promise<CoreToRelay>((resolve) => {
      const hit = got.find(pred);
      if (hit) resolve(hit);
      else waiters.push({ pred, resolve });
    });
  send({ t: "hello", protocol: 1, host: "mbp", token: opts.token ?? TOKEN, version: "0.1.0", epoch: opts.epoch ?? "epoch-aaaa", ...(opts.caps ? { caps: opts.caps } : {}) });
  return { ws, got, send, next, whenClosed: () => closing };
}

const sleep = (ms = 40) => new Promise((r) => setTimeout(r, ms));
const T = (s: number) => new Date(Date.UTC(2026, 9, 18, 3, 0, s)).toISOString();
const deadline = () => new Date(Date.now() + 60_000).toISOString();

describe("토큰 사용량(relay tokens, 10-31)", () => {
  it("묶음을 저장한 뒤 tokens.ack, 같은 응답은 한 번만, 저장할 곳이 없으면 답하지 않음", async () => {
    const { TokenStore } = await import("./tokens.ts");
    const store = new TokenStore(repo);
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    // 저장할 곳 없음 → 답 없음
    r.send({ t: "tokens", batch: "b0", records: [] });
    await sleep(80);
    expect(r.got.some((m) => m.t === "tokens.ack")).toBe(false);
    hub.setTokenSink(store);
    const rec = { id: "msg_1", sessionId: "s1", project: "momo", model: "claude-opus-5-5", at: new Date().toISOString(), input: 1, cacheWrite: 10, cacheRead: 100, output: 5, sub: false };
    r.send({ t: "tokens", batch: "b1", records: [rec, { ...rec, output: 7 }] });
    expect(await r.next((m) => m.t === "tokens.ack")).toEqual({ t: "tokens.ack", batch: "b1" });
    r.send({ t: "tokens", batch: "b2", records: [rec] });
    await r.next((m) => m.t === "tokens.ack" && m.batch === "b2");
    const s = store.summary("today");
    expect(s.totals).toEqual({ input: 1, cacheWrite: 10, cacheRead: 100, output: 5, responses: 1 });
    expect(s.hosts.map((h) => h.host)).toEqual(["mbp"]);
  });
});

describe("relay 연결", () => {
  it("토큰이 틀리면 4001 로 끊고 감사 로그", async () => {
    const r = await relay({ token: "x".repeat(43) });
    expect(await r.whenClosed()).toBe(4001);
    expect(repo.listAudit()[0]).toMatchObject({ action: "relay.auth_failed", target: "mbp" });
    expect(hub.isConnected("mbp")).toBe(false);
  });

  it("세션 턴이 오류로 끝나면 오류 글을 넘긴다(계정 복구 카드 — S6)", async () => {
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    const ev = { sessionId: "s1", pane: "w1:p1", cwd: "/p/momo" };
    r.send({ t: "event", seq: 1, at: T(1), ev: { ...ev, hook: "StopFailure", error: "authentication_failed · Login expired" } });
    r.send({ t: "event", seq: 2, at: T(2), ev: { ...ev, hook: "StopFailure" } });
    await r.next((m) => m.t === "ack" && m.seq === 2);
    expect(stopFailures).toEqual(["authentication_failed · Login expired"]);
  });

  it("해제한 호스트는 붙지 못한다", async () => {
    repo.revokeHost("mbp");
    const r = await relay();
    expect(await r.whenClosed()).toBe(4001);
  });

  it("이벤트는 seq 로 중복을 버리고, 다시 붙으면 마지막 seq 를 알려 준다. epoch 가 바뀌면 처음부터", async () => {
    const r = await relay();
    expect(await r.next((m) => m.t === "welcome")).toEqual({ t: "welcome", lastSeq: 0, caps: ["hooks.subagent", "cc.tokens", "shell.bin", "agents", "acp", "cc.live_state", "term"], lang: "ko" });
    const ev = { hook: "UserPromptSubmit" as const, sessionId: "s1", pane: "w1:p1", cwd: "/p/momo", prompt: "테스트" };
    r.send({ t: "event", seq: 1, at: T(1), ev });
    r.send({ t: "event", seq: 2, at: T(2), ev: { ...ev, hook: "Stop", lastMessage: "통과" } });
    r.send({ t: "event", seq: 1, at: T(1), ev: { ...ev, prompt: "중복" } });
    await r.next((m) => m.t === "ack" && m.seq === 1 && r.got.filter((x) => x.t === "ack").length === 3);
    expect(repo.getCcSession("mbp", "s1")).toMatchObject({ state: "done", lastPrompt: "테스트", lastMessage: "통과" });

    r.ws.close();
    await sleep();
    const again = await relay();
    expect(await again.next((m) => m.t === "welcome")).toEqual({ t: "welcome", lastSeq: 2, caps: ["hooks.subagent", "cc.tokens", "shell.bin", "agents", "acp", "cc.live_state", "term"], lang: "ko" });
    again.ws.close();
    await sleep();
    const fresh = await relay({ epoch: "epoch-bbbb" });
    expect(await fresh.next((m) => m.t === "welcome")).toEqual({ t: "welcome", lastSeq: 0, caps: ["hooks.subagent", "cc.tokens", "shell.bin", "agents", "acp", "cc.live_state", "term"], lang: "ko" });
  });

  it("repoRoot(F2-4)는 hello caps cc.repoRoot 를 알린 relay 것만 세션에 싣는다 — 옛 relay 면 칸을 떼고 예전 그대로", async () => {
    const ev = { hook: "SessionStart" as const, sessionId: "s1", pane: "w1:p1", cwd: "/p/foo/apps/web", repoRoot: "/p/foo" };
    const old = await relay();
    await old.next((m) => m.t === "welcome");
    old.send({ t: "event", seq: 1, at: T(1), ev });
    await old.next((m) => m.t === "ack" && m.seq === 1);
    expect(repo.getCcSession("mbp", "s1")).toMatchObject({ cwd: "/p/foo/apps/web" });
    expect(repo.getCcSession("mbp", "s1")).not.toHaveProperty("repoRoot");
    old.ws.close();
    await sleep();
    const neu = await relay({ caps: [CAP_REPO_ROOT] });
    await neu.next((m) => m.t === "welcome");
    neu.send({ t: "event", seq: 2, at: T(2), ev: { ...ev, hook: "UserPromptSubmit", prompt: "x" } });
    await neu.next((m) => m.t === "ack" && m.seq === 2);
    expect(repo.getCcSession("mbp", "s1")).toMatchObject({ repoRoot: "/p/foo" });
    // herdr 소식(snapshot)도 같은 규칙 — 다른 폴더로 옮겼는데 저장소가 아니면 지운다
    neu.send({ t: "snapshot", at: T(3), available: true, panes: [{ pane: "w1:p1", tabId: "t1", sessionId: "s1", status: "idle", cwd: "/tmp/plain", title: "x" }] });
    await sleep();
    expect(repo.getCcSession("mbp", "s1")).toMatchObject({ cwd: "/tmp/plain" });
    expect(repo.getCcSession("mbp", "s1")).not.toHaveProperty("repoRoot");
  });

  it("같은 호스트가 새로 붙으면 이전 연결을 닫는다", async () => {
    const a = await relay();
    await a.next((m) => m.t === "welcome");
    const b = await relay();
    await b.next((m) => m.t === "welcome");
    expect(await a.whenClosed()).toBe(4003);
    expect(hub.isConnected("mbp")).toBe(true);
  });
});

describe("세션 상태", () => {
  it("herdr 목록으로 채우고, 목록에서 사라진 세션은 끝남으로", async () => {
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    const pane = (p: string, s: string) => ({ pane: p, tabId: "w1:t1", sessionId: s, status: "working" as const, cwd: "/p", title: `세션 ${s}` });
    r.send({ t: "snapshot", at: T(1), available: true, panes: [pane("w1:p1", "s1"), pane("w1:p2", "s2")] });
    await sleep();
    expect(cc.sessions().map((s) => [s.sessionId, s.state]).sort()).toEqual([["s1", "working"], ["s2", "working"]]);
    // herdr 를 못 읽은 스냅숏은 아무것도 끝내지 않는다
    r.send({ t: "snapshot", at: T(2), available: false, panes: [] });
    await sleep();
    expect(repo.getCcSession("mbp", "s2")!.state).toBe("working");
    // 같은 pane 에 새 세션(/clear) → 이전 세션은 끝남
    r.send({ t: "herdr", at: T(3), pane: { ...pane("w1:p2", "s3"), status: "idle" } });
    await sleep();
    expect(repo.getCcSession("mbp", "s2")!.state).toBe("ended");
    // 방금(30초 안) 소식이 온 세션은 스냅숏에 없어도 아직 끝내지 않는다(SessionStart hook 이 herdr 보다 빠를 때)
    r.send({ t: "snapshot", at: T(20), available: true, panes: [pane("w1:p2", "s3")] });
    await sleep();
    expect(repo.getCcSession("mbp", "s1")!.state).toBe("working");
    r.send({ t: "snapshot", at: T(40), available: true, panes: [pane("w1:p2", "s3")] });
    await sleep();
    expect(repo.getCcSession("mbp", "s1")!.state).toBe("ended");
    expect(repo.getCcSession("mbp", "s3")!.state).toBe("working");
  });
});

describe("세션 상태 — hook 과 herdr", () => {
  it("hook 이 알려 준 pane 주인은 herdr 가 늦게 보낸 다른 세션 ID 에 밀리지 않는다", async () => {
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    const pane = (s: string, status: "idle" | "done" = "done") => ({ pane: "w1:p1", tabId: "w1:t1", sessionId: s, status, cwd: "/p", title: "시험" });
    // 예전 세션 A(hook 없음)가 herdr 로 보이다가, 다시 시작해 새 세션 B 가 SessionStart hook 으로 들어온다
    r.send({ t: "herdr", at: T(1), pane: pane("A") });
    r.send({ t: "event", seq: 1, at: T(200), ev: { hook: "SessionStart", sessionId: "B", pane: "w1:p1", cwd: "/p", source: "startup" } });
    await sleep();
    expect(repo.getCcSession("mbp", "A")!.state).toBe("ended");
    expect(repo.getCcSession("mbp", "B")).toMatchObject({ state: "waiting_input", viaHerdr: true, hooked: true });
    // herdr 가 몇 초 동안 예전 ID(A)를 보냄 → 무시. B 는 그대로
    r.send({ t: "herdr", at: T(205), pane: pane("A", "idle") });
    r.send({ t: "snapshot", at: T(300), available: true, panes: [pane("A", "idle")] });
    await sleep();
    expect(repo.getCcSession("mbp", "A")!.state).toBe("ended");
    expect(repo.getCcSession("mbp", "B")!.state).toBe("waiting_input");
    // herdr 가 B 를 알게 됨: done 은 쓰지 않는다(막 시작한 세션)
    r.send({ t: "herdr", at: T(301), pane: pane("B") });
    await sleep();
    expect(repo.getCcSession("mbp", "B")!.state).toBe("waiting_input");
    // pane 에 Claude 가 아예 없으면 끝
    r.send({ t: "snapshot", at: T(400), available: true, panes: [] });
    await sleep();
    expect(repo.getCcSession("mbp", "B")!.state).toBe("ended");
  });

  it("백그라운드 세션(bgSession)은 칸을 잊고, 그 칸의 진짜 세션을 끝내지 않는다(2026-12-17 pocoling)", async () => {
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    r.send({ t: "event", seq: 1, at: T(1), ev: { hook: "UserPromptSubmit", sessionId: "P", pane: "w1:p1", cwd: "/p", prompt: "일" } });
    // 옛 relay 처럼 남의 칸을 실은 백그라운드 세션 → 그 칸의 P 가 끝남(고치기 전 모습)
    r.send({ t: "event", seq: 2, at: T(2), ev: { hook: "SessionStart", sessionId: "BG", pane: "w1:p1", cwd: "/q" } });
    await sleep();
    expect(repo.getCcSession("mbp", "P")!.state).toBe("ended");
    // 새 relay: 칸을 버리고 bgSession 을 붙인다 → core 는 BG 의 남은 칸을 지운다
    r.send({ t: "event", seq: 3, at: T(3), ev: { hook: "UserPromptSubmit", sessionId: "BG", pane: null, cwd: "/q", prompt: "뒤", bgSession: true } });
    await sleep();
    expect(repo.getCcSession("mbp", "BG")).toMatchObject({ pane: null, viaHerdr: false, state: "working" });
    // P 의 다음 차례로 살아나고, BG 의 다음 hook 도 P 를 끝내지 않는다
    r.send({ t: "event", seq: 4, at: T(4), ev: { hook: "Stop", sessionId: "P", pane: "w1:p1", cwd: "/p", lastMessage: "끝" } });
    r.send({ t: "event", seq: 5, at: T(5), ev: { hook: "Stop", sessionId: "BG", pane: null, cwd: "/q", lastMessage: "뒤 끝", bgSession: true } });
    await sleep();
    expect(repo.getCcSession("mbp", "P")!.state).toBe("done");
    expect(repo.getCcSession("mbp", "BG")!.state).toBe("done");
  });
});

describe("권한 요청", () => {
  const req = (reqId: string, command: string) =>
    ({
      t: "perm.request",
      reqId,
      at: new Date().toISOString(),
      sessionId: "s1",
      pane: "w1:p1",
      cwd: "/p/momo",
      permissionMode: "default",
      toolName: "Bash",
      toolInput: { command },
      deadline: deadline(),
    }) as const;

  it("자동 허용 명령은 카드 없이 바로 allow, 감사 로그에 남는다", async () => {
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    r.send(req("req-00000001", "pnpm test"));
    expect(await r.next((m) => m.t === "perm.decision")).toEqual({ t: "perm.decision", reqId: "req-00000001", behavior: "allow" });
    expect(repo.countPending()).toBe(0);
    expect(repo.listAudit().map((e) => e.action)).toContain("cc.permission.auto_allowed");
    expect(repo.getCcSession("mbp", "s1")!.state).toBe("needs_attention");
  });

  it("질문(AskUserQuestion)은 정책과 상관없이 질문 카드 → 답 없이는 승인 안 됨 → 답과 함께 승인하면 relay 로 답이 간다", async () => {
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    const questions = [
      { question: "어떤 방식으로 할까요?", header: "방식", multiSelect: false, options: [{ label: "A (추천)", description: "빠름" }, { label: "B", description: "" }] },
      { question: "무엇을 넣을까요?", header: "범위", multiSelect: true, options: [{ label: "사진", description: "" }, { label: "글", description: "" }] },
    ];
    // Read 는 자동 허용 도구지만 질문이면 카드
    r.send({ ...req("req-0000000q", ""), toolName: "AskUserQuestion", toolInput: { questions }, questions });
    await sleep();
    const [card] = repo.listPendingCc();
    expect(card!.summary).toBe("Claude Code 질문 · momo: 어떤 방식으로 할까요?");
    expect(card!.detail).toContain("- A (추천) — 빠름");
    expect(card!.payload).toMatchObject({ questions });
    await expect(approvals.approve(card!.id)).rejects.toMatchObject({ code: "bad_input" });
    await expect(approvals.approve(card!.id, { answers: { "어떤 방식으로 할까요?": "A (추천)" } })).rejects.toMatchObject({ code: "bad_input" });
    expect(repo.getApproval(card!.id)!.status).toBe("pending");
    const answers = { "어떤 방식으로 할까요?": "A (추천)", "무엇을 넣을까요?": "사진, 글" };
    const approving = approvals.approve(card!.id, { answers });
    const d = await r.next((m) => m.t === "perm.decision");
    expect(d).toEqual({ t: "perm.decision", reqId: "req-0000000q", behavior: "allow", answers });
    r.send({ t: "perm.delivered", reqId: "req-0000000q", ok: true });
    expect(await approving).toMatchObject({ status: "approved", execStatus: "succeeded", execResult: { text: expect.stringContaining("A (추천) / 사진, 글") } });
  });

  it("그 외는 카드 → 웹 허용이 세션에 전달된다", async () => {
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    r.send(req("req-00000002", "pnpm install"));
    await sleep();
    const [card] = repo.listPendingCc();
    expect(card).toMatchObject({ source: "cc", action: ACTION_PERMISSION, status: "pending" });
    expect(card!.detail).toContain("pnpm install");
    const approving = approvals.approve(card!.id);
    const d = await r.next((m) => m.t === "perm.decision");
    expect(d).toEqual({ t: "perm.decision", reqId: "req-00000002", behavior: "allow" });
    r.send({ t: "perm.delivered", reqId: "req-00000002", ok: true });
    expect(await approving).toMatchObject({ status: "approved", execStatus: "succeeded", execResult: { text: "세션에 허용을 전달했습니다" } });
  });

  it("위험 패턴은 주의 카드, 웹 거절은 deny 로 전달", async () => {
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    r.send(req("req-00000003", "git push origin main"));
    await sleep();
    const [card] = repo.listPendingCc();
    expect((card!.payload as { danger: boolean }).danger).toBe(true);
    expect(card!.detail).toContain("⚠ 주의");
    approvals.deny(card!.id);
    expect(await r.next((m) => m.t === "perm.decision")).toMatchObject({ reqId: "req-00000003", behavior: "deny" });
  });

  it("터미널에서 먼저 답하면 카드는 withdrawn(terminal), 시간 초과면 expired. 그 뒤 승인은 거부된다", async () => {
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    r.send(req("req-00000004", "pnpm install"));
    r.send(req("req-00000005", "pnpm build"));
    await sleep();
    r.send({ t: "perm.closed", reqId: "req-00000004", reason: "terminal" });
    r.send({ t: "perm.closed", reqId: "req-00000005", reason: "timeout" });
    await sleep();
    const all = repo.listApprovals();
    expect(all.find((a) => (a.payload as { reqId: string }).reqId === "req-00000004")).toMatchObject({ status: "withdrawn", decidedBy: "terminal" });
    const timedOut = all.find((a) => (a.payload as { reqId: string }).reqId === "req-00000005")!;
    expect(timedOut).toMatchObject({ status: "expired", decidedBy: "timeout" });
    await expect(approvals.approve(timedOut.id)).rejects.toThrow();
  });

  it("승인했는데 이미 터미널에서 결정됐으면 실행 실패로 남는다", async () => {
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    r.send(req("req-00000006", "pnpm install"));
    await sleep();
    const [card] = repo.listPendingCc();
    const approving = approvals.approve(card!.id);
    await r.next((m) => m.t === "perm.decision");
    r.send({ t: "perm.delivered", reqId: "req-00000006", ok: false, error: "요청이 이미 닫혔습니다" });
    expect(await approving).toMatchObject({ execStatus: "failed", execResult: { text: "요청이 이미 닫혔습니다" } });
  });

  it("relay 가 끊기면 남은 카드를 닫는다(core)", async () => {
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    r.send(req("req-00000007", "pnpm install"));
    await sleep();
    r.ws.close();
    await sleep();
    expect(repo.listApprovals()[0]).toMatchObject({ status: "withdrawn", decidedBy: "core" });
  });
});

describe("사용량(상태줄)", () => {
  it("세션 컨텍스트는 그 세션에, 계정 사용량은 가장 새 값으로. 보이는 숫자가 바뀔 때만 알린다", async () => {
    const seen: string[] = [];
    bus.subscribe((e) => e.type === "cc.usage_updated" && seen.push(e.type));
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    const sid = "94f9ee7f-1d45-47c2-b3ca-8c4f9d3252c0";
    r.send({ t: "event", seq: 1, at: T(1), ev: { hook: "SessionStart", sessionId: sid, pane: "w1:p1", cwd: "/p" } });
    const five = { percent: 5, resetsAt: "2026-10-19T05:00:00.000Z" };
    r.send({ t: "usage", at: T(2), sessionId: sid, ctx: { percent: 47.2, tokens: 466171, window: 1000000 }, limits: { fiveHour: five, sevenDay: { percent: 52 } } });
    await sleep();
    expect(repo.getCcSession("mbp", sid)!.ctx).toEqual({ percent: 47.2, tokens: 466171, window: 1000000, at: T(2) });
    expect(cc.limits()).toMatchObject({ fiveHour: five, sevenDay: { percent: 52 }, at: T(2), host: "mbp" });
    expect(seen).toHaveLength(1);
    // 같은 숫자로 다시 그려짐 → 알리지 않음. 늦게 온 옛 값은 무시. 빠진 칸은 이전 값 유지
    r.send({ t: "usage", at: T(3), sessionId: sid, ctx: { percent: 47.4 }, limits: { fiveHour: five } });
    r.send({ t: "usage", at: T(1), sessionId: sid, ctx: { percent: 10 }, limits: { fiveHour: { percent: 1 } } });
    await sleep();
    expect(seen).toHaveLength(1);
    expect(repo.getCcSession("mbp", sid)!.ctx!.percent).toBe(47.4);
    expect(cc.limits()).toMatchObject({ fiveHour: five, sevenDay: { percent: 52 }, at: T(3) });
    r.send({ t: "usage", at: T(4), sessionId: sid, ctx: { percent: 48 } });
    await sleep();
    expect(seen).toHaveLength(2);
    // 상태가 바뀌어도 컨텍스트는 남는다
    r.send({ t: "event", seq: 2, at: T(5), ev: { hook: "UserPromptSubmit", sessionId: sid, pane: "w1:p1", cwd: "/p", prompt: "x" } });
    await sleep();
    expect(repo.getCcSession("mbp", sid)).toMatchObject({ state: "working", ctx: { percent: 48 } });
  });

  it("7일만 오고 5시간이 없으면(울트라 — five_hour 칸 없음) 옛 5시간을 지운다, 5시간만 온 값은 7일을 그대로 둔다", async () => {
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    const sid = "94f9ee7f-1d45-47c2-b3ca-8c4f9d3252c0";
    r.send({ t: "usage", at: T(2), sessionId: sid, limits: { fiveHour: { percent: 0, resetsAt: "2026-11-05T22:10:00.000Z" }, sevenDay: { percent: 10 } } });
    await sleep();
    r.send({ t: "usage", at: T(3), sessionId: sid, limits: { fiveHour: { percent: 4 } } });
    await sleep();
    expect(cc.limits()).toMatchObject({ fiveHour: { percent: 4 }, sevenDay: { percent: 10 } });
    r.send({ t: "usage", at: T(4), sessionId: sid, limits: { sevenDay: { percent: 17 } } });
    await sleep();
    expect(cc.limits()).toEqual({ sevenDay: { percent: 17 }, at: T(4), host: "mbp" });
    expect(JSON.parse(repo.getKv("cc.limits")!)).not.toHaveProperty("fiveHour");
  });
});

describe("다른 기기(O-120 §7)", () => {
  it("설치해서 붙인 기기의 계정 사용량과 로그인 막힘은 전체 값에 쓰지 않는다. 세션 컨텍스트는 쓴다", async () => {
    others.add("mbp");
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    const sid = "94f9ee7f-1d45-47c2-b3ca-8c4f9d3252c0";
    r.send({ t: "event", seq: 1, at: T(1), ev: { hook: "SessionStart", sessionId: sid, pane: "w1:p1", cwd: "/p" } });
    r.send({ t: "usage", at: T(2), sessionId: sid, ctx: { percent: 47 }, limits: { sevenDay: { percent: 99 } } });
    r.send({ t: "event", seq: 2, at: T(3), ev: { hook: "StopFailure", sessionId: sid, pane: "w1:p1", cwd: "/p", error: "authentication_failed" } });
    await sleep();
    expect(repo.getCcSession("mbp", sid)).toMatchObject({ ctx: { percent: 47 }, state: "error" });
    expect(cc.limits()).toBeNull();
    expect(stopFailures).toEqual([]);
  });
});

describe("새 세션", () => {
  it("relay 에 띄우라고 하고, 그 pane 의 세션이 나타나면 세션 ID 를 돌려준다. 감사 로그에 남는다", async () => {
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    const starting = cc.startSession("mbp", "/Users/a/Projects/momo", { prompt: "테스트 돌려줘" }, "me", 3000);
    const m = (await r.next((x) => x.t === "session.start")) as { cmdId: string; cwd: string; prompt?: string };
    expect(m).toMatchObject({ cwd: "/Users/a/Projects/momo", prompt: "테스트 돌려줘" });
    r.send({ t: "session.start.result", cmdId: m.cmdId, ok: true, pane: "w1:p20" });
    await sleep();
    r.send({ t: "herdr", at: new Date().toISOString(), pane: { pane: "w1:p20", tabId: "w1:t20", sessionId: "s20", status: "idle", cwd: "/Users/a/Projects/momo", title: "" } });
    expect(await starting).toEqual({ ok: true, pane: "w1:p20", sessionId: "s20" });
    expect(repo.listAudit()[0]).toMatchObject({ actor: "me", action: "cc.session.started", target: "mbp/w1:p20" });
  });

  it("relay 가 거절하면(신뢰 안 한 폴더 등) 그대로 돌려주고 실패를 남긴다", async () => {
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    const starting = cc.startSession("mbp", "/tmp/x", {}, "me", 100);
    const m = (await r.next((x) => x.t === "session.start")) as { cmdId: string };
    expect(m).not.toHaveProperty("prompt");
    r.send({ t: "session.start.result", cmdId: m.cmdId, ok: false, error: "이 폴더는 아직 Claude Code 에서 신뢰하지 않았습니다" });
    expect(await starting).toMatchObject({ ok: false, error: expect.stringContaining("신뢰") });
    expect(repo.listAudit()[0]).toMatchObject({ action: "cc.session.start_failed" });
  });

  it("폴더 목록: 이 호스트 최근 세션 폴더를 relay 에 넘긴다", async () => {
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    r.send({ t: "herdr", at: new Date().toISOString(), pane: { pane: "w1:p9", tabId: null, sessionId: "s9", status: "idle", cwd: "/p/momo", title: "" } });
    await sleep();
    const listing = cc.sessionFolders("mbp");
    const m = (await r.next((x) => x.t === "session.folders")) as { cmdId: string; recent: string[] };
    expect(m.recent).toEqual(["/p/momo"]);
    r.send({ t: "session.folders.result", cmdId: m.cmdId, folders: [{ path: "/p/momo", recent: true }] });
    expect(await listing).toEqual({ ok: true, folders: [{ path: "/p/momo", recent: true }] });
  });
});

describe("프롬프트 전송", () => {
  it("herdr 세션에만, 결과를 기다려 돌려주고 감사 로그에 남긴다", async () => {
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    r.send({ t: "herdr", at: T(1), pane: { pane: "w1:p9", tabId: null, sessionId: "s9", status: "idle", cwd: "/p", title: "시험" } });
    r.send({ t: "event", seq: 1, at: T(2), ev: { hook: "SessionStart", sessionId: "s10", pane: null, cwd: "/q" } });
    await sleep();
    const sending = cc.sendPrompt("mbp", "s9", "테스트 돌려줘", "me");
    const p = await r.next((m) => m.t === "prompt");
    expect(p).toMatchObject({ pane: "w1:p9", text: "테스트 돌려줘" });
    r.send({ t: "prompt.result", cmdId: (p as { cmdId: string }).cmdId, ok: true });
    expect(await sending).toEqual({ ok: true });
    expect(repo.listAudit()[0]).toMatchObject({ actor: "me", action: "cc.prompt.sent" });

    expect(await cc.sendPrompt("mbp", "s10", "x", "me")).toMatchObject({ ok: false, error: expect.stringContaining("보기 전용") });
    expect(await cc.sendPrompt("mbp", "nope", "x", "me")).toMatchObject({ ok: false });
  });

  it("멈추기: herdr 세션 pane 에 interrupt 를 보내고 결과를 기다린다. 보기 전용·모르는 세션은 거절, 모두 감사 로그", async () => {
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    r.send({ t: "herdr", at: T(1), pane: { pane: "w1:p9", tabId: null, sessionId: "s9", status: "working", cwd: "/p", title: "시험" } });
    r.send({ t: "event", seq: 1, at: T(2), ev: { hook: "SessionStart", sessionId: "s10", pane: null, cwd: "/q" } });
    await sleep();
    const stopping = cc.interruptSession("mbp", "s9", "me");
    const m = (await r.next((x) => x.t === "interrupt")) as Extract<CoreToRelay, { t: "interrupt" }>;
    expect(m.pane).toBe("w1:p9");
    r.send({ t: "prompt.result", cmdId: m.cmdId, ok: true });
    expect(await stopping).toEqual({ ok: true });
    expect(repo.listAudit()[0]).toMatchObject({ actor: "me", action: "cc.interrupt.sent", detail: expect.objectContaining({ state: "working" }) });

    expect(await cc.interruptSession("mbp", "s10", "me")).toMatchObject({ ok: false, error: expect.stringContaining("보기 전용") });
    expect(await cc.interruptSession("mbp", "nope", "me")).toMatchObject({ ok: false });
    expect(repo.listAudit()[0]).toMatchObject({ action: "cc.interrupt.failed" });
  });

  it("모델 바꾸기(11-10, 그 세션만): 쉬는 herdr 세션에만 model.set, 결과 모델을 세션에 싣고 감사 로그. 일하는 중·보기 전용·옛 relay 는 거절", async () => {
    const r = await relay({ caps: [CAP_MODEL] });
    await r.next((m) => m.t === "welcome");
    r.send({ t: "herdr", at: T(1), pane: { pane: "w1:p9", tabId: null, sessionId: "s9", status: "idle", cwd: "/p", title: "시험" } });
    r.send({ t: "herdr", at: T(1), pane: { pane: "w1:p8", tabId: null, sessionId: "s8", status: "working", cwd: "/p", title: "일함" } });
    r.send({ t: "event", seq: 1, at: T(2), ev: { hook: "SessionStart", sessionId: "s10", pane: null, cwd: "/q" } });
    await sleep();
    // 마지막 답의 모델(cc_tokens)
    cc.setModelSource(() => new Map([["mbp/s9", { model: "claude-opus-5-5", at: T(3) }]]));
    expect(cc.session("mbp", "s9")?.model).toBe("Opus 5.5");
    const switching = cc.setModel("mbp", "s9", "sonnet", "me");
    const m = (await r.next((x) => x.t === "model.set")) as Extract<CoreToRelay, { t: "model.set" }>;
    expect(m).toMatchObject({ pane: "w1:p9", family: "sonnet" });
    // 같은 세션에 겹쳐 보내지 않는다
    expect(await cc.setModel("mbp", "s9", "haiku", "me")).toMatchObject({ ok: false, error: "이미 모델을 바꾸는 중입니다" });
    // 시트 버전: 바꾸기 전엔 cc_tokens 에서 본 가장 높은 판만
    cc.setModelSource(() => new Map([["mbp/s9", { model: "claude-opus-5-5", at: T(3) }]]), () => ["claude-opus-5-5", "claude-haiku-4-5-20251001"]);
    expect(cc.modelVersions()).toEqual({ opus: "Opus 5.5", haiku: "Haiku 4.5" });
    r.send({ t: "model.result", cmdId: m.cmdId, ok: true, model: "Sonnet 5.5", changed: true, labels: ["Opus 5.5", "Fable 5.2", "Sonnet 5.5", "Haiku 5.5"] });
    expect(await switching).toEqual({ ok: true, model: "Sonnet 5.5", changed: true, labels: ["Opus 5.5", "Fable 5.2", "Sonnet 5.5", "Haiku 5.5"] });
    // 선택 창에서 본 이름을 기억(core 를 다시 켜도 kv 에 남음)
    expect(cc.modelVersions()).toEqual({ opus: "Opus 5.5", fable: "Fable 5.2", sonnet: "Sonnet 5.5", haiku: "Haiku 5.5" });
    expect(cc.session("mbp", "s9")?.model).toBe("Sonnet 5.5");
    expect(cc.sessions().find((s) => s.sessionId === "s9")?.model).toBe("Sonnet 5.5");
    expect(repo.listAudit()[0]).toMatchObject({ actor: "me", action: "cc.model.set", detail: expect.objectContaining({ family: "sonnet", model: "Sonnet 5.5" }) });
    // 바꾼 뒤 더 늦은 답이 오면 그 답의 모델
    cc.setModelSource(() => new Map([["mbp/s9", { model: "claude-haiku-5-5", at: "2999-01-01T00:00:00.000Z" }]]));
    expect(cc.session("mbp", "s9")?.model).toBe("Haiku 5.5");

    expect(await cc.setModel("mbp", "s8", "opus", "me")).toMatchObject({ ok: false, error: expect.stringContaining("일하는 중") });
    expect(await cc.setModel("mbp", "s10", "opus", "me")).toMatchObject({ ok: false, error: expect.stringContaining("보기 전용") });
    expect(repo.listAudit()[0]).toMatchObject({ action: "cc.model.failed" });
  });

  it("모델 집계(lastModels)는 받아 둔다(C1-2): 한 요청에서 sessions()·session() 을 여러 번 불러도 1번만", async () => {
    const r = await relay({});
    await r.next((m) => m.t === "welcome");
    for (let i = 0; i < 5; i++) r.send({ t: "herdr", at: T(1), pane: { pane: `w1:p${i}`, tabId: null, sessionId: `s${i}`, status: "idle", cwd: "/p", title: `세션${i}` } });
    await sleep();
    let n = 0;
    cc.setModelSource(() => {
      n++;
      return new Map([["mbp/s1", { model: "claude-opus-5-5", at: T(3) }]]);
    });
    const all = cc.sessions();
    expect(all.length).toBe(5);
    for (const s of all) cc.session(s.host, s.sessionId);
    cc.sessions();
    expect(cc.session("mbp", "s1")?.model).toBe("Opus 5.5");
    expect(n).toBe(1);
    // 받아 둔 시간이 지나면 다시 센다
    const real = Date.now;
    Date.now = () => real() + 10_000;
    try {
      cc.sessions();
    } finally {
      Date.now = real;
    }
    expect(n).toBe(2);
  });

  it("권한 모드 바꾸기(11-10): 일하는 중에도 mode.set, 결과·감사 로그. 답 기다림·보기 전용·옛 relay 는 거절", async () => {
    const r = await relay({ caps: [CAP_MODE] });
    await r.next((m) => m.t === "welcome");
    r.send({ t: "herdr", at: T(1), pane: { pane: "w1:p8", tabId: null, sessionId: "s8", status: "working", cwd: "/p", title: "일함" } });
    r.send({ t: "event", seq: 1, at: T(2), ev: { hook: "SessionStart", sessionId: "s10", pane: null, cwd: "/q" } });
    await sleep();
    const going = cc.setMode("mbp", "s8", "auto", "me");
    const m = (await r.next((x) => x.t === "mode.set")) as Extract<CoreToRelay, { t: "mode.set" }>;
    expect(m).toMatchObject({ pane: "w1:p8", mode: "auto" });
    r.send({ t: "mode.result", cmdId: m.cmdId, ok: true, mode: "auto", changed: true });
    expect(await going).toEqual({ ok: true, mode: "auto", changed: true });
    expect(repo.listAudit()[0]).toMatchObject({ actor: "me", action: "cc.mode.set", detail: expect.objectContaining({ mode: "auto", label: "자동(auto)" }) });
    // 실패해도 지금 모드를 돌려준다
    const failing = cc.setMode("mbp", "s8", "plan", "me");
    const m2 = (await r.next((x) => x.t === "mode.set" && (x as { cmdId: string }).cmdId !== m.cmdId)) as Extract<CoreToRelay, { t: "mode.set" }>;
    r.send({ t: "mode.result", cmdId: m2.cmdId, ok: false, error: "안 바뀜", mode: "default" });
    expect(await failing).toEqual({ ok: false, error: "안 바뀜", mode: "default" });
    expect(repo.listAudit()[0]).toMatchObject({ action: "cc.mode.failed" });
    expect(await cc.setMode("mbp", "s10", "auto", "me")).toMatchObject({ ok: false, error: expect.stringContaining("보기 전용") });
  });

  it("effort 바꾸기(11-12, 그 세션만): 쉬는 herdr 세션에만 effort.set, 결과 단계를 세션에 싣고 감사 로그. 상태줄 effort 가 더 늦으면 그것. 일하는 중·보기 전용·옛 relay 는 거절", async () => {
    // 상태줄(usage)은 UUID 세션만 받는다
    const E9 = "9b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a59";
    const r = await relay({ caps: [CAP_EFFORT] });
    await r.next((m) => m.t === "welcome");
    r.send({ t: "herdr", at: T(1), pane: { pane: "w1:p9", tabId: null, sessionId: E9, status: "idle", cwd: "/p", title: "시험" } });
    r.send({ t: "herdr", at: T(1), pane: { pane: "w1:p8", tabId: null, sessionId: "s8", status: "working", cwd: "/p", title: "일함" } });
    r.send({ t: "event", seq: 1, at: T(2), ev: { hook: "SessionStart", sessionId: "s10", pane: null, cwd: "/q" } });
    await sleep();
    expect(cc.session("mbp", E9)?.effort).toBeNull();
    // 상태줄의 지금 effort
    r.send({ t: "usage", at: T(3), sessionId: E9, effort: "medium" });
    await sleep();
    expect(cc.session("mbp", E9)?.effort).toBe("medium");
    const switching = cc.setEffort("mbp", E9, "xhigh", "me");
    const m = (await r.next((x) => x.t === "effort.set")) as Extract<CoreToRelay, { t: "effort.set" }>;
    expect(m).toMatchObject({ pane: "w1:p9", level: "xhigh" });
    expect(await cc.setEffort("mbp", E9, "low", "me")).toMatchObject({ ok: false, error: "이미 effort·모델을 바꾸는 중입니다" });
    expect(await cc.setModel("mbp", E9, "opus", "me")).toMatchObject({ ok: false });
    r.send({ t: "effort.result", cmdId: m.cmdId, ok: true, level: "xhigh", changed: true });
    expect(await switching).toEqual({ ok: true, level: "xhigh", changed: true });
    expect(cc.session("mbp", E9)?.effort).toBe("xhigh");
    expect(cc.sessions().find((s) => s.sessionId === E9)?.effort).toBe("xhigh");
    expect(repo.listAudit()[0]).toMatchObject({ actor: "me", action: "cc.effort.set", detail: expect.objectContaining({ level: "xhigh", changed: true }) });
    // 앞선(늦게 도착한 옛) 상태줄 값은 덮지 않고, 더 늦은 값은 덮는다
    r.send({ t: "usage", at: T(4), sessionId: E9, effort: "medium" });
    await sleep();
    expect(cc.session("mbp", E9)?.effort).toBe("xhigh");
    r.send({ t: "usage", at: "2999-01-01T00:00:00.000Z", sessionId: E9, effort: "high" });
    await sleep();
    expect(cc.session("mbp", E9)?.effort).toBe("high");

    expect(await cc.setEffort("mbp", "s8", "low", "me")).toMatchObject({ ok: false, error: expect.stringContaining("일하는 중") });
    expect(await cc.setEffort("mbp", "s10", "low", "me")).toMatchObject({ ok: false, error: expect.stringContaining("보기 전용") });
    expect(repo.listAudit()[0]).toMatchObject({ action: "cc.effort.failed" });
  });

  it("상태줄이 알린 지금 모델(12-22): 마지막 답보다 늦으면 그 모델 — core 를 다시 켜 앱에서 바꾼 기억이 없어도 맞게", async () => {
    const S6 = "6b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a56";
    const r = await relay({});
    await r.next((m) => m.t === "welcome");
    r.send({ t: "herdr", at: T(1), pane: { pane: "w1:p6", tabId: null, sessionId: S6, status: "idle", cwd: "/p", title: "바꾼 세션" } });
    await sleep();
    cc.setModelSource(() => new Map([[`mbp/${S6}`, { model: "claude-opus-5-5", at: T(3) }]]));
    expect(cc.session("mbp", S6)?.model).toBe("Opus 5.5");
    r.send({ t: "usage", at: T(4), sessionId: S6, model: "claude-opus-5-6" });
    await sleep();
    expect(cc.session("mbp", S6)?.model).toBe("Opus 5.6");
    // 더 늦은 답이 다른 모델이면 그 답
    cc.setModelSource(() => new Map([[`mbp/${S6}`, { model: "claude-sonnet-5-5", at: T(5) }]]));
    expect(cc.session("mbp", S6)?.model).toBe("Sonnet 5.5");
  });

  it("옛 판 세션에서 새 모델 줄이 없으면(12-22) 업데이트하라고 알린다", async () => {
    const E7 = "7b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a57";
    const r = await relay({ caps: [CAP_MODEL, CAP_MODEL_LABEL] });
    await r.next((m) => m.t === "welcome");
    r.send({ t: "herdr", at: T(1), pane: { pane: "w1:p7", tabId: null, sessionId: E7, status: "idle", cwd: "/p", title: "옛 판" } });
    r.send({ t: "usage", at: T(2), sessionId: E7, version: "2.1.353" });
    r.send({ t: "cc.install", at: T(2), installed: "2.1.354", latest: "2.1.354", way: "npm-global" });
    await sleep();
    const going = cc.setModel("mbp", E7, "opus", "me", "Opus 5.6");
    const m = (await r.next((x) => x.t === "model.set")) as Extract<CoreToRelay, { t: "model.set" }>;
    r.send({ t: "model.result", cmdId: m.cmdId, ok: false, error: "고르는 창에서 Opus 5.6 줄을 찾지 못했습니다" });
    const d = await going;
    expect(d).toMatchObject({ ok: false, error: expect.stringContaining("「업데이트」") });
    expect(d).toMatchObject({ error: expect.stringContaining("2.1.353") });
  });

  it("세션 업데이트(11-12): 상태줄 version·relay cc.install 로 낮은 판을 알고, 쉬는 세션에 session.restart → 결과 판·모드, 그 세션만 바꾼 effort 는 다시 맞춘다. 감사 로그", async () => {
    const E9 = "9b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a59";
    const r = await relay({ caps: [CAP_RESTART, CAP_EFFORT] });
    await r.next((m) => m.t === "welcome");
    r.send({ t: "herdr", at: T(1), pane: { pane: "w1:p9", tabId: null, sessionId: E9, status: "idle", cwd: "/p", title: "시험" } });
    r.send({ t: "herdr", at: T(1), pane: { pane: "w1:p8", tabId: null, sessionId: "s8", status: "working", cwd: "/p", title: "일함" } });
    r.send({ t: "usage", at: T(2), sessionId: E9, version: "2.1.316", effort: "high" });
    r.send({ t: "cc.install", at: T(2), installed: "2.1.322", latest: "2.1.325", way: "npm-global" });
    await sleep();
    expect(cc.session("mbp", E9)?.version).toBe("2.1.316");
    expect(cc.hosts()[0]).toMatchObject({ name: "mbp", claude: { installed: "2.1.322", latest: "2.1.325", way: "npm-global" } });
    expect(cc.sessionOutdated("mbp", E9)).toBe(true);
    // 앱에서 바꾼 effort(그 세션만) — 다시 띄우면 사라지므로 다시 맞춰야 한다
    const sw = cc.setEffort("mbp", E9, "xhigh", "me");
    const e1 = (await r.next((x) => x.t === "effort.set")) as Extract<CoreToRelay, { t: "effort.set" }>;
    r.send({ t: "effort.result", cmdId: e1.cmdId, ok: true, level: "xhigh", changed: true });
    await sw;
    const going = cc.restartSession("mbp", E9, "me");
    const m = (await r.next((x) => x.t === "session.restart")) as Extract<CoreToRelay, { t: "session.restart" }>;
    expect(m).toMatchObject({ pane: "w1:p9", sessionId: E9 });
    expect(await cc.restartSession("mbp", E9, "me")).toMatchObject({ ok: false, error: "이미 이 세션을 바꾸는 중입니다" });
    r.send({ t: "session.restart.result", cmdId: m.cmdId, ok: true, version: "2.1.322", mode: "auto", modeRestored: true });
    const e2 = (await r.next((x) => x.t === "effort.set" && (x as { cmdId: string }).cmdId !== e1.cmdId)) as Extract<CoreToRelay, { t: "effort.set" }>;
    expect(e2).toMatchObject({ pane: "w1:p9", level: "xhigh" });
    r.send({ t: "effort.result", cmdId: e2.cmdId, ok: true, level: "xhigh", changed: true });
    expect(await going).toEqual({ ok: true, sessionId: E9, version: "2.1.322", mode: "auto", modeRestored: true, restored: { effort: "xhigh" } });
    expect(cc.session("mbp", E9)?.version).toBe("2.1.322");
    expect(cc.sessionOutdated("mbp", E9)).toBe(false);
    expect(repo.listAudit()[0]).toMatchObject({ actor: "me", action: "cc.session.restart", detail: expect.objectContaining({ from: "2.1.316", to: "2.1.322", restored: { effort: "xhigh" } }) });
    // 앱에서 바꾼 적 없는 세션(상태줄이 알려 준 단계뿐)에는 /effort 를 보내지 않는다(11-18 사용자 「/effort 보낸 적이 없는데」)
    const E7 = "7b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a57";
    r.send({ t: "herdr", at: T(1), pane: { pane: "w1:p7", tabId: null, sessionId: E7, status: "idle", cwd: "/p", title: "그대로" } });
    r.send({ t: "usage", at: T(2), sessionId: E7, version: "2.1.316", effort: "high" });
    await sleep();
    const plain = cc.restartSession("mbp", E7, "me");
    const m7 = (await r.next((x) => x.t === "session.restart" && (x as { sessionId: string }).sessionId === E7)) as Extract<CoreToRelay, { t: "session.restart" }>;
    r.send({ t: "session.restart.result", cmdId: m7.cmdId, ok: true, version: "2.1.322", mode: "auto", modeRestored: true });
    expect(await plain).toEqual({ ok: true, sessionId: E7, version: "2.1.322", mode: "auto", modeRestored: true });
    // 앱에서 바꿨어도 그 뒤 터미널에서 다른 단계로 바꿨으면(상태줄) 다시 맞추지 않는다
    r.send({ t: "usage", at: "2999-01-01T00:00:00.000Z", sessionId: E9, effort: "low" });
    await sleep();
    const moved = cc.restartSession("mbp", E9, "me");
    const m9 = (await r.next((x) => x.t === "session.restart" && (x as { cmdId: string }).cmdId !== m.cmdId && (x as { sessionId: string }).sessionId === E9)) as Extract<CoreToRelay, { t: "session.restart" }>;
    r.send({ t: "session.restart.result", cmdId: m9.cmdId, ok: true, version: "2.1.322", mode: "auto", modeRestored: true });
    expect(await moved).toEqual({ ok: true, sessionId: E9, version: "2.1.322", mode: "auto", modeRestored: true });
    // 일하는 중·보기 전용은 거절
    expect(await cc.restartSession("mbp", "s8", "me")).toMatchObject({ ok: false, error: expect.stringContaining("일하는 중") });
    expect(repo.listAudit()[0]).toMatchObject({ action: "cc.session.restart_failed" });
    // 설치 판 올리기
    const up = cc.updateInstall("mbp", "me");
    const u = (await r.next((x) => x.t === "cc.install.update")) as Extract<CoreToRelay, { t: "cc.install.update" }>;
    r.send({ t: "cc.install.update.result", cmdId: u.cmdId, ok: true, installed: "2.1.325" });
    expect(await up).toEqual({ ok: true, installed: "2.1.325" });
    expect(cc.hosts()[0]!.claude).toMatchObject({ installed: "2.1.325", latest: "2.1.325" });
    expect(repo.listAudit()[0]).toMatchObject({ actor: "me", action: "cc.install.update", detail: { from: "2.1.322", to: "2.1.325" } });
  });

  it("세션 업데이트: relay 가 cc.restart 를 모르면 보내지 않고 업데이트 안내", async () => {
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    r.send({ t: "herdr", at: T(1), pane: { pane: "w1:p9", tabId: null, sessionId: "s9", status: "idle", cwd: "/p", title: "시험" } });
    await sleep();
    expect(await cc.restartSession("mbp", "s9", "me")).toMatchObject({ ok: false, error: expect.stringContaining("세션을 업데이트하지 못합니다") });
    expect(await cc.updateInstall("mbp", "me")).toMatchObject({ ok: false, error: expect.stringContaining("Claude Code 를 올리지 못합니다") });
  });

  it("effort 바꾸기: relay 가 cc.effort 를 모르면 보내지 않고 업데이트 안내", async () => {
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    r.send({ t: "herdr", at: T(1), pane: { pane: "w1:p9", tabId: null, sessionId: "s9", status: "idle", cwd: "/p", title: "시험" } });
    await sleep();
    expect(await cc.setEffort("mbp", "s9", "high", "me")).toMatchObject({ ok: false, error: expect.stringContaining("effort 를 바꾸지 못합니다") });
  });

  it("판 고르기(11-12): label 을 relay 에 보내고 판 줄(rows)을 기억한다. 종류와 다른 판 이름은 거절, 옛 relay(cc.model.label 없음)엔 label 을 보내지 않는다", async () => {
    const r = await relay({ caps: [CAP_MODEL, CAP_MODEL_LABEL] });
    await r.next((m) => m.t === "welcome");
    r.send({ t: "herdr", at: T(1), pane: { pane: "w1:p9", tabId: null, sessionId: "s9", status: "idle", cwd: "/p", title: "시험" } });
    await sleep();
    expect(cc.modelRows()).toEqual([]);
    expect(cc.modelRowsPickable()).toBe(true);
    const going = cc.setModel("mbp", "s9", "fable", "me", "Fable 5.2");
    const m = (await r.next((x) => x.t === "model.set")) as Extract<CoreToRelay, { t: "model.set" }>;
    expect(m).toMatchObject({ pane: "w1:p9", family: "fable", label: "Fable 5.2" });
    r.send({ t: "model.result", cmdId: m.cmdId, ok: true, model: "Fable 5.2", changed: true, labels: ["Opus 5.5", "Fable 5.2"], rows: ["Opus 5.5", "Fable 5.2", "Sonnet 5.5", "Haiku 5.5", "Fable 5.1"] });
    expect(await going).toMatchObject({ ok: true, model: "Fable 5.2", changed: true });
    expect(cc.modelRows()).toEqual(["Opus 5.5", "Fable 5.2", "Sonnet 5.5", "Haiku 5.5", "Fable 5.1"]);
    expect(cc.session("mbp", "s9")?.model).toBe("Fable 5.2");
    expect(repo.listAudit()[0]).toMatchObject({ action: "cc.model.set", detail: expect.objectContaining({ label: "Fable 5.2" }) });
    expect(await cc.setModel("mbp", "s9", "opus", "me", "Fable 5.1")).toMatchObject({ ok: false, error: "판 이름이 종류와 맞지 않습니다" });
  });
  it("판 고르기: relay 가 cc.model.label 을 모르면 label 을 보내지 않고 거절(종류만은 그대로)", async () => {
    const r = await relay({ caps: [CAP_MODEL] });
    await r.next((m) => m.t === "welcome");
    r.send({ t: "herdr", at: T(1), pane: { pane: "w1:p9", tabId: null, sessionId: "s9", status: "idle", cwd: "/p", title: "시험" } });
    await sleep();
    expect(cc.modelRowsPickable()).toBe(false);
    expect(await cc.setModel("mbp", "s9", "fable", "me", "Fable 5.2")).toMatchObject({ ok: false, error: expect.stringContaining("판을 골라 바꾸지 못합니다") });
    await sleep(20);
    expect(r.got.filter((x) => x.t === "model.set")).toHaveLength(0);
  });

  it("모델 바꾸기: relay 가 cc.model 을 모르면 보내지 않고 업데이트 안내", async () => {
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    r.send({ t: "herdr", at: T(1), pane: { pane: "w1:p9", tabId: null, sessionId: "s9", status: "idle", cwd: "/p", title: "시험" } });
    await sleep();
    expect(await cc.setModel("mbp", "s9", "sonnet", "me")).toMatchObject({ ok: false, error: expect.stringContaining("모델을 바꾸지 못합니다") });
  });

  it("사진도 함께 relay 로 넘기고, 감사 로그에는 장수만 남긴다(사진 내용은 남기지 않음)", async () => {
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    r.send({ t: "herdr", at: T(1), pane: { pane: "w1:p9", tabId: null, sessionId: "s9", status: "idle", cwd: "/p", title: "시험" } });
    await sleep();
    // core 의 relay 메시지 한도(16MB) 안에서 큰 사진도 간다
    const big = "A".repeat(6_000_000);
    const sending = cc.sendPrompt("mbp", "s9", "", "me", [{ mime: "image/jpeg", data: big }]);
    const p = (await r.next((m) => m.t === "prompt")) as Extract<CoreToRelay, { t: "prompt" }>;
    expect(p.text).toBe("");
    expect(p.images[0]!.data).toHaveLength(6_000_000);
    r.send({ t: "prompt.result", cmdId: p.cmdId, ok: true });
    expect(await sending).toEqual({ ok: true });
    const a = repo.listAudit()[0]!;
    expect(a).toMatchObject({ action: "cc.prompt.sent", detail: expect.objectContaining({ images: 1 }) });
    expect(JSON.stringify(a)).not.toContain("AAAA");
    expect(await cc.sendPrompt("mbp", "s9", "  ", "me")).toMatchObject({ ok: false, error: "보낼 내용이 없습니다" });
  });

  describe("PDF 첨부", () => {
    const app = () => ccRoutes({ repo, bus, cc, hub });
    const pdfB64 = (bytes: number) => {
      const b = Buffer.alloc(bytes, 0x20);
      b.write("%PDF-1.7\n");
      return b.toString("base64");
    };
    const pdf = (name = "설계서.pdf", bytes = 2000) => ({ mime: "application/pdf", name, data: pdfB64(bytes) });
    const post = (a: ReturnType<typeof app>, body: unknown) => a.request("/cc/sessions/mbp/s9/prompt", { method: "POST", body: JSON.stringify(body) });
    const ready = async (caps?: string[]) => {
      const r = await relay(caps ? { caps } : {});
      await r.next((m) => m.t === "welcome");
      r.send({ t: "herdr", at: T(1), pane: { pane: "w1:p9", tabId: null, sessionId: "s9", status: "idle", cwd: "/p", title: "시험" } });
      await sleep();
      return r;
    };

    it("%PDF- 로 시작하지 않는 것·mime 이 다른 것·25MB 넘는 것·4개 이상은 400 과 한국어 까닭, relay 로 안 간다", async () => {
      const r = await ready(["prompt.files"]);
      const a = app();
      const cases: [unknown, string][] = [
        [[{ mime: "application/pdf", name: "가짜.pdf", data: Buffer.from("PK\x03\x04 zip 파일").toString("base64") }], "PDF 파일이 아닙니다"],
        [[{ ...pdf(), mime: "아무거나" }], "파일 형식 이름이 맞지 않습니다"],
        [[pdf("큰.pdf", 25 * 1024 * 1024 + 1)], "25MB"],
        [[pdf("1.pdf"), pdf("2.pdf"), pdf("3.pdf"), pdf("4.pdf")], "3개까지"],
      ];
      for (const [files, why] of cases) {
        const res = await post(a, { text: "설계대로", files });
        expect(res.status).toBe(400);
        expect(((await res.json()) as { message: string }).message).toContain(why);
      }
      // 25MB 딱 맞는 것은 지난다
      const ok = post(a, { text: "", files: [pdf("딱.pdf", 25 * 1024 * 1024)] });
      const p = (await r.next((m) => m.t === "prompt")) as Extract<CoreToRelay, { t: "prompt" }>;
      r.send({ t: "prompt.result", cmdId: p.cmdId, ok: true });
      expect((await ok).status).toBe(200);
      expect(r.got.filter((m) => m.t === "prompt")).toHaveLength(1);
    });

    it("사진 5장·형식 틀림·빈 몸통도 400 과 한국어 까닭(message), relay 로 안 간다 (S3 고침 7)", async () => {
      const r = await ready(["prompt.files"]);
      const a = app();
      const img = (mime = "image/png") => ({ mime, data: "AAAA" });
      const cases: [unknown, string][] = [
        [{ text: "사진", images: [img(), img(), img(), img(), img()] }, "사진은 한 번에 4장까지"],
        [{ text: "사진", images: [img("image/bmp")] }, "JPEG·PNG·GIF·WebP"],
        [{ text: "사진", images: [{ mime: "image/png", data: "" }] }, "빈 사진"],
        [{ text: "사진", images: "아무거나" }, "사진 형식이 맞지 않습니다"],
        [{ text: "", images: [] }, "보낼 내용이 없습니다"],
        [{ text: 3 }, "보낼 글이 없습니다"],
        [null, "보낼 내용의 형식이 맞지 않습니다"],
      ];
      for (const [body, why] of cases) {
        const res = await post(a, body);
        expect(res.status).toBe(400);
        const j = (await res.json()) as { error: string; message: string };
        expect(j.error).toBe("bad_request");
        expect(j.message).toContain(why);
      }
      expect(r.got.filter((m) => m.t === "prompt")).toHaveLength(0);
    });

    it("정상: 글·사진과 함께 hub 로 files 를 넘기고, 감사 로그에는 이름·크기만", async () => {
      const r = await ready(["prompt.files"]);
      const sending = post(app(), { text: "이 설계대로 해 줘", images: [{ mime: "image/png", data: "AAAA" }], files: [pdf("설계서.pdf", 3000), pdf("부록.pdf", 1000)] });
      const p = (await r.next((m) => m.t === "prompt")) as Extract<CoreToRelay, { t: "prompt" }>;
      expect(p).toMatchObject({ pane: "w1:p9", text: "이 설계대로 해 줘", images: [{ mime: "image/png" }] });
      expect(p.files!.map((f) => f.name)).toEqual(["설계서.pdf", "부록.pdf"]);
      expect(Buffer.from(p.files![0]!.data, "base64").subarray(0, 5).toString()).toBe("%PDF-");
      r.send({ t: "prompt.result", cmdId: p.cmdId, ok: true });
      expect((await sending).status).toBe(200);
      const a = repo.listAudit()[0]!;
      expect(a).toMatchObject({ action: "cc.prompt.sent", detail: { images: 1, files: [{ name: "설계서.pdf", mime: "application/pdf", size: 3000 }, { name: "부록.pdf", mime: "application/pdf", size: 1000 }] } });
      expect(JSON.stringify(a)).not.toContain(p.files![0]!.data.slice(0, 12));
    });

    it("PDF 만 보내도 된다. relay 가 실패하면 cc.prompt.failed 에도 이름·크기만", async () => {
      const r = await ready(["prompt.files"]);
      const sending = post(app(), { text: "  ", files: [pdf("a.pdf", 500)] });
      const p = (await r.next((m) => m.t === "prompt")) as Extract<CoreToRelay, { t: "prompt" }>;
      expect(p.text).toBe("");
      r.send({ t: "prompt.result", cmdId: p.cmdId, ok: false, error: "저장 실패" });
      expect((await sending).status).toBe(409);
      const a = repo.listAudit()[0]!;
      expect(a).toMatchObject({ action: "cc.prompt.failed", detail: { files: [{ name: "a.pdf", size: 500 }], error: "저장 실패" } });
      expect(JSON.stringify(a)).not.toContain("JVBER");
    });

    it("PDF 가 없으면 relay 로 가는 메시지에 files 필드가 없다(옛 relay 와도 예전 모양)", async () => {
      const r = await ready();
      const sending = post(app(), { text: "그냥 글" });
      const p = await r.next((m) => m.t === "prompt");
      expect(p).not.toHaveProperty("files");
      r.send({ t: "prompt.result", cmdId: (p as { cmdId: string }).cmdId, ok: true });
      expect((await sending).status).toBe(200);
    });

    it("옛 relay(caps 에 prompt.files 없음)에는 PDF 를 보내지 않고 실패로 알린다 — 글만 조용히 가지 않게", async () => {
      const r = await ready();
      const res = await post(app(), { text: "설계대로", files: [pdf()] });
      expect(res.status).toBe(409);
      expect(((await res.json()) as { message: string }).message).toContain("옛 버전");
      expect(r.got.some((m) => m.t === "prompt")).toBe(false);
      expect(repo.listAudit()[0]).toMatchObject({ action: "cc.prompt.failed", detail: expect.objectContaining({ files: [{ name: "설계서.pdf", mime: "application/pdf", size: 2000 }] }) });
    });
  });

  it("대화 기록: relay 에 쪽을 물어 받아 오고, 모르는 세션은 묻지 않는다", async () => {
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    r.send({ t: "event", seq: 1, at: T(2), ev: { hook: "SessionStart", sessionId: "s10", pane: null, cwd: "/q" } });
    await sleep();
    const reading = cc.transcript("mbp", "s10", { limit: 80, before: 500 });
    const q = (await r.next((m) => m.t === "transcript")) as Extract<CoreToRelay, { t: "transcript" }>;
    expect(q).toMatchObject({ sessionId: "s10", limit: 80, before: 500 });
    const page = { items: [{ kind: "assistant" as const, id: "u1:0", at: T(3), text: "## 끝" }], start: 0, end: 500 };
    r.send({ t: "transcript.result", cmdId: q.cmdId, ok: true, page });
    expect(await reading).toEqual({ ok: true, page });
    expect(await cc.transcript("mbp", "nope", { limit: 10 })).toMatchObject({ ok: false });
    expect(r.got.filter((m) => m.t === "transcript")).toHaveLength(1);
  });

  it("OTTO가 보내는 것은 승인 카드로만", async () => {
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    r.send({ t: "herdr", at: T(1), pane: { pane: "w1:p9", tabId: null, sessionId: "s9", status: "idle", cwd: "/p", title: "시험" } });
    await sleep();
    const thread = repo.createThread();
    const a = await cc.proposePrompt(thread.id, "mbp", "s9", "pnpm test 돌려줘");
    expect(a).toMatchObject({ status: "pending", summary: "Claude Code 세션에 보내기: p · 시험" });
    expect(r.got.some((m) => m.t === "prompt")).toBe(false);
  });

  it("새 세션: 신뢰한 폴더만 카드로 → 승인하면 이름·첫 요청과 함께 relay 로, 감사 로그는 core", async () => {
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    const thread = repo.createThread();
    // 폴더 물음에 한 번씩만 답한다(next 는 이미 받은 것도 찾으므로 답한 것은 건너뛴다)
    const answered = new Set<string>();
    const folders = () =>
      r
        .next((m) => m.t === "session.folders" && !answered.has(m.cmdId))
        .then((m) => {
          const id = (m as { cmdId: string }).cmdId;
          answered.add(id);
          r.send({ t: "session.folders.result", cmdId: id, folders: [{ path: "/p/momo", recent: true }] });
        });
    // 신뢰 안 한 폴더는 카드도 안 올린다
    const bad = cc.proposeStartSession(thread.id, "mbp", "/tmp/x", "a");
    await folders();
    await expect(bad).rejects.toThrow(/신뢰한 폴더가 아닙니다/);
    await expect(cc.proposeStartSession(thread.id, "nohost", "/p/momo")).rejects.toThrow(/연결돼 있지 않습니다/);
    await expect(cc.proposeStartSession(thread.id, "mbp", "/p/momo", "/clear")).rejects.toThrow(/로 시작하지 않아야/);

    const proposing = cc.proposeStartSession(thread.id, "mbp", "/p/momo", "momo-g2-plugin", "G2 플러그인 작업만 맡아 줘");
    await folders();
    const a = await proposing;
    expect(a).toMatchObject({ status: "pending", summary: "Claude Code 새 세션: momo-g2-plugin" });
    expect(r.got.some((m) => m.t === "session.start")).toBe(false);
    const approving = approvals.approve(a.id);
    const m = (await r.next((x) => x.t === "session.start")) as { cmdId: string; cwd: string; name?: string; prompt?: string };
    expect(m).toMatchObject({ cwd: "/p/momo", name: "momo-g2-plugin", prompt: "G2 플러그인 작업만 맡아 줘" });
    r.send({ t: "session.start.result", cmdId: m.cmdId, ok: true, pane: "w1:p30" });
    await sleep();
    r.send({ t: "herdr", at: new Date().toISOString(), pane: { pane: "w1:p30", tabId: "w1:t30", sessionId: "s30", status: "idle", cwd: "/p/momo", title: "" } });
    expect(await approving).toMatchObject({ execStatus: "succeeded", execResult: { text: expect.stringContaining("s30") } });
    expect(repo.listAudit().find((x) => x.action === "cc.session.started")).toMatchObject({ actor: "core", detail: expect.objectContaining({ name: "momo-g2-plugin" }) });
  });

  it("이름 바꾸기: 카드 → 승인하면 세션에 /rename 이름 을 보낸다. 끝난·보기 전용 세션은 거절", async () => {
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    r.send({ t: "herdr", at: T(1), pane: { pane: "w1:p9", tabId: null, sessionId: "s9", status: "working", cwd: "/p", title: "시험" } });
    r.send({ t: "event", seq: 1, at: T(2), ev: { hook: "SessionStart", sessionId: "s10", pane: null, cwd: "/q" } });
    await sleep();
    const thread = repo.createThread();
    await expect(cc.proposeRenameSession(thread.id, "mbp", "s10", "x")).rejects.toThrow(/바꿀 수 없습니다/);
    await expect(cc.proposeRenameSession(thread.id, "mbp", "s9", "줄\n바꿈")).rejects.toThrow();
    const a = await cc.proposeRenameSession(thread.id, "mbp", "s9", "  momo-g2-plugin ");
    expect(a).toMatchObject({ status: "pending", summary: "Claude Code 세션 이름 바꾸기: p · 시험 → momo-g2-plugin" });
    expect(a.detail).toContain("작업 중이라");
    expect(r.got.some((m) => m.t === "prompt")).toBe(false);
    const approving = approvals.approve(a.id);
    const p = (await r.next((m) => m.t === "prompt")) as { cmdId: string; pane: string; text: string };
    expect(p).toMatchObject({ pane: "w1:p9", text: "/rename momo-g2-plugin" });
    r.send({ t: "prompt.result", cmdId: p.cmdId, ok: true });
    expect(await approving).toMatchObject({ execStatus: "succeeded" });
    expect(repo.listAudit().find((x) => x.action === "cc.session.renamed")).toMatchObject({ actor: "core", detail: expect.objectContaining({ from: "시험", to: "momo-g2-plugin" }) });
  });
});

describe("세션 관리(웹에서 이름 바꾸기·닫기)", () => {
  const push = () => new PushService({ repo, secrets: new MemorySecrets(), subject: "https://x" });
  const idle = (pane: string, sessionId: string, status: "idle" | "working" | "done" = "idle") =>
    ({ t: "herdr", at: T(1), pane: { pane, tabId: "w1:t1", sessionId, status, cwd: "/p", title: "시험" } }) as const;

  it("목록 API 는 마지막 요청·답을 앞 300자만 싣는다(DB 원문은 그대로)", async () => {
    const app = ccRoutes({ repo, bus, cc, hub });
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    const ev = { hook: "UserPromptSubmit" as const, sessionId: "s1", pane: "w1:p1", cwd: "/p/momo", prompt: "가".repeat(5000) };
    r.send({ t: "event", seq: 1, at: T(1), ev });
    r.send({ t: "event", seq: 2, at: T(2), ev: { ...ev, hook: "Stop", lastMessage: "짧은 답" } });
    await r.next((m) => m.t === "ack" && m.seq === 2);
    const body = (await (await app.request("/cc/sessions")).json()) as { sessions: { lastPrompt: string; lastMessage: string }[] };
    expect(body.sessions[0]!.lastPrompt).toBe("가".repeat(300) + "…");
    expect(body.sessions[0]!.lastMessage).toBe("짧은 답");
    expect(repo.getCcSession("mbp", "s1")!.lastPrompt).toHaveLength(5000);
  });

  it("이름 바꾸기 API: 한 줄·60자 이내·/ 로 시작 금지를 검사하고, 맞으면 세션에 /rename 이름 (감사 로그 me)", async () => {
    const app = ccRoutes({ repo, bus, cc, hub });
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    r.send(idle("w1:p9", "s9"));
    await sleep();
    const post = (name: unknown) => app.request("/cc/sessions/mbp/s9/rename", { method: "POST", body: JSON.stringify({ name }) });
    for (const bad of ["", "   ", "줄\n바꿈", "/clear", "  /exit", "가".repeat(61), 3]) expect((await post(bad)).status).toBe(400);
    expect(r.got.some((m) => m.t === "prompt")).toBe(false);
    const sending = post("  momo-g2 플러그인 ");
    const p = (await r.next((m) => m.t === "prompt")) as { cmdId: string; pane: string; text: string };
    expect(p).toMatchObject({ pane: "w1:p9", text: "/rename momo-g2 플러그인" });
    r.send({ t: "prompt.result", cmdId: p.cmdId, ok: true });
    expect((await sending).status).toBe(200);
    expect(repo.listAudit()[0]).toMatchObject({ actor: "me", action: "cc.session.renamed", detail: expect.objectContaining({ to: "momo-g2 플러그인" }) });
    // 60자는 검사를 지나고, 없는 세션은 409
    expect((await app.request("/cc/sessions/mbp/nope/rename", { method: "POST", body: JSON.stringify({ name: "가".repeat(60) }) })).status).toBe(409);
    // 권한 대화상자가 떠 있으면 글을 넣지 않는다
    r.send({ t: "event", seq: 1, at: T(3), ev: { hook: "Notification", sessionId: "s9", pane: "w1:p9", cwd: "/p", notificationType: "permission_prompt" } });
    await sleep();
    const res = await post("새 이름");
    expect(res.status).toBe(409);
    expect(((await res.json()) as { message: string }).message).toContain("답을 기다리는 중");
    expect(r.got.filter((m) => m.t === "prompt")).toHaveLength(1);
  });

  it("닫기: 쉬는 세션에 session.exit → 끝나면 목록에서 바로 끝남, 감사 로그(탭 닫음 여부)", async () => {
    const app = ccRoutes({ repo, bus, cc, hub });
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    r.send(idle("w1:p9", "s9", "done"));
    await sleep();
    expect(await (await app.request("/cc/sessions/mbp/s9/close")).json()).toEqual({ ok: true });
    const closing = app.request("/cc/sessions/mbp/s9/close", { method: "POST" });
    const m = (await r.next((x) => x.t === "session.exit")) as Extract<CoreToRelay, { t: "session.exit" }>;
    expect(m.pane).toBe("w1:p9");
    expect(repo.getCcSession("mbp", "s9")!.state).toBe("done");
    r.send({ t: "session.exit.result", cmdId: m.cmdId, ok: true, tabClosed: true });
    const res = await closing;
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, tabClosed: true });
    expect(repo.getCcSession("mbp", "s9")!.state).toBe("ended");
    expect(repo.eventsAfter(0).some((e) => e.type === "cc.session_updated" && (e.data as { state: string }).state === "ended")).toBe(true);
    expect(repo.listAudit()[0]).toMatchObject({ actor: "me", action: "cc.session.closed", detail: expect.objectContaining({ tabClosed: true }) });
    // 끝난 세션은 다시 닫지 않는다
    expect((await app.request("/cc/sessions/mbp/s9/close", { method: "POST" })).status).toBe(409);
  });

  it("relay 가 거절하면(herdr 가 작업 중으로 봄 등) 상태를 바꾸지 않고 실패로 남긴다", async () => {
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    r.send(idle("w1:p9", "s9"));
    await sleep();
    const closing = cc.closeSession("mbp", "s9", "me");
    const m = (await r.next((x) => x.t === "session.exit")) as Extract<CoreToRelay, { t: "session.exit" }>;
    r.send({ t: "session.exit.result", cmdId: m.cmdId, ok: false, error: "작업 중이라 닫지 않았습니다. 먼저 멈추기를 하세요." });
    expect(await closing).toEqual({ ok: false, error: "작업 중이라 닫지 않았습니다. 먼저 멈추기를 하세요." });
    expect(repo.getCcSession("mbp", "s9")!.state).toBe("waiting_input");
    expect(repo.listAudit()[0]).toMatchObject({ action: "cc.session.close_failed" });
  });

  it("작업 중·권한 카드 기다림·팀장 작업 팀원·보기 전용은 relay 에 보내지 않고 막는다", async () => {
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    r.send(idle("w1:p1", "s1", "working"));
    r.send(idle("w1:p2", "s2"));
    r.send(idle("w1:p3", "s3"));
    r.send({ t: "event", seq: 1, at: T(2), ev: { hook: "SessionStart", sessionId: "s10", pane: null, cwd: "/q" } });
    r.send({ t: "perm.request", reqId: "req-00000009", at: new Date().toISOString(), sessionId: "s2", pane: "w1:p2", cwd: "/p", permissionMode: "default", toolName: "Bash", toolInput: { command: "rm -rf build" }, deadline: deadline() });
    await sleep();
    expect(await cc.closeSession("mbp", "s1", "me")).toMatchObject({ ok: false, error: expect.stringContaining("작업 중") });
    expect(await cc.closeSession("mbp", "s2", "me")).toMatchObject({ ok: false, error: expect.stringContaining("카드") });
    expect(await cc.closeSession("mbp", "s10", "me")).toMatchObject({ ok: false, error: expect.stringContaining("보기 전용") });
    expect(await cc.closeSession("mbp", "nope", "me")).toMatchObject({ ok: false });
    expect(r.got.some((m) => m.t === "session.exit")).toBe(false);
    expect(repo.listAudit().filter((a) => a.action === "cc.session.close_failed")).toHaveLength(4);
    // 막힌 세션은 그대로
    expect(["s1", "s2", "s3"].map((id) => repo.getCcSession("mbp", id)!.state)).toEqual(["working", "needs_attention", "waiting_input"]);
  });

  it("막는 조건: 카드 기다림(상태와 상관없이), 작업 중·백그라운드 에이전트(팀원 조건은 10-28 팀장 체계와 함께 없앰)", () => {
    const none = { pendingCards: 0 };
    expect(closeBlock({ state: "waiting_input" }, none)).toBeNull();
    expect(closeBlock({ state: "done" }, none)).toBeNull();
    expect(closeBlock({ state: "error" }, none)).toBeNull();
    expect(closeBlock({ state: "waiting_input" }, { pendingCards: 1 })).toMatch(/카드/);
    expect(closeBlock({ state: "needs_attention" }, none)).toMatch(/카드/);
    expect(closeBlock({ state: "working" }, none)).toMatch(/작업 중/);
    expect(closeBlock({ state: "done", background: 2 }, none)).toMatch(/작업 중/);
  });
});

describe("OTTO 전용 셸", () => {
  it("새 셸을 열고, 출력·입력·크기·떠남이 relay 로 오간다. 감사 로그엔 키 내용 없이 횟수만", async () => {
    const shells = new ShellService({ repo, hub });
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    const seen: ShellEvent[] = [];
    const listener = (e: ShellEvent) => seen.push(e);
    const o = shells.open("mbp", null, { cols: 46, rows: 30 }, "me", listener);
    expect(o).toMatchObject({ ok: true, created: true });
    const id = (o as { shellId: string }).shellId;
    expect(await r.next((m) => m.t === "shell.open")).toEqual({ t: "shell.open", shellId: id, cols: 46, rows: 30 });
    r.send({ t: "shell.output", shellId: id, data: "tkuser ~ % ", replay: false });
    await sleep();
    expect(seen).toEqual([{ kind: "out", data: Buffer.from("tkuser ~ % "), replay: false }]);
    expect(shells.input("mbp", id, "export PW=비밀\r")).toBe(true);
    expect(shells.resize("mbp", id, { cols: 100, rows: 40 })).toBe(true);
    await r.next((m) => m.t === "shell.resize");
    shells.leave("mbp", id, listener);
    await r.next((m) => m.t === "shell.detach");
    expect(shells.input("mbp", id, "x")).toBe(false);
    const audit = repo.listAudit();
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(["cc.shell.started", "cc.shell.viewed"]));
    expect(JSON.stringify(audit)).not.toContain("비밀");
    expect(JSON.stringify(audit.find((a) => a.action === "cc.shell.viewed"))).toContain('"inputs":1');
  });

  it("다른 창에서 같은 셸을 열면 앞 창은 닫히고, 앞 창이 늦게 떠나도 새 창은 그대로. 셸이 끝나면 알린다", async () => {
    const bus = new EventBus(repo);
    const changed: unknown[] = [];
    bus.subscribe((e) => e.type === "cc.shells_changed" && changed.push(e.data));
    const shells = new ShellService({ repo, hub, bus });
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    const a: ShellEvent[] = [];
    const b: ShellEvent[] = [];
    const la = (e: ShellEvent) => a.push(e);
    const lb = (e: ShellEvent) => b.push(e);
    const id = (shells.open("mbp", null, { cols: 80, rows: 24 }, "me", la) as { shellId: string }).shellId;
    expect(shells.open("mbp", id, { cols: 50, rows: 20 }, "me", lb)).toMatchObject({ ok: true, created: false });
    expect(a).toEqual([{ kind: "closed", reason: expect.stringContaining("다른 창") }]);
    shells.leave("mbp", id, la);
    await sleep();
    expect(r.got.filter((m) => m.t === "shell.detach")).toHaveLength(0);
    expect(shells.input("mbp", id, "ls\r")).toBe(true);
    r.send({ t: "shell.exit", shellId: id, code: 0, reason: "셸이 끝났습니다 (코드 0)" });
    await sleep();
    expect(b.at(-1)).toEqual({ kind: "exit", reason: "셸이 끝났습니다 (코드 0)" });
    expect(repo.listAudit().map((x) => x.action)).toContain("cc.shell.ended");
    // 새로 열 때 한 번, 끝날 때 한 번(다시 붙는 건 목록이 안 바뀌니 안 알림) — 웹 사이드바가 목록을 다시 읽는다
    expect(changed).toEqual([{ host: "mbp" }, { host: "mbp" }]);
  });

  it("새 셸은 세션 폴더에서 열 수 있다(폴더는 core 가 아는 세션 것만), 다시 붙을 때는 폴더를 보내지 않는다", async () => {
    const shells = new ShellService({ repo, hub });
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    const o = shells.open("mbp", null, { cols: 80, rows: 24 }, "me", () => {}, "/Users/tkuser/Projects/momo");
    expect(await r.next((m) => m.t === "shell.open")).toMatchObject({ cwd: "/Users/tkuser/Projects/momo" });
    const id = (o as { shellId: string }).shellId;
    shells.open("mbp", id, { cols: 80, rows: 24 }, "me", () => {}, "/tmp");
    await sleep();
    const opens = r.got.filter((m) => m.t === "shell.open");
    expect(opens).toHaveLength(2);
    expect(opens[1]).not.toHaveProperty("cwd");
  });

  it("API: 목록, SSE 로 새 셸 열기(ready → out), 입력·끝내기", async () => {
    const shells = new ShellService({ repo, hub });
    const app = ccRoutes({ repo, bus, cc, hub, shells });
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    const listing = app.request("/cc/shells");
    const q = (await r.next((m) => m.t === "shell.list")) as { cmdId: string };
    r.send({ t: "shell.list.result", cmdId: q.cmdId, shells: [{ shellId: "abcdefgh1234", startedAt: T(1), attached: false, cols: 80, rows: 24 }] });
    expect(await (await listing).json()).toEqual({ hosts: [{ host: "mbp", connected: true, shells: [expect.objectContaining({ shellId: "abcdefgh1234" })] }] });

    const ac = new AbortController();
    const res = await app.request("/cc/shells/mbp/new/stream?cols=46&rows=30", { signal: ac.signal });
    const reader = res.body!.getReader();
    let buf = "";
    const until = async (re: RegExp) => {
      while (!re.test(buf)) {
        const { done, value } = await reader.read();
        if (done) throw new Error(`스트림이 끝남: ${buf}`);
        buf += new TextDecoder().decode(value);
      }
      return buf.match(re)!;
    };
    const ready = JSON.parse((await until(/event: ready\ndata: (.+)\n/))[1]!) as { shellId: string; created: boolean };
    expect(ready.created).toBe(true);
    await r.next((m) => m.t === "shell.open");
    r.send({ t: "shell.output", shellId: ready.shellId, data: "하나 ", replay: false });
    r.send({ t: "shell.output", shellId: ready.shellId, data: "둘", replay: false });
    await until(/둘/);
    expect(buf).toContain("하나 ");
    const post = await app.request(`/cc/shells/mbp/${ready.shellId}/input`, { method: "POST", body: JSON.stringify({ data: "pwd\r" }) });
    expect(post.status).toBe(200);
    expect(await r.next((m) => m.t === "shell.input")).toMatchObject({ data: "pwd\r" });
    expect((await app.request(`/cc/shells/mbp/${ready.shellId}`, { method: "DELETE" })).status).toBe(200);
    expect(await r.next((m) => m.t === "shell.kill")).toMatchObject({ shellId: ready.shellId });
    expect((await app.request("/cc/shells/mbp/new/stream?cols=2&rows=30")).status).toBe(400);
    ac.abort();
    await reader.cancel().catch(() => {});
  });
});

describe("카드 문구", () => {
  it("도구별로 필요한 것만", () => {
    expect(describeTool("Bash", { command: "ls -la" })).toBe("ls -la");
    expect(describeTool("Edit", { file_path: "/a.ts", old_string: "x", new_string: "y" })).toContain("/a.ts");
    expect(describeTool("Read", { file_path: "/a.ts" })).toBe("/a.ts");
  });
});

describe("워크스페이스 이름(W5·W6)", () => {
  // 지금 운영과 같은 모양: 워크스페이스마다 세션 하나, 이름이 모두 "main"
  const wsPane = (ws: string, n: number, workspace?: string) => ({
    pane: `w${n}:p1`,
    tabId: `w${n}:t1`,
    sessionId: `s${n}`,
    status: "idle" as const,
    cwd: `/Users/tkuser/Projects/${ws}`,
    title: "main",
    ...(workspace ? { workspace } : {}),
  });
  type Handler = (args: Record<string, unknown>, extra: unknown) => Promise<{ content: { text: string }[] }>;
  const callTool = async (name: string, args: Record<string, unknown> = {}) => {
    const server = createClaudeCodeServer(cc, "thread-1");
    const t = (server.instance as unknown as { _registeredTools: Record<string, { handler: Handler }> })._registeredTools[name]!;
    return (await t.handler(args, {})).content[0]!.text;
  };

  it("새 relay: 세션 API 에 workspace, OTTO 도구 결과에 「워크스페이스 · 세션」. DB 에는 넣지 않는다", async () => {
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    r.send({ t: "snapshot", at: T(1), available: true, panes: [wsPane("momo", 8, "momo"), wsPane("nanalog", 9, "나나로그")] });
    await sleep();
    const byId = Object.fromEntries(cc.sessions().map((s) => [s.sessionId, s.workspace]));
    expect(byId).toEqual({ s8: "momo", s9: "나나로그" });
    expect(cc.session("mbp", "s9")?.workspace).toBe("나나로그");
    expect(repo.getCcSession("mbp", "s9")).not.toHaveProperty("workspace");

    const list = await callTool("cc_list_sessions");
    expect(list).toContain("] momo · main — host: mbp, session_id: s8");
    expect(list).toContain("] 나나로그 · main — host: mbp, session_id: s9");
    expect(list).toContain("워크스페이스: 나나로그 · 폴더: /Users/tkuser/Projects/nanalog");
    repo.putCcSession({ ...repo.getCcSession("mbp", "s9")!, lastMessage: "끝" });
    expect(await callTool("cc_read_session", { host: "mbp", session_id: "s9" })).toContain('name="나나로그 · main"');
  });

  it("옛 relay(필드 없음) + 새 core → 폴더 이름. 새 relay 가 이름을 알려 주다 빠지면 다시 폴더 이름", async () => {
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    r.send({ t: "herdr", at: T(1), pane: wsPane("nanalog", 9) });
    await sleep();
    expect(cc.session("mbp", "s9")?.workspace).toBeNull();
    expect(cc.displayName(repo.getCcSession("mbp", "s9")!)).toBe("nanalog · main");
    expect(await callTool("cc_list_sessions")).toContain("] nanalog · main — host: mbp");

    r.send({ t: "herdr", at: T(2), pane: wsPane("nanalog", 9, "나나로그") });
    await sleep();
    expect(cc.displayName(repo.getCcSession("mbp", "s9")!)).toBe("나나로그 · main");
    r.send({ t: "herdr", at: T(3), pane: wsPane("nanalog", 9) });
    await sleep();
    expect(cc.displayName(repo.getCcSession("mbp", "s9")!)).toBe("nanalog · main");
  });

  it("이름이 바뀌면(상태 그대로) cc.session_updated 를 한 번 내 웹이 다시 읽게 한다 — 같은 이름이면 안 냄", async () => {
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    r.send({ t: "herdr", at: T(1), pane: wsPane("momo", 8, "momo") });
    await sleep();
    const seen: unknown[] = [];
    bus.subscribe((e) => e.type === "cc.session_updated" && seen.push(e.data));
    r.send({ t: "snapshot", at: T(2), available: true, panes: [wsPane("momo", 8, "momo")] });
    await sleep();
    expect(seen).toEqual([]);
    r.send({ t: "snapshot", at: T(3), available: true, panes: [wsPane("momo", 8, "OTTO 서버")] });
    await sleep();
    expect(seen).toEqual([{ host: "mbp", sessionId: "s8", state: "waiting_input", prevState: "waiting_input", workspace: true }]);
    expect(cc.sessions()[0]!.workspace).toBe("OTTO 서버");
  });

  it("권한 카드·푸시·OTTO에게 보낼 카드에 「워크스페이스 · 세션」", async () => {
    const r = await relay();
    await r.next((m) => m.t === "welcome");
    r.send({ t: "herdr", at: T(1), pane: wsPane("momo", 8, "momo") });
    r.send({ t: "herdr", at: T(1), pane: wsPane("acmeco", 9, "acmeco") });
    await sleep();
    r.send({
      t: "perm.request",
      reqId: "req-00000099",
      at: new Date().toISOString(),
      sessionId: "s9",
      pane: "w9:p1",
      cwd: "/Users/tkuser/Projects/acmeco",
      permissionMode: "default",
      toolName: "Bash",
      toolInput: { command: "pnpm install" },
      deadline: deadline(),
    });
    await sleep();
    const [card] = repo.listPendingCc();
    expect(card!.summary).toBe("Claude Code 권한 · acmeco · main: Bash pnpm install");
    expect(card!.detail).toContain("세션: acmeco · main (w9:p1)");
    const push = new PushService({ repo, secrets: new MemorySecrets(), subject: "https://otto.akadia.app", workspaceOf: (h, id) => cc.workspaceOf(h, id) });
    expect(push.messageFor({ id: 1, ts: "", type: "approval.created", data: { approvalId: card!.id, status: "pending" } })).toMatchObject({
      title: "Claude Code 권한 요청",
      body: "acmeco · main: Bash pnpm install",
    });

    // 끝남 알림(푸시)
    repo.putCcSession({ ...repo.getCcSession("mbp", "s8")!, state: "done", lastMessage: "다 했어요" });
    push.sessionDone = true;
    const done = { id: 2, ts: "", type: "cc.session_updated", data: { host: "mbp", sessionId: "s8", state: "done", prevState: "working" } };
    expect(push.messageFor(done)?.title).toBe("Claude Code 완료 · momo · main");
    // OTTO 보고(Reporter, U30 notify/reporter.ts): 맡은 세션의 끝남 소식에 워크스페이스 이름
    const reporter = new Reporter({ repo, bus, runtime: { isBusy: () => false, send: () => { throw new Error("안 부름"); } } as never, threadId: "t", workspaceOf: (h, id) => cc.workspaceOf(h, id) });
    reporter.onEvent({ id: 3, ts: "", type: "cc.managed", data: { host: "mbp", sessionId: "s8", why: "start" } });
    reporter.onEvent(done);
    expect(reporter.pending[0]!.text).toContain("(Claude Code · momo · main) 작업을 마침");

    // OTTO가 올리는 보내기·이름 바꾸기 카드
    const thread = repo.createThread();
    expect((await cc.proposePrompt(thread.id, "mbp", "s9", "pnpm test")).summary).toBe("Claude Code 세션에 보내기: acmeco · main");
    expect((await cc.proposeRenameSession(thread.id, "mbp", "s8", "g2")).summary).toBe("Claude Code 세션 이름 바꾸기: momo · main → g2");
  });
});
