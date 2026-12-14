// Claude Code 세션 표시 부품: 상태 표(STATE)·이름·컨텍스트 글. (옛 세션 줄·사용량 막대는 D2-9 에서 지웠다)
// 세션을 누르면 상세 화면(#/workshop/session/<호스트>/<세션>) — session-detail.tsx.
import { sessionOwnName, workspaceName } from "@otto/shared/workspace";
import { createContext, useContext } from "react";
import type { CcSession, CcState, ShellInfo } from "./api.ts";
import { tokensText } from "./usage.ts";
import { language, t as tt, useT } from "./i18n.ts";
import "./sessions.css";

/** 보기 전용 세션의 까닭 한 줄 — 모모 웹 터미널에서 띄운 claude 도 herdr 밖이라 보기만 된다(2026-10-26 조사) */
export const viewOnlyWhy = () => tt("workshop.sessionsViewOnlyWhy");

export const STATE: Record<CcState, { label: string; tone: string; order: number }> = {
  needs_attention: { get label() { return tt("workshop.sessionsStateNeedsAttention"); }, tone: "attn", order: 0 },
  error: { get label() { return tt("workshop.sessionsStateError"); }, tone: "bad", order: 1 },
  done: { get label() { return tt("workshop.sessionsStateDone"); }, tone: "done", order: 2 },
  working: { get label() { return tt("workshop.sessionsStateWorking"); }, tone: "busy", order: 3 },
  waiting_input: { get label() { return tt("workshop.sessionsStateWaiting"); }, tone: "idle", order: 4 },
  unknown: { get label() { return tt("workshop.sessionsStateUnknown"); }, tone: "idle", order: 5 },
  ended: { get label() { return tt("workshop.sessionsStateEnded"); }, tone: "gone", order: 6 },
};

export function ago(iso: string, now: number): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return tt("workshop.sessionsJustNow");
  if (s < 3600) return tt("workshop.sessionsMinAgo", { n: Math.floor(s / 60) });
  if (s < 86400) return tt("workshop.sessionsHourAgo", { n: Math.floor(s / 3600) });
  return new Date(iso).toLocaleDateString(language() === "en" ? "en-US" : "ko-KR", { month: "numeric", day: "numeric" });
}

/** /Users/name/Projects/otto → ~/Projects/otto */
export const shortPath = (p: string | null) => (p ? p.replace(/^\/(Users|home)\/[^/]+/, "~") : "");

/** 보이는 이름: /rename 이름 → 터미널 제목 → 폴더 → 세션 ID 앞자리. 막 띄운 세션의 기본 제목("Claude Code")은 폴더 이름으로. */
export type NamedSession = Pick<CcSession, "name" | "title" | "cwd" | "sessionId" | "workspace">;
export const sessionTitle = (s: NamedSession) =>
  s.name || (s.title && s.title !== "Claude Code" ? s.title : "") || s.cwd?.split("/").filter(Boolean).pop() || s.sessionId.slice(0, 8);

// ── 워크스페이스 이름(research/2026-10-22-워크스페이스-구분/계획.md) — 이름 규칙은 core 와 같이 @otto/shared/workspace 에 ──

/**
 * 화면에서 세션 가리키기: 워크스페이스 이름(알약, 줄지 않음) + 세션 이름(넘치면 먼저 줄어듦).
 * 글 한 줄 sessionDisplayName("momo · main")과 같은 규칙: 세션 이름이 없거나 워크스페이스 이름과 같으면(대소문자 무시) 알약 하나만,
 * 워크스페이스 이름이 없으면 세션 이름(→ 세션 ID 앞 8자 → "세션")만 알약 없이.
 * wrap: 여러 줄로 흐르는 자리(개요 카드 제목 2줄) — 알약은 줄 안 글처럼 앞에 붙는다.
 * inWorkspace: 워크스페이스 묶음 아래(머리에 워크스페이스 이름이 있는 자리 — 2026-10-27 사이드바·개요) — 알약 없이 세션 이름(→ 세션 ID 앞 8자)만.
 */
export function SessionLabel({ s, className, wrap = false, inWorkspace = false }: { s: NamedSession; className?: string; wrap?: boolean; inWorkspace?: boolean }) {
  const t = useT();
  const ws = inWorkspace ? "" : workspaceName(s);
  const own = sessionOwnName(s);
  const title = ws ? (own && own.toLowerCase() !== ws.toLowerCase() ? own : "") : own || s.sessionId.slice(0, 8) || t("workshop.sessionsFallback");
  return (
    <span className={`sname${wrap ? " sname--wrap" : ""}${className ? ` ${className}` : ""}`}>
      {ws && <span className="sname__ws">{ws}</span>}
      {title && <span className="sname__title">{title}</span>}
    </span>
  );
}

/** 지금 세션 목록(App 이 넣는다) — 승인 카드처럼 세션 목록을 받지 않는 부품이 host·sessionId 로 세션을 찾을 때 */
export const SessionsContext = createContext<CcSession[]>([]);
export function useSessionOf(host: string | null | undefined, sessionId: string | null | undefined): CcSession | null {
  const list = useContext(SessionsContext);
  if (!host || !sessionId) return null;
  return list.find((s) => s.host === host && s.sessionId === sessionId) ?? null;
}

/** 상태 글자. 백그라운드 서브에이전트를 기다리는 중이면 그렇게 적는다. */
export const stateLabel = (s: CcSession) => (s.state === "working" && (s.background ?? 0) > 0 ? tt("workshop.sessionsAgents", { count: s.background ?? 0 }) : STATE[s.state].label);

export const sessionKey = (s: { host: string; sessionId: string }) => `${s.host}/${s.sessionId}`;
export const sessionHash = (s: { host: string; sessionId: string }) => `#/workshop/session/${encodeURIComponent(s.host)}/${encodeURIComponent(s.sessionId)}`;

export const TERM_ICON = (
  <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true">
    <rect x="2.5" y="3.5" width="15" height="13" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
    <path d="m6 8 2.5 2L6 12M10.5 12.5h3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export type HostShells = { host: string; connected: boolean; shells: ShellInfo[] };

/** 컨텍스트 한 줄: "컨텍스트 47% · 466k/1M" */
export function ctxText(c: NonNullable<CcSession["ctx"]>): string {
  const rest = c.tokens !== undefined && c.window ? `, ${tokensText(c.tokens)}/${tokensText(c.window)}` : "";
  return tt("workshop.sessionsCtx", { pct: Math.round(c.percent), rest });
}

