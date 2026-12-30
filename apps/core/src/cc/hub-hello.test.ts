// hub 의 hello 문(O-120 §7) — hello 전 큰 프레임은 끊고, 기기 id 가 다르면 거절하고, 틀린 토큰은 몇 번까지만 기록한다.
import { connect } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { AUTH_FAILS, hashToken, PRE_HELLO_BYTES, RelayHub } from "./hub.ts";

const TOKEN = "t".repeat(43);
let repo: Repo;
let hub: RelayHub;
let port: number;
beforeEach(async () => {
  repo = new Repo(openDb(":memory:"));
  hub = new RelayHub(repo, () => {});
  repo.createHost("far", hashToken(TOKEN));
  port = await hub.listen(0);
});
afterEach(() => hub.close());

/** 붙어서 글을 보내고 welcome 또는 닫힌 번호를 기다린다 */
const hello = (first: string, then?: string) =>
  new Promise<{ welcome: boolean; code: number | null }>((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`);
    ws.addEventListener("open", () => ws.send(first));
    ws.addEventListener("message", () => {
      if (then === undefined) return resolve({ welcome: true, code: null }), ws.close();
      ws.send(then);
      setTimeout(() => (resolve({ welcome: true, code: ws.readyState === ws.OPEN ? null : 0 }), ws.close()), 150);
    });
    ws.addEventListener("close", (e) => resolve({ welcome: false, code: e.code }));
  });
const msg = (x: Record<string, unknown> = {}) => JSON.stringify({ t: "hello", protocol: 1, host: "far", token: TOKEN, version: "1", epoch: "epoch-aaaa", ...x });
const fails = () => repo.listAudit().filter((a) => a.action === "relay.auth_failed");

describe("hub hello", () => {
  it("hello 전에 4KB 를 넘게 보내면 읽지 않고 끊는다. hello 뒤의 큰 프레임은 된다", async () => {
    expect(await hello(msg({ pad: "x".repeat(PRE_HELLO_BYTES) }))).toEqual({ welcome: false, code: 1006 });
    expect(await hello(msg(), JSON.stringify({ t: "pad", pad: "x".repeat(200_000) }))).toEqual({ welcome: true, code: null });
  });
  it("hello 전의 이진 프레임은 끊는다. 조각으로 나눠 보내도 4KB 를 넘으면 끊는다", async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`);
    await new Promise((r) => ws.addEventListener("open", r));
    ws.send(new Uint8Array(8));
    expect(await new Promise((r) => ws.addEventListener("close", (e) => r(e.code)))).toBe(1006);
    const raw = connect(port, "127.0.0.1");
    raw.on("error", () => {});
    raw.write("GET /relay HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: AAAAAAAAAAAAAAAAAAAAAA==\r\n\r\n");
    await new Promise((r) => raw.once("data", r));
    const closed = new Promise((r) => raw.once("close", () => r("closed")));
    // 1MB 짜리라고 알린 텍스트 프레임의 앞부분만 조금씩
    raw.write(Buffer.from([0x81, 0xff, 0, 0, 0, 0, 0, 0x10, 0, 0, 0, 0, 0, 0]));
    for (let i = 0; i < 6; i++) {
      raw.write(Buffer.alloc(1000, 120));
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(await Promise.race([closed, new Promise((r) => setTimeout(() => r("열림"), 2_000))])).toBe("closed");
  });
  it("기기에 설치한 relay 는 적어 둔 기기 id 를 실어야 한다", async () => {
    const id = "m".repeat(24);
    hub.setMachineIdOf((h) => (h === "far" ? id : null));
    expect((await hello(msg())).code).toBe(4001);
    expect((await hello(msg({ machineId: "n".repeat(24) }))).code).toBe(4001);
    expect(fails().map((a) => (a.detail as { reason: string }).reason)).toEqual(["machine_id", "machine_id"]);
    expect((await hello(msg({ machineId: id }))).welcome).toBe(true);
    hub.setMachineIdOf(() => null);
    expect((await hello(msg())).welcome).toBe(true);
  });
  it("틀린 토큰은 몇 번까지만 기록하고, 그동안에도 맞는 토큰은 받는다", async () => {
    for (let i = 0; i < AUTH_FAILS + 5; i++) expect((await hello(msg({ token: "x".repeat(43) }))).welcome).toBe(false);
    expect(fails()).toHaveLength(AUTH_FAILS);
    expect((await hello(msg())).welcome).toBe(true);
  });
});
