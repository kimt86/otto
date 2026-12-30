// core API 클라이언트. 같은 오리진이라 Cloudflare Access 쿠키(CF_Authorization)가 자동으로 실린다.
import type { SayFace } from "@otto/shared/say-page";
import type { LiveState } from "@otto/shared/cc-live";
import type { CmdItem } from "@otto/shared/cc-commands";
import type { DirEntry, DocItem } from "@otto/shared/cc-docs";
import type { SubUsageSummary, TokenRange, TokenSummary } from "@otto/shared/cc-tokens";
import { promptBody } from "./prompt-file.ts";
import { t as tr } from "./i18n.ts";

export interface Thread {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  busy?: boolean;
  /** 모모 기본 대화(보고·브리핑이 오는 곳, 지울 수 없음). 옛 core 는 없음 */
  main?: boolean;
}

export interface Message {
  id: string;
  threadId: string;
  role: "user" | "assistant";
  content: string;
  status: "complete" | "error" | "interrupted";
  model: string | null;
  meta: Record<string, unknown> | null;
  createdAt: string;
  /** 모모 답의 도구 줄(S2a 계약 7). 2026-10-21 이전 답·사용자 메시지엔 없다 */
  tools?: MessageTool[];
  /** 모모 답의 결과물(실제로 만들어진 문서·초안·일정·할 일·링크) */
  artifacts?: MessageArtifact[];
}

/** 답 안 도구 줄: name 은 도구 이름 그대로(mcp__google__drive_search 등), summary 는 한 줄(비밀값 가림), ok 는 성공 여부(결과를 못 받은 도구도 false) */
export interface MessageTool {
  name: string;
  summary: string;
  ok: boolean;
}

export interface MessageArtifact {
  kind: "doc" | "draft" | "event" | "task" | "link";
  title: string;
  url?: string;
}

export interface Approval {
  id: string;
  source: "agent" | "cc" | "ingest";
  threadId: string | null;
  action: string;
  summary: string;
  detail: string;
  status: "pending" | "approved" | "denied" | "expired" | "auto_approved" | "withdrawn";
  decidedBy: "me" | "policy" | "timeout" | "terminal" | "core" | null;
  /** Claude Code 권한 요청이면 { host, reqId, sessionId, pane, toolName, danger } */
  payload?: unknown;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
  execStatus: "running" | "succeeded" | "failed" | null;
  execResult: { text: string; link?: string } | null;
  executedAt: string | null;
}

/** Claude 의 선택지 질문(AskUserQuestion) 한 칸 */
export interface AskQuestion {
  question: string;
  header: string;
  options: { label: string; description: string }[];
  multiSelect: boolean;
  /** 질문 아래 설명(세션 결정 카드 — 세션이 남긴 항목의 나머지 글). Claude 의 AskUserQuestion 에는 없다 */
  detail?: string;
}

export interface GoogleStatus {
  clientConfigured: boolean;
  connected: boolean;
  email: string | null;
  scopes: string[];
  missingScopes: string[];
  connectedAt: string | null;
  lastOkAt: string | null;
  needsReconnect: boolean;
  lastError: string | null;
}

export interface Settings {
  google: GoogleStatus | null;
  actions: { id: string; kind: "read" | "write"; label: string; mode: "read" | "auto" | "ask" }[];
  /** ignoredAutoApprove: 정책 파일에 적었지만 늘 승인을 받는 행동(Drive 쓰기). 옛 core 는 안 보냄. */
  policy: { error: string | null; unknownAutoApprove: string[]; ignoredAutoApprove?: string[]; ttlHours: number };
  ccPolicy: { error: string | null } | null;
  pendingApprovals: number;
}

export type CcState = "working" | "waiting_input" | "needs_attention" | "done" | "error" | "ended" | "unknown";

export interface ShellInfo {
  shellId: string;
  startedAt: string;
  attached: boolean;
  cols: number;
  rows: number;
}

export interface CcSession {
  host: string;
  sessionId: string;
  pane: string | null;
  /** 터미널 제목 */
  title: string;
  /** /rename 으로 붙인 세션 이름 */
  name?: string;
  /** 지금 모델 화면 이름(「Opus 5.5」) — 마지막 답의 모델, 앱에서 바꾼 게 더 늦으면 그것(11-10). 옛 core·아직 답이 없으면 없음·null */
  model?: string | null;
  /** 지금 effort(low~max — 상태줄, 앱에서 바꾼 게 더 늦으면 그것, 11-12). 옛 core·옛 relay·아직 모름은 없음·null */
  effort?: "low" | "medium" | "high" | "xhigh" | "max" | null;
  /** 그 세션이 쓰는 Claude Code 판(「2.1.322」 — 상태줄, 11-12 세션 업데이트). 옛 core·옛 relay·아직 모름은 없음·null */
  version?: string | null;
  /** herdr 워크스페이스 이름(label). 옛 core·herdr 밖 세션·core 재시작 뒤 끝난 세션은 null 이나 없음 → 폴더 이름(workspaceName) */
  workspace?: string | null;
  cwd: string | null;
  state: CcState;
  stateAt: string;
  lastPrompt: string | null;
  lastPromptAt: string | null;
  lastMessage: string | null;
  lastMessageAt: string | null;
  lastError: string | null;
  viaHerdr: boolean;
  /** 메인 턴이 끝난 뒤에도 도는 백그라운드 서브에이전트 수 */
  background?: number;
  /** 컨텍스트 사용량(상태줄에서). 화면 없는 세션엔 없다 */
  ctx?: { percent: number; tokens?: number; window?: number; at: string };
  /** 세션 폴더의 git 브랜치(S2a 계약 1). git 저장소가 아니거나 옛 relay 면 없다 */
  branch?: string;
  /** 서브 에이전트(S2a 계약 2, 시작 순, 최대 50). hook 을 받기 전 세션·옛 relay 면 없다 */
  subagents?: CcSubagent[];
  /** 지금 한 줄(G4, 2026-11-01): 마지막 지시를 haiku 로 「~하는 중」 한 줄(40자 안), 못 만들면 지시 앞 40자. 옛 core 는 없음 */
  taskLine?: string | null;
  taskLineAt?: string | null;
  /** 상황 네 줄(2026-12-01): 답을 마칠 때마다 haiku 가 쓴 것. 옛 core·아직 없으면 없다 */
  situation?: CcSituation | null;
  startedAt: string;
  updatedAt: string;
  endedAt: string | null;
  hostConnected: boolean;
  /**
   * ACP 세션(O-58 — Antigravity 등)의 에이전트 id(@otto/shared agents.ts). 있으면 Claude Code 세션이 아니다: herdr 밖이지만 보내기·멈추기·모델·모드가 된다.
   * Claude 세션·옛 core 는 없다.
   */
  agent?: string;
  /** ACP 세션 값(모델·모드 목록 등) — agent 가 있을 때만 */
  acp?: CcAcpInfo;
  /** 안 끝낸 메모 수(세션 메모장, 2026-11-02). 0 이거나 옛 core 면 없다 */
  openNotes?: number;
}

/** ACP 세션 값(core connectors/claude-code CcAcpExtra 와 같은 모양, O-58) */
export interface CcAcpInfo {
  models: { id: string; name: string }[];
  modelId: string | null;
  modes: { id: string; name: string; description?: string }[];
  modeId: string | null;
  commands: { name: string; description?: string; hint?: string }[];
  usage?: { used: number; size: number };
  running: boolean;
  turnStartedAt: string | null;
  activity: string | null;
  lastTurn: { durationSec: number; at: string; stopReason: string } | null;
  epoch: string | null;
  rev: number;
}

/** 앱에서 다룰 수 있는 세션인가: herdr 안 Claude 세션이거나 ACP 세션(O-58) */
export const drivable = (s: Pick<CcSession, "viaHerdr"> & { agent?: string | undefined }): boolean => s.viaHerdr || !!s.agent;

/** 세션 상황(core connectors/claude-code CcSituation 과 같은 모양) */
export interface CcSituation {
  /** 사용자이 최근에 시킨 것 */
  asked: string;
  /** 세션이 한 일과 결과 */
  did: string;
  /** 세션이 기다리는 사용자의 행동(없으면 null) */
  wait: string | null;
  /** 모모 추천 다음 할 일(기다림이 없을 때만, 없으면 null) */
  next: string | null;
  /** 어느 답(lastMessageAt)으로 만들었나 */
  from: string;
  at: string;
  /** 모델이 못 만들어 지시·답 첫 줄로 채움 */
  fallback?: boolean;
  /** 「했음」 누른 시각 */
  doneAt?: string | null;
}

/** 세션 메모(GET …/notes). 세션 것(host + sessionId), 쓸 때의 폴더·워크스페이스. doneAt = 「했음」, sentAt = 마지막으로 세션에 보낸 때 */
/** 맡긴 일(2026-12-03 첫 판) — Aside 대화 하나. status: running 하는 중 · done 끝남 · failed 실패 · stopped 멈춤 */
export interface TaskChat {
  id: string;
  asideId: string | null;
  /** Aside 계정·프로필(u<n>:<프로필 id>, 12-03 둘째 판). null 은 Aside 기본 */
  account: string | null;
  /** otto OTTO 에서 맡김 · aside 맥서버 Aside 에서 직접 한 대화(가져옴). 마스터(O-33 에 뺌)가 맡긴 옛 줄도 otto 로 온다 */
  source: "otto" | "aside";
  /** 묶인 프로젝트(U34 — projects.id). null 은 「그 밖」 */
  projectId: string | null;
  title: string;
  status: "running" | "done" | "failed" | "stopped";
  error: string | null;
  /** 하는 중일 때 Aside 의 중간 글 */
  progress: string | null;
  turnAt: string | null;
  /** 고정한 때(O-45). 옛 core 는 없음 */
  pinnedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  /** 심부름 사실(O-31 — core tasks/errand.ts). 옛 core 는 없음 */
  state?: ErrandState;
  /** 확인 필요였다가 「확인함」·오래됨으로 끝남 묶음에 내려감 */
  settled?: boolean;
  /** 확인 필요 까닭: 실패 · Aside 가 물음 · 동의(결제·보내기·로그인)를 물음 */
  why?: "failed" | "asks" | "consent" | null;
  /** 확인 필요 한 줄(실패 까닭 · Aside 의 물음) */
  ask?: string | null;
  /** 마지막 답의 한 줄 */
  result?: string | null;
}
/** 심부름 묶음(O-31): 확인 필요 · 하는 중 · 끝남 · 멈춤 */
export type ErrandState = "check" | "running" | "done" | "stopped";
export interface TaskMessage {
  id: number;
  chatId: string;
  role: "me" | "aside";
  /** say 보낸 말 · steer 끼어든 말 · answer Aside 답(마크다운) · error 실패 · stopped 멈춤 */
  kind: "say" | "steer" | "answer" | "error" | "stopped";
  text: string;
  createdAt: string;
}
export interface TaskScriptRun {
  id: number;
  scriptId: number;
  status: "running" | "ok" | "failed";
  output: string;
  error: string | null;
  ms: number | null;
  startedAt: string;
  endedAt: string | null;
}
export interface TaskScript {
  id: number;
  name: string;
  code: string;
  chatId: string | null;
  /** 돌릴 Aside 계정·프로필(만든 대화의 것) */
  account: string | null;
  /** 묶인 프로젝트(만든 대화의 것, U34). null 은 「그 밖」 */
  projectId: string | null;
  createdAt: string;
  updatedAt: string;
  lastRun: TaskScriptRun | null;
}
/** Aside 브라우저 프로필(계정마다 하나 이상). account 는 `--account` 값 */
export interface AsideProfile {
  account: string;
  /** Aside 가 붙인 이름 — 예: 「첫째 (first01)」 */
  label: string;
  email: string | null;
  /** Aside 에서 열려 있는지(아니면 맡길 수 없음) */
  connected: boolean;
}
/** Aside 루틴(O-45, 보기만) — 정해진 때 저절로 도는 일 */
export interface AsideRoutine {
  id: string;
  account: string;
  name: string;
  /** 「매주 화요일 08:54」. 모르는 규칙이면 빈 글 */
  when: string;
  paused: boolean;
  nextAt: string | null;
  last: { at: string; running: boolean; result: string | null } | null;
  /** 루틴을 만든 대화(OTTO 에 있으면) */
  chatId: string | null;
}
export interface AsideProfiles {
  profiles: AsideProfile[];
  defaultAccount: string | null;
}
/** 맡길 때 OTTO 가 권하는 프로젝트(U34 — 낱말 겹침). why = 겹친 낱말 */
export interface AsideProjectPick {
  id: string;
  name: string;
  why: string[];
  score: number;
}
/** 보고판 「그 밖」 한 줄(U34 — 프로젝트 없는 맡긴 일) */
export interface AsideOthersLine {
  total: number;
  running: number;
  failed: number;
  latest: TaskChat | null;
}

export interface CcNote {
  id: number;
  host: string;
  sessionId: string;
  cwd: string | null;
  workspace: string | null;
  text: string;
  createdAt: string;
  updatedAt: string;
  doneAt: string | null;
  sentAt: string | null;
}

export interface CcSubagent {
  id: string;
  /** agent_type(Explore·general-purpose 등) */
  type?: string;
  /** Agent 도구에 준 설명 */
  description?: string;
  state: "running" | "done";
  startedAt: string;
  endedAt?: string;
}

/** 「지금까지의 흐름」 한 칸(G6, GET …/timeline — 오래된 것부터, 최근 30). Stop 마다 그 차례를 haiku 로 */
export interface CcTimelineItem {
  at: string;
  title: string;
  detail: string | null;
}

/** 서브 에이전트 지금 도구(G7, live 결과의 subagents — 옛 relay·못 읽으면 없음) */
export interface CcLiveSubagent {
  id: string;
  tool: string;
  summary: string;
  at: string;
}

/** 세션 화면 진행 상태 + 서브 에이전트 지금 도구(선택 칸) */
export type CcLive = LiveState & { subagents?: CcLiveSubagent[] };

/** Claude Code 카드 맥락(G2, payload.context): 왜 묻나 · 알아낸 것 · 근거. 카드가 뜬 뒤 붙고, 못 만들면 없다 */
export interface ApprovalContext {
  why: string;
  found: string[];
  links: { label: string; url?: string; path?: string }[];
  at: string;
}

/** 현재 상태 요약(G8, status doc 응답의 summary): 문서의 `## 요약` 칸(doc) 또는 haiku 3줄(haiku). 옛 core 는 없음 */
export interface CcStatusSummary {
  lines: string[];
  source: "doc" | "haiku";
  at: string;
}

/** 세션 화면 진행 상태(1차 A+C): relay 가 Claude Code 화면을 읽어 푼 값(packages/shared/src/cc-live.ts parseLive 와 같은 모양). tokens 는 "↓ 4.1k" 같은 글 */
export type { LiveState };

/** 슬래시 명령 목록 한 줄(2차 B, packages/shared/src/cc-commands.ts): name 은 "/compact" 꼴, source builtin|user|project, kind command|skill */
export type { CmdItem };
export type { DirEntry, DocItem };

/** 문서 글 읽기 결과(GET …/docs/file). denied 에 binary 면 글이 아닌 파일(파일 탭 — size 를 함께) */
export type CcDocFile =
  /** sha256: 잘리지 않은 글 전체 해시(저장 base). writable: 편집 단추를 보여도 됨(relay 가 쓰기를 앎 — 11-12) */
  | { status: "ok"; text: string; truncated?: boolean; size?: number; mtime?: string; sha256?: string; writable?: boolean }
  | { status: "missing" }
  | { status: "denied"; reason: string; binary?: boolean; size?: number };

/** 글 파일 저장(PUT …/docs/file, 파일 탭 편집 11-12): conflict 는 그사이 디스크가 바뀌어 쓰지 않음 */
export type CcDocWrite =
  | { status: "ok"; size: number; mtime: string; sha256: string }
  | { status: "conflict"; sha256?: string; size?: number; mtime?: string }
  | { status: "missing" }
  | { status: "denied"; reason: string };

/** 폴더 목록(GET …/docs/dir, 파일 탭): 폴더 먼저·이름 순, 1000개 넘으면 truncated */
export type CcDocDir = { status: "ok"; entries: DirEntry[]; truncated: boolean } | { status: "missing" } | { status: "denied"; reason: string };

/** 문서 원본 주소(그림·PDF·내려받기). download 면 attachment */
export const docRawUrl = (host: string, sessionId: string, path: string, download = false) =>
  `/api/cc/sessions/${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}/files/raw?path=${encodeURIComponent(path)}${download ? "&download=1" : ""}`;

/** 상태 문서(S2a 계약 4): 세션 폴더의 CURRENT.md, 없으면 HANDOFF.md. truncated: 200KB 넘어 앞부분만 */
export interface CcStatusDoc {
  path: string;
  text: string;
  mtime: string;
  truncated?: boolean;
}

/** 세션 대화 기록 한 칸 (relay 가 Claude Code 기록 파일에서 만든 것, packages/shared TranscriptItem 과 같은 모양) */
export type TranscriptItem =
  | { kind: "user"; id: string; at: string; text: string; images: { mime: string; data?: string }[] }
  | { kind: "assistant"; id: string; at: string; text: string }
  | { kind: "tool"; id: string; at: string; toolUseId: string; name: string; summary: string; input: string }
  | { kind: "result"; id: string; at: string; toolUseId: string; text: string; isError: boolean; truncated?: number; answers?: Record<string, string> }
  | { kind: "notice"; id: string; at: string; text: string }
  /** 에이전트의 생각(ACP agent_thought_chunk — O-58). Claude 세션 기록에는 없다 */
  | { kind: "thought"; id: string; at: string; text: string };

export interface TranscriptPage {
  items: TranscriptItem[];
  start: number;
  end: number;
  /** ACP 세션(O-58)의 칸 판 — 바뀌면(relay 가 세션을 되살림) 처음부터 다시 읽는다. Claude 세션은 없다 */
  epoch?: string | null;
}

export interface PromptImage {
  mime: "image/jpeg" | "image/png" | "image/gif" | "image/webp";
  data: string;
}

/**
 * 세션에 보낼 첨부 파일(packages/shared PromptFile 과 같은 모양). data 는 base64.
 * mime 은 브라우저가 준 형식 이름 그대로(모르면 ""). PDF(형식이나 .pdf 이름)는 내용이 %PDF- 로 시작해야 한다.
 * 한도: 3개·하나 25MB·합 30MB. relay 가 옛 버전이면 409(ConflictError)와 까닭.
 */
export interface PromptFile {
  mime: string;
  name: string;
  data: string;
}

/** 계정 사용량(Claude 구독 5시간·7일). at: 마지막으로 받은 시각 */
export interface UsageLimits {
  fiveHour?: { percent: number; resetsAt?: string };
  sevenDay?: { percent: number; resetsAt?: string };
  at: string;
}

/**
 * 앱 맨 아래 사용량 줄(GET /api/usage): Claude Code 상태줄 값 그대로. at: 상태줄 값이 들어온 시각(null — 한 번도 못 받음).
 * 팀장 사용량 가드(멈춤 한도)는 10-28 없앴다 — 보이기만 한다.
 */
export interface UsageStatus {
  fiveHour: { percent: number; resetsAt?: string } | null;
  /** 지금 계정에 5시간 제한이 없음(울트라 — 사용량은 읽었는데 5시간 칸이 없음, 11-07). 이때는 「5시간」을 안 보인다. 옛 core 면 없음 */
  noFiveHour?: boolean;
  sevenDay: { percent: number; resetsAt?: string } | null;
  at: string | null;
  /** 사용량 크레딧 이번 달 지출·월 한도(가장 작은 단위 — USD 면 센트, limitMinor null = 한도 없음). 남은 잔액은 없다. 옛 core·못 읽음이면 없음/null(2026-11-01) */
  credits?: { enabled: boolean; usedMinor: number | null; limitMinor: number | null; currency: string | null; at: string } | null;
  /** 계정마다 요약(지금 계정 포함, 2026-11-01 계정 전환). 옛 core 면 없음 */
  accounts?: AccountBrief[];
}

/** 제미나이 사용량(GET /api/gemini, O-53) — Google 구독의 5시간·주간 한도. percent 는 쓴 몫 */
export interface GeminiStatus {
  /** 이 서버에 Antigravity CLI 가 있나 — false 면 화면에서 감춘다 */
  available: boolean;
  fiveHour: { percent: number; resetsAt?: string } | null;
  noFiveHour: boolean;
  sevenDay: { percent: number; resetsAt?: string } | null;
  at: string | null;
  failed: boolean;
  refreshing: boolean;
}

/** 원격 접속의 맥 하나(GET /api/remote/machines, O-115) */
export interface RemoteMachine {
  id: string;
  name: string;
  /** OTTO 가 도는 맥 */
  self: boolean;
  online: boolean;
  /** 화면 호스트가 답하는가 */
  screen: boolean;
  screenUrl: string | null;
  sshUser: string;
  /** 「기기」(O-120)에 넣은 것이면 그 id */
  machineId?: string;
  /** 기기에서 막혀 있어 터미널이 열리지 않는다 */
  blocked?: boolean;
}

/** 힉스필드 크레딧(GET /api/higgsfield, O-52). 초기화 때는 지난 충전에서 셈한 예상이다 */
export interface HiggsStatus {
  /** 이 서버에 힉스필드 CLI 가 있나 — false 면 화면에서 감춘다 */
  available: boolean;
  credits: number | null;
  plan: string | null;
  /** 이번 주기에 채워진 크레딧 */
  granted: number | null;
  grantedAt: string | null;
  resetAt: string | null;
  at: string | null;
  trouble: "login" | "failed" | null;
}

/** 계정 하나의 사용량 요약 — 값을 못 읽었으면 null(그 계정만 「확인 안 됨」) */
export interface AccountBrief {
  id: string;
  email: string;
  current: boolean;
  fiveHour: { percent: number; resetsAt?: string } | null;
  /** 이 계정엔 5시간 제한이 없음(울트라). fiveHour null 만이면 「확인 안 됨」 */
  noFiveHour?: boolean;
  sevenDay: { percent: number; resetsAt?: string } | null;
  credits: UsageStatus["credits"];
  at: string | null;
}

/** 설정 › 계정·머리줄 계정 메뉴(GET /api/accounts): 세션 로그인(claude-swap)·모모 열쇠(키체인 항목 유무만)·사용량 + 7일이 차면 바꿀지 묻기 켬/끔 */
export interface AccountsState {
  /** keychain: 열쇠를 둔 키체인 항목 이름(값 아님) */
  accounts: (AccountBrief & { keychain: string; hasKey: boolean; registered: boolean; problem: string | null; swapReady: boolean })[];
  /** 마지막 claude-swap 읽기가 실패했으면 그 이유 */
  swapError: string | null;
  /** 세션이 로그인 오류로 멈춘 일(30분 동안, 바꾸면 지움) */
  trouble: { accountId: string | null; reason: string; at: string } | null;
  /** 마지막 전환이 실패했으면 그 이유(30분 동안, 성공하면 지움) */
  switchFailed: { to: string; message: string; at: string } | null;
  askOnFull: boolean;
}

/** G2 플러그인(스파이크): 연결된 기기, 허용 기다리는 연결 번호, 지금 듣는 중인 연결 */
export interface G2Build {
  version: string;
  sha: string;
  dirty: boolean;
  builtAt: string;
}

/** 글라스로 보내는 HUD 묶음(마지막으로 보낸 것) — 미리보기에 날씨를 쓴다 */
export interface G2Hud {
  weather: { temp: number; text: string; place: string; hi?: number; lo?: number; rain?: number; icon?: string } | null;
}

/** 기억 L3 사실 하나 */
export interface Fact {
  id: number;
  kind: string;
  subject: string;
  text: string;
  keywords: string;
  saidBy: string;
  sourceType: string | null;
  sourceId: string | null;
  createdBy: string;
  createdAt: string;
  validFrom: string;
  validTo: string | null;
  supersededBy: number | null;
}

export interface MemoryData {
  core: { name: string; content: string }[];
  paused: boolean;
  facts: Fact[];
  closed: Fact[];
  /** 하루 요약(최근 14일) */
  digests: { day: string; text: string; updatedAt: string }[];
  /** 마지막 쉴 때 정리 */
  consolidated: { through: string | null; at: string } | null;
  /** 핵심 기억 전체 글자 수(늘 들어가니 작게) */
  coreChars: number;
}

/** 모모 작업 기억(교대 때 다시 씀) */
export interface OttoWorking {
  text: string;
  at: string;
  through: string | null;
}

/** 모모 머리 교대 하나 */
export interface OttoShift {
  id: number;
  startedAt: string;
  endedAt: string | null;
  startReason: string;
  endReason: string | null;
  seedChars: number;
  lastTokens: number | null;
}

/** 내 배치(설정 → G2 글라스 → 글라스 화면) — 비어 있으면 null */

/** 모모 홈 "오늘"(GET /api/today) — 빠진 항목은 null, 까닭은 errors */
export interface Today {
  now: string;
  /** 한국 날짜 YYYY-MM-DD */
  date: string;
  weather: { temp: number; feels?: number; hi?: number; lo?: number; rain?: number; text: string; icon: string; place: string; at: string } | null;
  events: { title: string; start: string; end: string | null; allDay: boolean; now: boolean }[] | null;
  /** events 에 못 담은 다가오는 일정 수(「외 N건」, 옛 core 는 없음) */
  eventsMore?: number;
  tasks: { id: string; listId: string; title: string; due: string; overdue: boolean }[] | null;
  /** tasks 밖의 안 끝난 할 일 수: 뒤 기한·기한 없음(모모 탭 계약, 옛 core 는 없음 → 「그 밖」·「전체」를 숨긴다) */
  tasksMore?: { later: number; undated: number } | null;
  google: { configured: boolean; connected: boolean; needsReconnect: boolean; error: string | null } | null;
  g2: { state: "listening" | "paused" | "quiet" | "off"; battery: number | null; talksToday: number } | null;
  working: { text: string; at: string } | null;
  errors: Partial<Record<"weather" | "events" | "tasks" | "google" | "g2" | "working", string>>;
}

/**
 * 하루 대화 기록(F1-4): GET /api/insights/days?limit=N(대화가 있는 날, 새 날부터) · GET /api/insights/days/:date(그날 시작한 대화 묶음, 새 것부터).
 * core insights.ts days·day — 대화 정리 묶음(GlanceTalk) 위. 묶음 번호 = 대화 상세 #/heard/talks/<번호>·후보함 talk_ref 와 같은 번호.
 */
export interface TalkDay {
  /** YYYY-MM-DD(주인 시간대, 묶음이 시작한 날) */
  date: string;
  count: number;
}
export interface TalkDays {
  now: string;
  /** 고를 수 있는 첫날(자막 보관 기한) */
  minDate: string;
  days: TalkDay[];
}
export interface TalkDayData {
  date: string;
  talks: GlanceTalk[];
  /** 대화가 있는 앞뒤 날 */
  prev: string | null;
  next: string | null;
}

/**
 * 프로젝트 진행(GET /api/projects, research/2026-10-23-모모탭/계획.md 「계약」 — 이름·모양 그대로).
 * 묶음 키는 워크스페이스 이름, 없으면 저장소 폴더 경로. 옛 core 는 404 → 「오늘」 칸에서 숨긴다.
 */
export interface Project {
  key: string;
  name: string;
  cwd: string | null;
  /** 진행 한 줄(CURRENT.md 「진행 중」 첫 항목 또는 마지막 요청, 200자 안) */
  doing: string | null;
  doingFrom: "current" | "request" | null;
  /**
   * 상태 문서 요약(12-04 — 홈 보고판 띠 머리): source doc = 문서 「## 요약」 칸(at = 문서 mtime), haiku = 칸이 없어 모모가 3줄로 줄임(at = 만든 때).
   * file = 문서 이름(CURRENT.md 등). 문서·요약이 없으면 null, 옛 core 면 없음.
   */
  summary?: { lines: string[]; source: "doc" | "haiku"; at: string; file: string } | null;
  /** working 작업 중 · waiting 입력 대기 · needsYou 응답 필요·권한 대기·오류 · done 24시간 안 끝남 */
  counts: { working: number; waiting: number; needsYou: number; done: number };
  lastAt: number | null;
  sessions: { host: string; sessionId: string; name: string; state: string; agent?: string }[];
}

/** 프로젝트에 시키기에서 고를 세션 하나 */
export interface RouteChoice {
  host: string;
  sessionId: string;
  name: string;
  state: string;
}
/** POST /api/projects/:key/route(core cc/route.ts RouteResult) */
export interface ProjectRoute {
  /** 확신하고 고른 세션(확신이 없으면 null) */
  pick: RouteChoice | null;
  reason: string;
  confident: boolean;
  /** 고를 만한 세션(최대 3개) */
  candidates: RouteChoice[];
  /** 「새 세션」을 띄울 곳. 없으면 null(단추 숨김) */
  newSession: { host: string; cwd: string } | null;
  via: "model" | "fallback" | "none";
  sendable: number;
}

/** 할 일 하나(GET /api/tasks — 안 끝난 것 전부: 지난 기한 → 오늘 → 뒤 기한 → 기한 없음) */
export interface TaskItem {
  id: string;
  listId: string;
  listTitle: string;
  title: string;
  due: string | null;
  overdue: boolean;
}

/** 찾은 말 한 줄(GET /api/otto/search) — main: 하나의 OTTO 대화의 말인가 */
export interface OttoSearchHit {
  id: string;
  threadId: string;
  role: "user" | "assistant";
  createdAt: string;
  text: string;
  main: boolean;
}

/** 찾은 자료 한 줄(GET /api/otto/search 의 sources — O-71). kind: heard·talk·meeting·diary·memo·reading·share·video·notification·chat */
export interface OttoSourceHit {
  id: number;
  kind: string;
  /** 원래 자리(rec_diary:7 · listen_talk_summaries:3 · video:<폴더>/<파일> · messages:<id> · share:<말 id> …) */
  ref: string;
  title: string;
  /** 날짜(YYYY-MM-DD) 또는 시각(ISO) */
  at: string;
  snippet: string;
  url: string | null;
  threadId?: string;
  messageId?: string;
}

/** 모모 대화의 「세션에 보냄」 줄(POST /api/otto/send-to-session 이 저장한 user 메시지의 meta.ccSent) */
export interface CcSent {
  host: string;
  sessionId: string;
  name: string;
}

/** 한눈에(GET /api/glance, docs/glance.md §6): 일정 지난·다가오는, 최근 회의·대화 묶음 */
export interface GlanceEvent {
  title: string;
  /** 시작(ISO). 하루 종일이면 날짜(YYYY-MM-DD) */
  start: string;
  end: string | null;
  allDay: boolean;
  now: boolean;
  /** Google 캘린더의 그 일정 */
  link: string | null;
}
export interface GlanceTalk {
  /** 첫 대화 번호 */
  id: number;
  startedAt: string;
  endedAt: string;
  conversations: number;
  segments: number;
  chars: number;
  /** live 이어지는 중 · settling 정리 중 · done 끝남 */
  state: "live" | "settling" | "done";
  summary: string | null;
  /** pending 정리 중(줄에 섬) · retry 한 번 실패해 기다림 · failed 두 번 실패·AI 없음 */
  summaryState: "ready" | "pending" | "retry" | "short" | "failed" | "none";
  /** 대화 정리 항목 수(정리 전이면 null) */
  counts?: InsightCounts | null;
  /** 찾기가 원문에서 걸렸을 때 그 문장 둘레 */
  match?: { at: string; text: string };
  /** OTTO 가 붙인 제목(정리 전·옛 core 는 없음) */
  title?: string | null;
  /** 대화 종류(meeting·call·errand·work·family·other·noise) */
  kind?: string | null;
  /** 요약·제목이 아직 없을 때 받아쓴 첫 문장(옛 core 는 없음) */
  first?: string | null;
  /** 들은 마이크 갈래(O-59 — 옛 core 는 없음) */
  source?: "glasses" | "omi" | "phone" | "external";
  deviceId?: string;
}
export interface Glance {
  now: string;
  /** more: upcoming 에 못 담은 다가오는 일정 수(「외 N건」, 옛 core 는 없음).
   *  week: 내일 ~ 6일 뒤 시작하는 일정(날 → 종일 → 시작 순 30개, 넘친 수 weekMore — 11-09, 옛 core 는 없음 → 넓은 화면 「이번 주 일정」 숨김) */
  events: { past: GlanceEvent[]; upcoming: GlanceEvent[]; more?: number; week?: GlanceEvent[]; weekMore?: number } | null;
  google: { configured: boolean; connected: boolean; needsReconnect: boolean; error: string | null } | null;
  talks: GlanceTalk[] | null;
  errors: Partial<Record<"events" | "google" | "talks", string>>;
}

/** 대화 정리(GET /api/insights/talks, docs/insights.md §7) */
export interface InsightCounts {
  points: number;
  decisions: number;
  todos: number;
  questions: number;
}
export interface InsightList {
  now: string;
  from: string;
  to: string;
  /** 고를 수 있는 첫날(자막 보관 기한) */
  minDate: string;
  talks: GlanceTalk[];
  next: string | null;
}
/** 근거 한 문장: 시각 + 원문 발췌(60자) */
export interface InsightRef {
  id: number;
  at: string;
  text: string;
}
export interface InsightTodo {
  text: string;
  who: "me" | "other" | "unknown";
  due: string | null;
  refs: InsightRef[];
}
export interface InsightDetail extends GlanceTalk {
  insightsState: GlanceTalk["summaryState"];
  /** retry 일 때 저절로 다시 하는 시각 */
  retryAt: string | null;
  /** "다시 정리"를 누를 수 있나(실패·기다림·정리할 것 없음) */
  canRetry: boolean;
  insights: {
    points: { text: string; refs: InsightRef[] }[];
    decisions: { text: string; refs: InsightRef[] }[];
    todos: InsightTodo[];
    questions: { text: string; answer: string | null; refs: InsightRef[]; answerRefs: InsightRef[] }[];
    truncated: boolean;
    /** 구간 소제목(O-59 새 정리부터 — 옛 정리·옛 core 는 없음 → 화면이 points 로 그린다) */
    sections?: { title: string; summary: string; at: string | null; refs: InsightRef[] }[];
    /** 알게 된 것(O-59 새 정리부터) */
    facts?: { text: string; refs: InsightRef[] }[];
  } | null;
  /** 종류별 칸(회의면 주제·사람·정한 것·다음) — 옛 core 는 없음 */
  record?: Record<string, string | string[]> | null;
  scene?: string | null;
  items: { id: number; startedAt: string; endedAt: string; segments: { id: number; startAt: string; speaker: string | null; text: string }[] }[];
  /** 화자 번호 → 붙인 이름(O-59, 옛 core 는 없음) */
  speakers?: Record<string, string>;
  /** 알아본 목소리(v번호) → 그 소리 조각에 든 말(옛 core 는 없음) */
  voiceClips?: Record<string, { text: string; cut: boolean }>;
  /** 앞뒤 대화(O-59, 옛 core 는 없음) */
  prev?: { id: number; title: string | null; startedAt: string } | null;
  next?: { id: number; title: string | null; startedAt: string } | null;
}

/** 소리 흐름 토막(core g2/sound.ts SoundRun) — main 은 갈래(talk·music·vehicle·kitchen·home·outdoor·noise·other) */
export interface SoundRun {
  from: string;
  to: string;
  main: string;
  minutes: number;
}
/** 머문 곳 이름(core g2/kakao.ts) */
export interface PlaceName {
  region: string | null;
  regionFull: string | null;
  place: string | null;
  category: string | null;
  distance: number | null;
  others: string[];
}
/** 머문 곳(core g2/places.ts) */
export interface G2PlaceDay {
  day: string;
  points: number;
  /** core 에 Kakao 키가 있어 이름을 붙이나 */
  naming?: boolean;
  stays: { from: string; to: string; lat: number; lon: number; points: number; name?: PlaceName | null }[];
}
/** 목소리 이름 붙이기(2026-10-30, core g2/voices.ts) */
export interface G2VoiceSample {
  id: string;
  /** 모델이 묶은 무리(g1 이 가장 큼, etc 는 작은 무리·안 묶인 것) */
  group: string;
  groupSize: number;
  at: number;
  dur: number;
  text: string;
  name: string | null;
}
export interface G2Voices {
  samples: G2VoiceSample[];
  names: string[];
  /** 들은 것에서 자주 들린, 이름 없는 목소리(O-63 — 옛 core 는 없음) */
  unknown?: { id: number; turns: number; secs: number; text: string; lastAt: string }[];
}

export interface G2SoundDay {
  day: string;
  /** core 에 소리 분류가 켜져 있나 */
  on: boolean;
  minutes: { minuteAt: string; windows: number; main: string; groups: Record<string, number>; top: [string, number][] }[];
  runs: SoundRun[];
  /** 음악 찾기(AudD)로 확정한 노래 — 옛 core 엔 없음 */
  songs?: G2Song[];
}

/** 찾은 노래(core g2/song.ts): at 확정한 소리 끝 시각 */
export interface G2Song {
  at: string;
  artist: string;
  title: string;
  album: string | null;
  link: string | null;
}

/** 플러그인 위치 받기 상태(core g2/service.ts G2Stat.loc) — start: none 아직·ok 켜짐·refused 거절·error 오류 */
export interface G2LocStatus {
  start: string;
  fixes: number;
  empty: number;
  sent: number;
  buffered: number;
  lastFixAt: string | null;
  err: string | null;
}

export interface G2Status {
  /** 마지막으로 만든 설치 파일 */
  latest: G2Build | null;
  /** 영어 자막 번역: 엔진이 있는가, 켰는가 */
  translate: { available: boolean; on: boolean };
  /** 안경에서 한 번 눌렀을 때 화면 보이는 초(core 기본 10, 3~60) — 옛 core 엔 없다 */
  screenSec?: number;
  /** 위쪽 줄(대시보드) 늘 켜 두기 — 옛 core 엔 없다 */
  screenAlways?: boolean;
  /** 오늘 받은 위치 점 수 — 옛 core 엔 없다 */
  locationToday?: number;
  /** 마지막으로 받은 폰 위치(0.2.4~ 플러그인) — 옛 core 엔 없다 */
  location?: { at: string; lat: number; lon: number; acc: number | null } | null;
  hud: G2Hud | null;
  devices: { id: string; createdAt: string; lastSeenAt: string | null; connected: boolean; kind?: "glasses" | "phone" | "external"; name?: string }[];
  pending: { code: string; deviceId: string; at: string; kind?: "glasses" | "phone" | "external"; name?: string }[];
  live: {
    deviceId: string;
    build: G2Build | null;
    /** 더 새 설치 파일이 있다 */
    outdated: boolean;
    connectedAt: string;
    lastFrameAt: string | null;
    audioMs: number;
    percent: number | null;
    gaps: { from: string; ms: number }[];
    /** 최근 확정 자막 */
    captions: { id: number; at: string; text: string; ko?: string; refined?: boolean }[];
    stat: {
      at: string;
      battery?: number;
      charging?: boolean;
      wearing?: boolean;
      micOn?: boolean;
      /** 착용·케이스로 마이크를 자동으로 끔(플러그인 0.1.22~): case 케이스 안, off 벗음 */
      micHold?: "case" | "off";
      bufferedMs?: number;
      skippedMs?: number;
      /** 폰 위치 받기 상태(플러그인 0.2.5~) */
      loc?: G2LocStatus;
    } | null;
    today: {
      audioMs: number;
      percent: number | null;
      gapMs: number;
      gaps: number;
      disconnects: number;
      /** 클라우드 받아쓰기(Soniox)로 보낸 소리 */
      sttMs: number;
      /** Silero 판단만 기록(core g2/vadshadow.ts) */
      vad: {
        speechMs: number;
        gateMs: number;
        sileroMissMs: number;
        sileroMissChars: number;
        sileroMisses: number;
        energyMissMs: number;
      } | null;
    } | null;
  }[];
}

/** 상시 청취 대화(core g2/conversations.ts): 새 문장 없이 120초 지나면 닫힌다 */
export interface ListenConversation {
  id: number;
  deviceId: string;
  startedAt: string;
  endedAt: string;
  status: "open" | "closed";
  closedAt: string | null;
  segments: number;
  chars: number;
  /** ④ 모모의 남김/버림 판단(아직이면 null). decidedBy: 규칙·모델·실패해서 남김 */
  decision: "keep" | "discard" | null;
  decidedBy: "rule" | "llm" | "fail_open" | null;
  decisionRule: string | null;
  decisionReason: string | null;
  /** 사용자이 고른 것 */
  label: "keep" | "discard" | null;
  /** 첫 문장(목록에서만) */
  preview?: string;
}

export interface ListenSegment {
  id: number;
  startAt: string;
  endAt: string;
  text: string;
  speaker: string | null;
  stream: number | null;
  lang: string | null;
}

/** 외부 도구(MCP) 토큰(12-07) — 값은 만들 때 응답에만 */
export interface McpToken {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
  /** 읽기만 / 쓰기까지(O-75 — 옛 토큰은 read) */
  scope: "read" | "write";
  /** O-75 전에 만든 토큰: 그때 도구만(새 보고 도구 없음) */
  legacy?: boolean;
}
/** OAuth 로 연결된 앱(O-75 — claude.ai 커넥터·Muse 등). 토큰 값은 없다 */
export interface McpGrant {
  id: string;
  clientId: string;
  clientName: string;
  redirectHost: string;
  scope: "read" | "write";
  createdAt: string;
  lastUsedAt: string | null;
}
export interface McpTokens {
  /** 바깥 도구에 넣을 주소(https://otto-api.akadia.app/mcp) */
  url: string;
  tokens: McpToken[];
  /** OAuth 허가(옛 core 면 없음) */
  grants?: McpGrant[];
  /** 실시간 버퍼 구독 중인가 · 마지막 실시간 도구 부름 */
  live: { subscribed: boolean; lastCallAt: string | null };
}

/** 두뇌(O-51 ①) — GET /api/brain. 열쇠 값은 없다(있음/없음만) */
export type BrainProviderId = "claude-sdk" | "openai-compatible" | "cli";
export type BrainRoleId = "chat" | "light";
export interface BrainSelection {
  provider: BrainProviderId;
  preset?: string;
  model?: string;
  baseUrl?: string;
  command?: string[];
}
export interface BrainStatus {
  providers: { id: BrainProviderId; label: string; supports: { ask: boolean; json: boolean; tools: string; streaming: string } }[];
  roles: { id: BrainRoleId; label: string }[];
  presets: {
    "openai-compatible": { id: string; label: string; baseUrl: string; keyName: string; modelExample: string; keySet: boolean }[];
    cli: { id: string; label: string; bin: string; installed: boolean; tools: "mcp" | "none"; note: string }[];
  };
  selection: Record<BrainRoleId, BrainSelection>;
  keys: Record<string, boolean>;
  notes: string[];
}

export interface CcHost {
  name: string;
  createdAt: string;
  lastConnectedAt: string | null;
  lastSeenAt: string | null;
  version: string | null;
  connected: boolean;
  /** 호스트의 Claude Code 설치 판(11-12): installed 는 `claude --version`, latest 는 npm 최신(모르면 null), way 는 앱에서 올릴 수 있는 설치 방식(아니면 null). 옛 core·옛 relay 는 없음·null */
  claude?: { installed: string | null; latest: string | null; way: "npm-global" | null; at: string } | null;
}

/** 한 호스트에서 살핀 코드 에이전트(GET /api/agents, O-55). ready=false 면 relay 가 다른 에이전트를 모르는 판 */
export interface AgentHost {
  host: string;
  connected: boolean;
  ready: boolean;
  at: string | null;
  agents: { id: string; installed: boolean; version: string | null; login: "yes" | "no" | "unknown" }[];
}

/** Claude 가 아닌 에이전트 칸(GET /api/agents/panes, O-55) */
export interface AgentPaneView {
  host: string;
  pane: string;
  tabId: string | null;
  agent: string;
  name: string;
  vendor: string;
  status: "idle" | "working" | "blocked" | "done" | "unknown";
  cwd: string | null;
  title: string;
  workspace?: string;
}

export interface PushState {
  publicKey: string;
  sessionDone: boolean;
  devices: { endpoint: string; label: string; createdAt: string; lastOkAt: string | null }[];
}

export interface AuditEntry {
  id: number;
  ts: string;
  actor: string;
  action: string;
  target: string;
  detail: Record<string, unknown>;
}

// ── 영상 글(2026-11-10, core api/videos.ts) ──
export type VideoMode = "subtitle" | "video" | "auto";
export interface VideoChannel {
  id: string;
  name: string;
  handle: string;
  enabled: boolean;
  mode: VideoMode;
  /** 분 간격(있으면 times 대신) */
  every: number | null;
  times: string[];
  /** 0=월 … 6=일 */
  days: number[];
}
export interface VideoSettings {
  version: 1;
  paused: boolean;
  channels: VideoChannel[];
}
export interface VideoChannelStatus {
  id: string;
  next: string | null;
  lastRunAt: string | null;
  error: string | null;
  refreshing: boolean;
}
export interface VideoJob {
  videoId: string;
  title: string;
  channelId: string;
  channel: string;
  mode: VideoMode;
  status: "queued" | "running" | "failed" | "done";
  step: string;
  error: string | null;
  requestedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  post: { folder: string; file: string } | null;
  note: string | null;
  /** 링크로 맡긴 원래 주소(O-61 — 유튜브 밖 영상은 videoId 가 u-… 열쇠) */
  url?: string;
  thumb?: string | null;
  link?: boolean;
}
export interface VideoRow {
  id: string;
  title: string;
  duration: number | null;
  rank: number;
  seen: string;
  channelId: string;
  channel: string;
  post: { folder: string; file: string; title: string } | null;
  job: VideoJob | null;
}
export interface VideosData {
  videos: VideoRow[];
  jobs: VideoJob[];
  settings: VideoSettings;
  channels: VideoChannelStatus[];
}
export interface VideoPostMeta {
  folder: string;
  file: string;
  title: string;
  sourceTitle: string;
  videoId: string | null;
  url: string | null;
  group: string;
  published: string;
  created: string;
  summary: string;
  analysis: string | null;
  duration: number | null;
  /** youtube·video(O-61 — 유튜브 밖 영상) */
  source?: string;
  site?: string | null;
  thumbnail?: string | null;
}

/** 맥 폴더 하나의 목록(새 프로젝트 시트) */
export interface DirsView {
  path: string;
  home: string;
  parent: string | null;
  dirs: { name: string; repo: boolean }[];
  more?: boolean;
}

/** 서버가 409 등으로 거절했을 때(이미 결정됨·만료) */
export class ConflictError extends Error {
  readonly approval: Approval | null;
  /** 응답 본문(어느 칸이 왜 막혔는지를 화면이 쓸 때) */
  readonly body: Record<string, unknown>;
  constructor(message: string, approval: Approval | null, body: Record<string, unknown> = {}) {
    super(message);
    this.body = body;
    this.approval = approval;
  }
}

/** 모모가 아직 앞 턴(답이나 보고)을 하는 중 */
export class BusyError extends Error {}

/** Access 세션 만료 등으로 다시 로그인해야 할 때. */
export class AuthError extends Error {}

/** 404 — 옛 core 에 없는 API(새 웹 + 옛 core 섞임) 등. 부르는 쪽이 그 칸을 조용히 숨긴다 */
export class NotFoundError extends Error {}

/** Cloudflare 가 모모에 못 닿았을 때(모모가 다시 시작하는 1초 안팎 등) 주는 코드 */
const UNREACHABLE = new Set([502, 503, 504, 530]);
/** 읽기 요청은 이만큼 기다렸다 조용히 다시 해 본다(그래도 안 되면 그때 오류를 보인다) */
const RETRY_WAIT_MS = [400, 1500];

interface Failure {
  at: string;
  path: string;
  status: number;
  retried: number;
  recovered: boolean;
}
let failures: Failure[] = [];
/** 실패를 모아 두었다가 다음에 닿을 때 모모에 보고(로그에 시각과 함께 남아 원인을 찾을 수 있다) */
function reportFailures(): void {
  if (!failures.length) return;
  const items = failures.splice(0, 50);
  failures = [];
  void fetch("/api/client-errors", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ items }), keepalive: true }).catch(
    () => {},
  );
}

/**
 * 화면이 그리다 죽었을 때(ui/crash.tsx) 모모에 보고 — 같은 /api/client-errors 길로. path 는 「render:<공간>」, message 는 오류 종류·글(crashText — 따옴표 안은 지움)뿐.
 * props·상태·주소의 기록 id 는 싣지 않는다.
 */
export function reportClientCrash(where: string, message: string): void {
  const items = [{ at: new Date().toISOString(), path: `render:${where}`.slice(0, 120), status: 0, retried: 0, recovered: false, message: message.slice(0, 200) }];
  void fetch("/api/client-errors", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ items }), keepalive: true }).catch(() => {});
}

/** 세션 메모 파일(11-26) */
export interface MemoItem {
  name: string;
  size: number;
  mtime: string;
}
export type MemoRead = { status: "ok"; name: string; text: string; sha256: string; size: number; mtime: string } | { status: "missing" } | { status: "denied"; reason: string };
export type MemoWrite =
  | { status: "ok"; name: string; sha256: string; size: number; mtime: string }
  | { status: "conflict"; sha256?: string }
  | { status: "exists" | "missing" }
  | { status: "denied"; reason: string };
const sessPath = (host: string, sessionId: string) => `/api/cc/sessions/${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}`;

/** /api 부르기(재시도·로그인 만료·오류 글). 화면 단위의 작은 API 모음(records/records-api.ts 등)도 이것을 쓴다 */
export async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method ?? "GET").toUpperCase();
  let res: Response;
  for (let attempt = 0; ; attempt++) {
    const canRetry = method === "GET" && attempt < RETRY_WAIT_MS.length;
    try {
      res = await fetch(path, { ...init, redirect: "manual", headers: { "content-type": "application/json", ...init?.headers } });
    } catch (e) {
      failures.push({ at: new Date().toISOString(), path: path.split("?")[0]!, status: 0, retried: attempt, recovered: false });
      if (!canRetry) throw e;
      await new Promise((r) => setTimeout(r, RETRY_WAIT_MS[attempt]));
      continue;
    }
    if (UNREACHABLE.has(res.status)) {
      failures.push({ at: new Date().toISOString(), path: path.split("?")[0]!, status: res.status, retried: attempt, recovered: false });
      if (canRetry) {
        await new Promise((r) => setTimeout(r, RETRY_WAIT_MS[attempt]));
        continue;
      }
    } else if (attempt > 0) {
      for (const f of failures) if (f.path === path.split("?")[0]) f.recovered = true;
    }
    break;
  }
  if (res.ok) reportFailures();
  // Access 세션이 끝나면 로그인 페이지로 리다이렉트된다 → fetch 에서는 opaqueredirect 로 보인다.
  if (res.type === "opaqueredirect" || res.status === 401) throw new AuthError(tr("common.signInNeeded"));
  if (res.status === 409 || res.status === 400) {
    const body = (await res.json().catch(() => ({}))) as { message?: string; approval?: Approval };
    throw new ConflictError(body.message ?? tr("common.requestRejected", { status: res.status }), body.approval ?? null, body);
  }
  if (res.status === 404) throw new NotFoundError(await failureMessage(res));
  if (!res.ok) throw new Error(await failureMessage(res));
  return (await res.json()) as T;
}

/** 실패 응답을 사람이 읽을 문장으로. 모모가 다시 시작하는 동안 Cloudflare 가 주는 HTML 오류 페이지는 그대로 보이지 않게. */
async function failureMessage(res: Response): Promise<string> {
  if (res.status === 502 || res.status === 503 || res.status === 504 || res.status === 530) {
    return tr("common.serverUnreachable", { status: res.status });
  }
  const text = await res.text().catch(() => "");
  try {
    const body = JSON.parse(text) as { message?: unknown };
    if (typeof body.message === "string") return `${body.message} (${res.status})`;
  } catch {
    // JSON 이 아님
  }
  return /^\s*</.test(text) ? tr("common.requestFailed", { status: res.status }) : `${tr("common.requestFailed", { status: res.status })} ${text.slice(0, 200)}`;
}

/** ?a=1&b=2 — 값이 없는 것은 뺀다(없으면 빈 글) */
const query = (o: Record<string, string | undefined>) => {
  const q = new URLSearchParams(Object.entries(o).filter((e): e is [string, string] => !!e[1]));
  return q.size ? `?${q}` : "";
};

/** 자동화(O-116 core automations/service.ts view) */
export interface AutoLog { at: string; text: string }
export interface AutoMeetup {
  id: string;
  title: string;
  courtText: string;
  stage: string;
  /** 지금 맡은 단계(post 는 「모임 등록」, 나머지는 「인원 확인과 취소」) */
  step: "post" | "cancel" | "refund" | null;
  attending: number | null;
  blocked: string | null;
  asideChatId: string | null;
  checkAt: string;
  over: boolean;
  log: AutoLog[];
}
export interface AutoCoach {
  id: string;
  at: string;
  quotes: string[];
  kind: "court" | "meetup" | "notice" | "question";
  date: string | null;
  start: string | null;
  summary: string;
  reply: string;
  notice: string;
  status: "open" | "done";
  asideChatId: string | null;
  meetupId: string | null;
  log: AutoLog[];
}
/** 말로 등록한 자동화(O-118) */
export interface AutoRoutine {
  id: string;
  name: string;
  ask: string;
  when:
    | { kind: "time"; times: string[]; days?: number[]; monthday?: number; date?: string }
    | { kind: "every"; minutes: number; from?: string; to?: string }
    | { kind: "notice"; app?: string; from?: string; words?: string[] };
  on: boolean;
  nextAt: string | null;
  last: { at: string; ok: boolean; text: string } | null;
  /** 곧 돌거나 도는 중 */
  waiting: boolean;
}
export interface Automations {
  /** 옛 core 에는 없다 */
  routines?: AutoRoutine[];
  settings: { room: string; coach: string; on: { meetup: boolean; cancel: boolean; coach: boolean }; mode: { meetup: "ask" | "auto"; cancel: "ask" | "auto" } };
  trialEnds: string | null;
  calendarOk: boolean | null;
  meetups: AutoMeetup[];
  coach: AutoCoach[];
  rooms: { name: string; group: boolean }[];
}

/** 리듬 설정(U30 core api/rhythm.ts) — 시각은 한국 시각 HH:MM */
export interface RhythmSettings {
  weekday: { briefing: string; wrap: string };
  weekend: { briefing: string; wrap: string };
  midweek: string;
  quiet: { from: string; to: string };
  suggestCap: number;
}
export interface RhythmState {
  settings: RhythmSettings;
  /** 다음 예정(ISO) */
  next: { briefing: string; wrap: string; midweek: string };
}
export interface RhythmPatch {
  weekday?: { briefing?: string; wrap?: string };
  weekend?: { briefing?: string; wrap?: string };
  midweek?: string;
  quiet?: { from?: string; to?: string };
  suggestCap?: number;
}

/** 음성 조작 말 풀기 답(core voice/interpret.ts Interpreted 와 같은 꼴) */
export type VoiceInterpreted =
  | { do: "go"; place: string }
  | { do: "click"; i: number }
  | { do: "choose"; is: number[] }
  | { do: "scroll"; how: "up" | "down" | "top" | "bottom" }
  | { do: "back" }
  | { do: "none"; why: string };

export const api = {
  /** cached: core 가 읽어 둔 값만(cswap 을 새로 부르지 않음 — 늘 보이는 사용량 줄 O-40) */
  usage: (cached = false) => call<UsageStatus>(cached ? "/api/usage?cached=1" : "/api/usage"),
  gemini: () => call<GeminiStatus>("/api/gemini"),
  higgsfield: () => call<HiggsStatus>("/api/higgsfield"),
  remoteMachines: () => call<{ machines: RemoteMachine[] }>("/api/remote/machines"),
  remoteUser: (id: string, user: string) => call<{ ok: boolean }>(`/api/remote/machines/${encodeURIComponent(id)}/user`, { method: "PUT", body: JSON.stringify({ user }) }),
  remoteTicket: (id: string, shellId: string) => call<{ token: string; path: string; host: string }>(`/api/remote/machines/${encodeURIComponent(id)}/ticket`, { method: "POST", body: JSON.stringify({ shellId }) }),
  accounts: () => call<AccountsState>("/api/accounts"),
  switchAccount: (id: string) => call<AccountsState>("/api/accounts/current", { method: "POST", body: JSON.stringify({ id }) }),
  recheckAccounts: () => call<AccountsState>("/api/accounts/recheck", { method: "POST" }),
  registerAccount: () => call<AccountsState>("/api/accounts/register", { method: "POST" }),
  setAccountAsk: (on: boolean) => call<AccountsState>("/api/accounts/ask", { method: "POST", body: JSON.stringify({ on }) }),
  status: () => call<{ agentAuthConfigured: boolean; openSessions: number; pendingApprovals: number }>("/api/status"),
  /** 모모 대화 하나: 마지막 한 쪽 */
  otto: () =>
    call<{
      thread: { id: string; busy: boolean };
      messages: Message[];
      /** 말마다 그림 재료(O-98). 옛 core 는 없다 */
      faces?: Record<string, SayFace>;
      hasMore: boolean;
      approvals: Approval[];
      shift: { id: number; startedAt: string; startReason: string; lastTokens: number | null } | null;
    }>("/api/otto"),
  /** 더 예전 쪽 */
  ottoOlder: (before: string) => call<{ messages: Message[]; faces?: Record<string, SayFace>; hasMore: boolean; approvals: Approval[] }>(`/api/otto/messages?before=${encodeURIComponent(before)}`),
  /** 말 찾기(O-69): 하나의 OTTO 대화(main)와 예전에 따로 연 대화의 말 중 q 가 든 것, 최근 것부터 */
  ottoSearch: (q: string) => call<{ hits: OttoSearchHit[]; sources?: OttoSourceHit[]; keywordOnly?: boolean }>(`/api/otto/search?q=${encodeURIComponent(q)}`),
  memory: () => call<MemoryData>("/api/memory"),
  videos: () => call<VideosData>("/api/videos"),
  videosRefresh: (channel?: string) => call<{ ok: true; channels: VideoChannelStatus[] }>(`/api/videos/refresh${channel ? `?channel=${encodeURIComponent(channel)}` : ""}`, { method: "POST" }),
  videoDismiss: (id: string) => call<{ ok: true }>(`/api/videos/jobs/${encodeURIComponent(id)}`, { method: "DELETE" }),
  videoWrite: (id: string) => call<{ ok: true; job: VideoJob }>(`/api/videos/${encodeURIComponent(id)}/write`, { method: "POST" }),
  /** 링크로 글 만들기(O-39 → O-61): 아무 영상 주소 하나 → 받아 둔 목록 밖이어도 글로 */
  videoLink: (text: string, mode?: VideoMode) => call<{ ok: true; job: VideoJob }>("/api/videos/link", { method: "POST", body: JSON.stringify({ text, ...(mode ? { mode } : {}) }) }),
  videoPosts: () => call<{ posts: VideoPostMeta[] }>("/api/videos/posts"),
  videoPost: (folder: string, file: string) => call<{ meta: VideoPostMeta; body: string }>(`/api/videos/posts/${encodeURIComponent(folder)}/${encodeURIComponent(file)}`),
  videoSettings: (s: VideoSettings) => call<{ settings: VideoSettings; channels: VideoChannelStatus[] }>("/api/videos/settings", { method: "PUT", body: JSON.stringify(s) }),
  videoLookup: (text: string) => call<{ channel: VideoChannel; latest: string | null }>("/api/videos/channels/lookup", { method: "POST", body: JSON.stringify({ text }) }),
  memoryConsolidate: () => call<{ ok: boolean; outcome: { messages: number; days: string[]; added: number; updated: number; closed: number } | null }>("/api/memory/consolidate", { method: "POST" }),
  memoryFacts: (q: string, closed: boolean) => call<{ facts: Fact[] }>(`/api/memory/facts?q=${encodeURIComponent(q)}${closed ? "&closed=1" : ""}`),
  memoryAdd: (f: { kind: string; subject: string; text: string }) => call<{ fact: Fact }>("/api/memory/facts", { method: "POST", body: JSON.stringify(f) }),
  memoryEdit: (id: number, patch: { kind?: string; subject?: string; text?: string }) => call<{ fact: Fact }>(`/api/memory/facts/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  memoryClose: (id: number) => call<{ ok: true }>(`/api/memory/facts/${id}/close`, { method: "POST" }),
  memoryForget: (id: number) => call<{ ok: true }>(`/api/memory/facts/${id}`, { method: "DELETE" }),
  memoryCore: (name: string, content: string) => call<{ ok: true }>(`/api/memory/core/${encodeURIComponent(name)}`, { method: "PUT", body: JSON.stringify({ content }) }),
  memoryPause: (paused: boolean) => call<{ ok: true; paused: boolean }>("/api/memory/pause", { method: "POST", body: JSON.stringify({ paused }) }),
  ottoShifts: () => call<{ working: OttoWorking | null; shifts: OttoShift[] }>("/api/otto/shifts"),
  ottoSetWorking: (text: string) => call<{ ok: true; working: OttoWorking }>("/api/otto/working", { method: "PUT", body: JSON.stringify({ text }) }),
  ottoShiftNow: () => call<{ ok: true; working: OttoWorking | null }>("/api/otto/shift", { method: "POST" }),
  /** 웹 앱 폰 마이크(2026-11-14): 이 기기의 새 토큰과 소리를 보낼 경로(같은 출처 WebSocket) */
  /** 음성 조작 말 풀기(O-37 V3): 규칙이 못 읽은 말 + 보이는 누를 것 → 할 일 하나. 모델 열쇠가 없으면 409 */
  voiceInterpret: (text: string, where: string, targets: { i: number; label: string }[]) =>
    call<VoiceInterpreted>("/api/voice/interpret", { method: "POST", body: JSON.stringify({ text, where, targets }) }),
  /** 음성 조작을 켤 때 core 의 열어 둔 모델 세션을 미리 띄운다(O-37 V4). 열쇠가 없으면 ok:false */
  voiceWarm: () => call<{ ok: boolean }>("/api/voice/warm", { method: "POST" }),
  /** 받아쓰기(입력창 마이크 — dictate.ts): 한 번 쓰는 토큰 + 소리 보낼 경로. Soniox 키가 없으면 409 */
  dictate: () => call<{ token: string; path: string }>("/api/dictate", { method: "POST" }),
  /** 브라우저 마이크 토큰(O-25 — 브라우저마다 따로: deviceId web-…, name 「iPhone · Safari」) */
  g2WebMic: (o: { deviceId?: string; name?: string } = {}) => call<{ deviceId: string; token: string; path: string }>("/api/g2/web-mic", { method: "POST", body: JSON.stringify(o) }),
  /** 대화 하나 전부 — 웹은 O-69 뒤로 예전에 따로 연 대화를 읽기만으로 열 때 쓴다(대화 만들기·이름·지우기는 웹에서 걷음, core 길은 남음) */
  thread: (id: string) => call<{ thread: Thread; messages: Message[]; approvals: Approval[] }>(`/api/threads/${id}`),
  approvals: (status?: Approval["status"]) => call<Approval[]>(`/api/approvals${status ? `?status=${status}` : "?limit=50"}`),
  /** answers: Claude 질문 카드의 답(질문 글 → 고른 보기 또는 직접 쓴 글) */
  approve: (id: string, answers?: Record<string, string>) =>
    call<Approval>(`/api/approvals/${id}/approve`, { method: "POST", ...(answers ? { body: JSON.stringify({ answers }) } : {}) }),
  /** ACP 승인 카드(O-58)의 다른 선택지(「늘 허락」 — optionId) */
  approveOption: (id: string, optionId: string) => call<Approval>(`/api/approvals/${id}/approve`, { method: "POST", body: JSON.stringify({ optionId }) }),
  deny: (id: string) => call<Approval>(`/api/approvals/${id}/deny`, { method: "POST" }),
  settings: () => call<Settings>("/api/settings"),
  audit: (limit = 100) => call<AuditEntry[]>(`/api/audit?limit=${limit}`),
  setGoogleClient: (clientId: string, clientSecret: string) =>
    call<GoogleStatus>("/api/google/client", { method: "POST", body: JSON.stringify({ clientId, clientSecret }) }),
  disconnectGoogle: () => call<GoogleStatus>("/api/google/disconnect", { method: "POST" }),
  interrupt: (id: string) => call<{ ok: boolean }>(`/api/threads/${id}/interrupt`, { method: "POST" }),
  ccSessions: () => call<{ sessions: CcSession[]; hosts: CcHost[]; limits: UsageLimits | null }>("/api/cc/sessions"),
  /** 세션 바꾸기: q 없으면 끝나지 않은 것 + 7일 안에 바뀐 것(최근 50), q 가 있으면 전체(숨긴 것 포함)에서 찾기 */
  ccSessionsRecent: (q = "") => call<{ sessions: CcSession[] }>(`/api/cc/sessions/recent${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`),
  /** 세션 하나(목록에 없는 오래된·숨긴 세션) */
  ccSessionOne: (host: string, sessionId: string) => call<{ session: CcSession }>(`/api/cc/sessions/${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}`),
  /** 모모 전용 셸 */
  shells: () => call<{ hosts: { host: string; connected: boolean; shells: ShellInfo[] }[] }>("/api/cc/shells"),
  shellStreamUrl: (host: string, shellId: string, cols: number, rows: number, fromSession?: string | null) =>
    `/api/cc/shells/${encodeURIComponent(host)}/${encodeURIComponent(shellId)}/stream?cols=${cols}&rows=${rows}${fromSession ? `&session=${encodeURIComponent(fromSession)}` : ""}`,
  shellInput: (host: string, shellId: string, data: string) =>
    call<{ ok: boolean }>(`/api/cc/shells/${encodeURIComponent(host)}/${encodeURIComponent(shellId)}/input`, {
      method: "POST",
      body: JSON.stringify({ data }),
    }),
  shellResize: (host: string, shellId: string, cols: number, rows: number) =>
    call<{ ok: boolean }>(`/api/cc/shells/${encodeURIComponent(host)}/${encodeURIComponent(shellId)}/resize`, {
      method: "POST",
      body: JSON.stringify({ cols, rows }),
    }),
  shellKill: (host: string, shellId: string) =>
    call<{ ok: boolean }>(`/api/cc/shells/${encodeURIComponent(host)}/${encodeURIComponent(shellId)}`, { method: "DELETE" }),
  /** 맥 폴더 둘러보기(새 프로젝트 시트, 홈 아래만). path 는 ""·~·~/…·절대 경로 — 답의 path 는 푼 절대 경로 */
  ccDirs: (host: string, path: string) => call<DirsView>(`/api/cc/hosts/${encodeURIComponent(host)}/dirs?path=${encodeURIComponent(path)}`),
  /** path 안에 name 폴더를 만들고 그 폴더의 목록 */
  ccMakeDir: (host: string, path: string, name: string) => call<DirsView>(`/api/cc/hosts/${encodeURIComponent(host)}/dirs`, { method: "POST", body: JSON.stringify({ path, name }) }),
  /** 새 세션을 띄울 수 있는 폴더(Claude Code 가 이미 신뢰한 곳). recent: 최근 세션 폴더 */
  ccFolders: (host: string) => call<{ folders: { path: string; recent: boolean }[] }>(`/api/cc/hosts/${encodeURIComponent(host)}/folders`),
  /** herdr 새 탭에 Claude Code 를 띄운다. sessionId 는 세션이 목록에 늦게 나타나면 null */
  ccStartSession: (host: string, cwd: string, prompt?: string, name?: string, agent?: string) =>
    // trust: 처음 여는 폴더라 신뢰 질문이 떠서 승인 카드(approvalId)로 감(세션은 아직 없음 — 옛 core 는 이 칸이 없다)
    // agent(O-55): Claude 가 아니면 답의 agent 가 있고 sessionId 는 늘 null(화면 보기 #/workshop/agent/<호스트>/<칸>)
    // acp(O-58): ACP 로 띄움 — pane 없이 sessionId(세션 화면)
    call<{ ok: true; pane: string; sessionId: string | null; note?: string; agent?: string; acp?: boolean; trust?: { approvalId: string; expiresAt: string } }>(`/api/cc/hosts/${encodeURIComponent(host)}/sessions`, {
      method: "POST",
      body: JSON.stringify({ cwd, ...(prompt ? { prompt } : {}), ...(name ? { name } : {}), ...(agent && agent !== "claude" ? { agent } : {}) }),
    }),
  /** 호스트마다 살핀 코드 에이전트(O-55) */
  agents: () => call<{ hosts: AgentHost[] }>("/api/agents"),
  agentsRefresh: (host: string) => call<{ ok: true; hosts: AgentHost[] }>(`/api/agents/${encodeURIComponent(host)}/refresh`, { method: "POST" }),
  agentPanes: () => call<{ panes: AgentPaneView[] }>("/api/agents/panes"),
  agentScreen: (host: string, pane: string) => call<{ ok: true; screen: string; status?: string }>(`/api/agents/panes/${encodeURIComponent(host)}/${encodeURIComponent(pane)}/screen`),
  agentKeys: (host: string, pane: string, keys: string[]) =>
    call<{ ok: true }>(`/api/agents/panes/${encodeURIComponent(host)}/${encodeURIComponent(pane)}/keys`, { method: "POST", body: JSON.stringify({ keys }) }),
  agentText: (host: string, pane: string, text: string) =>
    call<{ ok: true }>(`/api/agents/panes/${encodeURIComponent(host)}/${encodeURIComponent(pane)}/text`, { method: "POST", body: JSON.stringify({ text }) }),
  agentClose: (host: string, pane: string) => call<{ ok: true }>(`/api/agents/panes/${encodeURIComponent(host)}/${encodeURIComponent(pane)}/close`, { method: "POST" }),
  ccPrompt: (host: string, sessionId: string, text: string, images: PromptImage[] = [], files: PromptFile[] = []) =>
    call<{ ok: boolean }>(`/api/cc/sessions/${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}/prompt`, {
      method: "POST",
      body: JSON.stringify(promptBody(text, images, files)),
    }),
  /** 세션이 하던 일 멈추기(Esc 한 번) */
  ccInterrupt: (host: string, sessionId: string) =>
    call<{ ok: boolean }>(`/api/cc/sessions/${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}/interrupt`, { method: "POST" }),
  /** 세션 권한 모드 바꾸기(11-10 — Shift+Tab 돌리기). 못 하면 409 + 까닭 */
  ccMode: (host: string, sessionId: string, mode: "auto" | "default" | "acceptEdits" | "plan") =>
    call<{ ok: boolean; mode: "auto" | "default" | "acceptEdits" | "plan" | "bypassPermissions" | "dontAsk"; changed: boolean }>(
      `/api/cc/sessions/${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}/mode`,
      { method: "POST", body: JSON.stringify({ mode }) },
    ),
  /** ACP 세션(O-58) 모델·모드 바꾸기 — 그 에이전트가 알린 id 그대로. 못 하면 409 + 까닭 */
  ccAcpModel: (host: string, sessionId: string, modelId: string) =>
    call<{ ok: boolean; model: string; changed: boolean }>(`/api/cc/sessions/${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}/model`, { method: "POST", body: JSON.stringify({ modelId }) }),
  ccAcpMode: (host: string, sessionId: string, modeId: string) =>
    call<{ ok: boolean; mode: string; changed: boolean }>(`/api/cc/sessions/${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}/mode`, { method: "POST", body: JSON.stringify({ modeId }) }),
  /** 세션 모델 바꾸기 — 그 세션만(11-10). 못 하면 409 + 까닭 */
  /** 모델 바꾸기 시트의 종류별 이름(「Opus 5.5」) — 모르는 종류는 빠짐. 옛 core 면 404 → 부르는 쪽이 이름만 */
  /** rows: 선택 창의 판 줄 전부(「Fable 5.2」·「Fable 5.1」… 창 순서 — 앱에서 한 번 바꾼 뒤부터), pickable: relay 가 판 이름으로 고를 수 있음(11-12). 옛 core 는 둘 다 없음 */
  ccModels: () => call<{ labels: Partial<Record<"opus" | "fable" | "sonnet" | "haiku", string>>; rows?: string[]; pickable?: boolean }>("/api/cc/models"),
  /** label(「Fable 5.2」)을 주면 그 판 줄을 고른다(11-12). 없으면 그 종류의 첫 줄 */
  ccModel: (host: string, sessionId: string, family: "opus" | "fable" | "sonnet" | "haiku", label?: string) =>
    call<{ ok: boolean; model: string; changed: boolean }>(`/api/cc/sessions/${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}/model`, {
      method: "POST",
      body: JSON.stringify({ family, ...(label ? { label } : {}) }),
    }),
  /** 세션 업데이트(11-12): /exit 뒤 같은 칸에서 새 Claude Code 판으로 다시 띄움(같은 세션 ID). 못 하면 409 + 까닭. 20초 안팎 걸린다 */
  ccRestart: (host: string, sessionId: string) =>
    call<{ ok: boolean; sessionId: string; version?: string; mode?: string; modeRestored?: boolean; restored?: { model?: string; effort?: string }; note?: string }>(`/api/cc/sessions/${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}/restart`, { method: "POST" }),
  /** 호스트의 Claude Code 설치 판 올리기(npm -g, 11-12). 몇 분 걸릴 수 있다. 못 하면 409 */
  ccClaudeUpdate: (host: string) => call<{ ok: boolean; installed?: string }>(`/api/cc/hosts/${encodeURIComponent(host)}/claude/update`, { method: "POST" }),
  /** 세션 effort 바꾸기 — 그 세션만(11-12). 못 하면 409 + 까닭 */
  ccEffort: (host: string, sessionId: string, level: "low" | "medium" | "high" | "xhigh" | "max") =>
    call<{ ok: boolean; level: "low" | "medium" | "high" | "xhigh" | "max"; changed: boolean }>(`/api/cc/sessions/${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}/effort`, {
      method: "POST",
      body: JSON.stringify({ level }),
    }),
  /** 세션 이름 바꾸기(세션에 /rename 이름). 이름 검사는 sessionNameError 와 같다 — 맞지 않으면 400 */
  ccRename: (host: string, sessionId: string, name: string) =>
    call<{ ok: boolean }>(`/api/cc/sessions/${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}/rename`, {
      method: "POST",
      body: JSON.stringify({ name }),
    }),
  /** 닫기 전 확인: 막힐 까닭(팀원·카드 기다림·작업 중)이 있으면 message */
  ccCloseCheck: (host: string, sessionId: string) =>
    call<{ ok: boolean; message?: string }>(`/api/cc/sessions/${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}/close`),
  /** 세션 닫기(쉬는 세션에 /exit). tabClosed: 남은 빈 herdr 탭까지 닫음. 막히면 ConflictError */
  ccClose: (host: string, sessionId: string) =>
    call<{ ok: true; tabClosed: boolean; note?: string }>(`/api/cc/sessions/${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}/close`, { method: "POST" }),
  ccTranscript: (host: string, sessionId: string, at: { before?: number; after?: number; limit?: number } = {}) => {
    const q = new URLSearchParams({ limit: String(at.limit ?? 80) });
    if (at.before !== undefined) q.set("before", String(at.before));
    if (at.after !== undefined) q.set("after", String(at.after));
    return call<TranscriptPage>(`/api/cc/sessions/${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}/transcript?${q}`);
  },
  /** 「지금까지의 흐름」(G6). 404(NotFoundError) 옛 core·모르는 세션 — 패널은 칸을 숨긴다 */
  ccTimeline: (host: string, sessionId: string) => call<{ items: CcTimelineItem[] }>(`/api/cc/sessions/${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}/timeline`),
  /** 상황 「했음」 — 다음 할 일에서 뺀다(옛 core 404) */
  ccSituationDone: (host: string, sessionId: string) =>
    call<{ ok: true }>(`/api/cc/sessions/${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}/situation/done`, { method: "POST" }),
  /**
   * 상태 문서(CURRENT.md → HANDOFF.md). 둘 다 없으면 doc: null(200, 오류 아님), 옛 relay·폴더 밖 링크면 409(ConflictError), 모르는 세션 404.
   * summary(G8): 맨 위 `## 요약` 칸 또는 haiku 3줄 — 옛 core 는 안 보낸다
   */
  ccStatusDoc: (host: string, sessionId: string) =>
    call<{ doc: CcStatusDoc | null; summary?: CcStatusSummary | null }>(`/api/cc/sessions/${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}/status-doc`),
  /** 화면 진행 상태(1~5초마다). 404(NotFoundError) 끝난·herdr 밖 세션 또는 옛 core, 409(ConflictError) 옛 relay「relay 업데이트가 필요합니다」·relay 끊김, 그 밖 실패 Error */
  ccLive: (host: string, sessionId: string) => call<CcLive>(`/api/cc/sessions/${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}/live`),
  /** 슬래시 명령 목록: 내장 7개 + 장비의 사용자·프로젝트 명령·스킬. 404(NotFoundError) 끝난 세션 또는 옛 core, 409(ConflictError) 옛 relay·relay 끊김, 그 밖 실패 Error — 실패면 화면은 내장 목록만 */
  ccCommands: (host: string, sessionId: string) => call<{ items: CmdItem[] }>(`/api/cc/sessions/${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}/commands`),
  /** 문서 탭 목록(3차 D). 문서가 없는 레포는 빈 목록. 404(NotFoundError) 끝난 세션 또는 옛 core, 409(ConflictError) 옛 relay「relay 업데이트가 필요합니다」·relay 끊김, 그 밖 Error. fresh: core 의 60초 기억을 건너뜀 */
  ccDocs: (host: string, sessionId: string, fresh = false) =>
    call<{ items: DocItem[] }>(`/api/cc/sessions/${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}/docs${fresh ? "?fresh=1" : ""}`),
  /** 문서 글 하나(256KB, 넘으면 truncated). ok·missing·denied 모두 200 */
  ccDocFile: (host: string, sessionId: string, path: string) =>
    call<CcDocFile>(`/api/cc/sessions/${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}/docs/file?path=${encodeURIComponent(path)}`),
  /** 글 파일 저장(파일 탭 편집). base 는 불러온 때 sha256. ok·conflict·missing·denied 모두 200, 옛 relay 409(ConflictError) */
  ccDocWrite: (host: string, sessionId: string, path: string, text: string, base: string) =>
    call<CcDocWrite>(`/api/cc/sessions/${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}/docs/file`, { method: "PUT", body: JSON.stringify({ path, text, base }) }),
  /** 폴더 목록(파일 탭). path "" 는 레포 뿌리. ok·missing·denied 모두 200, 옛 relay 409(ConflictError) */
  ccDocDir: (host: string, sessionId: string, path: string) =>
    call<CcDocDir>(`/api/cc/sessions/${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}/docs/dir?path=${encodeURIComponent(path)}`),
  /** 프로젝트 대표 이미지(리디자인 7): 레포 기준 경로(없으면 null) — 그림은 docRawUrl. 옛 core 404(NotFoundError), 옛 relay·끊김 409(ConflictError) */
  ccIcon: (host: string, sessionId: string) => call<{ path: string | null }>(`/api/cc/sessions/${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}/icon`),
  /** 세션 메모 파일(11-26, 맥의 <저장소>/.momo/memos/*.md): 목록(만든 순서). 옛 core 404(NotFoundError), 옛 relay·끊김 409(ConflictError) */
  ccMemos: (host: string, sessionId: string) => call<{ status: "ok"; items: MemoItem[] } | { status: "denied"; reason: string } | { status: "missing" }>(`${sessPath(host, sessionId)}/memos`),
  ccMemo: (host: string, sessionId: string, name: string) => call<MemoRead>(`${sessPath(host, sessionId)}/memos/file?name=${encodeURIComponent(name)}`),
  /** 저장: base 는 불러온 때 sha256, null 이면 새로 만들기(있으면 exists) */
  ccMemoWrite: (host: string, sessionId: string, name: string, text: string, base: string | null) =>
    call<MemoWrite>(`${sessPath(host, sessionId)}/memos/file`, { method: "PUT", body: JSON.stringify({ name, text, base }) }),
  ccMemoRename: (host: string, sessionId: string, name: string, to: string) =>
    call<{ status: "ok"; name: string } | { status: "exists" | "missing" } | { status: "denied"; reason: string }>(`${sessPath(host, sessionId)}/memos/rename`, { method: "POST", body: JSON.stringify({ name, to }) }),
  /** 휴지통으로(.momo/memos/.trash — 지우지 않음) */
  ccMemoTrash: (host: string, sessionId: string, name: string) =>
    call<{ status: "ok" | "missing" } | { status: "denied"; reason: string }>(`${sessPath(host, sessionId)}/memos/file?name=${encodeURIComponent(name)}`, { method: "DELETE" }),
  /** 목록에서 지우기(끝난 세션만, 그 밖은 409 ConflictError). 기록·DB 행은 남는다 */
  /** 세션 메모: 이 세션 것 + 같은 폴더 다른 세션의 안 끝낸 것(others). 옛 core 는 404(NotFoundError) — 칸을 숨긴다 */
  ccNotes: (host: string, sessionId: string) => call<{ notes: CcNote[]; others: CcNote[] }>(`/api/cc/sessions/${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}/notes`),
  ccNoteAdd: (host: string, sessionId: string, text: string) =>
    call<{ note: CcNote }>(`/api/cc/sessions/${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}/notes`, { method: "POST", body: JSON.stringify({ text }) }),
  /** 고치기 · 했음(done true)·되살림(false) · 보냄으로 적기(sent) */
  ccNoteEdit: (id: number, patch: { text?: string; done?: boolean; sent?: true }) => call<{ note: CcNote }>(`/api/cc/notes/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  ccNoteDelete: (id: number) => call<{ ok: true }>(`/api/cc/notes/${id}`, { method: "DELETE" }),
  // 맡긴 일(U34 — core api/aside.ts, 경로 /api/aside/*)
  taskList: () => call<{ available: boolean; chats: TaskChat[]; scripts: TaskScript[] }>("/api/aside"),
  asideSync: () => call<{ added: number; updated: number; failed: number }>("/api/aside/sync", { method: "POST" }),
  errands: (limit = 60) => call<{ check: number; running: number; errands: TaskChat[] }>(`/api/aside/errands?limit=${limit}`),
  errandSeen: (id: string) => call<{ chat: TaskChat }>(`/api/aside/chats/${encodeURIComponent(id)}/seen`, { method: "POST" }),
  /** 이름 바꾸기 · 고정(O-45) */
  errandEdit: (id: string, patch: { title?: string; pinned?: boolean }) => call<{ chat: TaskChat }>(`/api/aside/chats/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) }),
  automations: () => call<Automations>("/api/automations"),
  automationSettings: (p: { room?: string; coach?: string; on?: Partial<Automations["settings"]["on"]>; mode?: Partial<Automations["settings"]["mode"]> }) =>
    call<Automations>("/api/automations/settings", { method: "PATCH", body: JSON.stringify(p) }),
  automationRetry: (id: string) => call<Automations>(`/api/automations/meetups/${encodeURIComponent(id)}/retry`, { method: "POST" }),
  automationCoach: (id: string, op: "book" | "meetup" | "done") => call<Automations>(`/api/automations/coach/${encodeURIComponent(id)}/${op}`, { method: "POST" }),
  automationSend: (id: string, to: "coach" | "room", text: string) =>
    call<Automations>(`/api/automations/coach/${encodeURIComponent(id)}/send`, { method: "POST", body: JSON.stringify({ to, text }) }),
  automationLogin: (start: boolean) => call<{ state: string; qr?: string; error?: string }>("/api/automations/login", start ? { method: "POST" } : undefined),
  asideRoutines: () => call<{ routines: AsideRoutine[]; failed: string[] }>("/api/aside/routines"),
  taskChat: (id: string) => call<{ chat: TaskChat; messages: TaskMessage[] }>(`/api/aside/chats/${encodeURIComponent(id)}`),
  taskStart: (text: string, account?: string | null, projectId?: string | null) =>
    call<{ chat: TaskChat }>("/api/aside/chats", { method: "POST", body: JSON.stringify({ text, account: account ?? null, projectId: projectId ?? null }) }),
  /** 맡길 말 → OTTO 권함 프로젝트(많은 순 3개) */
  asideProjectSuggest: (text: string) => call<{ picks: AsideProjectPick[] }>("/api/aside/project-suggest", { method: "POST", body: JSON.stringify({ text }) }),
  /** 프로젝트 방 「맡긴 일」 띠 */
  asideProjectChats: (projectId: string) => call<{ chats: TaskChat[] }>(`/api/aside/projects/${encodeURIComponent(projectId)}`),
  /** 「그 밖」(프로젝트 없는 맡긴 일)과 보고판 한 줄 수 */
  asideOthers: () => call<{ chats: TaskChat[]; line: AsideOthersLine }>("/api/aside/others"),
  /** 대화를 다른 프로젝트로(null 은 「그 밖」) */
  taskSetProject: (id: string, projectId: string | null) =>
    call<{ chat: TaskChat }>(`/api/aside/chats/${encodeURIComponent(id)}/project`, { method: "PUT", body: JSON.stringify({ projectId }) }),
  asideProfiles: (fresh = false) => call<AsideProfiles>(`/api/aside/profiles${fresh ? "?fresh=1" : ""}`),
  taskSay: (id: string, text: string) => call<{ chat: TaskChat }>(`/api/aside/chats/${encodeURIComponent(id)}/say`, { method: "POST", body: JSON.stringify({ text }) }),
  taskSteer: (id: string, text: string) => call<{ ok: true }>(`/api/aside/chats/${encodeURIComponent(id)}/steer`, { method: "POST", body: JSON.stringify({ text }) }),
  taskStop: (id: string) => call<{ ok: true }>(`/api/aside/chats/${encodeURIComponent(id)}/stop`, { method: "POST" }),
  taskScript: (id: number) => call<{ script: TaskScript; runs: TaskScriptRun[] }>(`/api/aside/scripts/${id}`),
  taskScriptSave: (b: { name: string; code: string; chatId?: string | null }) => call<{ script: TaskScript }>("/api/aside/scripts", { method: "POST", body: JSON.stringify(b) }),
  taskScriptEdit: (id: number, patch: { name?: string; code?: string }) => call<{ script: TaskScript }>(`/api/aside/scripts/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  taskScriptDelete: (id: number) => call<{ ok: true }>(`/api/aside/scripts/${id}`, { method: "DELETE" }),
  taskScriptRun: (id: number) => call<{ run: TaskScriptRun }>(`/api/aside/scripts/${id}/run`, { method: "POST" }),
  /** 다른 세션 메모를 이 세션으로 옮기기 */
  ccNoteMove: (id: number, host: string, sessionId: string) => call<{ note: CcNote }>(`/api/cc/notes/${id}/move`, { method: "POST", body: JSON.stringify({ host, sessionId }) }),
  ccHide: (host: string, sessionId: string) => call<{ ok: true }>(`/api/cc/sessions/${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}/hide`, { method: "POST" }),
  /** Claude Code 토큰 사용량(2026-10-31) — 옛 core 는 404 */
  ccTokens: (range: TokenRange) => call<TokenSummary>(`/api/cc/tokens?range=${range}`),
  /** 구독 사용량 집계(2026-11-18) — 옛 core 는 404 */
  ccSubUsage: (range: TokenRange) => call<SubUsageSummary>(`/api/cc/sub-usage?range=${range}`),
  /** 새로고침: relay 마다 herdr 상태를 다시 보내게 함(host 를 주면 그 호스트만). 호스트별 결과 */
  ccRefresh: (host?: string) =>
    call<{ ok: boolean; hosts: { host: string; ok: boolean; error?: string }[] }>("/api/cc/refresh", { method: "POST", body: JSON.stringify(host ? { host } : {}) }),
  ccHosts: () => call<CcHost[]>("/api/cc/hosts"),
  today: () => call<Today>("/api/today"),
  /** 프로젝트 진행(모모 탭 계약). 옛 core 는 NotFoundError */
  projects: () => call<{ now: number; projects: Project[] }>("/api/projects"),
  /** 프로젝트에 시키기(12-05): 어느 세션에 보낼지만 묻는다(보내지 않음). sessions = 웹 띠의 세션(host/sessionId). 옛 core 는 NotFoundError */
  projectRoute: (key: string, text: string, sessions: string[]) =>
    call<ProjectRoute>(`/api/projects/${encodeURIComponent(key)}/route`, { method: "POST", body: JSON.stringify({ text, sessions }) }),
  /** 프로젝트에 시키기 감사 로그(보냄·취소·새 세션·실패 — 글은 길이만) */
  projectRouteLog: (key: string, body: { event: "sent" | "cancelled" | "new_session" | "failed"; how?: "auto" | "pick" | "new"; host?: string; sessionId?: string; chars?: number; error?: string }) =>
    call<{ ok: true }>(`/api/projects/${encodeURIComponent(key)}/route/log`, { method: "POST", body: JSON.stringify(body) }),
  /** 안 끝난 할 일 전부. Google 이 안 되면 tasks: null + error */
  tasks: () => call<{ tasks: TaskItem[] | null; error?: string }>("/api/aside"),
  /** 브리핑을 지금 한 번(모모 대화에 보고로) */
  ottoBriefing: () => call<{ ok: true }>("/api/otto/briefing", { method: "POST" }),
  /** 사용자이 모모 입력칸에서 @ 로 고른 세션에 글을 그대로 보냄. 끝난 세션·herdr 밖·relay 끊김은 409(ConflictError) */
  ottoSendToSession: (host: string, sessionId: string, text: string, threadId?: string) =>
    call<{ ok: true; messageId: string }>("/api/otto/send-to-session", { method: "POST", body: JSON.stringify({ host, sessionId, text, ...(threadId ? { threadId } : {}) }) }),
  glance: () => call<Glance>("/api/glance"),
  insightTalks: (q: { from?: string; to?: string; q?: string; before?: string }) => {
    const p = new URLSearchParams(Object.entries(q).filter((e): e is [string, string] => !!e[1]));
    return call<InsightList>(`/api/insights/talks${p.toString() ? `?${p}` : ""}`);
  },
  insightTalk: (id: number) => call<InsightDetail>(`/api/insights/talks/${id}`),
  /** 다시 정리(실패·정리할 것 없음일 때만, 아니면 409) */
  retryTalk: (id: number) => call<{ queued: true }>(`/api/insights/talks/${id}/retry`, { method: "POST" }),
  /** 하루 대화 기록: 대화가 있는 날(새 날부터) · 그날 대화 묶음(core insights.ts days·day — F1-4) */
  talkDays: (limit = 30) => call<TalkDays>(`/api/insights/days?limit=${limit}`),
  talkDay: (date: string) => call<TalkDayData>(`/api/insights/days/${encodeURIComponent(date)}`),
  g2: () => call<G2Status>("/api/g2"),
  g2Approve: (code: string) => call<{ ok: true }>(`/api/g2/pairings/${encodeURIComponent(code)}/approve`, { method: "POST" }),
  g2Settings: (s: { translate?: boolean; screenSec?: number; screenAlways?: boolean; liveNotes?: boolean }) => call<{ ok: true }>("/api/g2/settings", { method: "POST", body: JSON.stringify(s) }),
  g2Places: (day: string) => call<G2PlaceDay>(`/api/g2/places?day=${day}`),
  g2Voices: () => call<G2Voices>("/api/g2/voices"),
  g2HeardVoiceName: (id: number, name: string | null) => call<{ ok: true }>(`/api/g2/voices/heard/${id}`, { method: "PUT", body: JSON.stringify({ name }) }),
  g2VoiceName: (id: string, name: string | null) => call<{ ok: true }>(`/api/g2/voices/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify({ name }) }),
  g2Sounds: (day: string) => call<G2SoundDay>(`/api/g2/sounds?day=${day}`),
  g2Conversations: (day?: string) => call<{ day: string; conversations: ListenConversation[] }>(`/api/g2/conversations${day ? `?day=${day}` : ""}`),
  g2Label: (id: number, label: "keep" | "discard" | null) =>
    call<{ ok: true }>(`/api/g2/conversations/${id}/label`, { method: "POST", body: JSON.stringify({ label }) }),
  g2Conversation: (id: number) => call<{ conversation: ListenConversation; segments: ListenSegment[] }>(`/api/g2/conversations/${id}`),
  g2Revoke: (id: string) => call<{ ok: true }>(`/api/g2/devices/${encodeURIComponent(id)}`, { method: "DELETE" }),
  ccAddHost: (name: string) => call<{ name: string; token: string }>("/api/cc/hosts", { method: "POST", body: JSON.stringify({ name }) }),
  /** 외부 도구(MCP) 토큰(12-07) — 옛 core 는 NotFoundError */
  mcpTokens: () => call<McpTokens>("/api/mcp/tokens"),
  mcpCreateToken: (name: string, write = false) => call<McpToken & { token: string; url: string }>("/api/mcp/tokens", { method: "POST", body: JSON.stringify({ name, write }) }),
  mcpDeleteGrant: (id: string) => call<{ ok: boolean }>(`/api/mcp/grants/${encodeURIComponent(id)}`, { method: "DELETE" }),
  mcpDeleteToken: (id: string) => call<{ ok: boolean }>(`/api/mcp/tokens/${encodeURIComponent(id)}`, { method: "DELETE" }),
  /** 두뇌(O-51 ①) — 옛 core 는 NotFoundError */
  brain: () => call<BrainStatus>("/api/brain"),
  brainUpdate: (patch: Partial<Record<BrainRoleId, BrainSelection>>) =>
    call<{ selection: Record<BrainRoleId, BrainSelection> }>("/api/brain", { method: "PUT", body: JSON.stringify(patch) }),
  brainSetKey: (preset: string, value: string) => call<{ ok: true; keySet: true }>(`/api/brain/keys/${encodeURIComponent(preset)}`, { method: "PUT", body: JSON.stringify({ value }) }),
  brainDeleteKey: (preset: string) => call<{ ok: true; keySet: false }>(`/api/brain/keys/${encodeURIComponent(preset)}`, { method: "DELETE" }),
  ccRevokeHost: (name: string) => call<{ ok: boolean }>(`/api/cc/hosts/${encodeURIComponent(name)}`, { method: "DELETE" }),
  push: () => call<PushState>("/api/push"),
  pushSubscribe: (sub: PushSubscriptionJSON, label: string) =>
    call<{ ok: boolean }>("/api/push/subscribe", { method: "POST", body: JSON.stringify({ ...sub, label }) }),
  pushUnsubscribe: (endpoint: string) => call<{ ok: boolean }>("/api/push/unsubscribe", { method: "POST", body: JSON.stringify({ endpoint }) }),
  pushTest: () => call<{ sent: number; failed: number }>("/api/push/test", { method: "POST" }),
  /** 리듬 칸(U30): 브리핑·정리 시각·조용 시간·하루 권유 상한 */
  rhythm: () => call<RhythmState>("/api/settings/rhythm"),
  saveRhythm: (patch: RhythmPatch) => call<RhythmState>("/api/settings/rhythm", { method: "PUT", body: JSON.stringify(patch) }),
  pushPrefs: (sessionDone: boolean) => call<{ sessionDone: boolean }>("/api/push/prefs", { method: "PUT", body: JSON.stringify({ sessionDone }) }),
};

export type TurnEvent =
  | { type: "user"; message: Message }
  | { type: "delta"; text: string }
  | { type: "tool"; name: string }
  | { type: "done"; content: string }
  | { type: "error"; error: string; content: string };

/** 메시지를 보내고 턴 스트림(SSE)을 읽는다. 연결이 끊기면 예외 — 응답은 서버에서 계속 진행·저장된다. */
/** OTTO 대화 첨부 하나(2026-11-12): 사진·PDF 는 base64, 글 파일은 글 그대로 — core apps/core/src/momo/attachments.ts AttachmentIn 과 같은 모양 */
export type OttoAttachment =
  | { kind: "image"; name: string; mime: "image/jpeg" | "image/png" | "image/gif" | "image/webp"; data: string }
  | { kind: "pdf"; name: string; data: string }
  | { kind: "text"; name: string; text: string };

/** 대화 맥락: 대화 시트를 연 탭·화면(core api/chat.ts ViewBody — 턴 머리 <view>, U04·U18) */
export type ChatContext = { tab: string; screen?: string; target?: { kind: string; id: string; name?: string; date?: string } };

export async function sendMessage(
  threadId: string,
  text: string,
  onEvent: (e: TurnEvent) => void,
  signal?: AbortSignal,
  attachments: OttoAttachment[] = [],
  context?: ChatContext,
) {
  const res = await fetch(`/api/threads/${threadId}/messages`, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/json", accept: "text/event-stream" },
    // 첨부·맥락이 없으면 예전 모양 그대로({ text })
    body: JSON.stringify({ text, ...(attachments.length ? { attachments } : {}), ...(context ? { context } : {}) }),
    ...(signal ? { signal } : {}),
  });
  if (res.type === "opaqueredirect" || res.status === 401) throw new AuthError(tr("common.signInNeeded"));
  if (res.status === 409) throw new BusyError(tr("common.ottoBusy"));
  if (res.status === 400 && attachments.length) {
    const b = (await res.json().catch(() => null)) as { error?: string; message?: string } | null;
    throw new Error(b?.message ?? (b?.error === "attachments_unsupported" ? tr("common.attachUnsupported") : tr("common.attachFailed")));
  }
  if (!res.ok || !res.body) throw new Error(tr("common.sendFailed", { status: res.status }));

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let idx;
    while ((idx = buf.indexOf("\n\n")) >= 0) {
      const block = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      let event = "message";
      let data = "";
      for (const line of block.split("\n")) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) data += line.slice(5).trimStart();
      }
      if (!data) continue;
      const parsed = JSON.parse(data);
      if (event === "user") onEvent({ type: "user", message: parsed });
      else onEvent(parsed as TurnEvent);
    }
  }
}
