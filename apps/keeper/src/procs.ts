// 프로세스 보기(ps)와 딸린 것까지 끝내기.
import { execFile, execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { mono, sleep } from "./time.ts";

export interface Proc {
  pid: number;
  ppid: number;
  pgid: number;
  /** 그 터미널에서 앞에 나와 있는 묶음 */
  tpgid: number;
  /** 터미널(장치 번호나 이름). 없으면 ?? 나 ? */
  tty: string;
  zombie: boolean;
  /** 시작 시각 — pid 가 다시 쓰였는지 가린다 */
  start: string;
  name: string;
}

// 맥의 ps 는 터미널 이름(tty)을 찾느라 프로세스마다 /dev 를 뒤져 1초가 넘게 걸린다(바쁘면 5초도 넘는다). 장치 번호(tdev)는 0.1초다
const PS = ["-axo", `pid=,ppid=,pgid=,tpgid=,${process.platform === "darwin" ? "tdev" : "tty"}=,stat=,lstart=,comm=`];
const ENV = { PATH: "/usr/bin:/bin", LC_ALL: "C" };
const LINE = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(-?\d+)\s+(\S+)\s+(\S+)\s+(\w{3}\s+\w{3}\s+\d+\s+[\d:]+\s+\d{4})\s+(.*)$/;

export function parsePs(out: string): Proc[] {
  const rows: Proc[] = [];
  for (const l of out.split("\n")) {
    const m = LINE.exec(l);
    if (!m) continue;
    rows.push({ pid: +m[1]!, ppid: +m[2]!, pgid: +m[3]!, tpgid: +m[4]!, tty: m[5]!, zombie: m[6]!.startsWith("Z"), start: m[7]!.replace(/\s+/g, " "), name: path.basename(m[8]!.trim()).replace(/^-/, "") });
  }
  return rows;
}

const PS_MS = 5000;
const SHARE_MS = 200;
const runPs = (): Promise<Proc[]> =>
  new Promise((resolve, reject) =>
    execFile("/bin/ps", PS, { env: ENV, maxBuffer: 32 * 1024 * 1024, encoding: "utf8", timeout: PS_MS, killSignal: "SIGKILL" }, (e, out) => (e ? reject(e) : resolve(parsePs(out)))),
  );

let running: Promise<Proc[]> | null = null;
let next: Promise<Proc[]> | null = null;
let last: { p: Promise<Proc[]>; until: number } | null = null;

function begin(): Promise<Proc[]> {
  const p = runPs();
  running = p;
  p.then(
    () => (last = { p, until: mono() + SHARE_MS }),
    () => {},
  ).finally(() => {
    if (running === p) running = null;
  });
  return p;
}

/**
 * 프로세스 표. ps 는 한 번에 하나만 돈다 — 세션 수십 개가 저마다 돌리면 하나가 몇 초씩 걸려 시간 제한에 걸린다.
 * 도는 것과 막 끝난 것(200ms)을 함께 쓴다. fresh: 지금부터 읽은 것이어야 한다(막 띄운 것·끝낸 것을 볼 때) → 다음 하나를 함께 기다린다
 */
export function listProcs(fresh = false): Promise<Proc[]> {
  if (!fresh) {
    if (running) return running;
    if (last && mono() < last.until) return last.p;
  }
  if (!running) return begin();
  const again = (): Promise<Proc[]> => {
    next = null;
    return begin();
  };
  next ??= running.then(again, again);
  return next;
}

let asked: { pids: Set<number>; p: Promise<Map<number, string>> } | null = null;
const readStarts = (pids: ReadonlySet<number>): Promise<Map<number, string>> =>
  new Promise((ok) =>
    execFile("/bin/ps", ["-o", "pid=,lstart=", "-p", [...pids].join(",")], { env: ENV, encoding: "utf8", timeout: PS_MS, killSignal: "SIGKILL" }, (_e, out) => {
      const m = new Map<number, string>();
      for (const l of String(out).split("\n")) {
        const x = /^\s*(\d+)\s+(\S.*?)\s*$/.exec(l);
        if (x) m.set(Number(x[1]), x[2]!.replace(/\s+/g, " "));
      }
      ok(m);
    }),
  );
/**
 * 막 띄운 프로세스의 시작 시각. 표 전체를 읽으면 바쁜 기계에서 몇 초가 걸리고, 그 사이 지킴이가 죽으면 무엇을 치울지 모르게 된다
 * → 그 번호만, 잠깐 사이에 부탁한 것을 모아 읽는다
 */
export async function startOf(pid: number): Promise<string | null> {
  if (!asked) {
    const pids = new Set<number>();
    asked = {
      pids,
      p: sleep(5).then(() => {
        asked = null;
        return readStarts(pids);
      }),
    };
  }
  asked.pids.add(pid);
  return (await asked.p).get(pid) ?? null;
}

/** root 와 그 자손, 그리고 같은 터미널에 있는 것(부모를 잃은 것). 스스로 터미널을 떠난 데몬은 들지 않는다 */
export function tree(all: readonly Proc[], root: number): Proc[] {
  const top = all.find((p) => p.pid === root);
  const kids = new Map<number, Proc[]>();
  for (const p of all) kids.set(p.ppid, [...(kids.get(p.ppid) ?? []), p]);
  const got = new Map<number, Proc>();
  const queue = top ? [top] : [...(kids.get(root) ?? [])];
  if (top && /\d/.test(top.tty)) queue.push(...all.filter((p) => p.tty === top.tty));
  while (queue.length) {
    const p = queue.pop()!;
    if (got.has(p.pid) || p.zombie || p.pid === process.pid || p.pid <= 1) continue;
    got.set(p.pid, p);
    queue.push(...(kids.get(p.pid) ?? []));
  }
  return [...got.values()];
}

/** 신호 보내기. 이미 없으면 false */
export function signal(pid: number, sig: NodeJS.Signals | 0): boolean {
  try {
    process.kill(pid, sig);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** 딸린 것까지 닫기: HUP → graceMs 안에 안 끝난 것은 KILL. 그사이 새로 생긴 자식도 본다 */
export async function closeTree(root: number, graceMs = 3000): Promise<{ killed: number; forced: number }> {
  const seen = new Map<number, Proc>();
  const same = (now: readonly Proc[]) => now.filter((p) => !p.zombie && seen.get(p.pid)?.start === p.start);
  const all = await listProcs(true).catch(() => null);
  if (!all) return closeGroup(root, graceMs);
  const first = tree(all, root);
  for (const p of first) {
    seen.set(p.pid, p);
    signal(p.pid, "SIGHUP");
    signal(p.pid, "SIGCONT"); // 멈춰 둔(Ctrl-Z) 것은 깨워야 HUP 를 받는다
  }
  const until = mono() + graceMs;
  let left = first.map((p) => p.pid);
  while (left.length && mono() < until) {
    await sleep(40);
    left = left.filter((pid) => signal(pid, 0));
  }
  const now = await listProcs(true).catch(() => first.filter((p) => left.includes(p.pid)));
  const rest = new Map(same(now).map((p) => [p.pid, p]));
  for (const p of [...rest.values()]) for (const k of tree(now, p.pid)) rest.set(k.pid, k);
  for (const pid of rest.keys()) signal(pid, "SIGKILL");
  // KILL 은 보낸 때가 아니라 조금 뒤에 듣는다(바쁜 기계에서는 수십 ms). 「닫았다」는 답은 정말 없어진 뒤에 한다
  const gone = mono() + 2000;
  for (let wait = [...rest.keys()]; wait.length && mono() < gone; ) {
    await sleep(20);
    wait = wait.filter((pid) => signal(pid, 0));
  }
  return { killed: first.length, forced: rest.size };
}

/** ps 를 못 읽을 때(기계가 몹시 바쁨): 세션 첫 프로세스와 그 묶음만이라도 끝낸다 */
async function closeGroup(root: number, graceMs: number): Promise<{ killed: number; forced: number }> {
  for (const pid of [root, -root]) for (const s of ["SIGHUP", "SIGCONT"] as const) signal(pid, s);
  const until = mono() + graceMs;
  while (mono() < until && (signal(root, 0) || signal(-root, 0))) await sleep(40);
  const forced = [root, -root].filter((pid) => signal(pid, "SIGKILL")).length;
  return { killed: 1, forced };
}

/** 부팅 표지. 읽지 못하면 던진다 — 아무 값이나 적으면 다음에 「다른 부팅」으로 보인다. 맥의 kern.boottime 은 시계를 맞출 때 몇 초씩 움직여 같은 부팅을 다른 부팅으로 볼 수 있다 → 부팅마다 새로 뽑는 kern.bootsessionuuid 를 쓴다 */
export function bootId(): string {
  const linux = "/proc/sys/kernel/random/boot_id";
  if (existsSync(linux)) return readFileSync(linux, "utf8").trim();
  const v = execFileSync("/usr/sbin/sysctl", ["-n", "kern.bootsessionuuid"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000 }).trim();
  if (!v) throw new Error("cannot read kern.bootsessionuuid");
  return v;
}
