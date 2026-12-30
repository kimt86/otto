// 기기 연결 붙들기 — 기기마다 ssh 하나. 그 기기의 127.0.0.1:<port> 를 core 의 hub(relay 리스너)로 잇는다(-R).
//
// -N 대신 고정된 원격 명령을 돌리고 표준 입력을 쥐고 있다:
//  - 명령이 「otto-ready」를 내면 -R 이 선 것이다(ExitOnForwardFailure 라 못 서면 그 전에 끝난다).
//  - core 가 죽으면(SIGKILL 이어도) 표준 입력이 닫히고, 원격 cat 과 ssh 가 차례로 끝난다. 고아 ssh 가 남지 않는다.
//  - 그 기기의 sshd 가 GatewayPorts yes 면 127.0.0.1 로 청해도 바깥에 열린다. 명령이 루프백에만 열렸는지 보고, 아니거나 볼 수 없으면 바로 끊고 막힘으로 둔다.
// 끊기면 간격을 늘려 다시 붙는다. 지문 문제는 사용자가 확인할 때까지 다시 붙지 않는다. 열쇠 문제는 막힘으로 두고 10분에 한 번만 두드린다
// (부팅 직후 ssh-agent 가 비어 있던 것처럼 밖에서 풀리는 일이 있다).
import { spawn, type ChildProcess } from "node:child_process";
import type { MachineFail, MachineReason, MachineState } from "@otto/shared/machines";
import { classify } from "./fail.ts";
import type { Machine } from "./model.ts";
import { sshArgs, sshEnv, SSH_BIN, type SshFiles } from "./ssh.ts";

export interface TunnelStatus {
  state: Extract<MachineState, "connected" | "connecting" | "away" | "blocked">;
  fail: MachineFail | null;
}
export interface TunnelTarget {
  machine: Machine;
  chain: Machine[];
  /** 그 기기 쪽 포트 */
  port: number;
}
export interface TunnelOptions {
  files: SshFiles;
  hubPort: number;
  onChange: (id: string, s: TunnelStatus) => void;
  bin?: string;
  /** 다시 붙는 간격(ms). 끝 값에서 머문다 */
  backoff?: readonly number[];
  /** 이만큼 이어졌으면 간격을 처음부터 */
  steadyMs?: number;
  /** 열쇠 문제로 막혔을 때 다시 두드리는 간격 */
  slowMs?: number;
  /** 준비 글이 이만큼 안 오면 끊고 다시 */
  readyMs?: number;
  log?: (m: string) => void;
}

const BACKOFF = [1_000, 2_000, 4_000, 8_000, 15_000, 30_000, 60_000];
/** 사용자가 확인하기 전에는 붙지 않는 것 */
const STOP: readonly MachineReason[] = ["hostkey_unknown", "hostkey_changed", "gateway_ports", "loopback_unknown"];
/** 막힘으로 두고 아주 드물게만 두드리는 것 */
const SLOW: readonly MachineReason[] = ["auth_denied", "key_missing", "key_locked", "key_perms"];
const SLOW_MS = 600_000;
const FORWARD_TRIES = 5;
const MAX_ERR = 32 * 1024;

/**
 * 원격에서 돌 한 줄: 방금 연 포트가 루프백에만 열렸는지 보고 otto-ready · otto-open(바깥에도 열림) · otto-unseen(볼 길이 없음)을 낸다.
 * 끼우는 것은 정수 하나뿐이고, 작은따옴표 안에 따옴표·역슬래시가 없어 어느 로그인 셸(zsh·bash·fish)에서도 같게 읽힌다.
 * 리눅스는 /proc 의 표(주소가 16진수)를 읽는다. 맥은 netstat 이 TCP 를 보여 주지 않고(27.3 에서 확인) lsof 는 남의 프로세스를 감추므로,
 * 그 기기 자신의 바깥 주소로 그 포트에 붙어 본다. 붙으면 바깥에 열린 것이다.
 */
export const readyCommand = (port: number, proc = "/proc/net"): string => {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("포트가 올바르지 않음"); // i18n-ignore — 내부 불변식
  const hex = port.toString(16).toUpperCase().padStart(4, "0");
  const script = [
    `if [ -r ${proc}/tcp ]; then`,
    `L=$(cat ${proc}/tcp ${proc}/tcp6 2>/dev/null | grep -iE ":${hex} [0-9A-F]+:0000 0A ");`,
    `O=$(echo "$L" | grep -ivE " (0100007F|00000000000000000000000001000000|0000000000000000FFFF00000100007F):${hex} ");`,
    `else L=; O=; if command -v nc >/dev/null && command -v ifconfig >/dev/null; then`,
    `nc -z -G 2 -w 2 127.0.0.1 ${port} >/dev/null 2>&1 && L=y;`,
    `for a in $(ifconfig | grep -E "inet6? " | grep -vE "inet6? (127[.]|::1 |fe80:)" | sed -E "s/.*inet6? //;s/ .*//"); do`,
    `nc -z -G 2 -w 2 $a ${port} >/dev/null 2>&1 && O=$a; done; fi; fi;`,
    `if [ -z "$L" ]; then echo otto-unseen; elif [ -n "$O" ]; then echo otto-open; else echo otto-ready; fi; exec cat >/dev/null`,
  ].join(" ");
  return `sh -c '${script}'`;
};

export const tunnelArgs = (t: TunnelTarget, f: SshFiles, hubPort: number): string[] =>
  sshArgs(t.machine, "batch", f, ["-T", "-R", `127.0.0.1:${t.port}:127.0.0.1:${hubPort}`], [readyCommand(t.port)]);

class Tunnel {
  status: TunnelStatus = { state: "connecting", fail: null };
  /** 붙은 뒤로 달라졌는지 견주는 글 */
  readonly key: string;
  private readonly t: TunnelTarget;
  private readonly o: TunnelOptions;
  private child: ChildProcess | null = null;
  private timer: NodeJS.Timeout | null = null;
  private tries = 0;
  private forwardFails = 0;
  private stopped = false;

  constructor(t: TunnelTarget, o: TunnelOptions) {
    this.t = t;
    this.o = o;
    this.key = tunnelKey(t);
    this.open();
  }

  private set(state: TunnelStatus["state"], fail: MachineFail | null = null): void {
    const was = JSON.stringify(this.status);
    this.status = { state, fail };
    if (!this.stopped && JSON.stringify(this.status) !== was) this.o.onChange(this.t.machine.id, this.status);
  }

  private open(): void {
    if (this.stopped) return;
    let err = "";
    let out = "";
    let since = 0;
    let forced: MachineReason | null = null;
    let over = false;
    const p = spawn(this.o.bin ?? SSH_BIN, tunnelArgs(this.t, this.o.files, this.o.hubPort), { stdio: ["pipe", "pipe", "pipe"], env: sshEnv() });
    this.child = p;
    const ready = setTimeout(() => {
      forced = "timeout";
      p.kill("SIGKILL");
    }, this.o.readyMs ?? 40_000);
    p.stdin!.on("error", () => {
      // close 가 뒤따른다
    });
    p.stderr!.setEncoding("utf8").on("data", (d: string) => {
      err = (err + d).slice(-MAX_ERR);
    });
    p.stdout!.setEncoding("utf8").on("data", (d: string) => {
      if (since || forced) return;
      out = (out + d).slice(-4096);
      const bad = /^otto-(open|unseen)\r?$/m.exec(out);
      if (bad) {
        forced = bad[1] === "open" ? "gateway_ports" : "loopback_unknown";
        p.kill("SIGKILL");
      } else if (/^otto-ready\r?$/m.test(out)) {
        clearTimeout(ready);
        since = Date.now();
        this.forwardFails = 0;
        this.set("connected");
      }
    });
    const end = (extra = "") => {
      if (over) return;
      over = true;
      clearTimeout(ready);
      if (this.child === p) this.child = null;
      if (this.stopped) return;
      this.ended(forced ? { reason: forced } : classify(err + extra, this.t.machine, this.t.chain), since ? Date.now() - since : 0);
    };
    p.on("error", (e) => end(e.message));
    p.on("close", () => end());
  }

  private ended(fail: MachineFail, lived: number): void {
    if (lived >= (this.o.steadyMs ?? 30_000)) this.tries = 0;
    if (fail.reason === "forward_refused") this.forwardFails++;
    const why = fail.reason === "jump_failed" ? (fail.viaReason ?? "other") : fail.reason;
    if (STOP.includes(why) || SLOW.includes(why)) {
      if (this.status.state !== "blocked") this.o.log?.(`기기 ${this.t.machine.id}: 연결 막힘(${fail.reason})`);
      this.set("blocked", fail);
      if (SLOW.includes(why)) this.timer = setTimeout(() => this.open(), this.o.slowMs ?? SLOW_MS);
      return;
    }
    // 앞 연결이 그 기기에 아직 남아 포트를 쥐고 있을 수 있다. 몇 번은 그냥 다시 붙는다
    if (fail.reason === "forward_refused") this.set(this.forwardFails >= FORWARD_TRIES ? "blocked" : "connecting", this.forwardFails >= FORWARD_TRIES ? fail : null);
    else if ((fail.reason === "other" || fail.reason === "dropped") && !lived) this.set("blocked", fail);
    // 방금까지 이어져 있었으면 먼저 한 번 다시 붙어 본다
    else if (lived) this.set("connecting");
    else this.set("away", fail);
    const steps = this.o.backoff ?? BACKOFF;
    const base = steps[Math.min(this.tries++, steps.length - 1)]!;
    // 여러 기기가 한꺼번에 몰리지 않게 조금 흩는다
    this.timer = setTimeout(() => this.open(), base + Math.random() * base * 0.2);
  }

  /** 지금 바로 다시(멈춘 것도) */
  retry(): void {
    if (this.stopped || this.child) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.tries = 0;
    this.forwardFails = 0;
    this.set("connecting");
    this.open();
  }

  stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    const p = this.child;
    if (!p || p.exitCode !== null || p.signalCode !== null) return Promise.resolve();
    return new Promise((resolve) => {
      const hard = setTimeout(() => p.kill("SIGKILL"), 1_500);
      p.once("close", () => {
        clearTimeout(hard);
        resolve();
      });
      p.stdin?.end();
      p.kill("SIGTERM");
    });
  }
}

const tunnelKey = (t: TunnelTarget): string => JSON.stringify([t.port, ...[t.machine, ...t.chain].map((m) => [m.id, m.address, m.port, m.user, m.auth, m.jump, m.hostKey?.keys ?? null])]);

export class TunnelKeeper {
  private readonly o: TunnelOptions;
  private readonly live = new Map<string, Tunnel>();
  private closed = false;
  private want: readonly TunnelTarget[] = [];
  private turn: Promise<void> = Promise.resolve();

  constructor(o: TunnelOptions) {
    this.o = o;
  }

  /** 있어야 할 연결에 맞춘다. 접속 값이 바뀐 것은 끊고 새로 연다. 겹쳐 부르면 차례로 하되 늘 마지막 것에 맞춘다 */
  sync(targets: readonly TunnelTarget[]): Promise<void> {
    this.want = targets;
    this.turn = this.turn.then(() => this.apply());
    return this.turn;
  }

  private async apply(): Promise<void> {
    if (this.closed) return;
    const targets = this.want;
    const gone: Promise<void>[] = [];
    for (const [id, t] of this.live) {
      const want = targets.find((x) => x.machine.id === id);
      if (want && tunnelKey(want) === t.key) continue;
      this.live.delete(id);
      gone.push(t.stop());
    }
    await Promise.all(gone);
    if (this.closed) return;
    for (const t of targets) if (!this.live.has(t.machine.id)) this.live.set(t.machine.id, new Tunnel(t, this.o));
  }

  status(id: string): TunnelStatus | null {
    return this.live.get(id)?.status ?? null;
  }

  retry(id: string): void {
    this.live.get(id)?.retry();
  }

  async close(): Promise<void> {
    this.closed = true;
    const all = [...this.live.values()];
    this.live.clear();
    await Promise.all(all.map((t) => t.stop()));
  }
}
