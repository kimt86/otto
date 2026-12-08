// 임시(U06 에서 모모 connectors/claude-code 전체로 바꾼다): core db/repo.ts 가 쓰는 타입만 먼저 둔다.
import type { CcSessionState, ContextUsage } from "@otto/shared";

/** 서브 에이전트 하나(SubagentStart·SubagentStop hook 으로, 2026-10-21 S2a 계약 2) */
export interface CcSubagent {
  /** Claude Code 의 agent_id */
  id: string;
  /** agent_type(Explore·general-purpose·사용자 에이전트 이름 등) */
  type?: string;
  /** Agent 도구에 준 설명(relay 가 subagents/agent-<id>.meta.json 에서 읽음) */
  description?: string;
  state: "running" | "done";
  startedAt: string;
  endedAt?: string;
}

/** 세션마다 남기는 서브 에이전트 수(오래된 끝난 것부터 버린다) */
export const MAX_SUBAGENTS = 50;

export interface CcSession {
  host: string;
  sessionId: string;
  pane: string | null;
  tabId: string | null;
  /** 터미널 제목(Claude Code 가 지은 요약 제목 등) */
  title: string;
  /** 사용자이 /rename 으로 붙인 세션 이름. 있으면 제목보다 앞선다. 예전 행에는 없다. */
  name?: string;
  cwd: string | null;
  state: CcSessionState;
  stateAt: string;
  lastPrompt: string | null;
  lastPromptAt: string | null;
  lastMessage: string | null;
  lastMessageAt: string | null;
  lastError: string | null;
  /** herdr 에서 본 적 있는 세션(= 프롬프트를 보낼 수 있음) */
  viaHerdr: boolean;
  /** relay hook 이 오는 세션(relay 설치 뒤 시작한 세션). 상태는 hook 이 정하고 herdr 는 거든다. 예전 행에는 없다. */
  hooked?: boolean;
  /** 컨텍스트 사용량(상태줄에서). at: 상태줄이 그려진 시각. 화면 없는 세션(claude -p)엔 없다. */
  ctx?: ContextUsage & { at: string };
  /** 마지막 Stop 때 아직 돌던 백그라운드 서브에이전트 수. 0 보다 크면 턴이 끝나도 "작업 중"(끝나면 Claude 가 다시 깨어남). */
  background?: number;
  /** 세션 폴더의 git 브랜치(relay 가 읽어 줌). git 저장소가 아니거나 옛 relay 면 없다. */
  branch?: string;
  /** 서브 에이전트(시작 순). hook 을 받기 전(옛 relay·옛 hook 설치)의 세션엔 없다. */
  subagents?: CcSubagent[];
  /**
   * 지금 한 줄(2026-11-01 G4): 지시(UserPromptSubmit)마다 haiku 가 쓴 「~하는 중」(40자 안), 못 만들면 지시 앞 40자.
   * DB 행 칸(cc_sessions.task_line, v19)에 따로 두고 읽을 때 붙인다 — 이 패키지의 상태 계산은 건드리지 않는다.
   */
  taskLine?: string | null;
  taskLineAt?: string | null;
  /**
   * 상황(2026-12-01 사용자 「내가 뭘 했고 세션은 뭘 하는지, 다음에 뭘 해야 하는지 늘 보이게」): 세션이 답을 마칠 때(Stop)마다 haiku 가 쓴 네 줄.
   * DB 행 칸(cc_sessions.situation, v23)에 JSON 으로 두고 읽을 때 붙인다. 아직 없으면 칸이 없다.
   */
  situation?: CcSituation | null;
  startedAt: string;
  updatedAt: string;
  endedAt: string | null;
}

/** 세션 상황 네 줄(CcSession.situation) — 사용자이 잊고 있다 돌아와도 이어 가게 */
export interface CcSituation {
  /** 사용자이 최근에 시킨 것(「~해 달라고 함」) */
  asked: string;
  /** 세션이 한 일과 결과(「~함」) */
  did: string;
  /** 세션이 사용자의 답·결정·확인을 기다리면 사용자이 할 행동(「~하기」), 아니면 null */
  wait: string | null;
  /** 기다리는 것이 없을 때 다음에 할 만한 일 하나(「~하기」, 모모 추천), 없으면 null */
  next: string | null;
  /** 어느 답으로 만들었나(그 Stop 의 lastMessageAt) — 세션이 새로 답하면 낡은 것 */
  from: string;
  /** 만든 시각 */
  at: string;
  /** 모델이 못 만들어 지시·답 앞부분으로 채웠나 */
  fallback?: boolean;
  /** 사용자이 「했음」을 누른 시각 — 다음 할 일에서 뺀다(새 상황이 오면 지워짐) */
  doneAt?: string | null;
}
