// 파일 탭 API(O-24, 명세 docs/ref/teo-files-tab.md 7절) — 실제 WebSocket 가짜 relay 로 core 쪽 길을 본다.
// 경로 모양 400·.git 403·옛 relay 409·비밀 이름 감사와 no-store·원본 조각 흘려보내기와 끊기·20MB 413·바로 보기 CSP·Range,
// 보기 열쇠(수명·세션당 상한·사용자 묶기·404 하나로)·열쇠 보기 CSP/편집 모드·글 조각 표와 저장(충돌 409·감사)·대화 글 경로 풀기.
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CcPolicyFile } from "@otto/connector-claude-code";
import { FILES_RAW_MAX, FILES_STREAM_CHUNK, type CoreToRelay, type FilesOp, type RelayToCore } from "@otto/shared";
import { applySourceEdits } from "@otto/shared/html-text";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApprovalService } from "../approvals/service.ts";
import { decodeRawPath, directViewCsp, filesRoutes, keyViewCsp, keyViewDotted, keyViewRoutes, parseRange } from "../api/files.ts";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { PolicyFile } from "../policy/policy.ts";
import { FilesService } from "./files.ts";
import { hashToken, RelayHub } from "./hub.ts";
import { CcService } from "./service.ts";
import { ViewTokens } from "./view-token.ts";

const TOKEN = "t".repeat(43);
const SID = "0b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const CAPS = ["status.doc", "refresh", "cc.live", "docs", "files", "files.tab"];
const MT = "2026-12-09T00:00:00.000Z";
const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");

let repo: Repo;
let hub: RelayHub;
let cc: CcService;
let files: FilesService;
let port: number;
let who: string | null;
const open: WebSocket[] = [];
const sleep = (ms = 40) => new Promise((r) => setTimeout(r, ms));

beforeEach(async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-files-core-"));
  writeFileSync(path.join(dir, "policy.yaml"), "auto_approve: []\n");
  writeFileSync(path.join(dir, "cc.yaml"), "auto_allow:\n  tools: [Read]\n");
  repo = new Repo(openDb(":memory:"));
  const bus = new EventBus(repo);
  hub = new RelayHub(repo, () => {});
  const approvals = new ApprovalService({ repo, bus, policy: new PolicyFile(path.join(dir, "policy.yaml")) });
  cc = new CcService({ repo, bus, hub, approvals, policy: new CcPolicyFile(path.join(dir, "cc.yaml")) });
  files = new FilesService({ cc, hub, repo });
  repo.createHost("mbp", hashToken(TOKEN));
  port = await hub.listen(0);
  who = "local";
});
afterEach(() => {
  for (const ws of open.splice(0)) ws.close();
  hub.close();
});

type Files = Extract<CoreToRelay, { t: "files" }>;
/** 가짜 relay: files 명령에 answer(op) 로 답한다(undefined 면 답하지 않음) */
async function relay(answer: (op: FilesOp) => unknown, caps = CAPS) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`);
  open.push(ws);
  const got: Files[] = [];
  let welcome = false;
  const send = (m: RelayToCore) => ws.send(JSON.stringify(m));
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(String(e.data)) as CoreToRelay;
    if (m.t === "welcome") welcome = true;
    if (m.t !== "files") return;
    got.push(m);
    const r = answer(m.op);
    if (r !== undefined) send({ t: "files.result", cmdId: m.cmdId, ok: true, r });
  });
  await new Promise((r) => ws.addEventListener("open", r));
  send({ t: "hello", protocol: 1, host: "mbp", token: TOKEN, version: "0.1.0", epoch: "epoch-aaaa", caps });
  while (!welcome) await sleep(5);
  send({ t: "herdr", at: MT, pane: { pane: "w1:p1", tabId: null, sessionId: SID, status: "idle", cwd: "/p/demo", title: "시험" } });
  await sleep();
  return got;
}

const deps = () => ({ files, cfg: { publicWebUrl: "https://otto.example", publicMachineUrl: "https://otto-api.example", machinePort: 28831, access: { mode: "off" as const } } as never, identify: async () => who, log: () => {} });
const app = () => {
  const a = new Hono();
  a.route("/api", filesRoutes(deps()));
  a.route("/", keyViewRoutes(deps()));
  return a;
};
const B = `/api/cc/sessions/mbp/${SID}/files`;

/** 바이트를 n 바이트씩 조각으로 주는 raw 답 */
const rawOf = (data: Buffer, n: number, mtime = () => MT) => (op: Extract<FilesOp, { op: "raw" }>) => {
  const part = data.subarray(op.offset, op.offset + n);
  return { status: "ok", chunk: part.toString("base64"), size: data.length, mtime: mtime(), done: op.offset + part.length >= data.length };
};

describe("목록·찾기·읽기", () => {
  it("core 가 아는 세션 폴더로 묻는다. 빈 dir 은 뿌리, ?fresh=1 은 fresh", async () => {
    const got = await relay((op) => (op.op === "list" ? { status: "ok", list: { root: "/p/demo", git: true, dir: op.dir, entries: [{ name: "a.md", path: "a.md", type: "file" }], truncated: false, walk: true } } : undefined));
    const res = await app().request(`${B}?dir=&fresh=1`, { headers: { host: "x" } });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ root: "/p/demo", entries: [{ path: "a.md" }] });
    expect(got[0]).toMatchObject({ cwd: "/p/demo", op: { op: "list", dir: "", fresh: true } });
  });

  it("모양이 틀리면 relay 에 묻지 않는다: .. 400 · .git 403 · 너무 긴 찾기 400 · 모르는 세션 404", async () => {
    const got = await relay(() => ({ status: "missing" }));
    expect((await app().request(`${B}?dir=../x`)).status).toBe(400);
    expect((await app().request(`${B}?dir=.git`)).status).toBe(403);
    expect((await app().request(`${B}/file?path=a//b`)).status).toBe(400);
    expect((await app().request(`${B}/find?q=${"a".repeat(101)}`)).status).toBe(400);
    expect((await app().request(`/api/cc/sessions/mbp/1b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b/files`)).status).toBe(404);
    expect(got).toHaveLength(0);
    expect((await app().request(`${B}/file?path=없음.md`)).status).toBe(404);
  });

  it("옛 relay(files.tab 없음)는 묻지 않고 409 「relay 를 업데이트해야 합니다」", async () => {
    const got = await relay(() => ({ status: "missing" }), ["docs", "files"]);
    const res = await app().request(B);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "old_relay", message: "relay 를 업데이트해야 합니다" });
    expect(got).toHaveLength(0);
  });

  it("relay 답 모양이 틀리면 500(웹에 넘기지 않음)", async () => {
    await relay(() => ({ status: "ok", list: { root: "상대", entries: "x" } }));
    expect((await app().request(B)).status).toBe(500);
  });

  it("비밀 이름 파일: 사람이 열면 열리되 no-store·감사 files.secret.read(경로만)", async () => {
    await relay((op) => (op.op === "read" ? { status: "ok", text: "KEY=값", size: 7, mtime: MT, truncated: false, kind: "text" } : undefined));
    const res = await app().request(`${B}/file?path=${encodeURIComponent("apps/.env")}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const a = (await app().request(`${B}/file?path=a.md`)).headers.get("cache-control");
    expect(a).not.toBe("no-store");
    const rows = repo.db.prepare("SELECT action, detail FROM audit_log WHERE action != 'relay.connected'").all() as { action: string; detail: string }[];
    expect(rows).toEqual([{ action: "files.secret.read", detail: JSON.stringify({ path: "apps/.env", via: "file" }) }]);
  });
});

describe("원본(raw)", () => {
  it("조각을 이어 흘려보낸다: 바이트가 같고 Content-Length·nosniff·내려받기", async () => {
    const data = Buffer.from(Array.from({ length: 5000 }, (_, i) => i % 251));
    await relay((op) => (op.op === "raw" ? rawOf(data, 1024)(op) : undefined));
    const res = await app().request(`${B}/raw?path=${encodeURIComponent("그림/a.png")}&download=1`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("content-length")).toBe("5000");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-disposition")).toMatch(/^attachment;/);
    expect(Buffer.from(await res.arrayBuffer()).equals(data)).toBe(true);
  });

  it("조각 사이에 바뀌면 끊는다(몸이 실패)", async () => {
    const data = Buffer.alloc(3000, 1);
    let n = 0;
    await relay((op) => (op.op === "raw" ? rawOf(data, 1000, () => (++n > 1 ? "2026-12-09T09:00:00.000Z" : MT))(op) : undefined));
    const res = await app().request(`${B}/raw?path=a.bin`);
    expect(res.status).toBe(200);
    await expect(res.arrayBuffer()).rejects.toThrow();
  });

  it("20MB 넘음 413(안내 글), relay 의 too-large 도 413", async () => {
    await relay((op) => (op.op === "raw" ? (op.path === "big.bin" ? { status: "too-large", size: FILES_RAW_MAX + 1 } : { status: "ok", chunk: "", size: FILES_RAW_MAX + 5, mtime: MT, done: false }) : undefined));
    for (const p of ["big.bin", "big2.bin"]) {
      const res = await app().request(`${B}/raw?path=${p}`);
      expect(res.status).toBe(413);
      expect(await res.json()).toMatchObject({ message: "20MB가 넘는 파일은 OTTO에서 받을 수 없습니다. 장비에서 여세요." });
    }
  });
});

describe("스크래치 파일(O-50)", () => {
  const SC = "/tmp/claude-501/s/156517034720/scratchpad";
  const CAPS2 = [...CAPS, "files.scratch"];
  const q = (p: string) => encodeURIComponent(p);

  it("글 읽기·원본: scratch.read·scratch.raw 로 묻고, 감사 files.scratch.read(경로만, 같은 경로·길은 한 줄)", async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    const got = await relay((op) => {
      if (op.op === "scratch.read") return { status: "ok", text: "# 보고", size: 8, mtime: MT, truncated: false, kind: "text" };
      if (op.op === "scratch.raw") return { status: "ok", chunk: png.subarray(op.offset).toString("base64"), size: png.length, mtime: MT, done: true };
      return undefined;
    }, CAPS2);
    const f = await app().request(`${B}/file?path=${q(`${SC}/report.md`)}`);
    expect(f.status).toBe(200);
    expect(await f.json()).toMatchObject({ path: `${SC}/report.md`, text: "# 보고" });
    for (let i = 0; i < 2; i++) {
      const r = await app().request(`${B}/raw?path=${q(`${SC}/deep7-v2.png`)}`);
      expect(r.status).toBe(200);
      expect(r.headers.get("content-type")).toBe("image/png");
      expect(Buffer.from(await r.arrayBuffer()).equals(png)).toBe(true);
    }
    expect(got.map((m) => m.op)).toEqual([
      { op: "scratch.read", path: `${SC}/report.md` },
      { op: "scratch.raw", path: `${SC}/deep7-v2.png`, offset: 0, len: FILES_STREAM_CHUNK },
      { op: "scratch.raw", path: `${SC}/deep7-v2.png`, offset: 0, len: FILES_STREAM_CHUNK },
    ]);
    const rows = repo.db.prepare("SELECT action, detail FROM audit_log WHERE action != 'relay.connected'").all() as { action: string; detail: string }[];
    expect(rows).toEqual([
      { action: "files.scratch.read", detail: JSON.stringify({ path: `${SC}/report.md`, via: "file" }) },
      { action: "files.scratch.read", detail: JSON.stringify({ path: `${SC}/deep7-v2.png`, via: "raw" }) },
    ]);
  });

  it("모양·비밀 이름은 relay 에 묻지 않고 거절: 스크래치 밖·.. 400, 비밀 이름 403(사람이 열어도)", async () => {
    const got = await relay(() => ({ status: "missing" }), CAPS2);
    for (const p of ["/tmp/other/a.md", "/etc/passwd", `/tmp/claude-501/../x.md`, `${SC}/../../a.md`, "/tmp/claude-501/", "/tmp/claude-abc/a.md", `${SC}//a.md`]) {
      expect((await app().request(`${B}/file?path=${q(p)}`)).status, p).toBe(400);
      expect((await app().request(`${B}/raw?path=${q(p)}`)).status, p).toBe(400);
    }
    for (const p of [`${SC}/.env`, `${SC}/id_rsa`, `${SC}/server.pem`, `${SC}/credentials.json`, `${SC}/.aws/config.txt`.replace(".aws", ".netrc")]) {
      expect((await app().request(`${B}/file?path=${q(p)}`)).status, p).toBe(403);
      expect((await app().request(`${B}/raw?path=${q(p)}&download=1`)).status, p).toBe(403);
    }
    expect(got).toHaveLength(0);
  });

  it("바로 보기·열쇠 보기·편집·목록은 스크래치를 받지 않는다", async () => {
    const got = await relay(() => ({ status: "missing" }), CAPS2);
    expect((await app().request(`${B}/view//tmp/claude-501/s/1/a.png`)).status).toBe(400);
    expect((await app().request(`${B}?dir=${q(SC)}`)).status).toBe(400);
    expect((await app().request(`${B}/edit-map?path=${q(`${SC}/a.html`)}`)).status).toBe(400);
    expect(got).toHaveLength(0);
  });

  it("옛 relay(files.scratch 없음): 묻지 않고 409 old_relay — 웹은 「못 열어요」 줄", async () => {
    const got = await relay(() => ({ status: "missing" }));
    const res = await app().request(`${B}/raw?path=${q(`${SC}/a.png`)}`);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "old_relay" });
    expect((await app().request(`${B}/file?path=${q(`${SC}/a.md`)}`)).status).toBe(409);
    expect(got).toHaveLength(0);
  });

  it("relay 의 거절·없음은 403·404", async () => {
    await relay((op) => (op.op === "scratch.read" ? { status: "denied", reason: "스크래치 폴더 밖을 가리키는 링크라 열지 않습니다" } : op.op === "scratch.raw" ? { status: "missing" } : undefined), CAPS2);
    const d = await app().request(`${B}/file?path=${q(`${SC}/link.md`)}`);
    expect(d.status).toBe(403);
    expect(await d.json()).toMatchObject({ message: "스크래치 폴더 밖을 가리키는 링크라 열지 않습니다" });
    expect((await app().request(`${B}/raw?path=${q(`${SC}/gone.png`)}`)).status).toBe(404);
    const rows = repo.db.prepare("SELECT action FROM audit_log WHERE action = 'files.scratch.read'").all();
    expect(rows).toHaveLength(0);
  });
});

describe("원본의 Range(O-121)", () => {
  const data = Buffer.from("0123456789");
  const get = (q: string, headers: Record<string, string> = {}) => app().request(`${B}/raw?${q}`, { headers });
  it("앞·가운데·끝에서·밖, 형식과 ETag", async () => {
    const got = await relay((op) => (op.op === "raw" ? rawOf(data, 4)(op) : undefined));
    const all = await get("path=a.mp4");
    expect([all.status, all.headers.get("accept-ranges"), all.headers.get("content-type"), all.headers.get("content-length")]).toEqual([200, "bytes", "video/mp4", "10"]);
    expect(await all.text()).toBe("0123456789");
    for (const [range, body, cr] of [["bytes=0-1", "01", "bytes 0-1/10"], ["bytes=3-8", "345678", "bytes 3-8/10"], ["bytes=6-", "6789", "bytes 6-9/10"], ["bytes=-3", "789", "bytes 7-9/10"]] as const) {
      const r = await get("path=a.mp4", { range });
      expect([r.status, r.headers.get("content-range"), await r.text()]).toEqual([206, cr, body]);
    }
    expect((await get("path=a.mp4", { range: "bytes=10-" })).status).toBe(416);
    const etag = all.headers.get("etag")!;
    expect((await get("path=a.mp4", { "if-none-match": etag })).status).toBe(304);
    // 그 사이 바뀐 파일이면 이어 받지 않고 처음부터
    const changed = await get("path=a.mp4", { range: "bytes=6-", "if-range": '"old"' });
    expect([changed.status, await changed.text()]).toEqual([200, "0123456789"]);
    // 물은 만큼만 장비에 묻는다
    expect(got.map((m) => m.op)).toContainEqual({ op: "raw", path: "a.mp4", offset: 0, len: 2 });
  });
  it("from=cwd 를 넘기고 레포 기준 경로를 알린다. HTML·SVG 는 실행되는 형식으로 주지 않는다", async () => {
    const got = await relay((op) => (op.op === "raw" ? { ...(rawOf(data, 99)(op) as object), path: `app/${op.path}` } : undefined));
    const r = await get("path=out/a.png&from=cwd", { range: "bytes=0-0" });
    expect(decodeURIComponent(r.headers.get("x-otto-path")!)).toBe("app/out/a.png");
    expect(got[0]!.op).toMatchObject({ from: "cwd", path: "out/a.png" });
    for (const f of ["a.html", "a.svg"]) expect((await get(`path=${f}`)).headers.get("content-type")).toBe("application/octet-stream");
  });
  it("소리·영상만 20MB 를 넘는다. 그 너머를 모르는 옛 relay 에는 묻지 않는다", async () => {
    const size = FILES_RAW_MAX * 3;
    const big = (op: FilesOp) => (op.op === "raw" ? { status: "ok", chunk: "AAAA", size, mtime: MT, done: false } : undefined);
    const far = { range: `bytes=${FILES_RAW_MAX * 2}-${FILES_RAW_MAX * 2 + 2}` };
    const old = await relay(big);
    expect((await get("path=a.mov", far)).status).toBe(409);
    expect(old).toHaveLength(0);
    await relay(big, [...CAPS, "files.media"]);
    expect((await get("path=a.mov", far)).status).toBe(206);
    expect((await get("path=a.png")).status).toBe(413);
  });
});

describe("바로 보기(files/view)", () => {
  it("CSP(스크립트 없음·그 세션 view 아래만)·공통 머리·Range 206·416", async () => {
    const data = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>");
    await relay((op) => (op.op === "raw" ? rawOf(data, 4096)(op) : undefined));
    const res = await app().request(`${B}/view/img/a.svg`, { headers: { host: "127.0.0.1:28830" } });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/svg+xml");
    const csp = res.headers.get("content-security-policy")!;
    expect(csp).toContain("sandbox allow-same-origin");
    expect(csp).toContain("script-src 'none'");
    expect(csp).toContain(`img-src http://127.0.0.1:28830/api/cc/sessions/mbp/${SID}/files/view/`);
    for (const [k, v] of Object.entries({ "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "cache-control": "no-store", "x-frame-options": "SAMEORIGIN" })) expect(res.headers.get(k)).toBe(v);
    const part = await app().request(`${B}/view/img/a.svg`, { headers: { range: "bytes=0-0" } });
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe(`bytes 0-0/${data.length}`);
    expect(await part.text()).toBe("<");
    const bad = await app().request(`${B}/view/img/a.svg`, { headers: { range: "bytes=999-" } });
    expect(bad.status).toBe(416);
    expect(bad.headers.get("x-frame-options")).toBe("SAMEORIGIN");
  });

  it("인코딩한 / 는 400, 모르는 형식 415(오류에도 공통 머리)", async () => {
    await relay(() => undefined);
    const a = await app().request(`${B}/view/a%2Fb.png`);
    expect(a.status).toBe(400);
    const b = await app().request(`${B}/view/a.js`);
    expect(b.status).toBe(415);
    expect(b.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("decodeRawPath·parseRange", () => {
    expect(decodeRawPath("docs/%ED%95%9C.md")).toBe("docs/한.md");
    expect(decodeRawPath("a%5Cb")).toBeNull();
    expect(decodeRawPath("%E0%A4%A")).toBeNull();
    expect(parseRange("bytes=0-0", 10)).toEqual({ start: 0, end: 0 });
    expect(parseRange("bytes=-3", 10)).toEqual({ start: 7, end: 9 });
    expect(parseRange("bytes=5-100", 10)).toEqual({ start: 5, end: 9 });
    expect(parseRange("bytes=10-", 10)).toBe("bad");
    expect(parseRange("bytes=0-1,3-4", 10)).toBeNull();
  });
});

describe("보기 열쇠", () => {
  const W = "http://127.0.0.1:28830";
  it("수명: 15분 안 쓰면 끝, 쓰면 연장, 8시간이면 무조건 끝", () => {
    const t = new ViewTokens();
    const g = t.issue("mbp", SID, "me", W, 0);
    expect(g.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(t.use(g.token, 14 * 60_000)).not.toBeNull();
    expect(t.use(g.token, 28 * 60_000)).not.toBeNull();
    expect(t.use(g.token, 44 * 60_000)).toBeNull();
    const h = t.issue("mbp", SID, "me", W, 0);
    let at = 0;
    while (at < 8 * 3600_000 - 10 * 60_000) {
      at += 10 * 60_000;
      expect(t.use(h.token, at)).not.toBeNull();
    }
    expect(t.use(h.token, 8 * 3600_000)).toBeNull();
  });

  it("상한: 세션당 8개·전체 상한은 오래된 것부터 버림, 모양이 틀린 열쇠는 null", () => {
    const t = new ViewTokens({ total: 10 });
    const g = t.issue("mbp", SID, "me", W, 0);
    expect(t.use("x".repeat(42), 1)).toBeNull();
    const many = Array.from({ length: 8 }, (_, i) => t.issue("mbp", SID, "me", W, 10 + i));
    expect(t.use(g.token, 100)).toBeNull();
    expect(many.every((m) => t.use(m.token, 100))).toBe(true);
    for (let i = 0; i < 5; i++) t.issue("mbp", `s${i}`, "me", W, 200);
    expect(t.size).toBeLessThanOrEqual(10);
  });

  it("POST view-token → machine 주소 /v/<열쇠>/<경로>: CSP·frame-ancestors 는 화면 출처, CORS 는 칸(null)과 화면에만, 틀린 열쇠는 404", async () => {
    const html = Buffer.from("<!doctype html><title>t</title><p>안녕</p>");
    await relay((op) => (op.op === "raw" ? rawOf(html, 4096)(op) : undefined));
    const t = (await (await app().request(`${B}/view-token`, { method: "POST", headers: { host: "127.0.0.1:28830" } })).json()) as { token: string; base: string; expiresAt: string };
    expect(t.base).toBe(`http://127.0.0.1:28831/v/${t.token}/`);
    const res = await app().request(`/v/${t.token}/docs/a.html`, { headers: { host: "127.0.0.1:28831", origin: "null" } });
    expect(res.status).toBe(200);
    const csp = res.headers.get("content-security-policy")!;
    expect(csp.startsWith("sandbox allow-scripts;")).toBe(true);
    expect(csp).not.toContain("allow-same-origin");
    expect(csp).toContain(`script-src http://127.0.0.1:28831/v/${t.token}/ 'unsafe-inline'`);
    for (const d of ["connect-src 'none'", "frame-src 'none'", "worker-src 'none'", "form-action 'none'", "base-uri 'none'", `frame-ancestors ${W}`]) expect(csp).toContain(d);
    expect(res.headers.get("access-control-allow-origin")).toBe("null");
    expect(res.headers.get("cross-origin-resource-policy")).toBeNull();
    expect(await res.text()).toBe(html.toString());
    const plain = await app().request(`/v/${t.token}/docs/a.html`);
    expect(plain.headers.get("access-control-allow-origin")).toBeNull();
    // 화면의 미리 확인(Range) — 받은 화면 출처에만 CORS, 사전 요청도 답한다
    const pre = await app().request(`/v/${t.token}/docs/a.html`, { headers: { origin: W, range: "bytes=0-0" } });
    expect([pre.status, pre.headers.get("access-control-allow-origin")]).toEqual([206, W]);
    const evil = await app().request(`/v/${t.token}/docs/a.html`, { headers: { origin: "https://evil.example" } });
    expect(evil.headers.get("access-control-allow-origin")).toBeNull();
    const opt = await app().request(`/v/${t.token}/docs/a.html`, { method: "OPTIONS", headers: { origin: W, "access-control-request-headers": "range" } });
    expect([opt.status, opt.headers.get("access-control-allow-headers")]).toEqual([204, "range"]);
    // 틀린 열쇠: 404 이고 화면이 상태를 읽을 수 있게 CORS 는 붙는다
    const wrong = await app().request(`/v/${"A".repeat(43)}/docs/a.html`, { headers: { origin: W } });
    expect([wrong.status, wrong.headers.get("access-control-allow-origin")]).toEqual([404, W]);
    const short = await app().request(`/v/abc/docs/a.html`);
    expect(short.status).toBe(404);
    expect(await short.text()).toBe(await (await app().request(`/v/${"B".repeat(43)}/x.html`)).text());
  });

  it("열쇠 보기는 비밀 이름 파일을 막고(403) . · .. 조각은 400, relay 에 auto 로 묻는다", async () => {
    const got = await relay((op) => (op.op === "raw" ? rawOf(Buffer.from("x"), 10)(op) : undefined));
    const { token } = (await (await app().request(`${B}/view-token`, { method: "POST" })).json()) as { token: string };
    expect((await app().request(`/v/${token}/.env`)).status).toBe(403);
    expect((await app().request(`/v/${token}/secrets.json`)).status).toBe(403);
    expect(keyViewDotted(`docs/%2e%2e/a.js`)).toBe(true);
    expect(keyViewDotted(`docs/a.js`)).toBe(false);
    await app().request(`/v/${token}/a.js`);
    expect(got.at(-1)!.op).toMatchObject({ op: "raw", path: "a.js", auto: true });
  });

  it("편집 모드: 질의가 정확히 otto-edit=1 인 HTML 만 스크립트를 끼우고(부모 출처는 화면), 그 밖에는 보통 보기와 바이트가 같다", async () => {
    const html = Buffer.from("<!doctype html><html><head><title>t</title></head><body><p>안녕</p></body></html>");
    await relay((op) => (op.op === "raw" ? rawOf(html, 4096)(op) : undefined));
    const { token } = (await (await app().request(`${B}/view-token`, { method: "POST", headers: { host: "127.0.0.1:28830" } })).json()) as { token: string };
    const edit = await (await app().request(`/v/${token}/a.html?otto-edit=1`, { headers: { host: "127.0.0.1:28831" } })).text();
    expect(edit).toContain("<script>");
    expect(edit).toContain(sha(html));
    expect(edit).toContain(W);
    for (const q of ["?otto-edit=1&x=1", "?otto-edit=0", ""]) expect(await (await app().request(`/v/${token}/a.html${q}`)).text()).toBe(html.toString());
  });
});

describe("HTML 글자 편집", () => {
  const src = "<!doctype html>\r\n<p>A &amp; B</p>\r\n<pre>\nx</pre>";
  /** 가짜 디스크: edit 를 받으면 sha 확인 후 적용 */
  function disk(start: string) {
    let cur = Buffer.from(start);
    const answer = (op: FilesOp): unknown => {
      if (op.op === "raw") return rawOf(cur, 1 << 20)(op);
      if (op.op === "edit") {
        if (op.baseSha256 !== sha(cur)) return { status: "changed", sha256: sha(cur) };
        const r = applySourceEdits(cur.toString(), op.edits);
        if (!r.ok) return { status: "denied", reason: r.reason };
        const before = cur.length;
        cur = Buffer.from(r.out);
        return { status: "ok", sha256: sha(cur), size: cur.length, before };
      }
      return undefined;
    };
    return { answer, now: () => cur.toString(), set: (s: string) => (cur = Buffer.from(s)) };
  }

  it("글 조각 표 → 저장: 문자 참조·CRLF 를 지키고 감사 file.edited(경로·수·크기만)", async () => {
    const d = disk(src);
    await relay(d.answer);
    const map = (await (await app().request(`${B}/edit-map?path=a.html`)).json()) as { sha256: string; pieces: { i: number; text: string }[] };
    const p = map.pieces.find((x) => x.text === "A & B")!;
    const res = await app().request(`${B}/edit`, { method: "POST", body: JSON.stringify({ path: "a.html", baseSha256: map.sha256, edits: [{ i: p.i, old: "A & B", text: "A & C" }] }) });
    expect(res.status).toBe(200);
    expect(d.now()).toBe("<!doctype html>\r\n<p>A &amp; C</p>\r\n<pre>\nx</pre>");
    const rows = repo.db.prepare("SELECT action, detail FROM audit_log WHERE action != 'relay.connected'").all() as { action: string; detail: string }[];
    expect(rows.map((r) => r.action)).toEqual(["file.edited"]);
    expect(JSON.parse(rows[0]!.detail)).toEqual({ host: "mbp", path: "a.html", edits: 1, size: Buffer.byteLength(d.now()), before: Buffer.byteLength(src) });
    expect(rows[0]!.detail).not.toContain("A & C");
  });

  it("그사이 바뀌면 409 changed(새 sha256), old 가 다르면 400, 바뀐 것 없으면 저장 안 함", async () => {
    const d = disk(src);
    const got = await relay(d.answer);
    const map = (await (await app().request(`${B}/edit-map?path=a.html`)).json()) as { sha256: string; pieces: { i: number; text: string }[] };
    const p = map.pieces.find((x) => x.text === "A & B")!;
    const body = (edits: unknown, base = map.sha256) => ({ method: "POST", body: JSON.stringify({ path: "a.html", baseSha256: base, edits }) });
    expect((await app().request(`${B}/edit`, body([{ i: p.i, old: "다름", text: "x" }]))).status).toBe(400);
    const same = await app().request(`${B}/edit`, body([{ i: p.i, old: "A & B", text: "A & B" }]));
    expect(await same.json()).toEqual({ unchanged: true });
    expect(got.filter((g) => g.op.op === "edit")).toHaveLength(0);
    d.set(`${src}<!-- 세션 -->`);
    const c = await app().request(`${B}/edit`, body([{ i: p.i, old: "A & B", text: "Z" }]));
    expect(c.status).toBe(409);
    expect(await c.json()).toMatchObject({ code: "changed", sha256: sha(d.now()) });
  });

  it("거절: html 아님 415·비밀 이름 403·같은 i 두 번·200개 넘음 400·4MB 넘는 본문 413", async () => {
    await relay(disk(src).answer);
    expect((await app().request(`${B}/edit-map?path=a.md`)).status).toBe(415);
    const post = (b: unknown) => app().request(`${B}/edit`, { method: "POST", body: JSON.stringify(b) });
    const base = sha("x");
    expect((await post({ path: "a.html", baseSha256: base, edits: [{ i: 1, old: "a", text: "b" }, { i: 1, old: "a", text: "c" }] })).status).toBe(400);
    expect((await post({ path: "a.html", baseSha256: base, edits: Array.from({ length: 201 }, (_, i) => ({ i, old: "a", text: "b" })) })).status).toBe(400);
    const big = await app().request(`${B}/edit`, { method: "POST", body: "x".repeat(4 * 1024 * 1024 + 1) });
    expect(big.status).toBe(413);
  });
});

describe("대화 글 경로 풀기", () => {
  it("relay 에 묻고 비밀 이름은 한 번 더 뺀다, 200개 넘음 400", async () => {
    await relay((op) => (op.op === "resolve" ? { status: "ok", files: [{ input: "a.md:3", path: "a.md" }, { input: ".env", path: ".env" }] } : undefined));
    const res = await app().request(`${B}/resolve`, { method: "POST", body: JSON.stringify({ paths: ["a.md:3", ".env"] }) });
    expect(await res.json()).toEqual({ files: [{ input: "a.md:3", path: "a.md" }] });
    expect((await app().request(`${B}/resolve`, { method: "POST", body: JSON.stringify({ paths: Array(201).fill("a") }) })).status).toBe(400);
  });
});

describe("CSP 함수", () => {
  it("바로 보기·열쇠 보기", () => {
    expect(directViewCsp("https://o/x/")).toMatch(/^sandbox allow-same-origin; default-src 'none'; script-src 'none'/);
    expect(keyViewCsp("https://o/v/k/", "https://o")).toContain("style-src https://o/v/k/ 'unsafe-inline' https:");
  });
});

describe("홈 폴더(O-97)", () => {
  const CAPS3 = [...CAPS, "files.home"];
  const q = encodeURIComponent;
  const ok = (op: FilesOp): unknown => {
    if (op.op === "home.list") return { status: "ok", list: { root: "/Users/demo", git: false, dir: op.dir, entries: [{ name: "a.md", path: "~/a.md", type: "file" }], truncated: false } };
    if (op.op === "home.read") return { status: "ok", text: "글", size: 3, mtime: MT, truncated: false, kind: "text" };
    if (op.op === "home.raw") return { status: "ok", chunk: Buffer.from("abc").subarray(op.offset).toString("base64"), size: 3, mtime: MT, done: true };
    return undefined;
  };

  it("목록·글·원본은 home.* 로 묻고, 읽은 파일만 감사에 남는다(경로만)", async () => {
    const got = await relay(ok, CAPS3);
    expect(await (await app().request(`${B}?dir=${q("~")}`)).json()).toMatchObject({ dir: "~", entries: [{ path: "~/a.md" }] });
    expect(await (await app().request(`${B}/file?path=${q("~/a.md")}`)).json()).toMatchObject({ path: "~/a.md", text: "글" });
    expect(await (await app().request(`${B}/raw?path=${q("~/a.md")}`)).text()).toBe("abc");
    expect(got.map((m) => m.op)).toEqual([{ op: "home.list", dir: "~" }, { op: "home.read", path: "~/a.md" }, { op: "home.raw", path: "~/a.md", offset: 0, len: FILES_STREAM_CHUNK }]);
    const rows = repo.db.prepare("SELECT action, detail FROM audit_log WHERE action LIKE 'files.%'").all();
    expect(rows).toEqual(["file", "raw"].map((via) => ({ action: "files.home.read", detail: JSON.stringify({ path: "~/a.md", via }) })));
  });

  it("막는 이름은 relay 에 묻지 않고 403, 틀린 모양은 400, 편집은 열리지 않는다", async () => {
    const got = await relay(ok, CAPS3);
    for (const p of ["~/.ssh/config", "~/.config/gh/hosts.yml", "~/.claude/oauth-token", "~/Library/a.txt", "~/p/.env", "~/p/.git/config", "~/p/id_rsa"]) {
      expect((await app().request(`${B}/file?path=${q(p)}`)).status, p).toBe(403);
      expect((await app().request(`${B}/raw?path=${q(p)}`)).status, p).toBe(403);
    }
    expect((await app().request(`${B}?dir=${q("~/.ssh")}`)).status).toBe(403);
    for (const p of ["~/../x", "~//x", "~/a/./b"]) expect((await app().request(`${B}/file?path=${q(p)}`)).status, p).toBe(400);
    expect(got).toHaveLength(0);
    // 바로 보기·편집은 홈을 모른다: relay 에는 레포 상대 경로로만 묻는다(home.* 가 아님)
    void app().request(`${B}/view/~/a.svg`);
    void app().request(`${B}/edit-map?path=${q("~/a.html")}`);
    await sleep(50);
    expect(got.every((m) => !m.op.op.startsWith("home."))).toBe(true);
  });

  it("옛 relay 면 묻지 않고 409 old_relay", async () => {
    const got = await relay(ok);
    const r = await app().request(`${B}?dir=${q("~")}`);
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ error: "old_relay" });
    expect(got).toHaveLength(0);
  });
});
