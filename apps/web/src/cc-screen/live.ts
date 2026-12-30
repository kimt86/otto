// 세션 화면 진행 표시·추천 문구의 순수 계산(1차 A+C — research/2026-10-26-cc-진행표시/계획.md, 원문 3.4·5절).
// 화면(live-band.tsx·composer.tsx)과 주기(use-live.ts)는 이 함수들만 보고 정한다 — 시험은 live.test.ts.
import type { CcSession, LiveState, TranscriptItem } from "../api.ts";
import { t } from "../i18n.ts";

/** 주기(원문 3.4절): 작업 중 1.5초, 아니면 5초, 409·404 면 20초 뒤, 그 밖의 실패는 5→10→20→30초 */
export const LIVE_BUSY_MS = 1500;
export const LIVE_IDLE_MS = 5000;
export const LIVE_CONFLICT_MS = 20_000;
export const LIVE_FAIL_MS = [5000, 10_000, 20_000, 30_000] as const;
/** 끝난 뒤 완료 줄을 보이는 시간 */
export const DONE_LINE_MS = 6000;
/** 앞 글자를 돌리는 간격과 차례 */
export const SPIN_MS = 120;
export const SPIN_GLYPHS = ["·", "✢", "✳", "✶", "✻", "✽"] as const;
/** 중지를 누른 뒤 화면이 아직 작업 중이어도 띠를 숨겨 두는 시간(Esc 가 안 먹었으면 다시 보인다) */
export const STOP_HIDE_MS = 10_000;

/**
 * 화면 읽기 결과.
 *  off: 부르지 않음(끝남·herdr 밖·relay 끊김 — sendBlock) / loading: 처음 묻는 중 / ok: 읽음(at = 받은 시각 ms)
 *  unavailable: 못 읽음 — why old(409: 옛 relay·relay 끊김) · missing(404: 옛 core·끝난 세션) · error(그 밖, fails 번째 실패)
 */
export type LiveStatus =
  | { kind: "off"; reason: string }
  | { kind: "loading" }
  | { kind: "ok"; live: LiveState; at: number }
  | { kind: "unavailable"; why: "old" | "missing" | "error"; reason: string; fails: number };

export const LIVE_PUSH_MS = 20_000;

/** 다음에 물을 때까지(ms) */
export function nextDelay(s: LiveStatus, working: boolean): number {
  if (s.kind === "unavailable") return s.why === "error" ? LIVE_FAIL_MS[Math.min(s.fails, LIVE_FAIL_MS.length) - 1] ?? LIVE_FAIL_MS[0] : LIVE_CONFLICT_MS;
  // 바뀔 때마다 밀어 주는 세션(O-120)은 가끔만 묻는다 — 이 물음이 「계속 밀어 달라」는 뜻도 된다
  if (s.kind === "ok" && (s.live as { push?: boolean }).push) return LIVE_PUSH_MS;
  if (s.kind === "ok") return s.live.busy || working ? LIVE_BUSY_MS : LIVE_IDLE_MS;
  return working ? LIVE_BUSY_MS : LIVE_IDLE_MS;
}

/** 경과 시간 글: 12초 · 1분 34초 · 1시간 2분 · 1일 2시간 */
export function formatElapsed(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  if (s < 60) return t("session.liveSec", { s });
  if (s < 3600) return t("session.liveMinSec", { m: Math.floor(s / 60), s: s % 60 });
  if (s < 86_400) return t("session.liveHourMin", { h: Math.floor(s / 3600), m: Math.floor((s % 3600) / 60) });
  return t("session.liveDayHour", { d: Math.floor(s / 86_400), h: Math.floor((s % 86_400) / 3600) });
}

/** 토큰 글: 받은 글 뒤에 " 토큰"만(화살표를 또 붙이지 않는다 — 원문 8절 함정) */
export const tokensText = (tokens: string) => t("session.liveTokens", { tokens });

/**
 * 진행 띠 모양. live: 화면에서 읽음, fallback: 세션 상태로 대신(모양이 다르고, 마우스를 올리면 까닭).
 * fallback 의 source — unread: 화면을 못 읽음(409·404·실패·herdr 밖), noline: 읽었지만 진행·기다림 줄이 없는데 세션은 작업 중
 * (서브 에이전트를 기다리는 메인 세션이 이런 모양 — 계획.md 「측정 M1 뒤」)
 */
export type Band =
  | { kind: "live"; verb: string | null; waitingAgents: number | null; elapsedSec: number | null; at: number; tokens: string | null }
  | { kind: "fallback"; source: "unread" | "noline"; since: string | null; background: number; reason: string };

/** 화면엔 진행 줄이 없는데 세션이 작업 중일 때 대신 보이는 띠의 까닭 */
export const noLineReason = () => t("session.liveNoLineReason");

/**
 * 띠를 보일지·어떤 모양인지. stoppedAt: 사용자가 중지를 누른 시각(ms) — 그 뒤 화면이 작업 중을 멈출 때까지 띠를 숨긴다.
 * 화면에 진행·기다림 줄이 있으면 화면을 믿는다. 줄이 없거나 못 읽으면 세션 상태가 「작업 중」일 때만 대신 보인다
 * (읽었는데 줄이 없을 때는 source noline — 서브 에이전트를 기다리는 메인 세션).
 */
export function bandOf(s: LiveStatus, session: Pick<CcSession, "state" | "stateAt" | "lastPromptAt" | "background">, stoppedAt: number | null, now: number): Band | null {
  const stopped = stoppedAt !== null && now - stoppedAt < STOP_HIDE_MS;
  if (s.kind === "loading" || stopped) return null;
  if (s.kind === "ok" && (s.live.busy || s.live.waitingAgents !== null)) {
    return { kind: "live", verb: s.live.verb, waitingAgents: s.live.waitingAgents, elapsedSec: s.live.elapsedSec, at: s.at, tokens: s.live.tokens };
  }
  if (session.state !== "working") return null;
  const since = session.lastPromptAt ?? session.stateAt;
  const background = session.background ?? 0;
  if (s.kind === "ok") return { kind: "fallback", source: "noline", since, background, reason: noLineReason() };
  return { kind: "fallback", source: "unread", since, background, reason: s.reason };
}

/**
 * 경과 시간의 기준점: 시각 at(ms)에 base 초였다 → 지금은 base + (지금 − at) 초. 앱이 이것으로 1초마다 1씩 늘린다.
 * key 가 같은 동안(같은 작업)은 기준점을 지키고, 새 응답이 와도 뒤로 가지 않는다(nextAnchor).
 */
export interface ElapsedAnchor {
  key: string;
  base: number;
  at: number;
}

/** 이 띠만 보고 정한 기준점(경과를 모르면 null) */
export function anchorOf(b: Band): ElapsedAnchor | null {
  if (b.kind === "live") return b.elapsedSec === null ? null : { key: `live|${b.verb ?? ""}|${b.waitingAgents === null ? "" : "wait"}`, base: b.elapsedSec, at: b.at };
  const at = b.since ? Date.parse(b.since) : NaN;
  return Number.isFinite(at) ? { key: `fallback|${b.since}`, base: 0, at } : null;
}

/** 기준점에서 센 경과 초(기준 앞 시각이면 base) */
export function anchoredElapsed(a: ElapsedAnchor, now: number): number {
  return a.base + Math.max(0, Math.floor((now - a.at) / 1000));
}

/** 화면 값이 앱 값보다 이만큼(초) 앞서면 기준점을 화면 값으로 옮긴다. 1초 차이는 읽는 시차라 두어, 걸음이 1초 1씩으로 고르게 */
export const ELAPSED_CATCHUP_SEC = 2;

/**
 * 화면 값이 앱 값보다 이만큼(초) 넘게 작으면 같은 작업이 아니라 새 작업으로 본다(동사가 우연히 같은 다음 작업 등).
 * 같은 작업에서 화면 값이 앱 값보다 작은 것은 읽는 시차(1초 남짓)와, 1시간이 넘으면 화면이 분 단위로만 보이는 것(59초)뿐이다.
 */
export const ELAPSED_RESET_SEC = 5;
const resetSlack = (screenSec: number) => (screenSec >= 3600 ? 60 : 0) + ELAPSED_RESET_SEC;

/**
 * 새 띠가 오면 기준점을 어떻게 할지(측정 M1 FAIL 고침 — 예전엔 응답마다 기준을 받은 시각으로 옮겨 1.5초마다만 1~2씩 뛰었다).
 *  - 처음이거나 다른 작업(key 가 다름: 띠 종류·동사·기다림 줄이 바뀜)이면 새 기준점.
 *  - 같은 작업이면 지금 기준점을 지킨다. 화면 값이 앱 값보다 ELAPSED_CATCHUP_SEC 이상 앞설 때만 화면 값으로 옮긴다(앞으로만).
 *    화면 값이 앱 값보다 조금 작아도(읽는 시차, 1시간 넘어 분 단위로만 보이는 때) 뒤로 가지 않는다.
 *  - 화면 값이 그보다 훨씬 작으면(resetSlack 초과) 새 작업이라 새 기준점.
 */
export function nextAnchor(prev: ElapsedAnchor | null, b: Band): ElapsedAnchor | null {
  const cand = anchorOf(b);
  if (!cand) return null;
  if (!prev || prev.key !== cand.key) return cand;
  const cur = anchoredElapsed(prev, cand.at);
  if (cand.base >= cur + ELAPSED_CATCHUP_SEC) return cand;
  if (cand.base + resetSlack(cand.base) < cur) return cand;
  return prev;
}

/** 띠의 경과 초(이 띠 하나만 볼 때): 화면에서 읽은 값 + 받은 뒤 흐른 시간 */
export function bandElapsed(b: Band, now: number): number | null {
  const a = anchorOf(b);
  return a ? anchoredElapsed(a, now) : null;
}

/** 띠 글(앞 글자 뺀 것). 화면 원문이 아니라 푼 값만 쓴다. anchor: 화면이 지켜 온 기준점(없으면 이 띠만 보고) */
export function bandText(b: Band, now: number, anchor: ElapsedAnchor | null = anchorOf(b)): { main: string; elapsed: string | null; tokens: string | null } {
  const sec = anchor ? anchoredElapsed(anchor, now) : null;
  const elapsed = sec === null ? null : formatElapsed(sec);
  if (b.kind === "fallback") return { main: b.background > 0 ? t("session.liveWorkingBg", { n: b.background }) : t("session.liveWorking"), elapsed, tokens: null };
  if (b.waitingAgents !== null) return { main: t("session.liveWaitingAgents", { n: b.waitingAgents }), elapsed, tokens: b.tokens ? tokensText(b.tokens) : null };
  return { main: `${b.verb ?? t("session.liveWorkingVerb")}…`, elapsed, tokens: b.tokens ? tokensText(b.tokens) : null };
}

/** 대신 보이는 띠에 마우스를 올리면 보이는 까닭 */
export function fallbackTitle(b: Extract<Band, { kind: "fallback" }>): string {
  if (b.source === "noline") return t("session.liveFallbackNoLine", { reason: b.reason });
  return t("session.liveFallbackUnread", { reason: b.reason });
}

/** 완료 줄 글: `✻ Baked · 55초` */
export function doneText(d: NonNullable<LiveState["done"]>): string {
  return `✻ ${d.verb} · ${formatElapsed(d.durationSec)}`;
}

/**
 * 완료 줄을 새로 띄울지: 직전 화면이 작업 중이었고 지금은 아니며, 화면에 완료 줄이 있고, 사용자가 중지하지 않았을 때만.
 * (처음 열었을 때 남아 있던 지난 완료 줄은 띄우지 않는다)
 */
export function shouldShowDone(prevBusy: boolean, next: LiveState, stopped: boolean): boolean {
  return prevBusy && !next.busy && next.done !== null && !stopped;
}

/**
 * 입력창에 겹쳐 보일 추천 문구. 화면을 읽었고, 작업 중이 아니고(화면·세션 둘 다), 응답 기다림(권한 창 — 실측 견본 없음)도 아니고,
 * 입력창이 비었고, 보낸 뒤 지운 추천(dismissed)이 아닐 때만.
 */
export function suggestionOf(s: LiveStatus, session: Pick<CcSession, "state">, text: string, dismissed: string | null): string | null {
  if (s.kind !== "ok" || s.live.busy || !s.live.suggestion) return null;
  if (session.state === "working" || session.state === "needs_attention") return null;
  if (text !== "" || s.live.suggestion === dismissed) return null;
  return s.live.suggestion;
}

/** 안내 줄(입력창 아래 한 줄): 화면의 안내 조각을 ` · ` 로 */
export function tipsOf(s: LiveStatus): string | null {
  return s.kind === "ok" && s.live.tips.length ? s.live.tips.join(", ") : null;
}

/** Tab·→ 로 추천 채우기(Shift·Alt·Ctrl·Meta 와 함께면 아니다, 한글 조합 중도 아니다) */
export function isFillKey(e: { key: string; shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean; isComposing?: boolean }): boolean {
  return (e.key === "Tab" || e.key === "ArrowRight") && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && !e.isComposing;
}

/** 입력창 Esc 로 중지(수정 키 없이, 조합 중이 아니고, 멈출 수 있을 때) */
export function isStopKey(e: { key: string; shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean; isComposing?: boolean }): boolean {
  return e.key === "Escape" && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && !e.isComposing;
}

/** 견주기용: 빈칸·마크다운 꾸밈 글자를 뺀 글 */
const bare = (t: string) => t.replace(/[\s*_`#>[\]()~|-]/g, "");

/**
 * 기록 아래에 덧붙일 「아직 기록에 안 쓰인 답 글」(2026-10-30): 화면에서 읽은 질문·권한 창 위 답 글(LiveState.pendingReply)이 있고
 * 기록의 최근 답 글(뒤에서 3개)에 아직 없을 때만. Claude Code 가 창이 떠 있는 동안 그 답을 기록 파일에 안 쓰기 때문 —
 * 나중에 기록에 쓰이면 저절로 사라진다. 화면 글은 줄바꿈·꾸밈이 달라 앞 60자(빈칸·꾸밈 뺀)로 견준다.
 */
export function pendingReplyOf(s: LiveStatus, items: readonly TranscriptItem[] | undefined): string | null {
  if (s.kind !== "ok" || !s.live.pendingReply) return null;
  const head = bare(s.live.pendingReply).slice(0, 60);
  if (!head) return null;
  const recent = (items ?? []).filter((x): x is Extract<TranscriptItem, { kind: "assistant" }> => x.kind === "assistant").slice(-3);
  return recent.some((x) => bare(x.text).includes(head)) ? null : s.live.pendingReply;
}
