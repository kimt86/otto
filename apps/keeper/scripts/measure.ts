// 지킴이 재기: node apps/keeper/scripts/measure.ts — 임시 폴더에서 띄우고 끝나면 치운다.
// 메모리·쉬는 CPU·되울림·붙는 시간·쏟아질 때의 되울림.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance as P } from "node:perf_hooks";
import { KeeperClient } from "../src/client.ts";
import { ask, ensureKeeper } from "../src/ensure.ts";
import { sockPath } from "../src/paths.ts";
import { Pty } from "../src/pty.ts";

const N = Number(process.argv[2] ?? 30);
const dir = mkdtempSync(path.join(os.tmpdir(), "km-"));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const say = (k: string, v: string) => console.log(`${k.padEnd(34)} ${v}`);
const env = { PATH: process.env.PATH, HOME: dir, SHELL: "/bin/sh", LANG: "ko_KR.UTF-8", OTTO_KEEPER_DIR: dir, OTTO_KEEPER_GEN: "m1" };
const r = await ensureKeeper({ dir, env });
if (!("hello" in r)) throw new Error(JSON.stringify(r));
const pid = r.hello.pid;
const mem = () => `${Math.round(Number(/phys_footprint: (\d+)/.exec(execFileSync("/usr/bin/footprint", ["-f", "bytes", "-p", String(pid)], { encoding: "utf8" }))?.[1] ?? 0) / 1048576) || "?"}MB (rss ${Math.round(Number(execFileSync("/bin/ps", ["-o", "rss=", "-p", String(pid)], { encoding: "utf8" })) / 1024)}MB)`;
const cpu = () => {
  const t = execFileSync("/bin/ps", ["-o", "time=", "-p", String(pid)], { encoding: "utf8" }).trim().split(":").map(Number);
  return t.reduce((a, b) => a * 60 + b, 0);
};
const stat = (a: number[]) => {
  a.sort((x, y) => x - y);
  return `중앙값 ${a[a.length >> 1]!.toFixed(2)}ms · 95% ${a[Math.floor(a.length * 0.95)]!.toFixed(2)}ms · 최대 ${a.at(-1)!.toFixed(2)}ms`;
};
try {
  const c = await new KeeperClient({ dir }).start();
  say("부하(1분 평균)·코어", `${os.loadavg()[0]!.toFixed(1)} · ${os.cpus().length}`);
  say("메모리: 세션 0", mem());
  const make = (argv: string[]) => c.create({ cwd: dir, cols: 120, rows: 40, argv }).then((x) => x.session);
  const all = await Promise.all(Array.from({ length: N - 1 }, () => make(["/bin/sh"])));
  const echo = await make(["/bin/sh", "-c", "stty raw -echo; exec cat"]);
  await sleep(3000);
  say(`메모리: 세션 ${N}(빈 셸)`, mem());
  const idle = async (label: string) => {
    const [t, a] = [P.now(), cpu()];
    await sleep(20_000);
    say(label, `${(((cpu() - a) / ((P.now() - t) / 1000)) * 100).toFixed(2)}% (20초 동안 ${(cpu() - a).toFixed(2)}초)`);
  };
  await idle("쉬는 CPU");
  let got: (() => void) | null = null;
  const a = c.attach(echo.id, { cols: 120, rows: 40 }, { snapshot: () => got?.(), output: () => got?.() });
  await new Promise<void>((ok) => (got = ok));
  const rtt = async (n: number) => {
    const ts: number[] = [];
    for (let i = 0; i < n; i++) {
      const t = P.now();
      await new Promise<void>((ok) => {
        got = ok;
        a.write("a");
      });
      ts.push(P.now() - t);
      await sleep(12);
    }
    return stat(ts);
  };
  await rtt(30);
  // 같은 때의 기계 형편을 가리려고 지킴이 없이 pty 에 바로 치는 것도 잰다
  const direct = new Pty("/bin/sh", ["-c", "stty raw -echo; exec cat"], { cwd: dir, env: { PATH: "/usr/bin:/bin" }, cols: 80, rows: 24 });
  let back: (() => void) | null = null;
  direct.onData(() => back?.());
  await sleep(500);
  const ds: number[] = [];
  for (let i = 0; i < 500; i++) {
    const t = P.now();
    await new Promise<void>((ok) => {
      back = ok;
      direct.write(Buffer.from("a"));
    });
    ds.push(P.now() - t);
    await sleep(12);
  }
  process.kill(direct.pid, "SIGKILL");
  say("되울림(지킴이 없이 pty 에 바로)", stat(ds));
  say("되울림(지킴이 거쳐)", await rtt(500));
  const flood = await make(["/bin/sh", "-c", "yes '쏟아지는 줄 0123456789 abcdefghij'"]);
  say("되울림(다른 세션이 쏟아질 때)", await rtt(300));
  await c.kill(flood.id);
  await Promise.all(all.map((s) => c.text(s.id, "seq 1 6000 | awk '{printf \"%s \\033[3%dm한글 줄 abcdefghijklmnopqrstuvwxyz 0123456789\\033[0m\\n\", $1, $1%8}'", { enter: true })));
  await sleep(6000);
  say(`메모리: 세션 ${N}(지난 줄 5,000 참)`, mem());
  await idle("쉬는 CPU(지난 줄 참)");
  const ts: number[] = [];
  let bytes = 0;
  for (const s of all) {
    const t = P.now();
    await new Promise<void>((ok) => {
      const x = c.attach(s.id, { cols: 120, rows: 40 }, { snapshot: (v) => ((bytes = v.snapshot.length), x0(), ok()), output: () => {} });
      const x0 = () => setImmediate(() => x.detach());
    });
    ts.push(P.now() - t);
  }
  say(`붙는 시간(5,000줄, ${Math.round(bytes / 1024)}KB)`, stat(ts));
  c.close();
} finally {
  await ask(sockPath(dir, "m1"), "shutdown", { force: true }, 20_000).catch((e) => console.error(e));
  await sleep(300);
  rmSync(dir, { recursive: true, force: true });
}
