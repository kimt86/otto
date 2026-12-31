// 모모 전역에서 공유하는 도메인 어휘(zod 스키마 + 타입).
// M0에서는 ARCHITECTURE.md 에 나오는 핵심 개념의 "모양"만 고정한다. 세부 필드는 각 마일스톤에서 확장.
import { z } from "zod";

/** 수집 소스. `voice` 는 M6(G2 상시 동작 플러그인)용으로 미리 예약. */
export const IngestSource = z.enum(["conversate", "shortcut", "icloud", "voice"]);
export type IngestSource = z.infer<typeof IngestSource>;

/** 모델 라우팅 등급. 실제 모델 ID 는 설정에서 매핑한다. */
export const ModelTier = z.enum(["light", "chat", "heavy"]);
export type ModelTier = z.infer<typeof ModelTier>;

/** 승인 요청 상태. 모든 외부 쓰기 행동과 Claude Code 권한 결정이 이 흐름을 공유한다. */
/** withdrawn: 요청한 쪽이 사라져 결정할 수 없게 됨(Claude Code 터미널에서 먼저 결정·relay 끊김) */
export const ApprovalStatus = z.enum(["pending", "approved", "denied", "expired", "auto_approved", "withdrawn"]);
export type ApprovalStatus = z.infer<typeof ApprovalStatus>;

/**
 * Claude Code 세션 상태 (herdr agent_status 와 hooks 이벤트를 합쳐 산출).
 * needs_attention: 권한 대화상자·질문 등 사용자의 응답을 기다림 / done: 턴을 마쳤고 아직 안 봄 / ended: 세션 종료.
 */
export const CcSessionState = z.enum(["working", "waiting_input", "needs_attention", "done", "error", "ended", "unknown"]);
export type CcSessionState = z.infer<typeof CcSessionState>;

/** SSE 로 웹앱(나중엔 G2 HUD)에 내려가는 이벤트 봉투. */
export const EventEnvelope = z.object({
  id: z.string(),
  ts: z.iso.datetime(),
  type: z.string().regex(/^[a-z_]+\.[a-z_.]+$/),
  data: z.unknown(),
});
export type EventEnvelope = z.infer<typeof EventEnvelope>;

export * from "./relay.ts";
export * from "./cc-live.ts";
export * from "./cc-commands.ts";
export * from "./cc-docs.ts";
export * from "./files.ts";
export * from "./git-remote.ts";
export * from "./cc-icon.ts";
export * from "./cc-memo.ts";
export * from "./cc-trust.ts";
export * from "./cc-model.ts";
export * from "./cc-effort.ts";
export * from "./cc-version.ts";
export * from "./cc-mode.ts";
export * from "./cc-tokens.ts";
export * from "./redact.ts";
export * from "./workspace.ts";
export * from "./agents.ts";
export * from "./cli-signals.ts";
export * from "./acp.ts";
