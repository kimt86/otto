// 기기(O-120) — 진짜 ssh 와 임시 sshd 로: 지문·접속·경유·바뀐 지문·끊긴 뒤 다시 붙기·-R·core 가 죽었을 때. sshd 가 없는 곳에서는 건너뛴다.
import { execFile, spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MachineService, type MachineDeps } from "./service.ts";
import { SSH_BIN } from "./ssh.ts";
import { freePort, hasSshd, releasePort, SshLab, until } from "./test-sshd.ts";
import { tunnelArgs } from "./tunnel.ts";

const me = os.userInfo().username;
const FAST = { backoff: [100, 200, 400], steadyMs: 500, readyMs: 10_000, slowMs: 60_000 };
const far = (port: number) => ({ host: "far", version: "1", machineId: "i".repeat(24), port, at: 1 });

describe.skipIf(!hasSshd)("진짜 ssh", { timeout: 40_000 }, () => {
  let lab: SshLab;
  let s: MachineService;
  let hub: http.Server;
  let hubPort = 0;
  const ports: number[] = [];
  const hosts = ["local"];
  const port = async () => {
    const p = await freePort();
    ports.push(p);
    return p;
  };
  const make = (o: Partial<MachineDeps> = {}) => {
    const kv: Record<string, string> = {};
    return new MachineService({ dataDir: lab.p("data"), load: (k) => kv[k] ?? null, save: (k, v) => void (kv[k] = v), changed: () => {}, connectedHosts: () => hosts, tailnet: async () => [], installer: () => undefined, enabled: true, tunnel: FAST, ...o });
  };
  beforeEach(async () => {
    lab = new SshLab();
    s = make();
    hub = http.createServer((_q, r) => r.end("hub")).listen(0, "127.0.0.1");
    await new Promise((r) => hub.once("listening", r));
    hubPort = (hub.address() as AddressInfo).port;
  });
  afterEach(async () => {
    await s.close();
    await lab.close();
    hub.closeAllConnections();
    hub.close();
    for (const p of ports.splice(0)) releasePort(p);
    hosts.splice(0, 9, "local");
  });
  const add = (p: number, x: Record<string, unknown> = {}) => {
    const r = s.add({ name: `기기 ${p}`, address: "127.0.0.1", port: p, user: me, auth: { kind: "key", path: lab.p("user") }, group: "", jump: null, ...x });
    if (!r.ok) throw new Error(JSON.stringify(r));
    return r.id;
  };
  const trust = async (id: string, replace = false) => {
    const r = await s.scan(id);
    if (!r?.ok) throw new Error(JSON.stringify(r));
    expect(s.trust(id, r.scan.fingerprints.map((f) => f.sha256), replace)).toBe("ok");
    return r.scan;
  };
  const state = async (id: string) => (await s.list()).machines.find((m) => m.id === id)!;
  const over = (p: number) => fetch(`http://127.0.0.1:${p}/`, { signal: AbortSignal.timeout(2_000), headers: { connection: "close" } }).then((r) => r.text(), () => null);
  /** 이 시험의 설정 파일로 도는 ssh 만 */
  const sshPids = async (id: string): Promise<number[]> => {
    const text = await new Promise<string>((r) => execFile("/bin/ps", ["-axww", "-o", "pid=,stat=,command="], { maxBuffer: 8 << 20 }, (_e, o) => r(o)));
    return text.split("\n").flatMap((l) => {
      const m = /^\s*(\d+) (\S+)\s+\S*ssh -F /.exec(l);
      return m && !m[2]!.startsWith("Z") && l.includes(s.files.batch) && l.includes(`otto-${id}`) ? [Number(m[1])] : [];
    });
  };

  it("지문을 확인하고 들어가 살펴본다. 지문은 ssh-keygen 이 셈한 것과 같다", async () => {
    const p = await port();
    await lab.start(p);
    const id = add(p);
    const scan = await trust(id);
    const want = await new Promise<string>((r) => execFile("/usr/bin/ssh-keygen", ["-lf", lab.p(`host${p}.pub`)], (_e, o) => r(o.split(" ")[1]!)));
    expect(scan.fingerprints).toEqual([{ type: "ssh-ed25519", sha256: want }]);
    expect(await s.test(id)).toMatchObject({ ok: true, facts: { os: process.platform === "darwin" ? "macOS" : "Linux", arch: expect.stringMatching(/^(arm64|x86_64|aarch64)$/) } });
    expect((await state(id)).state).toBe("ready");
  });

  it("막힌 까닭을 나눈다: 닿지 않음 · 열쇠 거절 · 암호 문구 · 지문 모름 · 지문 바뀜", async () => {
    const p = await port();
    const id = add(p);
    expect(await s.scan(id)).toEqual({ ok: false, fail: { reason: "unreachable" } });
    await lab.start(p);
    expect(await s.test(id)).toEqual({ ok: false, fail: { reason: "hostkey_unknown" } });
    await trust(id);
    lab.key("other");
    lab.key("locked", "문구 pass");
    lab.allow("locked");
    const as = (key: string) => s.update(id, { name: "x", address: "127.0.0.1", port: p, user: me, auth: { kind: "key", path: lab.p(key) }, group: "", jump: null });
    as("other");
    expect(await s.test(id)).toEqual({ ok: false, fail: { reason: "auth_denied" } });
    expect((await state(id)).state).toBe("blocked");
    as("locked");
    expect(await s.test(id)).toEqual({ ok: false, fail: { reason: "key_locked" } });
    as("user");
    expect(await s.test(id)).toMatchObject({ ok: true });
    await lab.stop(p);
    expect(await s.test(id)).toEqual({ ok: false, fail: { reason: "unreachable" } });
    // 같은 자리에 다른 호스트 키
    await lab.start(p, "stranger");
    expect(await s.test(id)).toEqual({ ok: false, fail: { reason: "hostkey_changed" } });
    expect(await s.scan(id)).toMatchObject({ ok: true, scan: { match: "changed" } });
    await trust(id, true);
    expect(await s.test(id)).toMatchObject({ ok: true });
  });

  it("경유: 지문을 경유로 읽고 들어간다. 경유가 막히면 어느 기기가 왜인지 안다", async () => {
    const [a, b] = [await port(), await port()];
    await lab.start(a);
    await lab.start(b);
    const hop = add(a);
    const end = add(b, { jump: hop });
    // 경유 기기의 지문을 아직 확인하지 않았다
    expect(await s.scan(end)).toEqual({ ok: false, fail: { reason: "jump_failed", via: hop, viaReason: "hostkey_unknown" } });
    await trust(hop);
    await trust(end);
    expect(await s.test(end)).toMatchObject({ ok: true });
    await lab.stop(b);
    expect(await s.test(end)).toEqual({ ok: false, fail: { reason: "unreachable" } });
    await lab.stop(a);
    await lab.start(a, "stranger");
    expect(await s.test(end)).toEqual({ ok: false, fail: { reason: "jump_failed", via: hop, viaReason: "hostkey_changed" } });
    await lab.stop(a);
    expect(await s.test(end)).toEqual({ ok: false, fail: { reason: "jump_failed", via: hop, viaReason: "unreachable" } });
  });

  it("연결 붙들기: -R 로 hub 에 닿고, 끊기면 다시 붙고, 닫으면 포트도 닫힌다. 설치하지 않은 기기에는 돌지 않는다", async () => {
    const [p, r] = [await port(), await port()];
    await lab.start(p);
    const id = add(p);
    await trust(id);
    s.startTunnels(hubPort);
    await new Promise((x) => setTimeout(x, 300));
    expect(await sshPids(id)).toEqual([]);
    s.setInstalled(id, far(r));
    await until(async () => (await over(r)) === "hub");
    // relay 가 hub 에 붙어야 「연결됨」
    expect((await state(id)).state).toBe("connecting");
    hosts.push("far");
    await until(async () => (await state(id)).state === "connected");
    // 기기가 꺼짐: sshd 를 끄고 이어진 연결도 끊는다
    await lab.stop(p);
    const kids = await sshPids(id);
    expect(kids).toHaveLength(1);
    process.kill(kids[0]!, "SIGKILL");
    await until(async () => (await state(id)).state === "away");
    expect(await over(r)).toBeNull();
    await lab.start(p);
    await until(async () => (await over(r)) === "hub");
    await until(async () => (await state(id)).state === "connected");
    await s.close();
    await until(async () => (await over(r)) === null);
    expect(await sshPids(id)).toEqual([]);
  });

  it("경유 뒤의 기기도 붙든다", async () => {
    const [a, b, r] = [await port(), await port(), await port()];
    await lab.start(a);
    await lab.start(b);
    const hop = add(a);
    const end = add(b, { jump: hop });
    await trust(hop);
    await trust(end);
    s.setInstalled(end, far(r));
    s.startTunnels(hubPort);
    await until(async () => (await over(r)) === "hub");
  });

  it("연결 중에 지문이 바뀌면 다시 붙지 않고 막는다. 확인하면 이어진다", async () => {
    const [p, r] = [await port(), await port()];
    await lab.start(p);
    const id = add(p);
    await trust(id);
    s.setInstalled(id, far(r));
    hosts.push("far");
    s.startTunnels(hubPort);
    await until(async () => (await state(id)).state === "connected");
    await lab.stop(p);
    const [pid] = await sshPids(id);
    await lab.start(p, "stranger");
    process.kill(pid!, "SIGKILL");
    await until(async () => (await state(id)).fail?.reason === "hostkey_changed");
    expect((await state(id)).state).toBe("blocked");
    await new Promise((x) => setTimeout(x, 1_000));
    expect(await sshPids(id)).toEqual([]);
    await trust(id, true);
    await until(async () => (await state(id)).state === "connected");
  });

  it("그 기기의 sshd 가 포트를 바깥에 열면(GatewayPorts yes) 바로 끊고 막는다", async () => {
    const [p, r] = [await port(), await port()];
    await lab.start(p, undefined, "GatewayPorts yes");
    const id = add(p);
    await trust(id);
    s.setInstalled(id, far(r));
    s.startTunnels(hubPort);
    await until(async () => (await state(id)).fail?.reason === "gateway_ports");
    await until(async () => (await over(r)) === null);
    expect(await sshPids(id)).toEqual([]);
  });

  it("core 가 SIGKILL 로 죽어도 ssh 가 남지 않는다", async () => {
    const [p, r] = [await port(), await port()];
    await lab.start(p);
    const id = add(p);
    await trust(id);
    s.shell(id); // 설정 파일을 지금 기록으로
    const script = lab.p("core.mjs");
    const args = tunnelArgs({ machine: s.machine(id)!, chain: [], port: r }, s.files, hubPort);
    writeFileSync(script, `import { spawn } from "node:child_process"; spawn(${JSON.stringify(SSH_BIN)}, ${JSON.stringify(args)}, { stdio: ["pipe", "ignore", "ignore"] }); setInterval(() => {}, 1000);`);
    const core = spawn(process.execPath, [script], { stdio: "ignore" });
    await until(async () => (await over(r)) === "hub");
    expect(await sshPids(id)).toHaveLength(1);
    core.kill("SIGKILL");
    await until(async () => (await sshPids(id)).length === 0);
    expect(await over(r)).toBeNull();
  });

  it("주입: 옵션·명령처럼 생긴 값은 아무것도 돌리지 않는다. 셸 한 줄은 실제 zsh 에서 그 기기로만 간다", async () => {
    const mark = lab.p("PWNED");
    const home = lab.p("home");
    mkdirSync(path.join(home, ".ssh"), { recursive: true });
    writeFileSync(path.join(home, ".ssh/config"), `Host -oProxyCommand=id\nMatch exec "touch ${mark}"\n  User x\nHost ok\n  HostName a;touch\n`);
    const t = make({ home, dataDir: lab.p("data2") });
    expect((await t.sources()).config).toEqual([]);
    for (const v of [`-oProxyCommand=touch ${mark}`, `x;touch ${mark}`, `$(touch ${mark})`])
      for (const x of [{ address: v }, { user: v }, { jump: v }, { auth: { kind: "config", alias: v } }, { auth: { kind: "key", path: v } }]) expect(s.add({ name: v, address: "127.0.0.1", port: 22, user: me, auth: { kind: "agent" }, group: v, jump: null, ...x }).ok).toBe(false);
    // 이름과 묶음은 무엇이든 되지만 명령에 닿지 않는다
    const p = await port();
    await lab.start(p);
    const id = add(p, { name: `'; touch ${mark}; '`, group: `$(touch ${mark})` });
    await trust(id);
    expect(await s.test(id)).toMatchObject({ ok: true });
    const x = s.shell(id);
    if (!x.ok || !x.run) throw new Error();
    const out = await new Promise<string>((done) => {
      const c = spawn("/bin/zsh", ["-f", "-c", x.run!], { stdio: ["pipe", "pipe", "ignore"] });
      let o = "";
      c.stdout.on("data", (d) => (o += d));
      c.on("close", () => done(o));
      c.stdin.end("echo in-$((40+2))\nexit\n");
    });
    expect(out).toContain("in-42");
    expect(existsSync(mark)).toBe(false);
  });
});
