// otto-relay ↔ core 프로토콜 (WebSocket, 메시지 하나 = JSON 하나). 양쪽 모두 이 스키마로 검사한다.
//
// 흐름:
//   relay → hello(호스트 토큰) → core 가 확인 → welcome(lastSeq, lang) → relay 가 lastSeq 다음 이벤트부터 재전송(lang: 주인 언어 — O-51 ②-2b)
//   relay → event(seq) …  core → ack(seq)  : 세션 이벤트(hooks)는 relay 가 파일에 쌓았다가 ack 받은 것만 지운다
//   relay → herdr / snapshot              : herdr 상태는 그때그때의 값이라 쌓지 않는다(재연결 때 snapshot 으로 다시 채움)
//   relay → perm.request … core → perm.decision → relay → perm.delivered
//   core → prompt(글·사진·PDF) → relay → prompt.result   (PDF 는 relay 가 hello caps 에 prompt.files 를 알린 때만)
//   core → transcript → relay → transcript.result : 세션 대화 기록(~/.claude/projects/*/<세션>.jsonl)을 relay 가 읽어 준다
//   core → session.folders → relay → session.folders.result : 새 세션을 띄울 수 있는 폴더(Claude Code 가 이미 신뢰한 폴더)
//   relay → usage : 상태줄 JSON 에서 뽑은 세션 컨텍스트 사용률과 계정 사용량(5시간·7일). 그때그때의 값이라 쌓지 않는다.
//   core → session.start → relay → session.start.result : herdr 새 탭에 Claude Code 를 띄운다(이름이 있으면 /rename, 첫 요청이 있으면 보냄)
//   core → session.exit → relay → session.exit.result : 쉬고 있는 세션에 /exit(Claude Code 정상 종료) → 빠져나가면 빈 셸 탭 정리
//   core → status.doc → relay → status.doc.result : 세션 폴더의 CURRENT.md(없으면 HANDOFF.md)를 읽기 전용으로(relay caps status.doc 일 때만)
//   core → refresh → relay → prompt.result        : herdr 상태를 지금 다시 보냄(snapshot) (relay caps refresh 일 때만)
//   core → live → relay → live.result             : 세션 pane 의 Claude Code 화면을 읽어 푼 진행 상태(LiveState, cc-live.ts). 화면 원문은 보내지 않는다(relay caps cc.live 일 때만)
//   core → commands → relay → commands.result     : 세션 폴더 기준 장비의 슬래시 명령·스킬 목록(CmdItem, cc-commands.ts). 이름·설명·인자 안내만 — 본문은 보내지 않는다(relay caps cc.commands 일 때만)
//   core → docs.dir / docs.read → relay → *.result : OTTO 도구 cc_list_files·cc_read_file 의 레포 읽기(git 이 보는 파일만·비밀 이름 뺌, cc-docs.ts). 옛 문서 탭의 docs.list·docs.raw·docs.write 는 O-24 에서 지웠다
//   core → files → relay → files.result : 세션 화면 파일 탭(O-24, files.ts) — list·find·read·raw·edit·resolve(relay caps files.tab 일 때만)
//     + scratch.read·scratch.raw(O-50 — Claude Code 스크래치 폴더 파일 읽기만, relay caps files.scratch 일 때만)
//   session.start 에서 신뢰 질문이 뜨면(relay caps cc.trust) relay 는 탭을 둔 채 session.start.result(ok=false + trust)로 알린다(cc-trust.ts).
//   core → model.set → relay → model.result : 코드 세션 모델을 그 세션만 바꾼다(/model 선택 창에서 고르고 s — cc-model.ts, relay caps cc.model 일 때만, 11-10)
//   core → effort.set → relay → effort.result : 코드 세션 effort 를 그 세션만 바꾼다(/effort 슬라이더에서 고르고 s — cc-effort.ts, relay caps cc.effort 일 때만, 11-12)
//   core → session.restart → relay → session.restart.result : 쉬는 코드 세션을 /exit 로 끝내고 같은 칸에서 `claude --resume <세션>` 으로 새 판으로 다시 띄운다(권한 모드 다시 맞춤 — restart-session.ts, relay caps cc.restart 일 때만, 11-12)
//   relay → cc.install : 호스트에 설치된 Claude Code 판·npm 최신판(시작 때·6시간마다·설치 뒤). core → cc.install.update → relay → cc.install.update.result : 설치 판 올리기(npm -g, 11-12)
//   core → mode.set → relay → mode.result : 코드 세션 권한 모드 바꾸기(Shift+Tab 을 상태 줄이 그 모드가 될 때까지 — cc-mode.ts, relay caps cc.mode 일 때만, 11-10)
//   core → session.trust → relay → session.trust.result : 사용자가 카드로 고른 답(수락이면 수락 키 하나, 거절이면 탭 닫기)
//   다른 회사 코딩 에이전트(O-55 — agents.ts). relay caps 를 늘리지 않는다(옛 core 의 hello caps 상한 20 에 이미 닿음 — NOTES):
//     core 가 welcome caps 에 agents 를 알린 때만 relay 가 agents.report(설치·판·로그인)와 agents.panes(Claude 가 아닌 herdr 칸)를 보낸다.
//     core 는 그 relay 에서 agents.report 를 한 번이라도 받은 때만(CAP_AGENTS — hub 가 붙이는 표지) 아래 명령과 session.start 의 agent 를 보낸다.
//   core → agents.probe → relay → agents.report(cmdId)       : 지금 다시 살핌
//   core → agent.screen → relay → agent.screen.result         : Claude 가 아닌 칸의 보이는 화면(ANSI) — Claude 칸은 거절(기존 길을 쓴다)
//   core → agent.keys / agent.text / agent.close → relay → prompt.result : 허용 목록 키 · 글(herdr agent.prompt) · 칸 닫기
//   ACP 세션(O-58 — acp.ts). core 가 welcome caps 에 acp 를 알린 때만 relay 가 acp.sessions(전부 — 붙을 때마다)·acp.session·acp.items·acp.perm·acp.perm.closed 를 보낸다.
//     core 는 그 연결에서 acp.sessions 를 받은 때만(CAP_ACP — hub 가 붙이는 표지) acp.start·acp.prompt·acp.cancel·acp.set·acp.perm.answer·acp.close·acp.sync 를 보낸다.
//   core → acp.start → relay → acp.start.result : 에이전트를 세션마다 자식 프로세스로 띄워 session/new(이름·첫 요청이 있으면 이어서)
//   core → acp.prompt / acp.cancel / acp.set / acp.perm.answer / acp.close → relay → prompt.result
//   core → acp.sync(sessionId, epoch, rev) : core 가 가진 대화 칸 판 — relay 는 그 뒤에 바뀐 칸만(판이 다르면 처음부터) acp.items 로 보낸다
//   터미널(O-120 — docs/ref/own-terminal.md §3). relay caps term 과 core caps term 이 둘 다 있을 때만.
//     relay → term.sessions(지킴이 세션 전부 — 붙을 때·바뀔 때마다)
//     core → term.attach(viewId, pane) → relay → 이진 프레임(shell-wire.ts encodeRelayTerm)·term.state·term.closed. viewId 하나 = 화면 하나, 한 칸에 여럿이 붙는다
//     core → term.input / term.resize / term.flow / term.detach (답 없음)
//     core → term.open → relay → term.open.result · core → term.close / term.label → relay → prompt.result
//     core → live.watch(pane) → relay → live.push : 화면이 바뀔 때마다 푼 진행 상태를 바로 민다(지킴이 칸만)
//   prompt·interrupt·*.set·session.exit 의 sessionId: 그 칸 앞에서 도는 것이 이 세션일 때만 보낸다(옛 relay 는 버린다)
//
// 섞여 도는 옛/새 버전(2026-10-21 NOTES: zod 는 모르는 필드를 조용히 버리고, 모르는 메시지 종류는 통째로 버린다):
//   relay → tokens(batch, records) → core 가 저장 → tokens.ack(batch) : 세션 기록 토큰 사용량(core caps cc.tokens 일 때만, 2026-10-31)
//   - relay → core 새 기능은 relay 가 hello caps 로 알리고, core 는 그 caps 가 있을 때만 새 명령·새 필드를 보낸다.
//   - core → relay 새 기능(서브 에이전트 hook 이벤트를 받을 수 있음 등)은 core 가 welcome caps 로 알린다. 옛 core 는 caps 가 없다.
//   - 선택 필드(branch 등)는 옛 쪽이 버려도 그 기능만 빠질 뿐이라 caps 없이 보낸다.
//   - repoRoot(F2-4)는 relay 가 hello caps cc.repoRoot 로 알리고, core 는 그 caps 가 없는 relay 의 repoRoot 를 떼고 받는다.
import { z } from "zod";
import { AcpPermSchema, AcpSessionId, AcpSessionInfoSchema, ACP_ITEMS_BATCH } from "./acp.ts";
import { AGENT_ID_PATTERN, AGENT_KEYS, AGENT_KEYS_MAX, AGENT_SCREEN_MAX, AGENT_TEXT_MAX } from "./agents.ts";
import { AGENT_ID_RE, LIVE_SUBAGENTS_MAX, LiveState } from "./cc-live.ts";
import { CMD_DESC_MAX, CMD_HINT_MAX, CMD_NAME_MAX, CMD_NAME_RE, MAX_CMD_ITEMS, type CmdItem } from "./cc-commands.ts";
import { MODEL_FAMILIES } from "./cc-model.ts";
import { EFFORT_LEVELS } from "./cc-effort.ts";
import { PERMISSION_MODES, SETTABLE_MODES } from "./cc-mode.ts";
import type { TokenRecord } from "./cc-tokens.ts";
import { TRUST_COUNT_MAX, TRUST_ID_RE, TRUST_OUTCOMES, TRUST_SETTINGS_FILES, type TrustAsk, type TrustSpot } from "./cc-trust.ts";
import { MEMO_LIST_MAX, MEMO_MAX, MemoItemSchema, MemoName } from "./cc-memo.ts";
import { CLI_MESSAGE_MAX, CliState } from "./cli-signals.ts";
import { KEEPER_PANE_RE } from "./keeper.ts";
import { DOC_PATH_MAX, DOC_READ_MAX, FILE_DIR_MAX, FILE_NAME_MAX, type DirEntry } from "./cc-docs.ts";
import { EDIT_MAX, EDIT_TEXT_MAX, FILES_CHUNK_B64_MAX, FILES_DIR_MAX, FILES_FIND_MAX, FILES_NAME_MAX, FILES_PATH_MAX, FILES_QUERY_MAX, FILES_RAW_MAX, FILES_READ_MAX, RESOLVE_MAX, RESOLVE_PATH_MAX, homePathShape, relPathShape, scratchPathShape, type FileEntry } from "./files.ts";

export const RELAY_PROTOCOL = 1;

/** 세션에 한 번에 보낼 수 있는 글 길이(herdr 로 3만 자 넘게 보내도 문제없음을 실측) */
export const MAX_PROMPT_CHARS = 200_000;
/** 한 번에 보낼 수 있는 사진 수와 한 장의 크기(base64 길이, 약 7.5MB) */
export const MAX_PROMPT_IMAGES = 4;
export const MAX_IMAGE_B64 = 10_000_000;
/** Claude Code 세션 ID(파일 이름에 쓰이니 형식을 엄격히) */
export const SESSION_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** 새 세션 폴더: 절대 경로 */
export const FolderPath = z.string().startsWith("/").max(1000);
export const MAX_FOLDERS = 300;
/** 새 세션을 띄울 폴더(직접 쓴 것): 절대 경로나 ~/… (relay 가 그 호스트의 홈으로 바꾼다) */
export const StartCwd = z.string().regex(/^(\/|~(\/|$))/).max(1000);
/** recent: 최근 세션이 돌던 폴더 */
export const SessionFolder = z.object({ path: FolderPath, recent: z.boolean() });
export type SessionFolder = z.infer<typeof SessionFolder>;

const Pct = z.number().min(0).max(100);
/** 사용량 한 칸: 쓴 비율(%)과 초기화 시각 */
export const LimitWindow = z.object({ percent: Pct, resetsAt: z.iso.datetime().optional() });
export type LimitWindow = z.infer<typeof LimitWindow>;
/** 계정 사용량(Claude 구독의 5시간·7일 한도) */
export const UsageLimits = z.object({ fiveHour: LimitWindow.optional(), sevenDay: LimitWindow.optional() });
export type UsageLimits = z.infer<typeof UsageLimits>;
/** 세션 컨텍스트: 쓴 비율, 지금 토큰 수, 창 크기 */
export const ContextUsage = z.object({ percent: Pct, tokens: z.number().int().nonnegative().optional(), window: z.number().int().positive().optional() });
export type ContextUsage = z.infer<typeof ContextUsage>;

/** 호스트 이름: 웹앱·감사 로그에 보이는 짧은 이름 */
export const HostName = z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/, "호스트 이름은 영문 소문자·숫자·- (32자 이내)");

/** herdr agent_status */
export const HerdrStatus = z.enum(["idle", "working", "blocked", "done", "unknown"]);
export type HerdrStatus = z.infer<typeof HerdrStatus>;

/** herdr 탭 제목 앞의 진행 표시(◐ ✳ 등)를 뗀다 */
export function cleanHerdrTitle(t: string): string {
  return t.replace(/^[^\p{L}\p{N}\s]{1,2}\s+/u, "").trim();
}

/** git 저장소 맨 위 폴더(절대 경로) */
export const RepoRoot = z.string().startsWith("/").max(1000);

/** herdr pane 하나의 상태(필요한 것만). title 은 cleanHerdrTitle 을 거친 값. */
export const HerdrPane = z.object({
  pane: z.string(),
  tabId: z.string().nullable(),
  sessionId: z.string().nullable(),
  status: HerdrStatus,
  cwd: z.string().nullable(),
  title: z.string(),
  /** 세션 이름(Claude Code /rename). relay 가 대화 기록에서 읽어 붙인다. */
  name: z.string().max(200).optional(),
  /** cwd 의 git 브랜치(relay 가 .git/HEAD 에서 읽음). git 저장소가 아니거나 HEAD 가 브랜치가 아니면 없다. */
  branch: z.string().max(200).optional(),
  /**
   * herdr 워크스페이스 이름(workspace.list 의 label, 앞뒤 공백 정리 — 빈 글이면 안 넣음). relay 가 workspace_id 로 묶어 붙인다.
   * 선택 필드라 caps 없이 보낸다(옛 core 는 버리고 폴더 이름을 쓴다). 100자 넘으면 relay 가 자른다.
   */
  workspace: z.string().max(100).optional(),
  /**
   * cwd 의 git 저장소 맨 위 폴더(F2-4, relay 가 .git 을 찾아 위로 올라가며 읽음 — git 명령 없이). worktree(.git 파일)면 본 저장소의 맨 위 폴더.
   * 저장소가 아니면 없다. relay 가 hello caps 에 cc.repoRoot 를 알린 때만 core 가 쓴다(옛 core 는 버린다 — 프로젝트가 cwd 로 묶이던 그대로).
   */
  repoRoot: RepoRoot.optional(),
});
export type HerdrPane = z.infer<typeof HerdrPane>;

/** 에이전트 id 모양(agents.ts AGENT_ID_PATTERN) — 모르는 id 도 받고, 표에 없는 것은 core·웹이 쓰지 않는다 */
export const AgentIdShape = z.string().regex(AGENT_ID_PATTERN);
/**
 * Claude 가 아닌 herdr 에이전트 칸 하나(O-55). HerdrPane 과 따로 둔 까닭: 옛 core 의 Claude 세션 논리(snapshot 에 없으면 끝남 등)에
 * 섞이지 않게 메시지부터 나눴다. agent 는 herdr 의 agent 이름(= kind, 실측 agy).
 */
export const AgentPaneSchema = z.object({
  pane: z.string().min(1).max(100),
  tabId: z.string().max(100).nullable(),
  agent: AgentIdShape,
  status: HerdrStatus,
  cwd: z.string().max(1000).nullable(),
  title: z.string().max(300),
  workspace: z.string().max(100).optional(),
  /** CLI 가 스스로 알린 상태(O-120 §5, cli-signals). 없으면 이 CLI 는 상태를 알려 준 적이 없다 */
  signal: z.object({ state: CliState, at: z.iso.datetime(), message: z.string().max(CLI_MESSAGE_MAX + 1).optional() }).optional(),
});
export type AgentPane = z.infer<typeof AgentPaneSchema>;
/** 한 호스트에서 살핀 에이전트(agents.ts AgentProbe) */
export const AgentProbeSchema = z.object({
  id: AgentIdShape,
  installed: z.boolean(),
  version: z.string().max(40).nullable(),
  login: z.enum(["yes", "no", "unknown"]),
});
/** 한 번에 오가는 에이전트 칸 수 */
export const AGENT_PANES_MAX = 100;

/** relay 가 모으는 hook 이벤트. PermissionRequest 는 별도 메시지(perm.request)로 간다. */
/**
 * SubagentStart·SubagentStop(서브 에이전트 시작·끝)은 core 가 welcome caps 에 hooks.subagent 를 알린 때만 보낸다 — 옛 core 는 이 이름을
 * 몰라 이벤트 메시지를 통째로 버린다. 근거: Claude Code hooks 문서(code.claude.com/docs/en/hooks)와 설치된 2.1.306 의 hook 입력
 * (SubagentStart: agent_id·agent_type, SubagentStop: + agent_transcript_path·last_assistant_message). http hook 을 못 받는 것은
 * SessionStart·Setup 뿐이다(2.1.306 실행 파일).
 */
export const HookName = z.enum(["SessionStart", "SessionEnd", "UserPromptSubmit", "Notification", "Stop", "StopFailure", "SubagentStart", "SubagentStop"]);
export const SUBAGENT_HOOKS: readonly string[] = ["SubagentStart", "SubagentStop"];
export type HookName = z.infer<typeof HookName>;

export const HookEvent = z.object({
  hook: HookName,
  sessionId: z.string(),
  pane: z.string().nullable(),
  cwd: z.string().nullable(),
  /**
   * Claude Code 데몬이 띄운 백그라운드 세션(kind "bg"). 데몬을 띄운 터미널의 칸을 물려받아 싣기 때문에
   * relay 가 칸을 버리고 이 표시를 붙인다 → core 는 전에 잘못 기억한 칸도 지운다(2026-12-17).
   */
  bgSession: z.literal(true).optional(),
  /** UserPromptSubmit 의 요청(앞부분) */
  prompt: z.string().optional(),
  /** Stop 의 last_assistant_message(앞부분) */
  lastMessage: z.string().optional(),
  /** SessionStart 의 source / session_title */
  source: z.string().optional(),
  title: z.string().optional(),
  /** Notification 의 notification_type / message */
  notificationType: z.string().optional(),
  message: z.string().optional(),
  /** StopFailure 의 오류 설명 */
  error: z.string().optional(),
  /**
   * Stop 의 background_tasks(메인 턴은 끝났지만 아직 도는 백그라운드 작업). 문서: "session is done" 과
   * "background work 가 다시 깨울 때까지 쉬는 중"을 가르는 값. 종류·상태·설명만.
   */
  background: z
    .array(z.object({ type: z.string().max(40), status: z.string().max(40), description: z.string().max(300).optional() }))
    .max(50)
    .optional(),
  /** 세션 이름(/rename). hook 본문에는 없고 relay 가 대화 기록에서 읽어 붙인다. */
  name: z.string().max(200).optional(),
  /** cwd 의 git 브랜치(relay 가 읽어 붙임). 옛 core 는 버린다. */
  branch: z.string().max(200).optional(),
  /** cwd 의 git 저장소 맨 위 폴더(HerdrPane.repoRoot 와 같은 뜻 — relay caps cc.repoRoot 일 때만 core 가 쓴다) */
  repoRoot: RepoRoot.optional(),
  /** SubagentStart·SubagentStop: 서브 에이전트 ID·종류(agent_type), 설명(relay 가 subagents/agent-<id>.meta.json 에서 읽음) */
  agentId: z.string().max(100).optional(),
  agentType: z.string().max(100).optional(),
  agentDescription: z.string().max(300).optional(),
});
export type HookEvent = z.infer<typeof HookEvent>;

/** Claude 가 묻는 선택지 질문(AskUserQuestion 도구 입력의 questions 한 칸) */
export const AskQuestion = z.object({
  question: z.string().max(20_000),
  header: z.string().max(500).default(""),
  options: z.array(z.object({ label: z.string().max(2000), description: z.string().max(20_000).default("") })).max(10),
  multiSelect: z.boolean().default(false),
});
export type AskQuestion = z.infer<typeof AskQuestion>;
/** 질문 답: 질문 글 → 고른 보기 label(여럿이면 ", " 로 이음) 또는 직접 쓴 글 */
export const AskAnswers = z.record(z.string().max(20_000), z.string().min(1).max(20_000));
export type AskAnswers = z.infer<typeof AskAnswers>;

export const PermRequest = z.object({
  t: z.literal("perm.request"),
  reqId: z.string().min(8).max(64),
  at: z.iso.datetime(),
  sessionId: z.string(),
  pane: z.string().nullable(),
  cwd: z.string().nullable(),
  permissionMode: z.string().nullable(),
  toolName: z.string(),
  toolInput: z.record(z.string(), z.unknown()),
  /** AskUserQuestion 이면 질문 전체(toolInput 은 카드용으로 잘릴 수 있어 따로) */
  questions: z.array(AskQuestion).max(10).optional(),
  /** relay 가 이 시각까지 결정을 기다린다(hook 시간 초과 직전) */
  deadline: z.iso.datetime(),
});
export type PermRequest = z.infer<typeof PermRequest>;

/** 세션에 보낼 사진(웹앱이 줄여서 보낸 것). data 는 base64. */
export const PromptImage = z.object({
  mime: z.enum(["image/jpeg", "image/png", "image/gif", "image/webp"], { error: "사진은 JPEG·PNG·GIF·WebP 만 보낼 수 있습니다" }),
  data: z.string().min(1, "빈 사진입니다").max(MAX_IMAGE_B64, "사진 한 장은 약 7.5MB 까지 보낼 수 있습니다"),
});
export type PromptImage = z.infer<typeof PromptImage>;

/**
 * 세션에 보낼 PDF(사용자의 설계서 등). 사진과 달리 붙여넣지 않고, relay 가 파일로 저장한 뒤 보낼 글 끝에
 * `첨부 파일(PDF): <절대 경로>` 줄을 붙인다 — Claude Code 가 Read 로 읽는다.
 * 한도: 한 번에 3개, 하나 25MB, 합계 30MB(모두 디코드한 바이트 기준). 사진 한도(4장)와 따로 센다.
 */
export const MAX_PROMPT_FILES = 3;
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_FILES_TOTAL_BYTES = 30 * 1024 * 1024;
/** 25MB 를 base64 로 쓴 길이 */
export const MAX_FILE_B64 = Math.ceil(MAX_FILE_BYTES / 3) * 4;
export const MAX_FILE_NAME = 255;
/** relay 가 이 능력을 hello 로 알려야 core 가 PDF 를 보낸다(옛 relay 는 모르는 files 필드를 조용히 버리므로) */
export const CAP_PROMPT_FILES = "prompt.files";
/**
 * PDF 말고 아무 파일이나 받는 relay(2026-10-21 S2a). PDF 만 아는 relay(prompt.files)는 mime 이 application/pdf 가 아니면
 * prompt 메시지를 통째로 버리므로(응답 없음), core 는 PDF 아닌 파일을 이 caps 가 있을 때만 보낸다.
 */
export const CAP_PROMPT_ANY_FILE = "prompt.anyfile";
/** 상태 문서(CURRENT.md·HANDOFF.md) 읽기 명령을 아는 relay */
export const CAP_STATUS_DOC = "status.doc";
/** herdr 상태 다시 보내기(refresh) 명령을 아는 relay */
export const CAP_REFRESH = "refresh";
/** Claude Code 화면 진행 상태 읽기(live) 명령을 아는 relay(2026-10-26 1차 A+C) */
export const CAP_LIVE = "cc.live";
/** 슬래시 명령·스킬 목록(commands) 명령을 아는 relay(2026-10-26 2차 B) */
export const CAP_COMMANDS = "cc.commands";
/** 세션 레포 문서 목록·읽기·원본(docs.list·docs.read·docs.raw) 명령을 아는 relay(2026-10-26 3차 D) */
export const CAP_DOCS = "docs";
/**
 * 파일 탭(2026-10-28): 폴더 목록(docs.dir)을 알고, docs.read·docs.raw 를 문서 범위 밖(레포 안 아무 파일 — cc-docs.ts filePathShape)에도 주는 relay.
 * core 는 이 caps 가 없는 relay 에 docs.dir·문서 범위 밖 경로를 보내지 않는다.
 */
export const CAP_FILES = "files";
/**
 * 신뢰 질문을 카드로 넘기는 relay(2026-10-26 신뢰카드): 새 세션 전에 미리 신뢰를 확인해 거절하지 않고, 신뢰 질문이 뜨면 탭을 둔 채
 * session.start.result 에 trust 를 실어 보낸다. core 는 이 caps 가 있을 때만 session.trust 를 보낸다.
 */
export const CAP_TRUST = "cc.trust";
/**
 * 파일 탭(O-24, 2026-12-10 — Teo 파일 탭 방식): files 명령(list·find·read·raw·edit·resolve)을 아는 relay. 명세의 files·files-walk·files-download·files-edit·files-resolve
 * 다섯 기능을 한 relay 판이 함께 알므로 caps 하나로 알린다(옛 core 의 hello caps 상한 20 안 — relay.test). core 는 이 caps 가 없으면 보내지 않고 409 「relay 를 업데이트해야 합니다」.
 * 옛 글 파일 저장(files.write · docs.write)은 지웠다.
 */
export const CAP_FILES_TAB = "files.tab";
/**
 * 스크래치 파일 읽기(O-50, 2026-12-14): files 명령의 scratch.read·scratch.raw(Claude Code 스크래치 폴더 /tmp/claude-<uid>/ 의 파일, 읽기만)를 아는 relay.
 * core 는 이 caps 가 없으면 보내지 않는다(옛 relay 는 모르는 op 가 든 files 명령을 통째로 버려 기다리다 끝난다) — 웹은 「못 열어요」 줄.
 * 이것으로 RELAY_CAPS 가 옛 core 의 hello caps 상한 20 에 닿았다. core 는 O-55 부터 40 까지 받는다 — 21번째부터는 core 를 먼저 올린다.
 */
export const CAP_FILES_SCRATCH = "files.scratch";
/** 홈 폴더 둘러보기(O-97, 2026-12-23): files 명령의 home.list·home.read·home.raw(`~/…` — 읽기만)를 아는 relay. 없으면 보내지 않고 409 old_relay */
export const CAP_FILES_HOME = "files.home";
/**
 * 폴더 둘러보기·만들기(dirs → dirs.result, 2026-12-17 새 프로젝트 시트): 홈 아래 폴더만 — 숨긴 폴더 빼고, 만들기는 한 칸 이름만.
 * core 는 이 caps 가 있을 때만 dirs 를 보낸다(옛 core 의 hello caps 상한 20 을 넘긴다 — core 를 먼저 올린다).
 */
export const CAP_DIRS = "dirs.browse";
/** 폴더 이름 하나(만들기): 숨김·경로 문자 없이 */
export const DirName = z.string().min(1).max(100).regex(/^[^/\\\0.][^/\\\0]*$/);
export const DIRS_MAX = 500;
/**
 * 프로젝트 대표 이미지 찾기(docs.icon → docs.icon.result, 2026-12-03 리디자인 7 — 규칙은 cc-icon.ts)를 아는 relay.
 * core 는 이 caps 가 있을 때만 docs.icon 을 보낸다(없으면 웹은 이미지 없이 그린다).
 */
export const CAP_ICON = "files.icon";
/** 세션 메모 파일(memo → memo.result, 2026-11-26 cc-memo.ts)을 아는 relay. core 는 이 caps 가 있을 때만 memo 를 보낸다 */
export const CAP_MEMO = "cc.memo";
/** 코드 세션 모델 바꾸기(model.set → model.result)를 아는 relay(2026-11-10, cc-model.ts). core 는 이 caps 가 있을 때만 model.set 을 보낸다 */
export const CAP_MODEL = "cc.model";
/** 모델을 판 이름(「Fable 5.2」) 그대로 고르고 선택 창의 모든 판 줄(rows)을 돌려주는 relay(2026-11-12 — 종류만 보면 Fable 5.1 에서 Fable 5.2 로 못 감). core 는 이 caps 가 있을 때만 label 을 보낸다 */
export const CAP_MODEL_LABEL = "cc.model.label";
/** 코드 세션 effort 바꾸기(effort.set → effort.result)를 아는 relay(2026-11-12, cc-effort.ts). core 는 이 caps 가 있을 때만 effort.set 을 보낸다 */
export const CAP_EFFORT = "cc.effort";
/** 세션 업데이트(session.restart)·설치 판 올리기(cc.install.update)·cc.install 보고를 아는 relay(2026-11-12, cc-version.ts). core 는 이 caps 가 있을 때만 보낸다 */
export const CAP_RESTART = "cc.restart";
/** 코드 세션 권한 모드 바꾸기(mode.set → mode.result)를 아는 relay(2026-11-10, cc-mode.ts). core 는 이 caps 가 있을 때만 mode.set 을 보낸다 */
export const CAP_MODE = "cc.mode";
/**
 * 세션 소식(herdr pane·hook 이벤트)에 repoRoot(git 저장소 맨 위 폴더)를 싣는 relay(F2-4). core 는 이 caps 를 알린 relay 의 repoRoot 만 쓰고
 * (아니면 칸을 떼고 받는다), 프로젝트를 cwd 대신 그 폴더로 묶는다 — 아래 폴더 세션이 먼저 보여도 프로젝트가 갈리지 않게.
 */
export const CAP_REPO_ROOT = "cc.repoRoot";
/**
 * 셸 출력을 이진 프레임(shell-wire.ts encodeRelayShell)으로 보내고 shell.flow(PAUSE·RESUME)를 아는 relay(2026-12-10 ttyd 식 터미널).
 * relay 는 core 도 CORE_CAP_SHELL_BIN 을 알린 때만 이진으로 보내고, core 는 relay 가 이 caps 를 알린 때만 shell.flow 를 보낸다.
 */
export const CAP_SHELL_BIN = "shell.bin";
/** core 가 welcome 으로 알리는 것: 이진 셸 출력 프레임을 받을 수 있음 */
export const CORE_CAP_SHELL_BIN = "shell.bin";
/** core 가 welcome 으로 알리는 것: SubagentStart·SubagentStop 이벤트를 받을 수 있음 */
export const CORE_CAP_SUBAGENT_HOOKS = "hooks.subagent";
/**
 * core 가 welcome 으로 알리는 것: relay 가 세션 기록의 토큰 사용량(tokens)을 보내도 됨(2026-10-31 토큰 추적).
 * 옛 core 는 tokens 메시지를 모르므로 relay 는 이 caps 가 있을 때만 보낸다. core 는 받으면 tokens.ack(batch)로 답하고, relay 는 그때 읽은 위치를 저장한다.
 */
export const CORE_CAP_TOKENS = "cc.tokens";
/** 다른 회사 에이전트(O-55)를 아는 core — relay 는 이 caps 가 있을 때만 agents.report·agents.panes 를 보낸다 */
export const CORE_CAP_AGENTS = "agents";
/** ACP 세션(O-58)을 아는 core — relay 는 이 caps 가 있을 때만 acp.* 를 보낸다 */
export const CORE_CAP_ACP = "acp";
/** relay 가 acp.sessions 를 보낸 뒤 hub 가 그 연결에 붙이는 표지(hello caps 에는 없다 — CAP_AGENTS 와 같은 까닭). core 는 이때만 acp.* 명령을 보낸다 */
export const CAP_ACP = "acp";
/**
 * relay 가 agents.report 를 보낸 뒤 hub 가 그 연결에 붙이는 표지(hello caps 에는 없다 — 옛 core 의 상한 20 때문). core 는 이 표지가 있을 때만
 * agents.probe·agent.*·session.start 의 agent 를 보낸다(옛 relay 는 모르는 메시지를 버리고, agent 칸은 버린 채 Claude 를 띄운다).
 */
export const CAP_AGENTS = "agents";
/** 토큰 기록 한 묶음 상한 */
export const TOKENS_BATCH_MAX = 2000;
/** 토큰 기록 한 줄(cc-tokens.ts TokenRecord) 검사 */
const tok = z.number().int().nonnegative().max(1e9);
export const TokenRecordSchema = z.object({
  id: z.string().min(1).max(120),
  sessionId: z.string().min(1).max(120),
  project: z.string().min(1).max(100),
  model: z.string().min(1).max(60),
  at: z.iso.datetime(),
  input: tok,
  cacheWrite: tok,
  cacheRead: tok,
  output: tok,
  sub: z.boolean(),
});
/** 슬래시 명령 목록 한 줄(cc-commands.ts CmdItem) 검사 — 설명 300자·인자 안내 100자, 이름은 "/a:b" 꼴, 모르는 출처·종류는 받지 않는다 */
export const CmdItemSchema = z.object({
  name: z.string().max(CMD_NAME_MAX).regex(CMD_NAME_RE),
  description: z.string().min(1).max(CMD_DESC_MAX).nullable(),
  argumentHint: z.string().min(1).max(CMD_HINT_MAX).nullable(),
  source: z.enum(["builtin", "user", "project"]),
  kind: z.enum(["command", "skill"]),
});
export const CmdItems = z.array(CmdItemSchema).max(MAX_CMD_ITEMS);
// 스키마와 계약 타입이 어긋나면 타입 검사에서 걸린다
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const cmdItemSame: Same<z.infer<typeof CmdItemSchema>, CmdItem> = true;
void cmdItemSame;
/** 문서 경로(레포 뿌리 기준 상대 경로 — 모양 검사는 cc-docs.ts docPathShape, 여기선 길이만) */
export const DocPath = z.string().min(1).max(DOC_PATH_MAX);
/** 파일 내용 sha256(hex 64자) */
export const Sha256 = z.string().regex(/^[0-9a-f]{64}$/);
/** 폴더 목록 한 줄(cc-docs.ts DirEntry) 검사 */
export const DirEntrySchema = z.object({
  name: z.string().min(1).max(FILE_NAME_MAX),
  dir: z.boolean(),
  size: z.number().int().nonnegative(),
  mtime: z.string().max(40),
});
const dirEntrySame: Same<z.infer<typeof DirEntrySchema>, DirEntry> = true;
void dirEntrySame;

// ── 파일 탭(O-24, files.ts) ──
/** 레포 상대 경로(모양 검사 — 장비 답도 같은 규칙으로 다시 본다) */
const FileRel = z.string().min(1).max(FILES_PATH_MAX).refine((p) => relPathShape(p).ok);
/** 스크래치 파일 절대 경로(O-50 — 모양만, uid·실제 경로는 relay 가 본다) */
const ScratchAbs = z.string().min(1).max(FILES_PATH_MAX).refine((p) => scratchPathShape(p).ok);
/** 홈 아래 경로(O-97 — 모양·막는 이름. 실제 경로는 relay 가 본다) */
const HomePath = z.string().min(1).max(FILES_PATH_MAX).refine((p) => homePathShape(p).ok);
const Iso = z.string().max(40);
const B64 = z.string().max(FILES_CHUNK_B64_MAX).regex(/^[A-Za-z0-9+/]*={0,2}$/);
/** core → relay 파일 명령 하나. fresh: 색인 캐시를 비우고 다시 훑기. auto: 사람이 직접 누른 것이 아닌 자동 흐름(열쇠 보기 — 비밀 이름 막기 + git 이 보는 파일만) */
export const FilesOp = z.discriminatedUnion("op", [
  z.object({ op: z.literal("list"), dir: z.string().max(FILES_PATH_MAX), fresh: z.boolean().optional() }),
  z.object({ op: z.literal("find"), q: z.string().min(1).max(FILES_QUERY_MAX), fresh: z.boolean().optional() }),
  z.object({ op: z.literal("read"), path: FileRel }),
  z.object({ op: z.literal("raw"), path: FileRel, offset: z.number().int().nonnegative().max(FILES_RAW_MAX), auto: z.boolean().optional() }),
  /** HTML 글자 편집: 소스 범위 편집(core 가 글 조각 표로 바꾼 것). relay 가 같은 함수(html-text.ts)로 다시 검사한다 */
  z.object({
    op: z.literal("edit"),
    path: FileRel,
    baseSha256: Sha256,
    edits: z.array(z.object({ start: z.number().int().nonnegative(), end: z.number().int().nonnegative(), text: z.string().max(EDIT_TEXT_MAX * 8) })).min(1).max(EDIT_MAX),
  }),
  /** 스크래치 파일 글 읽기·원본(O-50, relay caps files.scratch 일 때만). 답 모양은 read·raw 와 같다 */
  z.object({ op: z.literal("scratch.read"), path: ScratchAbs }),
  z.object({ op: z.literal("scratch.raw"), path: ScratchAbs, offset: z.number().int().nonnegative().max(FILES_RAW_MAX) }),
  /** 홈 폴더(O-97, relay caps files.home 일 때만). 답 모양은 list·read·raw 와 같다(경로는 `~/…`) */
  z.object({ op: z.literal("home.list"), dir: HomePath }),
  z.object({ op: z.literal("home.read"), path: HomePath }),
  z.object({ op: z.literal("home.raw"), path: HomePath, offset: z.number().int().nonnegative().max(FILES_RAW_MAX) }),
  /** 대화 글 경로 후보 → 레포 파일(자동 흐름 규칙) */
  z.object({ op: z.literal("resolve"), paths: z.array(z.string().min(1).max(RESOLVE_PATH_MAX)).max(RESOLVE_MAX) }),
]);
export type FilesOp = z.infer<typeof FilesOp>;
export const FileEntrySchema = z.object({
  name: z.string().min(1).max(FILES_NAME_MAX),
  path: FileRel,
  type: z.enum(["dir", "file"]),
  size: z.number().int().nonnegative().optional(),
  mtime: Iso.optional(),
  kind: z.enum(["text", "pdf", "image", "binary"]).optional(),
  locked: z.literal(true).optional(),
  skipped: z.literal(true).optional(),
  nested: z.literal(true).optional(),
});
const Denied = z.object({ status: z.literal("denied"), reason: z.string().max(500) });
const Missing = z.object({ status: z.literal("missing") });
const TooLarge = z.object({ status: z.literal("too-large"), size: z.number().int().nonnegative() });
const ListResult = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ok"),
    list: z.object({
      root: FolderPath,
      git: z.boolean(),
      dir: z.string().max(FILES_PATH_MAX),
      entries: z.array(FileEntrySchema).max(FILES_DIR_MAX),
      truncated: z.boolean(),
      walk: z.literal(true).optional(),
      partial: z.literal(true).optional(),
    }),
  }),
  Missing,
  Denied,
]);
/** op 마다 files.result 의 r 모양 */
export const FilesResultOf = {
  list: ListResult,
  "home.list": ListResult,
  find: z.discriminatedUnion("status", [
    z.object({ status: z.literal("ok"), root: FolderPath, matches: z.array(FileEntrySchema).max(FILES_FIND_MAX), truncated: z.boolean(), partial: z.literal(true).optional() }),
    Denied,
  ]),
  read: z.discriminatedUnion("status", [
    z.object({ status: z.literal("ok"), text: z.string().max(FILES_READ_MAX), size: z.number().int().nonnegative(), mtime: Iso, truncated: z.boolean(), kind: z.enum(["text", "pdf", "image", "binary"]) }),
    Missing,
    Denied,
  ]),
  raw: z.discriminatedUnion("status", [
    z.object({ status: z.literal("ok"), chunk: B64, size: z.number().int().nonnegative(), mtime: Iso, done: z.boolean() }),
    Missing,
    Denied,
    TooLarge,
  ]),
  edit: z.discriminatedUnion("status", [
    z.object({ status: z.literal("ok"), sha256: Sha256, size: z.number().int().nonnegative(), before: z.number().int().nonnegative() }),
    z.object({ status: z.literal("changed"), sha256: Sha256 }),
    Missing,
    Denied,
    TooLarge,
  ]),
  "scratch.read": z.discriminatedUnion("status", [
    z.object({ status: z.literal("ok"), text: z.string().max(FILES_READ_MAX), size: z.number().int().nonnegative(), mtime: Iso, truncated: z.boolean(), kind: z.enum(["text", "pdf", "image", "binary"]) }),
    Missing,
    Denied,
  ]),
  "home.read": z.discriminatedUnion("status", [
    z.object({ status: z.literal("ok"), text: z.string().max(FILES_READ_MAX), size: z.number().int().nonnegative(), mtime: Iso, truncated: z.boolean(), kind: z.enum(["text", "pdf", "image", "binary"]) }),
    Missing,
    Denied,
  ]),
  "scratch.raw": z.discriminatedUnion("status", [
    z.object({ status: z.literal("ok"), chunk: B64, size: z.number().int().nonnegative(), mtime: Iso, done: z.boolean() }),
    Missing,
    Denied,
    TooLarge,
  ]),
  "home.raw": z.discriminatedUnion("status", [
    z.object({ status: z.literal("ok"), chunk: B64, size: z.number().int().nonnegative(), mtime: Iso, done: z.boolean() }),
    Missing,
    Denied,
    TooLarge,
  ]),
  resolve: z.object({ status: z.literal("ok"), files: z.array(z.object({ input: z.string().max(RESOLVE_PATH_MAX), path: FileRel })).max(RESOLVE_MAX) }),
} as const;
export type FilesResult<K extends keyof typeof FilesResultOf> = z.infer<(typeof FilesResultOf)[K]>;
/** 신뢰 질문 대기 ID */
export const TrustId = z.string().regex(TRUST_ID_RE);
/** 살펴본 것 한 곳(cc-trust.ts TrustSpot) 검사 — 본문 칸은 없다 */
export const TrustSpotSchema = z.object({
  dir: z.string().startsWith("/").max(1000),
  settings: z.array(z.object({ name: z.enum(TRUST_SETTINGS_FILES), bytes: z.number().int().nonnegative() })).max(2),
  hooks: z.array(z.enum(TRUST_SETTINGS_FILES)).max(2),
  mcpServers: z.number().int().nonnegative().max(TRUST_COUNT_MAX).nullable(),
  unreadable: z.array(z.string().max(100)).max(5),
  commands: z.number().int().nonnegative().max(TRUST_COUNT_MAX),
  agents: z.number().int().nonnegative().max(TRUST_COUNT_MAX),
  skills: z.number().int().nonnegative().max(TRUST_COUNT_MAX),
  claudeMd: z.number().int().nonnegative().nullable(),
});
/** 신뢰 질문 대기(cc-trust.ts TrustAsk) 검사 */
export const TrustAskSchema = z.object({
  id: TrustId,
  cwd: z.string().startsWith("/").max(1000),
  pane: z.string().min(1).max(100),
  expiresAt: z.iso.datetime(),
  spots: z.array(TrustSpotSchema).min(1).max(2),
});
const TrustOutcomeSchema = z.enum(TRUST_OUTCOMES);
const tokenRecordSame: Same<z.infer<typeof TokenRecordSchema>, TokenRecord> = true;
void tokenRecordSame;
const trustSpotSame: Same<z.infer<typeof TrustSpotSchema>, TrustSpot> = true;
const trustAskSame: Same<z.infer<typeof TrustAskSchema>, TrustAsk> = true;
void trustSpotSame;
void trustAskSame;
/** 지킴이 터미널(term.*)과 진행 상태 밀어 주기(live.watch)를 아는 relay(O-120). core 는 이 caps 가 있을 때만 보낸다 */
export const CAP_TERM = "term";
/** term.sessions·이진 터미널 프레임·live.push 를 아는 core(O-120) — relay 는 이 caps 가 있을 때만 보낸다 */
export const CORE_CAP_TERM = "term";
/** 이 relay 가 hello 로 알리는 기능 전부 */
export const RELAY_CAPS: string[] = [CAP_PROMPT_FILES, CAP_PROMPT_ANY_FILE, CAP_STATUS_DOC, CAP_REFRESH, CAP_LIVE, CAP_COMMANDS, CAP_DOCS, CAP_FILES, CAP_FILES_TAB, CAP_TRUST, CAP_MODEL, CAP_MODE, CAP_EFFORT, CAP_RESTART, CAP_MODEL_LABEL, CAP_MEMO, CAP_ICON, CAP_REPO_ROOT, CAP_SHELL_BIN, CAP_FILES_SCRATCH, CAP_DIRS, CAP_FILES_HOME, CAP_TERM];
/** 이 core 가 welcome 으로 알리는 기능 전부 */
/** 세션 상태 파일(O-119 sessions.live)을 아는 core — relay 는 이 caps 가 있을 때만 보낸다 */
export const CORE_CAP_LIVE_STATE = "cc.live_state";
export const CORE_CAPS: string[] = [CORE_CAP_SUBAGENT_HOOKS, CORE_CAP_TOKENS, CORE_CAP_SHELL_BIN, CORE_CAP_AGENTS, CORE_CAP_ACP, CORE_CAP_LIVE_STATE, CORE_CAP_TERM];

/** Claude Code 가 ~/.claude/sessions/<pid>.json 에 적는 상태. shell: 차례는 끝났고 백그라운드 셸만 돈다 */
export const LiveSessionStatus = z.enum(["busy", "waiting", "idle", "shell"]);
/** 살아 있는 세션 하나의 상태(O-119). since: 그 상태가 된 때 */
export const LiveSession = z.object({ sessionId: z.string().min(1).max(100), status: LiveSessionStatus, since: z.iso.datetime(), waitingFor: z.string().max(100).optional() });
export type LiveSession = z.infer<typeof LiveSession>;
export const PDF_MIME = "application/pdf";

/** base64 글이 디코드되면 몇 바이트인지(끝의 = 를 뺀다) */
export function b64Bytes(data: string): number {
  const pad = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((data.length * 3) / 4) - pad);
}

/** base64 내용이 PDF 머리(`%PDF-`)로 시작하는지 */
export function isPdfData(data: string): boolean {
  try {
    return atob(data.slice(0, 8)).startsWith("%PDF-");
  } catch {
    return false;
  }
}

/** 첨부 파일 하나. mime 은 브라우저가 준 형식 이름 그대로(브라우저가 형식을 모르면 빈 글 ""). */
export const PromptFile = z.object({
  mime: z
    .string()
    .max(200)
    .regex(/^$|^[\w.+-]+\/[\w.+-]+(;.*)?$/, "파일 형식 이름이 맞지 않습니다"),
  name: z.string().min(1, "파일 이름이 없습니다").max(MAX_FILE_NAME, "파일 이름이 너무 깁니다"),
  data: z
    .string()
    .min(1, "빈 파일입니다")
    .max(MAX_FILE_B64, "파일 하나는 25MB 까지 보낼 수 있습니다")
    .refine((d) => b64Bytes(d) <= MAX_FILE_BYTES, "파일 하나는 25MB 까지 보낼 수 있습니다"),
});
export type PromptFile = z.infer<typeof PromptFile>;

/** PDF 로 보는 파일: 형식 이름이 application/pdf 이거나 이름이 .pdf 로 끝남 — 내용이 %PDF- 로 시작해야 한다 */
export function isPdfFile(f: Pick<PromptFile, "mime" | "name">): boolean {
  return f.mime.split(";")[0]!.trim().toLowerCase() === PDF_MIME || /\.pdf$/i.test(f.name.trim());
}

/** 첨부 묶음: 개수·합계 한도 */
export const PromptFiles = z
  .array(PromptFile)
  .max(MAX_PROMPT_FILES, `파일은 한 번에 ${MAX_PROMPT_FILES}개까지 보낼 수 있습니다`)
  .refine((fs) => fs.reduce((n, f) => n + b64Bytes(f.data), 0) <= MAX_FILES_TOTAL_BYTES, "파일은 합쳐서 30MB 까지 보낼 수 있습니다");

/** 상태 문서(설계서의 HANDOFF 패널): 세션 폴더의 CURRENT.md, 없으면 HANDOFF.md. 200KB 까지(넘으면 앞부분과 truncated) */
export const STATUS_DOC_NAMES = ["CURRENT.md", "HANDOFF.md"] as const;
export const MAX_STATUS_DOC_BYTES = 200 * 1024;
export const StatusDoc = z.object({
  path: z.string().max(2000),
  text: z.string().max(MAX_STATUS_DOC_BYTES),
  mtime: z.iso.datetime(),
  truncated: z.boolean().optional(),
});
export type StatusDoc = z.infer<typeof StatusDoc>;

/**
 * 대화 기록 한 칸. relay 가 기록 파일 한 줄을 0~여러 칸으로 바꾼다.
 * 도구 결과(result)는 도구 사용(tool)과 다른 줄에 있어서 따로 오고, 웹앱이 toolUseId 로 짝짓는다.
 */
export const TranscriptItem = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("user"),
    id: z.string(),
    at: z.string(),
    text: z.string(),
    /** data 가 없으면 응답 크기 때문에 뺀 것(자리만 표시) */
    images: z.array(z.object({ mime: z.string(), data: z.string().optional() })),
  }),
  z.object({ kind: z.literal("assistant"), id: z.string(), at: z.string(), text: z.string() }),
  z.object({ kind: z.literal("tool"), id: z.string(), at: z.string(), toolUseId: z.string(), name: z.string(), summary: z.string(), input: z.string() }),
  z.object({
    kind: z.literal("result"),
    id: z.string(),
    at: z.string(),
    toolUseId: z.string(),
    text: z.string(),
    isError: z.boolean(),
    truncated: z.number().int().optional(),
    /** AskUserQuestion 의 답(질문 글 → 고른 것). 기록 줄의 toolUseResult.answers 에서 */
    answers: z.record(z.string(), z.string()).optional(),
  }),
  /** 중단·대화 요약(compact) 같은 표시 */
  z.object({ kind: z.literal("notice"), id: z.string(), at: z.string(), text: z.string() }),
  /** 생각(ACP agent_thought_chunk — O-58). Claude 기록은 생각을 남기지 않아 relay 의 Claude 기록 읽기는 이 칸을 만들지 않는다 */
  z.object({ kind: z.literal("thought"), id: z.string(), at: z.string(), text: z.string() }),
]);
export type TranscriptItem = z.infer<typeof TranscriptItem>;

/** ACP 대화 칸 하나(O-58): ord 기록 안 차례(0 부터) · rev 그 칸이 마지막으로 바뀐 번호(같은 id 로 다시 오면 바꿔 끼운다) */
export const AcpItemSchema = z.object({ ord: z.number().int().nonnegative(), rev: z.number().int().positive(), item: TranscriptItem });
export type AcpItem = z.infer<typeof AcpItemSchema>;

export const TranscriptPage = z.object({
  items: z.array(TranscriptItem),
  /** 이 쪽 첫 줄의 파일 위치(바이트). 이전 쪽은 before=start 로 */
  start: z.number().int().nonnegative(),
  /** 마지막으로 읽은 완전한 줄 다음 위치. 새로 붙은 것은 after=end 로 */
  end: z.number().int().nonnegative(),
});
export type TranscriptPage = z.infer<typeof TranscriptPage>;

/** 한 번에 보내는 셸 키 입력(붙여넣기 포함) 한도 */
export const MAX_SHELL_INPUT = 64 * 1024;

/** OTTO 전용 셸 하나를 가리키는 ID(core 가 만든다) */
export const ShellId = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);
/** 셸 출력 한 덩어리 한도(다시 붙을 때 보내는 지난 출력 포함) */
export const MAX_SHELL_OUTPUT = 1024 * 1024;
const ShellSize = { cols: z.number().int().min(10).max(500), rows: z.number().int().min(4).max(200) };
export const ShellInfo = z.object({ shellId: ShellId, startedAt: z.iso.datetime(), attached: z.boolean(), ...ShellSize });
export type ShellInfo = z.infer<typeof ShellInfo>;

// ── 터미널(O-120) ──
/** 지킴이 칸 이름 */
export const TermPane = z.string().regex(KEEPER_PANE_RE);
/** 화면 하나의 ID(core 가 만든다) */
export const TermViewId = ShellId;
export const TERMS_MAX = 200;
export const TERM_COMMAND_MAX = 4000;
/** 새 터미널에 칠 한 줄(제어 문자 없이) */
// eslint-disable-next-line no-control-regex
export const TermCommand = z.string().trim().min(1).max(TERM_COMMAND_MAX).regex(/^[^\u0000-\u001f\u007f]+$/);
export const TermLabel = z.string().trim().min(1).max(100).regex(/^[^\r\n]+$/);
/** 어느 기기의 터미널로 연 것인지(machines/term.ts 가 정한다). 기기 id · self · tailnet:<이름> */
export const TermMachine = z.string().regex(/^[A-Za-z0-9_.:-]{1,100}$/);
/** 지킴이 세션 하나. kind: claude(Claude Code 가 앞에서 돈다) · agent(다른 CLI) · command(직접 적은 명령) · shell */
export const TermInfo = z.object({
  pane: TermPane,
  kind: z.enum(["claude", "agent", "command", "shell"]),
  agent: AgentIdShape.nullable(),
  /** 그 칸의 Claude 세션 */
  sessionId: z.string().max(100).nullable(),
  label: z.string().max(200).nullable(),
  title: z.string().max(300),
  cwd: z.string().max(4096),
  workspace: z.string().max(100).optional(),
  /** 「기기」에서 연 것이면 그 기기 */
  machine: TermMachine.optional(),
  startedAt: z.iso.datetime(),
  cols: z.number().int(),
  rows: z.number().int(),
  /** 글이 나오는 중(1.5초 조용하면 false). 기다리는지는 모른다 */
  busy: z.boolean(),
  lastOutputAt: z.iso.datetime().nullable(),
  exited: z.object({ at: z.iso.datetime(), code: z.number().int().nullable(), signal: z.string().max(40).nullable() }).nullable(),
  /** 재부팅·지킴이 죽음 뒤 다시 연 것 */
  restored: z.boolean(),
  /** relay 가 자동으로 조작하는 중 — 사람 입력을 받지 않는다 */
  locked: z.boolean(),
});
export type TermInfo = z.infer<typeof TermInfo>;

/** CLI 신호를 넣거나 뺄 때 바뀌는 파일 하나. 더하고 빼는 줄 말고는 싣지 않는다(설정 파일에 열쇠가 있을 수 있다) */
export const SignalChange = z.object({ file: z.string().max(1000), created: z.boolean(), deleted: z.boolean(), added: z.array(z.string().max(700)).max(300), removed: z.array(z.string().max(700)).max(300) });
export type SignalChange = z.infer<typeof SignalChange>;

export const RelayToCore = z.discriminatedUnion("t", [
  z.object({
    t: z.literal("hello"),
    protocol: z.number().int(),
    host: HostName,
    token: z.string().min(16).max(200),
    version: z.string().max(40),
    /** relay 버퍼를 새로 만들 때마다 바뀌는 값. 바뀌면 core 는 seq 를 처음부터 다시 센다. */
    epoch: z.string().min(8).max(64),
    /**
     * 이 relay 가 아는 기능(예: prompt.files). 옛 relay 는 보내지 않고, 옛 core 는 이 필드를 버린다.
     * 상한: 이 판부터 core 는 40 까지 받는다(O-55). relay 는 모든 core 가 이 판 이상이 될 때까지 20 을 넘기지 않는다(옛 core 는 21 이면 hello 를 통째로 거절).
     */
    caps: z.array(z.string().max(40)).max(40).optional(),
    /** 기기에 설치할 때 만든 id(O-120 §7). core 가 그 기기에 적어 둔 것과 다르거나 없으면 거절한다. 이 맥의 relay 는 보내지 않는다 */
    machineId: z.string().min(16).max(64).optional(),
  }),
  z.object({ t: z.literal("event"), seq: z.number().int().positive(), at: z.iso.datetime(), ev: HookEvent }),
  z.object({ t: z.literal("herdr"), at: z.iso.datetime(), pane: HerdrPane }),
  z.object({ t: z.literal("herdr.closed"), at: z.iso.datetime(), pane: z.string() }),
  /** herdr 에 붙어 있으면 전체 목록, 못 붙었으면 available=false (그때 세션을 끝난 것으로 치지 않는다) */
  z.object({ t: z.literal("snapshot"), at: z.iso.datetime(), available: z.boolean(), panes: z.array(HerdrPane) }),
  PermRequest,
  /** terminal: Claude Code 가 hook 연결을 닫음(터미널에서 먼저 답함·세션 종료) / timeout: relay 가 기다리다 결정 없이 돌려줌 */
  z.object({ t: z.literal("perm.closed"), reqId: z.string(), reason: z.enum(["terminal", "timeout"]) }),
  z.object({ t: z.literal("perm.delivered"), reqId: z.string(), ok: z.boolean(), error: z.string().optional() }),
  z.object({ t: z.literal("prompt.result"), cmdId: z.string(), ok: z.boolean(), error: z.string().optional() }),
  /** effort.set 의 답: 바뀐 단계, 이미 그 단계였으면 changed false */
  z.object({ t: z.literal("effort.result"), cmdId: z.string(), ok: z.boolean(), level: z.enum(EFFORT_LEVELS).optional(), changed: z.boolean().optional(), error: z.string().max(500).optional() }),
  /** model.set 의 답: 바뀐 모델 화면 이름(「Sonnet 5.5」), 이미 그 모델이면 changed false */
  z.object({ t: z.literal("model.result"), cmdId: z.string(), ok: z.boolean(), model: z.string().max(80).optional(), changed: z.boolean().optional(), error: z.string().max(500).optional(), labels: z.array(z.string().max(40)).max(12).optional(), /** 선택 창의 판 줄 전부(「Fable 5.2」·「Fable 5.1」… 창 순서, relay caps cc.model.label) */ rows: z.array(z.string().max(40)).max(24).optional() }),
  /** mode.set 의 답: 바뀐 뒤 상태 줄의 모드, 이미 그 모드면 changed false */
  z.object({ t: z.literal("mode.result"), cmdId: z.string(), ok: z.boolean(), mode: z.enum(PERMISSION_MODES).optional(), changed: z.boolean().optional(), error: z.string().max(500).optional() }),
  z.object({ t: z.literal("transcript.result"), cmdId: z.string(), ok: z.boolean(), error: z.string().optional(), page: TranscriptPage.optional() }),
  /** OTTO 전용 셸 출력. replay: 다시 붙었을 때의 지난 출력(웹은 지우고 다시 그린다) */
  z.object({ t: z.literal("shell.output"), shellId: ShellId, data: z.string().max(MAX_SHELL_OUTPUT), replay: z.boolean() }),
  z.object({ t: z.literal("shell.exit"), shellId: ShellId, code: z.number().int().nullable(), reason: z.string().max(300) }),
  z.object({ t: z.literal("shell.list.result"), cmdId: z.string(), shells: z.array(ShellInfo) }),
  z.object({
    t: z.literal("usage"),
    /** 상태줄이 그려진 시각(파일 수정 시각) */
    at: z.iso.datetime(),
    sessionId: z.string().regex(SESSION_ID_RE),
    ctx: ContextUsage.optional(),
    limits: UsageLimits.optional(),
    /** 상태줄 effort.level(11-12) — 옛 core 는 버린다(그 칩만 빠짐) */
    effort: z.enum(EFFORT_LEVELS).optional(),
    /** 그 세션이 쓰는 Claude Code 판(상태줄 version, 「2.1.322」 — 11-12 세션 업데이트) */
    version: z.string().max(40).optional(),
    /** 그 세션이 지금 쓰는 모델 ID(상태줄 model.id, 「claude-opus-5-6」 — 12-22). core 를 다시 켜도 앱에서 바꾼 모델이 맞게 보이게 */
    model: z.string().regex(/^[A-Za-z0-9.\-\[\]]{1,80}$/).optional(),
  }),
  /**
   * 호스트에 설치된 Claude Code 판(cc-version.ts, 11-12): installed 는 `claude --version`, latest 는 npm 최신판(못 읽으면 없음), way 는 설치 방식(npm 전역 등 — 올릴 수 있을 때만).
   * relay 시작 때·6시간마다·설치 뒤에 보낸다. 옛 core 는 이 메시지를 버린다
   */
  z.object({
    t: z.literal("cc.install"),
    at: z.iso.datetime(),
    installed: z.string().max(40).nullable(),
    latest: z.string().max(40).nullable(),
    way: z.enum(["npm-global"]).nullable(),
  }),
  /** 세션 업데이트 결과: version 은 다시 뜬 뒤 상태줄에서 본 판(못 봤으면 없음), mode 는 다시 뜬 뒤 권한 모드, modeRestored 는 원래 모드로 되돌렸는지 */
  z.object({
    t: z.literal("session.restart.result"),
    cmdId: z.string(),
    ok: z.boolean(),
    error: z.string().max(500).optional(),
    version: z.string().max(40).optional(),
    mode: z.enum(PERMISSION_MODES).optional(),
    modeRestored: z.boolean().optional(),
    note: z.string().max(300).optional(),
  }),
  /** 설치 판 올리기 결과: installed 는 올린 뒤 `claude --version` */
  z.object({ t: z.literal("cc.install.update.result"), cmdId: z.string(), ok: z.boolean(), installed: z.string().max(40).optional(), error: z.string().max(500).optional() }),
  z.object({ t: z.literal("session.folders.result"), cmdId: z.string(), folders: z.array(SessionFolder).max(MAX_FOLDERS) }),
  /** 폴더 둘러보기(caps dirs.browse): path 는 푼 절대 경로, parent 는 홈이면 null, dirs 는 숨기지 않은 아래 폴더(repo: .git 있음). ok=false 는 error */
  z.object({
    t: z.literal("dirs.result"),
    cmdId: z.string(),
    ok: z.boolean(),
    path: FolderPath.optional(),
    home: FolderPath.optional(),
    parent: FolderPath.nullable().optional(),
    dirs: z.array(z.object({ name: z.string().max(300), repo: z.boolean() })).max(DIRS_MAX).optional(),
    more: z.boolean().optional(),
    error: z.string().max(500).optional(),
  }),
  /** 살아 있는 Claude 세션 전부의 상태(O-119, core caps cc.live_state 일 때만) — 바뀔 때마다·5초마다. 목록에 없으면 끝난 세션 */
  z.object({ t: z.literal("sessions.live"), at: z.iso.datetime(), sessions: z.array(LiveSession).max(200) }),
  /** 에이전트 살핌(O-55, core caps agents 일 때만): 시작 때·6시간마다·agents.probe 답(cmdId) */
  z.object({ t: z.literal("agents.report"), at: z.iso.datetime(), cmdId: z.string().max(64).optional(), agents: z.array(AgentProbeSchema).max(40) }),
  /** Claude 가 아닌 herdr 에이전트 칸 전부(O-55, core caps agents 일 때만). available=false 면 herdr 에 못 붙음(목록을 지우지 않는다) */
  z.object({ t: z.literal("agents.panes"), at: z.iso.datetime(), available: z.boolean(), panes: z.array(AgentPaneSchema).max(AGENT_PANES_MAX) }),
  /** 에이전트 칸 화면(ANSI 그대로, AGENT_SCREEN_MAX 넘으면 앞을 자름). ok=false 면 error(Claude 칸·없는 칸·herdr 실패) */
  z.object({ t: z.literal("agent.screen.result"), cmdId: z.string(), ok: z.boolean(), screen: z.string().max(AGENT_SCREEN_MAX).optional(), status: HerdrStatus.optional(), error: z.string().max(500).optional() }),
  /** ACP 세션 전부(O-58, core caps acp 일 때만) — 붙을 때마다. perms: 답을 기다리는 승인 전부. core 는 이 소식으로 CAP_ACP 표지를 붙인다 */
  z.object({ t: z.literal("acp.sessions"), at: z.iso.datetime(), sessions: z.array(AcpSessionInfoSchema).max(500), perms: z.array(AcpPermSchema).max(100) }),
  z.object({ t: z.literal("acp.session"), at: z.iso.datetime(), session: AcpSessionInfoSchema }),
  /** 대화 칸(바뀐 것만). reset: core 는 그 세션의 칸을 지우고 이것부터(판 epoch 가 바뀜). rev: 이 묶음까지의 마지막 판 */
  z.object({ t: z.literal("acp.items"), sessionId: AcpSessionId, epoch: z.string().min(1).max(40), reset: z.boolean(), rev: z.number().int().nonnegative(), items: z.array(AcpItemSchema).max(ACP_ITEMS_BATCH) }),
  z.object({ t: z.literal("acp.perm"), perm: AcpPermSchema }),
  /** 승인이 답 없이 끝남(cancelled: 멈추기 · ended: 프로세스가 끝남 · answered: 답함) */
  z.object({ t: z.literal("acp.perm.closed"), reqId: z.string().min(8).max(64), reason: z.enum(["answered", "cancelled", "ended"]) }),
  z.object({ t: z.literal("acp.start.result"), cmdId: z.string(), ok: z.boolean(), sessionId: AcpSessionId.optional(), note: z.string().max(300).optional(), error: z.string().max(500).optional() }),
  /** 지킴이 세션 전부(core caps term 일 때만). available=false: 지킴이가 없거나 못 읽음 — 새 터미널을 열 수 없다(목록은 마지막으로 안 것) */
  z.object({ t: z.literal("term.sessions"), at: z.iso.datetime(), available: z.boolean(), sessions: z.array(TermInfo).max(TERMS_MAX) }),
  /** 붙은 화면 하나의 지금 크기·잠금(붙은 직후와 바뀔 때마다). 웹은 이 크기로 그린다 */
  z.object({ t: z.literal("term.state"), viewId: TermViewId, view: z.boolean(), cols: z.number().int(), rows: z.number().int(), locked: z.boolean() }),
  /** 그 화면이 떨어짐. ended: 프로그램이 끝남(code·signal) · gone: 없는 칸 · lost: 지킴이와 끊김(다시 붙으면 된다) */
  z.object({ t: z.literal("term.closed"), viewId: TermViewId, reason: z.enum(["ended", "gone", "lost"]), code: z.number().int().nullable().optional(), signal: z.string().max(40).nullable().optional() }),
  z.object({ t: z.literal("term.open.result"), cmdId: z.string(), ok: z.boolean(), pane: TermPane.optional(), error: z.string().max(500).optional() }),
  /** signals.plan·signals.apply 의 답. changes: 바뀔(아직 안 바뀐) 파일마다 더하고 빼는 줄만. token 은 이 내용에만 맞는다 */
  z.object({
    t: z.literal("signals.result"),
    cmdId: z.string(),
    ok: z.boolean(),
    state: z.enum(["on", "partial", "off", "broken"]).optional(),
    files: z.array(z.string().max(1000)).max(20).optional(),
    changes: z.array(SignalChange).max(20).optional(),
    token: z.string().max(100).optional(),
    error: z.string().max(500).optional(),
  }),
  /** live.watch 한 칸의 진행 상태(바뀔 때마다) */
  z.object({ t: z.literal("live.push"), at: z.iso.datetime(), pane: z.string().min(1).max(100), sessionId: z.string().min(1).max(100), live: LiveState }),
  /** 세션 기록의 토큰 사용량 한 묶음(core caps cc.tokens 일 때만). batch: 이 묶음 이름 — core 가 tokens.ack 로 돌려준다 */
  z.object({ t: z.literal("tokens"), batch: z.string().min(1).max(60), records: z.array(TokenRecordSchema).max(TOKENS_BATCH_MAX) }),
  z.object({
    t: z.literal("session.start.result"),
    cmdId: z.string(),
    ok: z.boolean(),
    error: z.string().max(500).optional(),
    pane: z.string().optional(),
    /** 세션은 떴지만 첫 요청을 못 보낸 경우 등 */
    note: z.string().max(300).optional(),
    /** worktree 로 띄웠으면 그 herdr 작업공간(치울 때 쓴다)과 작업 폴더 */
    workspace: z.string().max(100).optional(),
    worktreePath: z.string().max(1000).optional(),
    /**
     * 신뢰 질문이 떠서 사용자의 답을 기다림(ok=false 와 함께 — 옛 core 는 이 필드를 버리고 error 를 실패로 보인다).
     * 화면 원문·파일 본문은 없다. 답이 expiresAt 까지 없으면 relay 가 탭을 닫는다.
     */
    trust: TrustAskSchema.optional(),
  }),
  /**
   * 신뢰 답의 결과(caps cc.trust). ok=true 면 outcome: accepted(수락 키를 보냄 — pane·note·workspace·worktreePath 는 session.start.result 와 같은 뜻) /
   * declined(탭을 닫음). ok=false 면 outcome mismatch(화면이 바뀌어 아무것도 안 함)·gone(모르는 대기) 또는 error
   */
  z.object({
    t: z.literal("session.trust.result"),
    cmdId: z.string(),
    ok: z.boolean(),
    outcome: TrustOutcomeSchema.optional(),
    error: z.string().max(500).optional(),
    pane: z.string().optional(),
    note: z.string().max(300).optional(),
    workspace: z.string().max(100).optional(),
    worktreePath: z.string().max(1000).optional(),
  }),
  /** notFound: 두 파일 다 없음(404). error: 읽지 못함(폴더 밖을 가리키는 링크·폴더 없음 등) */
  z.object({ t: z.literal("status.doc.result"), cmdId: z.string(), ok: z.boolean(), notFound: z.boolean().optional(), error: z.string().max(500).optional(), doc: StatusDoc.optional() }),
  /** 화면 진행 상태(cc-live.ts parseLive 의 값만 — 화면 원문은 없다). ok=false 면 error(그 pane 이 Claude Code 가 아님·herdr 실패 등) */
  z.object({ t: z.literal("live.result"), cmdId: z.string(), ok: z.boolean(), live: LiveState.optional(), error: z.string().max(500).optional() }),
  /** 장비의 슬래시 명령·스킬(내장 제외, cc-commands.ts 순서). ok=false 면 error(세션 폴더가 없음 등) */
  z.object({ t: z.literal("commands.result"), cmdId: z.string(), ok: z.boolean(), items: CmdItems.optional(), error: z.string().max(500).optional() }),
  /**
   * 문서 글 읽기: status ok(text — 256KB 넘으면 앞부분만 + truncated) / missing(없음) / denied(reason — 범위 밖·링크·글이 아님 등).
   * ok=false 는 relay 가 읽기 자체를 못 함(세션 폴더 없음 등, error)
   */
  z.object({
    t: z.literal("docs.read.result"),
    cmdId: z.string(),
    ok: z.boolean(),
    status: z.enum(["ok", "missing", "denied"]).optional(),
    reason: z.string().max(500).optional(),
    text: z.string().max(DOC_READ_MAX).optional(),
    truncated: z.boolean().optional(),
    /** denied 인데 글이 아닌 파일이라서(파일 탭: 그때 size 를 함께 — 웹은 「글이 아닌 파일」 + 내려받기) */
    binary: z.boolean().optional(),
    size: z.number().int().nonnegative().optional(),
    mtime: z.string().max(40).optional(),
    /** 잘리지 않은 글 파일 전체 바이트의 sha256(hex, relay caps files.write) — 저장 때 그사이 바뀌었는지 볼 기준 */
    sha256: Sha256.optional(),
    error: z.string().max(500).optional(),
  }),
  /**
   * 세션 메모(relay caps cc.memo): list 는 items, read 는 text·sha256·size·mtime, write·rename 은 새 sha256·size·mtime(rename 은 name 도), trash 는 status 만.
   * status conflict(쓰려는데 디스크가 base 와 다름 — 지금 sha256), exists(새로 만들거나 바꾸려는 이름이 이미 있음), missing, denied(reason). ok=false 는 error
   */
  z.object({
    t: z.literal("memo.result"),
    cmdId: z.string(),
    ok: z.boolean(),
    status: z.enum(["ok", "missing", "conflict", "exists", "denied"]).optional(),
    reason: z.string().max(500).optional(),
    items: z.array(MemoItemSchema).max(MEMO_LIST_MAX).optional(),
    name: z.string().max(200).optional(),
    text: z.string().max(MEMO_MAX).optional(),
    size: z.number().int().nonnegative().optional(),
    mtime: z.string().max(40).optional(),
    sha256: Sha256.optional(),
    error: z.string().max(500).optional(),
  }),
  /** 파일 탭(caps files.tab): r 은 op 마다 모양이 다르다 — core 가 FilesResultOf[op] 로 다시 검사한다. ok=false 는 relay 가 일 자체를 못 함(error) */
  z.object({ t: z.literal("files.result"), cmdId: z.string(), ok: z.boolean(), r: z.unknown().optional(), error: z.string().max(500).optional() }),
  /**
   * 폴더 목록(파일 탭): entries 는 폴더 먼저·이름 순, FILE_DIR_MAX 넘으면 앞부분 + truncated. `.git`·비밀 파일 이름은 빠진다.
   * status missing(없음)·denied(reason — 레포 밖 링크 등). ok=false 는 relay 가 읽기 자체를 못 함(error)
   */
  z.object({
    t: z.literal("docs.dir.result"),
    cmdId: z.string(),
    ok: z.boolean(),
    entries: z.array(DirEntrySchema).max(FILE_DIR_MAX).optional(),
    truncated: z.boolean().optional(),
    status: z.enum(["missing", "denied"]).optional(),
    reason: z.string().max(500).optional(),
    error: z.string().max(500).optional(),
  }),
  /** 프로젝트 대표 이미지: path 는 레포 뿌리 기준 상대 경로(없으면 뺌 — 대표 이미지 없음). ok=false 는 relay 가 찾기 자체를 못 함(error) */
  z.object({ t: z.literal("docs.icon.result"), cmdId: z.string(), ok: z.boolean(), path: DocPath.optional(), error: z.string().max(500).optional() }),
  /** tabClosed: Claude Code 가 빠져나간 뒤 남은 빈 셸 탭까지 닫음. note: 탭을 남긴 까닭 등 */
  z.object({
    t: z.literal("session.exit.result"),
    cmdId: z.string(),
    ok: z.boolean(),
    error: z.string().max(500).optional(),
    tabClosed: z.boolean().optional(),
    note: z.string().max(300).optional(),
  }),
]);
export type RelayToCore = z.infer<typeof RelayToCore>;

/** worktree 브랜치 이름: 영문·숫자·-_/. 만, 1~80자 */
export const WorktreeBranch = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{0,79}$/).refine((b) => !b.includes(".."), "브랜치 이름이 맞지 않습니다");

/**
 * 세션 이름(Claude Code /rename 의 인자). 한 줄, 1~60자, / 로 시작하지 않게(다른 명령으로 읽히지 않게).
 * 이름은 세션 목록·herdr 머리줄에 보인다.
 */
export const SESSION_NAME_MAX = 60;
export const SessionName = z
  .string()
  .trim()
  .min(1)
  .max(SESSION_NAME_MAX)
  .refine((s) => !/[\r\n]/.test(s) && !s.startsWith("/"), "이름은 한 줄이고 / 로 시작하지 않아야 합니다");

/** 그 칸 앞에서 돌고 있어야 하는 Claude 세션. 다르거나 끝났으면 relay 가 아무것도 치지 않고 거절한다 */
const PaneSession = z.string().min(1).max(100);

export const CoreToRelay = z.discriminatedUnion("t", [
  /** caps: 이 core 가 아는 기능(예: hooks.subagent). 옛 core 는 보내지 않고, 옛 relay 는 이 필드를 버린다. */
  /**
   * lang(O-51 ②-2b): 주인 언어("ko"·"en"). relay 가 앱으로 돌려보내는 사람 글(오류·안내)을 이 언어로 쓴다.
   * 선택 필드라 caps 없이 보낸다 — 옛 relay 는 버리고 한국어 그대로, 옛 core 는 보내지 않아 relay 는 OTTO_LANGUAGE(없으면 ko).
   * 모르는 언어 이름이 와도 welcome 을 통째로 버리지 않게 enum 이 아니라 글로 받는다(relay 가 모르면 무시). 연결할 때만 오므로 주인이 언어를 바꾸면 다음 연결부터.
   */
  z.object({ t: z.literal("welcome"), lastSeq: z.number().int().nonnegative(), caps: z.array(z.string().max(40)).max(20).optional(), lang: z.string().max(10).optional() }),
  z.object({ t: z.literal("ack"), seq: z.number().int().nonnegative() }),
  /** tokens 묶음을 받아 저장했다(relay 는 그때 읽은 위치를 저장) */
  z.object({ t: z.literal("tokens.ack"), batch: z.string().min(1).max(60) }),
  z.object({
    t: z.literal("perm.decision"),
    reqId: z.string(),
    behavior: z.enum(["allow", "deny"]),
    message: z.string().max(500).optional(),
    /** AskUserQuestion 의 답(allow 와 함께). relay 가 원래 입력에 answers 로 붙여 돌려준다. */
    answers: AskAnswers.optional(),
  }),
  z.object({
    t: z.literal("prompt"),
    cmdId: z.string(),
    pane: z.string(),
    sessionId: PaneSession.optional(),
    text: z.string().max(MAX_PROMPT_CHARS),
    images: z.array(PromptImage).max(MAX_PROMPT_IMAGES).default([]),
    /** PDF. 없으면 필드를 아예 뺀다(옛 relay 와 섞여 돌 때 PDF 없는 요청은 예전 모양 그대로) */
    files: PromptFiles.optional(),
  }),
  /** 하던 일 멈추기: 세션 pane 에 Esc 한 번(Claude Code 가 지금 턴을 멈춘다). 답은 prompt.result */
  z.object({ t: z.literal("interrupt"), cmdId: z.string(), pane: z.string(), sessionId: PaneSession.optional() }),
  /**
   * 세션 업데이트(relay caps cc.restart 일 때만, 11-12): 쉬는 세션에 /exit → 같은 칸의 셸에 `claude --resume <sessionId>` → 입력칸이 뜨면 권한 모드를 원래대로.
   * 일하는 중·답 기다림이면 하지 않는다. 답은 session.restart.result
   */
  z.object({ t: z.literal("session.restart"), cmdId: z.string(), pane: z.string(), sessionId: z.string().regex(SESSION_ID_RE) }),
  /** 호스트의 Claude Code 설치 판 올리기(npm -g @anthropic-ai/claude-code@latest — relay 가 설치 방식을 알 때만). 답은 cc.install.update.result */
  z.object({ t: z.literal("cc.install.update"), cmdId: z.string() }),
  /** effort 를 그 세션만 바꾼다(cc-effort.ts — /effort 슬라이더에서 그 단계로 가서 s). 답은 effort.result. relay caps cc.effort 일 때만 */
  z.object({ t: z.literal("effort.set"), cmdId: z.string(), pane: z.string(), sessionId: PaneSession.optional(), level: z.enum(EFFORT_LEVELS) }),
  /** 모델을 그 세션만 바꾼다(cc-model.ts — /model 선택 창에서 그 종류 줄로 가서 s, 확인 창이면 Yes). 답은 model.result. relay caps cc.model 일 때만 */
  z.object({ t: z.literal("model.set"), cmdId: z.string(), pane: z.string(), sessionId: PaneSession.optional(), family: z.enum(MODEL_FAMILIES), /** 그 종류 중 이 판 줄(「Fable 5.2」, relay caps cc.model.label). 없으면 그 종류의 첫 줄 */ label: z.string().max(40).optional() }),
  /** 권한 모드 바꾸기(cc-mode.ts — Shift+Tab 을 상태 줄이 그 모드가 될 때까지). 답은 mode.result. relay caps cc.mode 일 때만 */
  z.object({ t: z.literal("mode.set"), cmdId: z.string(), pane: z.string(), sessionId: PaneSession.optional(), mode: z.enum(SETTABLE_MODES) }),
  /** before·after 가 없으면 끝에서부터 limit 칸. after 는 그 위치부터 끝까지(새로 붙은 것). */
  z.object({
    t: z.literal("transcript"),
    cmdId: z.string(),
    sessionId: z.string().regex(SESSION_ID_RE),
    before: z.number().int().nonnegative().optional(),
    after: z.number().int().nonnegative().optional(),
    limit: z.number().int().min(1).max(500),
  }),
  /** OTTO 전용 셸: 없는 ID 면 새로 띄우고(cwd 가 있으면 거기서), 있으면 다시 붙는다 */
  z.object({ t: z.literal("shell.open"), shellId: ShellId, ...ShellSize, cwd: z.string().startsWith("/").max(1000).optional() }),
  /** 키 입력(xterm 이 만든 바이트 그대로 — 화살표·Esc 같은 제어 문자 포함) */
  z.object({ t: z.literal("shell.input"), shellId: ShellId, data: z.string().min(1).max(MAX_SHELL_INPUT) }),
  z.object({ t: z.literal("shell.resize"), shellId: ShellId, ...ShellSize }),
  /** 웹이 떠남(셸은 남는다) */
  z.object({ t: z.literal("shell.detach"), shellId: ShellId }),
  /** 흐름 제어(caps shell.bin): 화면이 못 따라가면 paused=true — relay 는 그동안 pty 를 읽지 않는다 */
  z.object({ t: z.literal("shell.flow"), shellId: ShellId, paused: z.boolean() }),
  z.object({ t: z.literal("shell.kill"), shellId: ShellId }),
  z.object({ t: z.literal("shell.list"), cmdId: z.string() }),
  /**
   * 터미널 화면 붙이기(relay caps term). 같은 viewId 로 다시 보내면 방식을 바꿔 다시 붙는다(보기 ↔ 쓰기).
   * view: 보기만 — 칸 크기를 바꾸지 않고 입력을 받지 않는다. 답: 이진 스냅숏 → 출력…, term.state, 끝나면 term.closed
   */
  z.object({ t: z.literal("term.attach"), viewId: TermViewId, pane: TermPane, ...ShellSize, view: z.boolean(), scrollback: z.number().int().min(0).max(5000).optional() }),
  z.object({ t: z.literal("term.input"), viewId: TermViewId, data: z.string().min(1).max(MAX_SHELL_INPUT) }),
  z.object({ t: z.literal("term.resize"), viewId: TermViewId, ...ShellSize }),
  /** 화면이 못 따라감 → paused=true. 프로그램은 멈추지 않는다: 밀린 것은 지킴이가 버리고 스냅숏을 다시 준다 */
  z.object({ t: z.literal("term.flow"), viewId: TermViewId, paused: z.boolean() }),
  z.object({ t: z.literal("term.detach"), viewId: TermViewId }),
  /** 새 터미널: command 가 없으면 로그인 셸. key: 같은 key 로 두 번 보내도 하나만 연다. 답은 term.open.result */
  z.object({ t: z.literal("term.open"), cmdId: z.string(), key: z.string().min(1).max(100).optional(), cwd: StartCwd.optional(), command: TermCommand.optional(), label: TermLabel.optional(), machine: TermMachine.optional(), ...ShellSize }),
  /** 터미널 끝내기(안의 프로그램도 끝난다). 이미 끝난 것이면 목록에서 뺀다. 답은 prompt.result */
  z.object({ t: z.literal("term.close"), cmdId: z.string(), pane: TermPane }),
  z.object({ t: z.literal("term.label"), cmdId: z.string(), pane: TermPane, label: TermLabel }),
  /** CLI 신호(O-120 §5): 넣거나(on) 빼면 바뀔 내용 보기 / 사용자가 본 그 내용(token)대로 쓰기. 답은 signals.result. relay caps term */
  z.object({ t: z.literal("signals.plan"), cmdId: z.string(), agent: AgentIdShape, on: z.boolean() }),
  z.object({ t: z.literal("signals.apply"), cmdId: z.string(), agent: AgentIdShape, on: z.boolean(), token: z.string().min(1).max(100) }),
  /** 진행 상태 밀어 주기: ttlMs 동안(0 이면 그만). 칸들은 live 와 같다. 지킴이 칸이 아니면 relay 는 아무것도 하지 않는다 */
  z.object({
    t: z.literal("live.watch"),
    pane: z.string().min(1).max(100),
    sessionId: z.string().min(1).max(100),
    agents: z.array(z.string().regex(AGENT_ID_RE)).max(LIVE_SUBAGENTS_MAX).optional(),
    ttlMs: z.number().int().min(0).max(120_000),
  }),
  /** recent: core 가 아는 최근 세션 폴더(앞에 보이게). relay 가 신뢰한 폴더인지 다시 걸러 준다. */
  z.object({ t: z.literal("session.folders"), cmdId: z.string(), recent: z.array(FolderPath).max(MAX_FOLDERS) }),
  /** 폴더 둘러보기(caps dirs.browse): path 는 ""·~·~/…·절대 경로(그 호스트의 홈 아래만). make 는 path 안에 name 폴더를 만들고 그 폴더 목록을 준다. 답은 dirs.result */
  z.object({ t: z.literal("dirs"), cmdId: z.string(), op: z.enum(["list", "make"]), path: z.string().max(1000), name: DirName.optional() }),
  /** worktree: 그 저장소에 새 브랜치 작업 폴더(<cwd>/.momo-worktrees/<branch>)를 만들어 거기서 띄운다 — 팀원 세션이 같은 작업 폴더를 덮어쓰지 않게 */
  z.object({
    t: z.literal("session.start"),
    cmdId: z.string(),
    cwd: StartCwd,
    prompt: z.string().max(MAX_PROMPT_CHARS).optional(),
    name: SessionName.optional(),
    worktree: z.object({ branch: WorktreeBranch, base: WorktreeBranch.optional() }).optional(),
    /** 띄울 에이전트(O-55, 없으면 claude). core 는 relay 표지 CAP_AGENTS 가 있을 때만 claude 밖의 값을 싣는다 — 옛 relay 는 이 칸을 버리고 Claude 를 띄우므로 */
    agent: AgentIdShape.optional(),
  }),
  /** ACP 세션 띄우기(O-58, CAP_ACP). 답은 acp.start.result */
  z.object({ t: z.literal("acp.start"), cmdId: z.string(), agent: AgentIdShape, cwd: StartCwd, prompt: z.string().max(MAX_PROMPT_CHARS).optional(), name: SessionName.optional() }),
  /** 글·사진 보내기(session/prompt). 턴이 끝나기를 기다리지 않고 보냈으면 답한다. 답은 prompt.result */
  z.object({ t: z.literal("acp.prompt"), cmdId: z.string(), sessionId: AcpSessionId, text: z.string().max(MAX_PROMPT_CHARS), images: z.array(PromptImage).max(MAX_PROMPT_IMAGES).default([]) }),
  /** 멈추기(session/cancel — 기다리던 승인은 cancelled 로 답한다). 답은 prompt.result */
  z.object({ t: z.literal("acp.cancel"), cmdId: z.string(), sessionId: AcpSessionId }),
  /** 모델·모드·이름 바꾸기(session/set_model · session/set_mode · relay 이름표). 답은 prompt.result */
  z.object({ t: z.literal("acp.set"), cmdId: z.string(), sessionId: AcpSessionId, modelId: z.string().min(1).max(200).optional(), modeId: z.string().min(1).max(200).optional(), name: SessionName.optional() }),
  /** 승인 답: 고른 선택지(null 이면 cancelled). 답은 prompt.result */
  z.object({ t: z.literal("acp.perm.answer"), cmdId: z.string(), reqId: z.string().min(8).max(64), optionId: z.string().min(1).max(200).nullable() }),
  /** 세션 닫기(session/close 를 알면 그것, 그다음 프로세스를 끝냄). 답은 prompt.result */
  z.object({ t: z.literal("acp.close"), cmdId: z.string(), sessionId: AcpSessionId }),
  /** core 가 가진 대화 칸 판(epoch 가 없거나 다르면 처음부터) */
  z.object({ t: z.literal("acp.sync"), sessionId: AcpSessionId, epoch: z.string().max(40).nullable(), rev: z.number().int().nonnegative() }),
  /** 에이전트 다시 살피기(O-55, CAP_AGENTS). 답은 agents.report(cmdId) */
  z.object({ t: z.literal("agents.probe"), cmdId: z.string() }),
  /** Claude 가 아닌 에이전트 칸의 보이는 화면 읽기(CAP_AGENTS). 답은 agent.screen.result */
  z.object({ t: z.literal("agent.screen"), cmdId: z.string(), pane: z.string().min(1).max(100) }),
  /** 허용 목록 키(agents.ts AGENT_KEYS). 답은 prompt.result */
  z.object({ t: z.literal("agent.keys"), cmdId: z.string(), pane: z.string().min(1).max(100), keys: z.array(z.enum(AGENT_KEYS)).min(1).max(AGENT_KEYS_MAX) }),
  /** 글 보내기(herdr agent.prompt — 글 + Enter). 답은 prompt.result */
  z.object({ t: z.literal("agent.text"), cmdId: z.string(), pane: z.string().min(1).max(100), text: z.string().min(1).max(AGENT_TEXT_MAX) }),
  /** 칸 닫기(탭에 그 칸뿐이면 탭, 아니면 칸 — 안의 에이전트도 끝난다). Claude 칸은 거절(session.exit 를 쓴다). 답은 prompt.result */
  z.object({ t: z.literal("agent.close"), cmdId: z.string(), pane: z.string().min(1).max(100) }),
  /**
   * 신뢰 질문에 사용자가 카드로 고른 답(relay caps cc.trust 일 때만). accept: 그 pane 화면이 아직 같은 폴더의 신뢰 질문이면 수락 키 하나를 보내고
   * 원래 흐름(이름·첫 요청)을 잇는다. 아니면(거절·만료) 키 없이 탭을 닫는다. 답은 session.trust.result
   */
  z.object({ t: z.literal("session.trust"), cmdId: z.string(), trustId: TrustId, accept: z.boolean() }),
  /** worktree 작업 폴더 치우기(브랜치는 남긴다). 답은 prompt.result */
  z.object({ t: z.literal("worktree.remove"), cmdId: z.string(), workspace: z.string().max(100) }),
  /**
   * 세션 닫기: herdr 가 쉬는 중(idle·done)으로 보는 Claude Code 에만 /exit 를 보내 스스로 끝나게 한다(SessionEnd hook·기록 저장, claude --resume 으로 이어 할 수 있음).
   * 작업 중·응답 기다림이면 보내지 않는다. 프로세스를 죽이지 않는다(pane.close 는 안 씀). 답은 session.exit.result
   */
  z.object({ t: z.literal("session.exit"), cmdId: z.string(), pane: z.string(), sessionId: PaneSession.optional() }),
  /** 상태 문서 읽기: cwd 는 core 가 아는 세션 폴더(웹이 준 경로가 아님). relay 는 폴더 밖을 가리키는 파일(symlink)을 거절한다. 답은 status.doc.result */
  z.object({ t: z.literal("status.doc"), cmdId: z.string(), cwd: FolderPath }),
  /** herdr 상태를 지금 다시 보냄(snapshot). 답은 prompt.result */
  z.object({ t: z.literal("refresh"), cmdId: z.string() }),
  /** 세션 화면 진행 상태 읽기: relay 는 읽기 직전에 그 pane 의 agent 가 claude 인지 다시 확인하고, 아니면 읽지 않는다. 답은 live.result */
  /**
   * sessionId·agents(2026-11-01 G7, 선택 칸): 그 세션의 실행 중 서브 에이전트 id 들 — relay 가 기록 폴더 subagents/agent-<id>.jsonl 끝에서
   * 마지막 도구를 읽어 live.subagents 로 붙인다. 옛 relay 는 이 칸을 버린다(그 줄만 빠짐).
   */
  z.object({
    t: z.literal("live"),
    cmdId: z.string(),
    pane: z.string().min(1).max(100),
    sessionId: z.string().min(1).max(100).optional(),
    agents: z.array(z.string().regex(AGENT_ID_RE)).max(LIVE_SUBAGENTS_MAX).optional(),
  }),
  /** 슬래시 명령·스킬 목록: cwd 는 core 가 아는 세션 폴더(웹 값 아님). relay 는 ~/.claude 와 cwd→레포 뿌리의 .claude 를 읽기만 한다. 답은 commands.result */
  z.object({ t: z.literal("commands"), cmdId: z.string(), cwd: FolderPath }),
  /** 문서 글 읽기(path 는 레포 뿌리 기준 상대 경로 — relay 가 모양·실제 경로를 다시 검사). 답은 docs.read.result */
  z.object({ t: z.literal("docs.read"), cmdId: z.string(), cwd: FolderPath, path: DocPath }),
  /** 폴더 목록(relay caps files 일 때만). path 는 레포 뿌리 기준 상대 경로, "" 는 레포 뿌리. 답은 docs.dir.result */
  z.object({ t: z.literal("docs.dir"), cmdId: z.string(), cwd: FolderPath, path: z.string().max(DOC_PATH_MAX) }),
  /** 프로젝트 대표 이미지 찾기(relay caps files.icon 일 때만 — 규칙은 cc-icon.ts). 답은 docs.icon.result */
  z.object({ t: z.literal("docs.icon"), cmdId: z.string(), cwd: FolderPath }),
  /**
   * 파일 탭(relay caps files.tab 일 때만 — O-24, files.ts). cwd 는 core 가 아는 세션 폴더(웹 값 아님). relay 는 git 맨 위 폴더(아니면 cwd)를 레포 뿌리로
   * 경로 모양·실제 경로를 다시 검사한다. 답은 files.result(r 의 모양은 op 마다 — FilesResultOf)
   */
  z.object({ t: z.literal("files"), cmdId: z.string(), cwd: FolderPath, op: FilesOp }),
  /**
   * 세션 메모 파일(relay caps cc.memo 일 때만, cc-memo.ts): 세션 저장소 뿌리(아니면 세션 폴더)의 .momo/memos/ 안 .md 만.
   * list · read(name) · write(name, text, base — null 이면 새로 만들기: 이미 있으면 exists) · rename(name → to) · trash(name → .trash/). 답은 memo.result
   */
  z.object({
    t: z.literal("memo"),
    cmdId: z.string(),
    cwd: FolderPath,
    op: z.enum(["list", "read", "write", "rename", "trash"]),
    name: MemoName.optional(),
    to: MemoName.optional(),
    text: z.string().max(MEMO_MAX).optional(),
    base: Sha256.nullable().optional(),
  }),
]);
export type CoreToRelay = z.infer<typeof CoreToRelay>;

/** WebSocket 종료 코드 */
export const RelayClose = {
  /** 토큰이 틀렸거나 해제된 호스트 — relay 는 재연결해도 소용없으니 길게 쉰다 */
  unauthorized: 4001,
  /** 프로토콜 버전이 맞지 않음 */
  protocol: 4002,
  /** 같은 호스트가 새로 붙어서 이전 연결을 닫음 */
  replaced: 4003,
} as const;
