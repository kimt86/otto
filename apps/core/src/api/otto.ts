// OTTO 소식 줄 API(모모 api/momo.ts → U04). 메시지 보내기는 /threads/:id/messages(이 대화의 id)로.
// 모모와 다른 점(docs/migration.md §7 U04):
//  - CcService(U09)·Briefing(U31)은 좁은 선택 주입 인터페이스로 받는다. 없으면 그 칸(세션에 바로 보내기·브리핑 바로 한 번)만 404.
//  - 나날로그 하루 정리(POST /momo/nanalog)는 옮기지 않는다(O-15).
//  - 경로는 /otto… (웹은 U19 에서 이 이름으로 부른다). 감사 로그·이벤트 이름도 otto.*.
import type { CcSession } from "@otto/connector-claude-code";
import { Hono } from "hono";
import { z } from "zod";
import type { AgentRuntime } from "../agent/runtime.ts";
import { MAX_PROMPT_CHARS } from "@otto/shared";
import type { SayFace } from "@otto/shared/say-page";
import type { Approval, Message, Repo } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";
import type { CcSentMeta, OttoLine } from "../otto/line.ts";
import { t } from "../i18n.ts";
import { type SourceSearch, VECTOR_WAIT_WEB_MS } from "../sources/search.ts";

const PAGE = 60;
const SEARCH_LIMIT = 30;
/** 찾은 말의 둘레 글 길이(앞뒤 합) */
export const SNIPPET = 80;

/** 찾은 글 둘레 한 줄(순수): 마크다운 표지·줄바꿈을 걷고, q 가 가운데 오게 SNIPPET 자 안팎으로 자른다. 잘린 쪽은 「…」 */
export function snippetAround(content: string, q: string): string {
  const flat = content
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#*_>`~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (flat.length <= SNIPPET) return flat;
  const at = flat.toLowerCase().indexOf(q.toLowerCase());
  const start = at < 0 ? 0 : Math.max(0, Math.min(at - Math.floor((SNIPPET - q.length) / 2), flat.length - SNIPPET));
  const end = Math.min(flat.length, start + SNIPPET);
  return `${start > 0 ? "…" : ""}${flat.slice(start, end).trim()}${end < flat.length ? "…" : ""}`;
}
/** 세션에 한 번에 보낼 수 있는 글 상한 — relay 규약(shared MAX_PROMPT_CHARS)과 같은 값 */
export const MAX_SEND_CHARS = MAX_PROMPT_CHARS;

const SendToSession = z.object({
  host: z.string().min(1).max(100),
  sessionId: z.string().min(1).max(100),
  /** 보낸 대화(없으면 소식 줄). @ 보내기는 보낸 그 대화에 남긴다 */
  threadId: z.string().min(1).max(100).optional(),
  text: z.string({ error: () => t("coreApi.ccNoText") }).trim().min(1, { error: () => t("coreApi.ccNoText") }).max(MAX_SEND_CHARS, { error: () => t("coreApi.ccTextMax", { max: MAX_SEND_CHARS.toLocaleString("en-US") }) }),
});

/** 세션에 바로 보내기(@)에 쓰는 코드 세션 서비스의 좁은 입구 — U09 CcService 가 그대로 맞는다 */
export interface CcSendPort {
  sendPrompt(host: string, sessionId: string, text: string, actor: "me"): Promise<{ ok: true } | { ok: false; error: string }>;
  session(host: string, sessionId: string): CcSession | undefined;
  displayName(s: CcSession): string;
}

/** 브리핑 바로 한 번 — U31 Briefing 이 맞춘다 */
export interface BriefingPort {
  request(): void;
}

export interface OttoRouteExtras {
  bus?: EventBus;
  cc?: CcSendPort;
  briefing?: BriefingPort;
  /** 자료 찾기(O-71) — 있으면 /otto/search 가 자료(sources)도 찾는다 */
  sources?: Pick<SourceSearch, "search">;
  /** 말마다 그림 재료(O-98). 없는 말은 빠진다 */
  faces?: (messages: Message[]) => Record<string, SayFace>;
}

/** 찾기 창 자료 줄 수 */
export const SOURCE_SEARCH_LIMIT = 8;

export function ottoRoutes(repo: Repo, runtime: AgentRuntime, line: OttoLine, extra: OttoRouteExtras = {}): Hono {
  const app = new Hono();
  /** 이 쪽 메시지와 같은 때의 승인 카드(기다리는 것은 늘) */
  const approvalsFor = (from: string | null, to: string | null): Approval[] =>
    repo
      .listApprovals({ threadId: line.threadId, limit: 500 })
      .filter((a) => (from === null || a.createdAt >= from) && (to === null || a.createdAt < to))
      .reverse();

  /** 처음 열 때: 마지막 한 쪽 + 지금 교대 요약 */
  app.get("/otto", (c) => {
    const page = repo.listMessagesPage(line.threadId, { limit: PAGE });
    const from = page.hasMore ? (page.messages[0]?.createdAt ?? null) : null;
    const sh = repo.currentShift(line.threadId);
    return c.json({
      thread: { id: line.threadId, busy: runtime.isBusy(line.threadId) },
      messages: page.messages,
      faces: extra.faces?.(page.messages) ?? {},
      hasMore: page.hasMore,
      approvals: approvalsFor(from, null),
      pendingApprovals: repo.listApprovals({ threadId: line.threadId, status: "pending", limit: 100 }),
      shift: sh && { id: sh.id, startedAt: sh.startedAt, startReason: sh.startReason, lastTokens: sh.lastTokens },
      features: { sendToSession: !!(extra.cc && extra.bus), briefing: !!extra.briefing },
    });
  });

  /** 더 예전 쪽: ?before=<메시지 시각> */
  app.get("/otto/messages", (c) => {
    const before = c.req.query("before");
    if (!before || Number.isNaN(Date.parse(before))) return c.json({ error: "bad_request" }, 400);
    const page = repo.listMessagesPage(line.threadId, { before, limit: PAGE });
    const from = page.hasMore ? (page.messages[0]?.createdAt ?? null) : null;
    return c.json({ messages: page.messages, faces: extra.faces?.(page.messages) ?? {}, hasMore: page.hasMore, approvals: approvalsFor(from, before) });
  });

  /**
   * 말 찾기(O-69): ?q=<글> → 맞는 말(최근 것부터 30개)과 그 둘레 글 한 줄. main = 하나의 OTTO 대화(소식 줄)의 말인가 —
   * 아니면 예전에 따로 연 대화의 말(웹은 읽기만으로 연다).
   * 자료 찾기(O-71): sources 가 있으면 sources = 낱말+뜻으로 찾은 자료(들은 대화·일기·영상 글·알림 …) 위 8개 —
   * 위 hits 에 이미 있는 말(chat 자료)은 뺀다. 뜻 찾기를 못 했으면 keywordOnly.
   */
  app.get("/otto/search", async (c) => {
    const q = (c.req.query("q") ?? "").trim();
    if (!q || q.length > 200) return c.json({ error: "bad_request" }, 400);
    const hits = repo.searchMessages(q, SEARCH_LIMIT).map((m) => ({
      id: m.id,
      threadId: m.threadId,
      role: m.role,
      createdAt: m.createdAt,
      text: snippetAround(m.content, q),
      main: m.threadId === line.threadId,
    }));
    if (!extra.sources) return c.json({ hits });
    const shown = new Set(hits.map((h) => `messages:${h.id}`));
    const r = await extra.sources.search(q, { limit: SOURCE_SEARCH_LIMIT + 4, waitMs: VECTOR_WAIT_WEB_MS });
    const sources = r.hits
      .filter((h) => !shown.has(h.ref))
      .slice(0, SOURCE_SEARCH_LIMIT)
      .map((h) => ({
        id: h.sourceId,
        kind: h.kind,
        ref: h.ref,
        title: h.title,
        at: h.at,
        snippet: h.snippet,
        url: h.url,
        ...(typeof h.meta?.threadId === "string" ? { threadId: h.meta.threadId } : {}),
        ...(typeof h.meta?.messageId === "string" ? { messageId: h.meta.messageId } : {}),
      }));
    return c.json({ hits, sources, ...(r.vectorError ? { keywordOnly: true } : {}) });
  });

  /** 머리 교대 기록과 작업 기억(설정 화면) */
  app.get("/otto/shifts", (c) =>
    c.json({
      working: line.working(),
      shifts: repo.listShifts(line.threadId).map(({ seed: _s, ...rest }) => rest),
    }),
  );

  /** 작업 기억 고치기(사용자가 직접) */
  app.put("/otto/working", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { text?: unknown } | null;
    if (typeof b?.text !== "string" || b.text.length > 10_000) return c.json({ error: "bad_request" }, 400);
    const w = line.setWorking(b.text);
    return c.json({ ok: true, working: w });
  });

  /** 지금 교대(사용자가 직접) — 작업 기억을 다시 쓰고 새 세션으로 */
  app.post("/otto/shift", async (c) => {
    const sh = await line.rotate("manual");
    repo.audit("me", "otto.shift.manual", String(sh.id), {});
    const { seed: _s, ...rest } = sh;
    return c.json({ ok: true, shift: rest, working: line.working() });
  });

  /** 브리핑 바로 한 번(정한 시각 자동과 별개). 답하는 중이면 끝난 뒤에 — 결과는 소식 줄에 보고로 온다 */
  app.post("/otto/briefing", (c) => {
    if (!extra.briefing) return c.json({ error: "not_found" }, 404);
    extra.briefing.request();
    repo.audit("me", "otto.briefing.requested", line.threadId, {});
    return c.json({ ok: true });
  });

  /**
   * 대화에서 세션에 바로 보내기(@): 사용자가 직접 한 행동이라 승인 카드 없이 그 글 그대로(감사 로그는 cc 서비스가 actor me 로).
   * 대화에 role user + meta.ccSent 로 남기고(다음 턴 기록엔 "[사용자가 <이름> 세션에 직접 보냄] 글"), 그 세션은 OTTO 가 맡은 세션이 된다.
   * 끝난 세션·herdr 밖·relay 끊김 등 못 보내면 409 { ok:false, message }. cc 가 붙지 않았으면 404.
   */
  app.post("/otto/send-to-session", async (c) => {
    const { cc, bus } = extra;
    if (!cc || !bus) return c.json({ error: "not_found" }, 404);
    const parsed = SendToSession.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      const ko = parsed.error.issues.find((i) => /[가-힣]/.test(i.message) || i.message === t("coreApi.ccNoText") || i.message === t("coreApi.ccTextMax", { max: MAX_SEND_CHARS.toLocaleString("en-US") }));
      return c.json({ ok: false, message: ko?.message ?? t("coreApi.ottoBadSend") }, 400);
    }
    const { host, sessionId, text } = parsed.data;
    const into = parsed.data.threadId ?? line.threadId;
    const thread = repo.getThread(into);
    if (!thread || thread.archived) return c.json({ ok: false, message: t("coreApi.threadNotFound") }, 404);
    const r = await cc.sendPrompt(host, sessionId, text, "me");
    if (!r.ok) return c.json({ ok: false, message: r.error }, 409);
    const s = cc.session(host, sessionId);
    const ccSent: CcSentMeta = { host, sessionId, name: s ? cc.displayName(s) : sessionId.slice(0, 8) };
    // 사용자가 대화에서 보낸 것 → 그 세션의 끝남·막힘은 OTTO 가 보고한다(U30 알림 엔진)
    bus.publish("cc.managed", { host, sessionId, why: "direct" });
    const msg = repo.addMessage({ threadId: into, role: "user", content: text, status: "complete", model: null, meta: { ccSent } });
    if (!thread.title) {
      const title = `@${ccSent.name} ${text}`.replace(/\s+/g, " ").slice(0, 40);
      repo.setThreadTitle(into, title);
      bus.publish("chat.thread_updated", { threadId: into, title });
    }
    // 다른 기기의 대화 화면도 다시 읽게(웹은 chat.turn_completed 를 받으면 대화를 다시 읽는다 — 턴은 아님)
    bus.publish("chat.turn_completed", { threadId: into, messageId: msg.id, status: msg.status, kind: "cc_sent" });
    return c.json({ ok: true, messageId: msg.id });
  });

  return app;
}
