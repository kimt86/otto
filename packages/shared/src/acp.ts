// ACP 세션(O-58) — Agent Client Protocol(https://agentclientprotocol.com, 줄마다 JSON-RPC 2.0)을 하는 에이전트(Antigravity `agy acp` 등)를
// relay 가 세션마다 자식 프로세스로 띄워 두고, 그 소식을 OTTO 의 Claude 세션 모양(세션 목록·대화 기록·승인 카드)으로 바꿔 core 에 올린다.
// 여기에는 relay ↔ core 가 함께 쓰는 모양만 둔다. ACP 원문 → 대화 칸 바꾸기는 relay(acp-items.ts), 저장·API 는 core(cc/acp.ts).
//
// 판 맞춤(relay.ts 머리 규칙): core 가 welcome caps 에 `acp`(CORE_CAP_ACP)를 알린 때만 relay 가 acp.* 를 보낸다.
// core 는 그 relay 에서 acp.sessions 를 한 번이라도 받은 연결에만 가상 표지(CAP_ACP)를 붙이고, 그때만 acp.* 명령을 보낸다.
// relay hello caps 는 늘리지 않는다(옛 core 상한 20 — NOTES O-55).
import { z } from "zod";
import { GIT_REMOTE_MAX, GIT_REMOTE_PATTERN } from "./git-remote.ts";

/** 세션 하나에 relay 가 들고 있는 대화 칸 수(넘으면 오래된 것부터 버린다 — core 는 DB 에 쌓은 것을 그대로 둔다) */
export const ACP_ITEMS_MAX = 2000;
/** 한 번에 보내는 대화 칸 수 */
export const ACP_ITEMS_BATCH = 200;
/** 대화 칸 글 한도(답 글·생각·도구 결과) */
export const ACP_TEXT_MAX = 60_000;
/** 도구 입력 글 한도(웹 도구 줄 펼침) */
export const ACP_INPUT_MAX = 8000;
/** 모델·모드·명령 목록 한도 */
export const ACP_MODELS_MAX = 80;
export const ACP_MODES_MAX = 20;
export const ACP_COMMANDS_MAX = 100;
/** 승인 선택지 수(ACP 는 allow_once·allow_always·reject_once·reject_always — 넉넉히) */
export const ACP_OPTIONS_MAX = 8;

/** 세션 상태: working 답하는 중 · waiting 승인 기다림 · ready 아직 아무것도 안 시킴 · done 턴 끝 · error 턴 실패 · ended 닫힘 */
export const AcpState = z.enum(["working", "waiting", "ready", "done", "error", "ended"]);
export type AcpState = z.infer<typeof AcpState>;

const Id = z.string().min(1).max(200);
const Iso = z.string().max(40);

export const AcpModelSchema = z.object({ id: Id, name: z.string().min(1).max(120) });
export type AcpModel = z.infer<typeof AcpModelSchema>;
export const AcpModeSchema = z.object({ id: Id, name: z.string().min(1).max(120), description: z.string().max(400).optional() });
export type AcpMode = z.infer<typeof AcpModeSchema>;
export const AcpCommandSchema = z.object({ name: z.string().min(1).max(80), description: z.string().max(300).optional(), hint: z.string().max(100).optional() });
export type AcpCommand = z.infer<typeof AcpCommandSchema>;

/** OTTO 가 쓰는 ACP 세션 id(웹 주소·파일 이름에 쓰이는 SESSION_ID_RE 꼴). 에이전트의 id 가 이 꼴이 아니면 relay 가 새로 지어 짝을 지어 둔다 */
export const AcpSessionId = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

/** relay → core: 세션 하나의 지금 값(그때그때의 값이라 쌓지 않는다 — 다시 붙으면 acp.sessions 로 전부) */
export const AcpSessionInfoSchema = z.object({
  sessionId: AcpSessionId,
  /** agents.ts 의 에이전트 id(agy 등) */
  agent: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
  cwd: z.string().startsWith("/").max(1000),
  /** 세션 폴더의 git 맨 위 폴더(프로젝트 묶음 — Claude 세션의 repoRoot 와 같은 규칙). 저장소가 아니면 없다 */
  repoRoot: z.string().startsWith("/").max(1000).optional(),
  /** repoRoot 의 원격 주소(relay.ts RepoRemote) */
  remote: z.string().max(GIT_REMOTE_MAX).regex(GIT_REMOTE_PATTERN).nullable().optional().catch(undefined),
  /** 사용자가 지은 이름(새 세션 시트·이름 바꾸기) */
  name: z.string().max(200).optional(),
  /** 에이전트가 지은 제목(session_info_update) */
  title: z.string().max(300).optional(),
  state: AcpState,
  stateAt: Iso,
  startedAt: Iso,
  /** relay 가 지금 그 세션의 에이전트 프로세스를 띄워 두었나(false = 쉬는 중 — 다음 명령 때 session/load 로 되살린다) */
  running: z.boolean(),
  models: z.array(AcpModelSchema).max(ACP_MODELS_MAX),
  modelId: Id.nullable(),
  modes: z.array(AcpModeSchema).max(ACP_MODES_MAX),
  modeId: Id.nullable(),
  commands: z.array(AcpCommandSchema).max(ACP_COMMANDS_MAX),
  /** 컨텍스트(usage_update — used/size 토큰) */
  usage: z.object({ used: z.number().int().nonnegative(), size: z.number().int().positive() }).optional(),
  lastPrompt: z.string().max(2000).nullable(),
  lastPromptAt: Iso.nullable(),
  lastMessage: z.string().max(2000).nullable(),
  lastMessageAt: Iso.nullable(),
  /** 턴 실패·프로세스가 죽은 까닭 */
  error: z.string().max(500).nullable(),
  /** 지금 턴을 시작한 때(답하는 중일 때만) */
  turnStartedAt: Iso.nullable(),
  /** 지금 도는 도구 제목(진행 줄) */
  activity: z.string().max(200).nullable(),
  /** 마지막으로 끝난 턴(완료 줄) */
  lastTurn: z.object({ durationSec: z.number().int().nonnegative(), at: Iso, stopReason: z.string().max(40) }).nullable(),
  /** 대화 칸 묶음 판: epoch 가 바뀌면(relay 가 세션을 다시 읽음) core 는 칸을 다시 받는다. rev 는 마지막 칸 바뀜 번호 */
  epoch: z.string().min(1).max(40),
  rev: z.number().int().nonnegative(),
});
export type AcpSessionInfo = z.infer<typeof AcpSessionInfoSchema>;

// 대화 칸 묶음(acp.items 의 ord·rev·item)은 TranscriptItem 을 쓰므로 relay.ts 에 둔다(AcpItemSchema).

/** 승인 선택지(ACP PermissionOption 그대로) */
export const AcpOptionSchema = z.object({ optionId: Id, name: z.string().min(1).max(120), kind: z.enum(["allow_once", "allow_always", "reject_once", "reject_always"]) });
export type AcpOption = z.infer<typeof AcpOptionSchema>;

/** relay → core: 에이전트가 물은 승인(session/request_permission). relay 는 답이 올 때까지 붙잡아 두고, 다시 붙으면 acp.sessions 로 다시 보낸다 */
export const AcpPermSchema = z.object({
  reqId: z.string().min(8).max(64),
  sessionId: AcpSessionId,
  at: Iso,
  /** 도구 제목(「File hello.txt」) */
  title: z.string().max(300),
  /** ACP tool kind(read·edit·execute …) 또는 도구 이름 */
  tool: z.string().max(100),
  /** 카드 본문(명령·경로·바뀔 글 — relay 가 잘라 만든 글) */
  what: z.string().max(4000),
  options: z.array(AcpOptionSchema).min(1).max(ACP_OPTIONS_MAX),
});
export type AcpPerm = z.infer<typeof AcpPermSchema>;

/** 승인 선택지 고르기: 허락이면 allow_once(없으면 allow_always), 거절이면 reject_once(없으면 reject_always) */
export function pickAcpOption(options: readonly AcpOption[], allow: boolean): AcpOption | null {
  const order = allow ? (["allow_once", "allow_always"] as const) : (["reject_once", "reject_always"] as const);
  for (const k of order) {
    const o = options.find((x) => x.kind === k);
    if (o) return o;
  }
  return null;
}

/** ACP 상태 → OTTO 세션 상태(CcSessionState) */
export function ccStateOfAcp(s: AcpState): "working" | "needs_attention" | "waiting_input" | "done" | "error" | "ended" {
  switch (s) {
    case "working":
      return "working";
    case "waiting":
      return "needs_attention";
    case "ready":
      return "waiting_input";
    case "done":
      return "done";
    case "error":
      return "error";
    case "ended":
      return "ended";
  }
}
