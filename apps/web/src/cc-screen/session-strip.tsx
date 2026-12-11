// 옆 세션 — docs/design.md §5.4 「옆 세션은 좌우 밀기(위 줄의 「‹ ›」)」.
// 옛 알약 칩 줄을 없애고, 머리 한 줄 오른쪽의 ‹ › 두 낱말과 대화 칸 좌우 밀기로 바꿨다.
// 차례: 살아 있는 세션(승인 기다림 → 도는 중 → 그 밖, 같은 차례면 최근 순). 지금 세션이 목록에 없으면 ‹ › 도 없다.
import { useRef, type PointerEvent } from "react";
import type { CcSession } from "../api.ts";
import { sessionDisplayName } from "@otto/shared/workspace";
import { sessionHash, sessionKey } from "../sessions.tsx";
import { isLive } from "./list-model.ts";
import type { SessionSteps } from "./session-header.tsx";

const RANK: Record<string, number> = { needs_attention: 0, error: 1, working: 2, waiting_input: 3, done: 4 };

/** 옆 세션 차례(순수) */
export function stepOrder(sessions: CcSession[], current: string, pendingBySession: Map<string, number>): CcSession[] {
  const live = sessions.filter((s) => isLive(s) || sessionKey(s) === current);
  const rank = (s: CcSession) => ((pendingBySession.get(sessionKey(s)) ?? 0) > 0 ? -1 : (RANK[s.state] ?? 5));
  return [...live].sort((a, b) => rank(a) - rank(b) || Date.parse(b.updatedAt ?? b.stateAt) - Date.parse(a.updatedAt ?? a.stateAt));
}

/** 지금 세션의 앞·뒤(끝에서 돌아가지 않는다) */
export function sessionSteps(sessions: CcSession[], current: string, pendingBySession: Map<string, number>): SessionSteps {
  const list = stepOrder(sessions, current, pendingBySession);
  const i = list.findIndex((s) => sessionKey(s) === current);
  if (i < 0 || list.length < 2) return { prev: null, next: null };
  const at = (s: CcSession | undefined) => (s ? { href: sessionHash(s), name: sessionDisplayName(s) } : null);
  return { prev: at(list[i - 1]), next: at(list[i + 1]) };
}

/** 가로로 밀어 옆 세션으로(세로 스크롤·글 고르기는 그대로). 처음 10px 의 방향으로 잠그고, 72px 넘게 밀면 간다 */
export function useStepSwipe(steps: SessionSteps | null) {
  const start = useRef<{ x: number; y: number; lock: "x" | "y" | null } | null>(null);
  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === "mouse") return;
    start.current = { x: e.clientX, y: e.clientY, lock: null };
  };
  const onPointerMove = (e: PointerEvent) => {
    const s = start.current;
    if (!s || s.lock) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) s.lock = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
  };
  const onPointerUp = (e: PointerEvent) => {
    const s = start.current;
    start.current = null;
    if (!s || s.lock !== "x" || !steps) return;
    const dx = e.clientX - s.x;
    const to = dx < -72 ? steps.next : dx > 72 ? steps.prev : null;
    if (to) location.hash = to.href;
  };
  return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: () => (start.current = null) };
}
