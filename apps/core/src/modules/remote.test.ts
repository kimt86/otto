// 원격 접속 모듈(O-115): 실제 core 에 가짜 relay 를 붙여, 다른 맥은 이 맥의 지킴이에 ssh 칸으로 열리는지·이미 열린 칸으로 가는지 본다.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { hashToken } from "../cc/hub.ts";
import { startCore, type RunningCore } from "../core.ts";
import { fakeTermRelay } from "../machines/test-relay.ts";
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
  const relay = withRelay ? (core.ctx.repo.createHost("mbp", hashToken(TOKEN)), await fakeTermRelay(core.ports.relay!, "mbp", TOKEN)) : null;
  if (relay) sockets.push(relay.ws);
  const open = (id: string, headers: Record<string, string> = {}) => fetch(`${base}/api/remote/machines/${id}/term`, { method: "POST", headers });
  const pane = async (id: string) => ((await (await open(id)).json()) as { pane: string }).pane;
  return { base, open, pane, opens: () => relay!.opens() };
}

describe("원격 접속 모듈(O-115)", () => {
  it("다른 맥은 ssh 한 줄. 이미 열린 칸이 있으면 그 칸이다", async () => {
    const r = await boot();
    expect((await fetch(`${r.base}/api/remote/machines/laptop/user`, { method: "PUT", headers: { "content-type": "application/json" }, body: '{"user":"dev"}' })).status).toBe(200);
    const first = await r.pane("laptop");
    expect(await r.pane("laptop")).toBe(first);
    expect(r.opens()).toMatchObject([{ machine: "tailnet:laptop", command: `exec ssh -o ServerAliveInterval=15 -o ServerAliveCountMax=4 -- dev@laptop.${NET}` }]);
  });

  it("이 맥은 그냥 셸", async () => {
    const r = await boot();
    await r.pane("home-mac");
    expect(r.opens()).toMatchObject([{ machine: "self" }]);
    expect(r.opens()[0]).not.toHaveProperty("command");
  });

  it("목록·막는 것: 모르는 맥 404, 다른 사이트 403, 잘못된 사용자 이름 400, relay 가 없으면 409", async () => {
    const r = await boot();
    const list = (await (await fetch(`${r.base}/api/remote/machines`)).json()) as { machines: { id: string; screen: boolean }[] };
    expect(list.machines.map((m) => [m.id, m.screen])).toEqual([["home-mac", true], ["laptop", true]]);
    expect((await r.open("nope")).status).toBe(404);
    expect((await r.open("laptop", { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await fetch(`${r.base}/api/remote/machines/laptop/user`, { method: "PUT", headers: { "content-type": "application/json" }, body: '{"user":"a;b"}' })).status).toBe(400);
    await core!.stop();
    core = null;
    expect((await (await boot(false)).open("laptop")).status).toBe(409);
  });
});
