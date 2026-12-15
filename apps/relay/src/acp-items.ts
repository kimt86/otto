// ACP session/update → OTTO 대화 칸(TranscriptItem — Claude 기록과 같은 모양, O-58). 순수 상태 + 함수라 시험이 실측 모양(fixtures)으로 돌린다.
// 모양 근거: agentclientprotocol.com prompt-turn·tool-calls·agent-plan(2026-12-15 읽음)과 agy 1.5.30 실측(scratchpad spike2 — 시험 자료 acp-agy.fixture.ts).
//   글 조각(agent_message_chunk·agent_thought_chunk)은 messageId 가 같고 바로 앞 칸이 같은 종류면 이어 붙인다(agy: messageId "step-1").
//   도구(tool_call → tool_call_update)는 toolCallId 로 한 칸(tool) + 끝나면 결과 칸(result). 실측: pending → (승인) → in_progress → failed/completed.
//   계획(plan)은 TodoWrite 꼴 도구 칸으로(웹의 할 일 요약 「a/b · 지금 하는 일」을 그대로 쓴다).
//   user_message_chunk 는 session/load 가 기록을 다시 흘릴 때만 온다(agy 실측 — 살아 있는 턴에서는 내가 보낸 글을 relay 가 직접 칸으로 넣는다).
import { randomBytes } from "node:crypto";
import { ACP_COMMANDS_MAX, ACP_INPUT_MAX, ACP_ITEMS_MAX, ACP_TEXT_MAX, type AcpCommand, type AcpItem, type TranscriptItem } from "@otto/shared";

type Json = Record<string, unknown>;
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const obj = (v: unknown): Json | undefined => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : undefined);
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

/** ContentBlock → 글(text 는 그대로, 그 밖은 자리 표시) */
export function blockText(b: unknown): string {
  const o = obj(b);
  if (!o) return "";
  switch (o.type) {
    case "text":
      return str(o.text) ?? "";
    case "image":
      return "[image]";
    case "audio":
      return "[audio]";
    case "resource_link":
      return str(o.name) ?? str(o.uri) ?? "";
    case "resource": {
      const r = obj(o.resource);
      return str(r?.text) ?? str(r?.uri) ?? "";
    }
    default:
      return "";
  }
}

/** 도구 결과 글: rawOutput(글이면 그대로, 아니면 JSON) → content(글·diff·terminal) */
export function toolResultText(t: Json): string {
  const raw = t.rawOutput;
  if (typeof raw === "string" && raw) return raw;
  if (raw !== undefined && raw !== null && typeof raw !== "string") return JSON.stringify(raw, null, 2);
  const content = Array.isArray(t.content) ? t.content : [];
  const parts: string[] = [];
  for (const c of content) {
    const o = obj(c);
    if (!o) continue;
    if (o.type === "content") parts.push(blockText(o.content));
    else if (o.type === "diff") parts.push(`${str(o.path) ?? ""}\n${str(o.newText) ?? ""}`);
    else if (o.type === "terminal") parts.push(`[terminal ${str(o.terminalId) ?? ""}]`);
  }
  return parts.filter(Boolean).join("\n\n");
}

/** 카드·도구 줄에 보일 입력: rawInput(agy 는 args 도) → JSON, 없으면 diff·위치 */
export function toolInputText(t: Json): string {
  const input = t.rawInput ?? t.args;
  if (input !== undefined && input !== null) return typeof input === "string" ? input : JSON.stringify(input, null, 2);
  const locs = Array.isArray(t.locations) ? t.locations.map((l) => str(obj(l)?.path)).filter(Boolean) : [];
  return locs.join("\n");
}

/** 승인 카드 본문(사람이 볼 것): 실행 명령 → 경로 + 바뀔 글(diff) → 입력 JSON */
export function permWhat(toolCall: Json): string {
  const input = obj(toolCall.rawInput) ?? obj(toolCall.args);
  const cmd = str(input?.command) ?? str(input?.Command) ?? str(input?.CommandLine);
  if (cmd) return cmd;
  const content = Array.isArray(toolCall.content) ? toolCall.content : [];
  const diff = content.map(obj).find((c) => c?.type === "diff");
  if (diff) return `${str(diff.path) ?? ""}\n\n${cut(str(diff.newText) ?? "", 1500)}`;
  return cut(toolInputText(toolCall), 2000);
}

interface ToolState {
  toolCallId: string;
  name: string;
  title: string;
  kind: string;
  status: string;
  raw: Json;
}

export interface AcpMeta {
  title?: string;
  modeId?: string;
  commands?: AcpCommand[];
  usage?: { used: number; size: number };
}

/**
 * 한 세션의 대화 칸. 바뀐 칸은 rev 가 오른다 — core 는 마지막으로 받은 rev 뒤의 칸만 받는다(acp.sync).
 * epoch 는 칸 묶음을 처음부터 다시 만들 때(되살리기 — session/load 가 기록을 다시 흘림) 바뀐다.
 */
export class AcpLog {
  epoch = AcpLog.newEpoch();
  rev = 0;
  private items: { ord: number; rev: number; item: TranscriptItem }[] = [];
  private byId = new Map<string, number>();
  private nextOrd = 0;
  private seq = 0;
  private readonly tools = new Map<string, ToolState>();
  /** 마지막 칸의 글 조각 열쇠(종류:messageId) — 같으면 이어 붙인다 */
  private lastKey: string | null = null;
  private planId: string | null = null;
  /** 지금 도는 도구 제목(진행 줄) */
  activity: string | null = null;
  /** 마지막 답 글 */
  lastMessage: string | null = null;
  readonly meta: AcpMeta = {};

  static newEpoch(): string {
    return randomBytes(6).toString("hex");
  }

  /** 칸을 비우고 판을 바꾼다(session/load 가 기록을 다시 흘리기 전) */
  reset(): void {
    this.epoch = AcpLog.newEpoch();
    this.rev = 0;
    this.items = [];
    this.byId.clear();
    this.nextOrd = 0;
    this.tools.clear();
    this.lastKey = null;
    this.planId = null;
    this.activity = null;
  }

  get size(): number {
    return this.items.length;
  }

  private id(prefix: string): string {
    return `${prefix}${++this.seq}`;
  }

  /** 칸 넣기·바꾸기(같은 id 면 그 자리에서 바꾼다) */
  private put(item: TranscriptItem): void {
    const rev = ++this.rev;
    const at = this.byId.get(item.id);
    if (at !== undefined) {
      const i = this.items.findIndex((x) => x.ord === at);
      if (i >= 0) {
        this.items[i] = { ord: at, rev, item };
        return;
      }
    }
    const ord = this.nextOrd++;
    this.byId.set(item.id, ord);
    this.items.push({ ord, rev, item });
    // 오래된 칸은 relay 에서만 버린다(core 는 이미 받은 것을 둔다)
    if (this.items.length > ACP_ITEMS_MAX) {
      const drop = this.items.splice(0, this.items.length - ACP_ITEMS_MAX);
      for (const d of drop) this.byId.delete(d.item.id);
    }
  }

  private last(): TranscriptItem | undefined {
    return this.items.at(-1)?.item;
  }

  /** rev 뒤에 바뀐 칸(차례대로) */
  since(rev: number): AcpItem[] {
    return this.items.filter((x) => x.rev > rev).map((x) => ({ ...x }));
  }

  /** 내가 보낸 글(살아 있는 턴) */
  addUser(text: string, images: { mime: string }[], at: string): void {
    this.lastKey = null;
    this.put({ kind: "user", id: this.id("u"), at, text: cut(text, ACP_TEXT_MAX), images: images.map((i) => ({ mime: i.mime })) });
  }

  addNotice(text: string, at: string): void {
    this.lastKey = null;
    this.put({ kind: "notice", id: this.id("n"), at, text: cut(text, 2000) });
  }

  /** 글 조각 이어 붙이기(답·생각·기록 재생의 내 말) */
  private chunk(kind: "assistant" | "thought" | "user", messageId: string | undefined, text: string, at: string): void {
    if (!text) return;
    const key = `${kind}:${messageId ?? ""}`;
    const last = this.last();
    if (last && last.kind === kind && this.lastKey === key) {
      const next = { ...last, text: cut(last.text + text, ACP_TEXT_MAX) } as TranscriptItem;
      this.put(next);
    } else {
      const prefix = kind === "assistant" ? "a" : kind === "thought" ? "h" : "u";
      const item: TranscriptItem = kind === "user" ? { kind, id: this.id(prefix), at, text: cut(text, ACP_TEXT_MAX), images: [] } : { kind, id: this.id(prefix), at, text: cut(text, ACP_TEXT_MAX) };
      this.put(item);
    }
    this.lastKey = key;
    if (kind === "assistant") {
      const l = this.last();
      if (l && l.kind === "assistant") this.lastMessage = l.text;
    }
  }

  /** 도구 칸(tool)과 끝났으면 결과 칸(result) */
  private tool(u: Json, at: string): void {
    const toolCallId = str(u.toolCallId);
    if (!toolCallId) return;
    const prev = this.tools.get(toolCallId);
    // tool_call_update 는 준 칸만 바꾼다(content 는 통째로 바꿈 — 규약)
    const raw: Json = { ...(prev?.raw ?? {}), ...Object.fromEntries(Object.entries(u).filter(([, v]) => v !== undefined && v !== null)) };
    const st: ToolState = {
      toolCallId,
      name: str(raw.name) ?? str(raw.kind) ?? "tool",
      title: str(raw.title) ?? prev?.title ?? "",
      kind: str(raw.kind) ?? "other",
      status: str(raw.status) ?? prev?.status ?? "pending",
      raw,
    };
    this.tools.set(toolCallId, st);
    this.lastKey = null;
    this.put({ kind: "tool", id: `t:${toolCallId}`, at, toolUseId: toolCallId, name: st.name, summary: cut(st.title || st.name, 300), input: cut(toolInputText(raw), ACP_INPUT_MAX) });
    if (st.status === "completed" || st.status === "failed") {
      const text = toolResultText(raw);
      this.put({ kind: "result", id: `r:${toolCallId}`, at, toolUseId: toolCallId, text: cut(text, ACP_TEXT_MAX), isError: st.status === "failed", ...(text.length > ACP_TEXT_MAX ? { truncated: text.length } : {}) });
    }
    this.activity = this.running()?.title ?? null;
  }

  /** 아직 끝나지 않은 도구(마지막 것) */
  private running(): ToolState | undefined {
    let r: ToolState | undefined;
    for (const t of this.tools.values()) if (t.status === "pending" || t.status === "in_progress") r = t;
    return r;
  }

  /** 계획(plan) → TodoWrite 꼴 칸. 앞 칸이 같은 계획이면 그 자리에서 바꾼다 */
  private plan(u: Json, at: string): void {
    const entries = Array.isArray(u.entries) ? u.entries : [];
    const todos = entries
      .map(obj)
      .filter((e): e is Json => !!e && typeof e.content === "string")
      .map((e) => ({ content: cut(String(e.content), 300), status: e.status === "completed" || e.status === "in_progress" ? e.status : "pending" }));
    const last = this.last();
    const reuse = this.planId && (last?.id === `t:${this.planId}` || last?.id === `r:${this.planId}`);
    const pid = reuse ? this.planId! : this.id("plan");
    this.planId = pid;
    this.lastKey = null;
    this.put({ kind: "tool", id: `t:${pid}`, at, toolUseId: pid, name: "TodoWrite", summary: "plan", input: cut(JSON.stringify({ todos }), ACP_INPUT_MAX) });
    this.put({ kind: "result", id: `r:${pid}`, at, toolUseId: pid, text: "", isError: false });
  }

  /** 승인 요청에 실린 도구(agy 는 그 전에 tool_call 을 보내지만, 아닌 에이전트도 있으니 같은 길로) */
  permTool(toolCall: Json, at: string): void {
    this.tool(toolCall, at);
  }

  /** 멈추기 뒤 끝나지 않은 도구는 실패로(규약: 클라이언트가 cancelled 로 표시해도 된다) */
  cancelRunning(at: string, why: string): void {
    for (const t of this.tools.values()) {
      if (t.status !== "pending" && t.status !== "in_progress") continue;
      this.tool({ toolCallId: t.toolCallId, status: "failed", rawOutput: why }, at);
    }
    this.activity = null;
  }

  /** session/update 하나. 대화 칸이 바뀌었으면 true, 세션 값(meta)만 바뀌었으면 "meta", 모르는 것은 false */
  apply(update: unknown, at: string): boolean | "meta" {
    const u = obj(update);
    if (!u) return false;
    switch (u.sessionUpdate) {
      case "agent_message_chunk":
        this.chunk("assistant", str(u.messageId), blockText(u.content), at);
        return true;
      case "agent_thought_chunk":
        this.chunk("thought", str(u.messageId), blockText(u.content), at);
        return true;
      case "user_message_chunk":
        this.chunk("user", str(u.messageId), blockText(u.content), at);
        return true;
      case "tool_call":
      case "tool_call_update":
        this.tool(u, at);
        return true;
      case "plan":
        this.plan(u, at);
        return true;
      case "session_info_update": {
        const title = str(u.title);
        if (title) this.meta.title = title;
        return "meta";
      }
      case "current_mode_update": {
        const m = str(u.currentModeId);
        if (m) this.meta.modeId = m;
        return "meta";
      }
      case "available_commands_update": {
        const list = Array.isArray(u.availableCommands) ? u.availableCommands : [];
        this.meta.commands = list
          .map(obj)
          .filter((c): c is Json => !!c && typeof c.name === "string" && /^[\w.:-]{1,60}$/.test(c.name as string))
          .slice(0, ACP_COMMANDS_MAX)
          .map((c) => {
            const hint = str(obj(c.input)?.hint);
            return { name: c.name as string, ...(str(c.description) ? { description: cut(str(c.description)!, 300) } : {}), ...(hint ? { hint: cut(hint, 100) } : {}) };
          });
        return "meta";
      }
      case "usage_update": {
        const used = u.used;
        const size = u.size;
        if (typeof used === "number" && typeof size === "number" && size > 0) this.meta.usage = { used: Math.max(0, Math.round(used)), size: Math.round(size) };
        return "meta";
      }
      default:
        return false;
    }
  }
}
