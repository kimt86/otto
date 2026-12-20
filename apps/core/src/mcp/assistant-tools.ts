// 바깥 비서 앱(Muse·Duet(claude.ai)·Claude Code …)이 OTTO 를 다루는 MCP 도구(O-75 — 2026-12-20 사용자 「진행상황이나 일정 등을 보고받고 … 프로젝트 진행에 명령도」).
// 새 일을 하지 않고 있는 서비스를 그대로 부른다:
//   읽기(read 범위):  otto_today(오늘 탭 TodayService.get) · otto_schedule(Google 캘린더 범위) · otto_projects(ProjectsService.list + cc 세션)
//                    · otto_session(cc 세션 기록 transcript) · otto_pending(사용자를 기다리는 확인 카드 — 목록만)
//   쓰기(write 범위): otto_say·otto_reply_wait(하나의 OTTO 대화 — otto-say.ts) · session_send(세션에 보내기 = 대화의 「@ 세션에 바로 보내기」와 같은 길)
//                    · project_dispatch(「프로젝트에 시키기」 DispatchService — OTTO 가 아는 프로젝트의 세션·저장소만, 임의 폴더 없음, Aside 맡기기는 막음)
//                    · todo_add·todo_done(할 일 저장소)
// 모든 쓰기: 감사 로그 mcp.write(도구·토큰 이름·대상 — 글 본문 없음) + 알림 한 줄(kind command — 「<앱>: …했어요」) — 사용자가 바깥 에이전트가 한 일을 본다.
//   세션에 보낸 글은 하나의 OTTO 대화에도 「→ 세션에 보냄」 줄로 남는다(대화의 @ 보내기와 같은 meta.ccSent + meta.via — 다음 턴에 OTTO 도 안다).
// 확인 카드(승인·질문·신뢰)에 답하는 도구는 없다 — 답은 사용자만(OTTO 앱). 비밀 보관함 도구도 없다. 글은 카드·주민번호를 가린다(mask.ts).
import type { CcSession } from "@otto/connector-claude-code";
import { localDay, zonedMs } from "@otto/shared/tz";
import { addDays, calEvents, type CalItem } from "../calendar-pick.ts";
import type { TranscriptReply } from "../cc/hub.ts";
import type { Approval } from "../db/repo.ts";
import { maskNumbers } from "../mask.ts";
import type { DispatchChoice, DispatchPlan, DispatchResult } from "../projects/dispatch.ts";
import type { ProjectBoard, ProjectView } from "../projects/service.ts";
import type { TodayView } from "../today/service.ts";
import type { Todo } from "../todos/store.ts";
import { t } from "../i18n.ts";
import { clientLabel, SAY_MAX_CHARS, type OttoSay, type SayState } from "./otto-say.ts";
import { datesWord, ToolError, WAIT_MAX_SEC, type Json, type McpCallCtx, type McpExtraTool } from "./server.ts";

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
/** 쓰기: OTTO 안의 것을 바꾼다(지우지는 않음) */
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const SCHEDULE_MAX_DAYS = 31;
export const TEXT_CLIP = 2_000;

/** 문자열 칸을 모두 가린다(카드·주민번호) */
export function maskDeep(v: unknown): Json {
  if (typeof v === "string") return maskNumbers(v);
  if (Array.isArray(v)) return v.map(maskDeep);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, maskDeep(x)]));
  return (v ?? null) as Json;
}

const clip = (s: string | null | undefined, n = TEXT_CLIP) => (s ? (s.length > n ? `${s.slice(0, n)}… (${s.length} chars)` : s) : null);

function int(v: unknown, min: number, max: number, def: number): number {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.floor(n))) : def;
}
const str = (v: unknown, name: string, max: number): string => {
  if (typeof v !== "string" || !v.trim()) throw new ToolError(`${name} is required`);
  if (v.length > max) throw new ToolError(`${name} is longer than ${max} characters`);
  return v.trim();
};

/**
 * 바깥 앱이 세션에 넣는 글(O-75 보안 검토 1). relay 는 herdr agent.prompt 로 글을 Claude Code 입력칸에 넣고 Enter 를 누른다 —
 * 사람이 친 것과 같아서 첫 글자가 `!`(bash 모드 — 바로 셸 실행) · `/`(슬래시 명령 — /permissions·/mcp·/login 등 설정 바꾸기) ·
 * `#`(기억 파일에 적기)이면 그 기능이 돈다. 바깥 앱에서는 이 셋으로 시작하는 글을 받지 않는다.
 * 제어 글자(C0·DEL·C1)는 줄바꿈·탭만 두고 걷는다 — ESC 묶음(bracketed paste 끝 \x1b[201~ 등)·Ctrl 글자로 입력칸을 흔들지 못하게.
 */
export function outsidePrompt(raw: string): string {
  // eslint-disable-next-line no-control-regex
  const text = raw.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "");
  const head = text.trimStart()[0];
  if (!head) throw new ToolError("text is required");
  if (head === "!" || head === "/" || head === "#")
    throw new ToolError(`Text from outside apps cannot start with "${head}" (Claude Code ${head === "!" ? "shell mode" : head === "/" ? "slash commands" : "memory"}). Rephrase it as a normal request, or ask the user to type it in OTTO.`);
  return text;
}

/**
 * 세션이 대답을 기다리는 창(권한·질문·고르기)을 띄운 중이면 그 까닭 — 그때 넣은 글은 창의 답(「1」·Yes)이 될 수 있다.
 * 상태 needs_attention 이거나, 그 세션의 OTTO 카드(권한·질문·결정)가 열려 있으면 막는다.
 */
export function sessionBlocked(state: string | undefined, host: string, sessionId: string, pending: readonly Approval[]): string | null {
  const card = pending.some((a) => {
    if (a.source !== "cc" || a.status !== "pending") return false;
    const pl = a.payload as { host?: unknown; sessionId?: unknown } | null;
    return !!pl && pl.host === host && pl.sessionId === sessionId;
  });
  if (state === "needs_attention" || card)
    return "That session is waiting for the user to answer a permission prompt or question. Outside apps cannot answer it — the user answers in OTTO. Try again after it's answered.";
  return null;
}

/** cc 서비스의 좁은 입구 */
export interface AssistantCc {
  session(host: string, sessionId: string): (CcSession & { updatedAt?: string }) | undefined;
  transcript(host: string, sessionId: string, o: { before?: number; limit: number }): Promise<TranscriptReply>;
  sendPrompt(host: string, sessionId: string, text: string, actor: "me"): Promise<{ ok: true } | { ok: false; error: string }>;
  displayName(s: CcSession): string;
}

export interface AssistantPorts {
  today?: () => Promise<TodayView>;
  /** Google 캘린더(없으면 otto_schedule 이 그렇다고 답함) */
  events?: (timeMin: string, timeMax: string, max: number) => Promise<CalItem[]>;
  projects?: { list(): Promise<ProjectBoard> };
  cc?: AssistantCc;
  approvals?: () => Approval[];
  say?: OttoSay;
  dispatch?: { plan(key: string, text: string): Promise<DispatchPlan>; dispatch(key: string, text: string, o: { choice?: DispatchChoice; actor: "me" }): Promise<DispatchResult> };
  todos?: { create(input: unknown, o: { actor: string }): { todo: Todo; created: boolean }; complete(id: number, actor: string): { todo: Todo }; get(id: number): Todo | null; today(): string };
  /** 세션에 보낸 글을 하나의 OTTO 대화에 남긴다(@ 보내기와 같은 줄) + 그 세션을 OTTO 가 맡는다 */
  recordSent?: (host: string, sessionId: string, name: string, text: string, client: string) => void;
  /** 사용자에게 알림 한 줄 */
  notice: (title: string, url?: string) => void;
  audit: (actor: string, action: string, target: string, detail: unknown) => void;
  now?: () => number;
}

/** 서버 밖에서 부를 때(시험) */
const LOCAL_CTX: McpCallCtx = { caller: { id: "local", name: "local", scope: "write", kind: "token" } };

const actorOf = (ctx: McpCallCtx) => `mcp:${clientLabel(ctx.caller.name)}`;

function audited(p: AssistantPorts, ctx: McpCallCtx, tool: string, target: string, extra: Record<string, unknown> = {}) {
  p.audit("mcp", "mcp.write", target, { tool, token: ctx.caller.name, via: ctx.caller.kind, ...extra });
}

const projectJson = (v: ProjectView, cc: AssistantCc | undefined): Json =>
  maskDeep({
    id: v.id,
    name: v.name,
    doing: v.doing,
    brief: v.brief,
    summary: v.summary?.lines ?? [],
    summaryAt: v.summary?.at ?? null,
    lastActiveAt: v.lastAt ? new Date(v.lastAt).toISOString() : v.lastActiveAt,
    waitingCards: v.approvals,
    counts: v.counts,
    repos: v.repos.map((r) => ({ host: r.host, path: r.path })),
    sessions: v.sessions.map((s) => {
      const full = cc?.session(s.host, s.sessionId);
      return {
        host: s.host,
        session_id: s.sessionId,
        name: s.name,
        state: s.state,
        waitingForYou: s.state === "needs_attention",
        cwd: s.cwd,
        lastActivityAt: full?.updatedAt ?? full?.stateAt ?? null,
        doing: full?.taskLine ?? null,
        lastPrompt: clip(full?.lastPrompt ?? null, 300),
      };
    }),
  });

export function assistantTools(p: AssistantPorts): McpExtraTool[] {
  const tools: McpExtraTool[] = [];
  const now = () => (p.now ?? Date.now)();

  if (p.today) {
    const today = p.today;
    tools.push({
      report: true,
      def: {
        name: "otto_today",
        get description() {
          return `Today in OTTO in one call: today's calendar events (Google + records calendar), the morning briefing or evening wrap-up text, goals for year/month/week with progress, today's open to-dos (due today, overdue, undated), the project board (what each project is doing, sessions, waiting cards). Dates are ${datesWord("Korean dates (Asia/Seoul)", (tz) => `local dates in ${tz}`)}. Parts that failed to load are null with a reason in errors.`;
        },
        inputSchema: { type: "object", properties: {}, additionalProperties: false },
        annotations: { title: "Today overview", ...READ_ONLY },
      },
      async run() {
        const v = await today();
        const data = maskDeep({
          now: v.now,
          date: v.date,
          weekday: v.weekday,
          briefing: v.strip ? { kind: v.strip.kind, date: v.strip.date, title: v.strip.title, text: v.strip.body, final: v.strip.final, suggestions: v.strip.suggestions.map((s) => s.title) } : null,
          goals: v.ladder ? v.ladder.levels.map((l) => ({ level: l.level, label: l.label, count: l.count, reached: l.reached, goals: l.goals.map((g) => ({ text: g.text, progress: g.progress, done: g.done })) })) : null,
          todos: v.ladder ? v.ladder.todos.map((x) => ({ id: x.id, title: x.title, dueDate: x.dueDate, dueTime: x.dueTime, overdue: x.overdue, project: x.projectName })) : null,
          candidatesWaiting: v.ladder?.candidates ?? null,
          projects: v.board ? v.board.projects.map((b) => ({ id: b.id, name: b.name, doing: b.doing, summary: b.summary, waitingCards: b.approvals, quiet: b.folded, sessions: b.sessions })) : null,
          events: v.events,
          errors: v.errors,
        });
        return { data, count: (v.events?.length ?? 0) + (v.ladder?.todos.length ?? 0) };
      },
    });
  }

  tools.push({
    report: true,
    def: {
      name: "otto_schedule",
      get description() {
        return `The user's Google Calendar between two days (inclusive): title, start, end, all-day, now/ended. Cancelled and declined events are left out. from/to are YYYY-MM-DD ${datesWord("Korean dates", (tz) => `local dates in ${tz}`)}, at most ${SCHEDULE_MAX_DAYS} days. Default: today only.`;
      },
      inputSchema: {
        type: "object",
        properties: { from: { type: "string", description: "First day, YYYY-MM-DD (default today)." }, to: { type: "string", description: "Last day, YYYY-MM-DD (default = from)." } },
        additionalProperties: false,
      },
      annotations: { title: "Schedule", ...READ_ONLY, openWorldHint: true },
    },
    async run(a) {
      if (!p.events) throw new ToolError("Google Calendar is not connected in OTTO");
      const today = localDay(now());
      const from = typeof a.from === "string" ? a.from : today;
      const to = typeof a.to === "string" ? a.to : from;
      if (!DAY_RE.test(from) || !DAY_RE.test(to)) throw new ToolError("from/to must be YYYY-MM-DD");
      if (to < from) throw new ToolError("to must be the same day as from or later");
      if ((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 >= SCHEDULE_MAX_DAYS) throw new ToolError(`At most ${SCHEDULE_MAX_DAYS} days per call`);
      const items = await p.events(new Date(zonedMs(from, "00:00")).toISOString(), new Date(zonedMs(addDays(to, 1), "00:00")).toISOString(), 250);
      const events = calEvents(items, now())
        .sort((x, y) => x.s - y.s || x.e - y.e)
        .map((e) => ({ title: e.title, start: e.start, end: e.end, allDay: e.allDay, now: e.now, ended: e.ended }));
      return { data: maskDeep({ from, to, events }), count: events.length };
    },
  });

  if (p.projects) {
    const projects = p.projects;
    tools.push({
      report: true,
      def: {
        name: "otto_projects",
        description:
          "The user's projects as OTTO tracks them, most recently active first: what each is doing now (from CURRENT.md or the latest request), summary lines, waiting cards, and its Claude Code sessions (host, session_id, name, state working|waiting_input|needs_attention|done|error|ended, last activity, current task line, last request). Use project ids or names with project_dispatch, and host+session_id with otto_session / session_send.",
        inputSchema: {
          type: "object",
          properties: {
            project: { type: "string", description: "Only this project (id or name, case-insensitive)." },
            include_quiet: { type: "boolean", default: false, description: "Also projects quiet for more than 30 days." },
          },
          additionalProperties: false,
        },
        annotations: { title: "Projects", ...READ_ONLY },
      },
      async run(a) {
        const board = await projects.list();
        let list = [...board.projects, ...(a.include_quiet === true ? board.quietOver30d : [])];
        if (typeof a.project === "string" && a.project.trim()) {
          const k = a.project.trim().toLowerCase();
          list = list.filter((v) => v.id.toLowerCase() === k || v.name.toLowerCase() === k);
          if (!list.length) throw new ToolError(`No project "${a.project}" — call otto_projects without a filter to see names`);
        }
        return { data: { projects: list.map((v) => projectJson(v, p.cc)), quietOver30d: a.include_quiet === true ? 0 : board.quietOver30d.length }, count: list.length };
      },
    });
  }

  if (p.cc) {
    const cc = p.cc;
    tools.push({
      report: true,
      def: {
        name: "otto_session",
        description: `One Claude Code session: state, folder, last request, last reply (up to ${TEXT_CLIP} characters) and the recent transcript (user / assistant text, tool calls as one line each). Page back with before = the returned start. Read-only — nothing is sent to the session.`,
        inputSchema: {
          type: "object",
          properties: {
            host: { type: "string" },
            session_id: { type: "string" },
            limit: { type: "integer", minimum: 1, maximum: 200, default: 40, description: "Transcript lines to return (default 40)." },
            before: { type: "integer", minimum: 0, description: "Read the page before this position (start from a previous call)." },
          },
          required: ["host", "session_id"],
          additionalProperties: false,
        },
        annotations: { title: "Session transcript", ...READ_ONLY },
      },
      async run(a) {
        const host = str(a.host, "host", 100);
        const id = str(a.session_id, "session_id", 100);
        const s = cc.session(host, id);
        if (!s) throw new ToolError(`No session ${host}/${id} — see otto_projects`);
        const r = await cc.transcript(host, id, { limit: int(a.limit, 1, 200, 40), ...(typeof a.before === "number" ? { before: int(a.before, 0, Number.MAX_SAFE_INTEGER, 0) } : {}) });
        const items = r.ok
          ? r.page.items.flatMap((x): Json[] => {
              if (x.kind === "user" || x.kind === "assistant" || x.kind === "notice") return [{ kind: x.kind, at: x.at, text: clip(x.text) }];
              if (x.kind === "tool") return [{ kind: "tool", at: x.at, name: x.name, summary: clip(x.summary, 200) }];
              if (x.kind === "result" && x.isError) return [{ kind: "tool_error", at: x.at, text: clip(x.text, 300) }];
              return [];
            })
          : [];
        return {
          data: maskDeep({
            host,
            session_id: id,
            name: cc.displayName(s),
            state: s.state,
            cwd: s.cwd,
            lastPrompt: clip(s.lastPrompt),
            lastReply: clip(s.lastMessage),
            lastReplyAt: s.lastMessageAt,
            transcript: items,
            ...(r.ok ? { start: r.page.start } : { transcriptError: r.error }),
          }),
          count: items.length,
        };
      },
    });
  }

  if (p.approvals) {
    const approvals = p.approvals;
    tools.push({
      report: true,
      def: {
        name: "otto_pending",
        description:
          "Cards waiting for the user in OTTO: Claude Code permission requests and questions, folder trust questions, and OTTO's own confirmation cards (e.g. a calendar event or message it wants to create). You can only list them — answering is for the user in the OTTO app; tell the user what is waiting.",
        inputSchema: { type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 100, default: 30 } }, additionalProperties: false },
        annotations: { title: "Waiting cards", ...READ_ONLY },
      },
      run(a) {
        const list = approvals().slice(0, int(a.limit, 1, 100, 30));
        return { data: { cards: list.map((x) => maskDeep({ id: x.id, kind: x.action, from: x.source, summary: x.summary, detail: clip(x.detail, 500), createdAt: x.createdAt, expiresAt: x.expiresAt })) }, count: list.length };
      },
    });
  }

  // ── 쓰기 ──────────────────────────────────

  if (p.say) {
    const say = p.say;
    const stateJson = (s: SayState): Json => ({
      request_id: s.id,
      status: s.status,
      ...(s.reply !== null ? { reply: s.reply } : {}),
      ...(s.error ? { error: s.error } : {}),
      ...(s.status === "queued" || s.status === "running" ? { next: "OTTO is still answering — call otto_reply_wait with this request_id." } : {}),
    });
    tools.push({
      scope: "write",
      def: {
        name: "otto_say",
        description: `Say something to OTTO itself, as the user, in the user's single OTTO conversation (shown there as coming via your app). OTTO answers with its own tools and memory (read-only use of memory). In these turns OTTO cannot open the secret vault, cannot change its memory, topic pages, plans or record lines, and cannot read the user's browser, mail bodies, Drive/Docs/Sheets contents or repository files. Anything else that changes things (calendar, to-dos, mail, sessions …) becomes a confirmation card the user answers in the OTTO app — tell the user when OTTO says it raised one. Waits up to wait_sec (max ${WAIT_MAX_SEC}) for the reply; if OTTO is still working, continue with otto_reply_wait(request_id).`,
        inputSchema: {
          type: "object",
          properties: {
            text: { type: "string", description: "What to say to OTTO (the user's words or a clear request on their behalf)." },
            wait_sec: { type: "integer", minimum: 0, maximum: WAIT_MAX_SEC, default: 20 },
          },
          required: ["text"],
          additionalProperties: false,
        },
        annotations: { title: "Talk to OTTO", ...WRITE, openWorldHint: true },
      },
      async run(a, given) {
        const ctx = given ?? LOCAL_CTX;
        const text = str(a.text, "text", SAY_MAX_CHARS);
        let s: SayState;
        try {
          s = say.say(text, ctx.caller.name, `${ctx.caller.kind}:${ctx.caller.id}`);
        } catch (e) {
          throw new ToolError(e instanceof Error ? e.message : String(e));
        }
        audited(p, ctx, "otto_say", "otto", { chars: text.length });
        const r = (await say.wait(s.id, int(a.wait_sec, 0, WAIT_MAX_SEC, 20) * 1000, ctx.signal)) ?? s;
        return { data: stateJson(r), count: r.reply ? 1 : 0 };
      },
    });
    tools.push({
      scope: "write",
      def: {
        name: "otto_reply_wait",
        description: `Wait for OTTO's reply to an earlier otto_say (up to wait_sec, max ${WAIT_MAX_SEC}). Returns status done with reply, error, or still running.`,
        inputSchema: {
          type: "object",
          properties: { request_id: { type: "string" }, wait_sec: { type: "integer", minimum: 0, maximum: WAIT_MAX_SEC, default: 20 } },
          required: ["request_id"],
          additionalProperties: false,
        },
        annotations: { title: "Wait for OTTO's reply", ...READ_ONLY, idempotentHint: false },
      },
      async run(a, given) {
        const ctx = given ?? LOCAL_CTX;
        const id = str(a.request_id, "request_id", 100);
        const gone = "Unknown or expired request_id (requests are kept 30 minutes and lost when OTTO restarts — the reply is still in the OTTO conversation)";
        const mine = say.get(id);
        if (!mine) throw new ToolError(gone);
        // 이름이 아니라 연결 id 로 — 같은 이름의 다른 토큰·앱이 남의 답을 읽지 못하게(O-75 보안 검토 8)
        if (mine.owner !== `${ctx.caller.kind}:${ctx.caller.id}`) throw new ToolError("This request belongs to another connection");
        const r = await say.wait(id, int(a.wait_sec, 0, WAIT_MAX_SEC, 20) * 1000, ctx.signal);
        if (!r) throw new ToolError(gone);
        return { data: stateJson(r), count: r.reply ? 1 : 0 };
      },
    });
  }

  if (p.cc) {
    const cc = p.cc;
    tools.push({
      scope: "write",
      def: {
        name: "session_send",
        description:
          "Send a prompt to one of the user's running Claude Code sessions (host + session_id from otto_projects), exactly as if the user typed it — no confirmation card. The send is also noted in the OTTO conversation and OTTO reports when the session finishes or gets stuck. Keep the user's intent; don't change what the session is doing on your own.",
        inputSchema: {
          type: "object",
          properties: { host: { type: "string" }, session_id: { type: "string" }, text: { type: "string", description: "The whole prompt." } },
          required: ["host", "session_id", "text"],
          additionalProperties: false,
        },
        annotations: { title: "Send to a session", ...WRITE, openWorldHint: true },
      },
      async run(a, given) {
        const ctx = given ?? LOCAL_CTX;
        const host = str(a.host, "host", 100);
        const id = str(a.session_id, "session_id", 100);
        const text = outsidePrompt(str(a.text, "text", 20_000));
        const blocked = sessionBlocked(cc.session(host, id)?.state, host, id, p.approvals?.() ?? []);
        if (blocked) {
          audited(p, ctx, "session_send", `${host}/${id}`, { ok: false, chars: text.length, why: "waiting_dialog" });
          throw new ToolError(blocked);
        }
        const r = await cc.sendPrompt(host, id, text, "me");
        audited(p, ctx, "session_send", `${host}/${id}`, { ok: r.ok, chars: text.length });
        if (!r.ok) throw new ToolError(r.error);
        const s = cc.session(host, id);
        const name = s ? cc.displayName(s) : id.slice(0, 8);
        p.recordSent?.(host, id, name, text, ctx.caller.name);
        p.notice(t("coreAgent.mcpNoticeSend", { client: clientLabel(ctx.caller.name), session: name }), `/#/workshop/session/${encodeURIComponent(host)}/${encodeURIComponent(id)}`);
        return { data: { ok: true, host, session_id: id, name }, count: 1 };
      },
    });
  }

  if (p.dispatch) {
    const dispatch = p.dispatch;
    tools.push({
      scope: "write",
      def: {
        name: "project_dispatch",
        description:
          "Give a task to one of the user's projects (id or name from otto_projects). OTTO picks the project's best Claude Code session, or starts a new session in the project's own repository when new_session is true (only folders OTTO already knows for that project). With dry_run it only returns the plan (which session, confidence, options). If OTTO is not confident it returns needs_choice with options — call again with session (host + session_id) or new_session. No confirmation card: this acts as the user.",
        inputSchema: {
          type: "object",
          properties: {
            project: { type: "string", description: "Project id or name." },
            text: { type: "string", description: "The task, in full." },
            host: { type: "string", description: "With session_id: send to this session of the project." },
            session_id: { type: "string" },
            new_session: { type: "boolean", description: "Start a new session in the project's repository." },
            dry_run: { type: "boolean", default: false },
          },
          required: ["project", "text"],
          additionalProperties: false,
        },
        annotations: { title: "Instruct a project", ...WRITE, openWorldHint: true },
      },
      async run(a, given) {
        const ctx = given ?? LOCAL_CTX;
        const project = str(a.project, "project", 100);
        const text = outsidePrompt(str(a.text, "text", 20_000));
        const planJson = (pl: DispatchPlan): Json =>
          maskDeep({
            project: pl.project,
            confident: pl.confident,
            score: pl.score,
            reason: pl.reason,
            options: pl.options.map((o) =>
              o.target === "aside" ? { target: "aside", label: o.label, note: "not available from outside agents" } : o.session ? { target: "session", host: o.session.host, session_id: o.session.sessionId, name: o.session.name, label: o.label } : { target: "new_session", host: o.newSession.host, cwd: o.newSession.cwd, label: o.label },
            ),
          });
        let plan: DispatchPlan;
        try {
          plan = await dispatch.plan(project, text);
        } catch (e) {
          throw new ToolError(e instanceof Error ? e.message : String(e));
        }
        if (a.dry_run === true) return { data: { dryRun: true, plan: planJson(plan) }, count: 0 };
        let choice: DispatchChoice | undefined;
        if (typeof a.host === "string" && typeof a.session_id === "string") choice = { target: "session", host: a.host, sessionId: a.session_id };
        else if (a.new_session === true) choice = { target: "session", newSession: true };
        else {
          const first = plan.options[0];
          if (!plan.confident || !first) return { data: { sent: false, needs_choice: true, plan: planJson(plan) }, count: 0 };
          if (first.target === "aside") return { data: { sent: false, needs_choice: true, message: "OTTO would hand this to a browser task (Aside), which outside agents cannot start. Pick a session or new_session.", plan: planJson(plan) }, count: 0 };
          choice = first.session ? { target: "session", host: first.session.host, sessionId: first.session.sessionId } : { target: "session", newSession: true };
        }
        if ("sessionId" in choice) {
          const blocked = sessionBlocked(p.cc?.session(choice.host, choice.sessionId)?.state, choice.host, choice.sessionId, p.approvals?.() ?? []);
          if (blocked) {
            audited(p, ctx, "project_dispatch", plan.project.id, { ok: false, chars: text.length, why: "waiting_dialog" });
            throw new ToolError(blocked);
          }
        }
        let r: DispatchResult;
        try {
          r = await dispatch.dispatch(project, text, { choice, actor: "me" });
        } catch (e) {
          audited(p, ctx, "project_dispatch", plan.project.id, { ok: false, chars: text.length });
          throw new ToolError(e instanceof Error ? e.message : String(e));
        }
        const sent = r.sent;
        audited(p, ctx, "project_dispatch", plan.project.id, { ok: true, chars: text.length, how: sent?.how ?? null });
        if (sent && sent.target === "session" && "sessionId" in sent && sent.sessionId && "host" in sent) {
          const s = p.cc?.session(sent.host, sent.sessionId);
          p.recordSent?.(sent.host, sent.sessionId, s && p.cc ? p.cc.displayName(s) : plan.project.name, text, ctx.caller.name);
        }
        p.notice(t("coreAgent.mcpNoticeDispatch", { client: clientLabel(ctx.caller.name), project: plan.project.name }), `/#/workshop/projects`);
        return { data: maskDeep({ sent: true, project: r.project, result: sent }), count: 1 };
      },
    });
  }

  if (p.todos) {
    const todos = p.todos;
    tools.push({
      scope: "write",
      def: {
        name: "todo_add",
        get description() {
          return `Add a to-do to the user's OTTO list. due_date YYYY-MM-DD and due_time HH:MM are ${datesWord("Korean local time", (tz) => `local time in ${tz}`)}; a reminder is set at the due time. The user is notified that your app added it.`;
        },
        inputSchema: {
          type: "object",
          properties: {
            title: { type: "string" },
            due_date: { type: "string", description: "YYYY-MM-DD" },
            due_time: { type: "string", description: "HH:MM (24h)" },
            notes: { type: "string" },
          },
          required: ["title"],
          additionalProperties: false,
        },
        annotations: { title: "Add a to-do", ...WRITE },
      },
      run(a, given) {
        const ctx = given ?? LOCAL_CTX;
        const title = str(a.title, "title", 300);
        let r: { todo: Todo; created: boolean };
        try {
          r = todos.create(
            { title, ...(typeof a.due_date === "string" ? { dueDate: a.due_date } : {}), ...(typeof a.due_time === "string" ? { dueTime: a.due_time } : {}), ...(typeof a.notes === "string" ? { notes: a.notes.slice(0, 10_000) } : {}) },
            { actor: actorOf(ctx) },
          );
        } catch (e) {
          throw new ToolError(e instanceof Error ? e.message : String(e));
        }
        audited(p, ctx, "todo_add", `todo:${r.todo.id}`);
        p.notice(t("coreAgent.mcpNoticeTodoAdd", { client: clientLabel(ctx.caller.name), title: r.todo.title }), "/#/today");
        return { data: maskDeep({ id: r.todo.id, title: r.todo.title, dueDate: r.todo.dueDate, dueTime: r.todo.dueTime }), count: 1 };
      },
    });
    tools.push({
      scope: "write",
      def: {
        name: "todo_done",
        description: "Mark one of the user's OTTO to-dos as done (id from todo_list or otto_today). A repeating to-do gets its next occurrence.",
        inputSchema: { type: "object", properties: { id: { type: "integer", minimum: 1 } }, required: ["id"], additionalProperties: false },
        annotations: { title: "Finish a to-do", ...WRITE, idempotentHint: true },
      },
      run(a, given) {
        const ctx = given ?? LOCAL_CTX;
        const id = int(a.id, 1, Number.MAX_SAFE_INTEGER, 0);
        if (!id || !todos.get(id)) throw new ToolError(`No to-do ${String(a.id)}`);
        let done: Todo;
        try {
          done = todos.complete(id, actorOf(ctx)).todo;
        } catch (e) {
          throw new ToolError(e instanceof Error ? e.message : String(e));
        }
        audited(p, ctx, "todo_done", `todo:${id}`);
        p.notice(t("coreAgent.mcpNoticeTodoDone", { client: clientLabel(ctx.caller.name), title: done.title }), "/#/today");
        return { data: maskDeep({ id: done.id, title: done.title, status: done.status }), count: 1 };
      },
    });
  }

  return tools;
}

