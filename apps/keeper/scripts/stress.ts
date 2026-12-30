// 거친 시험 한 판(1분쯤): node apps/keeper/scripts/stress.ts — 임시 폴더에서 띄우고 끝나면 치운다.
// 세션 30개, 쏟아짐, 붙였다 떼기, 시계 뒤로, 새 세대, kill -9 두 번. 하나라도 어긋나면 코드 1.
import { execFileSync, spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance as P } from "node:perf_hooks";
import { KeeperClient, type Attachment } from "../src/client.ts";
import { ask } from "../src/ensure.ts";
import { currentGen, generations, logFile, sockPath } from "../src/paths.ts";
import { Screen } from "../src/screen.ts";
import { dump } from "../src/test-util.ts";

const N = 30;
const dir = mkdtempSync(path.join(os.tmpdir(), "ks-"));
const home = path.join(dir, "home");
mkdirSync(home);
const T = P.now();
const say = (m: string): void => console.log(`${((P.now() - T) / 1000).toFixed(1).padStart(5)}s ${m}`);
const bad: string[] = [];
const check = (ok: boolean, m: string): void => {
  if (!ok) bad.push(m);
  say(`${ok ? "좋음" : "어긋남"}  ${m}`);
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (what: string, f: () => boolean | Promise<boolean>, ms = 15_000): Promise<number> => {
  const t = P.now();
  while (!(await f())) {
    if (P.now() - t > ms) {
      check(false, `${what} — ${ms / 1000}초 안에 안 됨`);
      return Infinity;
    }
    await sleep(20);
  }
  return P.now() - t;
};
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

// SIGUSR2 를 받으면 그 지킴이의 시계만 한 시간 뒤로 가고, 또 받으면 돌아온다
writeFileSync(path.join(dir, "clock.mjs"), `const real = Date.now; let off = 0; Date.now = () => real() + off; process.on("SIGUSR2", () => (off = off ? 0 : -3600000));`);
writeFileSync(path.join(dir, "flood.sh"), `i=0; while :; do seq -f '%.0f 쏟아지는 줄 한글 \u{1F600}' $i $((i+300)); i=$((i+301)); sleep 0.03; done\n`);
writeFileSync(path.join(dir, "echo.sh"), `stty raw -echo; exec cat\n`);
writeFileSync(path.join(dir, "still.sh"), `echo 조용한 세션; trap '' HUP; while :; do sleep 5; done\n`);

const start = async (gen: string): Promise<number> => {
  const p = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "--import", path.join(dir, "clock.mjs"), path.join(import.meta.dirname, "../src/main.ts"), "run"], {
    detached: true,
    stdio: "ignore",
    env: { PATH: process.env.PATH, HOME: home, SHELL: "/bin/sh", LANG: "ko_KR.UTF-8", OTTO_KEEPER_DIR: dir, OTTO_KEEPER_GEN: gen },
  });
  await until(`${gen} 뜸`, async () => (existsSync(sockPath(dir, gen)) ? ask(sockPath(dir, gen), "hello").then((r) => r.hello.pid === p.pid, () => false) : false), 30_000);
  return p.pid!;
};

let problems = 0;
/** 이 판에서 띄운 세션의 첫 프로세스들 — 어긋나 남은 것은 이 번호로만 끈다 */
const mine = new Set<number>();
const open = async (): Promise<KeeperClient> => {
  const c = new KeeperClient({ dir, name: "stress" });
  for (const ev of ["created", "changed"] as const) c.on(ev, (s) => void (s.pid > 1 && mine.add(s.pid)));
  c.on("problem", (e) => {
    problems++;
    say(`문제: ${String(e)}`);
  });
  return c.start();
};

/** 붙어서 그리는 화면 */
class Mirror {
  screen: Screen | null = null;
  snaps = 0;
  bytes = 0;
  end = "";
  readonly a: Attachment;
  constructor(c: KeeperClient, id: string) {
    this.a = c.attach(id, { cols: 100, rows: 30, view: true, scrollback: 200 }, {
      snapshot: (s) => {
        this.snaps++;
        this.screen?.dispose();
        this.screen = new Screen(s.session.cols, s.session.rows);
        this.screen.write(s.snapshot);
      },
      output: (d) => {
        this.bytes += d.length;
        this.screen!.write(Buffer.from(d));
      },
      end: (w) => (this.end = w),
    });
  }
  close(): void {
    this.a.detach();
    this.screen?.dispose();
  }
}

const pidsOf = (): string[] =>
  execFileSync("/bin/ps", ["-axo", "pid=,command="], { encoding: "utf8", maxBuffer: 1 << 26 })
    .split("\n")
    .filter((l) => l.includes(dir) && !l.includes("/bin/ps"));

try {
  let k1 = await start("s1");
  const [c, c2] = [await open(), await open()];
  const kind = (i: number): string => (i < 8 ? "flood" : i < 12 ? "echo" : "still");
  const make = async (i: number) =>
    (await c.create({ cwd: dir, cols: 100, rows: 30, label: String(i), command: `exec sh ${dir}/${kind(i)}.sh`, resume: `echo ${i} >> ${dir}/resumed; exec sh ${dir}/${kind(i)}.sh` })).session;
  const all = await Promise.all(Array.from({ length: N - 4 }, (_, i) => make(i)));
  await sleep(1500);
  say(`세션 ${all.length}개, 부하 ${os.loadavg()[0]!.toFixed(0)}`);

  const echoed = async (ref: string, tries = 40): Promise<number> => {
    const ts: number[] = [];
    let got: (() => void) | null = null;
    const a = c2.attach(ref, { cols: 100, rows: 30, view: true, scrollback: 0 }, { snapshot: () => got?.(), output: () => got?.() });
    await Promise.race([new Promise<void>((ok) => (got = ok)), sleep(5000)]);
    for (let i = 0; i < tries; i++) {
      const t = P.now();
      await Promise.race([new Promise<void>((ok) => ((got = ok), a.write("x"))), sleep(5000)]);
      ts.push(P.now() - t);
      await sleep(10);
    }
    a.detach();
    return ts.sort((x, y) => x - y)[Math.floor(ts.length * 0.95)]!;
  };

  // 쏟아지는 여덟에 붙였다 떼기를 되풀이한다(끝까지)
  let churn = 0;
  let going = true;
  const mirrors = new Map<string, Mirror>();
  const churner = (async () => {
    while (going) {
      const s = all[churn++ % 8]!;
      mirrors.get(s.id)?.close();
      const m = new Mirror(c, s.id);
      mirrors.set(s.id, m);
      await until("붙음", () => m.snaps > 0 || !going || !c.up(s.id), 20_000);
      await sleep(15);
    }
  })();
  /** 쏟던 것을 멈추고, 이어 그린 화면이 지금 뜬 스냅숏과 같은지 */
  const same = async (when: string): Promise<void> => {
    going = false;
    await churner;
    const floods = all.slice(0, 8);
    for (const s of floods) if (!mirrors.get(s.id)?.snaps) await until("거울", () => (mirrors.get(s.id)?.snaps ?? 0) > 0);
    await sleep(500);
    for (const s of floods) process.kill(c.get(s.id)!.pid, "SIGSTOP");
    await sleep(1200);
    let diff = 0;
    for (const s of floods) {
      const m2 = new Mirror(c2, s.id);
      await until("비교할 화면", () => m2.snaps > 0);
      await sleep(50);
      const m = mirrors.get(s.id)!;
      if (dump(m.screen!, false) !== dump(m2.screen!, false)) diff++;
      m2.close();
    }
    for (const s of floods) process.kill(c.get(s.id)!.pid, "SIGCONT");
    check(diff === 0, `${when}: 이어 그린 화면이 같다(다른 것 ${diff}/8, 붙이기 ${churn}번)`);
  };

  say(`되울림 95% ${(await echoed(all[8]!.id)).toFixed(1)}ms`);
  await sleep(4000);

  // 시계를 뒤로
  process.kill(k1, "SIGUSR2");
  await sleep(300);
  const before = [...mirrors.values()].reduce((n, m) => n + m.bytes, 0);
  const ms = await echoed(all[9]!.id);
  check(ms < 2000, `시계를 한 시간 뒤로 돌린 뒤에도 되울린다(95% ${ms.toFixed(1)}ms)`);
  await sleep(1500);
  check([...mirrors.values()].reduce((n, m) => n + m.bytes, 0) !== before, "시계 뒤에도 쏟아짐이 이어진다");

  // 새 세대
  const was = new Map(all.map((s) => [s.id, s.pid]));
  const k2 = await start("s2");
  await until("s2 가 받음", () => c.keepers.some((k) => k.gen === "s2"));
  const late = await Promise.all([26, 27, 28, 29].map((i) => make(i)));
  check(late.every((s) => JSON.parse(readFileSync(path.join(dir, "sessions", `${s.id}.json`), "utf8")).owner.gen === "s2"), "새 세션은 새 세대가 받는다");
  await sleep(1500);
  check(all.every((s) => c.get(s.id)?.pid === was.get(s.id) && !c.get(s.id)!.exited && alive(s.pid)), "옛 세대의 26개가 그대로 산다");
  await same("새 세대가 뜬 뒤");

  process.kill(k1, "SIGUSR2"); // 시계가 제자리로(한 시간 앞으로 뛴다)

  // 새 세대를 죽인다 → 옛 세대가 이어받는다
  process.kill(k2, "SIGKILL");
  await until("s1 이 다시 받음", () => currentGen(dir) === "s1");
  await until("넷을 이어받음", () => late.every((s) => c.up(s.id) && c.get(s.id)!.restored && c.get(s.id)!.pid !== s.pid));
  const count = () => {
    const n = new Map<string, number>();
    if (existsSync(path.join(dir, "resumed"))) for (const l of readFileSync(path.join(dir, "resumed"), "utf8").trim().split("\n")) n.set(l, (n.get(l) ?? 0) + 1);
    return n;
  };
  await until("넷이 resume", () => count().size === 4);
  const noted = await until("시작 시각을 적음", () => late.every((s) => JSON.parse(readFileSync(path.join(dir, "sessions", `${s.id}.json`), "utf8")).childStart), 60_000);
  say(`시작 시각은 다시 친 뒤 ${noted.toFixed(0)}ms 에 모두 적혔다`);
  await sleep(500);
  check([...count().values()].every((n) => n === 1) && count().size === 4, "kill -9 한 새 세대의 넷만, 한 번씩 되살아났다");
  check(late.every((s) => !alive(s.pid)), "죽은 세대의 앞 프로세스가 남지 않았다");
  check(all.every((s) => c.get(s.id)?.pid === was.get(s.id) && alive(s.pid)), "그동안 옛 세대의 26개는 그대로다");

  // 남은 하나도 죽인다 → 다시 띄우면 서른 모두 한 번씩
  appendFileSync(path.join(dir, "resumed"), "");
  const old = c.list().map((s) => s.pid);
  const starts = new Map(c.list().map((s) => [s.pid, `${s.label} ${JSON.parse(readFileSync(path.join(dir, "sessions", `${s.id}.json`), "utf8")).childStart}`]));
  process.kill(k1, "SIGKILL");
  await sleep(300);
  const t = P.now();
  k1 = await start("s1");
  await until("서른이 되살아남", () => count().size === N && [...count()].every(([i, n]) => n === (Number(i) >= 26 ? 2 : 1)), 60_000);
  say(`서른을 여는 데 ${((P.now() - t) / 1000).toFixed(1)}초`);
  await sleep(1500);
  check(count().size === N && [...count()].every(([i, n]) => n === (Number(i) >= 26 ? 2 : 1)), "kill -9 뒤 서른 모두 한 번씩만 되살아났다");
  const stay = old.filter(alive);
  check(!stay.length, `앞 프로세스가 하나도 남지 않았다${stay.map((p) => ` [${p} ${starts.get(p)}]`).join("")}`);
  check(c.list().length === N && c.list().every((s) => !s.exited && c.up(s.id)), `목록에 ${N}개가 산 채로 있다`);
  check([...mirrors.values()].every((m) => !m.end), "붙어 있던 화면이 끊기지 않고 이어졌다");
  await same("되살린 뒤");
  say(`되울림 95% ${(await echoed(all[10]!.id)).toFixed(1)}ms`);

  for (const m of mirrors.values()) m.close();
  check(problems === 0, `클라이언트가 본 빠짐·겹침 ${problems}`);
  for (const g of generations(dir)) await ask(sockPath(dir, g), "shutdown", { force: true }, 30_000);
  await until("지킴이 끝", () => !alive(k1));
  await sleep(300);
  c.close();
  c2.close();
  const left = pidsOf();
  check(left.length === 0, `남은 프로세스 ${left.length}${left.length ? `: ${left.join(" | ")}` : ""}`);
  const log = readFileSync(logFile(dir), "utf8");
  const odd = log.split("\n").filter((l) => /예외|못/.test(l));
  check(odd.length === 0, `지킴이 로그의 이상한 줄 ${odd.length}${odd.length ? `: ${odd[0]}` : ""}`);
} finally {
  for (const g of generations(dir)) await ask(sockPath(dir, g), "shutdown", { force: true }, 30_000).catch(() => {});
  const ours = new Set(pidsOf().map((l) => Number(l.trim().split(/\s+/)[0])));
  for (const p of mine) if (ours.has(p)) process.kill(p, "SIGKILL");
  if (bad.length) say(`폴더를 남긴다: ${dir}`);
  else rmSync(dir, { recursive: true, force: true });
}
say(bad.length ? `어긋남 ${bad.length}: ${bad.join(" / ")}` : "모두 좋음");
process.exit(bad.length ? 1 : 0);
