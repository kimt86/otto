// 문서 탭 API(3차 D): GET …/docs · …/docs/file?path= · …/docs/raw?path=&download=1. 실제 WebSocket 가짜 relay.
// cwd 는 core 가 아는 세션 폴더, 호스트·폴더별 60초 캐시(?fresh=1 다시 읽기), 옛 relay 409, 모르는·끝난 세션 404,
// 경로 모양이 틀리면 relay 에 묻지 않고 denied, 원본은 2MB 조각을 이어 흘려보내고 4개 헤더, 조각 사이에 바뀌면 끊는다.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CcPolicyFile } from "@otto/connector-claude-code";
import { type CoreToRelay, type DocItem, type RelayToCore } from "@otto/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApprovalService } from "../approvals/service.ts";
import { ccRoutes, contentDisposition } from "../api/cc.ts";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { MemorySecrets } from "../memory-secrets.ts";
import { PolicyFile } from "../policy/policy.ts";
import { PushService } from "../push/service.ts";
import { hashToken, LIVE_OLD_RELAY, RelayHub } from "./hub.ts";
import { CcService, DOCS_CACHE_MS } from "./service.ts";

const TOKEN = "t".repeat(43);
const SID = "0b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const SID2 = "1b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const CAPS = ["prompt.files", "prompt.anyfile", "status.doc", "refresh", "cc.live", "cc.commands", "docs", "files"];
const ITEM: DocItem = { path: "CLAUDE.md", kind: "rule", size: 10, mtime: "2026-10-26T00:00:00.000Z", date: null, title: "규칙", summary: null, mime: "text/markdown", binary: false };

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
type DocsAsk = Extract<CoreToRelay, { t: "docs.list" | "docs.read" | "docs.raw" | "docs.icon" }>;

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

/** 원본 조각을 바로 답하는 가짜 relay: data 를 chunk 바이트씩 */
function serveRaw(data: Buffer, chunk: number, o: { mtimeAfter?: number } = {}) {
  let n = 0;
  const seen = new Set<string>();
  const t = setInterval(() => {
    for (const q of r.asks()) {
      if (q.t !== "docs.raw" || seen.has(q.cmdId)) continue;
      seen.add(q.cmdId);
      n++;
      const part = data.subarray(q.offset, q.offset + chunk);
      const mtime = o.mtimeAfter !== undefined && n > o.mtimeAfter ? "2026-10-26T09:00:00.000Z" : "2026-10-26T00:00:00.000Z";
      r.send({ t: "docs.raw.result", cmdId: q.cmdId, ok: true, chunk: part.toString("base64"), size: data.length, mtime, done: q.offset + part.length >= data.length });
    }
  }, 3);
  return () => clearInterval(t);
}

describe("GET …/docs", () => {
  it("core 가 아는 세션 폴더로 묻고 { items } — 감사 로그·로그 없음, 60초 기억(같은 폴더), ?fresh=1 은 다시 읽음", async () => {
    await withSessions();
    const auditBefore = repo.listAudit(500).length;
    const logBefore = logs.length;
    const res = routes().request(`/cc/sessions/mbp/${SID}/docs?cwd=/etc`);
    const q = await r.nth(1);
    expect(q).toEqual({ t: "docs.list", cmdId: q.cmdId, cwd: "/p/momo" });
    r.send({ t: "docs.list.result", cmdId: q.cmdId, ok: true, items: [ITEM] });
    const out = await res;
    expect(out.status).toBe(200);
    expect(await out.json()).toEqual({ items: [ITEM] });
    // 같은 폴더는 다시 묻지 않는다
    expect(await (await routes().request(`/cc/sessions/mbp/${SID}/docs`)).json()).toEqual({ items: [ITEM] });
    expect(r.asks()).toHaveLength(1);
    // fresh
    const res2 = routes().request(`/cc/sessions/mbp/${SID}/docs?fresh=1`);
    const q2 = await r.nth(2);
    r.send({ t: "docs.list.result", cmdId: q2.cmdId, ok: true, items: [] });
    expect(await (await res2).json()).toEqual({ items: [] });
    // 60초 뒤
    const p = cc.docs("mbp", SID, {}, Date.now() + DOCS_CACHE_MS + 1);
    const q3 = await r.nth(3);
    r.send({ t: "docs.list.result", cmdId: q3.cmdId, ok: true, items: [ITEM] });
    expect(await p).toEqual({ ok: true, items: [ITEM] });
    // 다른 폴더(하위 폴더 세션)는 따로 묻는다 — 저장소 최상위는 relay 가 찾는다
    const p2 = cc.docs("mbp", SID2);
    const q4 = await r.nth(4);
    expect(q4).toMatchObject({ t: "docs.list", cwd: "/p/momo/apps" });
    r.send({ t: "docs.list.result", cmdId: q4.cmdId, ok: false, error: "세션 폴더를 찾지 못했습니다" });
    expect(await p2).toEqual({ ok: false, error: "세션 폴더를 찾지 못했습니다" });
    // 실패는 기억하지 않는다
    void cc.docs("mbp", SID2);
    await r.nth(5);
    expect(repo.listAudit(500).length).toBe(auditBefore);
    expect(logs.length).toBe(logBefore);
  });

  it("옛 relay(docs 없음) 409 「relay 업데이트가 필요합니다」 — 묻지 않음, 모르는·끝난 세션 404, 형식 400, relay 실패 500, 끊김 409", async () => {
    await withSessions(["prompt.files", "status.doc", "cc.live", "cc.commands"]);
    const app = routes();
    for (const u of [`/cc/sessions/mbp/${SID}/docs`, `/cc/sessions/mbp/${SID}/docs/file?path=CLAUDE.md`, `/cc/sessions/mbp/${SID}/docs/raw?path=worklog/a.pdf`]) {
      const res = await app.request(u);
      expect([u, res.status]).toEqual([u, 409]);
      const body = (await res.json()) as { error: string; message: string };
      expect(body.error).toBe("old_relay");
      expect(body.message).toContain(LIVE_OLD_RELAY);
    }
    await sleep(20);
    expect(r.asks()).toHaveLength(0);
    for (const ws of open.splice(0)) ws.close();
    await sleep(50);
    await withSessions();
    expect((await app.request(`/cc/sessions/mbp/3b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b/docs`)).status).toBe(404);
    expect((await app.request(`/cc/sessions/mbp/모름/docs`)).status).toBe(400);
    expect((await app.request(`/cc/sessions/MBP!/${SID}/docs/file?path=CLAUDE.md`)).status).toBe(400);
    const res = app.request(`/cc/sessions/mbp/${SID}/docs`);
    const q = await r.nth(1);
    r.send({ t: "docs.list.result", cmdId: q.cmdId, ok: false, error: "세션 폴더를 찾지 못했습니다" });
    expect((await res).status).toBe(500);
    r.send({ t: "event", seq: 1, at, ev: { hook: "SessionEnd", sessionId: SID, pane: "w1:p1", cwd: "/p/momo" } });
    await sleep();
    expect((await app.request(`/cc/sessions/mbp/${SID}/docs`)).status).toBe(404);
    for (const ws of open.splice(0)) ws.close();
    await sleep(50);
    expect((await app.request(`/cc/sessions/mbp/${SID2}/docs`)).status).toBe(409);
  });
});

describe("GET …/docs/file", () => {
  it("relay 결과(ok·missing·denied)를 200 으로, 경로 모양이 틀리면 relay 에 묻지 않고 denied", async () => {
    await withSessions();
    const app = routes();
    const a = app.request(`/cc/sessions/mbp/${SID}/docs/file?path=${encodeURIComponent("worklog/2026-10-26-가.md")}`);
    const q = await r.nth(1);
    expect(q).toEqual({ t: "docs.read", cmdId: q.cmdId, cwd: "/p/momo", path: "worklog/2026-10-26-가.md" });
    r.send({ t: "docs.read.result", cmdId: q.cmdId, ok: true, status: "ok", text: "# 가\n", truncated: true, size: 300 * 1024, mtime: "2026-10-26T00:00:00.000Z" });
    const out = await a;
    expect(out.status).toBe(200);
    expect(await out.json()).toEqual({ status: "ok", text: "# 가\n", truncated: true, size: 300 * 1024, mtime: "2026-10-26T00:00:00.000Z" });
    const b = app.request(`/cc/sessions/mbp/${SID}/docs/file?path=NOTES.md`);
    const q2 = await r.nth(2);
    r.send({ t: "docs.read.result", cmdId: q2.cmdId, ok: true, status: "missing" });
    expect(await (await b).json()).toEqual({ status: "missing" });
    const c = app.request(`/cc/sessions/mbp/${SID}/docs/file?path=HANDOFF.md`);
    const q3 = await r.nth(3);
    r.send({ t: "docs.read.result", cmdId: q3.cmdId, ok: true, status: "denied", reason: "레포 밖을 가리키는 링크라 열지 않습니다" });
    expect(await (await c).json()).toEqual({ status: "denied", reason: "레포 밖을 가리키는 링크라 열지 않습니다" });
    // 파일 탭: 문서 범위 밖(src/a.ts 등)은 relay 로 가고, .git·비밀 파일·잘못된 모양만 core 가 막는다
    for (const p of ["../x.md", "/etc/passwd", ".env", "apps/.env.local", ".git/config", ""]) {
      const res = await app.request(`/cc/sessions/mbp/${SID}/docs/file?path=${encodeURIComponent(p)}`);
      expect(res.status).toBe(200);
      expect(((await res.json()) as { status: string }).status).toBe("denied");
    }
    expect((await app.request(`/cc/sessions/mbp/${SID}/docs/file`)).status).toBe(200);
    await sleep(20);
    expect(r.asks()).toHaveLength(3);
  });
});

describe("GET …/docs/raw", () => {
  it("2MB 조각을 이어 흘려보낸다: 4개 헤더(한글 이름), inline/attachment, 바이트가 같다", async () => {
    await withSessions();
    const data = Buffer.alloc(5 * 1024 * 1024 + 3);
    for (let i = 0; i < data.length; i++) data[i] = (i * 7) % 256;
    const stop = serveRaw(data, 2 * 1024 * 1024);
    try {
      const res = await routes().request(`/cc/sessions/mbp/${SID}/docs/raw?path=${encodeURIComponent("research/2026-10-26-가/설계서 1.pdf")}&download=1`);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("application/pdf");
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(res.headers.get("cache-control")).toBe("private");
      expect(res.headers.get("content-disposition")).toBe(`attachment; filename="___ 1.pdf"; filename*=UTF-8''${encodeURIComponent("설계서 1.pdf")}`);
      expect(res.headers.get("content-length")).toBe(String(data.length));
      const got = Buffer.from(await res.arrayBuffer());
      expect(got.equals(data)).toBe(true);
      expect(r.asks().map((q) => (q.t === "docs.raw" ? q.offset : -1))).toEqual([0, 2 * 1024 * 1024, 4 * 1024 * 1024]);
      const img = await routes().request(`/cc/sessions/mbp/${SID}/docs/raw?path=${encodeURIComponent("worklog/a.png")}`);
      expect(img.headers.get("content-disposition")).toBe(`inline; filename="a.png"; filename*=UTF-8''a.png`);
      expect(img.headers.get("content-type")).toBe("image/png");
      await img.arrayBuffer();
      const md = await routes().request(`/cc/sessions/mbp/${SID}/docs/raw?path=CLAUDE.md`);
      expect(md.headers.get("content-type")).toBe("text/plain; charset=utf-8");
      await md.arrayBuffer();
    } finally {
      stop();
    }
  });

  it("조각 사이에 mtime 이 바뀌면 끊는다", async () => {
    await withSessions();
    const data = Buffer.alloc(5000, 1);
    const stop = serveRaw(data, 2000, { mtimeAfter: 1 });
    try {
      const res = await routes().request(`/cc/sessions/mbp/${SID}/docs/raw?path=worklog/a.pdf`);
      expect(res.status).toBe(200);
      await expect(res.arrayBuffer()).rejects.toThrow();
    } finally {
      stop();
    }
  });

  it("거절: svg·html·범위 밖은 relay 에 묻지 않고 403, relay 의 missing 404·denied 403·20MB 넘음 413", async () => {
    await withSessions();
    const app = routes();
    for (const p of ["research/f/x.svg", "research/f/x.html", "../x.pdf", ".env", ".git/x.png", "keys/a.pem"]) {
      const res = await app.request(`/cc/sessions/mbp/${SID}/docs/raw?path=${encodeURIComponent(p)}`);
      expect([p, res.status]).toEqual([p, 403]);
    }
    await sleep(20);
    expect(r.asks()).toHaveLength(0);
    const a = app.request(`/cc/sessions/mbp/${SID}/docs/raw?path=worklog/a.pdf`);
    const q1 = await r.nth(1);
    r.send({ t: "docs.raw.result", cmdId: q1.cmdId, ok: false, status: "missing" });
    expect((await a).status).toBe(404);
    const b = app.request(`/cc/sessions/mbp/${SID}/docs/raw?path=worklog/b.pdf`);
    const q2 = await r.nth(2);
    r.send({ t: "docs.raw.result", cmdId: q2.cmdId, ok: false, status: "denied", reason: "링크한 파일과 실제 파일의 형식이 달라 받지 않습니다" });
    expect((await b).status).toBe(403);
    const c = app.request(`/cc/sessions/mbp/${SID}/docs/raw?path=worklog/c.pdf`);
    const q3 = await r.nth(3);
    r.send({ t: "docs.raw.result", cmdId: q3.cmdId, ok: false, status: "denied", reason: "20MB 를 넘어 받지 않습니다", size: 21 * 1024 * 1024 });
    const big = await c;
    expect(big.status).toBe(413);
    expect(await big.json()).toMatchObject({ error: "too_big", size: 21 * 1024 * 1024 });
  });

  it("파일 탭: 문서 범위 밖·모르는 형식도 relay 로(octet-stream), 옛 relay(files 없음)면 문서 범위 밖은 409", async () => {
    await withSessions();
    const stop = serveRaw(Buffer.from("bin"), 2 * 1024 * 1024);
    try {
      const res = await routes().request(`/cc/sessions/mbp/${SID}/docs/raw?path=${encodeURIComponent("data/a.out")}&download=1`);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("application/octet-stream");
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    } finally {
      stop();
    }
  });

  it("content-disposition: 따옴표·세미콜론·한글을 안전하게", () => {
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

describe("GET …/docs/dir(파일 탭)", () => {
  it("relay 에 폴더 목록을 묻고 그대로 200, 비우면 레포 뿌리, .git·..·비밀 이름은 relay 에 묻지 않고 denied", async () => {
    await withSessions();
    const app = routes();
    const a = app.request(`/cc/sessions/mbp/${SID}/docs/dir?path=${encodeURIComponent("apps/web")}`);
    const q = await r.nth(1);
    expect(q).toEqual({ t: "docs.dir", cmdId: q.cmdId, cwd: "/p/momo", path: "apps/web" });
    const entries = [
      { name: "src", dir: true, size: 0, mtime: "2026-10-26T00:00:00.000Z" },
      { name: "a.ts", dir: false, size: 3, mtime: "2026-10-26T00:00:00.000Z" },
    ];
    r.send({ t: "docs.dir.result", cmdId: q.cmdId, ok: true, entries, truncated: true });
    expect(await (await a).json()).toEqual({ status: "ok", entries, truncated: true });
    const b = app.request(`/cc/sessions/mbp/${SID}/docs/dir`);
    const q2 = await r.nth(2);
    expect(q2).toMatchObject({ t: "docs.dir", path: "" });
    r.send({ t: "docs.dir.result", cmdId: q2.cmdId, ok: true, status: "missing" });
    expect(await (await b).json()).toEqual({ status: "missing" });
    for (const p of [".git", "../x", ".ssh", "a//b"]) {
      const res = await app.request(`/cc/sessions/mbp/${SID}/docs/dir?path=${encodeURIComponent(p)}`);
      expect([p, res.status, ((await res.json()) as { status: string }).status]).toEqual([p, 200, "denied"]);
    }
    await sleep(20);
    expect(r.asks()).toHaveLength(2);
  });

  it("옛 relay(files 없음): 폴더 목록·문서 범위 밖 읽기는 409 old_relay, 문서는 그대로", async () => {
    await withSessions(["docs"]);
    const app = routes();
    const d = await app.request(`/cc/sessions/mbp/${SID}/docs/dir`);
    expect([d.status, ((await d.json()) as { error: string }).error]).toEqual([409, "old_relay"]);
    const f = await app.request(`/cc/sessions/mbp/${SID}/docs/file?path=src/a.ts`);
    expect([f.status, ((await f.json()) as { error: string }).error]).toEqual([409, "old_relay"]);
    const ok = app.request(`/cc/sessions/mbp/${SID}/docs/file?path=CLAUDE.md`);
    const q = await r.nth(1);
    r.send({ t: "docs.read.result", cmdId: q.cmdId, ok: true, status: "ok", text: "# 규칙\n" });
    expect((await ok).status).toBe(200);
  });

  it("글이 아닌 파일 읽기: binary·size 를 웹에 넘긴다", async () => {
    await withSessions();
    const a = routes().request(`/cc/sessions/mbp/${SID}/docs/file?path=data/x.bin`);
    const q = await r.nth(1);
    r.send({ t: "docs.read.result", cmdId: q.cmdId, ok: true, status: "denied", reason: "글 파일이 아니라 읽지 않습니다", binary: true, size: 9 });
    expect(await (await a).json()).toEqual({ status: "denied", reason: "글 파일이 아니라 읽지 않습니다", binary: true, size: 9 });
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

describe("파일 탭 편집(11-12): GET …/docs/file writable·PUT …/docs/file", () => {
  const SHA = "a".repeat(64);
  const SHA2 = "b".repeat(64);
  const put = (app: ReturnType<typeof routes>, body: unknown) =>
    app.request(`/cc/sessions/mbp/${SID}/docs/file`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  type WriteAsk = Extract<CoreToRelay, { t: "docs.write" }>;

  it("files.write relay 의 잘리지 않은 글(sha256)만 writable. 옛 relay·잘린 글·sha256 없음은 아님", async () => {
    await withSessions([...CAPS, "files.write"]);
    const app = routes();
    const a = app.request(`/cc/sessions/mbp/${SID}/docs/file?path=src/a.ts`);
    const q = await r.nth(1);
    r.send({ t: "docs.read.result", cmdId: q.cmdId, ok: true, status: "ok", text: "A\n", size: 2, mtime: at, sha256: SHA });
    expect(await (await a).json()).toEqual({ status: "ok", text: "A\n", size: 2, mtime: at, sha256: SHA, writable: true });
    const b = app.request(`/cc/sessions/mbp/${SID}/docs/file?path=big.txt`);
    const q2 = await r.nth(2);
    r.send({ t: "docs.read.result", cmdId: q2.cmdId, ok: true, status: "ok", text: "aaa", truncated: true, size: 300_000, sha256: SHA });
    const jb = (await (await b).json()) as Record<string, unknown>;
    expect(jb.writable).toBeUndefined();
    expect(jb.sha256).toBeUndefined();
  });

  it("옛 relay(files.write 없음): writable 없음, 저장은 relay 에 보내지 않고 409 old_relay", async () => {
    await withSessions();
    const app = routes();
    const a = app.request(`/cc/sessions/mbp/${SID}/docs/file?path=src/a.ts`);
    const q = await r.nth(1);
    r.send({ t: "docs.read.result", cmdId: q.cmdId, ok: true, status: "ok", text: "A\n", size: 2, mtime: at, sha256: SHA });
    expect(((await (await a).json()) as Record<string, unknown>).writable).toBeUndefined();
    const w = await put(app, { path: "src/a.ts", text: "B\n", base: SHA });
    expect([w.status, ((await w.json()) as { error: string }).error]).toEqual([409, "old_relay"]);
    await sleep(20);
    expect(r.asks()).toHaveLength(1);
  });

  it("저장: core 가 아는 세션 폴더로 docs.write, ok 면 새 sha256. 감사 로그에는 경로·바이트·해시만(내용 없음)", async () => {
    await withSessions([...CAPS, "files.write"]);
    const app = routes();
    const w = put(app, { path: "src/a.ts", text: "SECRET-BODY 고친 글\n", base: SHA });
    const q = (await r.nth(1)) as unknown as WriteAsk;
    expect(q).toEqual({ t: "docs.write", cmdId: q.cmdId, cwd: "/p/momo", path: "src/a.ts", text: "SECRET-BODY 고친 글\n", base: SHA });
    r.send({ t: "docs.write.result", cmdId: q.cmdId, ok: true, status: "ok", size: 26, mtime: at, sha256: SHA2 });
    const res = await w;
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok", size: 26, mtime: at, sha256: SHA2 });
    // 충돌
    const w2 = put(app, { path: "src/a.ts", text: "SECRET-BODY 또\n", base: SHA });
    const q2 = await r.nth(2);
    r.send({ t: "docs.write.result", cmdId: q2.cmdId, ok: true, status: "conflict", sha256: SHA2, size: 26, mtime: at });
    expect(await (await w2).json()).toEqual({ status: "conflict", sha256: SHA2, size: 26, mtime: at });
    const audit = repo.listAudit(50).filter((a) => a.action.startsWith("cc.file.write"));
    expect(audit.map((a) => a.action).sort()).toEqual(["cc.file.write", "cc.file.write.rejected"]);
    const ok = audit.find((a) => a.action === "cc.file.write")!;
    expect(ok).toMatchObject({ actor: "me", target: `mbp/${SID}` });
    expect(ok.detail).toEqual({ path: "src/a.ts", bytes: 26, base: SHA, sha256: SHA2 });
    expect(JSON.stringify(audit)).not.toMatch(/SECRET-BODY|고친 글/);
    expect(logs.join("\n")).not.toMatch(/SECRET-BODY/);
  });

  it("경로 모양(.git·비밀·..)·256KB 넘음·NUL·본문 형식이 틀리면 relay 에 묻지 않는다", async () => {
    await withSessions([...CAPS, "files.write"]);
    const app = routes();
    for (const p of [".git/config", ".env", "../x", "/etc/hosts", "id_rsa"]) {
      const res = await put(app, { path: p, text: "x", base: SHA });
      expect([p, res.status, ((await res.json()) as { status: string }).status]).toEqual([p, 200, "denied"]);
    }
    const big = await put(app, { path: "src/a.ts", text: "가".repeat(100 * 1024), base: SHA });
    expect(await big.json()).toMatchObject({ status: "denied", reason: "256KB 를 넘어 저장하지 않습니다" });
    const nul = await put(app, { path: "src/a.ts", text: "a\u0000b", base: SHA });
    expect(await nul.json()).toMatchObject({ status: "denied" });
    for (const body of [{ path: "src/a.ts", text: "x" }, { path: "src/a.ts", text: "x", base: "짧음" }, { path: "", text: "x", base: SHA }, null])
      expect((await put(app, body)).status).toBe(400);
    await sleep(20);
    expect(r.asks()).toHaveLength(0);
    expect(JSON.stringify(repo.listAudit(50))).not.toMatch(/가가가/);
  });
});
