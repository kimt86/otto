// Claude Code 세션 관리 (core 쪽, M3). relay 에서 올라온 것으로 세션 상태를 갱신하고,
// 권한 요청은 cc-policy 로 판단(자동 허용 또는 승인 카드), 프롬프트 전송은 relay 를 거쳐 herdr 로.
// 판단·상태 계산은 순수 함수(@otto/connector-claude-code), 여기는 저장·이벤트·감사 로그·연결만 한다.
import {
  applyContext,
  applyHerdr,
  applyLive,
  applyHook,
  applyPermissionRequest,
  decidePermission,
  endSession,
  isStaleOffHerdr,
  type CcPolicyFile,
  type CcSession,
} from "@otto/connector-claude-code";
import { type EffortLevel, isOlder, type LiveState, CAP_MODEL_LABEL, AGENT_ID_RE, AskAnswers, DOC_READ_MAX, b64Bytes, modelLabel, MODE_LABEL, type SettableMode, familyOf, newestLabels, MODEL_FAMILIES, type ModelFamily, LIVE_SUBAGENTS_MAX, docRawType, filePathShape, mergeCommands, SessionName, sessionDisplayName, StartCwd, TRUST_ACCEPT_KEY, trustLines, trustRisky, type AskQuestion, type HerdrPane, type HookEvent, type LiveSession, type PermRequest, type PromptFile, type PromptImage, type RelayToCore, type TrustAsk, type TrustSpot, type UsageLimits } from "@otto/shared";
import { isKeeperPane } from "@otto/shared/keeper";
import type { ApprovalService } from "../approvals/service.ts";
import type { Approval, Repo } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";
import type { ProposalText } from "../agent/registry.ts";
import { t } from "../i18n.ts";
import { decisionQuestions, decisionReply, digestOf, findDecisions, mayAskUser, type Decision, type DecideQuestion } from "./decisions.ts";
import { docSummaryLines, fallbackSituation, fallbackTaskLine, fallbackTimeline, SITUATION_HISTORY, skipPrompt, type CcAssistant, type CcContext, type SituationLines, type StatusSummary, type TimelineItem } from "./assist.ts";
import { ACTION_ACP_PERMISSION, acpCommands, acpLive, type AcpService } from "./acp.ts";
import type { EffortReply, InstallUpdateReply, RestartReply, CommandsReply, Delivery, DocDirReply, DocIconReply, DocReadReply, ExitReply, MemoCmd, MemoReply, FoldersReply, DirsReply, LiveReply, ModeReply, ModelReply, RelayHub, RelaySink, StatusDocReply, TranscriptReply } from "./hub.ts";

/** 같은 세션 화면을 이 시간 안에 다시 물으면 지난 값을 준다(여러 탭·기기가 같은 세션을 볼 때 relay 에 겹쳐 묻지 않게, 원문 3.3절) */
export const LIVE_CACHE_MS = 500;
/** 화면 진행 상태 답. notFound: 모르는 세션·끝난 세션·herdr 밖 세션(API 404) */
export type SessionLiveReply = LiveReply | { ok: false; notFound: true; error: string };
/** 같은 세션 폴더의 명령 목록을 이 시간 동안 기억한다(원문 4.3절) */
export const COMMANDS_CACHE_MS = 60_000;
/** 명령 목록 답: items 는 내장 7개(BUILTIN_COMMANDS) 뒤에 장비 것. notFound: 모르는·끝난 세션(API 404) */
export type SessionCommandsReply = CommandsReply | { ok: false; notFound: true; error: string } | { ok: false; noCwd: true; error: string };
/** 같은 세션 폴더의 문서 목록을 이 시간 동안 기억한다(원문 6.3절) */
export const DOCS_CACHE_MS = 60_000;
/** 호스트별 Claude Code 설치 판(kv, 11-12) */
const INSTALL_KEY = "cc.install";
/** 사용자가 앱에서 그 세션만 바꾼 effort(kv `cc.effortPin:<host>/<세션>`) — 세션 업데이트 뒤 다시 맞출 것 */
const EFFORT_PIN_KEY = "cc.effortPin";
export interface ClaudeInstallInfo {
  installed: string | null;
  latest: string | null;
  way: "npm-global" | "native" | null;
  at: string;
}
type NoDocs = { ok: false; notFound: true; error: string } | { ok: false; noCwd: true; error: string };
export type SessionDocIconReply = DocIconReply | NoDocs;
/** 대표 이미지 경로를 기억하는 시간(같은 호스트·폴더) */
const ICON_CACHE_MS = 10 * 60_000;
export type SessionMemoReply = MemoReply | NoDocs;
/** 상태 문서 답 + 현재 상태 요약(G8 — 「## 요약」 칸, 없으면 haiku 3줄) */
export type SessionStatusDocReply = (Extract<StatusDocReply, { ok: true }> & { summary: StatusSummary | null }) | Extract<StatusDocReply, { ok: false }>;
/** 질문·권한 카드 맥락: 화면에서 답 글을 못 찾으면 이만큼 뒤 한 번 더 읽는다(G2) */
export const CONTEXT_RETRY_MS = 1500;
/** 상태 문서 요약을 haiku 로 새로 만들 때 응답을 기다리는 시간 — 넘으면 지난 요약(없으면 null)을 주고 만든 것은 저장만 */
export const STATUS_SUMMARY_WAIT_MS = 8000;
/** 흐름 기록을 세션마다 남기는 수(G6) */
export const TIMELINE_KEEP = 30;
/** 답을 마친 뒤 상황을 만들기까지 기다림 — 잇달아 오는 Stop(백그라운드가 깨운 차례 등)을 한 번으로, 흐름 기록이 먼저 들어가게 */
export const SITUATION_DELAY_MS = 4_000;

/**
 * 띄운 결과. trust: 처음 여는 폴더라 신뢰 질문이 떠서 사용자의 카드(approvalId)로 올림 — 세션은 아직 없다(sessionId null).
 * 사용자가 웹에서 직접 띄운 것(actor me)만 ok 로 돌려준다. OTTO가 띄운 것은 실패로(카드는 그대로 사용자에게 간다).
 */
export type StartedSession =
  | { ok: true; pane: string; sessionId: string | null; note?: string; workspace?: string; worktreePath?: string; trust?: { approvalId: string; expiresAt: string } }
  | { ok: false; error: string };

/** 누가 시켰나: me(사용자가 웹에서 직접) / core(OTTO 카드를 사용자가 승인). 팀장(team:…)은 10-21 체계를 없애 10-28 코드도 뺐다 */
export type CcActor = "me" | "core";

export const ACTION_PERMISSION = "claude_code.permission";
export const ACTION_SEND_PROMPT = "claude_code.send_prompt";
export const ACTION_START_SESSION = "claude_code.start_session";
export const ACTION_RENAME_SESSION = "claude_code.rename_session";
/**
 * 새 세션 폴더 신뢰 질문(2026-10-26 신뢰카드, research/2026-10-26-신뢰카드/계획.md). 사용자 손으로만 답한다:
 * hidden(설정 목록·policy.yaml auto_approve 에서 빠짐 — propose 로 올릴 수 없고, proposePending 은 정책을 보지 않는다), OTTO 도구에 답하는 길이 없다.
 */
export const ACTION_TRUST = "claude_code.trust";
/** 세션 결정 질문 카드(cc/decisions.ts) — 세션이 「정해 주실 것」을 남기면 core 가 올린다. 답하면 그 세션에 글로 보낸다 */
export const ACTION_DECIDE = "claude_code.decide";
/** 결정 카드가 기다리는 시간 — 그 전에 세션에 새 요청이 가거나 세션이 끝나면 거둔다 */
const DECIDE_TTL_MS = 24 * 3600_000;

export interface DecidePayload {
  host: string;
  sessionId: string;
  decisions: Decision[];
  /** 웹이 보기를 그리는 질문(decisionQuestions) */
  questions: DecideQuestion[];
  /** 카드를 만든 답 글(같은 글로 두 번 만들지 않게) */
  digest: string;
  /** 맥락(G2): 카드를 먼저 올린 뒤 haiku 가 채운다. 옛 카드·못 만든 카드엔 없다 */
  context?: CcContext;
}

export interface PermissionPayload {
  host: string;
  reqId: string;
  sessionId: string;
  pane: string | null;
  toolName: string;
  danger: boolean;
  /** Claude 의 선택지 질문(AskUserQuestion). 있으면 카드는 허용 대신 답을 받는다. */
  questions?: AskQuestion[];
  /** 맥락(G2): 카드를 먼저 올린 뒤 화면의 직전 답 글로 haiku 가 채운다. 옛 카드·못 만든 카드엔 없다 */
  context?: CcContext;
}

/** 질문 카드의 답 검사: 모든 질문에 답이 있어야 한다. 문제가 있으면 설명. */
export function checkAnswers(questions: AskQuestion[], input: unknown): { ok: true; answers: AskAnswers } | { ok: false; error: string } {
  const parsed = AskAnswers.safeParse((input as { answers?: unknown } | undefined)?.answers);
  if (!parsed.success) return { ok: false, error: t("coreWork.ccAnswerShapeBad") };
  const answers: AskAnswers = {};
  for (const q of questions) {
    const a = parsed.data[q.question]?.trim();
    if (!a) return { ok: false, error: t("coreWork.ccUnanswered", { question: q.header || q.question.slice(0, 40) }) };
    answers[q.question] = a;
  }
  return { ok: true, answers };
}

export interface SendPromptPayload {
  host: string;
  sessionId: string;
  text: string;
}

export interface StartSessionPayload {
  host: string;
  cwd: string;
  name?: string;
  prompt?: string;
}

/** 신뢰 카드 payload: 본문은 없고 살펴본 것(있는지·크기·개수)만 */
export interface TrustPayload {
  host: string;
  trustId: string;
  cwd: string;
  pane: string;
  expiresAt: string;
  spots: TrustSpot[];
  /** 경고색(hooks·MCP·읽지 못한 설정이 있음) */
  risky: boolean;
  /** 새 세션을 시킨 쪽(감사 로그·OTTO 보고용) */
  requestedBy: CcActor;
  name?: string;
  hasPrompt: boolean;
}

/** 신뢰 카드 제목(웹도 같은 글) */
export const trustTitle = () => t("coreWork.ccTrustTitle");

export interface RenameSessionPayload {
  host: string;
  sessionId: string;
  name: string;
  /** 바꾸기 전 이름(/rename 으로 붙인 것). 없으면(제목만 있던 세션) 되돌릴 수 없다 — G1-5 */
  prevName?: string | null;
}

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/** 끝난 세션을 보드에 남겨 두는 시간 */
const ENDED_VISIBLE_MS = 24 * 3600_000;
/** 세션마다 마지막 모델(cc_tokens 집계) 받아 두는 시간 — 새 답의 모델이 늦어도 이만큼만 늦게 보인다(C1-2) */
const MODEL_CACHE_MS = 3_000;

/** 계정 사용량(5시간·7일). 세션마다 같은 값이 오므로 가장 새 것을 둔다. */
export type StoredLimits = UsageLimits & { at: string; host: string };
const LIMITS_KEY = "cc.limits";
/** 워크스페이스 이름을 기억해 두는 세션 수(넘으면 오래 전에 넣은 것부터 버린다) */
const MAX_WORKSPACES = 1000;
/** 스냅샷에 없어도 이 시간 안에 소식이 온 세션은 끝내지 않는다 */
const SNAPSHOT_GRACE_MS = 30_000;
/** 상태 파일이 쉬는 상태가 된 뒤 Stop hook 을 기다리는 시간(O-119) */
export const LIVE_IDLE_WAIT_MS = 1_000;

export class CcError extends Error {}

/**
 * 닫으면 하던 일이 깨지는 세션: 권한·질문 카드를 기다림 · 작업 중(백그라운드 에이전트 포함).
 * 막을 까닭(사용자에게 보일 글)을 돌려주고, 닫아도 되면 null. 웹도 같은 조건으로 미리 경고한다(web cc.ts closeWarning).
 */
export function closeBlock(s: Pick<CcSession, "state" | "background">, o: { pendingCards: number }): string | null {
  if (o.pendingCards > 0 || s.state === "needs_attention") return t("coreWork.ccCloseBlockCards");
  if (s.state === "working" || (s.background ?? 0) > 0) return t("coreWork.ccCloseBlockWorking");
  return null;
}

/** 앱에서 모델을 바꿀 때 선택 창에서 본 종류별 줄 이름(「Opus 5.5」) — 모델 바꾸기 시트 버전 표시(11-10) */
export const MODEL_LABELS_KEY = "cc.model.labels";
/** 선택 창의 판 줄 전부(창 순서 — 11-12 판 고르기) */
export const MODEL_ROWS_KEY = "cc.model.rows";

const runningAgents = (s: CcSession): string[] => (s.subagents ?? []).filter((a) => a.state === "running" && AGENT_ID_RE.test(a.id)).map((a) => a.id).slice(-LIVE_SUBAGENTS_MAX);
/** 웹은 20초마다 다시 물어본다 — 한 번 놓쳐도 끊기지 않게 */
const LIVE_WATCH_MS = 60_000;

export class CcService implements RelaySink {
  /** 호스트별 지금 살아 있는 세션의 상태(O-119). relay 가 끊기면 비운다 */
  private readonly liveOf = new Map<string, Map<string, LiveSession>>();
  private readonly repo: Repo;
  private readonly bus: EventBus;
  private readonly hub: RelayHub;
  private readonly approvals: ApprovalService;
  private readonly policy: CcPolicyFile;
  /** 칸 머리 없는 답을 가르는 모델(setDecideAsk) */
  private decideAsk: ((message: string) => Promise<Decision[] | null>) | undefined;
  /** 세션마다 모델에게 묻고 있는 답(digest) */
  private readonly decideAsking = new Map<string, string>();
  /** cc.limits 를 읽어 둔 것(undefined = 아직 안 읽음) */
  private limitsMemo: StoredLimits | null | undefined;
  /**
   * 세션별 herdr 워크스페이스 이름(relay 가 herdr 소식에 붙여 줌, 키 host/sessionId). DB 에 넣지 않는다(2026-10-22 계획) —
   * core 재시작 뒤엔 relay 의 다음 스냅숏(1분 안)까지, 끝난 세션은 계속 폴더 이름으로 보인다.
   */
  private readonly workspaces = new Map<string, string>();
  /** 화면 진행 상태 짧은 캐시(키 host/sessionId/pane). 묻는 중이면 같은 약속을 나눠 쓴다 */
  private readonly liveCache = new Map<string, { promise: Promise<LiveReply>; doneAt: number | null }>();
  /** 명령 목록 캐시(키 host + 세션 폴더). 묻는 중이면 같은 약속을 나눠 쓰고, 실패는 기억하지 않는다 */
  private readonly commandsCache = new Map<string, { promise: Promise<CommandsReply>; doneAt: number | null }>();
  /** 문서 목록 캐시(키 host + 세션 폴더) */
  /** 만료 처리를 이미 한 신뢰 카드(타이머·주기 정리가 겹쳐도 relay 에 한 번만) */
  private readonly trustExpired = new Set<string>();
  /** 카드 맥락·지금 한 줄·흐름·상태 요약을 만드는 haiku 쪽(setAssistant — main.ts 가 CcSummarizer 를 붙인다). 없으면 대신 글만 */
  private assistant: CcAssistant | undefined;
  private readonly contextRetryMs: number;
  private readonly statusWaitMs: number;
  /** 세션 턴이 오류로 끝났을 때(계정 복구 카드 — accounts.ts) */
  private readonly onStopFailure: ((error: string) => void) | undefined;
  private readonly otherMachine: (host: string) => boolean;

  /** 상황 만들기 대기(세션마다 하나 — 새 Stop 이 오면 다시 잰다) */
  private readonly situationTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly situationDelayMs: number;
  /** 결정 칸 머리에 받을 주인 이름 */
  private readonly ownerName: string;
  /** ACP 세션(O-58 — agent 칸이 있는 세션)을 맡는 쪽. 없으면 agent 세션도 Claude 길로 가 「herdr 밖」으로 막힌다 */
  private acp: AcpService | undefined;

  setAcp(a: AcpService): void {
    this.acp = a;
  }

  /** ACP 세션이면 그 세션(맡는 쪽이 있을 때만) */
  private acpOf(host: string, sessionId: string): AcpService | undefined {
    return this.acp && this.repo.getCcSession(host, sessionId)?.agent ? this.acp : undefined;
  }

  /** 목록 한 줄의 모델: Claude 는 마지막 답의 모델, ACP 는 그 에이전트가 알린 지금 모델 이름 */
  private modelFor(s: CcSession, last: Map<string, { model: string; at: string }>): string | null {
    if (s.agent) return s.acp?.models.find((m) => m.id === s.acp?.modelId)?.name ?? s.acp?.modelId ?? null;
    return this.modelOf(s.host, s.sessionId, last);
  }

  constructor(deps: {
    repo: Repo;
    bus: EventBus;
    hub: RelayHub;
    approvals: ApprovalService;
    policy: CcPolicyFile;
    contextRetryMs?: number;
    statusWaitMs?: number;
    situationDelayMs?: number;
    onStopFailure?: (error: string) => void;
    /** 설치해서 붙인 다른 기기인가(O-120 §7). 그 기기의 계정은 다를 수 있어 계정 사용량·로그인 복구에 쓰지 않는다 */
    otherMachine?: (host: string) => boolean;
    /** 결정 칸 머리에 받을 주인 이름(cfg.ownerName — OTTO_OWNER_NAME). 없으면 「사용자」만 */
    ownerName?: string;
  }) {
    this.ownerName = deps.ownerName ?? "사용자"; // i18n-ignore — 결정 칸 머리 정규식에 넣는 한국어 낱말
    this.situationDelayMs = deps.situationDelayMs ?? SITUATION_DELAY_MS;
    this.contextRetryMs = deps.contextRetryMs ?? CONTEXT_RETRY_MS;
    this.statusWaitMs = deps.statusWaitMs ?? STATUS_SUMMARY_WAIT_MS;
    this.onStopFailure = deps.onStopFailure;
    this.otherMachine = deps.otherMachine ?? (() => false);
    this.repo = deps.repo;
    this.bus = deps.bus;
    this.hub = deps.hub;
    this.approvals = deps.approvals;
    this.policy = deps.policy;
    deps.hub.setSink(this);

    this.approvals.register({
      id: ACTION_PERMISSION,
      kind: "write",
      get label() {
        return t("coreWork.ccActPermission");
      },
      hidden: true,
      checkInput: (payload, input) => {
        const p = payload as PermissionPayload;
        if (!p.questions) return null;
        const r = checkAnswers(p.questions, input);
        return r.ok ? null : r.error;
      },
      execute: async (payload, input) => {
        const p = payload as PermissionPayload;
        const answers = p.questions ? checkAnswers(p.questions, input) : undefined;
        if (answers && !answers.ok) throw new CcError(answers.error);
        const a = answers?.ok ? answers.answers : undefined;
        const d = await this.hub.sendDecision(p.host, p.reqId, "allow", undefined, a);
        this.repo.audit("core", d.ok ? "cc.permission.delivered" : "cc.permission.delivery_failed", p.host, {
          reqId: p.reqId,
          behavior: "allow",
          ...(a ? { answers: Object.fromEntries(Object.entries(a).map(([q, v]) => [cut(q, 80), cut(v, 300)])) } : {}),
          ...(d.ok ? {} : { error: d.error }),
        });
        if (!d.ok) throw new CcError(d.error);
        return { text: a ? t("coreWork.ccAnswerDelivered", { answers: Object.values(a).map((v) => cut(v, 60)).join(" / ") }) : t("coreWork.ccAllowDelivered") };
      },
      onDeny: async (a) => {
        const p = a.payload as PermissionPayload;
        const d = await this.hub.sendDecision(p.host, p.reqId, "deny", p.questions ? t("coreWork.ccDenySkipQuestion") : t("coreWork.ccDenied"));
        this.repo.audit("core", d.ok ? "cc.permission.delivered" : "cc.permission.delivery_failed", p.host, { reqId: p.reqId, behavior: "deny", ...(d.ok ? {} : { error: d.error }) });
      },
    });
    this.approvals.register({
      id: ACTION_SEND_PROMPT,
      kind: "write",
      get label() {
        return t("coreWork.ccActSendPrompt");
      },
      execute: async (payload) => {
        const p = payload as SendPromptPayload;
        const r = await this.sendPrompt(p.host, p.sessionId, p.text, "core");
        if (!r.ok) throw new CcError(r.error);
        return { text: t("coreWork.ccSent") };
      },
    });
    this.approvals.register({
      id: ACTION_START_SESSION,
      kind: "write",
      get label() {
        return t("coreWork.ccActStartSession");
      },
      execute: async (payload) => {
        const p = payload as StartSessionPayload;
        const r = await this.startSession(p.host, p.cwd, { prompt: p.prompt, name: p.name }, "core");
        if (!r.ok) throw new CcError(r.error);
        const who = p.name ? t("coreWork.ccQuoted", { name: p.name }) : p.cwd;
        return { text: t("coreWork.ccStartedSession", { who, id: r.sessionId ? ` (session_id: ${r.sessionId})` : "", note: r.note ? ` — ${r.note}` : "" }) };
      },
    });
    this.approvals.register({
      id: ACTION_TRUST,
      kind: "write",
      get label() {
        return t("coreWork.ccActTrust");
      },
      hidden: true,
      execute: (payload) => this.acceptTrust(payload as TrustPayload),
      onDeny: (a) => this.declineTrust(a.payload as TrustPayload, a.id),
    });
    this.approvals.register({
      id: ACTION_DECIDE,
      kind: "write",
      get label() {
        return t("coreWork.ccActDecide");
      },
      hidden: true,
      checkInput: (payload, input) => {
        const p = payload as DecidePayload;
        const r = checkAnswers(p.questions, input);
        if (!r.ok) return r.error;
        return decisionReply(p.decisions, r.answers) ? null : t("coreWork.ccDecideAllLater");
      },
      execute: async (payload, input) => {
        const p = payload as DecidePayload;
        const r = checkAnswers(p.questions, input);
        if (!r.ok) throw new CcError(r.error);
        const text = decisionReply(p.decisions, r.answers);
        if (!text) throw new CcError(t("coreWork.ccNoAnswerToSend"));
        // 사용자가 카드에서 답한 것 — 입력칸으로 보낸 것과 같다(actor me)
        const d = await this.sendPrompt(p.host, p.sessionId, text, "me");
        if (!d.ok) throw new CcError(d.error);
        return { text: t("coreWork.ccAnswersSent", { answers: Object.values(r.answers).map((v) => cut(v, 40)).join(" / ") }) };
      },
    });
    this.approvals.register({
      id: ACTION_RENAME_SESSION,
      kind: "write",
      get label() {
        return t("coreWork.ccActRename");
      },
      execute: async (payload) => {
        const p = payload as RenameSessionPayload;
        const r = await this.renameSession(p.host, p.sessionId, p.name, "core");
        if (!r.ok) throw new CcError(r.error);
        return { text: t("coreWork.ccRenamed", { name: p.name }) };
      },
      // 되돌리기(G1-5, O-14): 앞 이름으로 다시 /rename. 앞 이름이 없던 세션은 이름을 비울 수 없어 되돌릴 수 없음(카드)
      reversible: (payload) => !!(payload as RenameSessionPayload).prevName,
      undo: async (payload) => {
        const p = payload as RenameSessionPayload;
        if (!p.prevName) throw new CcError(t("coreWork.ccNoPrevName"));
        const r = await this.renameSession(p.host, p.sessionId, p.prevName, "core");
        if (!r.ok) throw new CcError(r.error);
        return t("coreWork.ccRenameUndone", { name: p.prevName });
      },
    });
  }

  /** core 시작: 이전 실행에서 남은 권한 요청 카드는 relay 쪽 요청이 이미 사라졌으니 닫는다 */
  recover(): void {
    // 결정 카드는 relay 쪽 기다림이 없어 재시작 뒤에도 답할 수 있다 — 남긴다
    for (const a of this.repo.listPendingCc()) if (a.action !== ACTION_DECIDE) this.approvals.close(a.id, "withdrawn", "core", t("coreWork.ccCloseCoreRestart"));
  }

  // ── 조회 ─────────────────────────────

  sessions(now = Date.now()): (CcSession & { hostConnected: boolean; workspace: string | null; model: string | null; effort: EffortLevel | null; version: string | null })[] {
    const last = this.models();
    return this.repo
      .listCcSessions(new Date(now - ENDED_VISIBLE_MS).toISOString())
      .map((s) => ({ ...s, hostConnected: this.hub.isConnected(s.host), workspace: this.workspaceOf(s.host, s.sessionId), model: this.modelFor(s, last), effort: this.effortOf(s.host, s.sessionId), version: this.versionOf(s.host, s.sessionId) }));
  }

  /** 세션 하나(끝난 지 오래된 것도 — DB 에 있는 대로). 읽기만. */
  session(host: string, sessionId: string): (CcSession & { workspace: string | null; model: string | null; effort: EffortLevel | null; version: string | null }) | undefined {
    const s = this.repo.getCcSession(host, sessionId);
    return s && { ...s, workspace: this.workspaceOf(host, sessionId), model: this.modelFor(s, this.models()), effort: this.effortOf(host, sessionId), version: this.versionOf(host, sessionId) };
  }

  /**
   * 세션 바꾸기 목록(2026-12-10): q 가 없으면 끝나지 않은 것 + days 일 안에 바뀐 것, 있으면 전체(숨긴 것 포함)에서 찾기. 최근 것부터 limit 개.
   * 워크스페이스 이름(core 메모리)이 맞은 세션도 찾기에 든다. 모양은 sessions() 한 줄과 같다.
   */
  findSessions(o: { q?: string; days: number; limit: number }, now = Date.now()): ReturnType<CcService["sessions"]> {
    const q = o.q?.trim().toLowerCase() ?? "";
    const keys = q ? [...this.workspaces].filter(([, name]) => name.toLowerCase().includes(q)).map(([k]) => k) : [];
    const last = this.models();
    return this.repo
      .findCcSessions({ since: new Date(now - o.days * 86_400_000).toISOString(), limit: o.limit, ...(q ? { q, keys } : {}) })
      .map((s) => ({ ...s, hostConnected: this.hub.isConnected(s.host), workspace: this.workspaceOf(s.host, s.sessionId), model: this.modelFor(s, last), effort: this.effortOf(s.host, s.sessionId), version: this.versionOf(s.host, s.sessionId) }));
  }

  /**
   * 세션 권한 모드를 바꾼다(11-10 사용자 「오토모드 켜고 싶어」 — Shift+Tab 돌리기, relay mode-switch.ts). 사용자가 웹에서 직접만. 감사 로그 cc.mode.set(실패 cc.mode.failed).
   * 일하는 중에도 된다(Claude Code 도 턴 도중 Shift+Tab 을 받는다). 권한·질문 창이 떠 있으면 막는다(Shift+Tab 이 창으로 간다).
   */
  async setMode(host: string, sessionId: string, mode: SettableMode, actor: "me"): Promise<ModeReply> {
    const key = `${host}/${sessionId}`;
    const s = this.repo.getCcSession(host, sessionId);
    const fail = (error: string): ModeReply => {
      this.repo.audit(actor, "cc.mode.failed", key, { mode, error });
      return { ok: false, error };
    };
    if (!s) return fail(t("coreWork.ccSessionNotFound"));
    if (s.state === "ended") return fail(t("coreWork.ccSessionEnded"));
    if (!s.viaHerdr || !s.pane) return fail(t("coreWork.ccOutsideHerdrChange"));
    if (s.state === "needs_attention") return fail(t("coreWork.ccWaitingAnswerChange"));
    if (this.switching.has(key)) return fail(t("coreWork.ccAlreadySwitching"));
    this.switching.add(key);
    try {
      const d = await this.hub.setMode(host, s.pane, mode, sessionId);
      if (!d.ok) {
        this.repo.audit(actor, "cc.mode.failed", key, { mode, error: d.error, ...(d.mode ? { now: d.mode } : {}) });
        return d;
      }
      this.repo.audit(actor, "cc.mode.set", key, { title: s.name || s.title || null, pane: s.pane, mode: d.mode, label: MODE_LABEL[d.mode], changed: d.changed });
      return d;
    } finally {
      this.switching.delete(key);
    }
  }

  /** ACP 세션(O-58)의 모델 바꾸기(그 에이전트가 알린 목록에서) */
  setAcpModel(host: string, sessionId: string, modelId: string, actor: "me"): Promise<{ ok: true; model: string; changed: boolean } | { ok: false; error: string }> {
    const acp = this.acpOf(host, sessionId);
    return acp ? acp.setModel(host, sessionId, modelId, actor) : Promise.resolve({ ok: false, error: t("coreWork.ccAcpNotAcp") });
  }

  /** ACP 세션(O-58)의 모드 바꾸기 */
  setAcpMode(host: string, sessionId: string, modeId: string, actor: "me"): Promise<{ ok: true; mode: string; changed: boolean } | { ok: false; error: string }> {
    const acp = this.acpOf(host, sessionId);
    return acp ? acp.setMode(host, sessionId, modeId, actor) : Promise.resolve({ ok: false, error: t("coreWork.ccAcpNotAcp") });
  }

  // ── 모델(11-10 사용자 「코드 세션에서 모델 변경」 — 그 세션만, @otto/shared cc-model.ts) ──
  /** 앱에서 바꾼 결과(core 가 켜져 있는 동안만 — 재시작 뒤엔 마지막 답의 모델로) */
  private readonly switched = new Map<string, { model: string; at: string }>();
  /** 상태줄이 알린 지금 모델(12-22 — relay usage model). 앱에서 바꾼 것보다 늦으면 이것. core 재시작 뒤에도 상태줄이 다시 그려지면 채워진다 */
  private readonly liveModels = new Map<string, { model: string; at: string }>();
  /** 바꾸는 중인 세션(같은 세션에 겹쳐 보내지 않는다) */
  private readonly switching = new Set<string>();
  /** 세션마다 마지막 답(본 대화, 서브 에이전트 빼고)의 모델 ID — main.ts 가 cc_tokens(TokenStore.lastModels)로 채운다 */
  private lastModels: (() => Map<string, { model: string; at: string }>) | undefined;
  setModelSource(f: NonNullable<CcService["lastModels"]>, ids?: () => string[]): void {
    this.lastModels = f;
    this.modelCache = undefined;
    if (ids) this.modelIds = ids;
  }
  /**
   * lastModels 를 MODEL_CACHE_MS 동안 받아 둔다(C1-2). 한 번이 cc_tokens 14일치 GROUP BY(운영 4만 줄에 약 30ms)라
   * 보고판·브리핑이 세션마다 session()/sessions() 를 부르면 요청 하나에 수백 ms~2초씩 이벤트 루프를 막았다.
   * 앱에서 바꾼 모델(switched)은 따로 먼저 보므로 받아 둔 값이 늦어도 바꾼 결과는 바로 보인다.
   */
  private modelCache: { at: number; map: Map<string, { model: string; at: string }> } | undefined;
  private models(): Map<string, { model: string; at: string }> {
    if (!this.lastModels) return new Map();
    const t = Date.now();
    if (this.modelCache && t - this.modelCache.at >= 0 && t - this.modelCache.at < MODEL_CACHE_MS) return this.modelCache.map;
    const map = this.lastModels();
    this.modelCache = { at: t, map };
    return map;
  }
  /** 요즘 본 모델 ID 들(TokenStore.recentModelIds) — 시트 버전의 바탕 */
  private modelIds: (() => string[]) | undefined;

  /**
   * 모델 바꾸기 시트에 보일 종류별 이름(「Opus 5.5」 — 11-10 사용자 「모델 버전도 표시해줘야지」).
   * 앱에서 바꿀 때 Claude Code 선택 창에서 본 줄 이름(kv cc.model.labels)이 먼저, 없으면 cc_tokens 에서 본 가장 높은 판. 둘 다 없으면 그 종류는 빠진다(웹은 「Opus」 만).
   */
  modelVersions(): Partial<Record<ModelFamily, string>> {
    const fromTokens = newestLabels(this.modelIds?.() ?? []);
    let learned: Partial<Record<ModelFamily, string>> = {};
    try {
      learned = JSON.parse(this.repo.getKv(MODEL_LABELS_KEY) ?? "{}") as Partial<Record<ModelFamily, string>>;
    } catch {
      learned = {};
    }
    const out: Partial<Record<ModelFamily, string>> = {};
    for (const f of MODEL_FAMILIES) {
      const v = learned[f] ?? fromTokens[f];
      if (v) out[f] = v;
    }
    return out;
  }

  /** 선택 창의 판 줄 전부(「Opus 5.5」·「Fable 5.2」·「Fable 5.1」… 창 순서) — 앱에서 한 번이라도 바꾼 뒤에 안다. 모르면 빈 목록(웹은 종류 넷) */
  modelRows(): string[] {
    try {
      const v = JSON.parse(this.repo.getKv(MODEL_ROWS_KEY) ?? "[]") as unknown;
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!familyOf(x)) : [];
    } catch {
      return [];
    }
  }
  /** relay 가 판 이름 고르기(cc.model.label)를 아는 호스트가 하나라도 있나 — 웹이 판 줄을 보일지 */
  modelRowsPickable(): boolean {
    return this.hosts().some((h) => h.connected && this.hub.hasCap(h.name, CAP_MODEL_LABEL));
  }

  /** 선택 창에서 본 줄 이름을 기억(종류가 맞는 것만) */
  private learnModelLabels(labels: readonly string[]): void {
    let cur: Partial<Record<ModelFamily, string>> = {};
    try {
      cur = JSON.parse(this.repo.getKv(MODEL_LABELS_KEY) ?? "{}") as Partial<Record<ModelFamily, string>>;
    } catch {
      cur = {};
    }
    for (const l of labels) {
      const f = familyOf(l);
      if (f && /^\S+ \d+(\.\d+)?$/.test(l.trim())) cur[f] = l.trim();
    }
    this.repo.setKv(MODEL_LABELS_KEY, JSON.stringify(cur));
  }

  /** 지금 모델 화면 이름: 앱에서 바꾼 것과 마지막 답의 모델 중 늦은 것. 모르면 null */
  private modelOf(host: string, sessionId: string, last: Map<string, { model: string; at: string }>): string | null {
    const key = `${host}/${sessionId}`;
    // 앱에서 바꾼 것 · 상태줄이 알린 것 · 마지막 답의 모델 가운데 가장 늦은 것(12-22 — core 재시작 뒤 바꾼 모델이 5.5 로 보였다)
    const t = last.get(key);
    const tok = t ? modelLabel(t.model) : null;
    const cands = [this.switched.get(key), this.liveModels.get(key), t && tok ? { model: tok, at: t.at } : undefined].filter((x): x is { model: string; at: string } => !!x);
    return cands.reduce<{ model: string; at: string } | null>((a, b) => (!a || b.at > a.at ? b : a), null)?.model ?? null;
  }

  /**
   * 세션 모델을 그 세션만 바꾼다(사용자가 웹에서 직접만 — OTTO에게는 주지 않는다). 감사 로그 cc.model.set(실패 cc.model.failed).
   * 쉬는 세션만: 일하는 중이면 선택 창이 아니라 다음 차례로 줄 서고, 권한·질문 창이 떠 있으면 글이 그 답으로 읽힐 수 있다.
   */
  async setModel(host: string, sessionId: string, family: ModelFamily, actor: "me", label?: string): Promise<ModelReply> {
    const key = `${host}/${sessionId}`;
    const s = this.repo.getCcSession(host, sessionId);
    const fail = (error: string): ModelReply => {
      this.repo.audit(actor, "cc.model.failed", key, { family, ...(label ? { label } : {}), error });
      return { ok: false, error };
    };
    if (label && familyOf(label) !== family) return fail(t("coreWork.ccLabelFamilyMismatch"));
    if (!s) return fail(t("coreWork.ccSessionNotFound"));
    if (s.state === "ended") return fail(t("coreWork.ccSessionEnded"));
    if (!s.viaHerdr || !s.pane) return fail(t("coreWork.ccOutsideHerdrChange"));
    if (s.state === "needs_attention") return fail(t("coreWork.ccWaitingAnswerChange"));
    if (s.state === "working") return fail(t("coreWork.ccWorkingChange"));
    if (this.switching.has(key)) return fail(t("coreWork.ccAlreadySwitchingModel"));
    this.switching.add(key);
    try {
      const d = await this.hub.setModel(host, s.pane, family, label, sessionId);
      // 옛 판으로 떠 있는 세션은 새 모델 줄이 없다(12-22 사용자 「오토앱 세션에서 모델이 안바껴」 — 2.1.353 세션에 Opus 5.6) → 업데이트하라고 알린다
      if (!d.ok) return fail(label && this.sessionOutdated(host, sessionId) ? t("coreWork.ccModelNeedsUpdate", { error: d.error, version: this.versionOf(host, sessionId) ?? "", installed: this.installOf(host)?.installed ?? "" }) : d.error);
      this.switched.set(key, { model: d.model, at: new Date().toISOString() });
      this.learnModelLabels([...(d.labels ?? []), d.model]);
      if (d.rows?.length) this.repo.setKv(MODEL_ROWS_KEY, JSON.stringify(d.rows));
      this.repo.audit(actor, "cc.model.set", key, { title: s.name || s.title || null, pane: s.pane, family, ...(label ? { label } : {}), model: d.model, changed: d.changed });
      this.bus.publish("cc.session_updated", { host, sessionId, state: s.state, prevState: s.state, model: true });
      return d;
    } finally {
      this.switching.delete(key);
    }
  }

  /** 세션마다 지금 effort(11-12): 상태줄(relay usage effort)과 앱에서 바꾼 결과 중 늦은 것. core 가 켜져 있는 동안만 */
  private readonly efforts = new Map<string, { level: EffortLevel; at: string }>();
  /** effort 를 바꾸는 중인 세션 */
  private readonly effortSwitching = new Set<string>();

  /** 지금 effort(모르면 null — 옛 relay·상태줄이 아직 안 옴) */
  effortOf(host: string, sessionId: string): EffortLevel | null {
    return this.efforts.get(`${host}/${sessionId}`)?.level ?? null;
  }

  /** 새 값이 더 늦으면 바꾸고, 단계가 바뀌었으면 true */
  private noteEffort(host: string, sessionId: string, level: EffortLevel, at: string): boolean {
    const key = `${host}/${sessionId}`;
    const cur = this.efforts.get(key);
    if (cur && cur.at > at) return false;
    this.efforts.set(key, { level, at });
    return cur?.level !== level;
  }

  /**
   * 세션 effort 를 그 세션만 바꾼다(11-12 사용자 「세션 별로 effort 설정」 — 사용자가 웹에서 직접만, OTTO에게는 주지 않는다). 감사 로그 cc.effort.set(실패 cc.effort.failed).
   * 모델과 같은 규칙: 쉬는 세션만(일하는 중이면 /effort 가 다음 차례로 줄 서고, 권한·질문 창이 떠 있으면 글이 그 답으로 읽힐 수 있다).
   */
  async setEffort(host: string, sessionId: string, level: EffortLevel, actor: "me"): Promise<EffortReply> {
    const key = `${host}/${sessionId}`;
    const s = this.repo.getCcSession(host, sessionId);
    const fail = (error: string): EffortReply => {
      this.repo.audit(actor, "cc.effort.failed", key, { level, error });
      return { ok: false, error };
    };
    if (!s) return fail(t("coreWork.ccSessionNotFound"));
    if (s.state === "ended") return fail(t("coreWork.ccSessionEnded"));
    if (!s.viaHerdr || !s.pane) return fail(t("coreWork.ccOutsideHerdrChange"));
    if (s.state === "needs_attention") return fail(t("coreWork.ccWaitingAnswerChange"));
    if (s.state === "working") return fail(t("coreWork.ccWorkingChange"));
    if (this.effortSwitching.has(key) || this.switching.has(key)) return fail(t("coreWork.ccAlreadySwitchingEffort"));
    this.effortSwitching.add(key);
    try {
      const d = await this.hub.setEffort(host, s.pane, level, sessionId);
      if (!d.ok) return fail(d.error);
      this.noteEffort(host, sessionId, d.level, new Date().toISOString());
      // 앱에서 그 세션만 바꾼 단계 — 세션 업데이트 뒤 이것만 다시 맞춘다(core 가 다시 떠도 남게 kv)
      this.repo.setKv(`${EFFORT_PIN_KEY}:${key}`, d.level);
      this.repo.audit(actor, "cc.effort.set", key, { title: s.name || s.title || null, pane: s.pane, level: d.level, changed: d.changed });
      this.bus.publish("cc.session_updated", { host, sessionId, state: s.state, prevState: s.state, effort: true });
      return d;
    } finally {
      this.effortSwitching.delete(key);
    }
  }

  /** 세션의 herdr 워크스페이스 이름(모르면 null — 옛 relay·herdr 밖 세션·core 재시작 뒤 끝난 세션). 보일 때는 shared workspaceName 으로 폴더 이름까지. */
  workspaceOf(host: string, sessionId: string): string | null {
    return this.workspaces.get(`${host}/${sessionId}`) ?? null;
  }

  /** 사람에게 보일 세션 이름("momo · main" — shared sessionDisplayName) */
  displayName(s: CcSession): string {
    return sessionDisplayName({ ...s, workspace: this.workspaceOf(s.host, s.sessionId) });
  }

  /** relay 가 알려 준 워크스페이스 이름을 기억한다. 바뀌었으면 true */
  private rememberWorkspace(host: string, sessionId: string, workspace: string | undefined): boolean {
    const key = `${host}/${sessionId}`;
    const before = this.workspaces.get(key);
    const next = workspace?.trim() || undefined;
    if (before === next) return false;
    if (next) {
      this.workspaces.delete(key);
      this.workspaces.set(key, next);
      if (this.workspaces.size > MAX_WORKSPACES) this.workspaces.delete(this.workspaces.keys().next().value!);
    } else this.workspaces.delete(key);
    return true;
  }

  hosts() {
    return this.repo.listHosts().map((h) => ({ ...h, connected: this.hub.isConnected(h.name), claude: this.installOf(h.name) }));
  }

  // ── Claude Code 판·세션 업데이트(11-12 사용자 「OTTO앱에서는 업데이트를 못하니 페이블 5.2 모델을 고를 수가 없어」) ──
  /** 세션마다 쓰는 Claude Code 판(상태줄 version — core 가 켜져 있는 동안만) */
  private readonly versions = new Map<string, string>();
  versionOf(host: string, sessionId: string): string | null {
    return this.versions.get(`${host}/${sessionId}`) ?? null;
  }
  /** 호스트의 설치 판(relay cc.install — kv 에 남겨 core 를 다시 켜도 보임) */
  private installMemo = new Map<string, ClaudeInstallInfo | null>();
  installOf(host: string): ClaudeInstallInfo | null {
    if (this.installMemo.has(host)) return this.installMemo.get(host)!;
    let v: ClaudeInstallInfo | null = null;
    try {
      const raw = this.repo.getKv(`${INSTALL_KEY}:${host}`);
      v = raw ? (JSON.parse(raw) as ClaudeInstallInfo) : null;
    } catch {
      v = null;
    }
    this.installMemo.set(host, v);
    return v;
  }
  install(host: string, m: Extract<RelayToCore, { t: "cc.install" }>): void {
    const next: ClaudeInstallInfo = { installed: m.installed, latest: m.latest, way: m.way, at: m.at };
    const prev = this.installOf(host);
    this.installMemo.set(host, next);
    this.repo.setKv(`${INSTALL_KEY}:${host}`, JSON.stringify(next));
    if (prev?.installed !== next.installed || prev?.latest !== next.latest) this.bus.publish("cc.host_updated", { host, connected: this.hub.isConnected(host) });
  }
  /** 이 세션이 호스트에 설치된 판보다 낮은 판으로 떠 있나(둘 다 알 때만) */
  sessionOutdated(host: string, sessionId: string): boolean {
    return isOlder(this.versionOf(host, sessionId), this.installOf(host)?.installed);
  }
  /** 다시 띄우는 중인 세션(겹쳐 보내지 않는다) */
  private readonly restarting = new Set<string>();

  /**
   * 세션 업데이트: 쉬는 herdr 세션을 /exit 로 끝내고 같은 칸에서 `claude --resume <세션>` 으로 새 판으로 다시 띄운다(relay restart-session.ts).
   * 사용자가 웹에서 직접만 — 승인 카드 없이, 감사 로그 cc.session.restart(실패 cc.session.restart_failed). 일하는 중·답 기다림이면 하지 않는다.
   * mode 를 주면 그 권한 모드로 다시 연다(Shift+Tab 으로 못 가는 계획 모드). 아니면 권한 모드는 relay 가 되돌리고, 그 세션만 바꾼 모델·effort(switched·efforts)는 여기서 다시 맞춘다(실패해도 업데이트는 성공 — note 에 적음).
   */
  async restartSession(host: string, sessionId: string, actor: "me", mode?: SettableMode): Promise<RestartReply & { ok: true; restored?: { model?: string; effort?: EffortLevel }; sessionId: string } | (RestartReply & { ok: false })> {
    const key = `${host}/${sessionId}`;
    const s = this.repo.getCcSession(host, sessionId);
    const fail = (error: string): RestartReply & { ok: false } => {
      this.repo.audit(actor, "cc.session.restart_failed", key, { error });
      return { ok: false, error };
    };
    if (!s) return fail(t("coreWork.ccSessionNotFound"));
    if (s.state === "ended") return fail(t("coreWork.ccSessionEnded"));
    if (!s.viaHerdr || !s.pane) return fail(t("coreWork.ccOutsideHerdrRestart"));
    if (s.state === "needs_attention") return fail(t("coreWork.ccWaitingAnswerDo"));
    if (s.state === "working") return fail(t("coreWork.ccWorkingDo"));
    if (this.repo.listPendingCc(host).some((a) => (a.payload as Partial<PermissionPayload>).sessionId === sessionId)) return fail(t("coreWork.ccPendingCardDo"));
    if (this.restarting.has(key) || this.switching.has(key) || this.effortSwitching.has(key)) return fail(t("coreWork.ccAlreadySwitchingSession"));
    this.restarting.add(key);
    const wasVersion = this.versionOf(host, sessionId);
    const wantModel = this.switched.get(key);
    // 다시 맞출 effort 는 사용자가 앱에서 그 세션만 바꾼 것이고 지금도 그 단계일 때만(11-18 사용자 「/effort 보낸 적이 없는데 마지막 명령이 /effort」 —
    // 전에는 상태줄이 알려 준 단계까지 다 다시 보내서, 업데이트한 세션마다 기록 끝에 /effort 가 남았다)
    const pinned = this.repo.getKv(`${EFFORT_PIN_KEY}:${key}`);
    const nowEffort = this.efforts.get(key);
    const wantEffort = pinned && nowEffort?.level === pinned ? nowEffort : undefined;
    try {
      const d = await this.hub.restartSession(host, s.pane, sessionId, mode);
      if (!d.ok) return fail(d.error);
      if (d.version) this.versions.set(key, d.version);
      // 그 세션만 바꾼 모델·effort 는 다시 뜨면 기본값으로 돌아간다 → 다시 맞춘다
      const restored: { model?: string; effort?: EffortLevel } = {};
      const notes: string[] = d.note ? [d.note] : [];
      const fam = wantModel ? familyOf(wantModel.model) : null;
      if (fam) {
        const r = await this.hub.setModel(host, s.pane, fam, this.hub.hasCap(host, CAP_MODEL_LABEL) ? wantModel!.model : undefined, sessionId);
        if (r.ok) {
          restored.model = r.model;
          this.switched.set(key, { model: r.model, at: new Date().toISOString() });
        } else notes.push(t("coreWork.ccRestoreModelFailed", { model: wantModel!.model, error: r.error }));
      }
      if (wantEffort) {
        const r = await this.hub.setEffort(host, s.pane, wantEffort.level, sessionId);
        if (r.ok) {
          restored.effort = r.level;
          this.efforts.set(key, { level: r.level, at: new Date().toISOString() });
        } else notes.push(t("coreWork.ccRestoreEffortFailed", { level: wantEffort.level, error: r.error }));
      }
      this.repo.audit(actor, "cc.session.restart", key, { title: s.name || s.title || null, pane: s.pane, from: wasVersion, to: d.version ?? null, mode: d.mode ?? null, modeRestored: d.modeRestored ?? null, restored, ...(notes.length ? { notes } : {}) });
      this.bus.publish("cc.session_updated", { host, sessionId, state: s.state, prevState: s.state, model: true });
      const { note: _n, ...rest } = d;
      return { ...rest, sessionId, ...(Object.keys(restored).length ? { restored } : {}), ...(notes.length ? { note: notes.join(" · ") } : {}) };
    } finally {
      this.restarting.delete(key);
    }
  }

  /** 호스트의 Claude Code 설치 판 올리기(npm -g — relay). 사용자가 웹에서 직접 누른 것이 승인, 감사 로그 cc.install.update */
  async updateInstall(host: string, actor: "me"): Promise<InstallUpdateReply> {
    const before = this.installOf(host);
    if (!this.hub.isConnected(host)) return { ok: false, error: t("coreWork.ccRelayNotConnected", { host }) };
    const r = await this.hub.updateInstall(host);
    this.repo.audit(actor, r.ok ? "cc.install.update" : "cc.install.update_failed", host, { from: before?.installed ?? null, ...(r.ok ? { to: r.installed ?? null } : { error: r.error }) });
    if (r.ok && r.installed && before) this.install(host, { t: "cc.install", at: new Date().toISOString(), installed: r.installed, latest: before.latest, way: before.way });
    return r;
  }

  // ── 프롬프트 전송 ─────────────────────────────

  /**
   * 세션에 프롬프트(글·사진·PDF)를 보낸다. actor: me(보드에서 직접) / core(OTTO 카드 승인 후 실행)
   * 감사 로그에는 사진 장수, PDF 이름·크기(바이트)만 남긴다(내용은 남기지 않음).
   */
  async sendPrompt(host: string, sessionId: string, text: string, actor: CcActor, images: PromptImage[] = [], files: PromptFile[] = []): Promise<Delivery> {
    const acp = this.acpOf(host, sessionId);
    if (acp) return acp.sendPrompt(host, sessionId, text, actor, images, files.length);
    const s = this.repo.getCcSession(host, sessionId);
    const attached = {
      ...(images.length ? { images: images.length } : {}),
      ...(files.length ? { files: files.map((f) => ({ name: f.name, ...(f.mime ? { mime: f.mime } : {}), size: b64Bytes(f.data) })) } : {}),
    };
    const fail = (error: string): Delivery => {
      this.repo.audit(actor, "cc.prompt.failed", `${host}/${sessionId}`, { text: cut(text, 500), ...attached, error });
      return { ok: false, error };
    };
    if (!text.trim() && images.length === 0 && files.length === 0) return fail(t("coreWork.ccNothingToSend"));
    if (!s) return fail(t("coreWork.ccSessionNotFound"));
    if (s.state === "ended") return fail(t("coreWork.ccSessionEnded"));
    if (!s.viaHerdr || !s.pane) return fail(t("coreWork.ccOutsideHerdrSend"));
    const d = await this.hub.sendPrompt(host, s.pane, text, images, files, sessionId);
    if (!d.ok) return fail(d.error);
    this.repo.audit(actor, "cc.prompt.sent", `${host}/${sessionId}`, { title: s.name || s.title, pane: s.pane, text: cut(text, 2000), ...attached });
    // OTTO가 시킨 일 → 이 세션의 소식(끝남·막힘)은 OTTO가 사용자에게 보고한다(momo/reporter.ts)
    if (actor === "core") this.bus.publish("cc.managed", { host, sessionId, why: "prompt" });
    return d;
  }

  /**
   * 세션이 하던 일을 멈춘다(Claude Code 에 Esc 한 번). 사용자가 웹에서 직접만 — OTTO에게는 주지 않는다.
   * 상태는 herdr 가 쉬는 중으로 알려 오면 바뀐다.
   */
  async interruptSession(host: string, sessionId: string, actor: "me"): Promise<Delivery> {
    const acp = this.acpOf(host, sessionId);
    if (acp) return acp.interrupt(host, sessionId, actor);
    const s = this.repo.getCcSession(host, sessionId);
    const fail = (error: string): Delivery => {
      this.repo.audit(actor, "cc.interrupt.failed", `${host}/${sessionId}`, { error });
      return { ok: false, error };
    };
    if (!s) return fail(t("coreWork.ccSessionNotFound"));
    if (s.state === "ended") return fail(t("coreWork.ccSessionEnded"));
    if (!s.viaHerdr || !s.pane) return fail(t("coreWork.ccOutsideHerdrStop"));
    const d = await this.hub.interrupt(host, s.pane, sessionId);
    if (!d.ok) return fail(d.error);
    this.repo.audit(actor, "cc.interrupt.sent", `${host}/${sessionId}`, { title: s.name || s.title, pane: s.pane, state: s.state });
    return d;
  }

  /** 닫으면 안 되는 까닭(없으면 null). 웹에서 확인 대화를 띄우기 전에도 쓴다. */
  closeCheck(host: string, sessionId: string): string | null {
    const acp = this.acpOf(host, sessionId);
    if (acp) return acp.closeCheck(host, sessionId);
    const s = this.repo.getCcSession(host, sessionId);
    if (!s) return t("coreWork.ccSessionNotFound");
    if (s.state === "ended") return t("coreWork.ccAlreadyEnded");
    if (!s.viaHerdr || !s.pane) return t("coreWork.ccOutsideHerdrClose");
    const pendingCards = this.repo.listPendingCc(host).filter((a) => (a.payload as Partial<PermissionPayload>).sessionId === sessionId).length;
    return closeBlock(s, { pendingCards });
  }

  /**
   * 세션 닫기: 쉬고 있는 세션에 /exit 를 보내 Claude Code 가 스스로 끝나게 한다(relay close-session.ts — 프로세스를 죽이지 않는다).
   * 카드 기다림·작업 중이면 보내지 않는다(closeBlock). 사용자가 웹에서 확인한 뒤에만 — OTTO에게는 주지 않는다.
   * 끝나면 목록에서 바로 "끝남"으로(SessionEnd hook 도 곧 온다).
   */
  async closeSession(host: string, sessionId: string, actor: "me"): Promise<ExitReply> {
    const acp = this.acpOf(host, sessionId);
    if (acp) return acp.close(host, sessionId, actor);
    const s = this.repo.getCcSession(host, sessionId);
    const fail = (error: string): ExitReply => {
      this.repo.audit(actor, "cc.session.close_failed", `${host}/${sessionId}`, { error });
      return { ok: false, error };
    };
    const blocked = this.closeCheck(host, sessionId);
    if (blocked || !s?.pane) return fail(blocked ?? t("coreWork.ccSessionNotFound"));
    const r = await this.hub.exitSession(host, s.pane, sessionId);
    if (!r.ok) return fail(r.error);
    this.repo.audit(actor, "cc.session.closed", `${host}/${sessionId}`, { title: s.name || s.title, pane: s.pane, tabClosed: r.tabClosed, ...(r.note ? { note: r.note } : {}) });
    const now = this.repo.getCcSession(host, sessionId);
    if (now) this.put(endSession(now, new Date().toISOString()));
    return r;
  }

  /**
   * 목록에서 지우기(계약 5): 끝난 세션만 목록에서 숨긴다(DB 행·Claude Code 기록 파일은 그대로, 다시 살아나면 다시 보인다).
   * 사용자가 웹에서만. 감사 로그에 남는다.
   */
  hideSession(host: string, sessionId: string, actor: "me"): { ok: true } | { ok: false; error: string; status: 404 | 409 } {
    const s = this.repo.getCcSession(host, sessionId);
    const fail = (error: string, status: 404 | 409) => {
      this.repo.audit(actor, "cc.session.hide_failed", `${host}/${sessionId}`, { error });
      return { ok: false as const, error, status };
    };
    if (!s) return fail(t("coreWork.ccSessionNotFound"), 404);
    if (s.state !== "ended") return fail(t("coreWork.ccHideOnlyEnded"), 409);
    if (!this.repo.hideCcSession(host, sessionId)) return fail(t("coreWork.ccAlreadyHidden"), 409);
    this.repo.audit(actor, "cc.session.hidden", `${host}/${sessionId}`, { title: s.name || s.title || null, cwd: s.cwd, endedAt: s.endedAt });
    // 웹은 cc.session_updated 를 받으면 목록을 다시 읽는다(새 이벤트 이름을 만들지 않음)
    this.bus.publish("cc.session_updated", { host, sessionId, state: s.state, prevState: s.state, hidden: true });
    return { ok: true };
  }

  /**
   * 상태 문서(계약 4): 세션 폴더(core 가 아는 cwd)의 CURRENT.md, 없으면 HANDOFF.md. 읽기만 — 감사 로그에 남기지 않는다.
   * summary(G8): 문서의 「## 요약」 칸(3줄까지)이 있으면 그 글, 없으면 haiku 3줄(문서 mtime 이 바뀔 때만 새로 만들어 저장).
   */
  async statusDoc(host: string, sessionId: string): Promise<SessionStatusDocReply> {
    const s = this.repo.getCcSession(host, sessionId);
    if (!s) return { ok: false, noSession: true, error: t("coreWork.ccSessionNotFound") };
    if (!s.cwd || !s.cwd.startsWith("/")) return { ok: false, error: t("coreWork.ccNoCwd") };
    const r = await this.hub.statusDoc(host, s.cwd);
    if (!r.ok) return r;
    return { ...r, summary: r.doc ? await this.docSummary(host, r.doc) : null };
  }

  /** 상태 문서 요약: 「## 요약」 칸, 없으면 haiku 3줄(저장, mtime 이 바뀔 때만 새로). 세션 상태 문서와 /api/projects(홈 보고판)가 같이 쓴다 */
  async docSummary(host: string, doc: { path: string; text: string; mtime: string }): Promise<StatusSummary | null> {
    const own = docSummaryLines(doc.text);
    if (own) return { lines: own, source: "doc", at: doc.mtime };
    const saved = this.repo.getCcStatusSummary(host, doc.path);
    const old: StatusSummary | null = saved ? { lines: saved.lines, source: "haiku", at: saved.at } : null;
    if ((saved && saved.mtime === doc.mtime) || !this.assistant) return old;
    let timer: NodeJS.Timeout | undefined;
    const fresh = await Promise.race([
      this.assistant.statusSummary(host, doc.path, doc.text, doc.mtime).catch(() => null),
      new Promise<null>((res) => {
        timer = setTimeout(() => res(null), this.statusWaitMs);
      }),
    ]);
    clearTimeout(timer);
    return fresh ?? old;
  }

  /** 흐름 기록(G6, 오래된 것부터 최근 30). 모르는 세션이면 undefined */
  timeline(host: string, sessionId: string): TimelineItem[] | undefined {
    if (!this.repo.getCcSession(host, sessionId)) return undefined;
    return this.repo.listCcTimeline(host, sessionId, TIMELINE_KEEP);
  }

  /** 카드 맥락·지금 한 줄·흐름·상태 요약을 만들 haiku 쪽(main.ts 가 CcSummarizer 를 붙인다) */
  setAssistant(a: CcAssistant): void {
    this.assistant = a;
  }

  /**
   * 화면 진행 상태(1차 A+C): 세션 pane 의 Claude Code 화면을 relay 가 읽어 푼 값. 읽기만 — 성공은 감사 로그·로그에 남기지 않는다(1~2초마다 옴).
   * 끝난 세션·herdr 밖 세션은 notFound. 같은 세션을 0.5초 안에 다시 물으면(또는 묻는 중이면) 지난 값을 준다.
   */
  live(host: string, sessionId: string, now = Date.now()): Promise<SessionLiveReply> {
    const s = this.repo.getCcSession(host, sessionId);
    if (!s) return Promise.resolve({ ok: false, notFound: true, error: t("coreWork.ccSessionNotFound") });
    if (s.state === "ended") return Promise.resolve({ ok: false, notFound: true, error: t("coreWork.ccSessionEnded") });
    // ACP 세션(O-58): 화면이 없으니 relay 가 알린 세션 값으로
    if (s.agent && this.acp) return Promise.resolve({ ok: true, live: acpLive(s, now) });
    if (!s.viaHerdr || !s.pane) return Promise.resolve({ ok: false, notFound: true, error: t("coreWork.ccOutsideHerdrLive") });
    // 실행 중 서브 에이전트의 지금 도구도 relay 가 읽게(G7 — 옛 relay 는 이 칸을 버린다)
    // relay 스키마에 맞지 않는 id 가 하나라도 있으면 명령 전체가 버려지므로 모양을 먼저 거른다
    const agents = runningAgents(s);
    const key = `${host}/${sessionId}/${s.pane}/${agents.join(",")}`;
    const hit = this.liveCache.get(key);
    if (hit && (hit.doneAt === null || now - hit.doneAt < LIVE_CACHE_MS)) return hit.promise;
    // 오래된 칸은 가끔 치운다(세션 수만큼만 남는다)
    if (this.liveCache.size > 200) for (const [k, v] of this.liveCache) if (v.doneAt !== null && now - v.doneAt >= LIVE_CACHE_MS) this.liveCache.delete(k);
    const entry: { promise: Promise<LiveReply>; doneAt: number | null } = { promise: Promise.resolve({ ok: false, error: "" }), doneAt: null };
    entry.promise = this.hub.live(host, s.pane, { sessionId, agents }).then((r) => {
      entry.doneAt = Date.now();
      return r;
    });
    this.liveCache.set(key, entry);
    return entry.promise;
  }

  /**
   * 그 세션의 진행 상태를 바뀔 때마다 받는다(O-120 — 지킴이 칸이고 relay 가 알 때만 true). LIVE_WATCH_MS 동안이고, 웹이 물어볼 때마다 이어진다.
   * 온 것은 기록하지 않고 붙어 있는 화면에만 지나가는 소식(cc.live)으로 보낸다.
   */
  watchLive(host: string, sessionId: string): boolean {
    const s = this.repo.getCcSession(host, sessionId);
    if (!s?.pane || s.state === "ended" || s.agent || !isKeeperPane(s.pane)) return false;
    const agents = runningAgents(s);
    return this.hub.sendTerm(host, { t: "live.watch", pane: s.pane, sessionId, ...(agents.length ? { agents } : {}), ttlMs: LIVE_WATCH_MS });
  }

  livePush(host: string, sessionId: string, live: LiveState): void {
    this.bus.pass("cc.live", { host, sessionId, live });
  }

  /**
   * 슬래시 명령 목록(2차 B): 내장 7개 + 장비의 사용자·프로젝트 명령·스킬(relay 가 세션 폴더 기준으로 읽은 이름·설명·인자 안내).
   * 세션 폴더는 core 가 아는 값만 보낸다(웹 값 아님). 같은 호스트·폴더는 60초 기억한다. 읽기만 — 감사 로그 없음.
   */
  async commands(host: string, sessionId: string, now = Date.now()): Promise<SessionCommandsReply> {
    const s = this.repo.getCcSession(host, sessionId);
    if (!s) return { ok: false, notFound: true, error: t("coreWork.ccSessionNotFound") };
    if (s.state === "ended") return { ok: false, notFound: true, error: t("coreWork.ccSessionEnded") };
    // ACP 세션(O-58): 에이전트가 알린 명령만(Claude 내장 명령은 그 에이전트에 없다)
    if (s.agent && this.acp) return { ok: true, items: acpCommands(s) };
    if (!s.cwd || !s.cwd.startsWith("/")) return { ok: false, noCwd: true, error: t("coreWork.ccNoCwd") };
    const key = `${host}\n${s.cwd}`;
    const hit = this.commandsCache.get(key);
    let entry = hit && (hit.doneAt === null || now - hit.doneAt < COMMANDS_CACHE_MS) ? hit : undefined;
    if (!entry) {
      if (this.commandsCache.size > 200) for (const [k, v] of this.commandsCache) if (v.doneAt !== null && now - v.doneAt >= COMMANDS_CACHE_MS) this.commandsCache.delete(k);
      const e: { promise: Promise<CommandsReply>; doneAt: number | null } = { promise: Promise.resolve({ ok: false, error: "" }), doneAt: null };
      e.promise = this.hub.commands(host, s.cwd).then((r) => {
        e.doneAt = Date.now();
        if (!r.ok && this.commandsCache.get(key) === e) this.commandsCache.delete(key);
        return r;
      });
      this.commandsCache.set(key, e);
      entry = e;
    }
    const r = await entry.promise;
    return r.ok ? { ok: true, items: mergeCommands(r.items) } : r;
  }

  /** 파일 탭·대표 이미지가 읽을 세션 폴더(core 가 아는 cwd). 모르는·끝난 세션은 notFound, 폴더를 모르면 noCwd */
  docsCwd(host: string, sessionId: string): { ok: true; cwd: string } | { ok: false; notFound: true; error: string } | { ok: false; noCwd: true; error: string } {
    const s = this.repo.getCcSession(host, sessionId);
    if (!s) return { ok: false, notFound: true, error: t("coreWork.ccSessionNotFound") };
    if (s.state === "ended") return { ok: false, notFound: true, error: t("coreWork.ccSessionEnded") };
    if (!s.cwd || !s.cwd.startsWith("/")) return { ok: false, noCwd: true, error: t("coreWork.ccNoCwd") };
    return { ok: true, cwd: s.cwd };
  }

  /**
   * 세션 메모 파일(11-26 — .momo/memos 의 .md, relay 가 다시 검사). 메모는 폴더 것이라 끝난 세션도 폴더를 알면 연다.
   * 사용자가 웹에서 직접 누름 — 승인 카드 없음. 쓰기·이름 바꾸기·휴지통은 감사 로그 cc.memo.*(이름·바이트·해시만, 내용 없음).
   */
  async memo(host: string, sessionId: string, cmd: MemoCmd, actor: "me"): Promise<SessionMemoReply> {
    const s = this.repo.getCcSession(host, sessionId);
    if (!s) return { ok: false, notFound: true, error: t("coreWork.ccSessionNotFound") };
    if (!s.cwd || !s.cwd.startsWith("/")) return { ok: false, noCwd: true, error: t("coreWork.ccNoCwd") };
    const r = await this.hub.memo(host, s.cwd, cmd);
    if (cmd.op === "list" || cmd.op === "read") return r;
    const key = `${host}/${sessionId}`;
    const what = cmd.op === "write" ? (cmd.base === null ? "create" : "write") : cmd.op;
    const info = { name: cmd.name, ...(cmd.to ? { to: cmd.to } : {}), ...(cmd.text !== undefined ? { bytes: Buffer.byteLength(cmd.text, "utf8") } : {}) };
    if (!r.ok) this.repo.audit(actor, `cc.memo.${what}.failed`, key, { ...info, error: r.error });
    else if (r.status === "ok") this.repo.audit(actor, `cc.memo.${what}`, key, { ...info, ...(r.sha256 ? { sha256: r.sha256 } : {}) });
    else this.repo.audit(actor, `cc.memo.${what}.rejected`, key, { ...info, status: r.status, ...(r.status === "denied" ? { reason: r.reason } : {}) });
    return r;
  }

  /**
   * OTTO 도구 cc_list_files·cc_read_file(10-28 사용자 「OTTO가 맥 파일을 못 읽는다」): 세션 없이 저장소 폴더(folder)를 뿌리로 파일 탭과 같은 relay 길.
   * relay 가 .git 있는 저장소만·뿌리가 홈/맨 위면 거절·.gitignore 대상과 비밀 이름 뺌·읽기만. path 는 folder 기준 상대 경로(folder 로 시작하는 절대 경로도 받음).
   */
  private repoTarget(host: string, folder: string, path: string): { ok: true; cwd: string; rel: string } | { ok: false; error: string } {
    if (!this.hub.isConnected(host)) return { ok: false, error: t("coreWork.ccRepoHostOff", { host }) };
    const cwd = folder.trim().replace(/\/+$/, "");
    if (!cwd.startsWith("/") || cwd.length < 2) return { ok: false, error: t("coreWork.ccRepoFolderAbs") };
    let rel = path.trim();
    if (rel.startsWith("/")) {
      if (!rel.startsWith(`${cwd}/`) && rel !== cwd) return { ok: false, error: t("coreWork.ccRepoPathOutside") };
      rel = rel.slice(cwd.length).replace(/^\/+/, "");
    }
    rel = rel.replace(/^(?:\.\/)+/, "").replace(/\/+$/, "");
    if (rel) {
      const shape = filePathShape(rel);
      if (!shape.ok) return { ok: false, error: shape.reason };
    }
    return { ok: true, cwd, rel };
  }

  async repoDir(host: string, folder: string, path: string): Promise<DocDirReply> {
    const tg = this.repoTarget(host, folder, path);
    return tg.ok ? this.hub.docsDir(host, tg.cwd, tg.rel) : { ok: false, error: tg.error };
  }

  async repoFile(host: string, folder: string, path: string): Promise<DocReadReply> {
    const tg = this.repoTarget(host, folder, path);
    if (!tg.ok) return { ok: false, error: tg.error };
    if (!tg.rel) return { ok: false, error: t("coreWork.ccRepoNoFile") };
    return this.hub.docsRead(host, tg.cwd, tg.rel);
  }

  private iconCache = new Map<string, { promise: Promise<DocIconReply>; at: number }>();
  /**
   * 프로젝트 대표 이미지 경로(리디자인 7 — 세션 목록·정보 탭 머리의 작은 그림). 같은 호스트·세션 폴더는 10분 기억하고 실패는 기억하지 않는다.
   * 읽기만 — 감사 로그 없음. 그림은 웹이 이 경로로 원본 받기(docRaw)를 부른다.
   */
  async docIcon(host: string, sessionId: string, now = Date.now()): Promise<SessionDocIconReply> {
    const c = this.docsCwd(host, sessionId);
    if (!c.ok) return c;
    const key = `${host}\n${c.cwd}`;
    const hit = this.iconCache.get(key);
    if (hit && now - hit.at < ICON_CACHE_MS) return hit.promise;
    if (this.iconCache.size > 200) for (const [k, v] of this.iconCache) if (now - v.at >= ICON_CACHE_MS) this.iconCache.delete(k);
    const e = { promise: this.hub.docsIcon(host, c.cwd), at: now };
    this.iconCache.set(key, e);
    void e.promise.then((r) => {
      if (!r.ok && this.iconCache.get(key) === e) this.iconCache.delete(key);
    });
    return e.promise;
  }

  /** 새로고침(계약 8): 붙어 있는 relay 마다 herdr 상태를 다시 보내게 한다. host 를 주면 그 호스트만. */
  async refresh(host?: string): Promise<{ host: string; ok: boolean; error?: string }[]> {
    const hosts = this.hosts().filter((h) => !h.revokedAt && (!host || h.name === host));
    return Promise.all(
      hosts.map(async (h) => {
        if (!h.connected) return { host: h.name, ok: false, error: t("coreWork.ccRelayNotConnected", { host: h.name }) };
        const d = await this.hub.refresh(h.name);
        return d.ok ? { host: h.name, ok: true } : { host: h.name, ok: false, error: d.error };
      }),
    );
  }

  // ── 새 세션 ───────────────────────────────

  /** 새 세션을 띄울 수 있는 폴더. 최근 30일 이 호스트 세션 폴더를 앞에(relay 가 신뢰한 폴더만 남긴다). */
  /** 폴더 둘러보기·만들기(새 프로젝트 시트). 만들면 감사 로그 */
  async dirs(host: string, op: "list" | "make", path: string, name?: string): Promise<DirsReply> {
    const r = await this.hub.dirs(host, op, path, name);
    if (op === "make" && r.ok) this.repo.audit("me", "cc.dir.make", host, { path: r.path });
    return r;
  }

  async sessionFolders(host: string): Promise<FoldersReply> {
    const since = new Date(Date.now() - 30 * 86400_000).toISOString();
    const recent = [...new Set(this.repo.listCcSessions(since).filter((s) => s.host === host && s.cwd).map((s) => s.cwd!))].slice(0, 50);
    return this.hub.sessionFolders(host, recent);
  }

  /**
   * 새 세션을 띄운다. 이름이 있으면 relay 가 첫 요청 전에 /rename 으로 붙인다.
   * actor: me(사용자가 웹에서 직접 — 승인 없이) / core(OTTO가 올린 승인 카드를 사용자가 승인한 뒤). 모두 감사 로그에 남긴다.
   * relay 가 띄운 pane 의 세션이 목록에 나타나면(최대 waitMs) 그 세션 ID 를 같이 돌려준다.
   */
  async startSession(
    host: string,
    cwd: string,
    o: { prompt?: string | undefined; name?: string | undefined; worktree?: { branch: string; base?: string } | undefined },
    actor: CcActor,
    waitMs = 8000,
  ): Promise<StartedSession> {
    const { prompt, name, worktree } = o;
    const t0 = new Date(Date.now() - 1000).toISOString();
    const r = await this.hub.startSession(host, cwd, prompt, name, worktree);
    const detail = { cwd, ...(name ? { name } : {}), ...(worktree ? { worktree } : {}), ...(prompt ? { prompt: cut(prompt, 2000) } : {}) };
    if (!r.ok && r.trust) {
      // 처음 여는 폴더의 신뢰 질문: 사용자의 카드로(OTTO가 시킨 것이어도 답은 사용자만)
      const a = this.askTrust(host, r.trust, { actor, name, hasPrompt: Boolean(prompt?.trim()) });
      const note = t("coreWork.ccTrustNote");
      if (actor === "me") return { ok: true, pane: r.trust.pane, sessionId: null, note, trust: { approvalId: a.id, expiresAt: a.expiresAt } };
      return { ok: false, error: t("coreWork.ccTrustNoteAgent", { note, id: a.id }) };
    }
    if (!r.ok) {
      this.repo.audit(actor, "cc.session.start_failed", host, { ...detail, error: r.error });
      return r;
    }
    this.repo.audit(actor, "cc.session.started", `${host}/${r.pane}`, { ...detail, ...(r.worktreePath ? { worktreePath: r.worktreePath, workspace: r.workspace } : {}) });
    const found = await this.waitForPane(host, r.pane, t0, waitMs);
    // OTTO가 띄운 세션은 OTTO가 맡은 세션으로(끝남·막힘을 OTTO가 보고 — momo/reporter.ts)
    if (actor === "core" && found) this.bus.publish("cc.managed", { host, sessionId: found, why: "start" });
    return {
      ok: true,
      pane: r.pane,
      sessionId: found,
      ...(r.note ? { note: r.note } : {}),
      ...(r.workspace ? { workspace: r.workspace } : {}),
      ...(r.worktreePath ? { worktreePath: r.worktreePath } : {}),
    };
  }

  // ── 신뢰 질문 카드 ───────────────────────────────

  /** relay 가 알린 신뢰 질문 대기를 사용자의 카드로. 기다릴 시간(relay 의 expiresAt)이 다 되면 만료로 닫고 relay 에 탭을 닫게 한다. */
  private askTrust(host: string, ta: TrustAsk, o: { actor: CcActor; name: string | undefined; hasPrompt: boolean }): Approval {
    const risky = trustRisky(ta.spots);
    const payload: TrustPayload = {
      host,
      trustId: ta.id,
      cwd: ta.cwd,
      pane: ta.pane,
      expiresAt: ta.expiresAt,
      spots: ta.spots,
      risky,
      requestedBy: o.actor,
      ...(o.name ? { name: o.name } : {}),
      hasPrompt: o.hasPrompt,
    };
    const ttlMs = Math.max(10_000, Date.parse(ta.expiresAt) - Date.now());
    const a = this.approvals.proposePending(
      {
        source: "cc",
        threadId: null,
        action: ACTION_TRUST,
        summary: cut(t("coreWork.ccTrustSummary", { host, cwd: ta.cwd }), 120),
        detail: [
          t("coreWork.ccLineHost", { host }),
          t("coreWork.ccLineFolder", { cwd: ta.cwd }),
          ...(o.name ? [t("coreWork.ccLineName", { name: o.name })] : []),
          ...(o.actor !== "me" ? [t("coreWork.ccLineRequestedBy", { who: o.actor === "core" ? "OTTO" : o.actor })] : []),
          "",
          trustTitle(),
          t("coreWork.ccTrustExplain"),
          "",
          t("coreWork.ccTrustChecked"),
          ...trustLines(ta.spots).map((l) => `${l.warn ? "⚠ " : "- "}${l.text}`),
        ].join("\n"),
        payload,
      },
      ttlMs,
      "cc",
    );
    this.repo.audit("cc", "cc.trust.asked", `${host}/${ta.pane}`, { approvalId: a.id, cwd: ta.cwd, requestedBy: o.actor, risky, spots: ta.spots, expiresAt: ta.expiresAt });
    const timer = setTimeout(() => this.expireTrust(a.id), ttlMs);
    timer.unref?.();
    return a;
  }

  /** 기다릴 시간이 다 됨: 카드는 만료, relay 에는 키 없이 탭 닫기(화면이 그대로일 때만 — relay 가 다시 본다) */
  private expireTrust(id: string): void {
    let a = this.repo.getApproval(id);
    if (!a) return;
    if (a.status === "pending") {
      this.approvals.close(id, "expired", "timeout", t("coreWork.ccTrustExpired"));
      a = this.repo.getApproval(id)!;
    }
    // 사용자가 이미 골랐으면(승인·거절) 그대로. 만료(이 타이머 또는 주기 정리)일 때 한 번만
    if (a.status !== "expired" || this.trustExpired.has(id)) return;
    this.trustExpired.add(id);
    const p = a.payload as TrustPayload;
    void this.hub.answerTrust(p.host, p.trustId, false).then((r) =>
      this.repo.audit("timeout", "cc.trust.expired", `${p.host}/${p.pane}`, {
        approvalId: id,
        cwd: p.cwd,
        tabClosed: r.ok,
        // i18n-ignore — 감사 로그에 남기는 운영 메모
        ...(r.ok ? {} : { note: r.outcome === "mismatch" ? "화면이 바뀌어 탭을 그대로 둠" : r.outcome === "gone" ? "relay 가 이미 닫음" : r.error }),
      }),
    );
  }

  /** 사용자가 「신뢰하고 열기」: relay 가 화면을 다시 보고 수락 키 하나를 보낸 뒤 이름·첫 요청까지 잇는다 */
  private async acceptTrust(p: TrustPayload) {
    const t0 = new Date(Date.now() - 1000).toISOString();
    const r = await this.hub.answerTrust(p.host, p.trustId, true);
    if (!r.ok) {
      this.repo.audit("me", r.outcome === "mismatch" ? "cc.trust.mismatch" : "cc.trust.failed", `${p.host}/${p.pane}`, { cwd: p.cwd, accept: true, error: r.error });
      throw new CcError(r.error);
    }
    if (r.outcome !== "accepted") throw new CcError(t("coreWork.ccRelayAcceptFailed"));
    this.repo.audit("me", "cc.trust.accepted", `${p.host}/${r.pane}`, { cwd: p.cwd, key: TRUST_ACCEPT_KEY, ...(r.note ? { note: r.note } : {}) });
    this.repo.audit(p.requestedBy, "cc.session.started", `${p.host}/${r.pane}`, { cwd: p.cwd, ...(p.name ? { name: p.name } : {}), trusted: true, ...(r.worktreePath ? { worktreePath: r.worktreePath, workspace: r.workspace } : {}) });
    const found = await this.waitForPane(p.host, r.pane, t0, 8000);
    if (p.requestedBy === "core" && found) this.bus.publish("cc.managed", { host: p.host, sessionId: found, why: "start" });
    return { text: t("coreWork.ccTrustOpened", { id: found ? ` (session_id: ${found})` : t("coreWork.ccSoonInList"), note: r.note ? ` — ${r.note}` : "" }) };
  }

  /** 사용자가 「열지 않기」: relay 가 키 없이 탭을 닫는다(화면이 바뀌어 있으면 그대로 둔다) */
  private async declineTrust(p: TrustPayload, approvalId: string): Promise<void> {
    const r = await this.hub.answerTrust(p.host, p.trustId, false);
    this.repo.audit("me", "cc.trust.declined", `${p.host}/${p.pane}`, { approvalId, cwd: p.cwd, tabClosed: r.ok, ...(r.ok ? {} : { error: r.error }) });
    if (!r.ok && r.outcome === "mismatch") this.repo.audit("me", "cc.trust.mismatch", `${p.host}/${p.pane}`, { approvalId, cwd: p.cwd, accept: false, error: r.error });
  }

  private async waitForPane(host: string, pane: string, since: string, waitMs: number): Promise<string | null> {
    const until = Date.now() + waitMs;
    for (;;) {
      const s = this.repo.liveCcSessions(host).find((x) => x.pane === pane && x.startedAt >= since);
      if (s) return s.sessionId;
      if (Date.now() >= until) return null;
      await new Promise((res) => setTimeout(res, 250));
    }
  }

  /** 세션 대화 기록 한 쪽(읽기만 — 감사 로그에 남기지 않는다). 끝난 세션·보기 전용 세션도 읽을 수 있다. */
  async transcript(host: string, sessionId: string, opts: { before?: number; after?: number; limit: number }): Promise<TranscriptReply> {
    const acp = this.acpOf(host, sessionId);
    if (acp) return acp.transcript(host, sessionId, opts);
    if (!this.repo.getCcSession(host, sessionId)) return { ok: false, error: t("coreWork.ccSessionNotFound") };
    return this.hub.transcript(host, sessionId, opts);
  }

  /**
   * 세션 이름 바꾸기: 세션에 Claude Code 명령 "/rename 이름" 을 보낸다(이름은 대화 기록에 남고 relay 가 읽어 목록에 붙인다).
   * 작업 중이면 Claude Code 가 입력을 차례로 받아 지금 차례가 끝난 뒤 바뀐다.
   */
  async renameSession(host: string, sessionId: string, name: string, actor: CcActor): Promise<Delivery> {
    const s = this.repo.getCcSession(host, sessionId);
    const parsed = SessionName.safeParse(name);
    const fail = (error: string): Delivery => {
      this.repo.audit(actor, "cc.session.rename_failed", `${host}/${sessionId}`, { name: cut(name, 100), error });
      return { ok: false, error };
    };
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? t("coreWork.ccNameInvalid"));
    if (!s) return fail(t("coreWork.ccSessionNotFound"));
    if (s.agent && this.acp) return this.acp.rename(host, sessionId, parsed.data, actor);
    if (s.state === "ended") return fail(t("coreWork.ccSessionEnded"));
    if (!s.viaHerdr || !s.pane) return fail(t("coreWork.ccOutsideHerdrChange"));
    // 권한·질문 대화상자가 떠 있으면 넣은 글이 그 대화상자의 답으로 읽힐 수 있다
    if (s.state === "needs_attention") return fail(t("coreWork.ccWaitingAnswerChange"));
    const d = await this.hub.sendPrompt(host, s.pane, `/rename ${parsed.data}`, [], [], sessionId);
    if (!d.ok) return fail(d.error);
    this.repo.audit(actor, "cc.session.renamed", `${host}/${sessionId}`, { from: s.name || s.title || null, to: parsed.data, pane: s.pane });
    return d;
  }

  /**
   * OTTO 가 새 세션을 띄우자고 할 때의 승인 카드 글(검사 포함 — 틀리면 CcError). 폴더는 relay 가 신뢰한 폴더(cc_list_folders)여야 한다.
   * 카드는 레지스트리 쓰기 도구(cc_start_session)가 승인 서비스에 올린다 — 이 함수는 올리지 않는다.
   */
  async startSessionProposal(host: string, cwd: string, name?: string, prompt?: string): Promise<ProposalText> {
    if (!this.hub.isConnected(host)) throw new CcError(t("coreWork.ccStartHostOff", { host }));
    if (!StartCwd.safeParse(cwd).success) throw new CcError(t("coreWork.ccStartCwdFull"));
    const n = name === undefined || name.trim() === "" ? undefined : SessionName.safeParse(name);
    if (n && !n.success) throw new CcError(n.error.issues[0]?.message ?? t("coreWork.ccNameInvalid"));
    // 신뢰한 폴더(와 그 아래)만 — 승인한 뒤에야 안 된다는 걸 알지 않게 미리 본다
    const folders = await this.sessionFolders(host);
    if (folders.ok) {
      // 신뢰는 그 폴더 자체에만 붙는다(하위 폴더는 Claude Code 가 따로 묻는다, 2026-10-20 실측)
      const ok = folders.folders.some((f) => cwd.replace(/\/+$/, "") === f.path || (cwd.startsWith("~") && f.path.endsWith(cwd.slice(1))));
      if (!ok) throw new CcError(t("coreWork.ccStartNotTrusted", { cwd }));
    }
    const p: StartSessionPayload = { host, cwd, ...(n?.success ? { name: n.data } : {}), ...(prompt?.trim() ? { prompt } : {}) };
    return {
      summary: t("coreWork.ccStartSummary", { name: p.name ?? cwd }),
      detail: [t("coreWork.ccLineHost", { host }), t("coreWork.ccLineFolder", { cwd }), t("coreWork.ccLineName", { name: p.name ?? t("coreWork.ccNone") }), "", t("coreWork.ccFirstRequest"), p.prompt ?? t("coreWork.ccNoPromptJustStart")].join("\n"),
      payload: p,
    };
  }

  /** OTTO 가 새 세션을 띄우자고 하면: 승인 카드로(startSessionProposal + 승인 서비스) */
  async proposeStartSession(threadId: string, host: string, cwd: string, name?: string, prompt?: string): Promise<Approval> {
    const p = await this.startSessionProposal(host, cwd, name, prompt);
    return this.approvals.propose({ source: "agent", threadId, action: ACTION_START_SESSION, ...p });
  }

  /** OTTO 가 세션 이름을 바꾸자고 할 때의 승인 카드 글(검사 포함 — 틀리면 CcError) */
  renameSessionProposal(host: string, sessionId: string, name: string): ProposalText {
    const s = this.repo.getCcSession(host, sessionId);
    if (!s) throw new CcError(t("coreWork.ccSessionNotFoundList"));
    if (!s.viaHerdr || !s.pane || s.state === "ended") throw new CcError(t("coreWork.ccCantRename"));
    const n = SessionName.safeParse(name);
    if (!n.success) throw new CcError(n.error.issues[0]?.message ?? t("coreWork.ccNameInvalid"));
    const before = this.displayName(s);
    return {
      summary: t("coreWork.ccRenameSummary", { before, after: n.data }),
      detail: [t("coreWork.ccLineHost", { host }), t("coreWork.ccLineSession", { name: before }), t("coreWork.ccLineFolder", { cwd: s.cwd ?? "-" }), t("coreWork.ccLineNewName", { name: n.data }), "", s.state === "working" ? t("coreWork.ccRenameWhenDone") : t("coreWork.ccRenameSendCmd")].join("\n"),
      payload: { host, sessionId, name: n.data, prevName: s.name || null } satisfies RenameSessionPayload,
    };
  }

  /** OTTO 가 세션 이름을 바꾸자고 하면: 승인 카드로 */
  async proposeRenameSession(threadId: string, host: string, sessionId: string, name: string): Promise<Approval> {
    return this.approvals.propose({ source: "agent", threadId, action: ACTION_RENAME_SESSION, ...this.renameSessionProposal(host, sessionId, name) });
  }

  /** OTTO 가 대신 보낼 때의 승인 카드 글(검사 포함 — 틀리면 CcError) */
  promptProposal(host: string, sessionId: string, text: string): ProposalText {
    const s = this.repo.getCcSession(host, sessionId);
    if (!s) throw new CcError(t("coreWork.ccSessionNotFoundList"));
    if (!s.viaHerdr || !s.pane || s.state === "ended") throw new CcError(t("coreWork.ccCantSend"));
    return {
      summary: t("coreWork.ccSendSummary", { name: this.displayName(s) }),
      detail: [t("coreWork.ccLineHost", { host }), t("coreWork.ccLineSession", { name: this.displayName(s) }), t("coreWork.ccLineFolder", { cwd: s.cwd ?? "-" }), "", t("coreWork.ccToSend"), text].join("\n"),
      payload: { host, sessionId, text } satisfies SendPromptPayload,
    };
  }

  /** OTTO 가 대신 보내는 것: 승인 카드로 올린다(쓰기 행동). */
  async proposePrompt(threadId: string, host: string, sessionId: string, text: string): Promise<Approval> {
    return this.approvals.propose({ source: "agent", threadId, action: ACTION_SEND_PROMPT, ...this.promptProposal(host, sessionId, text) });
  }

  // ── relay 에서 올라온 것 (RelaySink) ─────────────────────────────

  hostUp(host: string): void {
    this.bus.publish("cc.host_updated", { host, connected: true });
  }

  hostDown(host: string): void {
    this.liveOf.delete(host);
    // 신뢰 카드는 남긴다: relay 가 잠깐 끊겼다 붙어도 그 대기는 relay 에 살아 있고, 아니면 답할 때 실패·만료로 정리된다
    // ACP 승인(O-58)도 남긴다: relay 의 ACP 세션은 끊김을 견디고 다시 붙으면 acp.sessions 로 맞춘다
    for (const a of this.repo.listPendingCc(host)) if (a.action !== ACTION_TRUST && a.action !== ACTION_DECIDE && a.action !== ACTION_ACP_PERMISSION) this.approvals.close(a.id, "withdrawn", "core", t("coreWork.ccCloseRelayDown"));
    this.bus.publish("cc.host_updated", { host, connected: false });
  }

  /**
   * 상태줄에서 온 사용량. 세션 컨텍스트는 그 세션에, 계정 사용량은 하나로(가장 새 값, 빠진 칸은 이전 값 유지).
   * 상태줄은 자주 다시 그려지니 웹에는 보이는 숫자(정수 %, 초기화 시각)가 바뀔 때만 알린다.
   */
  usage(host: string, m: Extract<RelayToCore, { t: "usage" }>): void {
    let changed = false;
    const s = this.repo.getCcSession(host, m.sessionId);
    // 지금 effort(상태줄, 11-12): 단계가 바뀌면 세션 화면에 알린다
    if (s && m.version && this.versions.get(`${host}/${m.sessionId}`) !== m.version) {
      this.versions.set(`${host}/${m.sessionId}`, m.version);
      changed = true;
    }
    if (s && m.model) {
      const label = modelLabel(m.model);
      const key = `${host}/${m.sessionId}`;
      const prev = this.liveModels.get(key);
      if (label && (!prev || m.at >= prev.at)) {
        this.liveModels.set(key, { model: label, at: m.at });
        if (prev?.model !== label) this.bus.publish("cc.session_updated", { host, sessionId: m.sessionId, state: s.state, prevState: s.state, model: true });
      }
    }
    if (s && m.effort && this.noteEffort(host, m.sessionId, m.effort, m.at)) this.bus.publish("cc.session_updated", { host, sessionId: m.sessionId, state: s.state, prevState: s.state, effort: true });
    if (s && m.ctx) {
      const next = applyContext(s, m.ctx, m.at);
      if (next !== s) {
        this.repo.putCcSession(next);
        if (Math.round(next.ctx!.percent) !== Math.round(s.ctx?.percent ?? -1)) changed = true;
      }
    }
    if (m.limits && !this.otherMachine(host)) {
      const prev = this.limits();
      if (!prev || m.at >= prev.at) {
        // 7일만 오고 5시간이 없으면 5시간 제한이 없는 계정(울트라 — 상태줄 rate_limits 에 five_hour 칸 자체가 없음, 11-07) → 옛 5시간을 지운다.
        // 그 밖은 전처럼 합친다(한쪽만 온 값으로 다른 쪽을 지우지 않게)
        const { fiveHour: _old, ...rest } = prev ?? {};
        const base = m.limits.sevenDay && !m.limits.fiveHour ? rest : (prev ?? {});
        const next: StoredLimits = { ...base, ...m.limits, at: m.at, host };
        this.repo.setKv(LIMITS_KEY, JSON.stringify(next));
        this.limitsMemo = next;
        const shown = (l: UsageLimits | null) => JSON.stringify([l?.fiveHour && [Math.round(l.fiveHour.percent), l.fiveHour.resetsAt], l?.sevenDay && [Math.round(l.sevenDay.percent), l.sevenDay.resetsAt]]);
        if (shown(prev) !== shown(next)) changed = true;
      }
    }
    if (changed) this.bus.publish("cc.usage_updated", { host });
  }

  /**
   * 가장 최근 계정 사용량(없으면 null). 사용량 줄이 자주 물으니 한 번 읽으면 메모리에 둔다
   * (kv 를 쓰는 곳은 usage() 하나 — 거기서 같이 바꾼다).
   */
  limits(): StoredLimits | null {
    if (this.limitsMemo !== undefined) return this.limitsMemo;
    try {
      const v = this.repo.getKv(LIMITS_KEY);
      this.limitsMemo = v ? (JSON.parse(v) as StoredLimits) : null;
    } catch {
      this.limitsMemo = null;
    }
    return this.limitsMemo;
  }

  hook(host: string, at: string, ev: HookEvent): void {
    const prev = this.repo.getCcSession(host, ev.sessionId);
    const next = applyHook(prev, host, ev, at);
    this.save(next, at);
    if (ev.hook === "Stop" && ev.lastMessage) {
      this.offerDecisions(next, ev.lastMessage);
      void this.recordTurn(next, prev, ev.lastMessage, at);
      this.queueSituation(host, ev.sessionId);
    }
    // 세션에 새 요청이 갔다(터미널에서 직접 답함 포함) → 지난 답의 결정 카드는 거둔다
    else if (ev.hook === "UserPromptSubmit") {
      this.withdrawDecisions(host, ev.sessionId, t("coreWork.ccWithdrawNewPrompt"));
      if (ev.prompt) void this.updateTaskLine(host, ev.sessionId, ev.prompt, at);
    } else if (ev.hook === "StopFailure" && ev.error && !this.otherMachine(host)) this.onStopFailure?.(ev.error);
  }

  /**
   * 지금 한 줄(G4): 지시 앞 40자를 바로 두고, haiku 가 「~하는 중」을 만들면 바꾼다(그 사이 새 지시가 왔으면 버림).
   * 슬래시 명령·시스템 차례는 한 줄을 바꾸지 않는다.
   */
  private async updateTaskLine(host: string, sessionId: string, prompt: string, at: string): Promise<void> {
    if (skipPrompt(prompt)) return;
    this.setTaskLine(host, sessionId, fallbackTaskLine(prompt), at);
    if (!this.assistant) return;
    let line: string | null = null;
    try {
      line = await this.assistant.taskLine(host, sessionId, prompt);
    } catch {
      line = null;
    }
    if (!line || this.repo.getCcSession(host, sessionId)?.taskLineAt !== at) return;
    this.setTaskLine(host, sessionId, line, at);
  }

  private setTaskLine(host: string, sessionId: string, line: string, at: string): void {
    const before = this.repo.getCcSession(host, sessionId);
    if (!before || (before.taskLine === line && before.taskLineAt === at)) return;
    if (!this.repo.setCcTaskLine(host, sessionId, line, at)) return;
    // 웹은 cc.session_updated 를 받으면 목록을 다시 읽는다(상태는 그대로 — 알림은 state === prevState 를 건너뛴다)
    this.bus.publish("cc.session_updated", { host, sessionId, state: before.state, prevState: before.state, taskLine: true });
  }

  /**
   * 흐름 기록(G6): Stop 한 번 = 그 차례(지시~답) 한 줄. 지시는 이 차례에 새로 온 것만(백그라운드가 깨운 차례는 지시 없음).
   * haiku 가 못 만들면(상한·실패·모델 없음) 지시·답 앞부분으로 남긴다. 세션마다 최근 30개.
   */
  private async recordTurn(s: CcSession, prev: CcSession | undefined, message: string, at: string): Promise<void> {
    // 지난 답(앞 Stop) 뒤에 온 지시만 이 차례의 것
    const fresh = !!s.lastPrompt && !!s.lastPromptAt && (!prev?.lastMessageAt || s.lastPromptAt > prev.lastMessageAt);
    const prompt = fresh && !skipPrompt(s.lastPrompt!) ? s.lastPrompt : null;
    let made: { title: string; detail: string | null } | null = null;
    try {
      made = this.assistant ? await this.assistant.timelineItem(s.host, s.sessionId, prompt, message) : null;
    } catch {
      made = null;
    }
    const item = made ?? fallbackTimeline(prompt, message);
    this.repo.addCcTimeline(s.host, s.sessionId, { at, ...item }, TIMELINE_KEEP);
    const now = this.repo.getCcSession(s.host, s.sessionId);
    this.bus.publish("cc.session_updated", { host: s.host, sessionId: s.sessionId, state: now?.state ?? s.state, prevState: now?.state ?? s.state, timeline: true });
  }

  /** 기다리는 상황 만들기를 모두 거둔다(끌 때·시험) */
  close(): void {
    for (const t of this.situationTimers.values()) clearTimeout(t);
    this.situationTimers.clear();
  }

  /** 상황 만들기를 delay 뒤로 미룬다(이미 기다리는 것은 다시 잰다) */
  private queueSituation(host: string, sessionId: string, delay = this.situationDelayMs): void {
    const key = `${host}/${sessionId}`;
    const old = this.situationTimers.get(key);
    if (old) clearTimeout(old);
    const t = setTimeout(() => {
      this.situationTimers.delete(key);
      void this.makeSituation(host, sessionId).catch((e) => console.warn(`[otto-core] 상황 만들기 실패(${key}): ${e instanceof Error ? e.message : String(e)}`));
    }, delay);
    t.unref?.();
    this.situationTimers.set(key, t);
  }

  /**
   * 상황 네 줄(2026-12-01 사용자 「내가 최근에 뭘 했는지, 세션이 지금 뭘 하는지, 내 대답을 기다리는지, 다음 작업 추천」):
   * 마지막 답(lastMessageAt)마다 한 번. 앞 차례 흐름 + 마지막 지시 + 마지막 답을 haiku 에게 → {did, wait, next}(asked 는 늘 비움 — 12-04 did 만 남겼다가 홈 보고판이 wait·next 를 그려 되살림).
   *  - 1분 상한에 걸리면 지시·답 첫 줄로 먼저 채우고(낡은 상황이 남지 않게) 상한이 풀리면 다시 만든다.
   *  - 그 사이 세션이 새로 답했으면 버린다(새 답의 차례가 따로 온다). 일하는 중이면 만들지 않는다(웹은 「지금 한 줄」을 본다).
   */
  private async makeSituation(host: string, sessionId: string): Promise<void> {
    const s = this.repo.getCcSession(host, sessionId);
    if (!s || !s.lastMessage || !s.lastMessageAt || s.state === "working" || s.state === "ended") return;
    const from = s.lastMessageAt;
    if (s.situation?.from === from && !s.situation.fallback) return;
    const input = {
      history: this.repo.listCcTimeline(host, sessionId, SITUATION_HISTORY).map((h) => ({ title: h.title, detail: h.detail })),
      prompt: s.lastPrompt && !skipPrompt(s.lastPrompt) ? s.lastPrompt : null,
      message: s.lastMessage,
    };
    let made: SituationLines | null = null;
    let later = false;
    try {
      const r = this.assistant?.situation ? await this.assistant.situation(host, sessionId, input) : null;
      if (r && "laterMs" in r) {
        later = true;
        this.queueSituation(host, sessionId, r.laterMs + 100);
      } else made = r;
    } catch {
      made = null;
    }
    const now = this.repo.getCcSession(host, sessionId);
    if (!now || now.lastMessageAt !== from) return;
    // 상한으로 미뤘는데 이 답의 상황이 이미 있으면 그대로 둔다
    if (later && now.situation?.from === from) return;
    const lines = made ?? fallbackSituation(input);
    this.repo.setCcSituation(host, sessionId, { ...lines, from, at: new Date().toISOString(), ...(made ? {} : { fallback: true }) });
    this.bus.publish("cc.session_updated", { host, sessionId, state: now.state, prevState: now.state, situation: true });
  }

  /** 「했음」(웹): 지금 상황을 다음 할 일에서 뺀다. 상황이 없으면 false */
  markSituationDone(host: string, sessionId: string, actor = "me"): boolean {
    const s = this.repo.getCcSession(host, sessionId);
    if (!s?.situation) return false;
    if (!s.situation.doneAt) {
      this.repo.setCcSituation(host, sessionId, { ...s.situation, doneAt: new Date().toISOString() });
      this.repo.audit(actor, "cc.situation.done", `${host}/${sessionId}`, {});
      this.bus.publish("cc.session_updated", { host, sessionId, state: s.state, prevState: s.state, situation: true });
    }
    return true;
  }

  /**
   * 카드 맥락(G2): 카드는 먼저 떠 있고, 직전 답 글(reply)과 카드 질문으로 haiku 가 {why, found, links} 를 만들면 payload.context 에 넣는다
   * (approval.updated — 웹이 카드를 다시 읽는다). 글이 없거나 실패·상한이면 맥락 없이 둔다. 그 사이 답했거나 닫힌 카드는 건드리지 않는다.
   */
  private async fillContext(a: Approval, s: CcSession, question: string, reply: () => Promise<string | null>): Promise<void> {
    if (!this.assistant) return;
    try {
      const text = (await reply())?.trim();
      if (!text || this.repo.getApproval(a.id)?.status !== "pending") return;
      const ctx = await this.assistant.context(s.host, s.sessionId, question, text, s.cwd);
      if (!ctx) return;
      const cur = this.repo.getApproval(a.id);
      if (!cur || cur.status !== "pending") return;
      if (this.approvals.updatePending(a.id, { ...(cur.payload as object), context: ctx }))
        this.repo.audit("core", "cc.context.added", `${s.host}/${s.sessionId}`, { approvalId: a.id, found: ctx.found.length, links: ctx.links.length });
    } catch (e) {
      console.warn(`[otto-core] 카드 맥락 만들기 실패(${a.id}): ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /** 질문·권한 창 바로 위 답 글(relay 화면 읽기 pendingReply). 없으면 1.5초 뒤 한 번 더(창이 막 떴을 때 화면이 덜 그려짐) */
  private async pendingReply(host: string, sessionId: string): Promise<string | null> {
    for (let i = 0; i < 2; i++) {
      if (i) await new Promise((res) => setTimeout(res, this.contextRetryMs));
      // 두 번째는 짧은 캐시(LIVE_CACHE_MS)를 건너뛰고 새로 읽는다
      const r = await this.live(host, sessionId, i ? Date.now() + LIVE_CACHE_MS : Date.now());
      if (r.ok && r.live.pendingReply) return r.live.pendingReply;
      if (!r.ok && ("notFound" in r || ("oldRelay" in r && r.oldRelay))) return null;
    }
    return null;
  }

  /** 마지막 답에 「정해 주실 것」 칸이 있으면 결정 질문 카드를 올린다(그 세션의 지난 결정 카드는 거둠) */
  private offerDecisions(s: CcSession, message: string): void {
    // herdr 밖(보기 전용) 세션은 답을 보낼 길이 없어 터미널에서
    if (!s.viaHerdr) return;
    const decisions = findDecisions(message, this.ownerName);
    const digest = digestOf(message);
    const pending = this.pendingDecisions(s.host, s.sessionId);
    if (pending.some((a) => (a.payload as DecidePayload).digest === digest)) return;
    for (const a of pending) this.approvals.close(a.id, "withdrawn", "core", t("coreWork.ccWithdrawNewReply"));
    if (decisions.length) return this.proposeDecisions(s, decisions, digest, t("coreWork.ccWhyDecideBox"), message);
    // 칸 머리는 없지만 사용자에게 묻고 끝났을 낌새(백그라운드 작업이 도는 중이면 아직 안 끝난 것) → 모델에게 묻는다
    if (this.decideAsk && (s.background ?? 0) === 0 && mayAskUser(message)) void this.askDecisions(s, message, digest);
  }

  /** 결정 카드 올리기. why: 카드 설명 첫 줄(세션이 칸으로 남긴 것인지, OTTO가 답을 읽고 고른 것인지) */
  private proposeDecisions(s: CcSession, decisions: Decision[], digest: string, why: string, message: string): void {
    const questions = decisionQuestions(decisions);
    const label = this.displayName(s);
    const a = this.approvals.proposePending(
      {
        source: "cc",
        threadId: null,
        action: ACTION_DECIDE,
        summary: cut(t("coreWork.ccQuestionSummary", { label, question: decisions[0]!.question, more: decisions.length > 1 ? t("coreWork.ccMoreCount", { n: decisions.length - 1 }) : "" }), 120),
        detail: [t("coreWork.ccLineHost", { host: s.host }), t("coreWork.ccLineSession", { name: label }), t("coreWork.ccLineFolder", { cwd: s.cwd ?? "-" }), t("coreWork.ccDecideWhy", { why }), "", describeQuestions(questions)].join("\n"),
        payload: { host: s.host, sessionId: s.sessionId, decisions, questions, digest } satisfies DecidePayload,
      },
      DECIDE_TTL_MS,
      "cc",
    );
    // 맥락(G2): 결정 카드는 그 Stop 의 답 글로
    void this.fillContext(a, s, describeQuestions(questions), () => Promise.resolve(message));
  }

  /**
   * 「정해 주실 것」 칸 없이 묻고 끝난 답(예: 「배포 승인을 여쭙니다」): 가벼운 모델에게 사용자의 결정을 기다리는지 묻고, 그렇다면 결정 카드.
   * 묻는 사이 세션이 다음으로 넘어갔으면(새 답·새 요청·작업 중) 올리지 않는다. 세션마다 한 번에 하나만 묻는다.
   */
  private async askDecisions(s: CcSession, message: string, digest: string): Promise<void> {
    const key = `${s.host}/${s.sessionId}`;
    if (this.decideAsking.get(key) === digest) return;
    this.decideAsking.set(key, digest);
    try {
      const decisions = await this.decideAsk!(message);
      const now = this.repo.getCcSession(s.host, s.sessionId);
      if (!decisions?.length || !now || now.state === "working" || now.state === "ended" || !now.lastMessage || digestOf(now.lastMessage) !== digest) return;
      if (this.pendingDecisions(s.host, s.sessionId).some((a) => (a.payload as DecidePayload).digest === digest)) return;
      this.proposeDecisions(now, decisions, digest, t("coreWork.ccWhyDecideInferred"), message);
      this.repo.audit("core", "cc.decide.inferred", key, { questions: decisions.length });
    } catch (e) {
      console.warn(`[otto-core] 결정 카드 판단 실패(${key}): ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      if (this.decideAsking.get(key) === digest) this.decideAsking.delete(key);
    }
  }

  /** 칸 머리 없는 답을 가를 모델(main.ts 가 haiku 로 붙인다). 없으면 칸 머리 있는 답만 카드 */
  setDecideAsk(f: (message: string) => Promise<Decision[] | null>): void {
    this.decideAsk = f;
  }

  private pendingDecisions(host: string, sessionId: string): Approval[] {
    return this.repo.listPendingCc(host).filter((a) => a.action === ACTION_DECIDE && (a.payload as DecidePayload).sessionId === sessionId);
  }

  private withdrawDecisions(host: string, sessionId: string, reason: string): void {
    for (const a of this.pendingDecisions(host, sessionId)) this.approvals.close(a.id, "withdrawn", "core", reason);
  }

  /**
   * 살아 있는 Claude 세션 전부의 상태(O-119 — Claude Code 가 적는 파일). 여기 있는 세션의 상태는 이것과 hook 만 정하고 herdr 의 짐작은 쓰지 않는다.
   * 모르는 세션은 만들지 않는다(hook·herdr 가 폴더·이름과 함께 만든다).
   */
  liveStates(host: string, at: string, sessions: LiveSession[]): void {
    const before = this.liveOf.get(host);
    const now = new Map(sessions.map((s) => [s.sessionId, s]));
    this.liveOf.set(host, now);
    for (const l of sessions) this.applyLiveTo(host, l, at);
    // 있다가 없어짐 = 프로세스가 끝났거나 /clear 로 다른 세션이 됨. 처음 받은 목록으로는 끝내지 않는다
    for (const id of before?.keys() ?? []) {
      if (now.has(id)) continue;
      const s = this.repo.getCcSession(host, id);
      if (s && s.state !== "ended") this.put(endSession(s, at));
    }
  }

  private applyLiveTo(host: string, l: LiveSession, at: string): void {
    const s = this.repo.getCcSession(host, l.sessionId);
    if (!s || s.agent) return;
    // 막 쉬는 상태가 됨: Stop hook 이 「끝냄」과 마지막 답을 싣고 오는 중일 수 있다 → 잠깐 뒤에도 그대로면 그때(Esc 는 Stop 이 없다)
    const wait = s.state === "working" && (l.status === "idle" || l.status === "shell") ? LIVE_IDLE_WAIT_MS - (Date.parse(at) - Date.parse(l.since)) : 0;
    if (wait > 0) {
      const timer = setTimeout(() => {
        const cur = this.liveOf.get(host)?.get(l.sessionId);
        if (cur && cur.status === l.status && cur.since === l.since) this.applyLiveTo(host, cur, new Date(Date.parse(at) + wait).toISOString());
      }, wait);
      timer.unref();
      return;
    }
    const next = applyLive(s, l, at);
    if (next !== s) this.put(next);
  }

  private isLive(host: string, sessionId: string): boolean {
    return this.liveOf.get(host)?.has(sessionId) ?? false;
  }

  herdr(host: string, at: string, pane: HerdrPane): void {
    if (!pane.sessionId) return; // Claude Code 가 막 시작해 세션 ID 가 아직 없음
    // 이 pane 은 hook 이 알려 준 다른 세션이 쓰고 있다 → herdr 가 늦게(또는 잘못) 보낸 다른 세션 ID 는 무시.
    // herdr 는 /clear·재시작 직후 몇 초 동안 예전 세션 ID 를 보낸다(2026-10-18 실측).
    if (this.hookOwner(host, pane.pane, pane.sessionId)) return;
    // 워크스페이스 이름: 옛 relay 는 이 필드가 없다 → 기억한 것도 지운다(폴더 이름으로)
    const wsChanged = this.rememberWorkspace(host, pane.sessionId, pane.workspace);
    const next = applyHerdr(this.repo.getCcSession(host, pane.sessionId), host, { ...pane, sessionId: pane.sessionId, ...(this.isLive(host, pane.sessionId) ? { status: "unknown" as const } : {}) }, at);
    this.save(next, at);
    // 이름만 바뀐 것도 웹이 목록을 다시 읽게(상태는 그대로 — 알림은 state === prevState 를 건너뛴다)
    if (wsChanged) this.bus.publish("cc.session_updated", { host, sessionId: next.sessionId, state: next.state, prevState: next.state, workspace: true });
  }

  herdrClosed(host: string, at: string, pane: string): void {
    for (const s of this.repo.liveCcSessions(host)) if (s.pane === pane) this.put(endSession(s, at));
  }

  snapshot(host: string, at: string, available: boolean, panes: HerdrPane[]): void {
    for (const p of panes) this.herdr(host, at, p);
    // herdr 밖 세션 중 오래 소식 없는 것(끝난 소식을 놓친 것) 정리 — 1분마다 오는 스냅숏에 얹는다
    for (const s of this.repo.liveCcSessions(host)) if (!this.isLive(host, s.sessionId) && isStaleOffHerdr(s, at)) this.put(endSession(s, at));
    if (!available) return;
    // herdr 에서 보던 세션인데 목록에 없으면 끝난 것(pane 이 닫혔거나 다른 세션으로 바뀜).
    // 방금 소식이 온 세션은 빼 둔다: SessionStart hook 이 herdr 보다 먼저 새 세션을 알려 줄 수 있다.
    const alive = new Set(panes.filter((p) => p.sessionId).map((p) => `${p.pane}|${p.sessionId}`));
    const settled = new Date(Date.parse(at) - SNAPSHOT_GRACE_MS).toISOString();
    // hook 이 오는 세션은 그 pane 에 Claude 가 아예 없을 때만 끝낸다(다른 세션 ID 가 보이는 건 herdr 가 늦은 것).
    const claudePanes = new Set(panes.map((p) => p.pane));
    for (const s of this.repo.liveCcSessions(host)) {
      if (this.isLive(host, s.sessionId)) continue;
      if (!s.viaHerdr || alive.has(`${s.pane}|${s.sessionId}`) || s.updatedAt > settled) continue;
      if (s.hooked && s.pane && claudePanes.has(s.pane)) continue;
      this.put(endSession(s, at));
    }
  }

  permRequest(host: string, r: PermRequest): void {
    // 새 relay 가 옛 연결을 밀어내고 붙으면 hostDown 없이 같은 요청이 다시 온다
    if (this.repo.findPendingCcByReq(r.reqId)) return;
    const session = applyPermissionRequest(this.repo.getCcSession(host, r.sessionId), host, r, r.at);
    this.save(session, r.at);

    // 질문은 정책으로 넘기지 않는다 — 사용자가 답해야 한다
    const d = r.questions ? { kind: "ask" as const, danger: false, reason: "" } : decidePermission({ toolName: r.toolName, toolInput: r.toolInput }, this.policy.current());
    const what = r.questions ? describeQuestions(r.questions) : describeTool(r.toolName, r.toolInput);
    if (d.kind === "allow") {
      this.repo.audit("policy", "cc.permission.auto_allowed", `${host}/${r.sessionId}`, { tool: r.toolName, what: cut(what, 500), reason: d.reason, cwd: r.cwd });
      void this.hub.sendDecision(host, r.reqId, "allow").then((x) => {
        if (!x.ok) this.repo.audit("core", "cc.permission.delivery_failed", host, { reqId: r.reqId, behavior: "allow", error: x.error });
      });
      return;
    }
    const ttlMs = Math.max(10_000, new Date(r.deadline).getTime() - Date.now());
    const label = this.displayName(session);
    const card = this.approvals.proposePending(
      {
        source: "cc",
        threadId: null,
        action: ACTION_PERMISSION,
        summary: r.questions
          ? cut(t("coreWork.ccQuestionSummary", { label, question: oneLine(r.questions[0]!.question), more: "" }), 120)
          : cut(t("coreWork.ccPermSummary", { label, tool: r.toolName, what: oneLine(what) }), 120),
        detail: [
          t("coreWork.ccLineHost", { host }),
          t("coreWork.ccLineSession", { name: `${label}${r.pane ? ` (${r.pane})` : ""}` }),
          t("coreWork.ccLineFolder", { cwd: r.cwd ?? "-" }),
          ...(r.permissionMode ? [t("coreWork.ccLinePermMode", { mode: r.permissionMode })] : []),
          t("coreWork.ccLineTool", { tool: r.toolName }),
          "",
          what,
          ...(d.danger ? ["", t("coreWork.ccDanger", { reason: d.reason })] : []),
        ].join("\n"),
        payload: {
          host,
          reqId: r.reqId,
          sessionId: r.sessionId,
          pane: r.pane,
          toolName: r.toolName,
          danger: d.danger,
          ...(r.questions ? { questions: r.questions } : {}),
        } satisfies PermissionPayload,
      },
      ttlMs,
      "cc",
    );
    // 맥락(G2): 질문·권한 창 바로 위 답 글(화면 읽기)로
    void this.fillContext(card, session, r.questions ? what : `${r.toolName}: ${what}`, () => this.pendingReply(host, r.sessionId));
  }

  permClosed(host: string, reqId: string, reason: "terminal" | "timeout"): void {
    const a = this.repo.findPendingCcByReq(reqId);
    if (!a) return;
    if (reason === "timeout") this.approvals.close(a.id, "expired", "timeout", t("coreWork.ccPermTimeout"));
    else this.approvals.close(a.id, "withdrawn", "terminal", t("coreWork.ccPermTerminal", { host }));
  }

  // ── 저장 ─────────────────────────────

  /** pane 을 쓰고 있는, hook 이 오는 살아 있는 다른 세션 */
  private hookOwner(host: string, pane: string, sessionId: string): CcSession | undefined {
    return this.repo.liveCcSessions(host).find((s) => s.pane === pane && s.sessionId !== sessionId && s.hooked && s.state !== "ended");
  }

  /** 저장하고, 같은 pane 을 쓰던 이전 세션(/clear 등으로 바뀜)은 끝낸다 */
  private save(s: CcSession, at: string): void {
    this.put(s);
    if (!s.pane || s.state === "ended") return;
    for (const other of this.repo.liveCcSessions(s.host)) {
      if (other.sessionId !== s.sessionId && other.pane === s.pane && other.updatedAt <= at) this.put(endSession(other, at));
    }
  }

  private put(s: CcSession): void {
    const prev = this.repo.getCcSession(s.host, s.sessionId);
    this.repo.putCcSession(s);
    if (s.state === "ended" && prev?.state !== "ended") this.withdrawDecisions(s.host, s.sessionId, t("coreWork.ccWithdrawEnded"));
    if (
      !prev ||
      prev.state !== s.state ||
      prev.title !== s.title ||
      prev.name !== s.name ||
      prev.lastMessageAt !== s.lastMessageAt ||
      prev.lastPromptAt !== s.lastPromptAt ||
      prev.branch !== s.branch ||
      prev.repoRoot !== s.repoRoot ||
      prev.remote !== s.remote ||
      JSON.stringify(prev.subagents ?? null) !== JSON.stringify(s.subagents ?? null)
    ) {
      this.bus.publish("cc.session_updated", { host: s.host, sessionId: s.sessionId, state: s.state, prevState: prev?.state ?? null });
    }
  }
}

/** 질문 카드 본문(알림·카드 글). 웹은 payload.questions 로 선택지를 그린다. */
export function describeQuestions(questions: AskQuestion[]): string {
  return questions
    .map((q) => [`${q.header ? `[${q.header}] ` : ""}${q.question}${q.multiSelect ? t("coreWork.ccMultiSelect") : ""}`, ...q.options.map((o) => `- ${o.label}${o.description ? ` — ${o.description}` : ""}`)].join("\n"))
    .join("\n\n");
}

/** 카드에 보일 도구 입력 */
export function describeTool(toolName: string, input: Record<string, unknown>): string {
  const str = (k: string) => (typeof input[k] === "string" ? (input[k] as string) : undefined);
  if (toolName === "Bash") return str("command") ?? "";
  const file = str("file_path") ?? str("notebook_path") ?? str("path");
  if (toolName === "Write") return [file, "", cut(str("content") ?? "", 1500)].filter((x) => x !== undefined).join("\n");
  if (toolName === "Edit")
    return [file, "", t("coreWork.ccEditOld"), cut(str("old_string") ?? "", 700), "", t("coreWork.ccEditNew"), cut(str("new_string") ?? "", 700)].join("\n");
  if (toolName === "WebFetch") return str("url") ?? "";
  if (file && Object.keys(input).length === 1) return file;
  return cut(JSON.stringify(input, null, 2), 2000);
}
