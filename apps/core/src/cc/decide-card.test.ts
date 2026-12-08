// 세션 결정 질문 카드(2026-10-27) — 실제 WebSocket 가짜 relay 로: Stop 의 마지막 답 → 카드, 답 → 그 세션에 글, 새 요청·끝남 → 거둠.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CcPolicyFile } from "@otto/connector-claude-code";
import type { CoreToRelay, RelayToCore } from "@otto/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApprovalService } from "../approvals/service.ts";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { PolicyFile } from "../policy/policy.ts";
import { hashToken, RelayHub } from "./hub.ts";
import { ACTION_DECIDE, CcService, type DecidePayload } from "./service.ts";

const TOKEN = "t".repeat(43);
let repo: Repo;
let hub: RelayHub;
let approvals: ApprovalService;
let cc: CcService;
let port: number;
const open: WebSocket[] = [];

beforeEach(async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "momo-decide-"));
  writeFileSync(path.join(dir, "policy.yaml"), "auto_approve: [claude_code.decide]\n");
  writeFileSync(path.join(dir, "cc.yaml"), "auto_allow:\n  tools: [Read]\n");
  repo = new Repo(openDb(":memory:"));
  const bus = new EventBus(repo);
  hub = new RelayHub(repo, () => {});
  approvals = new ApprovalService({ repo, bus, policy: new PolicyFile(path.join(dir, "policy.yaml")) });
  cc = new CcService({ repo, bus, hub, approvals, policy: new CcPolicyFile(path.join(dir, "cc.yaml")) });
  repo.createHost("mbp", hashToken(TOKEN));
  port = await hub.listen(0);
});

afterEach(() => {
  for (const ws of open.splice(0)) ws.close();
  hub.close();
});

async function relay() {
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
  send({ t: "hello", protocol: 1, host: "mbp", token: TOKEN, version: "0.1.0", epoch: "epoch-aaaa" });
  await next((m) => m.t === "welcome");
  return { got, send, next };
}

const T = (s: number) => new Date(Date.UTC(2026, 9, 27, 3, 0, s)).toISOString();
const REPORT = "끝냈습니다.\n\n**정해 주실 것**\n1. 배포할까요? 추천은 지금 배포입니다.\n2. 폭은 몇 px 로 할까\n";
const pendingDecide = () => repo.listPendingCc("mbp").filter((a) => a.action === ACTION_DECIDE);

async function setup() {
  const r = await relay();
  r.send({ t: "herdr", at: T(0), pane: { pane: "w1:p1", tabId: null, sessionId: "s1", status: "idle", cwd: "/p/momo", title: "main", workspace: "momo" } });
  let seq = 0;
  const hook = async (ev: Record<string, unknown>, at: number) => {
    seq++;
    r.send({ t: "event", seq, at: T(at), ev: { sessionId: "s1", pane: "w1:p1", cwd: "/p/momo", ...ev } as never });
    const want = seq;
    await r.next((m) => m.t === "ack" && m.seq === want);
  };
  return { r, hook };
}

describe("세션 결정 질문 카드", () => {
  it("Stop 의 마지막 답에 「정해 주실 것」이 있으면 카드(정책 auto_approve 에 있어도 기다림), 같은 답이 또 와도 하나", async () => {
    const { hook } = await setup();
    await hook({ hook: "UserPromptSubmit", prompt: "해 줘" }, 1);
    await hook({ hook: "Stop", lastMessage: REPORT }, 2);
    const [a, ...rest] = pendingDecide();
    expect(rest).toHaveLength(0);
    expect(a).toMatchObject({ source: "cc", status: "pending", summary: "Claude Code 질문 · momo · main: 배포할까요? (외 1개)" });
    const p = a!.payload as DecidePayload;
    expect(p.questions.map((q) => q.question)).toEqual(["1. 배포할까요?", "2. 폭은 몇 px 로 할까"]);
    expect(p.questions[0]!.options.map((o) => o.label)).toEqual(["추천대로", "네", "아니요", "나중에"]);
    await hook({ hook: "Stop", lastMessage: REPORT }, 3);
    expect(pendingDecide()).toHaveLength(1);
    // 결정 칸이 없는 답이면 카드 없음
    await hook({ hook: "UserPromptSubmit", prompt: "다음" }, 4);
    await hook({ hook: "Stop", lastMessage: "다 했습니다." }, 5);
    expect(pendingDecide()).toHaveLength(0);
  });

  it("답하면 번호를 붙인 글이 그 세션으로(감사 로그 actor me), 모두 「나중에」면 거절", async () => {
    const { r, hook } = await setup();
    await hook({ hook: "Stop", lastMessage: REPORT }, 1);
    const a = pendingDecide()[0]!;
    const qs = (a.payload as DecidePayload).questions;
    await expect(approvals.approve(a.id, { answers: { [qs[0]!.question]: "나중에", [qs[1]!.question]: "나중에" } })).rejects.toThrow("나중에");
    const done = approvals.approve(a.id, { answers: { [qs[0]!.question]: "추천대로", [qs[1]!.question]: "320px" } });
    const prompt = (await r.next((m) => m.t === "prompt")) as Extract<CoreToRelay, { t: "prompt" }>;
    expect(prompt.text).toContain("1. 배포할까요?\n   → 추천대로(지금 배포)");
    expect(prompt.text).toContain("2. 폭은 몇 px 로 할까\n   → 320px");
    r.send({ t: "prompt.result", cmdId: prompt.cmdId, ok: true });
    expect(await done).toMatchObject({ status: "approved", execStatus: "succeeded" });
    expect(repo.listAudit().some((x) => x.action === "cc.prompt.sent" && x.actor === "me")).toBe(true);
  });

  it("세션에 새 요청이 가거나(터미널에서 직접 답함) 새 답이 오면 지난 카드는 거둔다. relay 끊김·core 재시작엔 남긴다", async () => {
    const { hook } = await setup();
    await hook({ hook: "Stop", lastMessage: REPORT }, 1);
    const first = pendingDecide()[0]!;
    await hook({ hook: "Stop", lastMessage: REPORT.replace("320", "").replace("배포할까요?", "올릴까요?") }, 2);
    expect(repo.getApproval(first.id)!.status).toBe("withdrawn");
    expect(pendingDecide()).toHaveLength(1);
    cc.hostDown("mbp");
    cc.recover();
    expect(pendingDecide()).toHaveLength(1);
    await hook({ hook: "UserPromptSubmit", prompt: "1번은 해" }, 3);
    expect(pendingDecide()).toHaveLength(0);
  });

  it("herdr 밖(보기 전용) 세션은 카드를 만들지 않는다(답을 보낼 길이 없음)", async () => {
    const r = await relay();
    r.send({ t: "event", seq: 1, at: T(1), ev: { hook: "Stop", sessionId: "s7", pane: null, cwd: "/p/x", lastMessage: REPORT } as never });
    await r.next((m) => m.t === "ack" && m.seq === 1);
    expect(pendingDecide()).toHaveLength(0);
  });
});

describe("칸 머리 없이 묻고 끝난 답(10-28): 모델이 가른 결정 카드", () => {
  const ASKED = "배포 준비를 마쳤습니다. 시험 1700개 통과했고 웹 빌드만 하면 됩니다.\n\n운영 배포 승인을 여쭙니다.";
  const flush = () => new Promise((r) => setTimeout(r, 20));
  it("낌새가 있으면 모델에게 묻고, 기다린다고 하면 카드(설명에 「OTTO가 읽고 고른 것」, 감사 로그)", async () => {
    const asked: string[] = [];
    cc.setDecideAsk(async (m) => (asked.push(m), [{ question: "운영에 배포할까요?", detail: "시험 통과·웹 빌드만 남음", rec: null, yesNo: true }]));
    const { hook } = await setup();
    await hook({ hook: "Stop", lastMessage: ASKED }, 1);
    await flush();
    expect(asked).toEqual([ASKED]);
    const [a] = pendingDecide();
    expect(a).toMatchObject({ summary: "Claude Code 질문 · momo · main: 운영에 배포할까요?" });
    expect(a!.detail).toContain("세션이 묻고 끝난 답을 OTTO가 읽고 고른 것");
    expect((a!.payload as DecidePayload).questions[0]!.options.map((o) => o.label)).toEqual(["네", "아니요", "나중에"]);
    expect(repo.listAudit().some((x) => x.action === "cc.decide.inferred")).toBe(true);
  });

  it("모델이 기다리지 않는다고 하면 카드 없음, 낌새가 없거나 백그라운드 작업 중이면 모델을 부르지 않는다", async () => {
    const asked: string[] = [];
    cc.setDecideAsk(async (m) => (asked.push(m), []));
    const { hook } = await setup();
    await hook({ hook: "Stop", lastMessage: ASKED }, 1);
    await flush();
    expect(asked).toHaveLength(1);
    expect(pendingDecide()).toHaveLength(0);
    await hook({ hook: "UserPromptSubmit", prompt: "다음" }, 2);
    await hook({ hook: "Stop", lastMessage: "다 했습니다. 시험도 통과했습니다." }, 3);
    await hook({ hook: "UserPromptSubmit", prompt: "또" }, 4);
    await hook({ hook: "Stop", lastMessage: "구현 에이전트가 도는 중입니다. 끝나면 배포 승인을 여쭙겠습니다?", background: [{ type: "subagent", status: "running", description: "x" }] }, 5);
    await flush();
    expect(asked).toHaveLength(1);
  });

  it("묻는 사이 세션이 새 요청을 받았으면 카드를 올리지 않는다, 칸 머리가 있으면 모델을 부르지 않는다", async () => {
    let release: () => void = () => {};
    const asked: string[] = [];
    cc.setDecideAsk((m) => {
      asked.push(m);
      return new Promise((res) => (release = () => res([{ question: "배포할까요?", detail: "", rec: null, yesNo: true }])));
    });
    const { hook } = await setup();
    await hook({ hook: "Stop", lastMessage: ASKED }, 1);
    await hook({ hook: "UserPromptSubmit", prompt: "배포해" }, 2);
    release();
    await flush();
    expect(pendingDecide()).toHaveLength(0);
    await hook({ hook: "Stop", lastMessage: REPORT }, 3);
    await flush();
    expect(asked).toHaveLength(1);
    expect(pendingDecide()).toHaveLength(1);
  });
});
