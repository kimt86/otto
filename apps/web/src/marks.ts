// 기다리는 승인을 사이드바 어디에 표시할지 센다(순수 함수).
// Claude Code 권한 요청·질문 → 그 세션 줄, 모모가 대화에서 만든 승인 → 그 대화 줄, 어디에도 안 붙는 것 → "다른 승인".
import type { Approval } from "./api.ts";

export interface Marks {
  byThread: Map<string, number>;
  bySession: Map<string, number>;
  other: number;
}

export function countMarks(pending: Pick<Approval, "source" | "threadId" | "payload">[], sessionKeys: Set<string>, threadIds: Set<string>): Marks {
  const byThread = new Map<string, number>();
  const bySession = new Map<string, number>();
  let other = 0;
  for (const a of pending) {
    const p = a.payload as { host?: string; sessionId?: string } | undefined;
    const sk = a.source === "cc" && p?.host && p.sessionId ? `${p.host}/${p.sessionId}` : null;
    if (sk && sessionKeys.has(sk)) bySession.set(sk, (bySession.get(sk) ?? 0) + 1);
    else if (a.threadId && threadIds.has(a.threadId)) byThread.set(a.threadId, (byThread.get(a.threadId) ?? 0) + 1);
    else other++;
  }
  return { byThread, bySession, other };
}
