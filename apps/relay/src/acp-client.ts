// ACP 에이전트 프로세스 하나와 줄마다 JSON-RPC 2.0(stdio)으로 말한다(O-58). 규약: agentclientprotocol.com overview —
// 요청(id 있음)·알림(id 없음), 에이전트도 클라이언트에 요청을 보낸다(session/request_permission 등 — id 가 글일 수 있다, agy 실측 "1").
// 셸 없이 띄우고(spawn — 인자 배열), stderr 는 뒤 200줄만 쥔다(오류 까닭용, 기록 파일에 쓰지 않음).
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";

export type RpcId = number | string;
export interface RpcError {
  code: number;
  message: string;
  data?: unknown;
}

export class AcpRpcError extends Error {
  readonly code: number;
  constructor(e: RpcError) {
    super(e.message);
    this.code = e.code;
  }
}

export interface AcpClientHandlers {
  /** 에이전트 → 클라이언트 알림(session/update 등) */
  onNotification(method: string, params: unknown): void;
  /** 에이전트 → 클라이언트 요청. 돌려준 값이 result, 던지면 error */
  onRequest(method: string, params: unknown, id: RpcId): Promise<unknown>;
  /** 프로세스가 끝남(까닭 — 종료 코드·마지막 stderr) */
  onExit(reason: string): void;
}

/** 띄우는 쪽(시험은 가짜 에이전트 스크립트를 node 로 띄운다) */
export type AcpSpawn = (bin: string, args: readonly string[], cwd: string) => ChildProcessWithoutNullStreams;

export const defaultSpawn: AcpSpawn = (bin, args, cwd) =>
  spawn(bin, [...args], { cwd, stdio: ["pipe", "pipe", "pipe"], env: process.env }) as ChildProcessWithoutNullStreams;

/** 없는 방법(클라이언트가 모르는 요청)에 돌려줄 오류 */
export const METHOD_NOT_FOUND = -32601;

export class AcpClient {
  private readonly proc: ChildProcessWithoutNullStreams;
  private buf = "";
  private nextId = 0;
  private readonly pending = new Map<RpcId, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> | undefined }>();
  private readonly errTail: string[] = [];
  private dead: string | null = null;
  private readonly h: AcpClientHandlers;

  constructor(bin: string, args: readonly string[], cwd: string, h: AcpClientHandlers, spawnFn: AcpSpawn = defaultSpawn) {
    this.h = h;
    this.proc = spawnFn(bin, args, cwd);
    this.proc.stdout.setEncoding("utf8");
    this.proc.stdout.on("data", (d: string) => this.onData(d));
    this.proc.stderr.setEncoding("utf8");
    this.proc.stderr.on("data", (d: string) => {
      for (const l of d.split("\n")) if (l.trim()) this.errTail.push(l.slice(0, 300));
      if (this.errTail.length > 200) this.errTail.splice(0, this.errTail.length - 200);
    });
    this.proc.on("error", (e) => this.die(`spawn: ${e.message}`));
    this.proc.on("exit", (code, sig) => this.die(`exit ${code ?? sig ?? "?"}${this.errTail.length ? ` — ${this.errTail.at(-1)}` : ""}`));
    // 쓰는 중 프로세스가 끝나면 EPIPE — 끝남은 exit 가 알린다
    this.proc.stdin.on("error", () => {});
  }

  get alive(): boolean {
    return this.dead === null;
  }

  get pid(): number | undefined {
    return this.proc.pid;
  }

  /** 마지막 stderr 몇 줄(오류 까닭) */
  stderrTail(n = 3): string {
    return this.errTail.slice(-n).join(" / ");
  }

  private die(reason: string): void {
    if (this.dead !== null) return;
    this.dead = reason;
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error(reason));
    }
    this.pending.clear();
    this.h.onExit(reason);
  }

  private write(m: unknown): void {
    if (this.dead !== null) return;
    this.proc.stdin.write(`${JSON.stringify(m)}\n`);
  }

  private onData(d: string): void {
    this.buf += d;
    let i: number;
    while ((i = this.buf.indexOf("\n")) >= 0) {
      const line = this.buf.slice(0, i).trim();
      this.buf = this.buf.slice(i + 1);
      if (!line) continue;
      let m: { id?: RpcId; method?: string; params?: unknown; result?: unknown; error?: RpcError };
      try {
        m = JSON.parse(line) as typeof m;
      } catch {
        // 줄이 JSON 이 아니면(로그가 stdout 으로 샌 것) 버린다
        continue;
      }
      if (m.method && m.id !== undefined && m.id !== null) void this.answer(m.id, m.method, m.params);
      else if (m.method) this.h.onNotification(m.method, m.params);
      else if (m.id !== undefined && m.id !== null) {
        const p = this.pending.get(m.id);
        if (!p) continue;
        this.pending.delete(m.id);
        clearTimeout(p.timer);
        if (m.error) p.reject(new AcpRpcError(m.error));
        else p.resolve(m.result);
      }
    }
  }

  private async answer(id: RpcId, method: string, params: unknown): Promise<void> {
    try {
      const result = await this.h.onRequest(method, params, id);
      this.write({ jsonrpc: "2.0", id, result: result ?? null });
    } catch (e) {
      const code = e instanceof AcpRpcError ? e.code : -32603;
      this.write({ jsonrpc: "2.0", id, error: { code, message: e instanceof Error ? e.message : String(e) } });
    }
  }

  /** 요청 하나. timeoutMs 가 0 이면 끝없이 기다린다(session/prompt — 턴이 끝날 때까지) */
  request<T = unknown>(method: string, params: unknown, timeoutMs = 30_000): Promise<T> {
    if (this.dead !== null) return Promise.reject(new Error(this.dead));
    const id = ++this.nextId;
    return new Promise<T>((resolve, reject) => {
      const timer =
        timeoutMs > 0
          ? setTimeout(() => {
              this.pending.delete(id);
              reject(new Error(`${method} timeout`));
            }, timeoutMs)
          : undefined;
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      this.write({ jsonrpc: "2.0", id, method, params });
    });
  }

  notify(method: string, params: unknown): void {
    this.write({ jsonrpc: "2.0", method, params });
  }

  kill(): void {
    if (this.dead !== null) return;
    try {
      this.proc.stdin.end();
    } catch {
      // 이미 닫힘
    }
    this.proc.kill("SIGTERM");
    // 끝나지 않으면 2초 뒤 한 번 더
    setTimeout(() => {
      if (this.dead === null) this.proc.kill("SIGKILL");
    }, 2000).unref();
  }
}
