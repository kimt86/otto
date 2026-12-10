// 세션 폴더 읽기 중 파일 탭(O-24) 밖에 남은 것: 프로젝트 대표 이미지(…/icon)·OTTO 도구(repoDir·repoFile)·content-disposition. 실제 WebSocket 가짜 relay.
// 파일 탭 API 는 files.test.ts.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CcPolicyFile } from "@otto/connector-claude-code";
import { type CoreToRelay, type RelayToCore } from "@otto/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApprovalService } from "../approvals/service.ts";
import { ccRoutes, contentDisposition } from "../api/cc.ts";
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
const SID2 = "1b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const CAPS = ["prompt.files", "prompt.anyfile", "status.doc", "refresh", "cc.live", "cc.commands", "docs", "files"];

let repo: Repo;
let hub: RelayHub;
let cc: CcService;
let port: number;
let logs: string[];
const open: WebSocket[] = [];

beforeEach(async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "momo-docs-core-"));
  writeFileSync(path.join(dir, "policy.yaml"), "auto_approve: []\n");
  writeFileSync(path.join(dir, "cc.yaml"), "auto_allow:\n  tools: [Read]\n");
  repo = new Repo(openDb(":memory:"));
  const bus = new EventBus(repo);
  logs = [];
  hub = new RelayHub(repo, (m) => logs.push(m));
  const approvals = new ApprovalService({ repo, bus, policy: new PolicyFile(path.join(dir, "policy.yaml")) });
  cc = new CcService({ repo, bus, hub, approvals, policy: new CcPolicyFile(path.join(dir, "cc.yaml")) });
  repo.createHost("mbp", hashToken(TOKEN));
  port = await hub.listen(0);
});

afterEach(() => {
  for (const ws of open.splice(0)) ws.close();
  hub.close();
});

const sleep = (ms = 40) => new Promise((r) => setTimeout(r, ms));
const at = new Date(Date.UTC(2026, 9, 26, 3, 0, 0)).toISOString();
const routes = () => ccRoutes({ repo, bus: new EventBus(repo), cc, hub });
const herdrPane = (sessionId: string, pane: string, cwd: string) => ({ pane, tabId: null, sessionId, status: "idle" as const, cwd, title: "시험" });
type DocsAsk = Extract<CoreToRelay, { t: "docs.dir" | "docs.read" | "docs.icon" }>;

async function relay(caps: string[] | undefined = CAPS) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`);
  open.push(ws);
  const got: CoreToRelay[] = [];
  ws.addEventListener("message", (e) => got.push(JSON.parse(String(e.data)) as CoreToRelay));
  await new Promise((r) => ws.addEventListener("open", r));
  const send = (m: RelayToCore) => ws.send(JSON.stringify(m));
  send({ t: "hello", protocol: 1, host: "mbp", token: TOKEN, version: "0.1.0", epoch: "epoch-aaaa", ...(caps ? { caps } : {}) });
  while (!got.some((m) => m.t === "welcome")) await sleep(5);
  const asks = () => got.filter((m) => m.t.startsWith("docs.")) as DocsAsk[];
  const nth = async (n: number) => {
    while (asks().length < n) await sleep(5);
    return asks()[n - 1]!;
  };
  r = { got, send, asks, nth, ws };
  return r;
}
let r: { got: CoreToRelay[]; send: (m: RelayToCore) => void; asks: () => DocsAsk[]; nth: (n: number) => Promise<DocsAsk>; ws: WebSocket };

async function withSessions(caps?: string[]) {
  const x = await relay(caps);
  x.send({ t: "herdr", at, pane: herdrPane(SID, "w1:p1", "/p/momo") });
  x.send({ t: "herdr", at, pane: herdrPane(SID2, "w1:p2", "/p/momo/apps") });
  await sleep();
  return x;
}

describe("content-disposition", () => {
  it("따옴표·세미콜론·한글을 안전하게", () => {
    expect(contentDisposition('a"b;c.png', false)).toBe(`inline; filename="a_b_c.png"; filename*=UTF-8''a%22b%3Bc.png`);
    expect(contentDisposition("그림(1).png", true)).toBe(`attachment; filename="__(1).png"; filename*=UTF-8''%EA%B7%B8%EB%A6%BC%281%29.png`);
  });
});

describe("GET …/icon(프로젝트 대표 이미지)", () => {
  it("relay 에 한 번 묻고 { path } — 같은 폴더는 기억, 없으면 null, files.icon 을 모르는 relay 는 묻지 않고 409", async () => {
    await withSessions([...CAPS, "files.icon"]);
    const app = routes();
    const a = app.request(`/cc/sessions/mbp/${SID}/icon`);
    const q = await r.nth(1);
    expect(q).toEqual({ t: "docs.icon", cmdId: q.cmdId, cwd: "/p/momo" });
    r.send({ t: "docs.icon.result", cmdId: q.cmdId, ok: true, path: "apps/web/public/icons/icon-192.png" });
    expect(await (await a).json()).toEqual({ path: "apps/web/public/icons/icon-192.png" });
    expect(await (await app.request(`/cc/sessions/mbp/${SID}/icon`)).json()).toEqual({ path: "apps/web/public/icons/icon-192.png" });
    const b = app.request(`/cc/sessions/mbp/${SID2}/icon`);
    const q2 = await r.nth(2);
    r.send({ t: "docs.icon.result", cmdId: q2.cmdId, ok: true });
    expect(await (await b).json()).toEqual({ path: null });
    await sleep(20);
    expect(r.asks()).toHaveLength(2);
    expect((await app.request(`/cc/sessions/mbp/모름/icon`)).status).toBe(400);
  });

  it("옛 relay(files.icon 없음)는 409 old_relay", async () => {
    await withSessions();
    const res = await routes().request(`/cc/sessions/mbp/${SID}/icon`);
    expect([res.status, ((await res.json()) as { error: string }).error]).toEqual([409, "old_relay"]);
    expect(r.asks()).toHaveLength(0);
  });
});

describe("OTTO 도구 cc_list_files·cc_read_file 의 서비스(repoDir·repoFile, 10-28)", () => {
  it("folder 를 뿌리(cwd)로 relay 에 묻는다 — folder 로 시작하는 절대 경로는 상대 경로로, ./·끝 / 정리", async () => {
    await withSessions();
    const a = cc.repoFile("mbp", "/Users/a/Projects/demo/", "/Users/a/Projects/demo/docs/parts/sessions.md");
    const q = await r.nth(1);
    expect(q).toEqual({ t: "docs.read", cmdId: q.cmdId, cwd: "/Users/a/Projects/demo", path: "docs/parts/sessions.md" });
    r.send({ t: "docs.read.result", cmdId: q.cmdId, ok: true, status: "ok", text: "# 세션\n", size: 8 });
    expect(await a).toMatchObject({ ok: true, status: "ok", text: "# 세션\n" });
    const b = cc.repoDir("mbp", "/Users/a/Projects/demo", "./docs/");
    const q2 = await r.nth(2);
    expect(q2).toMatchObject({ t: "docs.dir", cwd: "/Users/a/Projects/demo", path: "docs" });
    r.send({ t: "docs.dir.result", cmdId: q2.cmdId, ok: true, entries: [] });
    expect(await b).toMatchObject({ ok: true, status: "ok", entries: [] });
  });

  it("거절(relay 에 묻지 않음): folder 밖 절대 경로·상대 folder·.git·비밀 이름·빈 파일 경로·끊긴 호스트", async () => {
    await withSessions();
    expect(await cc.repoFile("mbp", "/Users/a/Projects/demo", "/etc/passwd")).toMatchObject({ ok: false, error: expect.stringContaining("folder 밖") });
    expect(await cc.repoFile("mbp", "demo", "a.md")).toMatchObject({ ok: false, error: expect.stringContaining("절대 경로") });
    expect(await cc.repoFile("mbp", "/Users/a/Projects/demo", ".git/config")).toMatchObject({ ok: false, error: ".git 안은 열지 않습니다" });
    expect(await cc.repoFile("mbp", "/Users/a/Projects/demo", ".env")).toMatchObject({ ok: false, error: expect.stringContaining("비밀값") });
    expect(await cc.repoFile("mbp", "/Users/a/Projects/demo", "../x")).toMatchObject({ ok: false });
    expect(await cc.repoFile("mbp", "/Users/a/Projects/demo", "")).toMatchObject({ ok: false, error: expect.stringContaining("파일 경로가 없다") });
    expect(await cc.repoDir("nohost", "/Users/a/Projects/demo", "")).toMatchObject({ ok: false, error: expect.stringContaining("연결돼 있지 않다") });
    await sleep(20);
    expect(r.asks()).toHaveLength(0);
  });
});

