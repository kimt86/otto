// OTTO 대화의 계산(순수 함수 — 모모 momo-chat.ts 에서 옮김, U18). 대화 얼굴은 otto/(conversation.tsx·turn.tsx — D2-8).
//   - 도구 줄: 답 아래 "사용한 도구"(서버 계약 7 `tools` — 2026-10-21 이후 답에만). 이름 → 아이콘·글.
//   - 결과물 카드: 실제로 만들어진 문서·초안·일정·할 일·링크(계약 7 `artifacts`).
//   - 오류 상자: 끊긴 답의 오류 글이 Google 연결 문제로 보이면 「설정 열기」.
//   - 예시 칩: 빈 대화·입력창 위(눌러도 보내지 않고 입력칸에 채움).
//   - 답을 기다리는 동안의 초안(흘러오는 글·도구) — 스트림 이벤트 → 다음 초안.
//   - @ 보내기(2026-10-23 OTTO 탭 D4 가): 입력칸 `@` → 보낼 수 있는 세션 고르기, 대화의 「→ 세션 에 보냄」 줄(meta.ccSent).
import { sessionDisplayName } from "@otto/shared/workspace";
import type { CcSent, CcSession, MessageArtifact, MessageTool, OttoAttachment, TurnEvent } from "./api.ts";
import type { IconName } from "./ui/icon.tsx";
import { t } from "./i18n.ts";

// ── 도구 줄 ─────────────────────────────

/** 서비스 → 이름·아이콘(Google 도구 이름은 <서비스>_<동사>_…) */
const SERVICE: Record<string, { where: string; icon: IconName }> = {
  calendar: { get where() { return t("otto.svcCalendar"); }, icon: "calendar" },
  tasks: { get where() { return t("otto.svcTasks"); }, icon: "check" },
  gmail: { get where() { return t("otto.svcGmail"); }, icon: "mail" },
  drive: { where: "Drive", icon: "file" },
  sheets: { get where() { return t("otto.svcSheets"); }, icon: "file" },
  docs: { get where() { return t("otto.svcDocs"); }, icon: "file" },
};

/** OTTO 기억·Claude Code 도구(서버 이름을 뗀 짧은 이름) → [끝난 글, 하는 중 글, 아이콘] */
const NAMED: Record<string, [() => string, () => string, IconName]> = {
  memory_append: [() => t("otto.tool_memRemembered"), () => t("otto.tool_memRemembering"), "pencil"],
  memory_remember: [() => t("otto.tool_memRemembered"), () => t("otto.tool_memRemembering"), "pencil"],
  memory_write: [() => t("otto.tool_memEdited"), () => t("otto.tool_memEditing"), "pencil"],
  memory_update_fact: [() => t("otto.tool_memEdited"), () => t("otto.tool_memEditing"), "pencil"],
  memory_read: [() => t("otto.tool_memSearched"), () => t("otto.tool_memSearching"), "search"],
  memory_list: [() => t("otto.tool_memSearched"), () => t("otto.tool_memSearching"), "search"],
  memory_search: [() => t("otto.tool_memSearched"), () => t("otto.tool_memSearching"), "search"],
  memory_delete: [() => t("otto.tool_memDeleted"), () => t("otto.tool_memDeleting"), "trash"],
  memory_close_fact: [() => t("otto.tool_memClosed"), () => t("otto.tool_memClosing"), "pencil"],
  memory_forget_fact: [() => t("otto.tool_memDeleted"), () => t("otto.tool_memDeleting"), "trash"],
  history_on: [() => t("otto.tool_historySearched"), () => t("otto.tool_historySearching"), "clock"],
  cc_list_sessions: [() => t("otto.tool_ccListed"), () => t("otto.tool_ccListing"), "sessions"],
  cc_read_session: [() => t("otto.tool_ccRead"), () => t("otto.tool_ccReading"), "sessions"],
  cc_list_folders: [() => t("otto.tool_ccFolders"), () => t("otto.tool_ccFoldersRunning"), "folder"],
  cc_send_prompt: [() => t("otto.tool_ccSend"), () => t("otto.tool_ccSendRunning"), "terminal"],
  cc_start_session: [() => t("otto.tool_ccStart"), () => t("otto.tool_ccStartRunning"), "terminal"],
  cc_rename_session: [() => t("otto.tool_ccRename"), () => t("otto.tool_ccRenameRunning"), "terminal"],
  cc_projects: [() => t("otto.tool_ccProjects"), () => t("otto.tool_ccProjectsRunning"), "sessions"],
  cc_read_status_doc: [() => t("otto.tool_ccStatusDoc"), () => t("otto.tool_ccStatusDocRunning"), "file"],
  // 화면(O-77): 위쪽 탭·대화 안 문서
  tab_list: [() => t("otto.tool_tabRead"), () => t("otto.tool_tabReading"), "sessions"],
  tab_open: [() => t("otto.tool_tabOpened"), () => t("otto.tool_tabOpening"), "sessions"],
  tab_close: [() => t("otto.tool_tabClosed"), () => t("otto.tool_tabClosing"), "sessions"],
  board_show: [() => t("otto.tool_boardShown"), () => t("otto.tool_boardShowing"), "chart"],
  board_update: [() => t("otto.tool_boardUpdated"), () => t("otto.tool_boardShowing"), "chart"],
  board_keep: [() => t("otto.tool_boardKept"), () => t("otto.tool_boardKeeping"), "chart"],
  board_read: [() => t("otto.tool_boardRead"), () => t("otto.tool_boardReading"), "chart"],
  board_list: [() => t("otto.tool_boardRead"), () => t("otto.tool_boardReading"), "chart"],
  doc_show: [() => t("otto.tool_docShown"), () => t("otto.tool_docShowing"), "file"],
  doc_update: [() => t("otto.tool_docUpdated"), () => t("otto.tool_docUpdating"), "file"],
  doc_read: [() => t("otto.tool_docRead"), () => t("otto.tool_docReading"), "file"],
  doc_list: [() => t("otto.tool_docRead"), () => t("otto.tool_docReading"), "file"],
  // 웹 읽기(11-10 — OTTO 내장 도구 둘, 승인 카드 없음)
  WebSearch: [() => t("otto.tool_webSearched"), () => t("otto.tool_webSearching"), "search"],
  WebFetch: [() => t("otto.tool_webFetched"), () => t("otto.tool_webFetching"), "external"],
};

/** mcp__<서버>__<도구> → 도구 짧은 이름(서버가 없는 이름은 그대로) */
export const shortTool = (name: string) => (name.includes("__") ? name.slice(name.lastIndexOf("__") + 2) : name);
const serverOf = (name: string) => (name.startsWith("mcp__") ? (name.split("__")[1] ?? "") : "");

export interface ToolInfo {
  icon: IconName;
  /** 끝난 줄 글 */
  label: string;
  /** 하는 중 글(답을 기다리는 동안) */
  running: string;
  /** 모르는 도구 — 이름을 고정폭 글자로 */
  raw: boolean;
  /** Google 도구(연결이 끊기면 실패 줄에 「설정 열기」) */
  google: boolean;
}

/**
 * 도구 이름 → 줄 모양. Google 은 읽기(list·search·read·get)면 "살펴봄", 쓰기면 "승인 요청"(쓰기는 모두 승인 카드 — NOTES 10-16).
 * 모르는 도구는 짧은 이름 그대로(code 아이콘).
 */
export function toolInfo(name: string): ToolInfo {
  const short = shortTool(name);
  const named = NAMED[short];
  if (named) return { label: named[0](), running: named[1](), icon: named[2], raw: false, google: false };
  const server = serverOf(name);
  const g = short.match(/^([a-z]+)_([a-z]+)/);
  const svc = g ? SERVICE[g[1]!] : undefined;
  if (svc && (server === "google" || server === "")) {
    const read = /^(list|search|read|get)/.test(g![2]!);
    return read
      ? { label: t("otto.svcRead", { where: svc.where }), running: t("otto.svcReading", { where: svc.where }), icon: read && g![2] === "search" ? "search" : svc.icon, raw: false, google: true }
      : { label: t("otto.svcAsk", { where: svc.where }), running: t("otto.svcAsking", { where: svc.where }), icon: svc.icon, raw: false, google: true };
  }
  if (server === "google") return { label: short, running: t("otto.googleReading"), icon: "google", raw: true, google: true };
  return { label: short, running: t("otto.working"), icon: "code", raw: true, google: false };
}

/** 답을 기다리는 동안 「…하는 중」 한 줄 */
export const toolRunning = (name: string) => toolInfo(name).running;

// ── 결과물 카드 ─────────────────────────

export const ARTIFACT: Record<MessageArtifact["kind"], { label: string; icon: IconName; open: string; note?: string }> = {
  doc: { get label() { return t("otto.artDoc"); }, icon: "file", get open() { return t("otto.openDocs"); } },
  draft: { get label() { return t("otto.artDraft"); }, icon: "mail", get open() { return t("otto.openGmail"); }, get note() { return t("otto.draftNote"); } },
  event: { get label() { return t("otto.artEvent"); }, icon: "calendar", get open() { return t("otto.openCalendar"); } },
  task: { get label() { return t("otto.artTask"); }, icon: "check", get open() { return t("otto.open"); } },
  link: { get label() { return t("otto.artLink"); }, icon: "link", get open() { return t("otto.open"); } },
};

/** 여는 버튼은 https 주소일 때만(javascript: 등은 버림) */
export const safeUrl = (url: string | undefined): string | null => (url && /^https:\/\/[^\s]+$/i.test(url) ? url : null);

/** 서버가 준 칸을 믿기 전에 모양을 거른다(옛 답·모르는 종류는 뺀다) */
export function toolsOf(m: { tools?: unknown }): MessageTool[] {
  return Array.isArray(m.tools) ? (m.tools as MessageTool[]).filter((x) => x && typeof x.name === "string" && typeof x.ok === "boolean") : [];
}
export function artifactsOf(m: { artifacts?: unknown }): MessageArtifact[] {
  return Array.isArray(m.artifacts) ? (m.artifacts as MessageArtifact[]).filter((a) => a && typeof a.title === "string" && a.kind in ARTIFACT) : [];
}

// ── 오류 ─────────────────────────────────

/**
 * 오류 글이 Google 연결 문제로 보이나(설계서 chat.js needsGoogle 을 OTTO 문구에 맞게). core 는 "Google 다시 연결 필요: …"
 * (describeGoogleError), 토큰 만료는 invalid_grant 로 온다.
 */
export const GOOGLE_ERROR = /google[^\n]{0,20}(다시 연결|연결(이)? 끊|연결(되지|돼 있지|되어 있지) 않)|다시 연결 필요|invalid_grant|unauthenticated|not connected|reconnect/i;
export const needsGoogle = (text: string | null | undefined) => !!text && GOOGLE_ERROR.test(text);

/** 끊긴 답의 오류 글(core 가 meta.error 에 둔다) */
export function errorOf(m: { status: string; meta: Record<string, unknown> | null }): string | null {
  if (m.status !== "error") return null;
  const e = m.meta?.error;
  return typeof e === "string" && e.trim() ? e.trim() : null;
}

// ── 예시 칩 ─────────────────────────────

/** OTTO 홈 입력칸 위 예시. 누르면 입력칸에 글을 채우고 대화로(보내지는 않는다) */
export const SUGGESTIONS: { icon: IconName; title: string; text: string }[] = [
  { icon: "calendar", get title() { return t("otto.sugTodayTitle"); }, get text() { return t("otto.sugTodayText"); } },
  { icon: "plus", get title() { return t("otto.sugAddTitle"); }, get text() { return t("otto.sugAddText"); } },
  { icon: "check", get title() { return t("otto.sugTodoTitle"); }, get text() { return t("otto.sugTodoText"); } },
  { icon: "mail", get title() { return t("otto.sugMailTitle"); }, get text() { return t("otto.sugMailText"); } },
];

/** 「브리핑」 칩: 다른 칩과 달리 입력칸에 채우지 않고 바로 브리핑을 부른다(POST /api/otto/briefing) */
export const BRIEFING_CHIP = { icon: "megaphone" as IconName, get title() { return t("otto.briefing"); } };

// ── @ 보내기 ─────────────────────────────

/**
 * 입력칸 글에서 커서 바로 앞의 `@…` 조각(세션 고르기). `@` 는 글 맨 앞이거나 빈칸 뒤여야 한다(메일 주소 a@b 는 아님),
 * `@` 뒤엔 빈칸 없이. 아니면 null. start 는 `@` 자리, query 는 뒤 글.
 */
export function atQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const m = before.match(/(^|\s)@([^\s@]*)$/);
  if (!m) return null;
  return { start: before.length - m[2]!.length - 1, query: m[2]! };
}

/**
 * 커서 바로 앞의 `#…` 조각(프로젝트 고르기 — 12-05 홈 「프로젝트에 시키기」). 규칙은 atQuery 와 같다(맨 앞이거나 빈칸 뒤, 뒤엔 빈칸 없이).
 */
export function hashQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const m = before.match(/(^|\s)#([^\s#]*)$/);
  if (!m) return null;
  return { start: before.length - m[2]!.length - 1, query: m[2]! };
}

/** # 뒤 글로 프로젝트 거르기(이름에 들어 있으면, 대소문자 무시). 이름이 그 글로 시작하는 것이 먼저 */
export function matchProjects<T extends { name: string }>(projects: T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return projects;
  const hit = projects.filter((p) => p.name.toLowerCase().includes(q));
  return [...hit.filter((p) => p.name.toLowerCase().startsWith(q)), ...hit.filter((p) => !p.name.toLowerCase().startsWith(q))];
}

/** 고른 `@…` 조각을 글에서 뺀다(뒤 빈칸 하나도). 커서 자리를 같이 준다 */
export function dropAt(text: string, start: number, caret: number): { text: string; caret: number } {
  const rest = text.slice(caret).replace(/^ /, "");
  const head = text.slice(0, start);
  return { text: head + rest, caret: head.length };
}

/** @ 로 보낼 수 있는 세션: 살아 있고(끝나지 않음) herdr 안에서 돌며 호스트가 붙어 있는 것. 최근 움직인 차례 */
export function sendableSessions<T extends Pick<CcSession, "state" | "viaHerdr" | "hostConnected" | "updatedAt"> & { agent?: string | undefined }>(sessions: T[]): T[] {
  return sessions.filter((s) => s.state !== "ended" && (s.viaHerdr || !!s.agent) && s.hostConnected).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
}

/** @ 뒤 글로 거르기: 「워크스페이스 · 이름」·폴더에 들어 있으면(대소문자 무시) */
export function matchSessions<T extends Pick<CcSession, "workspace" | "cwd" | "name" | "title" | "sessionId">>(sessions: T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return sessions;
  return sessions.filter((s) => `${sessionDisplayName(s)} ${s.cwd ?? ""}`.toLowerCase().includes(q));
}

/** 대화의 「세션에 보냄」 줄: 모양이 맞을 때만(아니면 null — 보통 내 말로 그린다) */
export function ccSentOf(meta: Record<string, unknown> | null | undefined): CcSent | null {
  const c = meta?.ccSent as Partial<CcSent> | undefined;
  return c && typeof c.host === "string" && typeof c.sessionId === "string" ? { host: c.host, sessionId: c.sessionId, name: typeof c.name === "string" && c.name ? c.name : t("otto.session") } : null;
}

// ── 답을 기다리는 동안 ─────────────────────

export interface Draft {
  threadId: string;
  userText: string;
  text: string;
  /** 지금 도는 도구(글이 흘러오기 시작하면 끝난 것으로) */
  tool: string | null;
  /** 이번 답에서 부른 도구 이름(부른 순서) */
  tools: string[];
  phase: "waiting" | "streaming" | "lost";
  /** 서버가 내 말을 저장한 번호(그 뒤로는 저장된 칩이 보이고 보내는 중 칩은 접는다) */
  savedId?: string;
}

export const newDraft = (threadId: string, userText: string): Draft => ({ threadId, userText, text: "", tool: null, tools: [], phase: "waiting" });

/** 스트림 이벤트 하나 → 다음 초안(user·done·error 는 초안을 바꾸지 않는다 — 저장된 답을 다시 읽어 바꾼다) */
export function applyTurnEvent(d: Draft, e: TurnEvent): Draft {
  if (e.type === "delta") return { ...d, text: d.text + e.text, tool: null, phase: "streaming" };
  if (e.type === "tool") return { ...d, tool: e.name, tools: [...d.tools, e.name] };
  return d;
}
