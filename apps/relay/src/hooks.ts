// Claude Code http hook 수신 (127.0.0.1 에서만).
// 권한 요청(PermissionRequest)은 core 의 결정이 올 때까지 응답을 붙잡아 둔다. 그동안 터미널 대화상자도 떠 있어서,
// 사용자가 터미널에서 먼저 답하면 Claude Code 가 연결을 닫는다 → 그것으로 "터미널에서 결정됨"을 안다(D-08 실측).
// core 와 끊겨도 놓지 않는다: 다시 붙으면 relay main 이 resendHeld 로 같은 요청을 다시 보내 카드가 다시 뜬다(사용자 10-27).
// 나머지 이벤트는 바로 빈 응답(= 결정 없음)을 주고 버퍼에 쌓는다.
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { AskQuestion, HookName, type AskAnswers, type HerdrStatus, type HookEvent, type PermRequest } from "@otto/shared";
import { unwrapPasted } from "./transcript.ts";
import { t as tr } from "./i18n.ts";

/** 화면에 보일 앞부분만 보낸다 */
export const cut = (s: unknown, n: number): string | undefined =>
  typeof s === "string" ? (s.length > n ? `${s.slice(0, n)}…` : s) : undefined;

/** 요청·마지막 답은 사실상 자르지 않는다(대화 전체는 기록 파일에서 따로 읽는다). 버퍼 파일이 터무니없이 커지지 않게만. */
const EVENT_TEXT_MAX = 200_000;

const PANE_RE = /^w[0-9A-Za-z]+:p[0-9A-Za-z]+$/;

export function paneFrom(header: string | undefined): string | null {
  return header && PANE_RE.test(header) ? header : null;
}

/** hook 입력 → 이벤트. 모으지 않는 hook 이면 null. */
/** CLAUDE_CODE_ENTRYPOINT 가 sdk-cli(claude -p)·sdk-ts·sdk-py 같은 자동 실행인가. 없거나 cli 등이면 아니다(옛 hook 설정 포함) */
export function isAutomated(header: string | string[] | undefined): boolean {
  const v = Array.isArray(header) ? header[0] : header;
  return !!v && v.trim().startsWith("sdk");
}

export function toHookEvent(body: Record<string, unknown>, pane: string | null): HookEvent | null {
  const name = HookName.safeParse(body.hook_event_name);
  const sessionId = typeof body.session_id === "string" ? body.session_id : "";
  if (!name.success || !sessionId) return null;
  const ev: HookEvent = { hook: name.data, sessionId, pane, cwd: typeof body.cwd === "string" ? body.cwd : null };
  const put = <K extends keyof HookEvent>(k: K, v: HookEvent[K] | undefined) => {
    if (v !== undefined) ev[k] = v;
  };
  switch (name.data) {
    case "UserPromptSubmit":
      // 붙여넣기 감싸개는 벗긴다(transcript.ts unwrapPasted)
      put("prompt", cut(typeof body.prompt === "string" ? unwrapPasted(body.prompt) : body.prompt, EVENT_TEXT_MAX));
      break;
    case "Stop":
      put("lastMessage", cut(body.last_assistant_message, EVENT_TEXT_MAX));
      put("background", backgroundOf(body.background_tasks));
      break;
    case "SessionStart":
      put("source", cut(body.source, 40));
      put("title", cut(body.session_title, 200));
      break;
    case "Notification":
      put("notificationType", cut(body.notification_type, 60));
      put("message", cut(body.message, 500));
      break;
    case "StopFailure":
      // error 는 종류만(invalid_request 등)이라 자세한 글도 붙인다 — 로그인 문제 판단(core accounts.ts)이 글을 본다
      put("error", cut([body.error ?? body.error_type ?? body.message, body.error_details, body.last_assistant_message].filter((v) => typeof v === "string" && v).join(" · "), 500));
      break;
    case "SubagentStart":
    case "SubagentStop":
      // agent_id·agent_type(Claude Code hooks 문서, 2.1.306 실행 파일). 설명은 relay main 이 meta.json 에서 붙인다
      if (typeof body.agent_id !== "string" || !body.agent_id) return null;
      put("agentId", body.agent_id.slice(0, 100));
      put("agentType", cut(body.agent_type, 99) || undefined);
      break;
    case "SessionEnd":
      break;
  }
  return ev;
}

/** Stop 의 background_tasks → 종류·상태·설명만(명령 전체 등은 안 보냄). 배열이 아니면 없음(예전 Claude Code). */
export function backgroundOf(v: unknown): HookEvent["background"] {
  if (!Array.isArray(v)) return undefined;
  return v.slice(0, 50).flatMap((t) => {
    if (!t || typeof t !== "object") return [];
    const o = t as Record<string, unknown>;
    if (typeof o.type !== "string" || typeof o.status !== "string") return [];
    const description = cut(o.description, 300);
    return [{ type: o.type.slice(0, 40), status: o.status.slice(0, 40), ...(description ? { description } : {}) }];
  });
}

/**
 * 권한 요청 hook 의 응답 본문. updatedInput 이 있으면 도구 입력을 그것으로 바꿔 허용한다.
 * AskUserQuestion 은 원래 입력에 answers(질문 글 → 고른 보기)를 붙여 돌려주면 그 답으로 끝난다
 * (문서는 PreToolUse 로 설명하지만 PermissionRequest 에서도 같은 모양으로 됨 — 2026-10-18 2.1.302 실측).
 */
export function decisionBody(behavior: "allow" | "deny", message?: string, updatedInput?: Record<string, unknown>): string {
  return JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PermissionRequest",
      // i18n-ignore — 거절 까닭은 Claude Code(모델)에게 가는 글
      decision: behavior === "deny" ? { behavior, message: message ?? "OTTO 웹에서 거절함" } : { behavior, ...(updatedInput ? { updatedInput } : {}) },
    },
  });
}

/** AskUserQuestion 입력에서 질문만 꺼낸다(모양이 다르면 없음) */
export function questionsOf(toolName: unknown, input: Record<string, unknown>): AskQuestion[] | undefined {
  if (toolName !== "AskUserQuestion" || !Array.isArray(input.questions)) return undefined;
  const qs = input.questions.map((q) => AskQuestion.safeParse(q));
  return qs.every((q) => q.success) ? qs.map((q) => q.data!) : undefined;
}

export interface HookSink {
  event(ev: HookEvent): void;
  permRequest(r: PermRequest): void;
  permClosed(reqId: string, reason: "terminal" | "timeout"): void;
  /** hook 이 실어 온 지금 권한 모드 */
  mode?(sessionId: string, mode: string): void;
}

interface Held {
  res: ServerResponse;
  timer: NodeJS.Timeout;
  sessionId: string;
  /** PostToolUse 와 짝짓기용: 도구 이름 + 입력 전체 */
  toolKey: string;
  /** 원래 도구 입력(답을 붙여 돌려줄 때) */
  input: Record<string, unknown>;
  /** core 에 보낸 요청(다시 붙으면 그대로 다시 보낸다) */
  req: PermRequest;
  /** 이 요청이 온 뒤 터미널에 창이 떠 있는 것을 봤나 — 본 적이 있어야 「사라졌다」고 할 수 있다 */
  seen: boolean;
}

/**
 * 이 hook 이 오면 남아 있던 권한 요청이 터미널에서 결정됐을 수 있다(No·Esc 는 따로 알려 주는 hook 이 없다).
 * 확실하지는 않다(O-104): 허락 창이 떠 있는 채 새 글을 보내면 글은 대기열에 들어가고 UserPromptSubmit 만 온다.
 * 백그라운드 서브 에이전트의 창이 떠 있어도 본 차례의 Stop 은 온다 → 창이 아직 떠 있는지 보고(asking) 없을 때만 닫는다.
 */
const TURN_OVER = new Set(["Stop", "StopFailure", "UserPromptSubmit"]);
/** 도구가 실행됨(터미널에서 허용됨). relay 안에서만 쓰고 core 로는 보내지 않는다. */
const TOOL_RAN = new Set(["PostToolUse", "PostToolUseFailure"]);
/** 창이 안 보일 때 다시 보기까지 — 화면을 새로 그리는 사이거나 다음 창으로 넘어가는 사이일 수 있다 */
export const GONE_RECHECK_MS = 1_500;
const toolKey = (body: Record<string, unknown>) => `${String(body.tool_name)}\n${JSON.stringify(body.tool_input ?? null)}`;

export class HookServer {
  private readonly sink: HookSink;
  /** 권한 요청을 붙잡아 두는 시간. Claude Code 의 hook timeout 보다 조금 짧게 — 시간 초과를 relay 가 먼저 알도록. */
  private readonly holdMs: number;
  private readonly held = new Map<string, Held>();
  private server: Server | undefined;
  /** 백그라운드 세션(데몬이 띄움)인가 — 그 hook 의 칸은 남의 칸이다(session-kind.ts) */
  private readonly background: (sessionId: string) => boolean;

  /** 그 세션의 터미널에 답을 기다리는 창이 떠 있나. 모르면 null */
  private readonly asking: ((sessionId: string, pane: string | null) => Promise<boolean | null>) | undefined;
  private readonly recheckMs: number;
  /** 다른 CLI 의 신호를 받는 곳(/cli-hooks/<cli> — cli-signals) */
  private readonly cliSignals: { handle(req: IncomingMessage, res: ServerResponse): boolean } | undefined;
  /** 창이 사라졌는지 보는 중인 세션 */
  private readonly checking = new Set<string>();

  constructor(
    sink: HookSink,
    opts: { holdMs: number; background?: (sessionId: string) => boolean; asking?: (sessionId: string, pane: string | null) => Promise<boolean | null>; recheckMs?: number; cliSignals?: { handle(req: IncomingMessage, res: ServerResponse): boolean } },
  ) {
    this.asking = opts.asking;
    this.cliSignals = opts.cliSignals;
    this.recheckMs = opts.recheckMs ?? GONE_RECHECK_MS;
    this.sink = sink;
    this.holdMs = opts.holdMs;
    this.background = opts.background ?? (() => false);
  }

  listen(port: number, host = "127.0.0.1"): Promise<number> {
    this.server = createServer((req, res) => void this.handle(req, res));
    return new Promise((resolve, reject) => {
      this.server!.once("error", reject);
      this.server!.listen(port, host, () => {
        const a = this.server!.address();
        resolve(typeof a === "object" && a ? a.port : port);
      });
    });
  }

  close(): void {
    this.releaseAll();
    this.server?.close();
  }

  /** core 결정을 세션에 전달. 이미 닫혔으면(터미널에서 먼저 결정·시간 초과) 오류. */
  decide(reqId: string, behavior: "allow" | "deny", message?: string, answers?: AskAnswers): { ok: true } | { ok: false; error: string } {
    const h = this.held.get(reqId);
    if (!h) return { ok: false, error: tr("relay.permClosed") };
    this.held.delete(reqId);
    clearTimeout(h.timer);
    const updated = behavior === "allow" && answers ? { ...h.input, answers } : undefined;
    h.res.writeHead(200, { "content-type": "application/json" }).end(decisionBody(behavior, message, updated));
    return { ok: true };
  }

  /** 터미널에서 결정된 요청: 연결은 "결정 없음"으로 닫고 core 에 알린다 */
  private closeByTerminal(reqId: string): void {
    const h = this.held.get(reqId);
    if (!h) return;
    this.held.delete(reqId);
    clearTimeout(h.timer);
    h.res.writeHead(200).end();
    this.sink.permClosed(reqId, "terminal");
  }

  /**
   * 터미널에 창이 떠 있나 보고, 두 번 다 없을 때만 닫는다. 모르면(herdr 를 못 읽음) 둔다 —
   * 카드가 잘못 사라지면 사용자는 답할 길이 없고, 잘못 남은 카드는 다음 확인이 거둔다.
   */
  private async closeIfGone(sessionId: string, only: (h: Held) => boolean = () => true): Promise<void> {
    const mine = [...this.held].filter(([, h]) => h.sessionId === sessionId && only(h));
    if (!mine.length) return;
    if (!this.asking) {
      for (const [id] of mine) this.closeByTerminal(id);
      return;
    }
    if (this.checking.has(sessionId)) return;
    this.checking.add(sessionId);
    try {
      for (let i = 0; i < 2; i++) {
        if (i) await new Promise<void>((r) => setTimeout(r, this.recheckMs));
        const up = await this.asking(sessionId, mine[0]![1].req.pane).catch(() => null);
        if (up) for (const [, h] of mine) h.seen = true;
        if (up !== false) return;
      }
      for (const [id] of mine) this.closeByTerminal(id);
    } finally {
      this.checking.delete(sessionId);
    }
  }

  /** herdr 가 본 그 세션의 상태. 떠 있던 창이 hook 없이 사라진 것(Esc·No·Claude Code 의 자동 거절)을 여기서 안다 */
  paneStatus(sessionId: string | null, status: HerdrStatus): void {
    if (!this.asking || !sessionId || status === "unknown" || !this.held.size) return;
    if (status === "blocked") {
      for (const h of this.held.values()) if (h.sessionId === sessionId) h.seen = true;
    } else void this.closeIfGone(sessionId, (h) => h.seen);
  }

  /** core 에 다시 붙음: 아직 붙잡고 있는 권한 요청을 다시 보낸다(core 는 끊길 때 카드를 거둬 두었다) */
  resendHeld(): number {
    for (const h of this.held.values()) this.sink.permRequest(h.req);
    return this.held.size;
  }

  /** relay 를 끔: 붙잡고 있던 권한 요청을 모두 "결정 없음"으로 돌려준다(터미널 대화상자는 그대로). */
  releaseAll(): void {
    for (const [id, h] of this.held) {
      this.held.delete(id);
      clearTimeout(h.timer);
      h.res.writeHead(200).end();
    }
  }

  /** 그 세션이 답을 기다리는 권한 요청·질문이 있나 */
  holds(sessionId: string): boolean {
    return [...this.held.values()].some((h) => h.sessionId === sessionId);
  }

  get heldCount(): number {
    return this.held.size;
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (this.cliSignals?.handle(req, res)) return;
    // 브라우저가 보낸 요청(웹 페이지의 localhost 위조 요청)은 받지 않는다. Claude Code 는 Origin 을 붙이지 않는다.
    if (req.method !== "POST" || req.url !== "/hooks" || req.headers.origin || !String(req.headers["content-type"] ?? "").startsWith("application/json")) {
      res.writeHead(404).end();
      return;
    }
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(await readBody(req, 2_000_000)) as Record<string, unknown>;
    } catch {
      res.writeHead(400).end();
      return;
    }
    // Grok CLI 는 ~/.claude/settings.json 의 hook 도 돌린다(그쪽 문서 — cli-signals/grok.ts). 본문이 camelCase 라 이 둘로 가린다.
    // 받으면 있지도 않은 Claude 세션이 생기고 그 칸의 진짜 세션이 끝난 것이 된다
    if ("hookEventName" in body && "sessionId" in body) {
      res.writeHead(200).end();
      return;
    }
    // 자동 실행(claude -p·Agent SDK)은 OTTO 가 없을 때와 똑같이: 붙잡지도 core 로 넘기지도 않는다(사용자 10-26 「자동 세션은 빼자」)
    if (isAutomated(req.headers["x-claude-entrypoint"])) {
      res.writeHead(200).end();
      return;
    }
    const paneHeader = req.headers["x-herdr-pane"];
    const headerPane = paneFrom(Array.isArray(paneHeader) ? paneHeader[0] : paneHeader);
    // 백그라운드 세션은 데몬을 띄운 터미널의 칸을 물려받아 싣는다 → herdr 밖 세션으로 본다
    const bg = this.background(typeof body.session_id === "string" ? body.session_id : "");
    const pane = bg ? null : headerPane;
    if (typeof body.session_id === "string" && typeof body.permission_mode === "string") this.sink.mode?.(body.session_id, body.permission_mode);

    if (body.hook_event_name === "PermissionRequest") {
      this.holdPermission(body, pane, res);
      return;
    }
    // 터미널에서 먼저 답해도 Claude Code 는 hook 연결을 끊지 않는다(2026-10-18 실측) → 뒤따르는 hook 으로 알아챈다
    const sessionId = typeof body.session_id === "string" ? body.session_id : "";
    const hookName = String(body.hook_event_name);
    if (TOOL_RAN.has(hookName)) {
      const key = toolKey(body);
      for (const [id, h] of this.held) if (h.sessionId === sessionId && h.toolKey === key) this.closeByTerminal(id);
      res.writeHead(200).end();
      return;
    }
    if (hookName === "SessionEnd") for (const [id, h] of this.held) if (h.sessionId === sessionId) this.closeByTerminal(id);
    if (TURN_OVER.has(hookName)) void this.closeIfGone(sessionId);
    const ev = toHookEvent(body, pane);
    if (ev) this.sink.event(bg ? { ...ev, bgSession: true } : ev);
    res.writeHead(200).end();
  }

  private holdPermission(body: Record<string, unknown>, pane: string | null, res: ServerResponse): void {
    const sessionId = typeof body.session_id === "string" ? body.session_id : "";
    // herdr 밖 세션(자동화로 도는 claude -p 등)은 보기 전용: 권한 요청을 붙잡지 않아 OTTO 가 없을 때와 똑같이 동작한다.
    // core 와 끊겨 있어도 붙잡는다(터미널 대화상자는 그대로 떠 있고, 다시 붙으면 보낸다)
    if (!sessionId || !pane || typeof body.tool_name !== "string") {
      res.writeHead(200).end();
      return;
    }
    const reqId = randomUUID();
    const now = Date.now();
    const timer = setTimeout(() => {
      if (!this.held.delete(reqId)) return;
      res.writeHead(200).end();
      this.sink.permClosed(reqId, "timeout");
    }, this.holdMs);
    const input = body.tool_input && typeof body.tool_input === "object" ? (body.tool_input as Record<string, unknown>) : {};
    const questions = questionsOf(body.tool_name, input);
    const req: PermRequest = {
      t: "perm.request",
      reqId,
      at: new Date(now).toISOString(),
      sessionId,
      pane,
      cwd: typeof body.cwd === "string" ? body.cwd : null,
      permissionMode: typeof body.permission_mode === "string" ? body.permission_mode : null,
      toolName: body.tool_name,
      toolInput: trimInput(input),
      ...(questions ? { questions } : {}),
      deadline: new Date(now + this.holdMs).toISOString(),
    };
    this.held.set(reqId, { res, timer, sessionId, toolKey: toolKey(body), input, req, seen: false });
    // 응답을 쓰기 전에 연결이 닫히면 터미널에서 먼저 답한 것(닫지 않을 때가 많아 뒤따르는 hook 으로도 알아챈다)
    res.on("close", () => {
      if (!this.held.delete(reqId)) return;
      clearTimeout(timer);
      this.sink.permClosed(reqId, "terminal");
    });
    this.sink.permRequest(req);
  }
}

/** 카드에 보일 만큼만: 긴 문자열(Write 의 content 등)은 앞부분만 */
function trimInput(input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    if (typeof v === "string") out[k] = cut(v, k === "command" ? 10_000 : 4000);
    else {
      const s = JSON.stringify(v) ?? "";
      out[k] = s.length > 4000 ? `${s.slice(0, 4000)}…` : v;
    }
  }
  return out;
}

function readBody(req: IncomingMessage, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > limit) {
        reject(new Error("too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}
