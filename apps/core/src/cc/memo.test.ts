// 세션 메모 파일 API(11-26): GET …/memos · GET/PUT/DELETE …/memos/file · POST …/memos/rename → relay memo. 실제 WebSocket 가짜 relay.
// core 가 아는 세션 폴더로 보내고, 옛 relay(cc.memo 없음)는 409, 이름 형식이 틀리면 relay 에 묻지 않고 400, 감사 로그에는 내용이 없다.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CcPolicyFile } from "@otto/connector-claude-code";
import { type CoreToRelay, type RelayToCore } from "@otto/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApprovalService } from "../approvals/service.ts";
import { ccRoutes } from "../api/cc.ts";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { MemorySecrets } from "../memory-secrets.ts";
import { PolicyFile } from "../policy/policy.ts";
import { PushService } from "../push/service.ts";
import { hashToken, RelayHub } from "./hub.ts";
import { CcService } from "./service.ts";

const TOKEN = "t".repeat(43);
const SID = "0b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const SHA = "a".repeat(64);
const SHA2 = "b".repeat(64);
const at = new Date(Date.UTC(2026, 10, 26, 3, 0, 0)).toISOString();
type MemoAsk = Extract<CoreToRelay, { t: "memo" }>;

let repo: Repo;
let hub: RelayHub;
let cc: CcService;
let port: number;
const open: WebSocket[] = [];

beforeEach(async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "momo-memo-core-"));
  writeFileSync(path.join(dir, "policy.yaml"), "auto_approve: []\n");
  writeFileSync(path.join(dir, "cc.yaml"), "auto_allow:\n  tools: [Read]\n");
  repo = new Repo(openDb(":memory:"));
  const bus = new EventBus(repo);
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

const sleep = (ms = 40) => new Promise((res) => setTimeout(res, ms));
const routes = () => ccRoutes({ repo, bus: new EventBus(repo), cc, hub });

async function relay(caps: string[]) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`);
  open.push(ws);
  const got: CoreToRelay[] = [];
  ws.addEventListener("message", (e) => got.push(JSON.parse(String(e.data)) as CoreToRelay));
  await new Promise((res) => ws.addEventListener("open", res));
  const send = (m: RelayToCore) => ws.send(JSON.stringify(m));
  send({ t: "hello", protocol: 1, host: "mbp", token: TOKEN, version: "0.1.0", epoch: "epoch-aaaa", caps });
  while (!got.some((m) => m.t === "welcome")) await sleep(5);
  send({ t: "herdr", at, pane: { pane: "w1:p1", tabId: null, sessionId: SID, status: "idle", cwd: "/p/momo/apps", title: "시험" } });
  await sleep();
  const asks = () => got.filter((m) => m.t === "memo") as MemoAsk[];
  const nth = async (n: number) => {
    while (asks().length < n) await sleep(5);
    return asks()[n - 1]!;
  };
  return { send, asks, nth };
}

const json = (body: unknown) => ({ headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("세션 메모 파일 API", () => {
  it("목록·읽기·저장·이름 바꾸기·휴지통을 세션 폴더로 relay 에 보내고 답을 그대로 준다", async () => {
    const r = await relay(["cc.memo"]);
    const app = routes();
    const base = `/cc/sessions/mbp/${SID}/memos`;

    const l = app.request(base);
    const q1 = await r.nth(1);
    expect(q1).toEqual({ t: "memo", cmdId: q1.cmdId, cwd: "/p/momo/apps", op: "list" });
    r.send({ t: "memo.result", cmdId: q1.cmdId, ok: true, status: "ok", items: [{ name: "할 일.md", size: 3, mtime: at }] });
    expect(await (await l).json()).toEqual({ status: "ok", items: [{ name: "할 일.md", size: 3, mtime: at }] });

    const g = app.request(`${base}/file?name=${encodeURIComponent("할 일.md")}`);
    const q2 = await r.nth(2);
    expect(q2).toMatchObject({ op: "read", name: "할 일.md" });
    r.send({ t: "memo.result", cmdId: q2.cmdId, ok: true, status: "ok", name: "할 일.md", text: "# a", size: 3, mtime: at, sha256: SHA });
    expect(await (await g).json()).toEqual({ status: "ok", name: "할 일.md", text: "# a", size: 3, mtime: at, sha256: SHA });

    const w = app.request(`${base}/file`, { method: "PUT", ...json({ name: "새 메모.md", text: "SECRET 비밀 글", base: null }) });
    const q3 = await r.nth(3);
    expect(q3).toMatchObject({ op: "write", name: "새 메모.md", text: "SECRET 비밀 글", base: null });
    r.send({ t: "memo.result", cmdId: q3.cmdId, ok: true, status: "ok", name: "새 메모.md", size: 18, mtime: at, sha256: SHA2 });
    expect(await (await w).json()).toMatchObject({ status: "ok", sha256: SHA2 });

    const w2 = app.request(`${base}/file`, { method: "PUT", ...json({ name: "새 메모.md", text: "또", base: SHA }) });
    const q4 = await r.nth(4);
    r.send({ t: "memo.result", cmdId: q4.cmdId, ok: true, status: "conflict", sha256: SHA2, size: 18, mtime: at });
    expect(await (await w2).json()).toEqual({ status: "conflict", sha256: SHA2, size: 18, mtime: at });

    const rn = app.request(`${base}/rename`, { method: "POST", ...json({ name: "새 메모.md", to: "이름.md" }) });
    const q5 = await r.nth(5);
    expect(q5).toMatchObject({ op: "rename", name: "새 메모.md", to: "이름.md" });
    r.send({ t: "memo.result", cmdId: q5.cmdId, ok: true, status: "exists" });
    expect(await (await rn).json()).toEqual({ status: "exists" });

    const d = app.request(`${base}/file?name=${encodeURIComponent("이름.md")}`, { method: "DELETE" });
    const q6 = await r.nth(6);
    expect(q6).toMatchObject({ op: "trash", name: "이름.md" });
    r.send({ t: "memo.result", cmdId: q6.cmdId, ok: true, status: "ok" });
    expect(await (await d).json()).toEqual({ status: "ok" });

    const audit = repo.listAudit(50).filter((a) => a.action.startsWith("cc.memo"));
    expect(audit.map((a) => a.action).sort()).toEqual(["cc.memo.create", "cc.memo.rename.rejected", "cc.memo.trash", "cc.memo.write.rejected"]);
    expect(audit.find((a) => a.action === "cc.memo.create")!.detail).toEqual({ name: "새 메모.md", bytes: 17, sha256: SHA2 });
    expect(JSON.stringify(audit)).not.toMatch(/SECRET|비밀 글/);
  });

  it("이름 형식이 틀리면 relay 에 묻지 않고 400, 옛 relay 는 409 old_relay, 모르는 세션 404", async () => {
    const r = await relay(["docs", "files"]);
    const app = routes();
    const base = `/cc/sessions/mbp/${SID}/memos`;
    for (const name of ["../x.md", "a.txt", ".h.md", "a/b.md"]) {
      expect((await app.request(`${base}/file`, { method: "PUT", ...json({ name, text: "x", base: null }) })).status).toBe(400);
      expect((await app.request(`${base}/file?name=${encodeURIComponent(name)}`)).status).toBe(400);
    }
    expect((await app.request(`${base}/rename`, { method: "POST", ...json({ name: "a.md", to: "b" }) })).status).toBe(400);
    const old = await app.request(base);
    expect([old.status, ((await old.json()) as { error: string }).error]).toEqual([409, "old_relay"]);
    expect((await app.request(`/cc/sessions/mbp/${"9".repeat(8)}-1c2d-4e5f-8a9b-0c1d2e3f4a5b/memos`)).status).toBe(404);
    await sleep(20);
    expect(r.asks()).toHaveLength(0);
  });
});
