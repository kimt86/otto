// 원격 접속 모듈(O-115): 실제 core 에 가짜 relay 를 붙여, 표를 받아 붙은 셸에 ssh 한 줄이 들어가는지·다시 붙을 때는 안 들어가는지 본다.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { SHELL_WS_PATH } from "@otto/shared/shell-wire";
import type { CoreToRelay, RelayToCore } from "@otto/shared";
import { afterEach, describe, expect, it } from "vitest";
import { hashToken } from "../cc/hub.ts";
import { startCore, type RunningCore } from "../core.ts";
import { MODULES } from "./index.ts";
import { createRemoteModule } from "./remote.ts";

const TOKEN = "t".repeat(43);
const NET = "example-net.ts.net";
const node = (id: string) => ({ HostName: id, DNSName: `${id}.${NET}.`, OS: "macOS", Online: true, UserID: 1 });
let core: RunningCore | null = null;
const sockets: WebSocket[] = [];
afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.close();
  await core?.stop();
  core = null;
});

async function boot(withRelay = true) {
  const tmp = () => mkdtempSync(path.join(tmpdir(), "otto-remote-"));
  core = await startCore({
    env: {
      OTTO_DATA_DIR: tmp(), OTTO_WEB_PORT: "0", OTTO_MACHINE_PORT: "0", OTTO_RELAY_PORT: "0", OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off",
      OTTO_CC_POLICY_FILE: path.join(tmp(), "none.yaml"), OTTO_POLICY_FILE: path.join(tmp(), "none.yaml"), OTTO_TAILNET: NET,
    },
    modules: MODULES.map((m) => (m.name === "remote" ? createRemoteModule({ run: async () => ({ Self: node("home-mac"), Peer: { a: node("laptop") } }), probe: async () => true }) : m)),
    log: () => {},
  });
  const base = `http://127.0.0.1:${core.ports.web}`;
  const got: CoreToRelay[] = [];
  const alive: string[] = [];
  if (withRelay) {
    core.ctx.repo.createHost("mbp", hashToken(TOKEN));
    const ws = new WebSocket(`ws://127.0.0.1:${core.ports.relay}/relay`);
    sockets.push(ws);
    const send = (m: RelayToCore) => ws.send(JSON.stringify(m));
    ws.addEventListener("message", (e) => {
      const m = JSON.parse(String(e.data)) as CoreToRelay;
      got.push(m);
      if (m.t === "shell.open") alive.push(m.shellId);
      if (m.t === "shell.list") send({ t: "shell.list.result", cmdId: m.cmdId, shells: alive.map((shellId) => ({ shellId, startedAt: new Date().toISOString(), attached: false, cols: 80, rows: 24 })) });
    });
    await new Promise((r) => ws.addEventListener("open", r));
    send({ t: "hello", protocol: 1, host: "mbp", token: TOKEN, version: "0.1.0", epoch: "epoch-aaaa" });
    await until(() => got.some((m) => m.t === "welcome"));
  }
  const ticket = (id: string, shellId = "new", headers: Record<string, string> = {}) =>
    fetch(`${base}/api/remote/machines/${id}/ticket`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ shellId }) });
  const attach = async (id: string, shellId = "new") => {
    const { token, path: p, host } = (await (await ticket(id, shellId)).json()) as { token: string; path: string; host: string };
    expect(p).toBe(SHELL_WS_PATH);
    expect(host).toBe("mbp"); // 셸 끝내기는 맥 이름이 아니라 relay 이름으로 간다
    const opens = got.filter((m) => m.t === "shell.open").length;
    const ws = new WebSocket(`${base.replace("http", "ws")}${p}`);
    sockets.push(ws);
    await new Promise((r) => ws.addEventListener("open", r));
    ws.send(JSON.stringify({ token, cols: 80, rows: 24 }));
    await until(() => got.filter((m) => m.t === "shell.open").length > opens);
    await new Promise((r) => setTimeout(r, 50));
    // 떠남 기록까지 끝난 뒤에 core 를 끈다
    const closed = new Promise((r) => ws.addEventListener("close", r));
    ws.close();
    await closed;
    await until(() => got.some((m) => m.t === "shell.detach" && m.shellId === (got.filter((x) => x.t === "shell.open").at(-1) as { shellId: string }).shellId));
  };
  const inputs = () => got.flatMap((m) => (m.t === "shell.input" ? [m.data] : []));
  return { base, ticket, attach, inputs, alive };
}
async function until(f: () => boolean) {
  for (let i = 0; i < 200 && !f(); i++) await new Promise((r) => setTimeout(r, 10));
  expect(f()).toBe(true);
}

describe("원격 접속 모듈(O-115)", () => {
  it("다른 맥은 새 셸에 ssh 한 줄. 살아 있는 셸에 다시 붙으면 치지 않고, 죽은 셸 ID 면 새로 열어 다시 친다", async () => {
    const r = await boot();
    const line = `exec ssh -o ServerAliveInterval=15 -o ServerAliveCountMax=4 -- dev@laptop.${NET}\r`;
    expect((await fetch(`${r.base}/api/remote/machines/laptop/user`, { method: "PUT", headers: { "content-type": "application/json" }, body: '{"user":"dev"}' })).status).toBe(200);
    await r.attach("laptop");
    expect(r.inputs()).toEqual([line]);
    const id = r.alive[0]!;
    await r.attach("laptop", id);
    expect(r.alive).toEqual([id, id]);
    expect(r.inputs()).toEqual([line]);
    r.alive.length = 0;
    await r.attach("laptop", id);
    expect(r.alive[0]).not.toBe(id);
    expect(r.inputs()).toEqual([line, line]);
  });

  it("이 맥은 아무것도 치지 않는 그냥 셸", async () => {
    const r = await boot();
    await r.attach("home-mac");
    expect(r.alive).toHaveLength(1);
    expect(r.inputs()).toEqual([]);
  });

  it("목록·막는 것: 모르는 맥 404, 다른 사이트 403, 잘못된 사용자 이름 400, relay 가 없으면 503", async () => {
    const r = await boot();
    const list = (await (await fetch(`${r.base}/api/remote/machines`)).json()) as { machines: { id: string; screen: boolean }[] };
    expect(list.machines.map((m) => [m.id, m.screen])).toEqual([["home-mac", true], ["laptop", true]]);
    expect((await r.ticket("nope")).status).toBe(404);
    expect((await r.ticket("laptop", "new", { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await fetch(`${r.base}/api/remote/machines/laptop/user`, { method: "PUT", headers: { "content-type": "application/json" }, body: '{"user":"a;b"}' })).status).toBe(400);
    await core!.stop();
    core = null;
    expect((await (await boot(false)).ticket("laptop")).status).toBe(503);
  });
});
