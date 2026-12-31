// 기기 모듈(O-120): 실제 core 에 가짜 relay 와 가짜 ssh 를 붙여 API·표·원격 접속과의 한 목록을 본다.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { MachineList, MachineScan } from "@otto/shared/machines";
import { afterEach, describe, expect, it } from "vitest";
import { hashToken } from "../cc/hub.ts";
import { startCore, type RunningCore } from "../core.ts";
import type { Runner } from "../machines/ssh.ts";
import { fakeTermRelay } from "../machines/test-relay.ts";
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
  const relay = await fakeTermRelay(core.ports.relay!, "mbp", TOKEN);
  sockets.push(relay.ws);
  const req = async (method: string, p: string, body?: unknown, headers: Record<string, string> = {}) => {
    const r = await fetch(`${base}/api${p}`, { method, headers: { "content-type": "application/json", ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: r.status, body: (await r.json()) as Record<string, unknown> };
  };
  const add = async (x: Record<string, unknown> = {}) => (await req("POST", "/machines", { name: "서버", address: "build.example.com", port: 22, user: "dev", auth: { kind: "agent" }, group: "", jump: null, ...x })).body.id as string;
  const trust = async (id: string) => {
    const s = (await req("POST", `/machines/${id}/scan`)).body.scan as MachineScan;
    return req("POST", `/machines/${id}/trust`, { shown: s.fingerprints.map((f) => f.sha256) });
  };
  return { req, relay, add, trust };
}
async function until(f: () => boolean) {
  for (let i = 0; i < 200 && !f(); i++) await new Promise((r) => setTimeout(r, 10));
  expect(f()).toBe(true);
}

describe("기기 모듈(O-120)", () => {
  it("넣고 지문을 확인하면 누르는 대로 이 맥의 지킴이에 ssh 칸이 열리고, 다시 누르면 그 칸이다", async () => {
    const r = await boot();
    const id = await r.add();
    const open = async (x: string, b: unknown = {}) => r.req("POST", `/machines/${x}/term`, b);
    expect(await open(id)).toMatchObject({ status: 409, body: { error: "hostkey_unknown" } });
    expect((await r.trust(id)).status).toBe(200);
    expect((await r.req("POST", `/machines/${id}/test`)).body).toMatchObject({ ok: true, facts: { os: "Linux" } });
    // 브라우저가 보낸 글은 쓰이지 않는다. 겹쳐 눌러도 하나다
    const both = await Promise.all([open(id, { run: "touch /tmp/pwn", command: "id" }), open(id)]);
    expect(both.map((x) => x.body)).toEqual([{ host: "mbp", pane: "wkaaaa01:p1" }, { host: "mbp", pane: "wkaaaa01:p1" }]);
    expect(r.relay.opens()).toHaveLength(1);
    expect(r.relay.opens()[0]).toMatchObject({ label: "서버", machine: id });
    expect(r.relay.opens()[0]!.command).toMatch(new RegExp(`^exec '/usr/bin/ssh' '-F' '[^']+/machines/shell.conf' '--' 'otto-${id}'$`));
    await new Promise((x) => setTimeout(x, 1100));
    expect((await open(id)).body.pane).toBe("wkaaaa01:p1");
    // 이 맥은 그냥 셸
    expect((await open("self")).body).toEqual({ host: "mbp", pane: "wkaaaa02:p1" });
    expect(r.relay.opens()[1]).not.toHaveProperty("command");
  });

  it("열쇠 등록은 명령이 채워진 이 맥의 터미널로 연다. 비밀번호는 요청에도 기록에도 자리가 없고, 다시 누르면 그 칸이다", async () => {
    const r = await boot();
    const id = await r.add({ auth: { kind: "key", path: "~/.ssh/id_ed25519" } });
    // 지문을 확인하기 전에는 비밀번호를 칠 자리를 열지 않는다
    expect((await r.req("POST", `/machines/${id}/key-term`)).status).toBe(404);
    await r.trust(id);
    const key = () => r.req("POST", `/machines/${id}/key-term`, { password: "hunter2" });
    expect(await key()).toEqual({ status: 200, body: { host: "mbp", pane: "wkaaaa01:p1" } });
    expect((await key()).body).toEqual({ host: "mbp", pane: "wkaaaa01:p1" });
    expect(r.relay.opens()).toHaveLength(1);
    const o = r.relay.opens()[0]!;
    expect(o.command).toMatch(/^ssh-copy-id .*; exit$/);
    expect(o).toMatchObject({ task: `key:${id}` });
    // ssh 칸이 아니다 — 끊겼다고 적거나 다시 이어 열지 않는다
    expect(o.machine).toBeUndefined();
    expect(JSON.stringify([o, core!.ctx.repo.listAudit(200)])).not.toContain("hunter2");
    r.relay.terms[0]!.exited = { code: 0, signal: null, at: new Date().toISOString() } as never;
    r.relay.list();
    await new Promise((x) => setTimeout(x, 1100));
    expect((await key()).body).toEqual({ host: "mbp", pane: "wkaaaa02:p1" });
    expect((await r.req("POST", "/machines/m_zzzzzzzzzz/key-term")).status).toBe(404);
  });

  it("CLI 로그인·설치는 표의 공식 명령만. 다른 기기는 브라우저 없이 되는 로그인으로", async () => {
    const r = await boot();
    const relay = r.relay;
    const task = (agent: string, what: unknown, host = "mbp") => r.req("POST", `/agents/${host}/${agent}/task`, { do: what, command: "touch /tmp/pwn" });
    const both = await Promise.all([task("claude", "login"), task("claude", "login")]);
    expect(both.map((x) => x.status)).toEqual([200, 200]);
    expect(both[0]!.body).toEqual(both[1]!.body);
    expect(relay.opens()).toHaveLength(1);
    expect(relay.opens()[0]).toMatchObject({ task: "login:claude" });
    expect(relay.opens()[0]!.command).toMatch(/^PATH="[^"]+" claude auth login; exit$/);
    expect((await task("claude", "install")).status).toBe(200);
    expect(relay.opens()[1]!.command).not.toContain("pwn");
    core!.ctx.repo.createHost("far", hashToken("f".repeat(43)));
    const far = await fakeTermRelay(core!.ports.relay!, "far", "f".repeat(43), { machineId: "machine-id-aaaaaaaa" });
    sockets.push(far.ws);
    await task("codex", "login", "far");
    await task("codex", "login");
    expect(far.opens()[0]!.command).toMatch(/ codex login --device-auth; exit$/);
    expect(relay.opens()[2]!.command).toMatch(/ codex login; exit$/);
    expect((await task("nope", "login")).status).toBe(400);
    expect((await task("claude", "logout")).status).toBe(400);
    expect((await task("claude", "login", "gone")).status).toBe(409);
    expect(core!.ctx.repo.listAudit(200).filter((a) => a.action.startsWith("cc.agent.task")).map((a) => a.detail)).toEqual(expect.arrayContaining([{ do: "login" }, { do: "install" }]));
  });

  it("끊긴 ssh 는 저절로 다시 치지 않는다: 끊긴 줄로 두고 이름에 적고, 누르면 새 칸을 연다", async () => {
    const r = await boot();
    const id = await r.add();
    await r.trust(id);
    const open = async () => (await r.req("POST", `/machines/${id}/term`, {})).body.pane;
    const cut = async () => ((await r.req("GET", "/machines")).body as unknown as MachineList).machines.find((m) => m.id === id)!.cut;
    await open();
    expect(await cut()).toBe(false);
    // 이 맥이 다시 켜져 지킴이가 되살린 칸 — 안에는 이 맥의 셸이 돈다
    const [t] = r.relay.terms;
    t!.restored = true;
    r.relay.list();
    await until(() => t!.label === "서버 (끊김)");
    expect(await cut()).toBe(true);
    r.relay.list();
    await new Promise((x) => setTimeout(x, 1100));
    expect(t!.label).toBe("서버 (끊김)");
    expect(r.relay.opens()).toHaveLength(1);
    expect(await open()).toBe("wkaaaa02:p1");
    expect(await cut()).toBe(false);
    // 사용자가 끝낸 것은 끊긴 것이 아니다
    for (const [code, want, closed] of [[0, false], [255, true], [255, false, true]] as const) {
      r.relay.terms[1]!.exited = { at: new Date().toISOString(), code, signal: null, ...(closed ? { closed } : {}) };
      r.relay.list();
      await new Promise((x) => setTimeout(x, 30));
      expect(await cut(), String(code)).toBe(want);
    }
  });

  it("설치한 기기는 그 기기의 지킴이에서 셸을 연다. 그 relay 가 없으면 이 맥에서 ssh", async () => {
    const r = await boot();
    const id = await r.add();
    await r.trust(id);
    core!.ctx.repo.createHost("far", hashToken("f".repeat(43)));
    core!.ctx.services.get("machines")!.setInstalled(id, { host: "far", version: "aaaaaaaaaaaa", port: 20001, at: Date.now(), machineId: "machine-id-aaaaaaaa" });
    expect((await r.req("POST", `/machines/${id}/term`, {})).body.host).toBe("mbp");
    const far = await fakeTermRelay(core!.ports.relay!, "far", "f".repeat(43), { machineId: "machine-id-aaaaaaaa" });
    sockets.push(far.ws);
    await new Promise((x) => setTimeout(x, 30));
    expect((await r.req("POST", `/machines/${id}/term`, {})).body).toEqual({ host: "far", pane: "wkaaaa01:p1" });
    expect(far.opens()[0]).not.toHaveProperty("command");
    // 되살아난 셸은 그 기기의 것이라 그대로 쓴다
    far.terms[0]!.restored = true;
    far.list();
    await new Promise((x) => setTimeout(x, 1100));
    expect((await r.req("POST", `/machines/${id}/term`, {})).body.pane).toBe("wkaaaa01:p1");
  });

  it("막는 것: 다른 사이트 403(읽기도), 틀린 칸 400, 두 번 넣기 409, 모르는 기기 404", async () => {
    const r = await boot();
    for (const site of ["cross-site", "same-site"]) {
      for (const [m, p] of [["GET", "/machines"], ["GET", "/machines/sources"], ["POST", "/machines"], ["POST", "/machines/self/term"]] as const) expect((await r.req(m, p, m === "GET" ? undefined : {}, { "sec-fetch-site": site })).status, `${site} ${p}`).toBe(403);
    }
    expect((await r.req("POST", "/machines", {}, { origin: "https://evil.example" })).status).toBe(403);
    expect(await r.req("POST", "/machines", { name: "x", address: "-oProxyCommand=id", port: 22, user: "a", auth: { kind: "agent" } })).toMatchObject({ status: 400, body: { field: "address" } });
    const id = await r.add();
    expect(await r.req("POST", "/machines", { name: "또", address: "build.example.com", port: 22, user: "dev", auth: { kind: "agent" } })).toMatchObject({ status: 409, body: { error: "exists", id } });
    for (const p of ["scan", "trust", "test", "term"]) expect((await r.req("POST", `/machines/m_zzzzzzzzzz/${p}`, {})).status, p).toBe(404);
    expect((await r.req("DELETE", "/machines/self")).status).toBe(404);
  });

  it("감사 기록에는 id 와 종류만 — 주소·계정·열쇠 경로는 없다", async () => {
    const r = await boot();
    const id = await r.add({ auth: { kind: "key", path: "~/.ssh/id_ed25519" } });
    await r.trust(id);
    await r.req("POST", `/machines/${id}/test`);
    await r.req("POST", `/machines/${id}/term`, {});
    await r.req("DELETE", `/machines/${id}`);
    const rows = core!.ctx.repo.listAudit().filter((a) => a.action.startsWith("machine."));
    expect(rows.map((a) => a.action).sort()).toEqual(["machine.added", "machine.removed", "machine.terminal", "machine.tested", "machine.trusted"]);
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
    expect((await r.req("POST", "/remote/machines/laptop/term", {})).status).toBe(409);
    await r.trust(mac);
    expect((await r.req("POST", "/remote/machines/laptop/term", {})).body).toMatchObject({ host: "mbp" });
    expect(r.relay.opens()[0]).toMatchObject({ machine: mac, label: "노트북", command: expect.stringContaining(`'otto-${mac}'`) });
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
