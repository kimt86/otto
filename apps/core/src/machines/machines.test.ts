// 기기(O-120) — 값 검사·설정 파일·argv·셸 한 줄·~/.ssh/config 읽기·까닭 가르기. ssh 를 부르지 않는다(실제 접속은 live.test.ts).
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { classify } from "./fail.ts";
import { fingerprint, matchKeys, parseHostKeys } from "./hostkey.ts";
import { INSPECT_SCRIPT, parseFacts } from "./inspect.ts";
import { jumpChain, MACHINES_BAD_KEY, MACHINES_KEY, parseInput, parseMachinesKv, type Machine } from "./model.ts";
import { MachineService, type MachineDeps, type TailnetMac } from "./service.ts";
import { readConfigHosts, readKeys } from "./ssh-config.ts";
import { copyIdLine, renderConfig, shellLine, sshArgs, sshEnv, sshFiles, type Runner } from "./ssh.ts";
import { readyCommand, tunnelArgs } from "./tunnel.ts";

const tmp = () => mkdtempSync(path.join(tmpdir(), "otto-machines-"));
const F = sshFiles("/srv/otto/data");
const HOME = "/home/me";
const KEY = "AAAAC3NzaC1lZDI1NTE5AAAAIJQzd9/Oxs1bKb9v4ZZ757k4TFebVBjlHHQxAAAAAAAA".slice(0, 68);
const m = (x: Partial<Machine> = {}): Machine => ({ id: "m_aaaaaaaaaa", name: "서버", address: "build.example.com", port: 22, user: "dev", auth: { kind: "key", path: "~/.ssh/id_ed25519" }, group: "", jump: null, hostKey: { keys: [{ type: "ssh-ed25519", key: KEY }], at: 1 }, installed: null, ...x });
const input = (x: Record<string, unknown> = {}) => ({ name: "서버", address: "build.example.com", port: 22, user: "dev", auth: { kind: "agent" }, group: "", jump: null, ...x });
const EVIL = ["-oProxyCommand=touch /tmp/pwn", "--", "-", "a b", "a;id", "$(id)", "`id`", "a'b", 'a"b', "a\nProxyCommand x", "a\tb", "%h", "a|b", "a&b", "a\\b", "\u0000a", "${HOME}"];

describe("값 검사", () => {
  it("옵션·셸·설정 글로 읽힐 값은 어느 칸에서도 받지 않는다", () => {
    for (const v of EVIL) {
      expect(parseInput(input({ address: v })), `address ${v}`).toEqual({ ok: false, field: "address" });
      expect(parseInput(input({ user: v })), `user ${v}`).toEqual({ ok: false, field: "user" });
      expect(parseInput(input({ jump: v })), `jump ${v}`).toEqual({ ok: false, field: "jump" });
      expect(parseInput(input({ auth: { kind: "config", alias: v } })), `alias ${v}`).toEqual({ ok: false, field: "alias" });
      expect(parseInput(input({ auth: { kind: "key", path: v } })), `key ${v}`).toEqual({ ok: false, field: "key" });
    }
    for (const p of ["~/.ssh/a\nProxyCommand x", '~/a" "b', "~/%h", "~/../../etc/x", "relative/key", "/k/$HOME", "/k/*"]) expect(parseInput(input({ auth: { kind: "key", path: p } })).ok, p).toBe(false);
    for (const p of [0, -1, 65536, 1.5, "22", null, Number.NaN]) expect(parseInput(input({ port: p }))).toEqual({ ok: false, field: "port" });
    for (const a of ["a..b", "fe80::1%en0", "http://x", "user@host", "[::1", ""]) expect(parseInput(input({ address: a })).ok, a).toBe(false);
  });
  it("쓸 수 있는 값: 이름·IPv4·IPv6·빈칸 든 열쇠 경로. 이름이 비면 주소", () => {
    for (const a of ["build.example.com", "10.0.0.5", "::1", "[2001:db8::1]", "host_a", "HOST"]) expect(parseInput(input({ address: a })).ok, a).toBe(true);
    expect(parseInput(input({ auth: { kind: "key", path: "~/my keys/id" } })).ok).toBe(true);
    expect(parseInput(input({ name: " \u202e 이\n름 ", group: "" }))).toMatchObject({ value: { name: "이름" } });
    expect(parseInput(input({ name: "" }))).toMatchObject({ value: { name: "build.example.com" } });
  });
  it("기록: 틀린 줄은 버리고 몇 개인지 알린다", () => {
    expect(parseMachinesKv(null)).toEqual({ machines: [], bad: 0 });
    expect(parseMachinesKv("{")).toEqual({ machines: [], bad: 1 });
    const bad = { ...m(), id: "m_bbbbbbbbbb", address: "-oProxyCommand=x" };
    expect(parseMachinesKv(JSON.stringify({ v: 1, machines: [m(), bad, m()] }))).toEqual({ machines: [m()], bad: 2 });
  });
  it("경유: 없는 기기·저 자신·도는 길·ssh 설정 기기는 안 된다", () => {
    const a = m({ id: "m_a000000000" });
    const b = m({ id: "m_b000000000", jump: a.id });
    const c = m({ id: "m_c000000000", jump: b.id });
    expect(jumpChain(c.id, c.jump, [a, b, c])?.map((x) => x.id)).toEqual([b.id, a.id]);
    expect(jumpChain(a.id, c.id, [a, b, c])).toBeNull();
    expect(jumpChain(a.id, a.id, [a])).toBeNull();
    expect(jumpChain(a.id, "m_zzzzzzzzzz", [a])).toBeNull();
    expect(jumpChain(b.id, a.id, [{ ...a, auth: { kind: "config", alias: "x" } }, b])).toBeNull();
  });
});

describe("ssh 설정 파일과 argv", () => {
  it("명령줄에는 우리가 지은 이름만, 값은 설정 파일에만", () => {
    const a = m();
    expect(sshArgs(a, "batch", F, ["-T"], ["sh", "-s"])).toEqual(["-F", "/srv/otto/data/machines/batch.conf", "-T", "--", "otto-m_aaaaaaaaaa", "sh", "-s"]);
    const b = m({ id: "m_bbbbbbbbbb", address: "10.0.0.9", port: 2222, jump: a.id, auth: { kind: "agent" } });
    const conf = renderConfig([a, b], "batch", F, HOME);
    for (const l of ["BatchMode yes", "StrictHostKeyChecking yes", 'UserKnownHostsFile "/srv/otto/data/machines/known_hosts"', "GlobalKnownHostsFile /dev/null", "ForwardAgent no", "PermitLocalCommand no", 'IdentityFile "/home/me/.ssh/id_ed25519"', "ProxyJump otto-m_aaaaaaaaaa", "HostKeyAlias otto-m_bbbbbbbbbb", "Port 2222"]) expect(conf).toContain(`  ${l}\n`);
    expect(conf.indexOf("StrictHostKeyChecking")).toBeLessThan(conf.indexOf("Host otto-"));
    expect(conf).not.toContain("ProxyCommand");
    expect(renderConfig([a], "shell", F, HOME)).toContain("  BatchMode no\n");
  });
  it("검사를 지나지 않은 기록이 와도 설정 파일에 적지 않고 던진다", () => {
    expect(() => renderConfig([m({ address: "x\n  ProxyCommand id" })], "batch", F, HOME)).toThrow();
    expect(() => renderConfig([m({ user: "a b" })], "batch", F, HOME)).toThrow();
    expect(() => sshArgs(m({ auth: { kind: "config", alias: "-oProxyCommand=id" } }), "batch", F)).toThrow();
    expect(() => sshArgs(m(), "batch", sshFiles("/tmp/a b;id"))).toThrow();
  });
  it("ssh 설정 기기는 별칭으로, 지킬 것은 -o 로 덮는다", () => {
    const x = sshArgs(m({ auth: { kind: "config", alias: "bastion" } }), "batch", F, ["-T"]);
    expect(x.slice(-2)).toEqual(["--", "bastion"]);
    for (const o of ["StrictHostKeyChecking=yes", "BatchMode=yes", "HostKeyAlias=otto-m_aaaaaaaaaa", "PermitLocalCommand=no", "ForwardAgent=no", "KnownHostsCommand=none"]) expect(x).toContain(o);
    expect(x).not.toContain("-F");
  });
  it("셸 한 줄: 낱말마다 작은따옴표. 이름·주소가 셸에 닿지 않는다", () => {
    expect(shellLine(m({ name: "'; rm -rf ~; '" }), F)).toBe("exec '/usr/bin/ssh' '-F' '/srv/otto/data/machines/shell.conf' '--' 'otto-m_aaaaaaaaaa'");
    const c = shellLine(m({ auth: { kind: "config", alias: "bastion" } }), F);
    expect(c).toMatch(/^exec '\/usr\/bin\/ssh'( '[^']*')+$/);
    expect(c).toContain("'BatchMode=no'");
    expect(copyIdLine(m(), F, HOME)).toBe("ssh-copy-id -F '/srv/otto/data/machines/shell.conf' -i '/home/me/.ssh/id_ed25519.pub' 'otto-m_aaaaaaaaaa'");
    expect(copyIdLine(m({ auth: { kind: "agent" } }), F, HOME)).toBeNull();
  });
  it("연결 붙들기 argv: 그 기기의 127.0.0.1 에만, 못 서면 끝난다", () => {
    const a = tunnelArgs({ machine: m(), chain: [], port: 28879 }, F, 8802);
    expect(a).toContain("127.0.0.1:28879:127.0.0.1:8802");
    expect(renderConfig([m()], "batch", F, HOME)).toContain("  ExitOnForwardFailure yes\n");
    expect(() => readyCommand(Number("1;id"))).toThrow();
  });
  it("루프백에만 열렸는지: 리눅스 /proc 을 읽는 쪽(여기서는 지어낸 표로)", () => {
    const dir = tmp();
    const row = (local: string) => `   0: ${local} 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000\n`;
    const run = (...rows: string[]) => {
      writeFileSync(path.join(dir, "tcp"), `  sl  local_address rem_address   st\n${rows.map(row).join("")}`);
      return execFileSync("/bin/sh", ["-c", readyCommand(28879, dir)], { input: "", encoding: "utf8" }).trim();
    };
    const port = (28879).toString(16).toUpperCase();
    expect(run(`0100007F:${port}`)).toBe("otto-ready");
    expect(run(`0100007F:${port}`, `00000000:${port}`)).toBe("otto-open");
    expect(run(`0500000A:${port}`)).toBe("otto-open");
    expect(run("0100007F:0016")).toBe("otto-unseen");
    for (const bad of ["\\", "!"]) expect(readyCommand(28879)).not.toContain(bad);
    expect(readyCommand(28879).split("'")).toHaveLength(3);
  });
  it("core 의 비밀은 ssh 로 가지 않는다", () => {
    expect(sshEnv({ HOME: "/h", PATH: "/bin", OTTO_SONIOX_API_KEY: "s", CLAUDE_CODE_OAUTH_TOKEN: "t", SSH_AUTH_SOCK: "/s" })).toEqual({ HOME: "/h", PATH: "/bin", SSH_AUTH_SOCK: "/s", LANG: "C", LC_ALL: "C", SSH_ASKPASS_REQUIRE: "never" });
  });
});

describe("~/.ssh 읽기", () => {
  it("또렷한 Host 만. 와일드카드·부정·Match 는 빼고 Include 는 따라간다", () => {
    const home = tmp();
    mkdirSync(path.join(home, ".ssh/conf.d"), { recursive: true });
    const w = (n: string, t: string) => writeFileSync(path.join(home, ".ssh", n), t);
    w("config", [
      "Include conf.d/*", "Include ~/.ssh/loop", "Include /x/%h/${HOME}", "Host build web*  second", "  HostName=10.0.0.5", '  User "dev"', "  Port 2200", "  HostName ignored.example.com",
      "Host *", "  User everyone", "Host !no yes", "  HostName 1.2.3.4", 'Match exec "touch PWNED"', "  HostName evil.example.com", "  Include conf.d/hidden", "Host after # 메모", "  ProxyJump build", "Host -oProxyCommand=id", "Host bad", "  HostName a;b",
    ].join("\n"));
    w("conf.d/a", "Host inner\n  HostName inner.example.com\n");
    w("loop", "Include loop\nHost looped\n");
    const got = readConfigHosts(home);
    expect(got.map((h) => h.alias)).toEqual(["inner", "looped", "build", "second", "after"]);
    expect(got.find((h) => h.alias === "build")).toEqual({ alias: "build", address: "10.0.0.5", port: 2200, user: "dev", jump: null });
    expect(got.find((h) => h.alias === "after")?.jump).toBe("build");
    expect(readConfigHosts(path.join(home, "none"))).toEqual([]);
  });
  it("열쇠: .pub 짝이 있는 것만, 경로와 종류만", () => {
    const home = tmp();
    mkdirSync(path.join(home, ".ssh"));
    for (const [n, t] of [["zz", "PRIVATE-SECRET"], ["zz.pub", "ssh-rsa AAAA me@x"], ["id_ed25519", "PRIVATE-SECRET"], ["id_ed25519.pub", "ssh-ed25519 AAAA me@x"], ["alone", "x"], ["orphan.pub", "ssh-rsa A"], ["config", ""]] as const) writeFileSync(path.join(home, ".ssh", n), t);
    expect(readKeys(home)).toEqual([{ path: "~/.ssh/id_ed25519", type: "ssh-ed25519" }, { path: "~/.ssh/zz", type: "ssh-rsa" }]);
  });
});

describe("지문과 까닭", () => {
  const K = (type: string, tail: string) => {
    const b = Buffer.alloc(4);
    b.writeUInt32BE(type.length);
    return { type, key: Buffer.concat([b, Buffer.from(type), Buffer.from(tail.padEnd(32, "x"))]).toString("base64") };
  };
  const ed = K("ssh-ed25519", "1");
  const rsa = K("ssh-rsa", "1");
  it("읽은 줄은 종류와 열쇠가 맞을 때만, ed25519 먼저", () => {
    expect(parseHostKeys(`# c\nh ${rsa.type} ${rsa.key}\nh ${ed.type} ${ed.key}\nh ssh-rsa ${ed.key}\n@cert-authority h ssh-rsa ${rsa.key}\n`)).toEqual([ed, rsa]);
    expect(fingerprint(ed).sha256).toMatch(/^SHA256:[A-Za-z0-9+/]{43}$/);
  });
  it("바뀜: 겹치는 종류가 다르거나, 겹치는 종류가 하나도 없으면", () => {
    expect(matchKeys(null, [ed])).toBe("new");
    expect(matchKeys([ed, rsa], [ed])).toBe("same");
    expect(matchKeys([ed], [K("ssh-ed25519", "2")])).toBe("changed");
    expect(matchKeys([ed], [rsa])).toBe("changed");
    expect(matchKeys([ed, rsa], [ed, K("ssh-rsa", "2")])).toBe("changed");
  });
  it("ssh 가 낸 글 → 까닭", () => {
    const c = (s: string, x: Partial<Machine> = {}, chain: Machine[] = []) => classify(s, m(x), chain);
    expect(c("ssh: connect to host x port 22: Connection refused")).toEqual({ reason: "unreachable" });
    expect(c("ssh: connect to host x port 22: Operation timed out")).toEqual({ reason: "timeout" });
    expect(c("ssh: Could not resolve hostname x: nodename nor servname provided")).toEqual({ reason: "name_unknown" });
    expect(c("dev@x: Permission denied (publickey,password).")).toEqual({ reason: "auth_denied" });
    expect(c("No ED25519 host key is known for otto-m_aaaaaaaaaa and you have requested strict checking.\nHost key verification failed.", { hostKey: null })).toEqual({ reason: "hostkey_unknown" });
    // 확인한 지문이 있는데 모른다고 하면 다른 종류의 열쇠를 낸 것이다
    expect(c("No RSA host key is known for otto-m_aaaaaaaaaa")).toEqual({ reason: "hostkey_changed" });
    expect(c("이상한\u001b[31m 글\n마지막 줄\r\n")).toEqual({ reason: "other", detail: "마지막 줄" });
    // 거듭 거절당한 뒤 sshd 가 잠시 받지 않을 때(PerSourcePenalties)
    expect(c("kex_exchange_identification: read: Connection reset by peer\nConnection reset by 127.0.0.1 port 22")).toEqual({ reason: "dropped" });
    const hop = m({ id: "m_hhhhhhhhhh", address: "bastion.example.com", user: "j" });
    expect(c("j@bastion.example.com: Permission denied (publickey).\nConnection closed by UNKNOWN port 65535", {}, [hop])).toEqual({ reason: "jump_failed", via: hop.id, viaReason: "auth_denied" });
    expect(c("Host key for otto-m_hhhhhhhhhh has changed and you have requested strict checking.\nHost key verification failed.\nConnection closed by UNKNOWN port 65535", {}, [hop])).toEqual({ reason: "jump_failed", via: hop.id, viaReason: "hostkey_changed" });
    expect(c("channel 0: open failed: connect failed: Connection refused\nstdio forwarding failed\nConnection closed by UNKNOWN port 65535", {}, [hop])).toEqual({ reason: "unreachable" });
  });
  it("살펴본 글은 정한 꼴만 받는다", () => {
    expect(parseFacts("환영합니다\notto:ok=1\notto:os=Darwin\notto:arch=arm64\notto:ver=27.3\notto:cli=claude\notto:cli=evil\notto:cli=claude\notto:node=v25.8.2\n", 5)).toEqual({ at: 5, os: "macOS", osVersion: "27.3", arch: "arm64", node: "v25.8.2", clis: ["claude"], linger: null });
    expect(parseFacts("otto:ok=1\notto:os=Linux\notto:linger=0", 5)?.linger).toBe(false);
    expect(parseFacts("otto:ok=1\notto:os=<img src=x>\notto:node=v1;id", 5)).toMatchObject({ os: "", node: null, clis: [] });
    expect(parseFacts("motd", 5)).toBeNull();
    expect(INSPECT_SCRIPT).not.toMatch(/auth|token|credential|\benv\b|printenv/i);
  });
});

describe("기기 서비스", () => {
  const boot = (o: Partial<MachineDeps> = {}, kv: Record<string, string> = {}) => {
    const home = tmp();
    mkdirSync(path.join(home, ".ssh"));
    for (const n of ["id_ed25519", "id_ed25519.pub"]) writeFileSync(path.join(home, ".ssh", n), "ssh-ed25519 A");
    writeFileSync(path.join(home, ".ssh/config"), "Host bastion\n  HostName 10.1.1.1\n  User ops\n");
    const dataDir = tmp();
    const s = new MachineService({ dataDir, home, load: (k) => kv[k] ?? null, save: (k, v) => void (kv[k] = v), changed: () => {}, connectedHosts: () => ["local"], tailnet: async () => [], installer: () => undefined, enabled: true, reach: async () => true, hostname: "studio.local", user: "me", ...o });
    return { s, kv, dataDir, home };
  };
  const added = (s: MachineService, x: Record<string, unknown> = {}) => {
    const r = s.add(input(x));
    if (!r.ok) throw new Error(JSON.stringify(r));
    return r.id;
  };
  const line = `h ssh-ed25519 ${KEY}`;
  /** ssh-keyscan 은 line 을 내고 ssh 는 답을 고른다 */
  const fake = (ssh: { code: number; stdout?: string; stderr?: string }, calls: string[][] = [], scan: () => string = () => line): Runner => async (bin, args) => {
    calls.push([path.basename(bin), ...args]);
    return { code: 0, stdout: "", stderr: "", timedOut: false, ...(bin.endsWith("keyscan") ? { stdout: scan() } : bin.endsWith("keygen") ? { code: 255 } : ssh) };
  };

  it("이 맥은 늘 첫 줄. 넣기·고치기·지우기가 기록에 남는다", async () => {
    const { s, kv } = boot();
    expect((await s.list()).machines.map((x) => [x.id, x.name, x.state])).toEqual([["self", "studio", "connected"]]);
    const id = added(s);
    expect((await s.list()).machines.map((x) => x.id)).toEqual(["self", id]);
    expect(s.update(id, input({ name: "새 이름", group: "서버" })).ok).toBe(true);
    expect(JSON.parse(kv[MACHINES_KEY]!).machines[0]).toMatchObject({ name: "새 이름", group: "서버", hostKey: null, installed: null });
    expect(s.remove("self", false)).toEqual({ ok: false, error: "not_found" });
    expect(s.remove(id, false)).toEqual({ ok: true, revoke: null });
    expect((await s.list()).machines).toHaveLength(1);
  });
  it("같은 곳은 두 번 넣지 않는다. ssh 설정은 지금 있는 별칭만", () => {
    const { s } = boot();
    const id = added(s);
    expect(s.add(input({ name: "다른 이름", address: "BUILD.example.com" }))).toEqual({ ok: false, error: "exists", id });
    expect(s.add(input({ user: "root" })).ok).toBe(true);
    const c = added(s, { auth: { kind: "config", alias: "bastion" } });
    expect(s.machine(c)).toMatchObject({ address: "10.1.1.1", user: "ops", port: 22 });
    expect(s.add(input({ auth: { kind: "config", alias: "nope" } }))).toEqual({ ok: false, error: "bad_field", field: "alias" });
    expect(s.add(input({ auth: { kind: "key", path: "~/.ssh/none" } }))).toEqual({ ok: false, error: "bad_field", field: "key" });
  });
  it("경유로 쓰이는 기기는 지우지 못하고, 돌게 고치지 못한다", () => {
    const { s } = boot();
    const a = added(s);
    const b = added(s, { address: "b.example.com", name: "나", jump: a });
    expect(s.remove(a, false)).toEqual({ ok: false, error: "used_as_jump", names: ["나"] });
    expect(s.update(a, input({ jump: b }))).toEqual({ ok: false, error: "bad_field", field: "jump" });
    expect(s.update(a, input({ auth: { kind: "config", alias: "bastion" } }))).toEqual({ ok: false, error: "bad_field", field: "alias" });
  });
  it("지문: 보인 것과 읽은 것이 같을 때만 적고, 주소가 바뀌면 다시 묻는다. 확인 전에는 셸도 접속도 없다", async () => {
    const calls: string[][] = [];
    const { s, dataDir } = boot({ run: fake({ code: 0, stdout: "otto:ok=1\notto:os=Linux\n" }, calls) });
    const id = added(s);
    expect(await s.test(id)).toEqual({ ok: false, fail: { reason: "hostkey_unknown" } });
    expect(s.shell(id)).toEqual({ ok: false, error: "hostkey_unknown" });
    expect(calls).toEqual([]);
    expect(s.trust(id, ["SHA256:x"], false)).toBe("stale");
    const r = await s.scan(id);
    expect(calls[0]).toEqual(["ssh-keyscan", "-T", "8", "-p", "22", "--", "build.example.com"]);
    if (!r?.ok) throw new Error();
    expect(r.scan.match).toBe("new");
    expect(s.trust(id, ["SHA256:x"], false)).toBe("stale");
    expect(s.trust(id, r.scan.fingerprints.map((f) => f.sha256), false)).toBe("ok");
    expect(await s.test(id)).toMatchObject({ ok: true, facts: { os: "Linux" } });
    expect(readFileSync(path.join(dataDir, "machines/known_hosts"), "utf8")).toBe(`otto-${id} ssh-ed25519 ${KEY}\n`);
    expect(statSync(path.join(dataDir, "machines")).mode & 0o777).toBe(0o700);
    for (const f of ["known_hosts", "batch.conf", "shell.conf"]) expect(statSync(path.join(dataDir, "machines", f)).mode & 0o777).toBe(0o600);
    expect(s.shell(id)).toMatchObject({ ok: true, host: "local", run: expect.stringMatching(new RegExp(`'otto-${id}'$`)) });
    s.update(id, input({ user: "root" }));
    expect(s.machine(id)?.hostKey).not.toBeNull();
    s.update(id, input({ user: "root", address: "other.example.com" }));
    expect(s.machine(id)?.hostKey).toBeNull();
  });
  it("지문이 바뀌면 막고, 바꾸겠다고 해야 바뀐다", async () => {
    let at = line;
    const { s } = boot({ run: fake({ code: 255, stderr: "REMOTE HOST IDENTIFICATION HAS CHANGED!" }, [], () => at) });
    const id = added(s);
    const shown = async () => {
      const r = await s.scan(id);
      return r?.ok ? r.scan : null;
    };
    s.trust(id, (await shown())!.fingerprints.map((f) => f.sha256), false);
    at = `h ssh-ed25519 ${KEY.slice(0, -4)}BBBB`;
    expect(await s.test(id)).toEqual({ ok: false, fail: { reason: "hostkey_changed" } });
    expect((await s.list()).machines[1]).toMatchObject({ state: "blocked", fail: { reason: "hostkey_changed" } });
    const c = (await shown())!;
    expect(c.match).toBe("changed");
    expect(s.trust(id, c.fingerprints.map((f) => f.sha256), false)).toBe("changed");
    expect(s.trust(id, c.fingerprints.map((f) => f.sha256), true)).toBe("ok");
    expect((await s.list()).machines[1]).toMatchObject({ state: "ready", fail: null });
  });
  it("다른 기기의 relay 로는 ssh 를 치지 않는다. 설치한 것이 있으면 그대로 두겠다고 해야 지운다", async () => {
    const hosts = ["far", "local"];
    const { s } = boot({ run: fake({ code: 0 }), connectedHosts: () => hosts });
    const id = added(s);
    const r = await s.scan(id);
    if (r?.ok) s.trust(id, r.scan.fingerprints.map((f) => f.sha256), false);
    s.setInstalled(id, { host: "far", version: "1", machineId: "i".repeat(24), port: 28879, at: 1 });
    expect(s.shell(id)).toMatchObject({ host: "local" });
    expect(s.shell("self")).toEqual({ ok: true, host: "local", run: null });
    expect((await s.list()).machines.map((x) => x.hosts)).toEqual([["local"], ["far"]]);
    hosts.pop();
    expect(s.shell(id)).toEqual({ ok: false, error: "no_relay" });
    expect(s.remove(id, false)).toEqual({ ok: false, error: "installed" });
    expect(s.remove(id, true)).toEqual({ ok: true, revoke: "far" });
  });
  it("읽지 못한 기록은 원본을 옮겨 둔다. 꺼져 있으면 ssh 를 부르지 않는다", async () => {
    const calls: string[][] = [];
    const { s, kv } = boot({ enabled: false, run: fake({ code: 0 }, calls) }, { [MACHINES_KEY]: "깨짐" });
    expect(kv[MACHINES_BAD_KEY]).toBe("깨짐");
    const id = added(s);
    expect(await s.scan(id)).toEqual({ ok: false, fail: { reason: "off" } });
    expect(calls).toEqual([]);
  });
  it("테일넷의 맥: 넣은 것은 고를 것에서 빠지고, 전에 적은 사용자 이름이 따라온다", async () => {
    const mac: TailnetMac = { id: "laptop", name: "Laptop", dns: "laptop.example-net.ts.net", self: false, online: true, user: "dev2" };
    const { s } = boot({ tailnet: async () => [{ ...mac, id: "home", dns: "home.example-net.ts.net", self: true }, mac] });
    expect((await s.sources()).tailnet).toEqual([{ id: "laptop", name: "Laptop", address: mac.dns, user: "dev2", online: true }]);
    added(s, { address: mac.dns });
    expect((await s.sources()).tailnet).toEqual([]);
    expect((await s.list()).machines.map((x) => x.tailnet)).toEqual(["home", "laptop"]);
    expect((await s.sources()).config).toEqual([{ alias: "bastion", address: "10.1.1.1", port: 22, user: "ops", jump: null, taken: false }]);
  });
});
