// 셸 화면 WebSocket(ttyd 식 이진 프레임) — 표 확인, 출력 바이트 그대로, 입력·크기·흐름 제어가 relay 로, 끝 알림.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { CAP_SHELL_BIN, MAX_SHELL_INPUT, type CoreToRelay, type RelayToCore } from "@otto/shared";
import { decodeServer, encodeInput, encodePause, encodeRelayShell, encodeResize, encodeResume, SHELL_WS_PATH, type ServerFrame } from "@otto/shared/shell-wire";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { hashToken, RelayHub } from "./hub.ts";
import { ShellService } from "./shell.ts";
import { ShellSocketServer, splitInput } from "./shell-ws.ts";

const TOKEN = "t".repeat(43);
let repo: Repo;
let hub: RelayHub;
let shells: ShellService;
let relayPort: number;
let web: Server;
let webPort: number;
const sockets: WebSocket[] = [];

beforeEach(async () => {
  repo = new Repo(openDb(":memory:"));
  hub = new RelayHub(repo, () => {});
  repo.createHost("mbp", hashToken(TOKEN));
  relayPort = await hub.listen(0);
  shells = new ShellService({ repo, hub });
  const sws = new ShellSocketServer(shells);
  web = createServer((_q, res) => res.writeHead(404).end());
  web.on("upgrade", (req, socket, head) => {
    if (!sws.upgrade(req, socket, head)) socket.destroy();
  });
  await new Promise<void>((r) => web.listen(0, "127.0.0.1", r));
  webPort = (web.address() as AddressInfo).port;
});

afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.close();
  hub.close();
  await new Promise((r) => web.close(r));
});

/** 가짜 relay(caps 를 고를 수 있다) */
async function relay(caps: string[] = [CAP_SHELL_BIN]) {
  const ws = new WebSocket(`ws://127.0.0.1:${relayPort}/relay`);
  sockets.push(ws);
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
  send({ t: "hello", protocol: 1, host: "mbp", token: TOKEN, version: "0.1.0", epoch: "epoch-aaaa", caps });
  await next((m) => m.t === "welcome");
  return { ws, got, send, next };
}

/** 브라우저 쪽: 첫 메시지로 표를 내고 이진 프레임을 모은다 */
async function viewer(token: string, size = { cols: 80, rows: 24 }) {
  const ws = new WebSocket(`ws://127.0.0.1:${webPort}${SHELL_WS_PATH}`);
  ws.binaryType = "arraybuffer";
  sockets.push(ws);
  const frames: ServerFrame[] = [];
  const waiters: { pred: (f: ServerFrame) => boolean; resolve: (f: ServerFrame) => void }[] = [];
  ws.addEventListener("message", (e) => {
    const f = decodeServer(new Uint8Array(e.data as ArrayBuffer));
    if (!f) return;
    // 받은 바이트는 소켓 버퍼를 가리키므로 복사해 둔다
    const copy: ServerFrame = f.t === "event" ? f : { ...f, data: f.data.slice() };
    frames.push(copy);
    for (const w of waiters.splice(0)) (w.pred(copy) ? w.resolve(copy) : waiters.push(w));
  });
  const closed = new Promise<number>((r) => ws.addEventListener("close", (e) => r(e.code)));
  await new Promise((r) => ws.addEventListener("open", r));
  ws.send(JSON.stringify({ token, ...size }));
  const next = (pred: (f: ServerFrame) => boolean) =>
    new Promise<ServerFrame>((resolve) => {
      const hit = frames.find(pred);
      if (hit) resolve(hit);
      else waiters.push({ pred, resolve });
    });
  return { ws, frames, next, closed };
}

const readyOf = async (v: Awaited<ReturnType<typeof viewer>>) => {
  const f = await v.next((x) => x.t === "event" && x.event.t === "ready");
  return (f as Extract<ServerFrame, { t: "event" }>).event as { t: "ready"; shellId: string; created: boolean };
};

describe("셸 화면 WebSocket", () => {
  it("표가 없거나 틀리면 4001 로 닫고, 표는 한 번만 쓴다", async () => {
    await relay();
    const bad = await viewer("없는-표");
    expect(await bad.closed).toBe(4001);
    const token = shells.issueTicket({ host: "mbp", shellId: null });
    const a = await viewer(token);
    await readyOf(a);
    const again = await viewer(token);
    expect(await again.closed).toBe(4001);
  });

  it("표는 60초 안에만", () => {
    let now = 1_000;
    const s = new ShellService({ repo, hub, now: () => now });
    const token = s.issueTicket({ host: "mbp", shellId: null });
    now += 60_001;
    expect(s.takeTicket(token)).toBeNull();
  });

  it("출력은 relay 가 보낸 바이트 그대로(이진), 입력·크기는 relay 로. 감사 로그엔 키 내용 없음", async () => {
    const r = await relay();
    const v = await viewer(shells.issueTicket({ host: "mbp", shellId: null, cwd: "/tmp" }), { cols: 46, rows: 30 });
    const ready = await readyOf(v);
    expect(ready.created).toBe(true);
    expect(await r.next((m) => m.t === "shell.open")).toEqual({ t: "shell.open", shellId: ready.shellId, cols: 46, rows: 30, cwd: "/tmp" });
    const bytes = new TextEncoder().encode("한글 \x1b[31m빨강\x1b[0m\r\n");
    r.ws.send(encodeRelayShell(ready.shellId, bytes, false));
    const out = await v.next((f) => f.t === "output");
    expect(out.t === "output" && [...out.data]).toEqual([...bytes]);
    r.ws.send(encodeRelayShell(ready.shellId, new TextEncoder().encode("지난 화면"), true));
    const rep = await v.next((f) => f.t === "replay");
    expect(rep.t === "replay" && new TextDecoder().decode(rep.data)).toBe("지난 화면");
    v.ws.send(encodeInput("export PW=비밀\r"));
    expect(await r.next((m) => m.t === "shell.input")).toEqual({ t: "shell.input", shellId: ready.shellId, data: "export PW=비밀\r" });
    v.ws.send(encodeResize(120, 40));
    expect(await r.next((m) => m.t === "shell.resize")).toEqual({ t: "shell.resize", shellId: ready.shellId, cols: 120, rows: 40 });
    v.ws.close();
    await r.next((m) => m.t === "shell.detach");
    const audit = JSON.stringify(repo.listAudit());
    expect(audit).not.toContain("비밀");
    expect(audit).toContain('"inputs":1');
  });

  it("옛 relay(JSON shell.output)도 같은 이진 프레임으로 간다", async () => {
    const r = await relay([]);
    const v = await viewer(shells.issueTicket({ host: "mbp", shellId: null }));
    const ready = await readyOf(v);
    r.send({ t: "shell.output", shellId: ready.shellId, data: "옛 판", replay: false });
    const out = await v.next((f) => f.t === "output");
    expect(out.t === "output" && new TextDecoder().decode(out.data)).toBe("옛 판");
  });

  it("흐름 제어: PAUSE·RESUME 이 shell.flow 로(바뀔 때만). 모르는 relay 에는 보내지 않는다", async () => {
    const r = await relay();
    const v = await viewer(shells.issueTicket({ host: "mbp", shellId: null }));
    const ready = await readyOf(v);
    v.ws.send(encodePause());
    v.ws.send(encodePause());
    expect(await r.next((m) => m.t === "shell.flow")).toEqual({ t: "shell.flow", shellId: ready.shellId, paused: true });
    v.ws.send(encodeResume());
    await r.next((m) => m.t === "shell.flow" && !m.paused);
    v.ws.send(encodeInput("x"));
    await r.next((m) => m.t === "shell.input");
    expect(r.got.filter((m) => m.t === "shell.flow")).toHaveLength(2);

    const old = await relay([]);
    void old;
    const v2 = await viewer(shells.issueTicket({ host: "mbp", shellId: null }));
    await readyOf(v2);
    v2.ws.send(encodePause());
    v2.ws.send(encodeInput("y"));
    await old.next((m) => m.t === "shell.input");
    expect(old.got.filter((m) => m.t === "shell.flow")).toHaveLength(0);
  });

  it("셸이 끝나면 EVENT exit 뒤 1000 으로 닫고, relay 가 없으면 closed", async () => {
    const r = await relay();
    const v = await viewer(shells.issueTicket({ host: "mbp", shellId: null }));
    const ready = await readyOf(v);
    r.send({ t: "shell.exit", shellId: ready.shellId, code: 0, reason: "셸이 끝났습니다 (코드 0)" });
    const ev = await v.next((f) => f.t === "event" && f.event.t === "exit");
    expect(ev).toEqual({ t: "event", event: { t: "exit", reason: "셸이 끝났습니다 (코드 0)" } });
    expect(await v.closed).toBe(1000);
    const none = await viewer(shells.issueTicket({ host: "없는맥", shellId: null }));
    const c = await none.next((f) => f.t === "event");
    expect(c.t === "event" && c.event.t).toBe("closed");
  });

  it("긴 붙여넣기는 relay 한도 안으로 나누고 짝 글자는 가르지 않는다", () => {
    const s = "a".repeat(MAX_SHELL_INPUT - 1) + "😀" + "b".repeat(10);
    const parts = splitInput(s);
    expect(parts.join("")).toBe(s);
    expect(parts.every((p) => p.length <= MAX_SHELL_INPUT)).toBe(true);
    expect(parts[0]!.endsWith("a")).toBe(true);
  });
});
