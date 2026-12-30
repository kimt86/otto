// ACP 에이전트 프로세스 하나와 줄마다 JSON-RPC 2.0(stdio)으로 말한다(O-58). 규약: agentclientprotocol.com overview —
// 요청(id 있음)·알림(id 없음), 에이전트도 클라이언트에 요청을 보낸다(session/request_permission 등 — id 가 글일 수 있다, agy 실측 "1").
// 프로세스를 띄우고 줄을 옮기는 것은 acp-link.ts · acp-hold.ts 가 한다.
import type { AcpLink } from "./acp-link.ts";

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

/** 없는 방법(클라이언트가 모르는 요청)에 돌려줄 오류 */
export const METHOD_NOT_FOUND = -32601;

export interface RpcMessage {
  id?: RpcId | null;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: RpcError;
}

export class AcpClient {
  private readonly link: AcpLink;
  private nextId = 0;
  private readonly pending = new Map<RpcId, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> | undefined }>();
  private dead: string | null = null;
  private readonly h: AcpClientHandlers;

  constructor(link: AcpLink, h: AcpClientHandlers) {
    this.h = h;
    this.link = link;
  }

  /** 받기 시작. 이어 붙은 것이면 지난 기록을 다 읽은 뒤에 부른다 */
  start(lastId = 0): this {
    this.nextId = lastId;
    this.link.on({ line: (l) => this.onLine(l), exit: (r) => this.die(r) });
    return this;
  }

  get alive(): boolean {
    return this.dead === null;
  }

  get pid(): number | undefined {
    return this.link.pid;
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
    this.link.write(JSON.stringify(m));
  }

  private onLine(line: string): void {
    let m: RpcMessage;
    try {
      m = JSON.parse(line) as RpcMessage;
    } catch {
      // 줄이 JSON 이 아니면(로그가 stdout 으로 샌 것) 버린다
      return;
    }
    if (m.method && m.id !== undefined && m.id !== null) void this.answer(m.id, m.method, m.params);
    else if (m.method) this.h.onNotification(m.method, m.params);
    else if (m.id !== undefined && m.id !== null) {
      const p = this.pending.get(m.id);
      if (!p) return;
      this.pending.delete(m.id);
      clearTimeout(p.timer);
      if (m.error) p.reject(new AcpRpcError(m.error));
      else p.resolve(m.result);
    }
  }

  /** 앞 relay 가 보낸 요청의 답을 기다린다 */
  await(id: RpcId): Promise<unknown> {
    if (this.dead !== null) return Promise.reject(new Error(this.dead));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject, timer: undefined }));
  }

  /** 에이전트의 요청에 답한다 */
  async answer(id: RpcId, method: string, params: unknown): Promise<void> {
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
    if (this.dead === null) this.link.kill();
  }

  detach(): void {
    this.link.detach();
  }
}
