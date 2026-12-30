// 검토(2026-12-31)에서 찾은 것들이 다시 생기지 않게. 앞의 번호는 그때의 목록이다.
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import net from "node:net";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { KeeperArgs, KeeperEvent, KeeperSession } from "@otto/shared/keeper";
import { KeeperClient } from "./client.ts";
import { Conn } from "./conn.ts";
import { ask, ensureKeeper, type EnsureOptions } from "./ensure.ts";
import { Keeper } from "./keeper.ts";
import { currentGen, generations, logFile, prepareDirs, runDir, sessionsDir, sockPath } from "./paths.ts";
import { listProcs } from "./procs.ts";
import { Pty } from "./pty.ts";
import { Records, type SessionRecord } from "./records.ts";
import { Screen } from "./screen.ts";
import { Session } from "./session.ts";
import { Starts } from "./starts.ts";
import { sleep } from "./time.ts";

const until = async <T>(what: string, f: () => T | Promise<T>, ms = 10_000): Promise<NonNullable<T>> => {
  for (const end = performance.now() + ms; ; await sleep(20)) {
    const v = await f();
    if (v) return v;
    if (performance.now() > end) throw new Error(`기다리다 그만둠: ${what}`);
  }
};
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

let dir: string;
let work: string;
let env: NodeJS.ProcessEnv;
let clients: KeeperClient[];
let inside: Keeper[];
const pids = new Set<number>();

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "r-"));
  work = path.join(dir, "w");
  mkdirSync(path.join(work, "home"), { recursive: true });
  env = { PATH: process.env.PATH, HOME: path.join(work, "home"), SHELL: "/bin/sh", LANG: "en_US.UTF-8", TMPDIR: process.env.TMPDIR };
  clients = [];
  inside = [];
});
afterEach(async () => {
  vi.restoreAllMocks();
  for (const c of clients) c.close();
  for (const k of inside) (k as unknown as { records: Records }).records.write = Records.prototype.write;
  for (const g of generations(dir)) await ask(sockPath(dir, g), "shutdown", { force: true }, 10_000).catch(() => {});
  for (const p of pids) await until("지킴이 끝", () => !alive(p), 5000).catch(() => process.kill(p, "SIGKILL"));
  pids.clear();
});

const ensure = async (gen: string, o: EnsureOptions = {}) => {
  const r = await ensureKeeper({ dir, env: { ...env, OTTO_KEEPER_GEN: gen }, ...o });
  if ("hello" in r) pids.add(r.hello.pid);
  return r;
};
const up = async (gen = "a1") => {
  const r = await ensure(gen);
  if (!("hello" in r)) throw new Error(JSON.stringify(r) + log());
  return r.hello;
};
const log = () => readFileSync(logFile(dir), "utf8");
const connect = async () => {
  const c = new KeeperClient({ dir, name: "test" });
  clients.push(c);
  return c.start();
};
const make = async (c: KeeperClient, o: Partial<KeeperArgs<"create">> = {}): Promise<KeeperSession> => (await c.create({ cwd: work, cols: 80, rows: 24, ...o })).session;
const see = (c: KeeperClient, id: string, re: RegExp) => until(`화면에 ${re}`, async () => re.test((await c.screen(id, { lines: 200 }).catch(() => ({ text: "" }))).text));
const file = (id: string) => path.join(sessionsDir(dir), `${id}.json`);
const record = (id: string): SessionRecord => JSON.parse(readFileSync(file(id), "utf8"));
/** 이 프로세스 안에서 돌리는 지킴이(안을 바꿔치기해 보려고) */
const inProcess = async (gen = "t1") => {
  const k = new Keeper({ dir, gen, env, exit: () => {} });
  inside.push(k);
  expect(await k.start()).toBe("ok");
  return k as unknown as { reopen(r: SessionRecord): Session; records: Records; tick(): void; sessions: Map<string, Session>; pending: Map<string, unknown>; onTerm(): void };
};
/** 주인 없는 산 세션의 기록 */
const leave = (id: string, resume: string | null = null): void => {
  prepareDirs(dir);
  new Records(dir).write({
    v: 1,
    session: { id, pane: `wk${id}:p1`, label: id, cwd: work, argv: null, command: null, pid: 999_999, startedAt: 1, cols: 80, rows: 24, title: "", busy: false, lastOutputAt: null, exited: null, restored: false, resume, meta: {}, key: null, minCols: null },
    owner: { gen: "gone0", pid: 999_999, inst: "x", boot: "지난-부팅" },
    childStart: null,
    envNames: [],
  });
};
const solo = (args: string, on: (e: KeeperEvent) => void, exited: (screen: string) => void = () => {}) =>
  new Session(
    { id: "solotest01", pane: "wksolotest01:p1", label: null, cwd: "/tmp", argv: null, command: null, startedAt: 0, cols: 80, rows: 24, restored: false, resume: null, meta: {}, key: null, minCols: null },
    { file: "/bin/sh", args: ["-c", args], cwd: "/tmp", env: { PATH: "/usr/bin:/bin" }, type: null },
    { event: on, exited: (_s, screen) => exited(screen), dirty: () => {}, problem: () => {} },
  );

describe("세대", () => {
  it("A1 새 세대가 소켓을 못 열고 죽으면 옛 세대가 그대로 새 세션을 받는다", async () => {
    await up("a1");
    const c = await connect();
    mkdirSync(sockPath(dir, "b2")); // 지울 수도 열 수도 없다
    expect((await ensure("b2")).state).toBe("failed");
    expect(currentGen(dir)).toBe("a1");
    expect((await make(c, { argv: ["cat"] })).exited).toBeNull();
    rmSync(sockPath(dir, "b2"), { recursive: true });
  });

  it("A1 새 세대가 뜬 뒤 죽으면 옛 세대가 새 세션을 다시 받고, 남긴 세션도 이어받는다", async () => {
    const a = await up("a1");
    const c = await connect();
    const old = await make(c, { argv: ["cat"] });
    const b = await up("b2");
    await until("둘 다", () => c.keepers.length === 2);
    const s = await make(c, { argv: ["cat"], resume: "echo 이어-$((1+1))" });
    expect(record(s.id).owner.gen).toBe("b2");
    process.kill(b.pid, "SIGKILL");
    await until("이어받음", () => currentGen(dir) === "a1");
    const n = await make(c, { argv: ["cat"] });
    expect(record(n.id).owner.pid).toBe(a.pid);
    await see(c, s.id, /^이어-2$/m);
    expect(c.get(old.id)).toMatchObject({ pid: old.pid, exited: null });
    // 고친 새 세대가 다시 뜨면 물려준다
    const b2 = await up("b2");
    await until("b2", () => c.keepers.some((k) => k.pid === b2.pid));
    expect(record((await make(c, { argv: ["cat"] })).id).owner.gen).toBe("b2");
  }, 40_000);

  for (const how of ["부팅 표지를 잘못 읽었을 때", "잠금 파일이 지워졌을 때"])
    it(`A2 ${how}도 산 세션을 하나 더 열지 않는다`, async () => {
      await up("a1");
      const c = await connect();
      const s = await make(c, { argv: ["sleep", "300"], resume: "echo 다시" });
      await until("시작 시각", () => record(s.id).childStart);
      if (how.startsWith("부팅")) writeFileSync(file(s.id), JSON.stringify({ ...record(s.id), owner: { ...record(s.id).owner, boot: "다른" } }));
      else rmSync(path.join(runDir(dir), "a1.lock"));
      await up("b2");
      await sleep(500);
      const lists = await Promise.all(["a1", "b2"].map((g) => ask(sockPath(dir, g), "list").then((r) => r.result.sessions)));
      expect(lists.map((l) => l.length)).toEqual([1, 0]);
      expect(lists[0]![0]).toMatchObject({ pid: s.pid, restored: false, exited: null });
      expect(alive(s.pid)).toBe(true);
    }, 30_000);

  it("A2 같은 세대: 잠금 파일이 지워져도 둘이 되지 않는다", async () => {
    const h = await up("a1");
    const c = await connect();
    await make(c, { argv: ["cat"] });
    rmSync(path.join(runDir(dir), "a1.lock"));
    const again = new Keeper({ dir, gen: "a1", env, exit: () => {} });
    expect(await again.start()).toBe("busy");
    expect((await ask(sockPath(dir, "a1"), "hello")).hello.pid).toBe(h.pid);
  });

  it("B5 다른 체크아웃의 ensure 는 도는 것을 쓰기만 하고, 없으면 띄우지 않는다", async () => {
    const other = path.join(work, "other");
    mkdirSync(other);
    writeFileSync(path.join(other, "main.ts"), "");
    const h = await up("a1");
    expect(readFileSync(path.join(runDir(dir), "source"), "utf8").trim()).toBe(realpathSync(import.meta.dirname));
    writeFileSync(path.join(runDir(dir), "source"), other);
    expect(await ensure("b2")).toMatchObject({ state: "running", hello: { gen: "a1", pid: h.pid } });
    expect(currentGen(dir)).toBe("a1");
    await ask(sockPath(dir, "a1"), "shutdown");
    await until("끝", () => !alive(h.pid));
    expect(await ensure("b2")).toMatchObject({ state: "failed", error: expect.stringContaining(other) });
    expect((await ensure("b2", { takeOver: true })).state).toBe("started");
    expect(readFileSync(path.join(runDir(dir), "source"), "utf8")).not.toContain(other);
  }, 30_000);
});

describe("세션이 끝날 때", () => {
  it("A3 마지막 화면을 뜨다 던져도 끝난 것으로 남는다", async () => {
    vi.spyOn(Screen.prototype, "snapshot").mockImplementation(() => {
      throw new Error("일부러");
    });
    const ev: KeeperEvent[] = [];
    let screens = 0;
    const s = solo("echo hi; exit 3", (e) => ev.push(e), () => screens++);
    await until("끝남", () => ev.find((e) => e.ev === "exited"));
    expect(s.live).toBe(false);
    expect(s.info.exited).toMatchObject({ code: 3 });
    expect(screens).toBe(1);
  });

  it("kill 요청으로 닫은 것만 closed 가 붙는다: 소식·목록·기록 모두, 다시 떠도. 스스로 끝난 것과 신호만 준 것에는 없다", async () => {
    const h = await up();
    const c = await connect();
    const [shut, self, signaled] = [await make(c), await make(c, { argv: ["/bin/sh", "-c", "exit 1"] }), await make(c, { argv: ["cat"] })];
    const news = new Map<string, unknown>();
    c.on("exited", (s) => news.set(s.id, s.exited!.closed));
    await c.kill(shut.id);
    await c.kill(signaled.id, "SIGTERM");
    await until("모두 끝", () => [shut, self, signaled].every((s) => c.get(s.id)?.exited));
    expect(news.get(shut.id)).toBe(true);
    expect("closed" in c.get(self.id)!.exited! || "closed" in c.get(signaled.id)!.exited!).toBe(false);
    expect(record(shut.id).session.exited).toMatchObject({ closed: true });
    const list = (await ask(sockPath(dir, "a1"), "list")).result.sessions;
    expect(list.map((s) => [s.id, s.exited!.closed]).filter(([, x]) => x)).toEqual([[shut.id, true]]);
    process.kill(h.pid, "SIGTERM");
    await until("지킴이 끝", () => !alive(h.pid));
    await up();
    await until("다시 붙음", () => c.up(shut.id));
    expect(c.get(shut.id)!.exited).toMatchObject({ closed: true });
  }, 30_000);

  it("B3 끝난 세션은 들고 있지 않고 화면은 파일에서 읽는다", async () => {
    const k = await inProcess();
    const c = await connect();
    const s = await make(c, { argv: ["/bin/sh", "-c", "echo 마지막 줄"] });
    await until("끝남", () => c.get(s.id)?.exited);
    expect(k.sessions.size).toBe(0);
    expect((await c.screen(s.id)).text).toContain("마지막 줄");
    writeFileSync(path.join(sessionsDir(dir), `${s.id}.screen`), "파일에서");
    expect((await c.screen(s.id)).text).toContain("파일에서");
  });

  it("B4 끝남을 적지 못하면 「살아 있음」 기록을 지우고, 쓸 수 있게 되면 다시 적는다", async () => {
    const k = await inProcess();
    const c = await connect();
    const s = await make(c, { argv: ["/bin/sh", "-c", "read x"] });
    expect(record(s.id).session.exited).toBeNull();
    k.records.write = () => {
      throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" });
    };
    await c.keys(s.id, ["enter"]);
    await until("끝남", () => c.get(s.id)?.exited);
    await c.kill(s.id).catch(() => {});
    await until("기록 지움", () => c.get(s.id)!.exited!.code !== 0 || !existsSync(file(s.id)));
    k.records.write = Records.prototype.write;
    k.tick();
    expect(record(s.id).session.exited).not.toBeNull();
    expect(log()).toContain("ENOSPC");
  });

  it("C4 0 이 아닌 코드로 끝난 지 5초가 넘었으면 맥을 껐다 켜도 되살리지 않는다", async () => {
    const h = await up();
    const c = await connect();
    const s = await make(c, { argv: ["/bin/sh", "-c", "exit 1"] });
    const late = await make(c, { argv: ["cat"] });
    await until("끝남", () => c.get(s.id)?.exited);
    await sleep(5300);
    process.kill(late.pid, "SIGKILL");
    await until("죽음", () => c.get(late.id)?.exited);
    process.kill(h.pid, "SIGTERM");
    await until("지킴이 끝", () => !alive(h.pid));
    expect([record(s.id).session.exited?.code, record(late.id).session.exited]).toEqual([1, null]);
  }, 30_000);
});

describe("시계", () => {
  it("A4 시계가 한 시간 뒤로 가도 출력·바뀜·조용함이 제때 나간다", async () => {
    const real = Date.now;
    let outs = 0;
    const ev: KeeperEvent[] = [];
    const s = solo("i=0; while [ $i -lt 30 ]; do echo $i; sleep 0.05; i=$((i+1)); done; sleep 30", (e) => ev.push(e));
    s.attach({ view: true, cols: 80, rows: 24, used: 0, output: () => outs++ }, 0, () => {});
    await until("나옴", () => outs > 3);
    vi.spyOn(Date, "now").mockImplementation(() => real() - 3_600_000);
    const [o, n] = [outs, ev.filter((e) => e.ev === "screen").length];
    await until("이어서 나옴", () => outs > o + 5, 3000);
    expect(ev.filter((e) => e.ev === "screen").length).toBeGreaterThan(n);
    await until("조용함", () => ev.some((e) => e.ev === "activity" && !e.busy), 6000);
    process.kill(s.info.pid, "SIGKILL");
    await until("끝", () => !s.live);
  });

  it("B4 멈춘 지 10분이 지나면(시계가 뒤로 갔어도) 저절로 다시 뜬다", () => {
    prepareDirs(dir);
    const go = () => new Starts(dir, "a", "1").begin();
    expect([go(), go(), go(), go()]).toEqual([true, true, true, false]);
    const f = path.join(runDir(dir), "starts.json");
    const s = JSON.parse(readFileSync(f, "utf8"));
    for (const min of [-11, 11]) {
      writeFileSync(f, JSON.stringify({ ...s, at: s.at.map((t: number) => t + min * 60_000) }));
      expect(go(), `${min}분`).toBe(true);
    }
  });
});

describe("띄우기·되살리기", () => {
  it("A5 도는 사이에 다시 설치돼 spawn-helper 의 실행 권한이 사라져도 띄운다", async () => {
    // 진짜 node_modules 는 건드리지 않게 베껴서
    const t = path.join(work, "copy");
    const from = path.dirname(createRequire(import.meta.url).resolve("node-pty/package.json"));
    cpSync(from, path.join(t, "node_modules/node-pty"), { recursive: true });
    cpSync(path.join(import.meta.dirname, "pty.ts"), path.join(t, "pty.ts"));
    const m = (await import(pathToFileURL(path.join(t, "pty.ts")).href)) as { Pty: typeof Pty };
    const helper = path.join(t, "node_modules/node-pty/prebuilds", `${process.platform}-${process.arch}`, "spawn-helper");
    const run = () => new Promise<number>((ok) => new m.Pty("/bin/sh", ["-c", "exit 7"], { cwd: "/", env: {}, cols: 80, rows: 24 }).onExit((e) => ok(e.exitCode)));
    expect(await run()).toBe(7);
    if (existsSync(helper)) chmodSync(helper, 0o644);
    expect(await run()).toBe(7);
  });

  it("A5 되살리지 못한 세션은 끝난 것으로 적지 않고 다음에 다시 연다", async () => {
    leave("restore001", "echo 되살아남-$((1+1))");
    const real = Reflect.get(Keeper.prototype, "reopen");
    const spy = vi.spyOn(Keeper.prototype as unknown as { reopen(): Session }, "reopen").mockImplementation(() => {
      throw new Error("posix_spawnp failed.");
    });
    const k = await inProcess();
    const c = await connect();
    await until("해 봄", () => spy.mock.calls.length);
    expect(c.get("restore001")).toMatchObject({ exited: null, restored: true });
    let shown = "";
    c.attach("restore001", { cols: 80, rows: 24 }, { snapshot: (s) => (shown = s.snapshot || "빈 화면"), output: () => {} });
    await expect(c.text("restore001", "x")).rejects.toMatchObject({ code: "spawn_failed" });
    expect(record("restore001").session.exited).toBeNull();
    spy.mockImplementation(real);
    k.tick();
    await see(c, "restore001", /^되살아남-2$/m);
    await until("붙어 있던 화면도 이어짐", () => shown);
    expect(k.pending.size).toBe(0);
  }, 40_000);

  it("C4 다시 켠 뒤 한꺼번에 넷씩 열고, 보려고 붙은 것은 먼저 연다. 목록에는 처음부터 다 있다", async () => {
    const ids = Array.from({ length: 11 }, (_, i) => `many${String(i).padStart(6, "0")}`);
    for (const id of ids) leave(id, "echo 열림-$((1+1))");
    const k = await inProcess();
    const c = await connect();
    expect(c.list().map((s) => s.id).sort()).toEqual(ids);
    expect(c.list().every((s) => !s.exited)).toBe(true);
    await until("몇 개", () => k.sessions.size);
    expect(k.sessions.size).toBeLessThanOrEqual(4);
    const last = [...k.pending.keys()].at(-1)!;
    let got = false;
    c.attach(last, { cols: 80, rows: 24 }, { snapshot: () => (got = true), output: () => {} });
    await until("먼저 열림", () => got, 3000);
    expect(k.pending.size).toBeGreaterThan(0);
    await c.kill([...k.pending.keys()].at(-1)!); // 열기 전에 닫기
    await until("모두", () => k.pending.size === 0, 25_000);
    expect(c.list().filter((s) => s.exited)).toHaveLength(1);
    for (const s of c.list().filter((x) => !x.exited)) await see(c, s.id, /^열림-2$/m);
  }, 60_000);

  it("B6 읽지 못한 기록은 두고, 무엇이 안 맞는지 로그에 적는다(값은 적지 않는다)", async () => {
    leave("good000001");
    writeFileSync(file("bad0000001"), "{");
    writeFileSync(file("bad0000002"), JSON.stringify({ ...record("good000001"), session: { ...record("good000001").session, id: "bad0000002", cols: "비밀값" } }));
    await inProcess();
    expect(log()).toMatch(/bad0000001\.json: JSON 이 아니다/);
    expect(log()).toMatch(/bad0000002\.json: 맞지 않는 칸 session\.cols/);
    expect(log()).not.toContain("비밀값");
    expect(readdirSync(sessionsDir(dir)).filter((f) => f.startsWith("bad"))).toHaveLength(2);
  });

  it("C1 지킴이 폴더가 통째로 지워져도 세션이 살고, 소켓·잠금·기록을 다시 써서 닿을 수 있다", async () => {
    const h = await up();
    const c = await connect();
    const s = await make(c, { argv: ["/bin/sh", "-c", "echo 떴다; exec cat"], label: "이름" });
    // 프로그램이 뜨기 전에 작업 폴더까지 지우면 세션이 끝나고, 산 세션이 없는 지킴이는 물러난다
    await see(c, s.id, /떴다/);
    // 지우는 사이에 지킴이가 다시 쓰므로 한 번에 비지 않을 수 있다
    const wipe = (d: string) => rmSync(d, { recursive: true, force: true, maxRetries: 20, retryDelay: 20 });
    for (const what of [dir, runDir(dir), sessionsDir(dir)]) {
      wipe(what);
      await until(`다시 씀 ${path.basename(what)}`, () => existsSync(sockPath(dir, "a1")) && existsSync(file(s.id)) && currentGen(dir) === "a1", 20_000).catch((e: Error) => {
        throw new Error(`${e.message} 소켓 ${existsSync(sockPath(dir, "a1"))} 기록 ${existsSync(file(s.id))} 세대 ${currentGen(dir)} 지킴이 ${alive(h.pid)} 세션 ${alive(s.pid)}\n${existsSync(logFile(dir)) ? log() : "로그 없음"}`);
      });
      await sleep(400);
      expect(statSync(sockPath(dir, "a1")).mode & 0o777).toBe(0o600);
    }
    expect(await ensure("a1")).toMatchObject({ state: "running", hello: { pid: h.pid } });
    expect(await new Keeper({ dir, gen: "a1", env, exit: () => {} }).start()).toBe("busy");
    const c2 = await connect();
    expect(c2.get(s.id)).toMatchObject({ pid: s.pid, label: "이름", exited: null });
    // 지워진 줄 모르는 사이에 같은 세대가 하나 더 떠도, 빈손인 쪽이 물러난다
    process.kill(h.pid, "SIGSTOP");
    wipe(dir);
    const twin = await ensure("a1");
    process.kill(h.pid, "SIGCONT");
    expect(twin).toMatchObject({ state: "started" });
    if ("hello" in twin) await until("물러남", () => !alive(twin.hello.pid), 15_000);
    await until("되찾음", async () => (await ask(sockPath(dir, "a1"), "hello").catch(() => null))?.hello.pid === h.pid);
  }, 60_000);
});

describe("연결", () => {
  /** 이어진 소켓 한 쌍 */
  const pair = async () => {
    const f = path.join(dir, "p.sock");
    const got = new Promise<net.Socket>((ok) => net.createServer((s) => ok(s)).listen(f).unref());
    await until("듣기", () => existsSync(f));
    const far = net.connect(f);
    return { near: await got, far };
  };

  it("B1 아무것도 안 읽으면 시간이 지나 끊고 까닭을 알린다. 느려도 읽고 있으면 많이 밀려도 끊지 않는다", async () => {
    const { near, far } = await pair();
    let why = "";
    const conn = new Conn(near, (w) => (why = w), 600);
    const part = Buffer.alloc(256 * 1024);
    for (let i = 0; i < 160; i++) conn.send(part); // 40MB — 앞의 한도(24MB)를 넘는다
    let read = 0;
    far.on("data", (d) => (read += d.length));
    const slow = setInterval(() => (far.isPaused() ? far.resume() : far.pause()), 60);
    await until("다 읽음", () => read === 160 * part.length, 20_000);
    clearInterval(slow);
    expect(why).toBe("");
    far.pause();
    await sleep(300);
    for (let i = 0; i < 20; i++) conn.send(part);
    await until("끊음", () => why, 5000);
    expect(why).toMatch(/읽지 않음/);
    expect(near.destroyed).toBe(true);
  }, 30_000);

  it("B1 지난 줄이 가득한 여섯을 한꺼번에 붙여도 끊기지 않고 모두 온다", async () => {
    await up();
    const c = await connect();
    let down = 0;
    c.on("down", () => down++);
    const awk = `awk 'BEGIN{for(i=0;i<5200;i++){s="";for(j=0;j<30;j++)s=s sprintf("\\033[38;5;%dm\\033[48;5;%dmw%04d\\033[0m ",(i+j)%256,(i*7+j)%256,i);print s}}'; echo 다됨; sleep 300`;
    const ids = await Promise.all(Array.from({ length: 6 }, () => make(c, { argv: ["/bin/sh", "-c", awk], cols: 200, rows: 50 }).then((s) => s.id)));
    for (const id of ids) await until("다 나옴", async () => (await c.screen(id)).text.includes("다됨"), 30_000);
    const got = new Map<string, number>();
    for (const id of ids) c.attach(id, { cols: 200, rows: 50, view: true }, { snapshot: (s) => got.set(id, s.snapshot.length), output: () => {} });
    await until("여섯 모두", () => got.size === 6, 20_000);
    expect([...got.values()].every((n) => n > 1_000_000)).toBe(true);
    expect(down).toBe(0);
  }, 90_000);

  it("B1 밀려서 다시 그릴 때도 붙을 때 청한 지난 줄만큼만", async () => {
    const s = solo("seq 1 500; sleep 30", () => {});
    await until("나옴", () => s.read("text").text.includes("500"));
    const n = (lines?: number) => new Promise<number>((ok) => s.resync(lines, (x) => ok(x.snapshot.length)));
    expect(await n(0)).toBeLessThan((await n()) / 4);
    process.kill(s.info.pid, "SIGKILL");
    await until("끝", () => !s.live);
  });
});

describe("그 밖에", () => {
  it("B2 ps 는 한 번에 하나만: 도는 것과 막 끝난 것을 함께 쓰고, 새로 읽어야 하는 것들은 다음 하나를 함께 쓴다", async () => {
    await sleep(250);
    const a = listProcs();
    expect(listProcs()).toBe(a);
    const f = listProcs(true);
    expect(f).not.toBe(a);
    expect(listProcs(true)).toBe(f);
    await a;
    expect((await f).some((p) => p.pid === process.pid)).toBe(true);
    const b = listProcs();
    expect(listProcs()).toBe(b);
    await sleep(300);
    expect(listProcs()).not.toBe(b);
  });

  it("B2 여럿을 만들자마자 kill -9 해도 HUP 를 무시하는 앞 프로세스까지 치우고 되살린다", async () => {
    for (const wait of [0, 1000]) {
      const h = await up();
      const c = await connect();
      const all = await Promise.all(Array.from({ length: 12 }, () => make(c, { argv: ["/bin/sh", "-c", "trap '' HUP; echo 떴다; while :; do sleep 1; done"] })));
      for (const s of all) await see(c, s.id, /떴다/);
      await sleep(wait);
      if (wait) await until("시작 시각이 적힘", () => all.every((s) => record(s.id).childStart), 30_000);
      process.kill(h.pid, "SIGKILL");
      await until("죽음", () => !alive(h.pid));
      if (!wait) for (const s of all) writeFileSync(file(s.id), JSON.stringify({ ...record(s.id), childStart: null })); // 적기 전에 죽은 것처럼
      await up();
      await until("되살림", () => all.every((s) => c.up(s.id) && c.get(s.id)!.pid !== s.pid), 25_000);
      expect(all.filter((s) => alive(s.pid))).toEqual([]);
      for (const s of all) await c.kill(s.id);
    }
  }, 90_000);

  it("B7 SIGUSR1 에 디버거를 열지 않고, SIGUSR2 에 죽지 않는다", async () => {
    const h = await up();
    process.kill(h.pid, "SIGUSR1");
    process.kill(h.pid, "SIGUSR2");
    await sleep(500);
    expect((await ask(sockPath(dir, "a1"), "hello")).hello.pid).toBe(h.pid);
    expect(log()).not.toMatch(/Debugger/i);
  });

  it("C2 닫힌 터미널에는 쓰지 않는다", async () => {
    const p = new Pty("/bin/sh", ["-c", "sleep 30"], { cwd: "/", env: {}, cols: 80, rows: 24 });
    expect(p.write(Buffer.from("a"))).toBe(true);
    (p as unknown as { p: { _socket: { destroy(): void } } }).p._socket.destroy();
    expect(p.write(Buffer.from("a"))).toBe(false);
    p.resize(90, 20);
    process.kill(p.pid, "SIGKILL");
  });

  it("C3 누가 지킴이를 띄웠든 세션의 환경이 같다", async () => {
    const seen: string[] = [];
    for (const [i, extra] of [{}, { FOO: "1", npm_config_x: "1", NODE_ENV: "test", TERM_PROGRAM: "x", LC_TERMINAL: "y", NODE_OPTIONS: "--no-warnings" }].entries()) {
      const h = await ensureKeeper({ dir, env: { ...env, ...extra, OTTO_KEEPER_GEN: `e${i}` } });
      if (!("hello" in h)) throw new Error("못 뜸");
      pids.add(h.hello.pid);
      const c = await connect();
      const s = await make(c, { argv: ["/usr/bin/env"], env: { WANTED: "1", SLACK_WEBHOOK_URL: "never", DB_PASS: "never" } });
      await until("끝남", () => c.get(s.id)?.exited);
      seen.push((await c.screen(s.id, { lines: 200 })).text.replaceAll(s.id, "ID").trim().split("\n").sort().join("\n"));
      await ask(sockPath(dir, `e${i}`), "shutdown", { force: true });
    }
    expect(seen[1]).toBe(seen[0]);
    expect(seen[0]).toContain("WANTED=1");
    expect(seen[0]).not.toMatch(/never|FOO/);
  }, 30_000);
});
