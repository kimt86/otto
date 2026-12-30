// 맥의 허락이 붙는 신분: 어떤 길로 띄워도 「OTTO 터미널」 앱이 책임 프로세스인가. 번호만 읽는다 — 허락 창이 뜰 일은 하지 않는다.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { appBin, appLaunch, appStatus, isApp, ownerOf } from "./app.ts";
import { ask, ensureKeeper } from "./ensure.ts";
import { sockPath } from "./paths.ts";

const SCRIPT = path.resolve(import.meta.dirname, "../../../scripts/otto-terminal-app.sh");
const MAIN = path.join(import.meta.dirname, "main.ts");
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
async function until<T>(what: string, f: () => T | Promise<T>, ms = 20_000): Promise<NonNullable<T>> {
  for (const end = performance.now() + ms; performance.now() < end; await sleep(50)) {
    const v = await f();
    if (v) return v;
  }
  throw new Error(`기다리다 그만둠: ${what}`);
}

describe.skipIf(process.platform !== "darwin")("OTTO 터미널 앱", () => {
  let work = "";
  let dir = "";
  let app = "";
  let env: NodeJS.ProcessEnv = {};
  const mine: number[] = [];
  const install = (more: NodeJS.ProcessEnv = {}, ...args: string[]) => execFileSync(SCRIPT, ["install", ...args], { env: { PATH: process.env.PATH, HOME: path.join(work, "home"), TMPDIR: process.env.TMPDIR, OTTO_TERMINAL_APP: app, ...more }, encoding: "utf8", stdio: "pipe" });
  beforeAll(() => {
    work = realpathSync(mkdtempSync(path.join(os.tmpdir(), "otto-app-")));
    app = path.join(work, "apps", "OTTO 터미널.app");
    mkdirSync(path.join(work, "home"));
    install();
  }, 60_000);
  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), "a-"));
    env = { PATH: process.env.PATH, HOME: path.join(work, "home"), SHELL: "/bin/sh", LANG: "en_US.UTF-8", TMPDIR: process.env.TMPDIR, OTTO_TERMINAL_APP: app, OTTO_KEEPER_DIR: dir, OTTO_KEEPER_GEN: "a1" };
  });
  afterEach(async () => {
    await Promise.all(["a1", "a2"].map((g) => ask(sockPath(dir, g), "shutdown", { force: true }, 15_000).catch(() => {})));
    for (const p of mine.splice(0)) {
      try {
        process.kill(p, "SIGKILL");
      } catch {
        // 이미 끝났다
      }
    }
  });
  afterAll(() => rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));

  const up = async (o: { gen?: string; env?: NodeJS.ProcessEnv } = {}) => {
    const r = await ensureKeeper({ dir, env: { ...env, OTTO_KEEPER_GEN: o.gen ?? "a1", ...o.env } });
    if (r.state !== "running" && r.state !== "started") throw new Error(JSON.stringify(r));
    mine.push(r.hello.pid);
    return { state: r.state, pid: r.hello.pid };
  };
  const open = async (gen = "a1") => (await ask(sockPath(dir, gen), "create", { cwd: work, cols: 80, rows: 24, argv: ["/bin/cat"], resume: "true" })).result.session;
  const owner = async (pid: number) => (await ownerOf(appBin(env)!, pid))!;

  it("지킴이와 세션의 책임 프로세스는 앱이다. 새 세대도, kill -9 뒤 되살린 것도 같다", async () => {
    const a = await up();
    expect(a.state).toBe("started");
    const s = await open();
    for (const p of [a.pid, s.pid]) expect(await owner(p)).toMatchObject({ pid: a.pid, path: path.join(app, "Contents/MacOS/otto-terminal") });
    // 화면이 있는 앱으로 오르지 않는다(오르면 로그아웃 때 걸린다)
    expect(execFileSync("/usr/bin/lsappinfo", ["find", `pid=${a.pid}`], { encoding: "utf8" })).not.toMatch(/ASN/);
    // 1분마다 다시 불러도 그대로다
    expect(await up()).toMatchObject({ state: "running", pid: a.pid });

    const b = await up({ gen: "a2" });
    expect(await owner((await open("a2")).pid)).toMatchObject({ pid: b.pid });
    expect(await owner(s.pid)).toMatchObject({ pid: a.pid });

    process.kill(a.pid, "SIGKILL");
    process.kill(b.pid, "SIGKILL");
    const c = await up({ gen: "a2" });
    const back = await until("되살아남", async () => {
      const l = (await ask(sockPath(dir, "a2"), "list")).result.sessions;
      return l.length === 2 && l.every((x) => x.pid && !x.exited && x.pid !== s.pid) ? l : null;
    });
    for (const x of back) expect(isApp(await until("열림", () => ownerOf(appBin(env)!, x.pid)))).toBe(true);
    expect((await owner(back[0]!.pid)).pid).toBe(c.pid);
  }, 60_000);

  it("앱을 깔기 전에 뜬 지킴이는 세션이 없어졌을 때 앱으로 다시 뜬다", async () => {
    const a = await up({ env: { OTTO_TERMINAL_APP: "" } });
    expect(isApp(await owner(a.pid))).toBe(false);
    const s = await open();
    expect(await up()).toMatchObject({ state: "running", pid: a.pid });
    expect(execFileSync(process.execPath, [MAIN, "status"], { env, encoding: "utf8" })).toMatch(/a1 was not started by the app/);
    await ask(sockPath(dir, "a1"), "kill", { session: s.id }, 10_000);
    const b = await up();
    expect(b.pid).not.toBe(a.pid);
    expect((await owner(b.pid)).pid).toBe(b.pid);
  }, 60_000);

  it("라이브러리로 나뉘지 않은 node: 앱이 부모로 남고, 끄라는 신호는 넘기기만 한다", async () => {
    const l = (await appLaunch(appBin(env)!, "/nowhere/bin/node"))!;
    expect(l).toMatchObject({ parent: true, args: ["node", "-", "/nowhere/bin/node"] });
    const p = spawn(l.bin, ["node", "-", process.execPath, "--disable-warning=ExperimentalWarning", MAIN, "run"], { detached: true, stdio: "ignore", env });
    mine.push(p.pid!);
    const h = await until("뜸", () => ask(sockPath(dir, "a1"), "hello").then((r) => r.hello, () => null));
    mine.push(h.pid);
    const s = await open();
    expect(await owner(h.pid)).toMatchObject({ ppid: p.pid, pid: p.pid });
    expect((await owner(s.pid)).pid).toBe(p.pid);
    const code = new Promise((r) => p.on("exit", r));
    p.kill("SIGTERM");
    await sleep(300);
    expect((await owner(s.pid))?.pid ?? p.pid).toBe(p.pid);
    await ask(sockPath(dir, "a1"), "shutdown", { force: true }, 15_000).catch(() => {});
    expect(await code).toBe(0);
  }, 60_000);

  it("앱이 상했으면 node 로 바로 띄운다. 세션을 못 여는 것보다 낫다", async () => {
    const bad = path.join(work, "bad.app");
    mkdirSync(path.join(bad, "Contents/MacOS"), { recursive: true });
    writeFileSync(path.join(bad, "Contents/MacOS/otto-terminal"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    expect((await up({ env: { OTTO_TERMINAL_APP: bad } })).state).toBe("started");
  }, 30_000);

  it("허락 상태를 창 없이 읽고, 다시 깔아도 바뀐 것이 없으면 그대로 둔다.", async () => {
    const st = await appStatus(appBin(env)!);
    expect(st).toMatchObject({ path: app, signed: "adhoc" });
    expect(Object.keys(st.access!)).toEqual(["fullDisk", "documents", "desktop", "downloads", "removable"]);
    expect(install()).toMatch(/^already installed/);
    const plist = readFileSync(path.join(app, "Contents/Info.plist"), "utf8");
    for (const k of ["Documents", "Desktop", "Downloads"]) expect(plist).toContain(`NS${k}FolderUsageDescription`);

    // 도는 지킴이가 있으면 옛 앱을 남겨 신분을 지키고, 끝난 뒤에 지운다
    const a = await up();
    writeFileSync(path.join(app, "Contents/Resources/source"), "옛 것");
    const old = () => readdirSync(path.dirname(app)).filter((n) => n.startsWith(".otto-terminal-old-"));
    expect(install()).toMatch(/^installed/);
    expect(old()).toHaveLength(1);
    expect(isApp(await owner(a.pid))).toBe(true);
    expect((await up()).pid).toBe(a.pid);
    await ask(sockPath(dir, "a1"), "shutdown", { force: true });
    await sleep(300);
    writeFileSync(path.join(app, "Contents/Resources/source"), "옛 것");
    install();
    expect(old()).toEqual([]);
  }, 90_000);
});
