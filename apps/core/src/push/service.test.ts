import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { MemorySecrets } from "../memory-secrets.ts";
import { PushService, type Sender } from "./service.ts";

let repo: Repo;
let sent: { endpoint: string; payload: unknown; subject: string }[];
let fail: Record<string, number>;

const sender: Sender = async (sub, payload, opts) => {
  if (fail[sub.endpoint]) throw Object.assign(new Error("push 실패"), { statusCode: fail[sub.endpoint] });
  sent.push({ endpoint: sub.endpoint, payload: JSON.parse(payload), subject: opts.vapidDetails!.subject });
};

beforeEach(() => {
  repo = new Repo(openDb(":memory:"));
  sent = [];
  fail = {};
});

const svc = () => new PushService({ repo, secrets: new MemorySecrets(), subject: "https://otto.akadia.app", send: sender });
const sub = (endpoint: string) => repo.upsertPushSubscription({ endpoint, p256dh: "p", auth: "a", label: endpoint });

describe("웹 푸시", () => {
  it("VAPID 키는 한 번 만들어 otto-webpush-vapid 에 저장하고 다시 쓴다", async () => {
    const secrets = new MemorySecrets();
    const a = new PushService({ repo, secrets, subject: "https://x", send: sender });
    const k1 = await a.publicKey();
    const b = new PushService({ repo, secrets, subject: "https://x", send: sender });
    expect(await b.publicKey()).toBe(k1);
    expect(JSON.parse((await secrets.get("otto-webpush-vapid"))!).publicKey).toBe(k1);
  });

  it("모든 기기에 보내고, 없어진 구독(410)은 지운다. subject 는 이메일이 아니라 웹앱 주소", async () => {
    sub("https://push/a");
    sub("https://push/gone");
    sub("https://push/flaky");
    fail = { "https://push/gone": 410, "https://push/flaky": 500 };
    const r = await svc().notify({ title: "t", body: "b", url: "/", tag: "x" });
    expect(r).toEqual({ sent: 1, failed: 2 });
    expect(sent[0]).toMatchObject({ endpoint: "https://push/a", subject: "https://otto.akadia.app" });
    expect(repo.listPushSubscriptions().map((s) => [s.endpoint, s.failures])).toEqual([
      ["https://push/a", 0],
      ["https://push/flaky", 1],
    ]);
  });

  it("알림 대상: 새 승인 요청, (켰을 때만) 세션 완료", () => {
    const p = svc();
    const a = repo.createApproval({ source: "cc", threadId: null, action: "claude_code.permission", summary: "Claude Code 권한 · proj: Bash pnpm install", detail: "", payload: { danger: true }, ttlMs: 60_000, auto: false });
    const ev = (type: string, data: unknown) => ({ id: 1, ts: "", type, data });
    expect(p.messageFor(ev("approval.created", { approvalId: a.id, status: "pending" }))).toMatchObject({
      title: "⚠ Claude Code 권한 요청",
      body: "proj: Bash pnpm install",
      url: "/#/workshop/approvals",
    });
    expect(p.messageFor(ev("approval.created", { approvalId: a.id, status: "auto_approved" }))).toBeNull();
    const b = repo.createApproval({ source: "cc", threadId: null, action: "claude_code.permission", summary: "Claude Code 권한 · proj: Bash ls", detail: "", payload: { host: "mbp", sessionId: "s1" }, ttlMs: 60_000, auto: false });
    expect(p.messageFor(ev("approval.created", { approvalId: b.id, status: "pending" }))).toMatchObject({ url: "/#/workshop/session/mbp/s1" });

    repo.putCcSession({
      host: "mbp", sessionId: "s1", pane: "w1:p1", tabId: null, title: "오토", cwd: "/p", state: "done", stateAt: "x",
      lastPrompt: null, lastPromptAt: null, lastMessage: "테스트 49개 통과", lastMessageAt: "x", lastError: null,
      viaHerdr: true, startedAt: "x", updatedAt: "x", endedAt: null,
    });
    const done = ev("cc.session_updated", { host: "mbp", sessionId: "s1", state: "done", prevState: "working" });
    expect(p.messageFor(done)).toBeNull();
    p.sessionDone = true;
    expect(p.messageFor(done)).toMatchObject({ title: "Claude Code 완료 · p · 오토", body: "테스트 49개 통과", url: "/#/workshop/session/mbp/s1" });
    expect(p.messageFor({ ...done, data: { host: "mbp", sessionId: "s1", state: "done", prevState: "done" } })).toBeNull();
    // OTTO 보고는 알림 엔진이 받는다(U30 — notify/engine.test.ts)
    expect(p.messageFor(ev("otto.report", { preview: "작업 #5 끝냈어요" }))).toBeNull();
    // 일반 승인 요청은 「OTTO 승인 요청」
    const g = repo.createApproval({ source: "agent", threadId: null, action: "google.gmail_send", summary: "메일 보내기", detail: "", payload: {}, ttlMs: 60_000, auto: false });
    expect(p.messageFor(ev("approval.created", { approvalId: g.id, status: "pending" }))).toMatchObject({ title: "OTTO 승인 요청", url: "/#/workshop/approvals" });
    // 대화에서 난 승인은 그 대화가 시트로 열리는 주소
    const th = repo.createThread("대화");
    const t = repo.createApproval({ source: "agent", threadId: th.id, action: "google.gmail_send", summary: "메일 보내기", detail: "", payload: {}, ttlMs: 60_000, auto: false });
    expect(p.messageFor(ev("approval.created", { approvalId: t.id, status: "pending" }))).toMatchObject({ url: `/#/today?thread=${encodeURIComponent(th.id)}` });
    // G2 끊김은 설정의 G2 글라스 묶음으로
    expect(p.messageFor(ev("g2.stream_lost", { reason: "silent", glasses: "connected" }))).toMatchObject({ tag: "g2-lost", url: "/#/heard/mics" });
    // 새 마이크 연결 요청(O-25): 「허용」 단추는 그 기기의 지금 요청을 허용(번호는 다시 요청할 때마다 바뀐다)
    expect(p.messageFor(ev("g2.pair_requested", { deviceId: "ext-12345678", code: "4821", kind: "external", name: "작업실 맥" }))).toEqual({
      title: "새 마이크가 연결을 기다려요",
      body: "작업실 맥 · 번호 4821. 허용하면 OTTO 가 이 마이크로 들을 수 있어요.",
      url: "/#/heard/mics",
      tag: "g2-pair-ext-12345678",
      actions: [{ action: "approve", title: "허용", post: "/api/g2/mics/ext-12345678/approve" }],
    });
  });
});

describe("core 알림 주소에 모모 꼴이 남지 않는다", () => {
  it("apps/core/src 의 시험 밖 파일에 옛 주소 글자가 없다", () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), "..");
    const bad = ["/#/cc/", "/#/g2", "/#/approvals", "/#/t/", "/#/sessions/", "/#/news"];
    const hits: string[] = [];
    const walk = (d: string) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const f = join(d, e.name);
        if (e.isDirectory()) walk(f);
        else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) {
          const src = readFileSync(f, "utf8");
          for (const b of bad) if (src.includes(b)) hits.push(`${f}: ${b}`);
        }
      }
    };
    walk(root);
    expect(hits).toEqual([]);
  });
});
