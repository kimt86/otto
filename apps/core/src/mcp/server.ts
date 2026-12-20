// 원격 MCP 서버(2026-12-07 사용자 「테오가 모모 실시간 듣기에 붙어 회의하면서 작업」, OTTO 로 복사 U45) — machine 리스너 /mcp(otto-api.akadia.app, Access 없음).
//   - 전송: MCP Streamable HTTP 의 상태 없는 쪽만 — POST 한 번에 JSON-RPC 하나(또는 배열) → application/json. 세션 번호·SSE 없음, GET·DELETE 는 405.
//     SDK(@modelcontextprotocol/sdk)는 쓰지 않았다: 필요한 것이 initialize·ping·tools/list·tools/call 넷뿐이고 의존성을 늘리지 않으려고.
//   - 인증: Authorization: Bearer <토큰>(설정 화면에서 만든 것, mcp/tokens.ts). 없거나 틀리면 401 빈 본문. IP 별로 실패가 잦으면 잠시 429.
//   - 여는 범위(읽기만): 실시간 자막·번역(화자) · 실시간 회의록(g2/live-notes.ts, 「회의록 쓰기」 켬일 때) · 지난 대화 목록·상세.
//     기기 화면 띄우기·설정 바꾸기는 열지 않는다.
//   - OTTO 더함(U45): 읽기 도구 todo_list·records_read 는 deps.extra 로 받는다(모듈이 할 일·기록 저장소를 감싸 넘김). 쓰기 도구는 두지 않는다 — 바깥에서 쓰는 길은 열지 않음(open-items).
//   - 감사 로그 mcp.call: 도구 이름·토큰 이름·결과 개수만(대화 글 없음). live_wait 는 25초마다 불리니 토큰마다 모아 AUDIT_FLUSH_MS 에 한 줄.
//   - O-75(2026-12-20 사용자 「보고 + OTTO에게 말하기 + 프로젝트 지시」 · 「OAuth 더하기 + 로컬 CLI」): 위 「쓰기 도구는 두지 않는다」를 바꾼다.
//     토큰·OAuth 허가마다 범위 read|write. write 도구(McpExtraTool.scope "write")는 read 범위에는 목록에도 안 보이고, 부르면 HTTP 403
//     insufficient_scope(MCP 인가 규격 — 앱이 다시 허락받기를 할 수 있게). OAuth 접근 토큰(mcp/oauth.ts)도 같은 입구에서 받는다.
//     401 은 WWW-Authenticate 에 resource_metadata·scope 를 실어 바깥 앱이 OAuth 를 찾게 한다.
import { DEFAULT_TIME_ZONE, localDay, ownerTimeZone } from "@otto/shared/tz";
import type { Context, Hono } from "hono";
import type { ListenConversation, ListenSegment } from "../db/repo.ts";
import type { LiveFeed } from "../g2/live-feed.ts";
import type { LiveNotes } from "../g2/live-notes.ts";
import type { LiveSnapshot } from "../g2/service.ts";
import { t } from "../i18n.ts";
import { McpLiveBuffer, type McpItem } from "./live-buffer.ts";
import type { McpOAuth } from "./oauth.ts";
import type { McpCaller, McpTokenStore } from "./tokens.ts";
import { maskNumbers } from "../mask.ts";

/** 도구 설명의 날짜 말 — 주인 시간대가 서울이면 옛 글 그대로(비서가 보는 글이 바뀌지 않게), 아니면 그 시간대 이름 */
export const datesWord = (seoul: string, other: (tz: string) => string): string => (ownerTimeZone() === DEFAULT_TIME_ZONE ? seoul : other(ownerTimeZone()));

export const MCP_PATH = "/mcp";
export const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
export const WAIT_MAX_SEC = 25;
export const WAIT_DEFAULT_SEC = 20;
export const BODY_MAX = 64 * 1024;
/** IP 별 인증 실패: FAIL_WINDOW_MS 안에 FAIL_MAX 번이면 BLOCK_MS 동안 429 */
export const FAIL_WINDOW_MS = 10 * 60_000;
export const FAIL_MAX = 20;
export const BLOCK_MS = 10 * 60_000;
export const AUDIT_FLUSH_MS = 5 * 60_000;
/** 기기 종류(g2/service.ts MicKind — hello 의 kind, 옛 hello 는 build·shell·웹 마이크 ID 로) → 도구가 내는 source */
const SOURCE = { glasses: "glasses", phone: "phone-mic", external: "external" } as const;
const source = (d: { kind?: keyof typeof SOURCE }) => SOURCE[d.kind ?? "glasses"] ?? "glasses";

/** G2Service 에서 쓰는 것만(시험에서 가짜로 바꾸기 쉽게) */
export interface McpG2 {
  liveFeed: Pick<LiveFeed, "subscribe">;
  liveSnapshot(): LiveSnapshot;
  liveNotesOn(): boolean | null;
  translateOn(): boolean;
  liveNotes(deviceId: string): LiveNotes | null;
  devices(): { id: string }[];
  listConversations(day: string): (ListenConversation & { preview: string })[];
  conversation(id: number): { conversation: ListenConversation; segments: ListenSegment[] } | null;
}

/** 도구를 부른 쪽과 끊김 신호(O-75 — 쓰기 도구가 감사 로그·알림에 누가 했나를 적는다) */
export interface McpCallCtx {
  caller: McpCaller;
  signal?: AbortSignal;
}

/** OTTO 더한 도구(U45 읽기 · O-75 쓰기) — 정의 + 실행. scope "write" 면 write 범위 토큰만 보고 부른다 */
export interface McpExtraTool {
  def: { name: string; description: string; inputSchema: Record<string, unknown>; annotations: Record<string, unknown> };
  scope?: "write";
  /**
   * O-75 에 새로 연 보고 도구(otto_today·otto_schedule·otto_projects·otto_session·otto_pending). O-75 전에 만든 토큰(legacy)에는 보이지 않는다 —
   * 옛 토큰이 말없이 더 많은 것(세션 기록·카드·일정)을 읽게 되지 않게. 새로 만든 토큰·OAuth 허가만.
   */
  report?: true;
  /** ctx: 서버가 늘 넘긴다(옛 읽기 도구·시험은 빼고 부른다) */
  run(args: Record<string, unknown>, ctx?: McpCallCtx): { data: Json; count: number } | Promise<{ data: Json; count: number }>;
}

/** 이 연결이 이 도구를 볼·부를 수 있나 — 안 되면 까닭 */
export function allowed(x: Pick<McpExtraTool, "scope" | "report">, who: McpCaller): string | null {
  if (x.scope === "write" && who.scope !== "write") return "This tool needs the write scope";
  if (x.report && who.legacy) return "This token was made before the report tools existed and keeps its old tool set. Make a new token in OTTO › Settings › Connections › MCP to use this tool.";
  return null;
}

export interface McpDeps {
  /** 더한 읽기 도구(todo_list·records_read) */
  extra?: McpExtraTool[];
  g2: McpG2;
  tokens: McpTokenStore;
  /** OAuth 접근 토큰 확인(O-75). 없으면 설정 화면 토큰만 */
  oauth?: McpOAuth;
  audit: (actor: string, action: string, target: string, detail: unknown) => void;
  now?: () => number;
  log?: (m: string) => void;
  version?: string;
  /** 시험용(타이머 바꾸기) */
  buffer?: McpLiveBuffer;
}

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
interface RpcReq {
  jsonrpc?: unknown;
  id?: unknown;
  method?: unknown;
  params?: unknown;
}
class RpcError extends Error {
  readonly code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

const kstDay = (ms: number) => localDay(ms);
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

export const TOOLS = [
  {
    name: "live_status",
    description:
      // i18n-ignore — MCP(바깥 AI)에 주는 영어 글. 「」 안 한국어는 앱 화면 이름(open-items O-51 ②-2b: 영어 화면 이름이 정해지면 바꿈)
      "OTTO live listening status: whether a device (smart glasses, the phone mic or an external tool — source glasses|phone-mic|external; only one device sends audio at a time) is connected and listening now, mic on/off, the time of the last audio frame, the open conversation (id, start, last line), and whether 「회의록 쓰기」 (live meeting notes) and translation are on. Call this first.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { title: "Live status", ...READ_ONLY },
  },
  {
    name: "live_transcript",
    description:
      "Recent final captions of the open conversation (speaker label, language, text, and Korean translation for foreign speech), plus what is being said right now (speaking, not final). Returns a cursor: pass it to live_wait to receive only what comes next. Speaker labels are per-recognition-stream numbers, not names.",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 300, default: 40, description: "How many recent final lines per device (default 40)." } },
      additionalProperties: false,
    },
    annotations: { title: "Live transcript", ...READ_ONLY },
  },
  {
    name: "live_wait",
    description:
      `Long-poll for new live events after a cursor: new final captions, translations, and live meeting-notes updates. Waits up to wait_sec (max ${WAIT_MAX_SEC}) and returns as soon as something new arrives (timedOut: true if nothing came). Always continue with the returned cursor. If reset is set ("expired": the cursor fell out of the ~10 minute buffer, "restarted": the server or its buffer restarted), events were missed — call live_transcript to resync. The live buffer stays subscribed for 5 minutes after your last call.`,
    inputSchema: {
      type: "object",
      properties: {
        cursor: { type: "string", description: "Cursor from live_transcript / live_wait / live_status. Omit to start from now." },
        wait_sec: { type: "integer", minimum: 0, maximum: WAIT_MAX_SEC, default: WAIT_DEFAULT_SEC, description: `Seconds to wait for something new (0–${WAIT_MAX_SEC}).` },
      },
      additionalProperties: false,
    },
    annotations: { title: "Wait for live events", ...READ_ONLY, idempotentHint: false },
  },
  {
    name: "live_notes",
    description:
      // i18n-ignore — MCP(바깥 AI)에 주는 영어 글. 「」 안 한국어는 앱 화면 이름(open-items O-51 ②-2b: 영어 화면 이름이 정해지면 바꿈)
      "Current live meeting notes / conversation notes (kind meeting|talk, title, summary, topics with points, decisions, todos, open questions), written every ~30 s by a small model while 「회의록 쓰기」 is on. If it is off, says so — only the user can turn it on in the OTTO app (실시간 보기 → 기록 panel → 「회의록 쓰기」 switch); this server cannot change settings.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { title: "Live meeting notes", ...READ_ONLY },
  },
  {
    name: "conversations_list",
    // 게터: 주인 시간대를 부를 때마다 읽는다(목록을 내줄 때 JSON 으로 옮긴다)
    get description() {
      // i18n-ignore — MCP(바깥 AI)에 주는 영어 글. 「」 안 한국어는 앱 화면 이름(open-items O-51 ②-2b: 영어 화면 이름이 정해지면 바꿈)
      return `Past listened conversations (the 「들은 것」 space), newest first: id, device, start/end, status, line and character counts, keep/discard decision, and a preview (first line). Dates are ${datesWord("Korean dates (Asia/Seoul)", (tz) => `local dates in ${tz}`)}.`;
    },
    inputSchema: {
      type: "object",
      properties: {
        from: {
          type: "string",
          get description() {
            return `First day, YYYY-MM-DD (${datesWord("Korean date", (tz) => `local date in ${tz}`)}). Default: today.`;
          },
        },
        to: { type: "string", description: "Last day, YYYY-MM-DD, at most 31 days after from. Default: same as from." },
        limit: { type: "integer", minimum: 1, maximum: 200, default: 50 },
      },
      additionalProperties: false,
    },
    annotations: { title: "List conversations", ...READ_ONLY },
  },
  {
    name: "conversation_get",
    description: "One past conversation with its lines (time, speaker label, language, text). Long conversations are paged with offset/limit; next_offset is set when more lines remain.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "integer", description: "Conversation id from conversations_list or live_status." },
        offset: { type: "integer", minimum: 0, default: 0 },
        limit: { type: "integer", minimum: 1, maximum: 2000, default: 500 },
      },
      required: ["id"],
      additionalProperties: false,
    },
    annotations: { title: "Get conversation", ...READ_ONLY },
  },
] as const;

const INSTRUCTIONS =
  "OTTO is the user's personal assistant app. Reports: otto_today (today's schedule, plan, to-dos, briefing, projects), otto_schedule (calendar for a date range), otto_projects (projects and their Claude Code sessions), otto_session (one session's recent transcript), otto_pending (cards waiting for the user — you can list them, only the user can answer them in the OTTO app). " +
  "With a write-scope token: otto_say (talk to OTTO itself — it keeps its own confirmation rules; continue with otto_reply_wait if it takes long), project_dispatch / session_send (instruct the user's Claude Code project sessions), todo_add / todo_done. Every write is shown to the user in OTTO. " +
  "Live listening: live_status → live_transcript (gives a cursor) → repeat live_wait(cursor). live_notes for running meeting notes; conversations_list / conversation_get for past ones. Also todo_list, records_read, sources_search, pages_*. Times are ISO 8601 (UTC); dates are the owner's local dates.";

/** IP 별 인증 실패 세기 */
export class FailLimiter {
  private readonly m = new Map<string, { fails: number[]; until: number }>();
  private readonly now: () => number;
  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  blockedFor(ip: string): number {
    const e = this.m.get(ip);
    const left = e ? e.until - this.now() : 0;
    return left > 0 ? left : 0;
  }

  fail(ip: string): boolean {
    const now = this.now();
    const e = this.m.get(ip) ?? { fails: [], until: 0 };
    e.fails = e.fails.filter((t) => now - t < FAIL_WINDOW_MS);
    e.fails.push(now);
    let blocked = false;
    if (e.fails.length >= FAIL_MAX) {
      e.until = now + BLOCK_MS;
      e.fails = [];
      blocked = true;
    }
    this.m.delete(ip);
    this.m.set(ip, e);
    // 너무 많이 쌓이면 오래된 것부터
    while (this.m.size > 1000) this.m.delete(this.m.keys().next().value as string);
    return blocked;
  }
}

export class McpServer {
  readonly buffer: McpLiveBuffer;
  private readonly extra: McpExtraTool[];
  private readonly g2: McpG2;
  private readonly tokens: McpTokenStore;
  private readonly oauth: McpOAuth | null;
  private readonly audit: McpDeps["audit"];
  private readonly now: () => number;
  private readonly log: (m: string) => void;
  private readonly version: string;
  readonly limiter: FailLimiter;
  /** live_wait 감사 모음: 토큰 이름 → 부른 수·준 개수·시작 */
  private readonly waitAudit = new Map<string, { calls: number; count: number; since: number }>();

  constructor(d: McpDeps) {
    this.extra = d.extra ?? [];
    this.g2 = d.g2;
    this.tokens = d.tokens;
    this.oauth = d.oauth ?? null;
    this.audit = d.audit;
    this.now = d.now ?? Date.now;
    this.log = d.log ?? (() => {});
    this.version = d.version ?? "1.0.0";
    this.limiter = new FailLimiter(this.now);
    this.buffer = d.buffer ?? new McpLiveBuffer({ feed: d.g2.liveFeed, now: this.now, onRelease: () => this.flushWaitAudit(true) });
  }

  /** machine 앱에 /mcp 를 붙인다 */
  mount(app: Hono): void {
    const notAllowed = (c: Context) => c.body(null, 405, { Allow: "POST" });
    app.get(MCP_PATH, notAllowed);
    app.delete(MCP_PATH, notAllowed);
    app.post(MCP_PATH, (c) => this.handle(c));
  }

  /** 끄기 */
  close(): void {
    this.flushWaitAudit(true);
    this.buffer.release();
  }

  private async handle(c: Context): Promise<Response> {
    const ip = c.req.header("cf-connecting-ip") ?? c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
    const blocked = this.limiter.blockedFor(ip);
    if (blocked) return c.body(null, 429, { "Retry-After": String(Math.ceil(blocked / 1000)) });
    const token = /^Bearer\s+(\S+)\s*$/i.exec(c.req.header("authorization") ?? "")?.[1] ?? "";
    const who = this.tokens.verify(token) ?? this.oauth?.verify(token) ?? null;
    if (!who) {
      if (this.limiter.fail(ip)) {
        this.log(`MCP 인증 실패가 잦아 ${Math.round(BLOCK_MS / 60_000)}분 막음 ${ip}`);
        this.audit("mcp", "mcp.blocked", ip, { minutes: Math.round(BLOCK_MS / 60_000) });
      }
      return c.body(null, 401, { "WWW-Authenticate": this.challenge() });
    }
    const raw = await c.req.text().catch(() => "");
    if (raw.length > BODY_MAX) return send(c, rpcErr(null, -32600, t("coreAgent.mcpTooLarge")), 413);
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return send(c, rpcErr(null, -32700, "Parse error"), 400);
    }
    const signal = c.req.raw.signal;
    if (Array.isArray(body)) {
      if (!body.length) return send(c, rpcErr(null, -32600, "Invalid Request"), 400);
      const out = (await Promise.all(body.map((m) => this.one(m, who, signal)))).filter((r): r is Json => r !== null);
      return out.length ? send(c, out) : c.body(null, 202);
    }
    // 읽기 범위로 쓰기 도구를 부르면 HTTP 403 insufficient_scope(앱이 write 를 다시 허락받게 — MCP 인가 규격 Scope Challenge)
    const asked = body as RpcReq | null;
    if (who.scope !== "write" && asked && asked.method === "tools/call" && this.isWrite((asked.params as { name?: unknown } | undefined)?.name)) {
      this.audited(String((asked.params as { name?: unknown }).name), who, 0, true);
      return c.body(JSON.stringify(rpcErr(typeof asked.id === "string" || typeof asked.id === "number" ? asked.id : null, -32001, "This tool needs the write scope")), 403, {
        "Content-Type": "application/json",
        "WWW-Authenticate": this.challenge("insufficient_scope"),
      });
    }
    const r = await this.one(body, who, signal);
    return r === null ? c.body(null, 202) : send(c, r);
  }

  /** 401·403 머리: OAuth 가 붙었으면 찾기 문서 주소와 범위를 싣는다 */
  private challenge(error?: "insufficient_scope"): string {
    if (!this.oauth) return 'Bearer realm="otto"';
    return `Bearer realm="otto"${error ? `, error="${error}"` : ""}, resource_metadata="${this.oauth.resourceMetadataUrl}", scope="read write"`;
  }

  private isWrite(name: unknown): boolean {
    return typeof name === "string" && this.extra.some((x) => x.def.name === name && x.scope === "write");
  }

  /** 메시지 하나 → 응답(알림·응답이면 null) */
  private async one(m: unknown, who: McpCaller, signal: AbortSignal): Promise<Json | null> {
    if (!m || typeof m !== "object" || Array.isArray(m)) return rpcErr(null, -32600, "Invalid Request");
    const req = m as RpcReq;
    const id = typeof req.id === "string" || typeof req.id === "number" ? req.id : req.id === null ? null : undefined;
    // 클라이언트가 보낸 응답(result·error)·알림은 받기만
    if (typeof req.method !== "string") return id === undefined || "result" in req || "error" in req ? null : rpcErr(id, -32600, "Invalid Request");
    if (id === undefined) return null;
    try {
      const result = await this.method(req.method, req.params, who, signal);
      return { jsonrpc: "2.0", id, result };
    } catch (e) {
      if (e instanceof RpcError) return rpcErr(id, e.code, e.message);
      this.log(`MCP ${req.method} 실패: ${e instanceof Error ? e.message : String(e)}`);
      return rpcErr(id, -32603, "Internal error");
    }
  }

  private async method(method: string, params: unknown, who: McpCaller, signal: AbortSignal): Promise<Json> {
    const p = (params && typeof params === "object" && !Array.isArray(params) ? params : {}) as Record<string, unknown>;
    switch (method) {
      case "initialize": {
        const asked = typeof p.protocolVersion === "string" ? p.protocolVersion : "";
        return {
          protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0]!,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "otto-live", title: "OTTO", version: this.version },
          instructions: INSTRUCTIONS,
        };
      }
      case "ping":
        return {};
      case "tools/list":
        return { tools: JSON.parse(JSON.stringify([...TOOLS, ...this.extra.filter((x) => allowed(x, who) === null).map((x) => x.def)])) as Json };
      case "tools/call": {
        const name = typeof p.name === "string" ? p.name : "";
        const args = (p.arguments && typeof p.arguments === "object" && !Array.isArray(p.arguments) ? p.arguments : {}) as Record<string, unknown>;
        if (!TOOLS.some((t) => t.name === name) && !this.extra.some((x) => x.def.name === name)) throw new RpcError(-32602, `Unknown tool: ${name}`);
        if (this.isWrite(name) && who.scope !== "write") {
          this.audited(name, who, 0, true);
          return { content: [{ type: "text", text: "This tool needs a token with the write scope (allow writing for this connection in OTTO)." }], isError: true };
        }
        // 실시간 도구를 부를 때만 live-feed 구독을 걸고 늘린다(지난 대화만 보면 구독하지 않음)
        if (name.startsWith("live_")) this.buffer.touch();
        try {
          const { data, count } = await this.call(name, args, signal, who);
          this.audited(name, who, count);
          return { content: [{ type: "text", text: JSON.stringify(data) }], isError: false };
        } catch (e) {
          if (!(e instanceof ToolError)) throw e;
          this.audited(name, who, 0, true);
          return { content: [{ type: "text", text: e.message }], isError: true };
        }
      }
      default:
        throw new RpcError(-32601, `Method not found: ${method}`);
    }
  }

  private audited(tool: string, caller: McpCaller, count: number, error = false): void {
    const who = caller.name;
    if (tool !== "live_wait" || error) {
      this.audit("mcp", "mcp.call", tool, { tool, token: who, ...(caller.kind === "oauth" ? { via: "oauth" } : {}), count, ...(error ? { error: true } : {}) });
      return;
    }
    const now = this.now();
    const a = this.waitAudit.get(who) ?? { calls: 0, count: 0, since: now };
    a.calls++;
    a.count += count;
    this.waitAudit.set(who, a);
    this.flushWaitAudit(false);
  }

  private flushWaitAudit(all: boolean): void {
    const now = this.now();
    for (const [who, a] of this.waitAudit) {
      if (!all && now - a.since < AUDIT_FLUSH_MS) continue;
      this.audit("mcp", "mcp.call", "live_wait", { tool: "live_wait", token: who, count: a.count, calls: a.calls });
      this.waitAudit.delete(who);
    }
  }

  /** 도구 하나 → 돌려줄 자료와 결과 개수(감사 로그용) */
  async call(name: string, a: Record<string, unknown>, signal?: AbortSignal, caller: McpCaller = { id: "local", name: "local", scope: "read", kind: "token" }): Promise<{ data: Json; count: number }> {
    switch (name) {
      case "live_status":
        return this.status();
      case "live_transcript":
        return this.transcript(int(a.limit, 1, 300, 40));
      case "live_wait":
        return this.wait(typeof a.cursor === "string" ? a.cursor : null, int(a.wait_sec, 0, WAIT_MAX_SEC, WAIT_DEFAULT_SEC), signal);
      case "live_notes":
        return this.notes();
      case "conversations_list":
        return this.list(a);
      case "conversation_get":
        return this.get(a);
      default: {
        const x = this.extra.find((e) => e.def.name === name);
        if (!x) throw new ToolError(`Unknown tool: ${name}`);
        const no = allowed(x, caller);
        if (no) throw new ToolError(no);
        return x.run(a, { caller, ...(signal ? { signal } : {}) });
      }
    }
  }

  private status(): { data: Json; count: number } {
    const snap = this.g2.liveSnapshot();
    const devices = snap.devices.map((d) => ({
      deviceId: d.deviceId,
      source: source(d),
      connectedAt: d.connectedAt,
      micOn: d.micOn,
      lastAudioAt: d.lastFrameAt,
      glassesLink: d.glasses,
      conversation: d.conversation ? { id: d.conversation.id, startedAt: d.conversation.startedAt, lastLineAt: d.conversation.endedAt } : null,
    }));
    const on = this.g2.liveNotesOn();
    return {
      data: {
        now: snap.at,
        listening: devices.some((d) => d.micOn !== false),
        devices,
        liveNotes: on === null ? "unavailable" : on ? "on" : "off",
        translation: this.g2.translateOn() ? "on" : "off",
        cursor: this.buffer.head(),
      },
      count: devices.length,
    };
  }

  private transcript(limit: number): { data: Json; count: number } {
    const snap = this.g2.liveSnapshot();
    const speaking = this.speaking();
    let count = 0;
    const devices = snap.devices.map((d) => {
      const lines = d.captions.slice(-limit).map((c) => line(c));
      count += lines.length;
      const s = speaking.filter((x) => x.deviceId === d.deviceId).map(({ deviceId: _d, ...x }) => x);
      return {
        deviceId: d.deviceId,
        source: source(d),
        conversation: d.conversation ? { id: d.conversation.id, startedAt: d.conversation.startedAt, lastLineAt: d.conversation.endedAt } : null,
        lines,
        speaking: s[0] ?? null,
      };
    });
    return {
      data: {
        now: snap.at,
        cursor: this.buffer.head(),
        devices,
        ...(devices.length ? {} : { message: "No device is connected right now (nothing is being listened to). Past conversations: conversations_list." }),
      },
      count,
    };
  }

  private async wait(cursor: string | null, sec: number, signal?: AbortSignal): Promise<{ data: Json; count: number }> {
    const r = await this.buffer.wait(cursor, sec * 1000, signal).catch((e: unknown) => {
      throw new ToolError(`${e instanceof Error ? e.message : String(e)} — try again in a few seconds`);
    });
    const caps = r.items.filter((i): i is Extract<McpItem, { t: "caption" }> => i.t === "caption");
    const inThis = new Set(caps.map((c) => `${c.deviceId}|${c.id}|${c.at}`));
    // 같은 자막의 번역이 여러 번(quick → polished) 오면 마지막 것만
    const tr = new Map<string, Extract<McpItem, { t: "translation" }>>();
    for (const i of r.items) if (i.t === "translation" && !inThis.has(`${i.deviceId}|${i.id}|${i.at}`)) tr.set(`${i.deviceId}|${i.id}|${i.at}`, i);
    const notes = new Map<string, LiveNotes | null>();
    for (const i of r.items) if (i.t === "notes") notes.set(i.deviceId, i.notes);
    const data: Record<string, Json> = {
      cursor: r.cursor,
      timedOut: r.timedOut,
      captions: caps.map((c) => ({ deviceId: c.deviceId, ...line(c) })),
      translations: [...tr.values()].map((t) => ({ deviceId: t.deviceId, at: t.at, translation: t.translation })),
      speaking: this.speaking() as unknown as Json,
    };
    if (notes.size) data.notes = [...notes].map(([deviceId, n]) => ({ deviceId, notes: n ? notesJson(n) : null }));
    if (r.reset) data.reset = r.reset;
    if (r.reset)
      data.message =
        r.reset === "expired"
          ? "Your cursor fell out of the live buffer (about 10 minutes): some events were missed. Call live_transcript to resync, then continue with the new cursor."
          : r.reset === "restarted"
            ? "The live buffer restarted (server restart, or nobody polled for 5 minutes): events in between were missed. Call live_transcript to resync."
            : "Unknown cursor. Returned the current buffer; continue with the new cursor.";
    return { data, count: caps.length + tr.size + notes.size };
  }

  private notes(): { data: Json; count: number } {
    const on = this.g2.liveNotesOn();
    if (on === null) return { data: { liveNotes: "unavailable", notes: [], message: "Live meeting notes are not available on this OTTO server." }, count: 0 };
    const notes = this.g2
      .devices()
      .map((d) => ({ deviceId: d.id, n: this.g2.liveNotes(d.id) }))
      .filter((x): x is { deviceId: string; n: LiveNotes } => !!x.n)
      .map((x): Json => ({ deviceId: x.deviceId, ...notesJson(x.n) }));
    return {
      data: {
        liveNotes: on ? "on" : "off",
        notes,
        ...(on
          ? notes.length
            ? {}
            // i18n-ignore — MCP(바깥 AI)에 주는 영어 글. 「」 안 한국어는 앱 화면 이름(open-items O-51 ②-2b: 영어 화면 이름이 정해지면 바꿈)
            : { message: "「회의록 쓰기」 is on, but there are no notes yet (they start after about 4 lines of an open conversation and update every ~30 s)." }
          : {
              message:
                // i18n-ignore — MCP(바깥 AI)에 주는 영어 글. 「」 안 한국어는 앱 화면 이름(open-items O-51 ②-2b: 영어 화면 이름이 정해지면 바꿈)
                "「회의록 쓰기」 (live meeting notes) is off, so notes are not being written" +
                (notes.length ? " (the notes below are from earlier and are not updating)" : "") +
                // i18n-ignore — MCP(바깥 AI)에 주는 영어 글. 「」 안 한국어는 앱 화면 이름(open-items O-51 ②-2b: 영어 화면 이름이 정해지면 바꿈)
                ". Only the user can turn it on: OTTO app → 실시간 보기 → 기록 panel → 「회의록 쓰기」 switch. This MCP server cannot change settings.",
            }),
      },
      count: notes.length,
    };
  }

  private list(a: Record<string, unknown>): { data: Json; count: number } {
    const today = kstDay(this.now());
    const from = typeof a.from === "string" ? a.from : today;
    const to = typeof a.to === "string" ? a.to : from;
    if (!DAY_RE.test(from) || !DAY_RE.test(to)) throw new ToolError("from/to must be YYYY-MM-DD");
    const f = Date.parse(`${from}T00:00:00Z`);
    const t = Date.parse(`${to}T00:00:00Z`);
    if (!Number.isFinite(f) || !Number.isFinite(t) || t < f) throw new ToolError("to must be the same day as from or later");
    if ((t - f) / 86_400_000 > 31) throw new ToolError("At most 31 days per call");
    const limit = int(a.limit, 1, 200, 50);
    const out: Json[] = [];
    let total = 0;
    for (let ms = t; ms >= f; ms -= 86_400_000) {
      const list = this.g2.listConversations(new Date(ms).toISOString().slice(0, 10));
      total += list.length;
      for (const c of list) {
        if (out.length >= limit) continue;
        out.push({
          id: c.id,
          deviceId: c.deviceId,
          startedAt: c.startedAt,
          endedAt: c.endedAt,
          status: c.status,
          lines: c.segments,
          chars: c.chars,
          decision: c.label ?? c.decision,
          preview: c.preview,
        });
      }
    }
    return { data: { from, to, total, conversations: out, ...(total > out.length ? { truncated: true } : {}) }, count: out.length };
  }

  private get(a: Record<string, unknown>): { data: Json; count: number } {
    const id = typeof a.id === "number" ? a.id : typeof a.id === "string" ? Number(a.id) : NaN;
    if (!Number.isInteger(id) || id <= 0) throw new ToolError("id must be a positive integer");
    const r = this.g2.conversation(id);
    if (!r) throw new ToolError(`No conversation with id ${id}`);
    const offset = int(a.offset, 0, 1_000_000, 0);
    const limit = int(a.limit, 1, 2000, 500);
    const segs = r.segments.slice(offset, offset + limit);
    const c = r.conversation;
    return {
      data: {
        conversation: { id: c.id, deviceId: c.deviceId, startedAt: c.startedAt, endedAt: c.endedAt, status: c.status, lines: r.segments.length, decision: c.label ?? c.decision },
        offset,
        lines: segs.map((s) => ({ at: s.startAt, ...(s.speaker ? { speaker: s.speaker } : {}), ...(s.lang ? { lang: s.lang } : {}), text: maskNumbers(s.text) })),
        ...(offset + segs.length < r.segments.length ? { next_offset: offset + segs.length } : {}),
      },
      count: segs.length,
    };
  }

  private speaking() {
    return this.buffer.speakingNow().map((s) => ({
      deviceId: s.deviceId,
      at: s.at,
      ...(s.speaker ? { speaker: s.speaker } : {}),
      ...(s.lang ? { lang: s.lang } : {}),
      text: maskNumbers(s.text),
      ...(s.translation ? { translation: maskNumbers(s.translation) } : {}),
    }));
  }
}

export class ToolError extends Error {}

function send(c: Context, v: Json, status: 200 | 400 | 413 = 200): Response {
  return c.body(JSON.stringify(v), status, { "Content-Type": "application/json" });
}

function rpcErr(id: string | number | null, code: number, message: string): Json {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function int(v: unknown, min: number, max: number, def: number): number {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

function line(c: { at: string; text: string; speaker?: string; lang?: string; ko?: string; translation?: string }): Record<string, Json> {
  const tr = c.translation ?? c.ko;
  return { at: c.at, ...(c.speaker ? { speaker: c.speaker } : {}), ...(c.lang ? { lang: c.lang } : {}), text: maskNumbers(c.text), ...(tr ? { translation: maskNumbers(tr) } : {}) };
}

function notesJson(n: LiveNotes): Record<string, Json> {
  return {
    conversationId: n.conversationId,
    kind: n.kind,
    title: n.title,
    summary: n.summary,
    topics: n.topics,
    decisions: n.decisions,
    todos: n.todos as unknown as Json,
    questions: n.questions,
    startedAt: n.startedAt,
    updatedAt: n.at,
    lines: n.lines,
    ended: n.ended,
  };
}
