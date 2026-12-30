// 진짜 지킴이를 임시 폴더에서 띄워 본다(운영 ~/.otto-keeper 는 건드리지 않는다). 프로세스는 여기서 띄운 PID 로만 끈다.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { encodeJson, type KeeperArgs, type KeeperSession } from "@otto/shared/keeper";
import { KeeperClient, type AttachHandlers } from "./client.ts";
import { ask, ensureKeeper } from "./ensure.ts";
import { currentGen, generations, runDir, sessionsDir, sockPath } from "./paths.ts";
import { Screen } from "./screen.ts";
import { clearStarts } from "./starts.ts";
import { dump } from "./test-util.ts";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const until = async <T>(what: string, f: () => T | Promise<T>, ms = 8000): Promise<NonNullable<T>> => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await f();
    if (v) return v;
    if (Date.now() > end) throw new Error(`기다리다 그만둠: ${what}`);
    await sleep(20);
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
const pids = new Set<number>();

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "k-"));
  work = path.join(dir, "일감");
  mkdirSync(work);
  const home = path.join(dir, "home");
  mkdirSync(home);
  // 사용자의 셸 설정이 섞이지 않게 빈 HOME, 셸은 sh
  env = { PATH: process.env.PATH, HOME: home, SHELL: "/bin/sh", LANG: "en_US.UTF-8", TMPDIR: process.env.TMPDIR, OTTO_KEEPER_DIR: dir, OTTO_RELAY_TOKEN: "never", MY_API_KEY: "never", CLAUDECODE: "1", TERM_PROGRAM: "x" };
  clients = [];
});
afterEach(async () => {
  for (const c of clients) c.close();
  for (const g of generations(dir)) await ask(sockPath(dir, g), "shutdown", { force: true }, 10_000).catch(() => {});
  for (const p of pids) await until("지킴이 끝", () => !alive(p), 5000).catch(() => process.kill(p, "SIGKILL"));
  pids.clear();
});

const up = async (gen = "a1") => {
  const r = await ensureKeeper({ dir, env: { ...env, OTTO_KEEPER_GEN: gen } });
  if (!("hello" in r)) throw new Error(JSON.stringify(r) + readFileSync(path.join(dir, "keeper.log"), "utf8"));
  pids.add(r.hello.pid);
  return r.hello;
};
const connect = async () => {
  const c = new KeeperClient({ dir, name: "test" });
  c.on("problem", (e) => {
    throw e;
  });
  clients.push(c);
  return c.start();
};
const make = async (c: KeeperClient, o: Partial<KeeperArgs<"create">> = {}): Promise<KeeperSession> => (await c.create({ cwd: work, cols: 80, rows: 24, ...o })).session;
const see = async (c: KeeperClient, id: string, re: RegExp, ms?: number) => {
  let last = "";
  return until(`화면에 ${re}`, async () => re.exec((last = (await c.screen(id, { lines: 200 })).text)), ms).catch((e: Error) => {
    throw new Error(`${e.message}\n${last.trimEnd()}`);
  });
};

/** 붙어서 그리는 화면 */
const mirror = (c: KeeperClient, s: KeeperSession, o: Partial<KeeperArgs<"attach">> = {}) => {
  const m = { screen: null as Screen | null, snaps: 0, ended: "", lost: 0, bytes: 0 };
  const h: AttachHandlers = {
    snapshot: ({ snapshot, session }) => {
      m.snaps++;
      m.screen?.dispose();
      m.screen = new Screen(session.cols, session.rows);
      m.screen.write(snapshot);
    },
    output: (d) => {
      m.bytes += d.length;
      m.screen!.write(d);
    },
    end: (w) => (m.ended = w),
    lost: () => m.lost++,
  };
  c.on("changed", (x) => {
    if (x.id === s.id) m.screen?.resize(x.cols, x.rows);
  });
  const a = c.attach(s.id, { cols: s.cols, rows: s.rows, ...o }, h);
  return Object.assign(m, { a });
};

describe("띄우기", () => {
  it("ensure 를 함께 10번 불러도 지킴이는 하나", async () => {
    const rs = await Promise.all(Array.from({ length: 10 }, () => up()));
    expect(new Set(rs.map((r) => r.pid)).size).toBe(1);
    const n = execFileSync("/bin/ps", ["-axo", "pid=,ppid=,command="], { encoding: "utf8" }).split("\n");
    expect(n.filter((l) => l.includes(`${rs[0]!.pid} `) && /otto-keeper|main\.ts/.test(l)).length).toBeGreaterThan(0);
    expect((readFileSync(path.join(dir, "keeper.log"), "utf8").match(/떴다/g) ?? []).length).toBe(1);
  }, 30_000);

  it("폴더 0700·소켓 0600·기록 0600, 기록에 env 값이 없다", async () => {
    await up();
    const c = await connect();
    const s = await make(c, { env: { SHOWN: "값은-적지-않는다", GITHUB_TOKEN: "never" } });
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    expect(statSync(sockPath(dir, "a1")).mode & 0o777).toBe(0o600);
    const f = path.join(sessionsDir(dir), `${s.id}.json`);
    expect(statSync(f).mode & 0o777).toBe(0o600);
    const rec = readFileSync(f, "utf8");
    expect(rec).toContain("SHOWN");
    expect(rec).not.toContain("값은-적지-않는다");
    expect(rec).not.toContain("GITHUB_TOKEN");
  }, 30_000);

  it("소켓 경로가 길면 까닭을 말하고 멈춘다", async () => {
    await expect(ensureKeeper({ dir: path.join(dir, "x".repeat(100)), env })).rejects.toThrow(/over the 103 byte limit/);
  });

  it("띄운 쪽이 받은 신호에 지킴이가 딸려 가지 않는다(다른 세션 묶음)", async () => {
    const h = await up();
    const row = execFileSync("/bin/ps", ["-o", "pgid=,ppid=", "-p", String(h.pid)], { encoding: "utf8" }).trim().split(/\s+/).map(Number);
    expect(row[0]).toBe(h.pid);
  });
});

describe("세션", () => {
  it("환경: 비밀·CLAUDE*·터미널 흔적은 빠지고 칸 이름이 들어간다", async () => {
    await up();
    const c = await connect();
    const s = await make(c, { argv: ["/usr/bin/env"], env: { GOOD: "1", GITHUB_TOKEN: "never", OTTO_PANE_ID: "거짓", HERDR_ENV: "1" } });
    await until("끝남", () => c.get(s.id)?.exited);
    const { text } = await c.screen(s.id, { lines: 200 });
    expect(text).toContain("GOOD=1");
    expect(text).toContain(`OTTO_PANE_ID=${s.pane}`);
    expect(text).toContain(`HERDR_PANE_ID=${s.pane}`);
    expect(text).toContain("TERM=xterm-256color");
    expect(text).not.toMatch(/never|HERDR_ENV|CLAUDECODE|TERM_PROGRAM|OTTO_KEEPER|HERDR_SOCKET/);
    expect(c.get(s.id)!.exited).toMatchObject({ code: 0, signal: null });
  }, 20_000);

  it("command 는 로그인 셸에 한 번 친다. 글·키·붙여넣기", async () => {
    await up();
    const c = await connect();
    const s = await make(c, { command: "echo 시작-$((1+1))" });
    await see(c, s.id, /^시작-2$/m);
    await sleep(600);
    expect((await c.screen(s.id)).text.match(/^시작-2$/gm)).toHaveLength(1);
    // sh 는 괄호 붙여넣기를 켜지 않는다
    await expect(c.text(s.id, "echo 가\necho 나", { paste: "required" })).rejects.toMatchObject({ code: "not_ready" });
    await expect(c.keys(s.id, ["x", "없는키"])).rejects.toMatchObject({ code: "bad_key" });
    expect(await c.text(s.id, "echo 한글$((2+3))", { enter: true })).toEqual({ wrapped: false });
    await see(c, s.id, /^한글5$/m);
    await c.text(s.id, "printf '\\033[?2004h'; cat -v", { enter: true });
    await until("모드 켜짐", async () => (await c.text(s.id, "", { paste: true })).wrapped);
    expect(await c.text(s.id, "하나\n둘\x1b[201~", { paste: "required" })).toEqual({ wrapped: true });
    // 되울림 말고 cat -v 가 되돌려준 줄(한글이 M-^ 로 찍힌다)까지 기다린다. cat 이 뜨기 전의 ^C 는 셸이 먹고, 뒤에 뜬 cat 은 그대로 남는다
    await see(c, s.id, /하나[^]*M-\^/);
    await c.keys(s.id, ["ctrl+c"]);
    await sleep(500); // ^C 는 줄 서 있던 입력을 비운다
    await c.keys(s.id, ["e", "c", "h", "o", "space", "K", "Enter"]);
    await see(c, s.id, /^K$/m);
    const p = await c.procs(s.id);
    expect(p.shellPid).toBe(s.pid);
    expect(p.foreground.map((x) => x.pid)).toContain(s.pid);
  }, 30_000);

  it("같은 key 는 하나만, 없는 폴더·없는 프로그램은 거절", async () => {
    await up();
    const c = await connect();
    const c2 = await connect();
    const a = await c.create({ cwd: work, cols: 80, rows: 24, key: "k" });
    const b = await c2.create({ cwd: work, cols: 80, rows: 24, key: "k" });
    expect([a.existing, b.existing, b.session.id]).toEqual([false, true, a.session.id]);
    await expect(make(c, { cwd: path.join(dir, "없음") })).rejects.toMatchObject({ code: "bad_cwd" });
    await expect(make(c, { argv: ["no-such-program-x"] })).rejects.toMatchObject({ code: "bad_argv" });
    await expect(make(c, { argv: ["cat"], command: "x" })).rejects.toMatchObject({ code: "bad_request" });
  });

  it("크기: 마지막에 쓴 화면을 따르고, 보기는 바꾸지 않고, minCols 아래로 줄지 않는다", async () => {
    await up();
    const [c1, c2, c3] = [await connect(), await connect(), await connect()];
    const s = await make(c1, { argv: ["cat"], cols: 100, rows: 30, minCols: 80 });
    const size = () => `${c1.get(s.id)!.cols}x${c1.get(s.id)!.rows}`;
    await until("c2·c3 가 안다", () => c2.get(s.id) && c3.get(s.id));
    const m1 = mirror(c1, s, { cols: 100, rows: 30 });
    const m2 = mirror(c2, s, { cols: 50, rows: 20 });
    await until("좁은 화면", () => size() === "80x20");
    mirror(c3, s, { cols: 200, rows: 60, view: true }).a.write("v");
    await see(c1, s.id, /v/);
    expect(size()).toBe("80x20");
    m1.a.write("a");
    await until("친 화면", () => size() === "100x30");
    m2.a.resize(90, 25);
    await until("바꾼 화면", () => size() === "90x25");
    m2.a.detach();
    await until("남은 화면", () => size() === "100x30");
  });

  it("물음의 답은 한 번: 화면이 둘 붙어도, 하나도 없어도", async () => {
    await up();
    const c = await connect();
    const c2 = await connect();
    const script = `stty raw -echo; printf '\\033[c\\033[6n\\033]11;?\\007\\033[>q\\033[?2004$p'; dd bs=1 count=\${1:-60} 2>/dev/null | od -An -c | tr -d ' \\n'; stty sane; echo; sleep 100`;
    const s = await make(c, { argv: ["/bin/sh", "-c", script] });
    await until("c2", () => c2.get(s.id));
    mirror(c, s);
    mirror(c2, s);
    await sleep(700);
    // dd 가 60바이트를 다 못 받아 기다린다 → 모자란 만큼 채워 지금까지 온 것을 본다
    await c.text(s.id, "=".repeat(200));
    const [t] = await see(c, s.id, /033\[[^]*={5,}/);
    const flat = t.replace(/\s/g, "");
    expect(flat.match(/\[\?1;2c/g)).toHaveLength(1);
    expect(flat.match(/\[1;1R/g)).toHaveLength(1);
    expect(flat.match(/\]11;rgb:1e1e\/1e1e\/1e1e/g)).toHaveLength(1);
  }, 20_000);

  it("알림: 제목·종·OSC 9·777·바쁨", async () => {
    await up();
    const c = await connect();
    const got: string[] = [];
    c.on("bell", () => got.push("bell"));
    c.on("notify", (e) => got.push(e.text));
    c.on("activity", (e) => got.push(`busy ${e.busy}`));
    const s = await make(c, { argv: ["/bin/sh", "-c", "printf '\\033]0;제목\\007\\007\\033]9;다 됐어요\\007\\033]777;notify;이름;글\\007\\033]9;4;1;50\\007'; sleep 60"] });
    await until("조용해짐", () => got.includes("busy false"));
    expect(got).toEqual(["busy true", "bell", "다 됐어요", "이름: 글", "busy false"]);
    expect(c.get(s.id)!.title).toBe("제목");
  });

  it("닫으면 딸린 프로세스가 하나도 남지 않는다(HUP 를 무시하는 것·묶음을 떠난 것도)", async () => {
    await up();
    const c = await connect();
    const f = path.join(work, "pids");
    const s = await make(c, { command: `(trap '' HUP TERM; sleep 300 & echo $! >> pids; exec sleep 301) & echo $! >> pids; perl -e 'use POSIX; setsid(); open(F,">>pids"); print F "$$\\n"; close F; sleep 302' & sleep 303` });
    const list = await until("자식들", () => {
      const l = existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").map(Number) : [];
      return l.length === 3 ? l : null;
    });
    expect(list.every(alive)).toBe(true);
    await c.kill(s.id);
    expect([s.pid, ...list].filter(alive)).toEqual([]);
    expect(c.get(s.id)!.exited).not.toBeNull();
    await c.remove(s.id);
    expect(c.get(s.id)).toBeNull();
    expect(readdirSync(sessionsDir(dir))).toEqual([]);
  }, 20_000);
});

describe("빠짐도 겹침도 없다", () => {
  it("쏟아지는 중에 붙었다 떼기를 되풀이해도 마지막 화면이 지킴이의 것과 같다", async () => {
    await up();
    const c = await connect();
    const cs = await Promise.all([connect(), connect(), connect()]);
    const s = await make(c, { argv: [process.execPath, "--disable-warning=ExperimentalWarning", path.join(import.meta.dirname, "../scripts/torrent.ts"), "3000"], cols: 100, rows: 30 });
    await until("모두 안다", () => cs.every((x) => x.get(s.id)));
    const live = cs.map((x) => mirror(x, s, { cols: 100, rows: 30 }));
    let times = 0;
    while (!c.get(s.id)!.title.includes("끝")) {
      const i = times++ % cs.length;
      live[i]!.a.detach();
      live[i] = mirror(cs[i]!, s, { cols: 100, rows: 30 });
      await until("붙음", () => live[i]!.snaps > 0);
      await sleep(3);
    }
    await sleep(300);
    const truth = new Screen(100, 30);
    truth.write((await new Promise<string>((r) => void (live[0]!.a.detach(), cs[0]!.attach(s.id, { cols: 100, rows: 30 }, { snapshot: (x) => r(x.snapshot), output: () => {} })))) as string);
    expect(times).toBeGreaterThan(20);
    for (const m of live.slice(1)) expect(dump(m.screen!)).toBe(dump(truth));
    expect(truth.text()).toContain("마지막 줄");
  }, 60_000);

  it("읽지 않는 화면은 건너뛰고 스냅숏으로 따라잡는다. 다른 화면은 늦지 않는다", async () => {
    await up();
    const [c, slow] = [await connect(), await connect()];
    const s = await make(c, { argv: ["/bin/sh", "-c", "read x; seq 1 400000; echo 다했다; sleep 100"] });
    await until("안다", () => slow.get(s.id));
    const fast = mirror(c, s);
    const lag = mirror(slow, s);
    await until("붙음", () => fast.snaps && lag.snaps);
    const sock = [...(slow as unknown as { links: Map<string, { sock: net.Socket }> }).links.values()][0]!.sock;
    sock.pause();
    await c.text(s.id, "go", { enter: true });
    await until("빠른 화면", () => fast.screen!.text().includes("다했다"), 20_000);
    expect(fast.snaps).toBe(1);
    sock.resume();
    await until("느린 화면", () => lag.screen!.text().includes("다했다"), 20_000);
    expect(lag.snaps).toBeGreaterThan(1);
    expect(lag.bytes).toBeLessThan(fast.bytes);
    expect(dump(lag.screen!)).toBe(dump(fast.screen!));
  }, 60_000);
});

describe("살아 있기", () => {
  it("클라이언트가 죽어도 세션이 살고, 깨진 연결 하나가 지킴이를 죽이지 않는다", async () => {
    const h = await up();
    const c = await connect();
    const s = await make(c, { argv: ["cat"] });
    await c.text(s.id, "앞에 친 것", { enter: true });
    await see(c, s.id, /앞에 친 것/);
    c.close();
    for (const junk of [Buffer.from("GET / HTTP/1.1\r\n\r\n"), Buffer.from([0, 0, 0, 1, 9]), encodeJson({ id: 1, op: "list" }), encodeJson([1]), encodeJson(null)]) {
      const x = net.connect(sockPath(dir, h.gen));
      x.on("error", () => {});
      x.write(junk);
      await sleep(30);
      x.destroy();
    }
    const c2 = await connect();
    expect(c2.keepers[0]!.pid).toBe(h.pid);
    expect(c2.get(s.id)!.exited).toBeNull();
    expect((await c2.screen(s.id)).text).toContain("앞에 친 것");
  });

  it("소켓 파일을 지워도 세션이 있으면 다시 열린다", async () => {
    const h = await up();
    const c = await connect();
    const s = await make(c, { argv: ["cat"] });
    rmSync(sockPath(dir, "a1"));
    await until("다시 열림", () => existsSync(sockPath(dir, "a1")));
    const c2 = await connect();
    await until("붙음", () => c2.get(s.id));
    expect(c2.keepers[0]!.pid).toBe(h.pid);
  });

  it("새 세대가 떠도 옛 세션은 살고, 새 세션은 새 세대가 받고, 옛 세대는 다 끝나면 물러난다. 끝난 화면은 이어진다", async () => {
    const a = await up("a1");
    const c = await connect();
    const s = await make(c, { argv: ["cat"], key: "옛것" });
    const m = mirror(c, s);
    await until("붙음", () => m.snaps);
    const b = await up("b2");
    expect(b.pid).not.toBe(a.pid);
    await until("둘 다 붙음", () => c.keepers.length === 2);
    const n = await make(c, { argv: ["cat"] });
    expect(currentGen(dir)).toBe("b2");
    expect(JSON.parse(readFileSync(path.join(sessionsDir(dir), `${n.id}.json`), "utf8")).owner.gen).toBe("b2");
    expect((await c.create({ cwd: work, cols: 80, rows: 24, key: "옛것" })).session.id).toBe(s.id);
    m.a.write("아직 산다\r");
    await until("옛 세션", () => m.screen!.text().includes("아직 산다"));
    expect(alive(a.pid)).toBe(true);
    await c.kill(s.id);
    await until("옛 세대 끝", () => !alive(a.pid));
    await until("넘겨받음", () => c.keepers.length === 1 && c.up(s.id));
    expect((await c.screen(s.id)).text).toContain("아직 산다");
    expect(c.get(n.id)!.exited).toBeNull();
    // 되돌리기: 물러났던 판이 다시 받는다
    const a2 = await up("a1");
    const o = await make(c, { argv: ["cat"] });
    expect(JSON.parse(readFileSync(path.join(sessionsDir(dir), `${o.id}.json`), "utf8")).owner.pid).toBe(a2.pid);
  }, 40_000);

  it("kill -9 뒤: 같은 id 로 한 번만 되살리고 resume 만 치고 붙은 화면이 이어진다", async () => {
    const h = await up();
    const c = await connect();
    // HUP 를 무시하고 살아남는 프로그램 — 되살리기 전에 끝나야 한다
    const s = await make(c, { command: `trap '' HUP; echo 처음 >> log; sleep 300`, resume: "echo 다시 >> log; echo 되살아남", label: "이름", meta: { a: 1 } });
    const plain = await make(c, { argv: ["cat"] });
    const m = mirror(c, s);
    await until("돈다", () => existsSync(path.join(work, "log")));
    await until("시작 시각이 적힘", () => JSON.parse(readFileSync(path.join(sessionsDir(dir), `${s.id}.json`), "utf8")).childStart);
    process.kill(h.pid, "SIGKILL");
    await until("끊김 알림", () => m.lost === 1);
    expect(c.get(s.id)).not.toBeNull();
    const [h2] = await Promise.all([up(), up(), up()]);
    expect(h2.pid).not.toBe(h.pid);
    await until("이어짐", () => m.screen!.text().includes("\n되살아남"));
    await sleep(700);
    expect(alive(s.pid)).toBe(false);
    expect(readFileSync(path.join(work, "log"), "utf8")).toBe("처음\n다시\n");
    expect(c.get(s.id)).toMatchObject({ id: s.id, pane: s.pane, label: "이름", meta: { a: 1 }, restored: true, exited: null });
    // resume 이 없으면 셸만
    expect((await c.screen(plain.id)).text.trim().split("\n")).toHaveLength(1);
    expect(c.list()).toHaveLength(2);
  }, 40_000);

  it("재부팅(부팅 표지가 다름): 기록의 PID 를 지금 남이 쓰고 있어도 건드리지 않고 되살린다", async () => {
    const h = await up();
    const c = await connect();
    const s = await make(c, { argv: ["cat"], resume: "echo 되살아남" });
    const f = path.join(sessionsDir(dir), `${s.id}.json`);
    await until("시작 시각이 적힘", () => JSON.parse(readFileSync(f, "utf8")).childStart);
    process.kill(h.pid, "SIGKILL");
    await until("죽음", () => !alive(h.pid) && !alive(s.pid));
    // 옛 세대가 맡았고 그 지킴이·세션의 PID 는 이제 다른 프로그램의 것이다
    const other = spawn("sleep", ["300"], { stdio: "ignore" });
    try {
      const r = JSON.parse(readFileSync(f, "utf8"));
      r.session.pid = other.pid;
      r.owner = { ...r.owner, gen: "z9", pid: other.pid, boot: "지난-부팅" };
      writeFileSync(f, JSON.stringify(r));
      await up();
      await until("다시 붙음", () => c.up(s.id));
      await see(c, s.id, /^되살아남$/m);
      expect(c.get(s.id)).toMatchObject({ restored: true, exited: null });
      await sleep(300);
      expect([other.exitCode, other.signalCode]).toEqual([null, null]);
    } finally {
      other.kill("SIGKILL");
    }
  }, 40_000);

  it("SIGTERM(맥 끄기): 먼저 죽은 프로그램도 되살리고, 스스로 끝난 것·닫은 것은 되살리지 않는다", async () => {
    const h = await up();
    const c = await connect();
    const died = await make(c, { argv: ["sleep", "300"] });
    const done = await make(c, { argv: ["/bin/sh", "-c", "echo 끝"] });
    const closed = await make(c, { argv: ["cat"] });
    await until("스스로 끝남", () => c.get(done.id)?.exited);
    await c.kill(closed.id);
    process.kill(died.pid, "SIGTERM");
    await until("죽음", () => c.get(died.id)?.exited);
    process.kill(h.pid, "SIGTERM");
    await until("지킴이 끝", () => !alive(h.pid));
    await up();
    await until("다시 붙음", () => c.up(died.id) && c.get(died.id)!.exited === null);
    expect(c.get(done.id)!.exited).toMatchObject({ code: 0 });
    expect((await c.screen(done.id)).text).toContain("끝");
    expect(c.get(closed.id)!.exited).not.toBeNull();
  }, 30_000);

  it("3번 잇달아 죽으면 멈추고 알린다. --retry 로 푼다", async () => {
    for (let i = 0; i < 3; i++) {
      const h = await up();
      process.kill(h.pid, "SIGKILL");
      await until("죽음", () => !alive(h.pid));
    }
    const e = { ...env, OTTO_KEEPER_GEN: "a1" };
    expect((await ensureKeeper({ dir, env: e })).state).toBe("halted");
    expect((await ensureKeeper({ dir, env: e })).state).toBe("halted");
    const r = await ensureKeeper({ dir, env: e, retry: true });
    expect(r.state).toBe("started");
    if ("hello" in r) pids.add(r.hello.pid);
  }, 40_000);

  it("사는 세션이 있으면 shutdown 을 거절한다. 읽을 수 없는 기록은 건너뛴다", async () => {
    writeFileSync(path.join(dir, "x"), "");
    const h = await up();
    writeFileSync(path.join(sessionsDir(dir), "broken1.json"), "{");
    const c = await connect();
    await make(c, { argv: ["cat"] });
    await expect(ask(sockPath(dir, h.gen), "shutdown")).rejects.toMatchObject({ code: "busy" });
    process.kill(h.pid, "SIGKILL");
    await until("죽음", () => !alive(h.pid));
    clearStarts(dir);
    expect((await up()).pid).not.toBe(h.pid);
    expect(existsSync(path.join(runDir(dir), "current"))).toBe(true);
  }, 30_000);
});
