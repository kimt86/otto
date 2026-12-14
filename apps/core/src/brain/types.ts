// 두뇌(모델 제공자) 층의 타입(O-51 ①). OTTO 가 생각하는 곳(비서 대화·브리핑·힌트·번역·인터뷰 등)은 이 층을 거쳐 모델을 부른다.
// 제공자 셋: claude-sdk(지금 길 — 기본), openai-compatible(Grok·OpenAI·OpenRouter·직접 주소), cli(설치된 CLI 에이전트 headless).
// 역할 둘: chat(도구를 쓰는 비서 대화) · light(도구 없는 한 번 묻기 — 요약·분류·번역·JSON 답 모두).
// 이 파일은 SDK·네트워크·하위 프로세스를 불러오지 않는다(부르는 곳 어디서나 가볍게 import).

export const PROVIDER_IDS = ["claude-sdk", "openai-compatible", "cli"] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

export const BRAIN_ROLES = ["chat", "light"] as const;
export type BrainRole = (typeof BRAIN_ROLES)[number];

/** 역할 하나의 고름 */
export interface RoleSelection {
  provider: ProviderId;
  /** openai-compatible·cli 의 프리셋 id(xai·openai·openrouter·custom / claude·opencode·custom) */
  preset?: string;
  /** 모델 이름. openai-compatible 은 꼭 있어야 한다. cli 는 비면 그 CLI 의 기본 모델 */
  model?: string;
  /** openai-compatible custom 의 주소(…/v1) */
  baseUrl?: string;
  /** cli custom 의 명령(첫 칸이 실행 파일, 묻는 글은 표준입력) */
  command?: string[];
}

export interface BrainSettings {
  roles: Record<BrainRole, RoleSelection>;
}

/** 한 번 묻기 */
export interface AskRequest {
  system: string;
  prompt: string;
  timeoutMs?: number;
}

/** JSON 답 묻기 — schema 는 JSON Schema(부르는 곳이 이미 쓰는 것) */
export interface AskJsonRequest extends AskRequest {
  schema: Record<string, unknown>;
}

/**
 * claude-sdk 밖 제공자 하나(역할 하나에 묶인 것). claude-sdk 는 이 꼴로 감싸지 않는다 — 기본값에서 지금과 같은 호출이 나가게
 * 부르는 곳이 brainFor(role) 가 null 이면 원래 SDK 길을 그대로 탄다(decisions O-51 ① 「자리」).
 */
export interface ModelProvider {
  readonly id: Exclude<ProviderId, "claude-sdk">;
  /** 화면·기록용 이름(예: 「xAI Grok · grok-4」) */
  readonly label: string;
  /** 답 글만 */
  ask(req: AskRequest): Promise<string>;
  /** JSON 답(객체). 못 읽으면 null */
  askJson(req: AskJsonRequest): Promise<unknown>;
}
