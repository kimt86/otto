// node-pty 띄우기와 쓰기.
import { chmodSync, existsSync, statSync, write as fsWrite } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

interface NodePty {
  readonly pid: number;
  readonly fd: number;
  onData(cb: (d: Buffer) => void): { dispose(): void };
  onExit(cb: (e: { exitCode: number; signal?: number }) => void): { dispose(): void };
  on(ev: "error", cb: (e: Error) => void): void;
  resize(cols: number, rows: number): void;
  _socket: { _readableState: { decoder: unknown; encoding: unknown }; destroyed: boolean };
}

const require = createRequire(import.meta.url);
const pty = require("node-pty") as { spawn(file: string, args: string[], o: object): NodePty };

/** node-pty 1.1.0 의 미리 빌드된 spawn-helper 는 실행 권한 없이 풀린다(relay/src/shell.ts 와 같은 까닭) */
/** 돌고 있는 사이에 다시 설치하면 권한이 또 사라지므로 띄울 때마다 본다 */
export function fixSpawnHelper(): void {
  const root = path.dirname(require.resolve("node-pty/package.json"));
  for (const dir of [path.join(root, "prebuilds", `${process.platform}-${process.arch}`), path.join(root, "build", "Release")]) {
    const helper = path.join(dir, "spawn-helper");
    if (existsSync(helper) && (statSync(helper).mode & 0o111) === 0) chmodSync(helper, 0o755);
  }
}

export const MAX_INPUT = 8 * 1024 * 1024;

export class Pty {
  readonly pid: number;
  private readonly p: NodePty;
  private queue: Buffer[] = [];
  private queued = 0;
  private writing = false;
  private wait = 0;
  private closed = false;

  constructor(file: string, args: readonly string[], o: { cwd: string; env: Record<string, string>; cols: number; rows: number }) {
    // encoding utf8 로 띄워야 터미널에 IUTF8 이 켜진다(안 켜지면 cat 같은 데서 한글을 지울 때 바이트만 지워진다). 읽는 쪽은 바이트 그대로 받는다
    fixSpawnHelper();
    this.p = pty.spawn(file, [...args], { name: "xterm-256color", encoding: "utf8", ...o });
    const rs = this.p._socket._readableState;
    rs.decoder = null;
    rs.encoding = null;
    // 듣는 이가 모자라면 node-pty 가 던진다
    this.p.on("error", () => {});
    this.p.on("error", () => {});
    this.pid = this.p.pid;
    this.p.onExit(() => {
      this.closed = true;
      this.queue = [];
      this.queued = 0;
    });
  }

  onData(cb: (d: Buffer) => void): void {
    this.p.onData(cb);
  }
  onExit(cb: (e: { exitCode: number; signal?: number }) => void): void {
    this.p.onExit(cb);
  }

  /**
   * 입력. node-pty 의 write 는 받는 프로그램이 읽지 않으면(EAGAIN) setImmediate 로 쉼 없이 다시 써서 CPU 하나를 다 쓴다
   * → 직접 쓰고, 막히면 2ms 부터 100ms 까지 늘려 가며 기다린다. 너무 쌓이면 받지 않는다(false).
   */
  write(d: Buffer): boolean {
    if (this.closed || this.p._socket.destroyed) return false;
    if (this.queued + d.length > MAX_INPUT) return false;
    if (d.length === 0) return true;
    this.queue.push(d);
    this.queued += d.length;
    if (!this.writing) this.pump();
    return true;
  }

  private pump(): void {
    const b = this.queue[0];
    // 닫힌 뒤에는 쓰지 않는다: 같은 번호의 fd 가 이미 다른 세션·파일의 것일 수 있다. 끝났다는 알림보다 닫힘이 먼저다
    if (!b || this.closed || this.p._socket.destroyed) {
      this.writing = false;
      return;
    }
    this.writing = true;
    fsWrite(this.p.fd, b, 0, b.length, null, (e, n) => {
      if (this.closed) return;
      if (e) {
        if (e.code === "EAGAIN") {
          this.wait = Math.min(100, this.wait ? this.wait * 2 : 2);
          setTimeout(() => this.pump(), this.wait);
        } else {
          this.queue = [];
          this.queued = 0;
          this.writing = false;
        }
        return;
      }
      this.wait = 0;
      this.queued -= n;
      if (n === b.length) this.queue.shift();
      else this.queue[0] = b.subarray(n);
      this.pump();
    });
  }

  resize(cols: number, rows: number): void {
    if (this.closed || this.p._socket.destroyed) return;
    try {
      this.p.resize(cols, rows);
    } catch {
      // 막 끝난 세션
    }
  }
}
