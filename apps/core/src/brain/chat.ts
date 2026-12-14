// 두뇌 chat 역할의 claude-sdk 밖 대화 길(O-51 ①). ThreadSession(agent/session.ts)은 그대로 두고, 그가 받는 QueryFn 자리에
// Agent SDK query() 와 같은 모양의 메시지(system init · stream_event · assistant tool_use · user tool_result · result)를 내는 어댑터를 끼운다.
//  - openai-compatible: chat/completions 도구 부르기 고리. 도구는 레지스트리(agent/registry.ts) 것 전부를 zod → JSON Schema 로 넘기고,
//    부를 때는 SDK 때와 같은 문(options.canUseTool = tool-gate decideTool)을 지난 뒤 registry.invoke — 쓰기 도구는 거기서 승인 서비스로 간다.
//    입력은 zod 로 검사한다(SDK 는 MCP 서버가 검사했다). 웹 읽기(WebSearch·WebFetch)는 없다.
//  - cli: 턴마다 CLI 를 한 번 부른다. 지난 턴은 이 세션 안 기록을 글로 붙인다. 도구는 OTTO MCP(읽기)만.
// 세션 기록은 프로세스 안에만 있다. 세션이 닫혔다 다시 열리면(유휴·재시작) runtime 이 DB 최근 원문 씨앗을 시스템 지시에 붙인다.
import type { Options, Query, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import type { InvokeDeps, OttoTool, ToolCtx, ToolRegistry, ToolResult } from "../agent/registry.ts";
import { MCP_PREFIX } from "../agent/registry.ts";
import type { QueryFn } from "../agent/session.ts";
import type { CliProvider } from "./cli.ts";
import type { ChatMessage, OpenAiCompatibleProvider, ToolDef } from "./openai.ts";
import { t as tr } from "../i18n.ts";

/** 한 턴에 모델을 부르는 걸음 상한(도구 부르기 고리) */
export const MAX_STEPS = 24;
/** 도구 결과 글 상한(다음 걸음에 넣을 때) */
const TOOL_RESULT_MAX = 20_000;
/** OpenAI 함수 이름 규칙 */
const FN_NAME_RE = /^[a-zA-Z0-9_-]{1,64}$/;

/** runtime 이 대화 하나를 열 때 넘기는 것 */
export interface ChatOpenContext {
  threadId: string;
  tools: ToolRegistry;
  toolCtx: ToolCtx;
  invokeDeps: InvokeDeps;
}

/** runtime 에 꽂는 자리 — null 이면 원래 Agent SDK 길 */
export interface ChatBrainPort {
  queryFor(ctx: ChatOpenContext): QueryFn | null;
}

/** 레지스트리 도구 → chat/completions 도구 정의 + 이름 → (묶음, 도구) */
export function registryToolDefs(reg: ToolRegistry): { defs: ToolDef[]; byName: Map<string, { group: string; tool: OttoTool }> } {
  const defs: ToolDef[] = [];
  const byName = new Map<string, { group: string; tool: OttoTool }>();
  for (const group of reg.names()) {
    for (const t of reg.tools(group)) {
      const name = `${MCP_PREFIX}${group}__${t.name}`;
      if (!FN_NAME_RE.test(name)) continue;
      defs.push({ type: "function", function: { name, description: t.description, parameters: zodShapeToJsonSchema(t.input) } });
      byName.set(name, { group, tool: t });
    }
  }
  return { defs, byName };
}

/** zod 입력 모양 → JSON Schema(못 바꾸면 빈 객체 스키마) */
export function zodShapeToJsonSchema(shape: z.ZodRawShape): Record<string, unknown> {
  try {
    const s = z.toJSONSchema(z.object(shape), { unrepresentable: "any", io: "input" }) as Record<string, unknown>;
    const { $schema: _s, ...rest } = s;
    return rest;
  } catch {
    return { type: "object", properties: {} };
  }
}

const resultText = (r: ToolResult) => r.content.map((c) => c.text).join("\n");

/** SDK 사용자 메시지 내용 → chat/completions 사용자 내용(사진은 data URL, PDF 는 이름만 알림) */
function userContent(m: SDKUserMessage): ChatMessage & { role: "user" } {
  const c = (m.message as { content?: unknown }).content;
  if (typeof c === "string") return { role: "user", content: c };
  const parts: ({ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } })[] = [];
  if (Array.isArray(c))
    for (const b of c as { type?: string; text?: string; title?: string; source?: { media_type?: string; data?: string } }[]) {
      if (b?.type === "text" && typeof b.text === "string") parts.push({ type: "text", text: b.text });
      else if (b?.type === "image" && b.source?.data) parts.push({ type: "image_url", image_url: { url: `data:${b.source.media_type};base64,${b.source.data}` } });
      // i18n-ignore — 모델에 넘기는 말
      else if (b?.type === "document") parts.push({ type: "text", text: `(첨부 PDF 「${b.title ?? "문서"}」는 이 모델에 넘기지 못했어요)` });
    }
  return { role: "user", content: parts.length === 1 && parts[0]!.type === "text" ? parts[0]!.text : parts };
}

const plainText = (m: ChatMessage & { role: "user" }) =>
  // i18n-ignore — 모델에 넘기는 말
  typeof m.content === "string" ? m.content : m.content.map((p) => (p.type === "text" ? p.text : "(사진)")).join("\n");

/** UserPromptSubmit 훅(기억 미리 찾기 — runtime buildOptions)을 SDK 처럼 불러 덧붙일 글을 받는다 */
async function promptHooks(options: Options, prompt: string): Promise<string> {
  const out: string[] = [];
  for (const m of options.hooks?.UserPromptSubmit ?? []) {
    for (const h of m.hooks) {
      try {
        const r = (await h({ hook_event_name: "UserPromptSubmit", prompt, session_id: "", transcript_path: "", cwd: "" } as never, undefined, { signal: new AbortController().signal })) as {
          hookSpecificOutput?: { additionalContext?: string };
        };
        if (r?.hookSpecificOutput?.additionalContext) out.push(r.hookSpecificOutput.additionalContext);
      } catch {
        // 훅 실패는 턴을 막지 않는다
      }
    }
  }
  return out.join("\n\n");
}

/** SDK 메시지 모양(ThreadSession.handle 이 읽는 칸만) */
type Msg = Record<string, unknown>;
const textStart = (): Msg => ({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } } });
const textDelta = (text: string): Msg => ({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } } });
const toolStart = (name: string): Msg => ({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "", name, input: {} } } });

/** 밀어 넣고 꺼내는 메시지 줄(비동기 반복) */
class Outbox implements AsyncIterable<Msg> {
  private readonly buf: Msg[] = [];
  private wake: (() => void) | null = null;
  private done = false;
  push(m: Msg): void {
    this.buf.push(m);
    this.wake?.();
  }
  end(): void {
    this.done = true;
    this.wake?.();
  }
  async *[Symbol.asyncIterator](): AsyncIterator<Msg> {
    for (;;) {
      const m = this.buf.shift();
      if (m) {
        yield m;
        continue;
      }
      if (this.done) return;
      await new Promise<void>((r) => (this.wake = r));
      this.wake = null;
    }
  }
}

/** 턴 하나를 도는 함수: 사용자 메시지 → 메시지들을 out 에 밀고 마지막 답 글을 돌려준다 */
type TurnRunner = (user: ChatMessage & { role: "user" }, out: Outbox, signal: AbortSignal) => Promise<string>;

/** Agent SDK Query 와 같은 쓰임(반복·interrupt·close)의 어댑터 */
function adapterQuery(model: string, prompt: AsyncIterable<SDKUserMessage>, options: Options, run: TurnRunner): Query {
  const out = new Outbox();
  let ctl: AbortController | null = null;
  let closed = false;
  void (async () => {
    out.push({ type: "system", subtype: "init", model });
    try {
      for await (const m of prompt) {
        if (closed) break;
        const user = userContent(m);
        const extra = await promptHooks(options, plainText(user));
        if (extra) user.content = typeof user.content === "string" ? `${user.content}\n\n${extra}` : [...user.content, { type: "text", text: extra }];
        ctl = new AbortController();
        try {
          const text = await run(user, out, ctl.signal);
          out.push({ type: "result", subtype: "success", is_error: false, result: text });
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          if (ctl.signal.aborted) out.push({ type: "result", subtype: "error_during_execution", is_error: true, errors: [msg || tr("coreApi.aborted")] });
          // 모델 호출 실패(열쇠 없음·HTTP 오류·한도)는 SDK 의 API 오류처럼 success + is_error 로 — runtime turnFailure 가 같은 길로 다룬다
          else out.push({ type: "result", subtype: "success", is_error: true, result: msg });
        } finally {
          ctl = null;
        }
      }
    } finally {
      out.end();
    }
  })();
  const q = {
    [Symbol.asyncIterator]: () => out[Symbol.asyncIterator](),
    interrupt: async () => ctl?.abort(),
    close: () => {
      closed = true;
      ctl?.abort();
      out.end();
    },
  };
  return q as unknown as Query;
}

/** openai-compatible 대화 QueryFn */
export function openAiChatQuery(provider: OpenAiCompatibleProvider, ctx: ChatOpenContext): QueryFn {
  return ({ prompt, options }) => {
    const { defs, byName } = registryToolDefs(ctx.tools);
    const history: ChatMessage[] = [{ role: "system", content: typeof options.systemPrompt === "string" ? options.systemPrompt : "" }];
    const run: TurnRunner = async (user, out, signal) => {
      history.push(user);
      let finalText = "";
      for (let step = 0; step < MAX_STEPS; step++) {
        const r = await provider.complete({ messages: history, ...(defs.length ? { tools: defs } : {}) }, undefined, signal);
        if (r.content) {
          out.push(textStart());
          out.push(textDelta(r.content));
          finalText = finalText ? `${finalText}\n\n${r.content}` : r.content;
        }
        if (!r.toolCalls.length) {
          history.push({ role: "assistant", content: r.content });
          return finalText;
        }
        history.push({ role: "assistant", content: r.content || null, tool_calls: r.toolCalls });
        const uses = r.toolCalls.map((c) => ({ type: "tool_use", id: c.id, name: c.function.name, input: safeJson(c.function.arguments) }));
        for (const u of uses) out.push(toolStart(u.name));
        out.push({ type: "assistant", parent_tool_use_id: null, message: { role: "assistant", content: uses } });
        for (const u of uses) {
          const res = await callTool(u.name, u.input, byName, options, ctx, signal);
          const txt = resultText(res).slice(0, TOOL_RESULT_MAX);
          history.push({ role: "tool", tool_call_id: u.id, content: txt });
          out.push({ type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: u.id, is_error: res.isError === true, content: [{ type: "text", text: txt }] }] } });
        }
      }
      return finalText || tr("coreApi.toolLoopStopped");
    };
    return adapterQuery(provider.model, prompt, options, run);
  };
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s || "{}") as unknown;
  } catch {
    return {};
  }
}

/** 도구 하나 부르기: 문(canUseTool) → zod 검사 → registry.invoke(쓰기는 승인 서비스) */
async function callTool(
  name: string,
  input: unknown,
  byName: Map<string, { group: string; tool: OttoTool }>,
  options: Options,
  ctx: ChatOpenContext,
  signal: AbortSignal,
): Promise<ToolResult> {
  const fail = (t: string): ToolResult => ({ content: [{ type: "text", text: t }], isError: true });
  const found = byName.get(name);
  // i18n-ignore — 모델에 돌려주는 도구 결과
  if (!found) return fail(`없는 도구: ${name}`);
  const args = typeof input === "object" && input !== null && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  if (options.canUseTool) {
    const d = await options.canUseTool(name, args, { signal, toolUseID: "", suggestions: [] } as never);
    // i18n-ignore — 모델에 돌려주는 도구 결과
    if (!d || d.behavior !== "allow") return fail((d && "message" in d && typeof d.message === "string" && d.message) || "막힌 도구");
  }
  const parsed = z.object(found.tool.input).safeParse(args);
  // i18n-ignore — 모델에 돌려주는 도구 결과
  if (!parsed.success) return fail(`도구 입력이 틀림: ${parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ").slice(0, 300)}`);
  return ctx.tools.invoke(found.group, found.tool.name, parsed.data, ctx.toolCtx, ctx.invokeDeps);
}

/** cli 대화 QueryFn: 턴마다 CLI 한 번(지난 턴은 글로 붙임). 도구는 그 CLI 가 MCP 를 받으면 OTTO MCP 읽기 도구 */
export function cliChatQuery(provider: CliProvider, model: string): QueryFn {
  return ({ prompt, options }) => {
    const system = typeof options.systemPrompt === "string" ? options.systemPrompt : "";
    const turns: { user: string; assistant: string }[] = [];
    const run: TurnRunner = async (user, out, signal) => {
      const now = plainText(user);
      const past = turns
        .slice(-12)
        .map((t) => `<turn>\n<user>\n${t.user}\n</user>\n<assistant>\n${t.assistant}\n</assistant>\n</turn>`)
        .join("\n");
      const text = (await provider.run({ system, prompt: past ? `<earlier_turns>\n${past}\n</earlier_turns>\n\n${now}` : now }, undefined, { withTools: true, signal })).text;
      turns.push({ user: now, assistant: text });
      if (text) {
        out.push(textStart());
        out.push(textDelta(text));
      }
      return text;
    };
    return adapterQuery(model, prompt, options, run);
  };
}
