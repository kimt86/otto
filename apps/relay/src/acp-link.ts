// ACP 에이전트의 stdio 로 가는 길(O-120): 떼어 띄운 acp-hold.ts 의 소켓. relay 가 끝나도 에이전트는 남는다.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { HOLD_V, lines, type FromHold, type HoldEntry, type ToHold } from "./acp-hold.ts";

export interface AcpLink {
  readonly pid: number | undefined;
  write(line: string): void;
  /** 에이전트를 끝낸다 */
  kill(): void;
  /** 에이전트는 두고 손만 뗀다. 자식이면 끝낸다 */
  detach(): void;
  on(h: { line(l: string): void; exit(reason: string): void }): void;
}

/** 자식 프로세스로(시험 — 가짜 에이전트) */
export type AcpSpawn = (bin: string, args: readonly string[], cwd: string) => ChildProcessWithoutNullStreams;

export function childLink(p: ChildProcessWithoutNullStreams): AcpLink {
  const err: string[] = [];
  let dead = false;
  const kill = () => {
    if (dead) return;
    p.stdin.end();
    p.kill("SIGTERM");
    setTimeout(() => !dead && p.kill("SIGKILL"), 2000).unref();
  };
  p.stderr.setEncoding("utf8");
  p.stderr.on("data", lines((l) => void err.splice(0, err.length, l.slice(0, 300))));
  p.stdin.on("error", () => {});
  return {
    pid: p.pid,
    write: (l) => void p.stdin.write(`${l}\n`),
    kill,
    detach: kill,
    on: (h) => {
      const exit = (r: string) => {
        dead = true;
        h.exit(r);
      };
      p.stdout.setEncoding("utf8");
      p.stdout.on("data", lines((l) => h.line(l)));
      p.on("error", (e) => exit(`spawn: ${e.message}`));
      p.on("exit", (code, sig) => exit(`exit ${code ?? sig ?? "?"}${err.length ? ` — ${err[0]}` : ""}`));
    },
  };
}

const CONNECT_MS = 10_000;
const HELLO_MS = 5_000;

/** 앞 relay 가 두고 간 것에 붙은 결과 */
export interface HoldPast {
  link: AcpLink;
  entries: HoldEntry[];
  /** 앞이 버려져 처음부터 그릴 수 없다 */
  over: boolean;
}

/**
 * 지금 부를 node. process.execPath 는 링크를 푼 자리(brew 의 Cellar/node/<판>)라 relay 가 도는 사이 brew upgrade 하면 사라진다.
 * 그때는 relay 를 띄운 자리(argv0 — 실행 글에 적힌 /opt/homebrew/bin/node 같은 것)로 부른다.
 */
export const nodeBin = (p: Pick<NodeJS.Process, "execPath" | "argv0"> = process): string => (existsSync(p.execPath) ? p.execPath : p.argv0);

export class AcpHolds {
  private readonly dir: string;
  constructor(relayDir: string) {
    this.dir = path.join(relayDir, "acp");
  }

  private sock(key: string): string {
    return path.join(this.dir, `${key}.sock`);
  }

  /** 남아 있는 것들의 열쇠 */
  keys(): string[] {
    try {
      return readdirSync(this.dir).flatMap((f) => /^([0-9a-f]{12})\.sock$/.exec(f)?.[1] ?? []);
    } catch {
      return [];
    }
  }

  /** 새로 띄운다. 붙기 전에 쓴 줄은 모아 두었다 보낸다 */
  open(bin: string, args: readonly string[], cwd: string): { key: string; link: AcpLink } {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const key = randomBytes(6).toString("hex");
    const child = spawn(nodeBin(), ["--disable-warning=ExperimentalWarning", path.join(import.meta.dirname, "acp-hold.ts"), this.sock(key), cwd, bin, ...args], { cwd: "/", detached: true, stdio: "ignore", env: process.env });
    child.unref();
    const link = new HoldLink(this.sock(key), child.pid);
    let gone = false;
    child.on("error", () => (gone = true));
    child.on("exit", () => (gone = true));
    const until = Date.now() + CONNECT_MS;
    const tryOnce = (): void => {
      link.connect().then(
        ({ entries }) => entries.forEach((e) => link.feed(e)),
        () => {
          if (gone || Date.now() > until) link.lost("hold: cannot start");
          else setTimeout(tryOnce, 50);
        },
      );
    };
    setTimeout(tryOnce, 50);
    return { key, link };
  }

  /** 앞 relay 가 두고 간 것에 붙는다. 없거나 죽었으면 null */
  async attach(key: string): Promise<HoldPast | null> {
    const link = new HoldLink(this.sock(key), undefined);
    try {
      const past = await link.connect();
      return { link, ...past };
    } catch (e) {
      // 아무도 듣지 않는 소켓은 치운다. 듣는데 답이 없는 것은 그대로 둔다
      if (["ECONNREFUSED", "ENOENT"].includes((e as NodeJS.ErrnoException).code ?? "")) rmSync(this.sock(key), { force: true });
      return null;
    }
  }
}

class HoldLink implements AcpLink {
  readonly pid: number | undefined;
  private readonly file: string;
  private s: net.Socket | null = null;
  private h: { line(l: string): void; exit(reason: string): void } | null = null;
  private readonly early: (() => void)[] = [];
  private queue: ToHold[] = [];
  private done = false;

  constructor(file: string, pid: number | undefined) {
    this.file = file;
    this.pid = pid;
  }

  on(h: { line(l: string): void; exit(reason: string): void }): void {
    this.h = h;
    for (const f of this.early.splice(0)) f();
  }

  connect(): Promise<{ entries: HoldEntry[]; over: boolean }> {
    return new Promise((resolve, reject) => {
      const s = net.connect(this.file);
      const entries: HoldEntry[] = [];
      let over = false;
      let live = false;
      let hello = false;
      const timer = setTimeout(() => s.destroy(new Error("hold: no hello")), HELLO_MS);
      s.setEncoding("utf8");
      s.on("error", (e) => {
        clearTimeout(timer);
        reject(e);
      });
      s.on("close", () => {
        clearTimeout(timer);
        reject(new Error("hold: closed"));
        if (live) this.lost("hold: closed");
      });
      s.on("data", lines((l) => {
        const m = JSON.parse(l) as FromHold;
        clearTimeout(timer);
        if (m.k === "hello") {
          if (m.v !== HOLD_V) return void s.destroy(new Error(`hold: v${m.v}`));
          hello = true;
          over = m.over;
        } else if (m.k === "live" && hello) {
          live = true;
          this.s = s;
          for (const q of this.queue.splice(0)) this.push(q);
          resolve({ entries, over });
        } else if (m.k === "j") {
          if (!live) entries.push(m);
          else this.feed(m);
        }
      }));
    });
  }

  /** 에이전트에서 온 것. 받을 쪽이 아직 없으면 모아 둔다 */
  feed(e: HoldEntry): void {
    if (!this.h) return void this.early.push(() => this.feed(e));
    if (e.d === "o") this.h.line(e.l);
    else if (e.d === "x") {
      this.push({ k: "end" });
      this.finish(e.l);
    }
  }

  private push(m: ToHold): void {
    if (this.s) this.s.write(`${JSON.stringify(m)}\n`);
    else this.queue.push(m);
  }

  private finish(reason: string): void {
    if (this.done) return;
    this.done = true;
    this.h?.exit(reason);
  }

  lost(reason: string): void {
    this.finish(reason);
  }

  write(l: string): void {
    this.push({ k: "w", l });
  }

  kill(): void {
    this.push({ k: "end" });
  }

  detach(): void {
    this.done = true;
    this.s?.destroy();
  }
}
