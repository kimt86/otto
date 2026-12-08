// OTTO 전용 셸 (relay 쪽). 웹에서 명령을 칠 때 쓰는 zsh 를 relay 가 직접 띄운다(node-pty).
// herdr 새 탭은 API 로 크기를 정할 수 없어(맥 화면에 한 번 띄우기 전엔 27×23) 쓰지 않는다 — 2026-10-18 사용자 결정.
//  - 크기는 웹 화면에 맞춘다(resize). 출력은 그대로 흘려보내고, 다시 붙을 때를 위해 끝부분을 기억해 둔다.
//  - 웹이 떠나도 셸은 바로 끝내지 않는다(창을 잠깐 닫았다 열어도 이어지게). 아무도 안 보는 채로 idleMs 가 지나면 끝낸다.
//  - 셸 환경에서는 relay 토큰 같은 비밀값을 뺀다.
import { chmodSync, existsSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

export interface PtyLike {
  readonly pid: number;
  onData(cb: (d: string) => void): { dispose(): void };
  onExit(cb: (e: { exitCode: number; signal?: number }) => void): { dispose(): void };
  write(d: string): void;
  resize(cols: number, rows: number): void;
  kill(signal?: string): void;
}

export type SpawnPty = (opts: { cols: number; rows: number; cwd: string; env: Record<string, string> }) => PtyLike;

export interface ShellSink {
  /** replay: 다시 붙었을 때 보내는 지난 출력(웹은 화면을 지우고 이걸로 다시 그린다) */
  output(shellId: string, data: string, replay: boolean): void;
  exit(shellId: string, code: number | null, reason: string): void;
}

export interface ShellInfo {
  shellId: string;
  startedAt: string;
  attached: boolean;
  cols: number;
  rows: number;
}

interface Shell {
  pty: PtyLike;
  startedAt: string;
  attached: boolean;
  cols: number;
  rows: number;
  /** 다시 붙을 때 보여 줄 끝부분 */
  history: string;
  pending: string;
  flushTimer: NodeJS.Timeout | undefined;
  idleTimer: NodeJS.Timeout | undefined;
  subs: { dispose(): void }[];
}

export interface ShellOptions {
  max: number;
  historyChars: number;
  idleMs: number;
  /** 출력을 이만큼 모아서 보낸다(메시지 수 줄이기) */
  flushMs: number;
}
const DEFAULTS: ShellOptions = { max: 4, historyChars: 256 * 1024, idleMs: 30 * 60_000, flushMs: 8 };

/** 셸에 넘기지 않을 환경 변수(relay 토큰 등) */
const SECRET_ENV = /^OTTO_|^MOMO_|TOKEN|SECRET|PASSWORD|API_KEY/i;

export function shellEnv(base: NodeJS.ProcessEnv): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(base)) if (v !== undefined && !SECRET_ENV.test(k)) env[k] = v;
  env.TERM = "xterm-256color";
  env.COLORTERM = "truecolor";
  env.LANG ??= "ko_KR.UTF-8";
  env.OTTO_WEB_SHELL = "1";
  return env;
}

/** 시작 폴더: 절대 경로이고 실제로 있는 폴더일 때만, 아니면 홈 */
export function startDir(cwd: string | undefined): string {
  if (cwd && path.isAbsolute(cwd)) {
    try {
      if (statSync(cwd).isDirectory()) return cwd;
    } catch {
      // 없는 폴더
    }
  }
  return os.homedir();
}

const clampSize = (cols: number, rows: number) => ({ cols: Math.max(10, Math.min(500, Math.round(cols))), rows: Math.max(4, Math.min(200, Math.round(rows))) });

export class ShellHost {
  private readonly spawn: SpawnPty;
  private readonly sink: ShellSink;
  private readonly opts: ShellOptions;
  private readonly shells = new Map<string, Shell>();
  private readonly now: () => Date;

  constructor(spawn: SpawnPty, sink: ShellSink, opts: Partial<ShellOptions> = {}, now: () => Date = () => new Date()) {
    this.spawn = spawn;
    this.sink = sink;
    this.opts = { ...DEFAULTS, ...opts };
    this.now = now;
  }

  get size(): number {
    return this.shells.size;
  }

  list(): ShellInfo[] {
    return [...this.shells].map(([shellId, s]) => ({ shellId, startedAt: s.startedAt, attached: s.attached, cols: s.cols, rows: s.rows }));
  }

  /** 열기: 없는 ID 면 새로 띄우고(cwd 가 있는 폴더면 거기서, 아니면 홈), 있으면 다시 붙어 지난 출력을 보낸다 */
  open(shellId: string, cols: number, rows: number, cwd?: string): void {
    const size = clampSize(cols, rows);
    const existing = this.shells.get(shellId);
    if (existing) {
      clearTimeout(existing.idleTimer);
      existing.attached = true;
      this.resize(shellId, size.cols, size.rows);
      // 아직 안 보낸 출력은 history 에 이미 들어 있다 → 버리고 history 로 한 번에
      existing.pending = "";
      clearTimeout(existing.flushTimer);
      existing.flushTimer = undefined;
      this.sink.output(shellId, existing.history, true);
      return;
    }
    if (this.shells.size >= this.opts.max) {
      this.sink.exit(shellId, null, `셸은 한 번에 ${this.opts.max}개까지 열 수 있습니다. 안 쓰는 셸을 끝내 주세요.`);
      return;
    }
    let pty: PtyLike;
    try {
      pty = this.spawn({ ...size, cwd: startDir(cwd), env: shellEnv(process.env) });
    } catch (e) {
      this.sink.exit(shellId, null, `셸을 띄우지 못했습니다: ${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    const s: Shell = { pty, startedAt: this.now().toISOString(), attached: true, ...size, history: "", pending: "", flushTimer: undefined, idleTimer: undefined, subs: [] };
    this.shells.set(shellId, s);
    s.subs.push(
      pty.onData((d) => {
        s.history = (s.history + d).slice(-this.opts.historyChars);
        if (!s.attached) return;
        s.pending += d;
        s.flushTimer ??= setTimeout(() => this.flush(shellId, s), this.opts.flushMs);
      }),
      pty.onExit((e) => {
        this.flush(shellId, s);
        this.drop(shellId, s);
        this.sink.exit(shellId, e.exitCode, e.signal ? `셸이 끝났습니다 (신호 ${e.signal})` : `셸이 끝났습니다 (코드 ${e.exitCode})`);
      }),
    );
  }

  input(shellId: string, data: string): boolean {
    const s = this.shells.get(shellId);
    if (!s) return false;
    s.pty.write(data);
    return true;
  }

  resize(shellId: string, cols: number, rows: number): void {
    const s = this.shells.get(shellId);
    if (!s) return;
    const size = clampSize(cols, rows);
    if (size.cols === s.cols && size.rows === s.rows) return;
    s.cols = size.cols;
    s.rows = size.rows;
    try {
      s.pty.resize(size.cols, size.rows);
    } catch {
      // 막 끝난 셸
    }
  }

  /** 웹이 떠남: 셸은 두고, 아무도 안 보는 채로 idleMs 가 지나면 끝낸다 */
  detach(shellId: string): void {
    const s = this.shells.get(shellId);
    if (!s) return;
    s.attached = false;
    s.pending = "";
    clearTimeout(s.flushTimer);
    s.flushTimer = undefined;
    clearTimeout(s.idleTimer);
    s.idleTimer = setTimeout(() => this.kill(shellId, "오래 안 써서 끝냄"), this.opts.idleMs);
  }

  detachAll(): void {
    for (const id of this.shells.keys()) this.detach(id);
  }

  kill(shellId: string, reason = "웹에서 끝냄"): void {
    const s = this.shells.get(shellId);
    if (!s) return;
    this.drop(shellId, s);
    try {
      s.pty.kill("SIGHUP");
    } catch {
      // 이미 끝남
    }
    this.sink.exit(shellId, null, reason);
  }

  killAll(): void {
    for (const id of [...this.shells.keys()]) this.kill(id, "relay 종료");
  }

  private flush(shellId: string, s: Shell): void {
    clearTimeout(s.flushTimer);
    s.flushTimer = undefined;
    if (!s.pending || !s.attached) return;
    const d = s.pending;
    s.pending = "";
    this.sink.output(shellId, d, false);
  }

  private drop(shellId: string, s: Shell): void {
    if (this.shells.get(shellId) !== s) return;
    this.shells.delete(shellId);
    clearTimeout(s.flushTimer);
    clearTimeout(s.idleTimer);
    for (const x of s.subs) x.dispose();
  }
}

/** spawn-helper 에 실행 권한이 없으면 맞춘다(posix_spawnp failed 방지). 고친 파일 경로를 돌려준다 */
export function fixSpawnHelper(pkgDir: string, platform: string = process.platform, arch: string = process.arch): string[] {
  const fixed: string[] = [];
  for (const dir of [path.join(pkgDir, "prebuilds", `${platform}-${arch}`), path.join(pkgDir, "build", "Release")]) {
    const helper = path.join(dir, "spawn-helper");
    if (existsSync(helper) && (statSync(helper).mode & 0o111) === 0) {
      chmodSync(helper, 0o755);
      fixed.push(helper);
    }
  }
  return fixed;
}

/**
 * node-pty 로 띄우기. node-pty 1.1.0 의 미리 빌드된 spawn-helper 는 실행 권한 없이 풀린다(설치 스크립트도 안 고침)
 * → 처음 쓸 때 권한을 맞춘다.
 */
export function nodePtySpawn(): SpawnPty {
  const require = createRequire(import.meta.url);
  const pty = require("node-pty") as { spawn(file: string, args: string[], o: object): PtyLike };
  fixSpawnHelper(path.dirname(require.resolve("node-pty/package.json")));
  const shell = process.env.SHELL || "/bin/zsh";
  return ({ cols, rows, cwd, env }) => pty.spawn(shell, ["-l"], { name: "xterm-256color", cols, rows, cwd, env });
}
