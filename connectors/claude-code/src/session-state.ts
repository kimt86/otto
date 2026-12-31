// Claude Code 세션 상태 계산 (순수 함수). herdr 상태와 hooks 이벤트를 시각 순으로 합친다.
// 이벤트는 늦게 도착할 수 있다(relay 버퍼 재전송) — 상태·요청·답은 각자 더 새로운 시각의 값만 받아들인다.
import { cleanHerdrTitle, type CcSessionState, type ContextUsage, type HerdrPane, type HerdrStatus, type HookEvent, type LiveSession } from "@otto/shared";
import { t } from "./i18n.ts";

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

/** ACP 세션(O-58)의 세션 값(relay acp.session 에서 — @otto/shared AcpSessionInfo 의 일부) */
export interface CcAcpExtra {
  models: { id: string; name: string }[];
  modelId: string | null;
  modes: { id: string; name: string; description?: string | undefined }[];
  modeId: string | null;
  commands: { name: string; description?: string | undefined; hint?: string | undefined }[];
  usage?: { used: number; size: number };
  /** relay 에 프로세스가 떠 있음(false 면 쉬는 세션 — 다음 명령 때 되살림) */
  running: boolean;
  turnStartedAt: string | null;
  activity: string | null;
  lastTurn: { durationSec: number; at: string; stopReason: string } | null;
  /** core 가 가진 칸 판(acp_items) */
  epoch: string | null;
  rev: number;
}

export interface CcSession {
  host: string;
  sessionId: string;
  pane: string | null;
  tabId: string | null;
  /** 터미널 제목(Claude Code 가 지은 요약 제목 등) */
  title: string;
  /** 사용자가 /rename 으로 붙인 세션 이름. 있으면 제목보다 앞선다. 예전 행에는 없다. */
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
  /**
   * 세션 폴더의 git 저장소 맨 위 폴더(F2-4 — relay caps cc.repoRoot 가 알려 줌, worktree 면 본 저장소). 프로젝트를 cwd 대신 이 폴더로 묶는다.
   * 저장소가 아니거나 옛 relay 면 없다. cwd 가 바뀌었는데 새 값이 안 오면 지운다(다른 폴더의 맨 위로 잘못 묶이지 않게).
   */
  repoRoot?: string;
  /** repoRoot 저장소의 다듬은 원격 주소(shared git-remote.ts). null = 원격 주소 없음, 칸이 없으면 모름(옛 relay) */
  remote?: string | null;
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
  /**
   * ACP 세션(O-58)의 에이전트 id(agents.ts — "agy" 등). 있으면 Claude Code 세션이 아니다: pane 이 없고(herdr 밖),
   * 보내기·멈추기·모델·모드는 relay 의 ACP 호스트로 간다(apps/core/src/cc/acp.ts). Claude 세션에는 이 칸이 없다.
   */
  agent?: string;
  /** ACP 세션 값(모델·모드 목록, 칸 판 epoch·rev, 진행) — agent 가 있을 때만 */
  acp?: CcAcpExtra;
  startedAt: string;
  updatedAt: string;
  endedAt: string | null;
}

/** 세션 상황 네 줄(CcSession.situation) — 사용자가 잊고 있다 돌아와도 이어 가게 */
export interface CcSituation {
  /** 사용자가 최근에 시킨 것(「~해 달라고 함」) */
  asked: string;
  /** 세션이 한 일과 결과(「~함」) */
  did: string;
  /** 세션이 사용자의 답·결정·확인을 기다리면 사용자가 할 행동(「~하기」), 아니면 null */
  wait: string | null;
  /** 기다리는 것이 없을 때 다음에 할 만한 일 하나(「~하기」, 모모 추천), 없으면 null */
  next: string | null;
  /** 어느 답으로 만들었나(그 Stop 의 lastMessageAt) — 세션이 새로 답하면 낡은 것 */
  from: string;
  /** 만든 시각 */
  at: string;
  /** 모델이 못 만들어 지시·답 앞부분으로 채웠나 */
  fallback?: boolean;
  /** 사용자가 「했음」을 누른 시각 — 다음 할 일에서 뺀다(새 상황이 오면 지워짐) */
  doneAt?: string | null;
}

export const HERDR_STATE: Record<HerdrStatus, CcSessionState> = {
  working: "working",
  blocked: "needs_attention",
  idle: "waiting_input",
  done: "done",
  unknown: "unknown",
};


function blank(host: string, sessionId: string, at: string): CcSession {
  return {
    host,
    sessionId,
    pane: null,
    tabId: null,
    title: "",
    cwd: null,
    state: "unknown",
    stateAt: "",
    lastPrompt: null,
    lastPromptAt: null,
    lastMessage: null,
    lastMessageAt: null,
    lastError: null,
    viaHerdr: false,
    hooked: false,
    startedAt: at,
    updatedAt: at,
    endedAt: null,
  };
}

const later = (a: string, b: string) => (a > b ? a : b);

/**
 * 끝난 세션을 herdr 정보로는 이 시간 동안 되살리지 않는다.
 * /clear 직후 herdr 는 새 세션 ID 를 알기 전까지 이전 세션 ID 로 상태를 몇 초 더 보낸다(2026-10-18 실측).
 * 진짜 resume 은 SessionStart hook 이 바로 되살린다.
 */
export const HERDR_REVIVE_GRACE_MS = 120_000;

/** hook 이 정한 상태는 이 시간 동안 herdr 가 바꾸지 못한다(둘의 도착 순서가 뒤바뀔 수 있음). 놓친 변화는 1분마다 오는 스냅숏이 맞춘다. */
export const HOOK_SETTLE_MS = 3_000;

function withState(s: CcSession, state: CcSessionState, at: string): CcSession {
  // 더 오래된 이벤트는 상태를 바꾸지 않는다. 끝난 세션도 더 새로운 이벤트(resume 등)가 오면 다시 살아난다.
  if (at < s.stateAt) return s;
  return { ...s, state, stateAt: at, ...(state === "ended" ? { endedAt: s.endedAt ?? at } : { endedAt: null }) };
}

/** 끝난 것으로 보는 백그라운드 작업 상태(이 밖의 값은 아직 도는 중으로 본다) */
const BG_FINISHED = new Set(["completed", "failed", "killed", "stopped", "cancelled", "canceled", "error"]);

/**
 * 메인 턴이 끝난 뒤에도 도는 백그라운드 서브에이전트 수. 셸 작업(개발 서버 등)은 세지 않는다 —
 * 끝나지 않는 셸이 있으면 세션이 영영 "작업 중"으로 남기 때문.
 */
export function runningAgents(bg: HookEvent["background"]): number {
  return (bg ?? []).filter((t) => t.type === "subagent" && !BG_FINISHED.has(t.status)).length;
}

/** Claude Code 가 사람 대신 넣는 차례(백그라운드 작업 알림 등). 차례는 시작되지만 "마지막 요청"으로 보이지 않게. */
/** 사람이 보낸 요청이 아닌 차례: 백그라운드 알림, 서브에이전트 보고(<agent-message …>, 12-04 — 「시킨 것」에 보고 원문이 보였다) */
const isSystemPrompt = (p: string) => /^<(task-notification|system-reminder|agent-message[\s>]|cross-session-message[\s>])/.test(p.trimStart());

/**
 * 시작 없이 끝만 온, 기록 폴더에 meta.json 이 없는 서브 에이전트(가짜).
 * Claude Code 내부 보조 에이전트로 보이는 것이 약 30초마다 새 ID·빈 agent_type 으로 SubagentStop 만 보낸다(2026-10-22 운영 relay 로그·DB 사본,
 * 그 ID 들의 <세션>/subagents/ 에 jsonl·meta.json 이 없음). relay 는 meta.json 을 읽은 때만 agentDescription 을 붙이므로
 * (기록 폴더의 meta.json 171개 모두 description 이 있음) 설명이 없으면 meta.json 이 없는 것으로 본다.
 * 예전 코드가 이미 쌓은 것(종류·설명 없음, 시작 = 끝 시각)도 같은 모양이라 함께 거른다.
 */
const isPhantom = (a: CcSubagent) => a.state === "done" && !a.type && !a.description && a.startedAt === a.endedAt;

/**
 * 서브 에이전트 시작·끝 반영. 같은 ID 가 다시 시작하면(resume) 다시 running. 끝을 먼저 받으면 meta.json 이 있을 때(설명이 왔을 때)만 끝난 것으로 넣는다.
 * 시작 때 설명이 비었으면(meta.json 이 아직 없음) 끝 때 relay 가 읽어 온 설명으로 채운다. 무시하면 받은 목록을 그대로 돌려준다.
 */
export function applySubagent(list: CcSubagent[] | undefined, ev: HookEvent, at: string): CcSubagent[] | undefined {
  if (!ev.agentId) return list;
  const all = (list ?? []).filter((a) => !isPhantom(a));
  const i = all.findIndex((a) => a.id === ev.agentId);
  const prev = i >= 0 ? all[i]! : undefined;
  const meta = { ...(ev.agentType ? { type: ev.agentType } : prev?.type ? { type: prev.type } : {}), ...(ev.agentDescription ? { description: ev.agentDescription } : prev?.description ? { description: prev.description } : {}) };
  let next: CcSubagent;
  if (ev.hook === "SubagentStart") {
    // 끝난 뒤에 늦게 온 시작은 무시
    if (prev && prev.state === "done" && prev.endedAt && at < prev.endedAt) return list;
    next = { id: ev.agentId, ...meta, state: "running", startedAt: prev?.state === "running" ? prev.startedAt : at };
  } else {
    // 시작을 못 본 끝: meta.json 이 없으면(설명 없음) 목록에 넣지 않는다
    if (!prev && !ev.agentDescription) return all.length === (list?.length ?? 0) ? list : all;
    if (prev && at < prev.startedAt) return list;
    next = { id: ev.agentId, ...meta, state: "done", startedAt: prev?.startedAt ?? at, endedAt: at };
  }
  if (i >= 0) all[i] = next;
  else all.push(next);
  // 넘치면 끝난 것 중 오래된 것부터
  while (all.length > MAX_SUBAGENTS) {
    const old = all.findIndex((a) => a.state === "done");
    all.splice(old >= 0 ? old : 0, 1);
  }
  return all;
}

/** 아직 running 인 서브 에이전트를 끝난 것으로(세션 끝·메인 턴이 끝났는데 백그라운드도 없음 — SubagentStop 을 놓쳤을 때의 안전망) */
function finishSubagents(list: CcSubagent[] | undefined, at: string): CcSubagent[] | undefined {
  if (!list?.some((a) => a.state === "running")) return list;
  return list.map((a) => (a.state === "running" ? { ...a, state: "done" as const, endedAt: later(at, a.startedAt) } : a));
}

/** 소식의 repoRoot 반영: 있으면 그 값, 없는데 cwd 가 바뀌면 지움(같은 폴더의 칸 없는 소식 — 이름만 다시 보냄 등 — 은 그대로) */
function withRepoRoot(s: CcSession, cwd: string | null, repoRoot: string | undefined, remote: string | null | undefined): CcSession {
  const { repoRoot: had, remote: hadRemote, ...rest } = s;
  if (repoRoot) {
    // 원격 주소는 그 저장소의 것 — 저장소가 바뀌었는데 안 오면 지운다
    const next = remote !== undefined ? remote : had === repoRoot ? hadRemote : undefined;
    return had === repoRoot && next === hadRemote ? s : { ...rest, repoRoot, ...(next !== undefined ? { remote: next } : {}) };
  }
  return !cwd || cwd === s.cwd || had === undefined ? s : rest;
}

/** hook 이벤트 하나를 반영. 상태를 바꾸지 않는 이벤트면 상태는 그대로. */
export function applyHook(prev: CcSession | undefined, host: string, ev: HookEvent, at: string): CcSession {
  let s = prev ?? blank(host, ev.sessionId, at);
  s = { ...s, hooked: true, updatedAt: later(s.updatedAt, at) };
  s = withRepoRoot(s, ev.cwd, ev.repoRoot, ev.remote);
  if (ev.cwd) s.cwd = ev.cwd;
  if (ev.name) s.name = ev.name;
  if (ev.branch) s.branch = ev.branch;
  // hook 에 herdr pane 이 실려 왔다 = herdr 안에서 도는 세션(바로 프롬프트를 보낼 수 있다)
  if (ev.pane) {
    s.pane = ev.pane;
    s.viaHerdr = true;
  }
  // 백그라운드 세션(relay 가 가림)은 herdr 칸이 없다 — 전에 물려받은 남의 칸을 기억했으면 지운다(그 칸의 세션을 끝내지 않게)
  if (ev.bgSession) {
    s.pane = null;
    s.viaHerdr = false;
  }

  switch (ev.hook) {
    case "SessionStart":
      if (ev.title && !s.title) s.title = ev.title;
      // 맥락 압축은 새 시작이 아니다(O-104): 일하는 도중에 오고, 서브 에이전트가 압축해도 본 세션 번호로 온다(2026-12-23 실측).
      // 쉬는 중으로 바꾸면 도는 세션이 최대 1분(다음 스냅숏까지) 쉬는 것으로 보이고 도는 시간도 0 으로 돌아간다
      if (ev.source === "compact" && s.state !== "unknown" && s.state !== "ended") return s;
      return withState(s, "waiting_input", at);
    case "UserPromptSubmit":
      if (ev.prompt !== undefined && !isSystemPrompt(ev.prompt) && (!s.lastPromptAt || at >= s.lastPromptAt)) {
        s.lastPrompt = ev.prompt;
        s.lastPromptAt = at;
      }
      return withState({ ...s, lastError: null }, "working", at);
    case "Stop":
      if (ev.lastMessage !== undefined && (!s.lastMessageAt || at >= s.lastMessageAt)) {
        s.lastMessage = ev.lastMessage;
        s.lastMessageAt = at;
      }
      if (at < s.stateAt) return s;
      s.background = runningAgents(ev.background);
      // 메인 턴이 끝났고 도는 백그라운드 서브 에이전트도 없다 → 남은 running 은 SubagentStop 을 놓친 것
      if (s.background === 0) {
        const done = finishSubagents(s.subagents, at);
        if (done) s.subagents = done;
      }
      return withState(s, s.background > 0 ? "working" : "done", at);
    case "StopFailure":
      return withState({ ...s, background: 0, lastError: ev.error ?? t("connectors.ccStoppedByError") }, "error", at);
    case "Notification":
      if (ev.notificationType === "permission_prompt") return withState(s, "needs_attention", at);
      if (ev.notificationType === "idle_prompt") return withState(s, "waiting_input", at);
      return s;
    case "SessionEnd": {
      const done = finishSubagents(s.subagents, at);
      return withState({ ...s, background: 0, ...(done ? { subagents: done } : {}) }, "ended", at);
    }
    case "SubagentStart":
    case "SubagentStop": {
      // 상태는 바꾸지 않는다(서브 에이전트는 메인 턴 안이나 백그라운드에서 돈다 — 백그라운드는 Stop 의 background 가 본다).
      // 무시한 이벤트(시작 없는 가짜 끝 등)면 목록도 그대로
      const subagents = applySubagent(s.subagents, ev, at);
      return subagents === s.subagents || !subagents ? s : { ...s, subagents };
    }
  }
}

/** 상태줄에서 온 컨텍스트 사용량. 더 새로운 값만. 상태·갱신 시각은 건드리지 않는다(상태줄은 세션이 쉬어도 다시 그려진다). */
export function applyContext(s: CcSession, ctx: ContextUsage, at: string): CcSession {
  if (s.ctx && at < s.ctx.at) return s;
  return { ...s, ctx: { ...ctx, at } };
}

/** 권한 요청이 들어옴: 응답 필요 */
export function applyPermissionRequest(prev: CcSession | undefined, host: string, r: { sessionId: string; pane: string | null; cwd: string | null }, at: string): CcSession {
  let s = prev ?? blank(host, r.sessionId, at);
  s = { ...s, hooked: true, updatedAt: later(s.updatedAt, at), ...(r.cwd ? { cwd: r.cwd } : {}), ...(r.pane ? { pane: r.pane, viaHerdr: true } : {}) };
  return withState(s, "needs_attention", at);
}

/**
 * Claude Code 가 적은 상태(O-119) 반영. at: relay 가 파일을 읽은 때, since: 그 상태가 된 때.
 * hook 보다 새로 바뀌었거나, hook 뒤로 HOOK_SETTLE_MS 가 지났는데도 어긋나 있으면 파일을 믿는다(놓친 hook · 자동으로 허용한 권한).
 * 「끝냄」은 쉬는 중의 한 갈래라 그대로 두고, 백그라운드 서브 에이전트를 기다리는 「작업 중」도 쉬는 상태로 바꾸지 않는다.
 */
export function applyLive(s: CcSession, l: LiveSession, at: string): CcSession {
  if (l.since <= s.stateAt && Date.parse(at) - Date.parse(s.stateAt) < HOOK_SETTLE_MS && l.status !== "waiting") return s;
  if (s.state === "ended" && l.since <= (s.endedAt ?? s.stateAt)) return s;
  const idle = l.status === "idle" || l.status === "shell";
  if (idle && (s.state === "done" || s.state === "error" || (s.state === "working" && (s.background ?? 0) > 0))) return s;
  const next: CcSessionState = idle ? "waiting_input" : l.status === "busy" ? "working" : "needs_attention";
  if (next === s.state) return s;
  return { ...withState(s, next, later(l.since, s.stateAt)), updatedAt: later(s.updatedAt, l.since) };
}

/** herdr pane 상태 반영. pane 에 세션 ID 가 없으면(시작 중) 호출하지 않는다. */
export function applyHerdr(prev: CcSession | undefined, host: string, p: HerdrPane & { sessionId: string }, at: string): CcSession {
  if (prev?.state === "ended" && prev.endedAt && Date.parse(at) - Date.parse(prev.endedAt) < HERDR_REVIVE_GRACE_MS) return prev;
  let s = withRepoRoot(prev ?? blank(host, p.sessionId, at), p.cwd, p.repoRoot, p.remote);
  s = {
    ...s,
    pane: p.pane,
    tabId: p.tabId,
    viaHerdr: true,
    updatedAt: later(s.updatedAt, at),
    ...(p.cwd ? { cwd: p.cwd } : {}),
    ...(cleanHerdrTitle(p.title) ? { title: cleanHerdrTitle(p.title) } : {}),
    ...(p.name ? { name: p.name } : {}),
    ...(p.branch ? { branch: p.branch } : {}),
  };
  // herdr 가 이 세션을 보고 있다 = 살아 있음. unknown 은 상태를 덮지 않는다.
  if (p.status === "unknown") return s.state === "ended" ? withState(s, "unknown", at) : s;
  if (s.hooked && s.state !== "ended") {
    if (Date.parse(at) - Date.parse(s.stateAt) < HOOK_SETTLE_MS) return s;
    // 백그라운드 서브에이전트를 기다리는 중이면 herdr 의 done·idle(메인 턴만 본 것)로 바꾸지 않는다
    if (s.state === "working" && (s.background ?? 0) > 0 && (p.status === "done" || p.status === "idle")) return s;
    const next = herdrForHooked(s.state, p.status);
    return next && next !== s.state ? withState(s, next, at) : s;
  }
  return withState(s, HERDR_STATE[p.status], at);
}

/**
 * hook 이 오는 세션에서 herdr 상태로 바꿔도 되는 경우: hook 이 못 보는 변화만.
 * - done 은 작업 중·응답 필요일 때만 "입력 대기"로: 중단(Esc, 권한 대화상자에서 No)은 Stop hook 이 오지 않는다.
 *   막 시작한 세션·/clear 직후에도 herdr 는 done 을 보고하므로 그때는 쓰지 않는다. 완료는 Stop hook 으로만.
 * - working 은 응답 필요(터미널에서 권한에 답함)·입력 대기에서만. Stop 뒤에 늦게 온 working 이 완료를 덮지 않게.
 * - idle 은 언제든(완료를 사용자가 봤음), blocked 도 언제든.
 */
function herdrForHooked(cur: CcSessionState, status: Exclude<HerdrStatus, "unknown">): CcSessionState | null {
  switch (status) {
    case "blocked":
      return "needs_attention";
    case "idle":
      return "waiting_input";
    case "working":
      return cur === "needs_attention" || cur === "waiting_input" || cur === "unknown" ? "working" : null;
    case "done":
      return cur === "working" || cur === "needs_attention" ? "waiting_input" : null;
  }
}

/**
 * herdr 밖 세션(헤드리스 `claude -p`, 다른 터미널)은 살아 있는지 알려 주는 곳이 hook 뿐이다.
 * relay 가 잠깐 꺼진 사이 Stop·SessionEnd 가 오면 그 소식은 사라져 "작업 중"으로 영영 남는다(2026-10-18 acmeco 자동 실행에서 겪음).
 * → 이 시간 넘게 소식이 없으면 끝난 것으로 본다. 진짜 살아 있었다면 다음 hook 이 다시 살린다.
 */
export const OFF_HERDR_STALE_MS = 6 * 3600_000;

export function isStaleOffHerdr(s: CcSession, now: string): boolean {
  // ACP 세션(O-58)은 herdr 밖이지만 relay 가 살아 있는 동안 남는다 — 오래 조용해도 끝내지 않는다
  return !s.viaHerdr && !s.agent && s.state !== "ended" && Date.parse(now) - Date.parse(s.updatedAt) > OFF_HERDR_STALE_MS;
}

/** pane 이 닫혔거나 같은 pane 에 다른 세션이 들어옴(/clear 등) */
export function endSession(s: CcSession, at: string): CcSession {
  if (s.state === "ended") return s;
  return { ...withState(s, "ended", later(at, s.stateAt)), updatedAt: later(s.updatedAt, at) };
}
