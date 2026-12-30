// 시험용 sshd — 임시 폴더의 설정·호스트 키·열쇠만 쓰고 127.0.0.1 의 높은 포트에서 루트 없이 돈다. 이 맥의 sshd 와 ~/.ssh 는 건드리지 않는다.
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

export const hasSshd = existsSync("/usr/sbin/sshd") && existsSync("/usr/bin/ssh-keygen");
const PORTS = Array.from({ length: 10 }, (_, i) => 28870 + i);
const used = new Set<number>();

/** back: 뒤에서부터. 함께 도는 다른 시험 파일은 앞에서부터 쓴다 — 아직 열지 않은 포트를 서로 집지 않게 */
export async function freePort(back = false): Promise<number> {
  for (const p of back ? PORTS.toReversed() : PORTS) {
    if (used.has(p)) continue;
    const ok = await new Promise<boolean>((r) => {
      const s = net.createServer();
      s.once("error", () => r(false));
      s.listen(p, "127.0.0.1", () => s.close(() => r(true)));
    });
    if (!ok) continue;
    used.add(p);
    return p;
  }
  throw new Error("시험 포트 28870~28879 가 모두 쓰이는 중");
}
export const releasePort = (p: number) => void used.delete(p);

export class SshLab {
  readonly dir = realpathSync(mkdtempSync(path.join(tmpdir(), "otto-sshd-")));
  private readonly procs = new Map<number, ChildProcess>();

  constructor() {
    chmodSync(this.dir, 0o700);
    this.key("user");
    copyFileSync(this.p("user.pub"), this.p("auth"));
  }
  p(n: string): string {
    return path.join(this.dir, n);
  }
  key(name: string, pass = ""): string {
    execFileSync("/usr/bin/ssh-keygen", ["-q", "-t", "ed25519", "-N", pass, "-C", "test", "-f", this.p(name)]);
    return this.p(name);
  }
  allow(name: string): void {
    writeFileSync(this.p("auth"), readFileSync(this.p("auth"), "utf8") + readFileSync(this.p(`${name}.pub`), "utf8"));
  }
  /** 호스트 키 이름 → 그 키로 도는 sshd */
  async start(port: number, hostKey = `host${port}`, more = ""): Promise<void> {
    if (!existsSync(this.p(hostKey))) this.key(hostKey);
    const conf = this.p(`sshd-${port}.conf`);
    writeFileSync(
      conf,
      `Port ${port}\nListenAddress 127.0.0.1\nHostKey ${this.p(hostKey)}\nAuthorizedKeysFile ${this.p("auth")}\nPasswordAuthentication no\nKbdInteractiveAuthentication no\nUsePAM no\nStrictModes no\nPidFile none\nPerSourcePenalties no\n${more}\n`,
    );
    const c = spawn("/usr/sbin/sshd", ["-D", "-e", "-f", conf], { stdio: ["ignore", "ignore", "pipe"] });
    this.procs.set(port, c);
    await new Promise<void>((resolve, reject) => {
      let text = "";
      c.stderr!.on("data", (d) => {
        text += d;
        if (/Server listening/.test(text)) resolve();
      });
      c.once("exit", () => reject(new Error(text)));
    });
  }
  /** 듣는 sshd 를 끈다. 이미 이어진 연결은 자식이 맡고 있어 남는다 */
  async stop(port: number): Promise<void> {
    const c = this.procs.get(port);
    this.procs.delete(port);
    if (!c || c.exitCode !== null) return;
    await new Promise((r) => {
      c.once("exit", r);
      c.kill("SIGTERM");
    });
  }
  async close(): Promise<void> {
    for (const p of [...this.procs.keys()]) await this.stop(p);
    rmSync(this.dir, { recursive: true, force: true });
  }
}
export async function until(f: () => boolean | Promise<boolean>, ms = 15_000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await f())) {
    if (Date.now() > end) throw new Error("기다리던 일이 일어나지 않음");
    await new Promise((r) => setTimeout(r, 40));
  }
}
