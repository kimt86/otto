// 질문·승인 카드를 기다리는 세션 판정(순수 — decisions O-68). 그리기·문맥은 asking.tsx.
// 판정은 askingOf 하나: 그 세션에 걸린 카드(App 이 읽은 기다리는 승인)가 있으면 카드 종류, 카드가 없는데 상태가 needs_attention 이면 「승인」.
// 카드 종류는 questions 가 실린 카드·세션 결정 카드(claude_code.decide)는 「질문」, 그 밖(권한 카드)은 「승인」. 한 세션에 둘 다 있으면 「질문」.
import type { Approval } from "./api.ts";

export type AskKind = "question" | "approval";
/** 세션 키(host/sessionId) → 기다리는 카드 종류 */
export type AskKinds = ReadonlyMap<string, AskKind>;

/** 판정에 쓰는 세션 칸(세션 목록 · 프로젝트 보고판 줄 모두 맞는다) */
export interface AskTarget {
  host: string;
  sessionId: string;
  state: string;
}

const DECIDE = "claude_code.decide";

/** 카드 한 장의 종류(Claude Code 카드가 아니거나 세션이 없으면 null) */
export function askKindOfCard(a: Pick<Approval, "source" | "action" | "payload"> & { status?: string }): { key: string; kind: AskKind } | null {
  if (a.source !== "cc") return null;
  if (a.status && a.status !== "pending") return null;
  const p = (a.payload ?? {}) as { host?: string; sessionId?: string; questions?: unknown };
  if (!p.host || !p.sessionId) return null;
  const q = (Array.isArray(p.questions) && p.questions.length > 0) || a.action === DECIDE;
  return { key: `${p.host}/${p.sessionId}`, kind: q ? "question" : "approval" };
}

/** 기다리는 카드 → 세션별 종류(순수). 한 세션에 질문이 하나라도 있으면 「질문」 */
export function askKindsOf(pending: readonly (Pick<Approval, "source" | "action" | "payload"> & { status?: string })[]): Map<string, AskKind> {
  const out = new Map<string, AskKind>();
  for (const a of pending) {
    const c = askKindOfCard(a);
    if (!c) continue;
    if (out.get(c.key) !== "question") out.set(c.key, c.kind);
  }
  return out;
}

/** 이 세션이 카드를 기다리나(순수): 「question」 · 「approval」 · null */
export function askingOf(s: AskTarget, kinds: AskKinds): AskKind | null {
  const k = kinds.get(`${s.host}/${s.sessionId}`);
  if (k) return k;
  return s.state === "needs_attention" ? "approval" : null;
}

/** 여러 세션(프로젝트 줄): 하나라도 질문이면 「질문」, 승인만 있으면 「승인」, 없으면 null */
export function askingOfMany(ss: readonly AskTarget[], kinds: AskKinds): AskKind | null {
  let out: AskKind | null = null;
  for (const s of ss) {
    const k = askingOf(s, kinds);
    if (k === "question") return k;
    if (k) out = k;
  }
  return out;
}

/** 기다리는 세션을 위로(순수) — 각 묶음 안은 받은 차례 그대로 */
export const askingFirst = <T extends AskTarget>(ss: readonly T[], kinds: AskKinds): T[] => [...ss.filter((s) => askingOf(s, kinds)), ...ss.filter((s) => !askingOf(s, kinds))];
