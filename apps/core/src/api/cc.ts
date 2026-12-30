// Claude Code 세션·호스트 API (web 리스너 /api/*, Access 뒤). 웹 푸시 구독(/push*)은 U03 에서 api/push.ts 로 뗐다.
import { Hono, type Context } from "hono";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import { AGENT_ID_PATTERN, AGENT_KEYS, AGENT_KEYS_MAX, AGENT_TEXT_MAX, DirName, EFFORT_LEVELS, MEMO_MAX, MemoName, DOC_PATH_MAX, DOC_RAW_MAX, DOC_READ_MAX, docRawType, Sha256, HostName, isPdfData, isPdfFile, MAX_PROMPT_CHARS, MAX_PROMPT_IMAGES, MAX_SHELL_INPUT, MODEL_FAMILIES, PromptFiles, SETTABLE_MODES, PromptImage, SESSION_ID_RE, SessionName, ShellId, StartCwd, TermCommand, TermLabel, TermPane } from "@otto/shared";
import type { Repo } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";
import { hashToken, newRelayToken, type Delivery, type RelayHub } from "../cc/hub.ts";
import type { TermService } from "../cc/term.ts";
import type { CcService } from "../cc/service.ts";
import type { AgentService } from "../cc/agents.ts";
import type { CcSummarizer } from "../cc/summary.ts";
import type { ShellEvent, ShellService } from "../cc/shell.ts";
import { SHELL_WS_PATH, TERM_WS_PATH } from "@otto/shared/shell-wire";
import { t as tr } from "../i18n.ts";

const utf8 = new TextDecoder();

/** files: 첨부 파일(선택, 아무 형식 — PDF 는 내용 검사). 형식이 틀리면 400 과 한국어 까닭(message) — 사진·글도 같게(2026-10-21 S3 고침) */
const PromptBody = z
  .object({
    text: z.string({ error: () => tr("coreApi.ccNoText") }).trim().max(MAX_PROMPT_CHARS, { error: () => tr("coreApi.ccTextMax", { max: MAX_PROMPT_CHARS.toLocaleString("en-US") }) }),
    images: z.array(PromptImage, { error: () => tr("coreApi.ccBadImages") }).max(MAX_PROMPT_IMAGES, { error: () => tr("coreApi.ccImagesMax", { max: MAX_PROMPT_IMAGES }) }).default([]),
    files: PromptFiles.default([]),
  })
  .refine((b) => b.text.length > 0 || b.images.length > 0 || b.files.length > 0, { error: () => tr("coreApi.ccNothing") });
const HANGUL = /[가-힣]/;
/** 이 파일이 직접 단 까닭 글(지금 언어) — 영어판에서는 한글 검사로 못 가려서 함께 본다 */
const ourPromptMessages = () =>
  new Set([
    tr("coreApi.ccNoText"),
    tr("coreApi.ccTextMax", { max: MAX_PROMPT_CHARS.toLocaleString("en-US") }),
    tr("coreApi.ccBadImages"),
    tr("coreApi.ccImagesMax", { max: MAX_PROMPT_IMAGES }),
    tr("coreApi.ccNothing"),
  ]);

/** 메모 저장 본문: base 는 불러온 때 sha256, null 이면 새로 만들기 */
const MemoWriteBody = z.object({ name: MemoName, text: z.string().max(MEMO_MAX), base: Sha256.nullable() });
const MemoRenameBody = z.object({ name: MemoName, to: MemoName });

/** 세션 목록(/cc/sessions)에 싣는 마지막 요청·답 글자 수 — 웹은 카드 미리보기 두 줄·찾기에만 쓴다 */
export const LIST_TEXT_MAX = 300;
function clip(t: string | null): string | null {
  return t !== null && t.length > LIST_TEXT_MAX ? t.slice(0, LIST_TEXT_MAX) + "…" : t;
}
/** 보내기 400 의 까닭 한 줄: 스키마에 적은 한국어 글을 쓰고, zod 기본 글(영어)이면 자리별 한국어로 */
export function promptIssueMessage(issues: readonly { path: PropertyKey[]; message: string }[]): string {
  const ko = issues.find((i) => HANGUL.test(i.message) || ourPromptMessages().has(i.message));
  if (ko) return ko.message;
  const where = issues[0]?.path[0];
  if (where === "images") return tr("coreApi.ccBadImages");
  if (where === "files") return tr("coreApi.ccBadFiles");
  if (where === "text") return tr("coreApi.ccBadText");
  return tr("coreApi.ccBadContent");
}
/** content-disposition: inline/attachment + 한글 이름(filename* UTF-8, 옛 브라우저용 filename 은 ASCII 로 바꿈) */
export function contentDisposition(name: string, download: boolean): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\;]/g, "_") || "file";
  const enc = encodeURIComponent(name).replace(/['()*!]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${download ? "attachment" : "inline"}; filename="${ascii}"; filename*=UTF-8''${enc}`;
}
const offset = z.coerce.number().int().nonnegative().optional();
const TranscriptQuery = z.object({ before: offset, after: offset, limit: z.coerce.number().int().min(1).max(500).default(80) });
const HostBody = z.object({ name: HostName });
/** agent(O-55): 없거나 claude 면 원래 Claude 길 그대로 */
const StartBody = z.object({ cwd: StartCwd, prompt: z.string().trim().max(MAX_PROMPT_CHARS).optional(), name: z.union([SessionName, z.literal("")]).optional(), agent: z.string().regex(AGENT_ID_PATTERN).optional() });
const AgentKeysBody = z.object({ keys: z.array(z.enum(AGENT_KEYS)).min(1).max(AGENT_KEYS_MAX) });
const AgentTextBody = z.object({ text: z.string().trim().min(1).max(AGENT_TEXT_MAX) });
/** label(11-12): 그 종류 중 이 판(「Fable 5.2」). 없으면 그 종류의 첫 줄 */
const ModelBody = z.object({ family: z.enum(MODEL_FAMILIES), label: z.string().trim().min(1).max(40).optional() });
/** effort 바꾸기 본문(11-12) */
const EffortBody = z.object({ level: z.enum(EFFORT_LEVELS) });
const ModeBody = z.object({ mode: z.enum(SETTABLE_MODES) });
/** ACP 세션(O-58)의 모델·모드: 그 에이전트가 알린 id 그대로(core 가 세션 목록과 맞춰 본다) */
const AcpModelBody = z.object({ modelId: z.string().min(1).max(200) });
const AcpModeBody = z.object({ modeId: z.string().min(1).max(200) });
const RenameBody = z.object({ name: SessionName });
const ShellInput = z.object({ data: z.string().min(1).max(MAX_SHELL_INPUT) });
const TermOpenBody = z.object({
  session: z.string().regex(SESSION_ID_RE).optional(),
  cwd: StartCwd.optional(),
  command: TermCommand.optional(),
  label: TermLabel.optional(),
  key: z.string().min(1).max(100).optional(),
  cols: z.number().int().min(10).max(500),
  rows: z.number().int().min(4).max(200),
});
const ShellSize = z.object({ cols: z.coerce.number().int().min(10).max(500), rows: z.coerce.number().int().min(4).max(200) });
/** 쌓인 셸 출력이 이보다 많으면(화면이 못 따라감) 앞부분을 버린다 */
const SHELL_BACKLOG = 2 * 1024 * 1024;
export function ccRoutes(deps: {
  repo: Repo;
  bus: EventBus;
  cc: CcService;
  hub: RelayHub;
  shells?: ShellService;
  /** 지킴이 터미널(O-120) */
  terms?: TermService;
  summarizer?: CcSummarizer;
  /** 다른 회사 에이전트(O-55) */
  agents?: AgentService;
}): Hono {
  const { repo, bus, cc, hub, shells, terms, summarizer, agents } = deps;
  const app = new Hono();

  // ── OTTO 전용 셸 ── 사용자가 웹에서 맥 zsh 에 직접 명령을 친다(cc/shell.ts)
  /** 호스트마다 지금 떠 있는 셸 */
  app.get("/cc/shells", async (c) => {
    if (!shells) return c.json({ error: "not_found" }, 404);
    const hosts = cc.hosts().filter((h) => !h.revokedAt);
    const out = await Promise.all(
      hosts.map(async (h) => {
        if (!h.connected) return { host: h.name, connected: false, shells: [] };
        const r = await shells.list(h.name);
        return { host: h.name, connected: true, shells: r.ok ? r.shells : [] };
      }),
    );
    return c.json({ hosts: out });
  });

  /**
   * 셸 화면(SSE). shellId 가 new 면 새 셸 — ?session=<세션 ID> 면 그 세션 폴더에서 연다. events: ready {shellId, created} → out {data, replay}… → exit|closed {reason}
   * 출력은 하나도 빼지 않고 순서대로 보낸다(밀리면 모아서 한 번에).
   */
  app.get("/cc/shells/:host/:shellId/stream", (c) => {
    if (!shells) return c.json({ error: "not_found" }, 404);
    if (c.req.header("sec-fetch-site") === "cross-site") return c.json({ error: "forbidden" }, 403);
    const host = HostName.safeParse(c.req.param("host"));
    const raw = c.req.param("shellId");
    const shellId = raw === "new" ? null : ShellId.safeParse(raw);
    const size = ShellSize.safeParse(c.req.query());
    if (!host.success || (shellId && !shellId.success) || !size.success) return c.json({ error: "bad_request" }, 400);
    // 시작 폴더는 웹이 주는 경로가 아니라 core 가 아는 세션의 폴더만
    const from = c.req.query("session");
    const cwd = from && SESSION_ID_RE.test(from) ? (repo.getCcSession(host.data, from)?.cwd ?? undefined) : undefined;
    return streamSSE(c, async (stream) => {
      let backlog = "";
      let replay = false;
      let end: Exclude<ShellEvent, { kind: "out" }> | undefined;
      let wake: (() => void) | undefined;
      const listener = (e: ShellEvent) => {
        if (e.kind === "out") {
          const text = utf8.decode(e.data);
          if (e.replay) {
            backlog = text;
            replay = true;
          } else {
            backlog += text;
            if (backlog.length > SHELL_BACKLOG) backlog = `\r\n\x1b[2m${tr("coreApi.shellSkipped")}\x1b[0m\r\n${backlog.slice(-SHELL_BACKLOG / 2)}`;
          }
        } else end = e;
        wake?.();
      };
      const r = shells.open(host.data, shellId ? shellId.data : null, size.data, "me", listener, cwd);
      if (!r.ok) {
        await stream.writeSSE({ event: "closed", data: JSON.stringify({ reason: r.error }) });
        return;
      }
      let alive = true;
      stream.onAbort(() => {
        alive = false;
        shells.leave(host.data, r.shellId, listener);
        wake?.();
      });
      await stream.writeSSE({ event: "ready", data: JSON.stringify({ shellId: r.shellId, created: r.created }) });
      let lastPing = Date.now();
      while (alive) {
        if (backlog) {
          const data = backlog;
          const isReplay = replay;
          backlog = "";
          replay = false;
          await stream.writeSSE({ event: "out", data: JSON.stringify({ data, replay: isReplay }) });
        }
        if (end && !backlog) {
          await stream.writeSSE({ event: end.kind, data: JSON.stringify({ reason: end.reason }) });
          return;
        }
        if (Date.now() - lastPing > 25_000) {
          await stream.writeSSE({ event: "ping", data: "{}" });
          lastPing = Date.now();
        }
        if (!backlog && !end && alive) {
          await new Promise<void>((res) => {
            const timer = setTimeout(res, 25_000);
            wake = () => {
              clearTimeout(timer);
              res();
            };
          });
          wake = undefined;
        }
      }
    });
  });

  /**
   * 셸 WebSocket(SHELL_WS_PATH — cc/shell-ws.ts)에 붙을 한 번 쓰는 표. Access 뒤·같은 출처 쓰기에서만 받는다.
   * shellId 가 new 면 새 셸 — ?session=<세션 ID> 면 그 세션 폴더(core 가 아는 폴더만)에서 연다.
   */
  app.post("/cc/shells/:host/:shellId/ticket", (c) => {
    if (!shells) return c.json({ error: "not_found" }, 404);
    if (c.req.header("sec-fetch-site") === "cross-site") return c.json({ error: "forbidden" }, 403);
    const host = HostName.safeParse(c.req.param("host"));
    const raw = c.req.param("shellId");
    const shellId = raw === "new" ? null : ShellId.safeParse(raw);
    if (!host.success || (shellId && !shellId.success)) return c.json({ error: "bad_request" }, 400);
    const from = c.req.query("session");
    const cwd = !shellId && from && SESSION_ID_RE.test(from) ? (repo.getCcSession(host.data, from)?.cwd ?? undefined) : undefined;
    const token = shells.issueTicket({ host: host.data, shellId: shellId ? shellId.data : null, ...(cwd ? { cwd } : {}) });
    return c.json({ token, path: SHELL_WS_PATH });
  });

  // ── 지킴이 터미널(O-120, docs/ref/own-terminal.md §3 「웹이 부를 것」) ──
  if (terms) {
    const target = (c: Context) => {
      const host = HostName.safeParse(c.req.param("host"));
      const pane = TermPane.safeParse(c.req.param("pane"));
      return host.success && pane.success ? { host: host.data, pane: pane.data } : null;
    };
    const reply = (c: Context, r: Delivery) => (r.ok ? c.json({ ok: true }) : c.json({ ok: false, message: r.error }, 409));
    app.get("/cc/terms", (c) => c.json({ hosts: terms.view(cc.hosts()) }));
    app.post("/cc/terms/:host", async (c) => {
      const host = HostName.safeParse(c.req.param("host"));
      const body = TermOpenBody.safeParse(await c.req.json().catch(() => null));
      if (!host.success || !body.success) return c.json({ error: "bad_request" }, 400);
      const { session, cwd, ...rest } = body.data;
      const known = session ? (repo.getCcSession(host.data, session)?.cwd ?? undefined) : undefined;
      if (session && !known) return c.json({ ok: false, message: tr("coreWork.ccNoCwd") }, 409);
      const r = await terms.open(host.data, { ...rest, ...(known || cwd ? { cwd: known ?? cwd! } : {}) }, "me");
      return r.ok ? c.json(r) : c.json({ ok: false, message: r.error }, 409);
    });
    app.post("/cc/terms/:host/:pane/ticket", (c) => {
      const t = target(c);
      if (!t) return c.json({ error: "bad_request" }, 400);
      if (c.req.header("sec-fetch-site") === "cross-site") return c.json({ error: "forbidden" }, 403);
      return c.json({ token: terms.issueTicket(t), path: TERM_WS_PATH });
    });
    app.patch("/cc/terms/:host/:pane", async (c) => {
      const t = target(c);
      const body = z.object({ label: TermLabel }).safeParse(await c.req.json().catch(() => null));
      if (!t || !body.success) return c.json({ error: "bad_request" }, 400);
      return reply(c, await hub.labelTerm(t.host, t.pane, body.data.label));
    });
    app.delete("/cc/terms/:host/:pane", async (c) => {
      const t = target(c);
      if (!t) return c.json({ error: "bad_request" }, 400);
      return reply(c, await terms.close(t.host, t.pane, "me"));
    });
  }

  // 아래 SSE·POST 길은 이 판 앞의 웹(PWA 가 아직 옛 판을 들고 있을 때)을 위해 남긴다 — 새 웹은 WebSocket 만 쓴다
  app.post("/cc/shells/:host/:shellId/input", async (c) => {
    if (!shells) return c.json({ error: "not_found" }, 404);
    const shellId = ShellId.safeParse(c.req.param("shellId"));
    const body = ShellInput.safeParse(await c.req.json().catch(() => null));
    if (!shellId.success || !body.success) return c.json({ error: "bad_request" }, 400);
    return shells.input(c.req.param("host"), shellId.data, body.data.data) ? c.json({ ok: true }) : c.json({ ok: false, message: tr("coreApi.shellClosed") }, 409);
  });

  app.post("/cc/shells/:host/:shellId/resize", async (c) => {
    if (!shells) return c.json({ error: "not_found" }, 404);
    const shellId = ShellId.safeParse(c.req.param("shellId"));
    const size = ShellSize.safeParse(await c.req.json().catch(() => null));
    if (!shellId.success || !size.success) return c.json({ error: "bad_request" }, 400);
    return shells.resize(c.req.param("host"), shellId.data, size.data) ? c.json({ ok: true }) : c.json({ ok: false, message: tr("coreApi.shellClosed") }, 409);
  });

  app.delete("/cc/shells/:host/:shellId", (c) => {
    if (!shells) return c.json({ error: "not_found" }, 404);
    const shellId = ShellId.safeParse(c.req.param("shellId"));
    if (!shellId.success) return c.json({ error: "bad_request" }, 400);
    return shells.kill(c.req.param("host"), shellId.data, "me") ? c.json({ ok: true }) : c.json({ ok: false, message: tr("coreApi.relayNotConnected") }, 409);
  });

  // 목록에는 마지막 요청·답을 앞 LIST_TEXT_MAX 자만 싣는다 — 자동 실행 세션의 긴 요청 원문 때문에 목록이 15MB 가 되어
  // 세션 화면이 늦게 뜬 적이 있다(2026-10-26, research/2026-10-26-세션열기-속도/S-조사.md). 원문은 DB 와 대화 기록에 그대로.
  // openNotes: 그 세션의 안 끝낸 메모 수(세션 메모장 v20 — 0 이면 칸 없음)
  app.get("/cc/sessions", (c) => {
    const notes = repo.countOpenCcNotes();
    return c.json({
      sessions: cc.sessions().map((s) => {
        const n = notes.get(`${s.host}/${s.sessionId}`) ?? 0;
        return { ...s, lastPrompt: clip(s.lastPrompt), lastMessage: clip(s.lastMessage), ...(n > 0 ? { openNotes: n } : {}) };
      }),
      hosts: cc.hosts(),
      limits: cc.limits(),
    });
  });

  /**
   * 세션 바꾸기(2026-12-10 「다른 프로젝트 세션으로 바로 이동」): ?q= 가 없으면 끝나지 않은 것 + days(기본 7)일 안에 바뀐 것,
   * 있으면 전체(숨긴 것·오래된 것 포함)에서 찾기. 최근 것부터 limit(기본 50, 최대 100)개. 마지막 요청·답은 목록처럼 잘라서.
   */
  app.get("/cc/sessions/recent", (c) => {
    const num = (v: string | undefined, d: number, max: number) => {
      const n = Number(v);
      return Number.isInteger(n) && n > 0 ? Math.min(n, max) : d;
    };
    const q = (c.req.query("q") ?? "").slice(0, 200);
    const sessions = cc.findSessions({ q, days: num(c.req.query("days"), 7, 90), limit: num(c.req.query("limit"), 50, 100) });
    return c.json({ sessions: sessions.map((s) => ({ ...s, lastPrompt: clip(s.lastPrompt), lastMessage: clip(s.lastMessage) })) });
  });

  /** 세션 하나(목록 /cc/sessions 에 없는 오래된·숨긴 세션을 세션 바꾸기·찾기로 열 때). 모양은 목록 한 줄과 같다. 없으면 404 */
  app.get("/cc/sessions/:host/:sessionId", (c) => {
    const sessionId = c.req.param("sessionId");
    if (!SESSION_ID_RE.test(sessionId)) return c.json({ error: "bad_request" }, 400);
    const s = cc.session(c.req.param("host"), sessionId);
    if (!s) return c.json({ error: "not_found" }, 404);
    return c.json({ session: { ...s, hostConnected: hub.isConnected(s.host), lastPrompt: clip(s.lastPrompt), lastMessage: clip(s.lastMessage) } });
  });

  /** 보드에서 사용자가 직접 보내는 프롬프트 — 승인 없이 바로(사용자가 직접 한 행동). 감사 로그에 남는다. */
  app.post("/cc/sessions/:host/:sessionId/prompt", async (c) => {
    const parsed = PromptBody.safeParse(await c.req.json().catch(() => null));
    // 까닭은 늘 한국어로 알려 준다(웹이 한 줄로 보인다) — 사진 개수·형식도(S3 측정: 5장이면 message 가 없었다)
    if (!parsed.success) return c.json({ error: "bad_request", message: promptIssueMessage(parsed.error.issues) }, 400);
    const { text, images, files } = parsed.data;
    // PDF(형식 이름이나 확장자)만 내용을 본다 — 다른 파일은 형식을 묻지 않는다
    const notPdf = files.find((f) => isPdfFile(f) && !isPdfData(f.data));
    if (notPdf) return c.json({ error: "bad_request", message: tr("coreApi.notPdf", { name: notPdf.name }) }, 400);
    const r = await cc.sendPrompt(c.req.param("host"), c.req.param("sessionId"), text, "me", images, files);
    return r.ok ? c.json({ ok: true }) : c.json({ ok: false, message: r.error }, 409);
  });

  /** 보드에서 사용자가 누르는 "멈추기" — 세션에 Esc 한 번. 감사 로그에 남는다. */
  app.post("/cc/sessions/:host/:sessionId/interrupt", async (c) => {
    const r = await cc.interruptSession(c.req.param("host"), c.req.param("sessionId"), "me");
    return r.ok ? c.json({ ok: true }) : c.json({ ok: false, message: r.error }, 409);
  });

  /**
   * 사용자가 웹에서 직접 바꾸는 세션 모델(11-10) — 그 세션만(새 세션 기본값은 그대로). 승인 카드 없이(사용자가 직접 한 행동), 감사 로그에 남는다.
   * 답: { ok, model(「Sonnet 5.5」), changed }. 못 하면 409 + 까닭 한 줄.
   */
  /** 모델 바꾸기 시트에 보일 종류별 이름(「Opus 5.5」) — 모르는 종류는 빠진다(11-10) */
  /** rows: 선택 창의 판 줄 전부(앱에서 한 번 바꾼 뒤부터), pickable: relay 가 판 이름 고르기를 앎(11-12) */
  app.get("/cc/models", (c) => c.json({ labels: cc.modelVersions(), rows: cc.modelRows(), pickable: cc.modelRowsPickable() }));

  app.post("/cc/sessions/:host/:sessionId/model", async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    // ACP 세션(O-58): { modelId } — 그 에이전트의 모델 목록에서. Claude 세션은 아래 그대로
    const acp = AcpModelBody.safeParse(body);
    if (acp.success) {
      const r = await cc.setAcpModel(c.req.param("host"), c.req.param("sessionId"), acp.data.modelId, "me");
      return r.ok ? c.json({ ok: true, model: r.model, changed: r.changed }) : c.json({ ok: false, message: r.error }, 409);
    }
    const parsed = ModelBody.safeParse(body);
    if (!parsed.success) return c.json({ ok: false, message: tr("coreApi.badModel") }, 400);
    const r = await cc.setModel(c.req.param("host"), c.req.param("sessionId"), parsed.data.family, "me", parsed.data.label);
    return r.ok ? c.json({ ok: true, model: r.model, changed: r.changed }) : c.json({ ok: false, message: r.error }, 409);
  });

  /**
   * 세션 업데이트(11-12): 쉬는 세션을 /exit 로 끝내고 같은 칸에서 새 Claude Code 판으로 다시 띄운다(같은 세션 ID 로 이어짐). 사용자가 직접 누름 — 승인 없이, 감사 로그.
   * 답: { ok, sessionId, version?, mode?, modeRestored?, restored?{model,effort}, note? }. 못 하면 409 + 까닭.
   */
  app.post("/cc/sessions/:host/:sessionId/restart", async (c) => {
    const r = await cc.restartSession(c.req.param("host"), c.req.param("sessionId"), "me");
    return r.ok ? c.json(r) : c.json({ ok: false, message: r.error }, 409);
  });

  /** 호스트의 Claude Code 설치 판 올리기(11-12, npm -g). 사용자가 직접 누름 — 승인 없이, 감사 로그. 답 { ok, installed? }, 못 하면 409 */
  app.post("/cc/hosts/:host/claude/update", async (c) => {
    const host = HostName.safeParse(c.req.param("host"));
    if (!host.success) return c.json({ ok: false, message: tr("coreApi.badHostName") }, 400);
    const r = await cc.updateInstall(host.data, "me");
    return r.ok ? c.json({ ok: true, ...(r.installed ? { installed: r.installed } : {}) }) : c.json({ ok: false, message: r.error }, 409);
  });

  /**
   * 사용자가 웹에서 직접 바꾸는 세션 effort(11-12) — 그 세션만(그 모델의 기본값은 그대로). 승인 카드 없이, 감사 로그에 남는다.
   * 답: { ok, level, changed }. 못 하면 409 + 까닭 한 줄.
   */
  app.post("/cc/sessions/:host/:sessionId/effort", async (c) => {
    const parsed = EffortBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ ok: false, message: tr("coreApi.badEffort") }, 400);
    const r = await cc.setEffort(c.req.param("host"), c.req.param("sessionId"), parsed.data.level, "me");
    return r.ok ? c.json({ ok: true, level: r.level, changed: r.changed }) : c.json({ ok: false, message: r.error }, 409);
  });

  /**
   * 사용자가 웹에서 직접 바꾸는 세션 권한 모드(11-10 — auto 켜기). Shift+Tab 돌리기라 승인 카드 없이, 감사 로그에 남는다.
   * 답: { ok, mode, changed }. 못 하면 409 + 까닭(지금 모드를 알면 mode).
   */
  app.post("/cc/sessions/:host/:sessionId/mode", async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    const acp = AcpModeBody.safeParse(body);
    if (acp.success) {
      const r = await cc.setAcpMode(c.req.param("host"), c.req.param("sessionId"), acp.data.modeId, "me");
      return r.ok ? c.json({ ok: true, mode: r.mode, changed: r.changed }) : c.json({ ok: false, message: r.error }, 409);
    }
    const parsed = ModeBody.safeParse(body);
    if (!parsed.success) return c.json({ ok: false, message: tr("coreApi.badMode") }, 400);
    const r = await cc.setMode(c.req.param("host"), c.req.param("sessionId"), parsed.data.mode, "me");
    return r.ok ? c.json({ ok: true, mode: r.mode, changed: r.changed }) : c.json({ ok: false, message: r.error, ...(r.mode ? { mode: r.mode } : {}) }, 409);
  });

  /** 사용자가 웹에서 직접 바꾸는 세션 이름 — 확인 뒤 세션에 /rename 이름 을 보낸다(OTTO 카드와 같은 경로). 감사 로그에 남는다. */
  app.post("/cc/sessions/:host/:sessionId/rename", async (c) => {
    const parsed = RenameBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ ok: false, message: parsed.error.issues[0]?.message ?? tr("coreApi.badName") }, 400);
    const r = await cc.renameSession(c.req.param("host"), c.req.param("sessionId"), parsed.data.name, "me");
    return r.ok ? c.json({ ok: true }) : c.json({ ok: false, message: r.error }, 409);
  });

  /** 닫기 전에 막힐 까닭이 있는지(확인 대화에 경고로) */
  app.get("/cc/sessions/:host/:sessionId/close", (c) => {
    const blocked = cc.closeCheck(c.req.param("host"), c.req.param("sessionId"));
    return c.json({ ok: blocked === null, ...(blocked ? { message: blocked } : {}) });
  });

  /** 사용자가 확인 대화를 거쳐 누르는 "세션 닫기" — 쉬는 세션에 /exit. 팀원·카드 기다림·작업 중이면 409 로 막는다. 감사 로그에 남는다. */
  app.post("/cc/sessions/:host/:sessionId/close", async (c) => {
    const r = await cc.closeSession(c.req.param("host"), c.req.param("sessionId"), "me");
    return r.ok ? c.json(r) : c.json({ ok: false, message: r.error }, 409);
  });

  // ── S2a 계약 3·4·5·8 ──────────────────────

  /** AI 요약(계약 3): 기록 끝부분을 가장 싼 모델로 3~5줄. 같은 세션 요청이 겹치면 모델은 한 번만. 감사 로그(글자 수만). */
  app.post("/cc/sessions/:host/:sessionId/summary", async (c) => {
    if (!summarizer) return c.json({ error: "not_found" }, 404);
    const sessionId = c.req.param("sessionId");
    if (!SESSION_ID_RE.test(sessionId)) return c.json({ error: "bad_request" }, 400);
    const r = await summarizer.summarize(c.req.param("host"), sessionId, "me");
    return r.ok ? c.json({ summary: r.summary, at: r.at }) : c.json({ error: r.status === 404 ? "not_found" : "unavailable", message: r.error }, r.status);
  });

  /** 마지막 AI 요약 → { summary: {summary, at} | null }. 아직 한 번도 안 만들었으면 summary: null(오류 아님 — 세션을 열 때마다 묻는 값) */
  app.get("/cc/sessions/:host/:sessionId/summary", (c) => {
    const last = summarizer?.last(c.req.param("host"), c.req.param("sessionId"));
    return c.json({ summary: last ?? null });
  });

  /** 상태 문서(계약 4): 세션 폴더의 CURRENT.md, 없으면 HANDOFF.md(읽기 전용, 200KB, 폴더 밖 링크 거절) → { doc: {...} | null }.
   *  둘 다 없으면 doc: null(200). 모르는 세션 404, 옛 relay·폴더 밖 링크·못 읽음 409 */
  app.get("/cc/sessions/:host/:sessionId/status-doc", async (c) => {
    const r = await cc.statusDoc(c.req.param("host"), c.req.param("sessionId"));
    // summary(G8): 「## 요약」 칸 또는 haiku 3줄 — 문서가 없거나 못 만들면 null
    if (r.ok) return c.json({ doc: r.doc, summary: r.summary });
    return r.noSession ? c.json({ error: "not_found", message: r.error }, 404) : c.json({ error: "unavailable", message: r.error }, 409);
  });

  /**
   * 흐름 기록(G6) → { items: { at, title, detail }[] }(오래된 것부터, 최근 30). Stop 마다 haiku 가 그 차례를 한 줄로(못 만들면 지시·답 앞부분).
   * 새 기록이 붙으면 cc.session_updated(timeline: true). 모르는 세션 404. 읽기만 — 감사 로그 없음.
   */
  app.get("/cc/sessions/:host/:sessionId/timeline", (c) => {
    const host = HostName.safeParse(c.req.param("host"));
    const sessionId = c.req.param("sessionId");
    if (!host.success || !SESSION_ID_RE.test(sessionId)) return c.json({ error: "bad_request" }, 400);
    const items = cc.timeline(host.data, sessionId);
    return items ? c.json({ items }) : c.json({ error: "not_found", message: tr("coreApi.sessionNotFound") }, 404);
  });

  /** 상황 「했음」(2026-12-01): 그 세션의 지금 상황을 「다음 할 일」에서 뺀다(세션이 새로 답하면 새 상황이 다시 뜬다) */
  app.post("/cc/sessions/:host/:sessionId/situation/done", (c) => {
    const host = HostName.safeParse(c.req.param("host"));
    const sessionId = c.req.param("sessionId");
    if (!host.success || !SESSION_ID_RE.test(sessionId)) return c.json({ error: "bad_request" }, 400);
    return cc.markSituationDone(host.data, sessionId) ? c.json({ ok: true }) : c.json({ error: "not_found", message: tr("coreApi.noSituation") }, 404);
  });

  /**
   * 화면 진행 상태(1차 A+C) → LiveState(packages/shared/src/cc-live.ts). 화면 원문은 없다. 읽기만 — 감사 로그·성공 로그 없음.
   * 모르는 세션·끝난 세션·herdr 밖 세션 404, 옛 relay(cc.live 없음) 409 「relay 업데이트가 필요합니다」, relay 끊김 409,
   * relay 가 5초 안에 답하지 않거나 그 pane 이 Claude Code 가 아니면 500(웹은 5→10→20→30초로 늦춰 다시 묻는다).
   */
  app.get("/cc/sessions/:host/:sessionId/live", async (c) => {
    const host = HostName.safeParse(c.req.param("host"));
    const sessionId = c.req.param("sessionId");
    if (!host.success || !SESSION_ID_RE.test(sessionId)) return c.json({ error: "bad_request" }, 400);
    const r = await cc.live(host.data, sessionId);
    if (r.ok) return c.json(cc.watchLive(host.data, sessionId) ? { ...r.live, push: true } : r.live);
    if ("notFound" in r) return c.json({ error: "not_found", message: r.error }, 404);
    if ("oldRelay" in r && r.oldRelay) return c.json({ error: "old_relay", message: r.error }, 409);
    if (!hub.isConnected(host.data)) return c.json({ error: "unavailable", message: r.error }, 409);
    return c.json({ error: "unavailable", message: r.error }, 500);
  });

  /**
   * 슬래시 명령 목록(2차 B) → { items: CmdItem[] }: 내장 7개(BUILTIN_COMMANDS 순서) 뒤에 장비의 사용자·프로젝트 명령·스킬(이름·설명·인자 안내만).
   * 세션 폴더는 core 가 아는 값(웹 값 아님), 호스트·폴더별 60초 기억. 모르는·끝난 세션 404, 옛 relay(cc.commands 없음) 409 「relay 업데이트가 필요합니다」,
   * relay 끊김·세션 폴더 모름 409, relay 실패·시간 초과 500. 웹은 실패하면 내장 목록만 보인다. 읽기만 — 감사 로그 없음.
   */
  app.get("/cc/sessions/:host/:sessionId/commands", async (c) => {
    const host = HostName.safeParse(c.req.param("host"));
    const sessionId = c.req.param("sessionId");
    if (!host.success || !SESSION_ID_RE.test(sessionId)) return c.json({ error: "bad_request" }, 400);
    const r = await cc.commands(host.data, sessionId);
    if (r.ok) return c.json({ items: r.items });
    if ("notFound" in r) return c.json({ error: "not_found", message: r.error }, 404);
    if ("oldRelay" in r && r.oldRelay) return c.json({ error: "old_relay", message: r.error }, 409);
    if (!hub.isConnected(host.data) || "noCwd" in r) return c.json({ error: "unavailable", message: r.error }, 409);
    return c.json({ error: "unavailable", message: r.error }, 500);
  });

  // ── 메모·대표 이미지 공통 ── 세션 폴더(core 가 아는 cwd)를 relay 가 읽는다. 파일 탭(O-24)은 api/files.ts.
  // 공통: 형식이 틀리면 400, 모르는·끝난 세션 404, 옛 relay 409 「relay 업데이트가 필요합니다」, relay 끊김·세션 폴더 모름 409, relay 실패·시간 초과 500.
  const docsTarget = (c: Context) => {
    const host = HostName.safeParse(c.req.param("host"));
    const sessionId = c.req.param("sessionId") ?? "";
    return host.success && SESSION_ID_RE.test(sessionId) ? { host: host.data, sessionId } : null;
  };
  const docsFail = (c: Context, host: string, r: { ok: false; error: string; oldRelay?: boolean } | { ok: false; notFound: true; error: string } | { ok: false; noCwd: true; error: string }) => {
    if ("notFound" in r) return c.json({ error: "not_found", message: r.error }, 404);
    if ("oldRelay" in r && r.oldRelay) return c.json({ error: "old_relay", message: r.error }, 409);
    if (!hub.isConnected(host) || "noCwd" in r) return c.json({ error: "unavailable", message: r.error }, 409);
    return c.json({ error: "unavailable", message: r.error }, 500);
  };

  // 세션 메모 파일(11-26, .momo/memos): 답은 { status, … }(200), 형식이 틀리면 400, 옛 relay·끊김 409. 사용자가 직접 누름 — 승인 카드 없음
  const memoOut = async (c: Context, host: string, p: ReturnType<typeof cc.memo>) => {
    const r = await p;
    if (!r.ok) return docsFail(c, host, r);
    const { ok: _ok, ...out } = r;
    return c.json(out);
  };
  /** 메모 목록 → { status: "ok", items: [{ name, size, mtime }] }(만든 순서) */
  app.get("/cc/sessions/:host/:sessionId/memos", async (c) => {
    const t = docsTarget(c);
    if (!t) return c.json({ error: "bad_request" }, 400);
    return memoOut(c, t.host, cc.memo(t.host, t.sessionId, { op: "list" }, "me"));
  });
  /** 메모 하나 → { status: "ok", text, sha256, size, mtime } | { status: "missing" | "denied" } */
  app.get("/cc/sessions/:host/:sessionId/memos/file", async (c) => {
    const t = docsTarget(c);
    const name = MemoName.safeParse(c.req.query("name") ?? "");
    if (!t || !name.success) return c.json({ error: "bad_request" }, 400);
    return memoOut(c, t.host, cc.memo(t.host, t.sessionId, { op: "read", name: name.data }, "me"));
  });
  /** 메모 저장(base null 이면 새로 — 있으면 exists) → { status: "ok", sha256, size, mtime } | conflict | exists | missing | denied */
  app.put("/cc/sessions/:host/:sessionId/memos/file", async (c) => {
    const t = docsTarget(c);
    const body = MemoWriteBody.safeParse(await c.req.json().catch(() => null));
    if (!t || !body.success) return c.json({ error: "bad_request", message: tr("coreApi.badMemo") }, 400);
    return memoOut(c, t.host, cc.memo(t.host, t.sessionId, { op: "write", ...body.data }, "me"));
  });
  /** 메모 이름 바꾸기 → { status: "ok", name } | exists | missing | denied */
  app.post("/cc/sessions/:host/:sessionId/memos/rename", async (c) => {
    const t = docsTarget(c);
    const body = MemoRenameBody.safeParse(await c.req.json().catch(() => null));
    if (!t || !body.success) return c.json({ error: "bad_request", message: tr("coreApi.badMemoName") }, 400);
    return memoOut(c, t.host, cc.memo(t.host, t.sessionId, { op: "rename", ...body.data }, "me"));
  });
  /** 메모 휴지통으로(.momo/memos/.trash — 지우지 않음) → { status: "ok" } | missing | denied */
  app.delete("/cc/sessions/:host/:sessionId/memos/file", async (c) => {
    const t = docsTarget(c);
    const name = MemoName.safeParse(c.req.query("name") ?? "");
    if (!t || !name.success) return c.json({ error: "bad_request" }, 400);
    return memoOut(c, t.host, cc.memo(t.host, t.sessionId, { op: "trash", name: name.data }, "me"));
  });

  /** 프로젝트 대표 이미지(리디자인 7) → { path: 레포 기준 경로 | null }. 그림은 파일 탭 원본 길(…/files/raw?path=)로 받는다. 옛 relay 409 */
  app.get("/cc/sessions/:host/:sessionId/icon", async (c) => {
    const t = docsTarget(c);
    if (!t) return c.json({ error: "bad_request" }, 400);
    const r = await cc.docIcon(t.host, t.sessionId);
    return r.ok ? c.json({ path: r.path }) : docsFail(c, t.host, r);
  });

  /** 목록에서 지우기(계약 5): 끝난 세션만(그 밖은 409). 감사 로그에 남는다. */
  app.post("/cc/sessions/:host/:sessionId/hide", (c) => {
    const r = cc.hideSession(c.req.param("host"), c.req.param("sessionId"), "me");
    return r.ok ? c.json({ ok: true }) : c.json({ ok: false, message: r.error }, r.status);
  });

  /** 새로고침(계약 8): relay 마다 herdr 상태를 다시 보내게 한다. 본문 {host?}. 호스트별 결과 */
  app.post("/cc/refresh", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { host?: unknown } | null;
    const host = typeof body?.host === "string" && body.host ? HostName.safeParse(body.host) : null;
    if (host && !host.success) return c.json({ error: "bad_request" }, 400);
    const hosts = await cc.refresh(host ? host.data : undefined);
    return c.json({ ok: hosts.length > 0 && hosts.every((h) => h.ok), hosts });
  });

  /** 대화 기록 한 쪽. ?before=<위치> 이전 쪽, ?after=<위치> 새로 붙은 것, 둘 다 없으면 끝에서부터 */
  app.get("/cc/sessions/:host/:sessionId/transcript", async (c) => {
    const sessionId = c.req.param("sessionId");
    const q = TranscriptQuery.safeParse(c.req.query());
    if (!q.success || !SESSION_ID_RE.test(sessionId)) return c.json({ error: "bad_request" }, 400);
    const { before, after, limit } = q.data;
    const r = await cc.transcript(c.req.param("host"), sessionId, { limit, ...(before !== undefined ? { before } : {}), ...(after !== undefined ? { after } : {}) });
    return r.ok ? c.json(r.page) : c.json({ error: "unavailable", message: r.error }, 409);
  });

  // ── 새 세션 ── herdr 새 탭에 Claude Code 를 띄운다. 처음 여는 폴더라 신뢰 질문이 뜨면(새 relay) 200 에 trust(승인 카드)를 실어 준다 —
  // 세션은 사용자가 카드에서 「신뢰하고 열기」를 누른 뒤에 열린다. 옛 relay 는 신뢰한 폴더에서만 띄운다(409).
  // 폴더 둘러보기·만들기(새 프로젝트 시트, 2026-12-17): 홈 아래만(relay 가 지킴). 만들기는 감사 로그에 남는다
  app.get("/cc/hosts/:host/dirs", async (c) => {
    const r = await cc.dirs(c.req.param("host"), "list", (c.req.query("path") ?? "").slice(0, 1000));
    return r.ok ? c.json(r) : c.json({ error: "unavailable", message: r.error }, 409);
  });
  app.post("/cc/hosts/:host/dirs", async (c) => {
    const b = z.object({ path: z.string().max(1000), name: DirName }).safeParse(await c.req.json().catch(() => null));
    if (!b.success) return c.json({ error: "bad_request" }, 400);
    const r = await cc.dirs(c.req.param("host"), "make", b.data.path, b.data.name);
    return r.ok ? c.json(r) : c.json({ error: "unavailable", message: r.error }, 409);
  });
  app.get("/cc/hosts/:host/folders", async (c) => {
    const r = await cc.sessionFolders(c.req.param("host"));
    return r.ok ? c.json({ folders: r.folders }) : c.json({ error: "unavailable", message: r.error }, 409);
  });

  /** 사용자가 직접 띄우는 것 — 승인 없이 바로, 감사 로그에 남는다 */
  app.post("/cc/hosts/:host/sessions", async (c) => {
    const parsed = StartBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "bad_request" }, 400);
    // 다른 회사 에이전트(O-55): 허용 목록·그 호스트에 설치되고 로그인 필요가 아닌 것만(AgentService.start). Claude 는 아래 원래 길
    const agent = parsed.data.agent;
    if (agent && agent !== "claude") {
      if (!agents) return c.json({ ok: false, message: tr("coreWork.ccAgentUnknown", { agent }) }, 400);
      const a = await agents.start(c.req.param("host"), parsed.data.cwd, agent, { prompt: parsed.data.prompt || undefined, name: parsed.data.name || undefined }, "me");
      // ACP 로 띄웠으면(O-58) pane 없이 세션 id — 웹은 그 세션 화면으로 간다
      if (a.ok && "sessionId" in a) return c.json({ ok: true, pane: null, sessionId: a.sessionId, agent: a.agent, acp: true, ...(a.note ? { note: a.note } : {}) });
      return a.ok ? c.json({ ok: true, pane: a.pane, sessionId: null, agent: a.agent, ...(a.note ? { note: a.note } : {}) }) : c.json({ ok: false, message: a.error }, a.status);
    }
    const r = await cc.startSession(c.req.param("host"), parsed.data.cwd, { prompt: parsed.data.prompt || undefined, name: parsed.data.name || undefined }, "me");
    return r.ok ? c.json(r) : c.json({ ok: false, message: r.error }, 409);
  });

  app.get("/cc/hosts", (c) => c.json(cc.hosts()));

  // ── 다른 회사 에이전트(O-55) ── 설정 「에이전트·계정」과 작업실의 다른 에이전트 칸. 쓰기는 새 세션과 같은 규칙(사용자가 앱에서 직접, 감사 로그)
  if (agents) {
    app.get("/agents", (c) => c.json({ hosts: agents.view(cc.hosts()) }));
    app.post("/agents/:host/refresh", async (c) => {
      const r = await agents.refresh(c.req.param("host"));
      return r.ok ? c.json({ ok: true, hosts: agents.view(cc.hosts()) }) : c.json({ ok: false, message: r.error }, 409);
    });
    // CLI 신호(O-120 §5): 사용자의 CLI 설정 파일에 hook 을 넣거나 뺀다. 먼저 바뀔 줄을 보여 주고, 사용자가 누른 그 내용일 때만 쓴다
    app.get("/agents/:host/:agent/signals", async (c) => {
      const host = HostName.safeParse(c.req.param("host"));
      const agent = c.req.param("agent");
      if (!host.success || !AGENT_ID_PATTERN.test(agent)) return c.json({ error: "bad_request" }, 400);
      const r = await hub.signals(host.data, agent, c.req.query("on") !== "0");
      return r.ok ? c.json(r) : c.json({ ok: false, message: r.error }, 409);
    });
    app.post("/agents/:host/:agent/signals", async (c) => {
      const host = HostName.safeParse(c.req.param("host"));
      const agent = c.req.param("agent");
      const body = z.object({ on: z.boolean(), token: z.string().min(1).max(100) }).safeParse(await c.req.json().catch(() => null));
      if (!host.success || !AGENT_ID_PATTERN.test(agent) || !body.success) return c.json({ error: "bad_request" }, 400);
      const r = await hub.signals(host.data, agent, body.data.on, body.data.token);
      repo.audit("me", r.ok ? "cc.agent.signals" : "cc.agent.signals_failed", `${host.data}/${agent}`, { on: body.data.on, ...(r.ok ? { files: r.files } : { error: r.error }) });
      return r.ok ? c.json(r) : c.json({ ok: false, message: r.error }, 409);
    });
    app.get("/agents/panes", (c) => c.json({ panes: agents.paneList() }));
    app.get("/agents/panes/:host/:pane/screen", async (c) => {
      const r = await agents.screen(c.req.param("host"), c.req.param("pane"));
      if (r.ok) return c.json(r);
      return c.json({ ok: false, message: r.error }, "status" in r ? r.status : 409);
    });
    app.post("/agents/panes/:host/:pane/keys", async (c) => {
      const parsed = AgentKeysBody.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: "bad_request" }, 400);
      const r = await agents.keys(c.req.param("host"), c.req.param("pane"), parsed.data.keys, "me");
      return r.ok ? c.json({ ok: true }) : c.json({ ok: false, message: r.error }, "status" in r ? r.status : 409);
    });
    app.post("/agents/panes/:host/:pane/text", async (c) => {
      const parsed = AgentTextBody.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: "bad_request" }, 400);
      const r = await agents.text(c.req.param("host"), c.req.param("pane"), parsed.data.text, "me");
      return r.ok ? c.json({ ok: true }) : c.json({ ok: false, message: r.error }, "status" in r ? r.status : 409);
    });
    app.post("/agents/panes/:host/:pane/close", async (c) => {
      const r = await agents.close(c.req.param("host"), c.req.param("pane"), "me");
      return r.ok ? c.json({ ok: true }) : c.json({ ok: false, message: r.error }, "status" in r ? r.status : 409);
    });
  }

  /** 호스트 추가: 토큰은 이 응답에서 한 번만 보인다(DB 에는 해시만) */
  app.post("/cc/hosts", async (c) => {
    const parsed = HostBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "bad_request", message: tr("coreApi.hostNameRule") }, 400);
    const token = newRelayToken();
    if (!repo.createHost(parsed.data.name, hashToken(token))) return c.json({ error: "exists", message: tr("coreApi.hostExists") }, 409);
    repo.audit("me", "relay.host_added", parsed.data.name, {});
    bus.publish("cc.host_updated", { host: parsed.data.name, connected: false });
    return c.json({ name: parsed.data.name, token }, 201);
  });

  app.delete("/cc/hosts/:name", (c) => {
    const name = c.req.param("name");
    if (!repo.revokeHost(name)) return c.json({ error: "not_found" }, 404);
    hub.disconnect(name);
    repo.audit("me", "relay.host_revoked", name, {});
    bus.publish("cc.host_updated", { host: name, connected: false });
    return c.json({ ok: true });
  });

  return app;
}
