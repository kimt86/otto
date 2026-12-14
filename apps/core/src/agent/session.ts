// thread 하나 = 상주 Agent SDK 세션 하나 (docs/DECISIONS.md D-05).
// 스트리밍 입력 모드의 query() 를 열어 두고, 사용자 메시지를 입력 큐에 밀어 넣는다.
import type { Options, Query, SDKMessage, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { ToolTracker, type ToolLine } from "./turn-tools.ts";

/** 사용자 메시지에 글과 함께 넣는 내용 블록(Messages API image · document) */
export type UserBlock =
  | { type: "image"; source: { type: "base64"; media_type: "image/jpeg" | "image/png" | "image/gif" | "image/webp"; data: string } }
  | { type: "document"; source: { type: "base64"; media_type: "application/pdf"; data: string }; title: string };

export type QueryFn = (params: { prompt: AsyncIterable<SDKUserMessage>; options: Options }) => Query;

export type TurnEvent =
  | { type: "delta"; text: string }
  | { type: "tool"; name: string }
  /** isError: SDK 가 턴을 API 오류로 끝냄(result success·is_error — 예: 401 인증 실패면 content 가 "Failed to authenticate. …") */
  | { type: "done"; content: string; model: string | null; meta: TurnMeta; tools?: ToolLine[]; isError?: true }
  | { type: "error"; error: string; content: string; model: string | null; meta: TurnMeta; tools?: ToolLine[] };

export interface TurnMeta {
  warm: boolean;
  ttftMs: number | null;
  durationMs: number;
  costUsd?: number;
}

/** 모델 호출이 실패한 턴이면 그 까닭(error 이벤트, 또는 API 오류로 끝난 done), 아니면 null */
export function turnFailure(e: TurnEvent): string | null {
  if (e.type === "error") return e.error;
  if (e.type === "done" && e.isError) return e.content || "API 오류"; // i18n-ignore — 실패 까닭(감사 로그)
  return null;
}

/** 늦게 구독해도 지금까지의 이벤트를 모두 받는 턴 스트림. HTTP 연결이 끊겨도 턴은 끝까지 진행된다. */
export class Turn {
  private readonly events: TurnEvent[] = [];
  private readonly listeners = new Set<(e: TurnEvent) => void>();
  finished = false;

  emit(e: TurnEvent): void {
    this.events.push(e);
    if (e.type === "done" || e.type === "error") this.finished = true;
    for (const l of this.listeners) l(e);
  }

  subscribe(l: (e: TurnEvent) => void): () => void {
    for (const e of this.events) l(e);
    if (this.finished) return () => {};
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
}

class InputQueue implements AsyncIterable<SDKUserMessage> {
  private readonly buf: SDKUserMessage[] = [];
  private wake: (() => void) | undefined;
  private closed = false;

  push(m: SDKUserMessage): void {
    this.buf.push(m);
    this.wake?.();
  }

  close(): void {
    this.closed = true;
    this.wake?.();
  }

  async *[Symbol.asyncIterator](): AsyncIterator<SDKUserMessage> {
    while (true) {
      const m = this.buf.shift();
      if (m) {
        yield m;
        continue;
      }
      if (this.closed) return;
      await new Promise<void>((r) => (this.wake = r));
      this.wake = undefined;
    }
  }
}

export interface SessionHooks {
  /** 첫 턴이 끝나 SDK 세션 파일이 생겼을 때 (이후엔 resume 으로 연다). */
  onSessionStarted(): void;
  onClosed(): void;
}

interface ActiveTurn {
  turn: Turn;
  startedAt: number;
  firstDeltaAt: number | null;
  text: string;
  warm: boolean;
  /** 이 턴에 부른 도구(메인 턴만) — 답 메시지의 도구 줄(S2a 계약 7) */
  tools: ToolTracker;
}

export class ThreadSession {
  readonly threadId: string;
  private readonly input = new InputQueue();
  private readonly q: Query;
  private readonly hooks: SessionHooks;
  private current: ActiveTurn | undefined;
  private turnsDone = 0;
  private model: string | null = null;
  closed = false;
  lastActiveAt = Date.now();

  constructor(threadId: string, queryFn: QueryFn, options: Options, hooks: SessionHooks) {
    this.threadId = threadId;
    this.hooks = hooks;
    this.q = queryFn({ prompt: this.input, options });
    void this.loop();
  }

  get busy(): boolean {
    return this.current !== undefined;
  }

  /** blocks: 이 턴 글과 함께 넘길 내용 블록(OTTO 대화 첨부의 사진·PDF — otto/attachments.ts). 있으면 내용을 [글, …블록] 배열로 보낸다 */
  send(text: string, blocks: readonly UserBlock[] = []): Turn {
    if (this.closed) throw new Error("session_closed");
    if (this.current) throw new Error("thread_busy");
    const turn = new Turn();
    this.current = { turn, startedAt: Date.now(), firstDeltaAt: null, text: "", warm: this.turnsDone > 0, tools: new ToolTracker() };
    this.lastActiveAt = Date.now();
    const content = blocks.length ? ([{ type: "text", text }, ...blocks] as SDKUserMessage["message"]["content"]) : text;
    this.input.push({ type: "user", message: { role: "user", content }, parent_tool_use_id: null });
    return turn;
  }

  async interrupt(): Promise<void> {
    if (this.current) await this.q.interrupt();
  }

  /** 지금 컨텍스트 토큰(마지막 응답 기준 추정, 모델 호출 없음). 못 읽으면 null — D-16 */
  async contextTokens(): Promise<number | null> {
    try {
      const u = await this.q.getContextUsage?.({ detail: "summary" });
      return typeof u?.totalTokens === "number" ? u.totalTokens : null;
    } catch {
      return null;
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.input.close();
    this.q.close();
  }

  private async loop(): Promise<void> {
    try {
      for await (const msg of this.q) this.handle(msg);
      this.failCurrent("세션이 예기치 않게 끝남"); // i18n-ignore — 실패 까닭(감사 로그)
    } catch (e) {
      this.failCurrent(e instanceof Error ? e.message : String(e));
    } finally {
      this.closed = true;
      this.hooks.onClosed();
    }
  }

  private handle(msg: SDKMessage): void {
    const cur = this.current;
    switch (msg.type) {
      case "system":
        if (msg.subtype === "init") this.model = msg.model;
        return;
      // 완성된 메시지: 도구 사용(assistant 의 tool_use)과 그 결과(user 의 tool_result)를 짝지어 모은다(서브 에이전트 안 것은 빼고)
      case "assistant": {
        if (!cur || msg.parent_tool_use_id !== null) return;
        const content = (msg.message as { content?: unknown }).content;
        if (Array.isArray(content))
          for (const b of content as { type?: string; id?: string; name?: string; input?: unknown }[])
            if (b?.type === "tool_use" && typeof b.id === "string" && typeof b.name === "string") cur.tools.use(b.id, b.name, b.input);
        return;
      }
      case "user": {
        if (!cur || msg.parent_tool_use_id !== null) return;
        const content = (msg.message as { content?: unknown }).content;
        if (Array.isArray(content))
          for (const b of content as { type?: string; tool_use_id?: string; is_error?: boolean; content?: unknown }[])
            if (b?.type === "tool_result" && typeof b.tool_use_id === "string") cur.tools.result(b.tool_use_id, b.is_error === true, b.content);
        return;
      }
      case "stream_event": {
        if (!cur || msg.parent_tool_use_id !== null) return;
        const ev = msg.event;
        if (ev.type === "content_block_start") {
          if (ev.content_block.type === "tool_use") cur.turn.emit({ type: "tool", name: ev.content_block.name });
          // 도구 호출을 사이에 두고 텍스트 블록이 여러 개면 문단을 띄운다.
          if (ev.content_block.type === "text" && cur.text) this.delta(cur, "\n\n");
        } else if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") {
          this.delta(cur, ev.delta.text);
        }
        return;
      }
      case "result": {
        if (!cur) return;
        this.current = undefined;
        this.turnsDone++;
        this.lastActiveAt = Date.now();
        if (this.turnsDone === 1) this.hooks.onSessionStarted();
        const meta: TurnMeta = {
          warm: cur.warm,
          ttftMs: cur.firstDeltaAt ? cur.firstDeltaAt - cur.startedAt : null,
          durationMs: Date.now() - cur.startedAt,
          costUsd: msg.total_cost_usd,
        };
        const tools = cur.tools.finish();
        if (msg.subtype === "success") {
          const content = cur.text.trim() || msg.result;
          cur.turn.emit({ type: "done", content, model: this.model, meta, ...(tools.length ? { tools } : {}), ...(msg.is_error ? { isError: true as const } : {}) });
        } else {
          const error = "errors" in msg && msg.errors.length ? msg.errors.join("; ") : msg.subtype;
          cur.turn.emit({ type: "error", error, content: cur.text, model: this.model, meta, ...(tools.length ? { tools } : {}) });
        }
        return;
      }
      default:
        return;
    }
  }

  private delta(cur: ActiveTurn, text: string): void {
    if (cur.firstDeltaAt === null) cur.firstDeltaAt = Date.now();
    cur.text += text;
    cur.turn.emit({ type: "delta", text });
  }

  private failCurrent(error: string): void {
    const cur = this.current;
    if (!cur) return;
    this.current = undefined;
    const tools = cur.tools.finish();
    cur.turn.emit({
      type: "error",
      error,
      content: cur.text,
      model: this.model,
      meta: { warm: cur.warm, ttftMs: null, durationMs: Date.now() - cur.startedAt },
      ...(tools.length ? { tools } : {}),
    });
  }
}
