// 원격 설치(O-120): 시험 sshd 뒤의 임시 HOME 에 진짜 relay·지킴이를 넣고, 진짜 core 에 -R 을 지나 붙이고, 올리고, 지운다.
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { decodeTermServer, encodeInput } from "@otto/shared/shell-wire";
import type { InstallPlanResult, MachineList, MachineScan, MachineView } from "@otto/shared/machines";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { startCore, type RunningCore } from "../core.ts";
import { createMachinesModule } from "../modules/machines.ts";
import { MODULES } from "../modules/index.ts";
import { createRemoteModule } from "../modules/remote.ts";
import { buildBundle, bundleVersion, canBundle, REPO, secretIn } from "./bundle.ts";
import { NODE_VERSION, nodeDist, type NodeDist } from "./node-dist.ts";
import { nodeOk, probe, setup, SetupError, setupScript, upload, type Remote } from "./remote.ts";
import { runBin, type Runner } from "./ssh.ts";
import { copyRepo, RemoteBox } from "./test-remote.ts";
import { hasSshd, until } from "./test-sshd.ts";

// 이 맥에 깔린 앱이 섞이지 않게. 설치 시험은 시험용으로 만든 앱을 쓴다
process.env.OTTO_TERMINAL_APP = "";
const tmp = () => realpathSync(mkdtempSync(path.join(tmpdir(), "otto-inst-")));
const SETTINGS = `{\n\t"model": "opus",\n\t"statusLine": { "type": "command", "command": "echo mine" },\n\t"hooks": { "Stop": [ { "hooks": [ { "type": "command", "command": "true" } ] } ] }\n}\n`;

describe.skipIf(!canBundle())("묶음", () => {
  it("부르는 파일만 들어가고, 시험·설치 도구·비밀은 없다. 같은 저장소면 같은 묶음", () => {
    const a = buildBundle("darwin-arm64");
    expect(a.sha256).toBe(buildBundle("darwin-arm64").sha256);
    expect(a.version).toBe(bundleVersion());
    expect(a.files).toEqual(expect.arrayContaining(["apps/relay/src/main.ts", "apps/keeper/src/main.ts", "packages/shared/src/index.ts", "node_modules/node-pty/prebuilds/darwin-arm64/spawn-helper", "node_modules/zod/package.json"]));
    const rest = a.files.filter((f) => !f.startsWith("node_modules/"));
    expect(rest.filter((f) => !/^(apps\/(relay|keeper)|packages\/shared)\/(src\/.+\.ts|package\.json)$|^bundle\.json$/.test(f))).toEqual([]);
    expect(rest.filter((f) => /\.test|fixture|\/install\.ts/.test(f))).toEqual([]);
    expect(a.files.filter((f) => /win32|darwin-x64/.test(f))).toEqual([]);
    const linux = buildBundle("linux-x64");
    expect(linux.version).toBe(a.version);
    expect(linux.files).toEqual(expect.arrayContaining(["node_modules/node-pty/binding.gyp", "node_modules/node-pty/src/unix/pty.cc", "node_modules/node-addon-api/napi.h"]));
    expect(linux.files.some((f) => f.includes("prebuilds"))).toBe(false);
  });

  it("비밀이 섞이면 만들지 않고, 값은 말하지 않는다", () => {
    const repo = copyRepo(tmp());
    const v = bundleVersion(repo);
    const key = `sk-ant-${"a".repeat(24)}`;
    appendFileSync(path.join(repo, "apps/relay/src/config.ts"), `\nexport const K = "${key}";\n`);
    expect(bundleVersion(repo)).not.toBe(v);
    expect(() => buildBundle("darwin-arm64", repo)).toThrow(/config\.ts \(Anthropic\)/);
    expect(() => buildBundle("darwin-arm64", repo)).not.toThrow(new RegExp(key));
    for (const n of ["apps/relay/.env", "data/otto.db", "x/.git/config", "a/id_ed25519", "k.pem"]) expect(secretIn(new Map([[n, { data: Buffer.from("") }]]))).toBe(n);
  });

  it("보내는 글은 마지막 줄이 없으면 아무 일도 하지 않는다", () => {
    const s = setupScript({ do: "status" });
    expect(s.trimEnd().split("\n").at(-1)).toMatch(/^await main\(\{/);
    expect(s.trimEnd().split("\n").slice(0, -1).join("\n")).not.toMatch(/^await /m);
  });
});

describe("node 고르기", () => {
  const found = (...nodes: [string, string][]): Remote => async () => ({ ok: true, r: { code: 0, stdout: `otto:path=/usr/bin\n${nodes.map(([v, f]) => `otto:node=${v} ${f}\n`).join("")}otto:end=1\n`, stderr: "", timedOut: false } });
  it("24.6 부터 받는다. 해 보지 않은 24 의 낮은 판과 그 아래는 막는다", async () => {
    expect([[22, 20], [24, 0], [24, 5], [24, 6], [24, 24], [25, 0], [26, 15]].map((v) => nodeOk(v as [number, number]))).toEqual([false, false, false, true, true, true, true]);
    await expect(probe(found(["v22.20.0", "/a/node"], ["v24.5.0", "/b/node"], ["v24.10.0-nightly", "/c/no de"]))).rejects.toMatchObject({ reason: "node_old" });
    await expect(probe(found(["v9.11.0", "/a/node"], ["v24.5.0", "/b/node"]))).rejects.toMatchObject({ reason: "node_old", message: "v24.5" });
    await expect(probe(found())).rejects.toMatchObject({ reason: "node_missing" });
  });
  it("찾은 자리를 그대로 돌려준다(링크를 풀지 않는다)", async () => {
    expect((await probe(found(["v22.1.0", "/usr/local/bin/node"], ["v24.6.0", "/opt/homebrew/bin/node"]))).node).toBe("/opt/homebrew/bin/node");
  });
});

describe.skipIf(!hasSshd || !canBundle() || process.platform !== "darwin")("설치 — 시험 sshd 와 임시 HOME", () => {
  const box = new RemoteBox();
  const dirs: string[] = [];
  let core: RunningCore | null = null;
  let repo = "";
  let id = "";
  let argv: string[] = [];
  const sockets: WebSocket[] = [];
  let dist: NodeDist | null = null;
  /** node 가 없는 기기인 척 — 찾는 자리에 이 맥의 homebrew 가 있어 그 자리를 뺀다 */
  let bare = false;
  /** 다음 ssh 를 가로챈다 */
  let cut: ((cmd: string, input: string | Buffer) => boolean) | null = null;
  const run: Runner = (bin, args, o) => {
    argv.push(args.join(" "));
    if (bin.endsWith("/ssh") && cut?.(args.at(-1)!, o?.input ?? "")) return Promise.resolve({ code: 255, stdout: "", stderr: "Connection reset by peer", timedOut: false });
    return runBin(bin, args, bare && typeof o?.input === "string" && o.input.includes("otto:node=") ? { ...o, input: o.input.replaceAll(/\/(opt\/homebrew|usr\/local)\/bin/g, "/none") } : o);
  };
  const req = async <T>(method: string, p: string, body?: unknown): Promise<{ status: number; body: T }> => {
    const r = await fetch(`http://127.0.0.1:${core!.ports.web}/api${p}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: r.status, body: (await r.json()) as T };
  };
  const view = async (): Promise<MachineView> => (await req<MachineList>("GET", "/machines")).body.machines.find((m) => m.id === id)!;
  const plan = async () => {
    const r = (await req<InstallPlanResult>("POST", `/machines/${id}/plan`)).body;
    if (!r.ok) throw new Error(JSON.stringify(r.fail));
    return r.plan;
  };
  /** 끝날 때까지. 지나간 단계를 돌려준다 */
  const settle = async () => {
    const steps: string[] = [];
    let v = await view();
    for (const end = Date.now() + 150_000; v.job && Date.now() < end; v = await view()) {
      if (steps.at(-1) !== v.job.step) steps.push(v.job.step);
      await new Promise((r) => setTimeout(r, 30));
    }
    return { v, steps };
  };
  const install = async () => {
    expect((await req("POST", `/machines/${id}/install`, { version: (await plan()).version })).status).toBe(202);
    return settle();
  };

  beforeAll(async () => {
    await box.start();
    const app = path.join((dirs.push(tmp()), dirs.at(-1)!), "T.app");
    execFileSync(path.join(REPO, "scripts/otto-terminal-app.sh"), ["build", app, "--adhoc"], { stdio: "pipe" });
    process.env.OTTO_TERMINAL_APP = app;
    repo = copyRepo((dirs.push(tmp()), dirs.at(-1)!));
    const home = (dirs.push(tmp()), dirs.at(-1)!);
    mkdirSync(path.join(home, ".ssh"));
    for (const f of ["user", "user.pub"]) writeFileSync(path.join(home, ".ssh", f), readFileSync(box.lab.p(f)), { mode: 0o600 });
    mkdirSync(box.h(".claude"));
    writeFileSync(box.h(".claude/settings.json"), SETTINGS, { mode: 0o644 });
    const data = (dirs.push(tmp()), dirs.at(-1)!);
    core = await startCore({
      env: {
        OTTO_DATA_DIR: data, OTTO_WEB_PORT: "0", OTTO_MACHINE_PORT: "0", OTTO_RELAY_PORT: "0", OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off",
        OTTO_CC_POLICY_FILE: path.join(data, "none.yaml"), OTTO_POLICY_FILE: path.join(data, "none.yaml"), OTTO_TAILNET: "example-net.ts.net",
      },
      modules: MODULES.map((m) => (m.name === "remote" ? createRemoteModule({ run: () => Promise.reject(new Error("꺼짐")), probe: async () => true }) : m.name === "machines" ? createMachinesModule({ enabled: true, run, home, reach: async () => true, tunnel: { backoff: [100, 300] } }, { repo, connectMs: 40_000, nodeDist: (p) => (dist ? dist(p) : Promise.reject(new SetupError("node_fetch", "꺼짐"))) }) : m)),
      log: () => {},
    });
    core.ctx.services.get("machines")!.startTunnels(core.ports.relay);
    id = (await req<{ id: string }>("POST", "/machines", { name: "Test Box", address: "127.0.0.1", port: box.port, user: process.env.USER ?? "me", auth: { kind: "key", path: "~/.ssh/user" }, group: "", jump: null })).body.id;
    const scan = (await req<{ scan: MachineScan }>("POST", `/machines/${id}/scan`)).body.scan;
    await req("POST", `/machines/${id}/trust`, { shown: scan.fingerprints.map((k) => k.sha256) });
  }, 60_000);
  afterEach(() => void ((cut = null), (argv = [])));
  afterAll(async () => {
    for (const ws of sockets) ws.close();
    await new Promise((r) => setTimeout(r, 100));
    await core?.stop();
    await box.close();
    for (const d of dirs) rmSync(d, { recursive: true, force: true });
  }, 60_000);

  let before: Record<string, string> = {};
  /** 연 터미널의 셸이 남긴 기록과, relay 가 새 판을 물을 때 npm 이 만드는 제 캐시는 설치한 것이 아니다 */
  const rest = () => Object.fromEntries(Object.entries(box.tree()).filter(([p]) => !/^\.(npm|zsh_history)(\/|$)/.test(p)));

  it("무엇을 넣을지 볼 때는 아무것도 바꾸지 않는다. 막힌 것은 까닭으로", async () => {
    before = box.tree();
    const p = await plan();
    expect(p).toMatchObject({ version: bundleVersion(repo), current: null, blocks: [], takeover: false, live: 0 });
    expect(p.items.map((i) => i.what)).toEqual(["program", "relay", "token", "supervise", "hooks", "keeper", "app"]);
    box.setNoGui(true);
    expect((await plan()).blocks).toEqual(["no_gui"]);
    box.setNoGui(false);
    mkdirSync(box.h(".otto-relay"));
    writeFileSync(box.h(".otto-relay/config.json"), "{}");
    writeFileSync(box.h(".claude/settings.json"), "{ 반쯤");
    expect((await plan()).blocks).toEqual(["other_relay", "settings_broken"]);
    // 막혔으면 눌러도 아무것도 넣지 않는다
    expect((await install()).v.installFail).toMatchObject({ kind: "install", reason: "other_relay" });
    rmSync(box.h(".otto-relay"), { recursive: true });
    writeFileSync(box.h(".claude/settings.json"), SETTINGS);
    expect(box.tree()).toEqual(before);
    expect((await req("POST", `/machines/${id}/install`, { version: "0".repeat(12) })).status).toBe(409);
  }, 60_000);

  it("올리다 끊기면 도는 것은 없고, 다시 누르면 이어진다", async () => {
    cut = (cmd) => cmd.includes("--input-type") && existsSync(box.h(`.otto-remote/${bundleVersion(repo)}.tgz`));
    expect((await install()).v).toMatchObject({ installed: null, installFail: { reason: "ssh", ssh: { reason: "unreachable" } } });
    expect(box.calls().some((c) => c.startsWith("bootstrap"))).toBe(false);
    expect(readFileSync(box.h(".claude/settings.json"), "utf8")).toBe(SETTINGS);
    cut = null;
    // 잘린 묶음은 풀지 않는다
    writeFileSync(box.h(`.otto-remote/${bundleVersion(repo)}.tgz`), "잘림");
    const remote = core!.ctx.services.get("machines")!.remote(core!.ctx.services.get("machines")!.machine(id)!);
    const p = await probe(remote);
    await expect(setup(remote, p.node, "prepare", { version: bundleVersion(repo), sha256: "0".repeat(64) }, { repo })).rejects.toMatchObject({ reason: "damaged" });
    // 다 푼 뒤에 끊긴 것
    const b = buildBundle(`darwin-${process.arch}`, repo);
    await upload(remote, b.version, b.tgz);
    await setup(remote, p.node, "prepare", { version: b.version, sha256: b.sha256 }, { repo });
    expect(readdirSync(box.h(".otto-remote"))).toEqual([b.version]);
  }, 60_000);

  it("설치하면 relay 가 -R 을 지나 붙고, 그 기기의 터미널을 열어 친다", async () => {
    const { v, steps } = await install();
    expect(v.installFail).toBeNull();
    expect(steps).toEqual(expect.arrayContaining(["send", "start"]));
    expect(steps).not.toContain("unpack");
    expect(v).toMatchObject({ state: "connected", hosts: ["test-box"], installed: { host: "test-box", version: bundleVersion(repo) }, upgrade: false });
    // 토큰은 0600 파일에만. 명령줄·감사 기록·설정에는 없다
    const token = readFileSync(box.h(".otto-remote/relay/token"), "utf8");
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(statSync(box.h(".otto-remote/relay/token")).mode & 0o777).toBe(0o600);
    expect(statSync(box.h(".otto-remote")).mode & 0o777).toBe(0o700);
    expect(argv.join("\n")).not.toContain(token);
    expect(JSON.stringify(core!.ctx.repo.listAudit(500))).not.toContain(token);
    for (const f of ["run-relay.sh", "relay/config.json", "state.json"]) expect(readFileSync(box.h(`.otto-remote/${f}`), "utf8")).not.toContain(token);
    // 설정에는 우리 것이 더해졌고 있던 것은 그대로다
    const s = JSON.parse(readFileSync(box.h(".claude/settings.json"), "utf8")) as { model: string; statusLine: { command: string }; hooks: Record<string, unknown[]> };
    expect(s.model).toBe("opus");
    expect(s.hooks.Stop).toHaveLength(2);
    expect(s.statusLine.command).toContain(".otto-remote/relay/statusline-tee.sh");
    expect(readFileSync(box.h(".otto-remote/settings.before"), "utf8")).toBe(SETTINGS);

    // 지킴이와 그 셸의 책임 프로세스는 함께 넣은 앱이다
    const bin = box.h("Applications/OTTO 터미널.app/Contents/MacOS/otto-terminal");
    const keeper = JSON.parse(execFileSync(process.execPath, [box.h(".otto-remote/current/apps/keeper/src/main.ts"), "status", "--json"], { env: { HOME: box.home, PATH: process.env.PATH }, encoding: "utf8" })) as { app: { signed: string; outside: string[] }; keepers: { pid: number }[] };
    expect(keeper.app).toMatchObject({ signed: "adhoc", outside: [] });
    expect(execFileSync(bin, ["who", String(keeper.keepers[0]!.pid)], { encoding: "utf8" })).toContain(bin);

    const t = await type("echo o''tto-$((40+2)); pwd\r");
    await until(() => t.text().includes("otto-42") && t.text().includes(box.home));
    // 끊었다 다시 붙어도 그 화면이다
    t.ws.close();
    const again = await type("", t.pane);
    await until(() => again.text().includes("otto-42"));
  }, 150_000);

  let pane = "";
  async function type(text: string, at?: string) {
    if (!at) {
      await until(async () => (await req<{ hosts: { host: string; available: boolean }[] }>("GET", "/cc/terms")).body.hosts.some((h) => h.host === "test-box" && h.available), 30_000);
      const o = (await req<{ ok: boolean; pane: string }>("POST", "/cc/terms/test-box", { cols: 90, rows: 24 })).body;
      expect(o).toMatchObject({ ok: true });
      pane = at = o.pane;
    }
    const k = (await req<{ token: string; path: string }>("POST", `/cc/terms/test-box/${encodeURIComponent(at)}/ticket`)).body;
    const ws = new WebSocket(`ws://127.0.0.1:${core!.ports.web}${k.path}`);
    sockets.push(ws);
    ws.binaryType = "arraybuffer";
    let seen = "";
    ws.addEventListener("message", (e) => {
      const f = decodeTermServer(new Uint8Array(e.data as ArrayBuffer));
      if (f && f.t !== "event") seen += new TextDecoder().decode(f.data);
    });
    await new Promise((r) => ws.addEventListener("open", r));
    ws.send(JSON.stringify({ token: k.token, cols: 90, rows: 24, view: false }));
    await until(() => seen.length > 0, 30_000);
    if (text) ws.send(encodeInput(text));
    return { ws, pane: at, text: () => seen };
  }

  it("연결이 끊기면 다시 붙는다", async () => {
    core!.ctx.services.get("cc.hub")!.disconnect("none");
    await box.lab.stop(box.port);
    const svc = core!.ctx.services.get("machines")!;
    await svc.close();
    await until(async () => (await view()).state !== "connected", 30_000);
    await box.lab.start(box.port, undefined, `ForceCommand ${box.lab.p("wrap.sh")}`);
    svc.startTunnels(core!.ports.relay);
    await until(async () => (await view()).state === "connected", 60_000);
  }, 120_000);

  it("새 판으로 올려도 터미널은 살아 있다. 붙지 못하는 판이면 앞 판으로 돌아간다", async () => {
    const old = bundleVersion(repo);
    appendFileSync(path.join(repo, "apps/keeper/src/main.ts"), "\n// 새 판\n");
    core!.ctx.services.get("machines.installer")!["latest"] = null;
    expect((await view()).upgrade).toBe(true);
    const p = await plan();
    expect(p).toMatchObject({ current: old, live: 1 });
    const r = await install();
    expect(r.v.installFail).toBeNull();
    expect(r.v).toMatchObject({ installed: { host: "test-box", version: p.version }, upgrade: false });
    // 옛 지킴이가 터미널을 맡고 있어 그 판의 폴더는 남는다
    expect(readdirSync(box.h(".otto-remote")).filter((n) => /^[0-9a-f]{12}$/.test(n)).sort()).toEqual([old, p.version].sort());
    await until(async () => (await req<{ hosts: { terms: { pane: string }[] }[] }>("GET", "/cc/terms")).body.hosts.some((h) => h.terms.some((t) => t.pane === pane)), 30_000);
    const t = await type("echo a''fter\r", pane);
    await until(() => t.text().includes("after"));

    const main = path.join(repo, "apps/relay/src/main.ts");
    const good = readFileSync(main, "utf8");
    writeFileSync(main, `process.exit(1);\n${good}`);
    core!.ctx.services.get("machines.installer")!["latest"] = null;
    const bad = await install();
    expect(bad.v.installFail).toMatchObject({ kind: "upgrade", reason: "start_failed" });
    expect(bad.v.installFail?.left).toBeUndefined();
    expect(bad.v.installed?.version).toBe(p.version);
    await until(async () => (await view()).state === "connected", 60_000);
    writeFileSync(main, good);
  }, 240_000);

  it("brew upgrade 로 옛 node 가 지워져도 relay 와 지킴이가 다시 켜진다", async () => {
    for (const f of ["run-relay.sh", "run-keeper.sh"]) {
      const text = readFileSync(box.h(`.otto-remote/${f}`), "utf8");
      expect(text).toContain(`N='${box.node}'`);
      expect(text).not.toContain("Cellar");
    }
    const hub = core!.ctx.services.get("cc.hub")!;
    box.brewNode("2.0.0", process.env.OTTO_TEST_NEXT_NODE);
    expect(existsSync(path.join(box.brew, "Cellar/node/1.0.0"))).toBe(false);
    // 도는 지킴이의 터미널은 그대로다
    const t = await type("echo k''ept\r", pane);
    await until(() => t.text().includes("kept"));
    hub.disconnect("test-box");
    box.relaunch("relay");
    await until(() => hub.isConnected("test-box"), 30_000);
    // 지킴이가 없어진 뒤(재부팅)에도 새 node 로 뜨고, 새 터미널이 열린다
    const main = box.h(".otto-remote/current/apps/keeper/src/main.ts");
    const env = { HOME: box.home, PATH: "/usr/bin:/bin" };
    execFileSync(box.node, [main, "shutdown", "--force"], { env, stdio: "pipe" });
    box.relaunch("keeper");
    const status = () => JSON.parse(spawnSync(box.node, [main, "status", "--json"], { env, encoding: "utf8" }).stdout) as { app: { outside: string[] }; keepers: { up: boolean }[] };
    await until(() => status().keepers.some((k) => k.up), 30_000);
    expect(status().app.outside).toEqual([]);
    const n = await type("echo n''ew; node --version\r");
    await until(() => /new\s+v\d+/.test(n.text()));
  }, 120_000);

  it("지우기: 살아 있는 터미널이 있으면 먼저 알리고, 지우면 처음 모습 그대로다", async () => {
    await req("POST", `/machines/${id}/uninstall`, {});
    expect((await settle()).v).toMatchObject({ installed: { host: "test-box" }, installFail: { kind: "uninstall", reason: "sessions", detail: "1" } });
    // 설치한 채로 목록에서 지우려면 따로 물어야 한다
    expect((await req("DELETE", `/machines/${id}`)).status).toBe(409);
    await req("POST", `/machines/${id}/uninstall`, { allow: 1 });
    const { v } = await settle();
    expect(v).toMatchObject({ installed: null, installFail: null });
    expect(rest()).toEqual(before);
    expect(core!.ctx.repo.getHost("test-box")?.revokedAt).toBeTruthy();
    expect(box.calls().filter((c) => c.startsWith("boot")).every((c) => c.includes("com.akadia.otto-remote-"))).toBe(true);
  }, 120_000);

  it("처음 설치가 끝까지 못 가면 넣은 것을 도로 빼고 토큰을 거둔다", async () => {
    const main = path.join(repo, "apps/relay/src/main.ts");
    const good = readFileSync(main, "utf8");
    writeFileSync(main, `process.exit(1);\n${good}`);
    core!.ctx.services.get("machines.installer")!["latest"] = null;
    const { v, steps } = await install();
    writeFileSync(main, good);
    expect(steps).toContain("undo");
    expect(v).toMatchObject({ installed: null, installFail: { kind: "install", reason: "start_failed" } });
    expect(rest()).toEqual(before);
    expect(core!.ctx.repo.listHosts().map((h) => h.name)).not.toContain("test-box");
  }, 120_000);

  // OTTO_TEST_NODE_DIST: 공식 배포본(node-v…-darwin-….tar.gz)이 있는 폴더. 50MB 라 있을 때만 돈다
  it.skipIf(!process.env.OTTO_TEST_NODE_DIST)("node 가 없으면 OTTO 전용 node 를 넣어 설치하고, 지우면 함께 없어진다", async () => {
    dist = nodeDist(process.env.OTTO_TEST_NODE_DIST!, () => Promise.reject(new Error("받지 않는다")));
    const profile = readFileSync(box.h(".profile"), "utf8");
    bare = true;
    core!.ctx.services.get("machines.installer")!["latest"] = null;
    // 가짜 CLI 자리는 두고 node 와 이 맥의 PATH 만 뺀다
    writeFileSync(box.h(".profile"), profile.replace(/:.*"/, ':/usr/bin:/bin"'));
    try {
      const start = rest();
      const p = await plan();
      expect(p).toMatchObject({ blocks: [], takeover: false, live: 0 });
      expect(p.items[0]).toEqual({ what: "node", where: [`~/.otto-remote/node/${NODE_VERSION}/`], version: NODE_VERSION });
      expect(rest()).toEqual(start);
      // node 를 넣은 뒤에야 보이는 막힘: node 도 도로 뺀다
      box.setNoGui(true);
      expect((await install()).v.installFail).toMatchObject({ reason: "no_gui" });
      box.setNoGui(false);
      expect(rest()).toEqual(start);
      const { v, steps } = await install();
      expect(v).toMatchObject({ state: "connected", installFail: null });
      expect(steps).toContain("node");
      expect(readFileSync(box.h(".otto-remote/run-relay.sh"), "utf8")).toContain(`/.otto-remote/node/${NODE_VERSION}/bin/node`);
      // 고쳐 놓기는 넣어 둔 것을 그대로 쓴다
      expect((await plan()).items[0]!.what).toBe("program");
      expect((await install()).steps).not.toContain("node");
      await req("POST", `/machines/${id}/uninstall`, { allow: "any" });
      expect((await settle()).v).toMatchObject({ installed: null, installFail: null });
      expect(rest()).toEqual(start);
    } finally {
      writeFileSync(box.h(".profile"), profile);
      dist = null;
      bare = false;
    }
  }, 240_000);

  it("해시가 다른 node 는 보내지 않는다", async () => {
    const dir = (dirs.push(tmp()), dirs.at(-1)!);
    await expect(nodeDist(dir, async () => Buffer.from("다른 것"))("darwin-arm64")).rejects.toMatchObject({ reason: "node_fetch", message: "sha256" });
    expect(readdirSync(dir)).toEqual([]);
  });
});
