// 여러 패키지가 함께 쓰는 규약. U06 에서 cc·relay·g2 규약이 더 들어온다.

/** 모델 등급(모모 shared 에서 가져옴) */
export type ModelTier = "light" | "chat" | "heavy";

// 임시(U06 에서 모모 shared 의 zod 스키마로 바꾼다): core db/repo.ts 가 쓰는 타입만 먼저 둔다.
/** 승인 요청 상태. withdrawn: 요청한 쪽이 사라져 결정할 수 없게 됨 */
export type ApprovalStatus = "pending" | "approved" | "denied" | "expired" | "auto_approved" | "withdrawn";

/** Claude Code 세션 상태 */
export type CcSessionState = "working" | "waiting_input" | "needs_attention" | "done" | "error" | "ended" | "unknown";

/** 컨텍스트 사용량 */
export interface ContextUsage {
  percent: number;
  tokens?: number;
  window?: number;
}

// 세션 이름(U03 에서 먼저 당김 — push 알림이 씀. U06 은 이 파일을 그대로 둔다)
export * from "./workspace.ts";

// 비밀값 가림·글 자르기(U04 — 에이전트 도구 줄이 씀)
export * from "./redact.ts";
