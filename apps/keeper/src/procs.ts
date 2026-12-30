// 프로세스 보기(ps)와 딸린 것까지 끝내기.
import { execFile, execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export interface Proc {
  pid: number;
  ppid: number;
  pgid: number;
  /** 그 터미널에서 앞에 나와 있는 묶음 */
  tpgid: number;
  tty: string;
  zombie: boolean;
  /** 시작 시각 — pid 가 다시 쓰였는지 가린다 */
  start: string;
  name: string;
}

const PS = ["-axo", "pid=,ppid=,pgid=,tpgid=,tty=,stat=,lstart=,comm="];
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

export const listProcs = (): Promise<Proc[]> =>
  new Promise((resolve, reject) => execFile("/bin/ps", PS, { env: ENV, maxBuffer: 32 * 1024 * 1024, encoding: "utf8" }, (e, out) => (e && !out ? reject(e) : resolve(parsePs(out)))));

/** 기다리며 읽기 — 뜰 때 되살리기에서만 쓴다 */
export const listProcsSync = (): Proc[] => parsePs(execFileSync("/bin/ps", PS, { env: ENV, maxBuffer: 32 * 1024 * 1024, encoding: "utf8" }));

/** root 와 그 자손, 그리고 같은 터미널에 있는 것(부모를 잃은 것). 스스로 터미널을 떠난 데몬은 들지 않는다 */
export function tree(all: readonly Proc[], root: number): Proc[] {
  const top = all.find((p) => p.pid === root);
  const kids = new Map<number, Proc[]>();
  for (const p of all) kids.set(p.ppid, [...(kids.get(p.ppid) ?? []), p]);
  const got = new Map<number, Proc>();
  const queue = top ? [top] : [...(kids.get(root) ?? [])];
  if (top && /^(ttys|pts)/.test(top.tty)) queue.push(...all.filter((p) => p.tty === top.tty));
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

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** 딸린 것까지 닫기: HUP → graceMs 안에 안 끝난 것은 KILL. 그사이 새로 생긴 자식도 본다 */
export async function closeTree(root: number, graceMs = 3000): Promise<{ killed: number; forced: number }> {
  const seen = new Map<number, Proc>();
  const same = (now: readonly Proc[]) => now.filter((p) => !p.zombie && seen.get(p.pid)?.start === p.start);
  const first = tree(await listProcs(), root);
  for (const p of first) {
    seen.set(p.pid, p);
    signal(p.pid, "SIGHUP");
    signal(p.pid, "SIGCONT"); // 멈춰 둔(Ctrl-Z) 것은 깨워야 HUP 를 받는다
  }
  const until = Date.now() + graceMs;
  let left = first.map((p) => p.pid);
  while (left.length && Date.now() < until) {
    await sleep(40);
    left = left.filter((pid) => signal(pid, 0));
  }
  const now = await listProcs();
  const rest = new Map(same(now).map((p) => [p.pid, p]));
  for (const p of [...rest.values()]) for (const k of tree(now, p.pid)) rest.set(k.pid, k);
  for (const pid of rest.keys()) signal(pid, "SIGKILL");
  // KILL 은 보낸 때가 아니라 조금 뒤에 듣는다(바쁜 기계에서는 수십 ms). 「닫았다」는 답은 정말 없어진 뒤에 한다
  const gone = Date.now() + 2000;
  for (let wait = [...rest.keys()]; wait.length && Date.now() < gone; ) {
    await sleep(20);
    wait = wait.filter((pid) => signal(pid, 0));
  }
  return { killed: first.length, forced: rest.size };
}

/** 부팅 표지. 맥의 kern.boottime 은 시계를 맞출 때 몇 초씩 움직여 같은 부팅을 다른 부팅으로 볼 수 있다 → 부팅마다 새로 뽑는 kern.bootsessionuuid 를 쓴다 */
export function bootId(): string {
  const linux = "/proc/sys/kernel/random/boot_id";
  if (existsSync(linux)) return readFileSync(linux, "utf8").trim();
  for (const key of ["kern.bootsessionuuid", "kern.boottime"]) {
    try {
      const v = execFileSync("/usr/sbin/sysctl", ["-n", key], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
      if (v) return v;
    } catch {
      // 다음 것으로
    }
  }
  return "unknown";
}
