// 소식 카드(2026-11-01 앱 틀 다시 A6 — research/2026-11-01-앱-틀-다시/기준.md)의 계산(순수 함수). 화면은 news-feed.tsx.
// 보고·브리핑 메시지 → 거르기(전체 · 보고 · 브리핑) → 날짜 묶음(오늘 · 어제 · 날짜, 최근 것부터) → 카드(출처 · 종류 · 시각 · 제목 · 요점).
// 제목·요점은 @otto/shared/report-summary(core 가 저장 때 meta.title 로 넣은 것과 같은 규칙). 옛 메시지는 meta.title 이 없어 본문 첫 줄로.
import { reportSummary } from "@otto/shared/report-summary";
import type { Approval, CcSession, Message } from "./api.ts";
import { sessionKey } from "./sessions.tsx";

export type NewsFilter = "all" | "report" | "briefing";
export const NEWS_FILTERS: { id: NewsFilter; label: string }[] = [
  { id: "all", label: "전체" },
  { id: "report", label: "보고" },
  { id: "briefing", label: "브리핑" },
];

/** 소식에 오는 메시지인가(모모의 보고·브리핑) */
export const isNews = (m: Pick<Message, "role" | "meta">) => m.role === "assistant" && !!(m.meta?.report || m.meta?.briefing);
export const isBriefing = (m: Pick<Message, "meta">) => !!m.meta?.briefing;

/** 보고 출처(meta.source — 그 보고가 어느 Claude Code 세션 일로 쓰였나). 모양이 틀리거나 없으면 null */
export function sourceOf(m: Pick<Message, "meta">): { host: string; sessionId: string } | null {
  const s = m.meta?.source as { host?: unknown; sessionId?: unknown } | undefined;
  return s && typeof s.host === "string" && s.host && typeof s.sessionId === "string" && s.sessionId ? { host: s.host, sessionId: s.sessionId } : null;
}

/** 카드 제목·요점: 제목은 meta.title(없으면 본문 첫 줄), 요점은 본문 앞 목록 3줄 또는 첫 문단 */
export function newsCard(m: Pick<Message, "meta" | "content">): { title: string; points: string[]; list: boolean } {
  const s = reportSummary(m.content);
  const t = typeof m.meta?.title === "string" && m.meta.title.trim() ? m.meta.title.trim() : s.title;
  return { title: t ?? (isBriefing(m) ? "브리핑" : "보고"), points: s.points, list: s.list };
}

const KST = 9 * 3600_000;
const dayKey = (iso: string) => new Date(Date.parse(iso) + KST).toISOString().slice(0, 10);

export type FeedItem = { kind: "message"; at: string; m: Message } | { kind: "approval"; at: string; a: Approval };

/**
 * 거른 소식을 날짜 묶음으로(최근 것부터). 승인 카드(소식 줄에서 모모가 올린 것)는 「전체」에만, 만든 시각 자리에.
 * 묶음 이름은 dayLabel(오늘 · 어제 · 날짜)로 화면이 붙인다 — 여기선 날짜 키(KST)만.
 */
export function feedGroups(messages: Message[], approvals: Approval[], filter: NewsFilter): { day: string; items: FeedItem[] }[] {
  const ms = messages.filter((m) => isNews(m) && (filter === "all" || (filter === "briefing" ? isBriefing(m) : !isBriefing(m))));
  const items: FeedItem[] = [
    ...ms.map((m): FeedItem => ({ kind: "message", at: m.createdAt, m })),
    ...(filter === "all" ? approvals.map((a): FeedItem => ({ kind: "approval", at: a.createdAt, a })) : []),
  ].sort((x, y) => (x.at < y.at ? 1 : x.at > y.at ? -1 : 0));
  const groups: { day: string; items: FeedItem[] }[] = [];
  for (const it of items) {
    const d = dayKey(it.at);
    const last = groups.at(-1);
    if (last && last.day === d) last.items.push(it);
    else groups.push({ day: d, items: [it] });
  }
  return groups;
}

/** 카드 시각: 한 시간 안이면 「N분 전」, 아니면 「HH:MM」(날짜는 묶음 이름에) */
export function newsTime(iso: string, now: number): string {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 60) return "방금";
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  const d = new Date(Date.parse(iso) + KST);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

// ── 바로 해야 할 것(모모 glance.ts ① 칸 — glance 는 U35a 가 다시 짰으므로 이 두 함수만 여기로) ──

export type ActItem = { kind: "approval"; a: Approval } | { kind: "session"; s: CcSession };

const approvalSession = (a: Pick<Approval, "source" | "payload">): string | null => {
  const p = a.payload as { host?: string; sessionId?: string } | undefined;
  return a.source === "cc" && p?.host && p.sessionId ? `${p.host}/${p.sessionId}` : null;
};

/** 기다리는 승인(만료 빠른 순) + 카드 없이 응답을 기다리는 세션(최근 순) */
export function actionItems(pending: Approval[], sessions: CcSession[]): ActItem[] {
  const approvals = pending.filter((a) => a.status === "pending").sort((a, b) => (a.expiresAt < b.expiresAt ? -1 : a.expiresAt > b.expiresAt ? 1 : 0));
  const withCard = new Set(approvals.map(approvalSession).filter(Boolean));
  const bare = sessions.filter((s) => s.state === "needs_attention" && !withCard.has(sessionKey(s))).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  return [...approvals.map((a): ActItem => ({ kind: "approval", a })), ...bare.map((s): ActItem => ({ kind: "session", s }))];
}

/** 만료까지: "12분" / "2시간" / "3일" / "곧" */
export function untilShort(iso: string, now: number): string {
  const ms = Date.parse(iso) - now;
  if (ms <= 60_000) return "곧";
  if (ms < 3600_000) return `${Math.round(ms / 60_000)}분`;
  if (ms < 24 * 3600_000) return `${Math.floor(ms / 3600_000)}시간`;
  return `${Math.floor(ms / (24 * 3600_000))}일`;
}
