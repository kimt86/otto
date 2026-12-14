// OpenAI 호환 제공자(O-51 ①): POST {baseUrl}/chat/completions 하나로 xAI Grok·OpenAI·OpenRouter·직접 주소를 모두 부른다.
// 한 번 묻기(ask)·JSON 답(askJson — response_format json_schema + 지시에 스키마 글)·도구 부르기 한 걸음(complete — chat-openai.ts 가 돈다).
// 열쇠는 부를 때마다 비밀 저장소에서 읽는다(바꾼 열쇠가 core 재시작 없이 다음 호출부터). 값은 로그·오류 글에 싣지 않는다.
// 시험은 fetch 를 갈아 끼운다 — 바깥 서비스를 부르지 않는다.
import { isLimitText, ModelError } from "../agent/ask.ts";
import { jsonObjectFrom, schemaHint } from "./presets.ts";
import type { AskJsonRequest, AskRequest, ModelProvider } from "./types.ts";
import { t as tr } from "../i18n.ts";

export type FetchFn = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  text(): Promise<string>;
}>;

/** chat/completions 메시지(쓰는 칸만) */
export type ChatMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string | ({ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } })[] }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export interface ToolDef {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export interface CompleteResult {
  content: string;
  toolCalls: ToolCall[];
  finishReason: string | null;
}

export interface OpenAiOptions {
  label: string;
  baseUrl: string;
  model: string;
  /** 부를 때마다 열쇠(없으면 오류 — 값은 오류 글에 안 실림) */
  apiKey: () => Promise<string | undefined>;
  fetch?: FetchFn;
  /** 기본 시간 제한 */
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 60_000;

export class OpenAiCompatibleProvider implements ModelProvider {
  readonly id = "openai-compatible" as const;
  readonly label: string;
  readonly model: string;
  private readonly o: OpenAiOptions;

  constructor(o: OpenAiOptions) {
    this.o = o;
    this.label = `${o.label} · ${o.model}`;
    this.model = o.model;
  }

  async ask(req: AskRequest): Promise<string> {
    const r = await this.complete({ messages: [{ role: "system", content: req.system }, { role: "user", content: req.prompt }] }, req.timeoutMs);
    return r.content;
  }

  async askJson(req: AskJsonRequest): Promise<unknown> {
    const r = await this.complete(
      {
        messages: [
          { role: "system", content: req.system + schemaHint(req.schema) },
          { role: "user", content: req.prompt },
        ],
        response_format: { type: "json_schema", json_schema: { name: "answer", schema: req.schema, strict: false } },
      },
      req.timeoutMs,
    );
    return jsonObjectFrom(r.content);
  }

  /** 한 걸음(모델 답 하나). 도구 정의가 있으면 tool_calls 가 올 수 있다 */
  async complete(
    body: { messages: ChatMessage[]; tools?: ToolDef[]; response_format?: Record<string, unknown> },
    timeoutMs?: number,
    signal?: AbortSignal,
  ): Promise<CompleteResult> {
    const key = (await this.o.apiKey())?.trim();
    if (!key) throw new ModelError(tr("coreApi.modelNoKey", { label: this.o.label }), false);
    const ctl = new AbortController();
    const onAbort = () => ctl.abort();
    signal?.addEventListener("abort", onAbort);
    const timer = setTimeout(() => ctl.abort(), timeoutMs ?? this.o.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    try {
      const f = this.o.fetch ?? (globalThis.fetch as unknown as FetchFn);
      const res = await f(`${this.o.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
        body: JSON.stringify({ model: this.o.model, ...body, ...(body.tools?.length ? {} : { tools: undefined }) }),
        signal: ctl.signal,
      });
      const raw = await res.text();
      if (!res.ok) {
        const msg = errorText(raw) || `HTTP ${res.status}`;
        throw new ModelError(`${this.o.label}: ${msg}`, res.status === 429 || isLimitText(msg));
      }
      return parseCompletion(raw);
    } catch (e) {
      if (ctl.signal.aborted && !(e instanceof ModelError)) throw new Error(signal?.aborted ? tr("coreApi.aborted") : tr("coreApi.timedOut"));
      throw e;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }
}

/** 오류 본문 → 짧은 글(열쇠·머리글은 담지 않음) */
function errorText(raw: string): string {
  try {
    const j = JSON.parse(raw) as { error?: { message?: unknown } | string; message?: unknown };
    const m = typeof j.error === "string" ? j.error : typeof j.error?.message === "string" ? j.error.message : typeof j.message === "string" ? j.message : "";
    return m.slice(0, 300);
  } catch {
    return raw.replace(/\s+/g, " ").trim().slice(0, 200);
  }
}

/** chat/completions 응답 → 글·도구 부름 */
export function parseCompletion(raw: string): CompleteResult {
  let j: { choices?: { message?: { content?: unknown; tool_calls?: unknown }; finish_reason?: unknown }[] };
  try {
    j = JSON.parse(raw) as typeof j;
  } catch {
    throw new ModelError(tr("coreApi.modelAnswerNotJson"), false);
  }
  const c = j.choices?.[0];
  if (!c?.message) throw new ModelError(tr("coreApi.modelAnswerNoChoices"), false);
  const content = typeof c.message.content === "string" ? c.message.content : "";
  const toolCalls: ToolCall[] = [];
  if (Array.isArray(c.message.tool_calls))
    for (const t of c.message.tool_calls as { id?: unknown; function?: { name?: unknown; arguments?: unknown } }[]) {
      if (typeof t?.id !== "string" || typeof t.function?.name !== "string") continue;
      toolCalls.push({ id: t.id, type: "function", function: { name: t.function.name, arguments: typeof t.function.arguments === "string" ? t.function.arguments : "{}" } });
    }
  return { content, toolCalls, finishReason: typeof c.finish_reason === "string" ? c.finish_reason : null };
}
