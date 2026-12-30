// 기기 모듈(O-120): 실제 core 에 가짜 relay 와 가짜 ssh 를 붙여 API·표·원격 접속과의 한 목록을 본다.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { SHELL_WS_PATH } from "@otto/shared/shell-wire";
import type { CoreToRelay, RelayToCore } from "@otto/shared";
import type { MachineList, MachineScan } from "@otto/shared/machines";
import { afterEach, describe, expect, it } from "vitest";
import { hashToken } from "../cc/hub.ts";
import { startCore, type RunningCore } from "../core.ts";
import type { Runner } from "../machines/ssh.ts";
import { MODULES } from "./index.ts";
import { createMachinesModule } from "./machines.ts";
import { createRemoteModule } from "./remote.ts";

const TOKEN = "t".repeat(43);
const NET = "example-net.ts.net";
const KEY = "AAAAC3NzaC1lZDI1NTE5AAAAIJQzd9/Oxs1bKb9v4ZZ757k4TFebVBjlHHQxAAAAAAAA".slice(0, 68);
const node = (id: string) => ({ HostName: id, DNSName: `${id}.${NET}.`, OS: "macOS", Online: true, UserID: 1 });
let core: RunningCore | null = null;
const sockets: WebSocket[] = [];
afterEach(async () => {
  // 셸 소켓이 다 닫힌 뒤에 끈다(닫힘을 감사 기록에 적는다)
  await Promise.all(sockets.splice(0).map((ws) => ws.readyState === ws.CLOSED || new Promise((r) => (ws.addEventListener("close", r), ws.close()))));
  await new Promise((r) => setTimeout(r, 30));
  await core?.stop();
  core = null;
});
const tmp = () => mkdtempSync(path.join(tmpdir(), "otto-machines-"));
const run: Runner = async (bin) => ({ code: 0, stdout: bin.endsWith("keyscan") ? `h ssh-ed25519 ${KEY}` : "otto:ok=1\notto:os=Linux\n", stderr: "", timedOut: false });

async function boot(tail = true) {
  const home = tmp();
  mkdirSync(path.join(home, ".ssh"));
  for (const n of ["id_ed25519", "id_ed25519.pub"]) writeFileSync(path.join(home, ".ssh", n), "ssh-ed25519 A");
  core = await startCore({
    env: {
      OTTO_DATA_DIR: tmp(), OTTO_WEB_PORT: "0", OTTO_MACHINE_PORT: "0", OTTO_RELAY_PORT: "0", OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off",
      OTTO_CC_POLICY_FILE: path.join(tmp(), "none.yaml"), OTTO_POLICY_FILE: path.join(tmp(), "none.yaml"), OTTO_TAILNET: NET,
    },
    modules: MODULES.map((m) =>
      m.name === "remote"
        ? createRemoteModule({ run: async () => (tail ? { Self: node("home-mac"), Peer: { a: node("laptop") } } : Promise.reject(new Error("꺼짐"))), probe: async () => true })
        : m.name === "machines"
          ? createMachinesModule({ enabled: true, run, home, reach: async () => true })
          : m,
    ),
    log: () => {},
  });
  const base = `http://127.0.0.1:${core.ports.web}`;
  core.ctx.repo.createHost("mbp", hashToken(TOKEN));
  const ws = new WebSocket(`ws://127.0.0.1:${core.ports.relay}/relay`);
  sockets.push(ws);
  const got: CoreToRelay[] = [];
  const send = (m: RelayToCore) => ws.send(JSON.stringify(m));
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(String(e.data)) as CoreToRelay;
    got.push(m);
    if (m.t === "shell.list") send({ t: "shell.list.result", cmdId: m.cmdId, shells: [] });
  });
  await new Promise((r) => ws.addEventListener("open", r));
  send({ t: "hello", protocol: 1, host: "mbp", token: TOKEN, version: "0.1.0", epoch: "epoch-aaaa" });
  await until(() => got.some((m) => m.t === "welcome"));
  const req = async (method: string, p: string, body?: unknown, headers: Record<string, string> = {}) => {
    const r = await fetch(`${base}/api${p}`, { method, headers: { "content-type": "application/json", ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: r.status, body: (await r.json()) as Record<string, unknown> };
  };
  /** 표로 붙는다. 표가 틀리면 닫힌 번호 */
  const attach = async (token: string) => {
    const s = new WebSocket(`${base.replace("http", "ws")}${SHELL_WS_PATH}`);
    sockets.push(s);
    await new Promise((r) => s.addEventListener("open", r));
    return await new Promise<number>((r) => {
      s.addEventListener("close", (e) => r(e.code));
      s.addEventListener("message", () => r(0));
      s.send(JSON.stringify({ token, cols: 80, rows: 24 }));
    });
  };
  const inputs = () => got.flatMap((m) => (m.t === "shell.input" ? [m.data] : []));
  const add = async (x: Record<string, unknown> = {}) => (await req("POST", "/machines", { name: "서버", address: "build.example.com", port: 22, user: "dev", auth: { kind: "agent" }, group: "", jump: null, ...x })).body.id as string;
  const trust = async (id: string) => {
    const s = (await req("POST", `/machines/${id}/scan`)).body.scan as MachineScan;
    return req("POST", `/machines/${id}/trust`, { shown: s.fingerprints.map((f) => f.sha256) });
  };
  return { req, attach, inputs, add, trust };
}
async function until(f: () => boolean) {
  for (let i = 0; i < 200 && !f(); i++) await new Promise((r) => setTimeout(r, 10));
  expect(f()).toBe(true);
}

describe("기기 모듈(O-120)", () => {
  it("넣고 지문을 확인하면 누르는 대로 그 기기의 셸이 열린다. 표는 한 번만 쓴다", async () => {
    const r = await boot();
    const id = await r.add();
    expect((await r.req("POST", `/machines/${id}/ticket`, {})).status).toBe(409);
    expect((await r.trust(id)).status).toBe(200);
    expect((await r.req("POST", `/machines/${id}/test`)).body).toMatchObject({ ok: true, facts: { os: "Linux" } });
    // 브라우저가 보낸 run 은 쓰이지 않는다
    const t = (await r.req("POST", `/machines/${id}/ticket`, { run: "touch /tmp/pwn", shellId: "x;id" })).body;
    expect(t).toMatchObject({ path: SHELL_WS_PATH, host: "mbp" });
    expect(await r.attach(t.token as string)).toBe(0);
    await until(() => r.inputs().length === 1);
    expect(r.inputs()[0]).toMatch(new RegExp(`^exec '/usr/bin/ssh' '-F' '[^']+/machines/shell.conf' '--' 'otto-${id}'\r$`));
    expect(await r.attach(t.token as string)).toBe(4001);
    const self = (await r.req("POST", "/machines/self/ticket", {})).body;
    expect(await r.attach(self.token as string)).toBe(0);
    expect(r.inputs()).toHaveLength(1);
  });

  it("막는 것: 다른 사이트 403(읽기도), 틀린 칸 400, 두 번 넣기 409, 모르는 기기 404", async () => {
    const r = await boot();
    for (const site of ["cross-site", "same-site"]) {
      for (const [m, p] of [["GET", "/machines"], ["GET", "/machines/sources"], ["POST", "/machines"], ["POST", "/machines/self/ticket"]] as const) expect((await r.req(m, p, m === "GET" ? undefined : {}, { "sec-fetch-site": site })).status, `${site} ${p}`).toBe(403);
    }
    expect((await r.req("POST", "/machines", {}, { origin: "https://evil.example" })).status).toBe(403);
    expect(await r.req("POST", "/machines", { name: "x", address: "-oProxyCommand=id", port: 22, user: "a", auth: { kind: "agent" } })).toMatchObject({ status: 400, body: { field: "address" } });
    const id = await r.add();
    expect(await r.req("POST", "/machines", { name: "또", address: "build.example.com", port: 22, user: "dev", auth: { kind: "agent" } })).toMatchObject({ status: 409, body: { error: "exists", id } });
    for (const p of ["scan", "trust", "test", "ticket"]) expect((await r.req("POST", `/machines/m_zzzzzzzzzz/${p}`, {})).status, p).toBe(404);
    expect((await r.req("DELETE", "/machines/self")).status).toBe(404);
  });

  it("감사 기록에는 id 와 종류만 — 주소·계정·열쇠 경로는 없다", async () => {
    const r = await boot();
    const id = await r.add({ auth: { kind: "key", path: "~/.ssh/id_ed25519" } });
    await r.trust(id);
    await r.req("POST", `/machines/${id}/test`);
    await r.req("POST", `/machines/${id}/ticket`, {});
    await r.req("DELETE", `/machines/${id}`);
    const rows = core!.ctx.repo.listAudit().filter((a) => a.action.startsWith("machine."));
    expect(rows.map((a) => a.action).sort()).toEqual(["machine.added", "machine.removed", "machine.shell.ticket", "machine.tested", "machine.trusted"]);
    expect(JSON.stringify(rows)).not.toMatch(/build\.example|dev|id_ed25519/);
  });

  it("원격 접속과 한 목록: 전에 적은 이름을 잇고, 넣은 맥은 그 기록으로 들어가고, 넣은 서버도 나온다", async () => {
    const r = await boot();
    expect((await r.req("PUT", "/remote/machines/laptop/user", { user: "dev2" })).status).toBe(200);
    expect((await r.req("GET", "/machines/sources")).body).toMatchObject({ tailnet: [{ id: "laptop", user: "dev2", address: `laptop.${NET}` }] });
    const mac = await r.add({ name: "노트북", address: `laptop.${NET}`, user: "dev2" });
    const srv = await r.add();
    const rows = async () => (await r.req("GET", "/remote/machines")).body.machines as Record<string, unknown>[];
    expect((await rows()).map((m) => [m.id, m.name, m.machineId, m.screen, m.blocked ?? false])).toEqual([["home-mac", "home-mac", "self", true, false], ["laptop", "노트북", mac, true, true], [srv, "서버", srv, false, true]]);
    // 지문을 확인하기 전에는 원격 접속에서도 열리지 않는다
    expect((await r.req("POST", "/remote/machines/laptop/ticket", {})).status).toBe(409);
    await r.trust(mac);
    expect(await r.attach((await r.req("POST", "/remote/machines/laptop/ticket", {})).body.token as string)).toBe(0);
    await until(() => r.inputs().length === 1);
    expect(r.inputs()[0]).toContain(`'otto-${mac}'`);
    // 여기서 이름을 바꿔도 기록은 하나다
    expect((await r.req("PUT", "/remote/machines/laptop/user", { user: "dev3" })).status).toBe(200);
    expect(((await r.req("GET", "/machines")).body as unknown as MachineList).machines.find((m) => m.id === mac)).toMatchObject({ user: "dev3", tailnet: "laptop" });
    expect((await r.req("PUT", "/remote/machines/laptop/user", { user: "a;b" })).status).toBe(400);
  });

  it("테일스케일이 꺼져 있어도 넣은 기기는 나온다", async () => {
    const r = await boot(false);
    expect((await r.req("GET", "/remote/machines")).status).toBe(503);
    const id = await r.add();
    expect((await r.req("GET", "/remote/machines")).body.machines).toMatchObject([{ id, screenUrl: null }]);
    expect((await r.req("GET", "/machines")).status).toBe(200);
  });
});
