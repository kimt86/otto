// 세션 상황(2026-12-01 시안 2 — core haiku 가 답마다 「세션이 한 일 · 기다리는 것 · 다음 추천」을 적는다).
// 12-04 사용자 요청으로 왼쪽 목록 「다음 할 일」과 세션 화면 「여기까지」 띠를 지웠다 — 쓰는 곳은 쉬는 세션 줄 아래 한 줄(「세션이 한 일」)과 홈 보고판(home-board.ts — 했음·기다림·다음).
// 상황은 그 답(lastMessageAt)의 것만 — 세션이 새로 답했거나 일하는 중이면 낡은 것으로 본다.
import type { CcSession, CcSituation } from "../api.ts";

/** 이 답의 상황(낡았거나 일하는 중이면 null) */
export function situationOf(s: Pick<CcSession, "situation" | "lastMessageAt" | "state">): CcSituation | null {
  const sit = s.situation;
  if (!sit || s.state === "working" || !s.lastMessageAt || sit.from !== s.lastMessageAt) return null;
  return sit;
}
