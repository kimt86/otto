// 탭에 붙는 세션 상태(O-82) — 판정은 왼쪽 단 「지금 볼 것」과 같은 pickKind 하나. 그래서 두 자리가 어긋나지 않는다(순수 함수).
//   질문·승인 → 오류 → 도는 중 → 끝남(아직 안 봄) → 쉬는 중 → 닫힘. 그리기는 tab-mark.tsx.
import type { Approval, CcSession } from "../api.ts";
import { askKindOfCard, type AskKinds } from "../asking-model.ts";
import { sessionOwnTitle } from "../cc-screen/session-header.tsx";
import { parseHash } from "../nav.ts";
import { runFor } from "../running.tsx";
import { ago, sessionHash, sessionKey } from "../sessions.tsx";
import { pickKind, type PickKind } from "./recommend.ts";

export type TabKind = PickKind | "rest" | "ended";
/** 탭에 그리는 표시 — 질문과 승인은 한 모양 */
export type TabMarkKind = "ask" | "error" | "running" | "done" | "rest" | "ended";
export const markOf = (k: TabKind): TabMarkKind => (k === "question" || k === "approval" ? "ask" : k);
/** 급한 차례 */
const RANK: readonly TabMarkKind[] = ["ask", "error", "running", "done", "rest", "ended"];
/** 프로젝트 탭에 수를 적는 상태(쉬는 것은 세지 않는다) */
export const COUNTED = ["ask", "error", "running", "done"] as const satisfies readonly TabMarkKind[];

export interface TabRow {
  key: string;
  href: string;
  title: string;
  kind: TabKind;
  /** 도는 것은 얼마나(「12분」), 나머지는 언제(「3분 전」) */
  when: string;
  /** 무엇을 묻나 · 왜 멈췄나 · 무엇을 하나 · 무엇을 마쳤나 · 마지막 지시 */
  line: string;
  model: string;
  /** 컨텍스트 % */
  ctx: number | null;
}
export type TabState = { kind: "session"; row: TabRow } | { kind: "project"; rows: TabRow[]; counts: Partial<Record<TabMarkKind, number>> } | { kind: "asks"; n: number };

const oneLine = (v: string | null | undefined): string => (v ?? "").replace(/\s+/g, " ").trim().slice(0, 160);

/** 기다리는 카드 → 세션별 묻는 말 한 줄(먼저 온 카드 것) */
export function askLines(pending: readonly Approval[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const a of pending) {
    const c = askKindOfCard(a);
    if (!c || out.has(c.key)) continue;
    const q = (a.payload as { questions?: { question?: unknown }[] }).questions?.[0]?.question;
    out.set(c.key, oneLine(typeof q === "string" && q ? q : a.summary));
  }
  return out;
}

interface Ctx {
  kinds: AskKinds;
  asks: ReadonlyMap<string, string>;
  /** 세션 키 → 마지막으로 연 시각(ms) */
  seen: Readonly<Record<string, number>>;
  now: number;
}

export function tabRow(s: CcSession, c: Ctx): TabRow {
  const kind: TabKind = pickKind(s, c.kinds, c.seen, c.now) ?? (s.state === "ended" ? "ended" : "rest");
  const mark = markOf(kind);
  const line = mark === "ask" ? c.asks.get(sessionKey(s)) || s.situation?.wait : mark === "error" ? s.lastError : mark === "running" ? s.taskLine : mark === "done" ? s.situation?.did : s.lastPrompt;
  return {
    key: sessionKey(s),
    href: sessionHash(s),
    title: sessionOwnTitle(s),
    kind,
    when: kind === "running" ? runFor(s.stateAt, c.now) : ago(kind === "ended" ? (s.endedAt ?? s.stateAt) : s.stateAt, c.now),
    line: oneLine(line),
    model: s.model ?? "",
    ctx: s.ctx && kind !== "ended" ? Math.round(s.ctx.percent) : null,
  };
}

/** 탭 하나의 상태. 세션·프로젝트·OTTO 가 아니거나 알 수 없으면 null */
export function tabState(hash: string, d: Ctx & { sessions: readonly CcSession[]; projects: readonly { id: string; sessions: readonly { host: string; sessionId: string }[] }[]; ottoAsks: number }): TabState | null {
  const r = parseHash(hash).route;
  if (r.view === "talk") return d.ottoAsks ? { kind: "asks", n: d.ottoAsks } : null;
  if (r.view === "session") {
    const s = d.sessions.find((x) => sessionKey(x) === `${r.host}/${r.sessionId}`);
    return s ? { kind: "session", row: tabRow(s, d) } : null;
  }
  if (r.view !== "tab" || r.tab !== "workshop" || r.path[0] !== "projects" || !r.path[1]) return null;
  const mine = new Set(d.projects.find((p) => p.id === r.path[1])?.sessions.map((s) => `${s.host}/${s.sessionId}`));
  const rows = d.sessions
    .filter((s) => s.state !== "ended" && mine.has(sessionKey(s)))
    .sort((a, b) => Date.parse(b.stateAt) - Date.parse(a.stateAt))
    .map((s) => tabRow(s, d))
    .sort((a, b) => RANK.indexOf(markOf(a.kind)) - RANK.indexOf(markOf(b.kind)));
  if (!rows.length) return null;
  const counts: Partial<Record<TabMarkKind, number>> = {};
  for (const x of rows) counts[markOf(x.kind)] = (counts[markOf(x.kind)] ?? 0) + 1;
  return { kind: "project", rows, counts };
}
