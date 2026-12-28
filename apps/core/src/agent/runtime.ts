// 상주 세션 관리자(모모 agent/runtime.ts → U04): thread 별 ThreadSession 을 열고, 유휴·개수 상한에 따라 닫는다.
// 닫힌 thread 에 다음 메시지가 오면 저장해 둔 SDK 세션 ID 로 resume 한다.
//
// 모모와 다른 점:
//  - 도구 서버는 주입식 레지스트리(agent/registry.ts)에서 만든다. 이 파일은 google·cc·listen·projects·nanalog 를 import 하지 않는다
//    (runtime-imports 시험이 지킨다). 도구 0개여도 돈다.
//  - 나날로그 정리 턴(쓰기 도구 막기)은 없앴다(O-15 — 나날로그 도구를 옮기지 않음).
//  - 코치 자리 턴(브리핑·돌아보기·주 중반 점검, O-18)은 턴 머리에 <coach> 지시를 붙인다. 보통 대화에는 붙지 않는다.
//  - 대화 시트를 연 탭·화면(view)을 턴 머리 <view> 로 넘긴다(frame 4차 — 모든 탭 아래 입력칸).
//  - 유휴 닫기·소식 줄 교대 타이머는 생성자에서 돌리지 않고 tick() 으로 낸다 — agent 모듈 background 가 부른다(OTTO_BACKGROUND=off 면 타이머 없음).
import { withAnswerLanguage } from "@otto/shared/i18n";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { Options } from "@anthropic-ai/claude-agent-sdk";
import { reportSummary } from "@otto/shared/report-summary";
import type { ApprovalService } from "../approvals/service.ts";
import type { ChatBrainPort } from "../brain/chat.ts";
import type { Config } from "../config.ts";
import type { Fact, Message, Repo, Thread } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";
import { recalledBlock, type FactMemory } from "../memory/facts.ts";
import type { MemoryStore } from "../memory/store.ts";
import { buildRecoverSeed, buildSideSeed, ccSentOf, ccSentText, recentTail, type OttoLine } from "../otto/line.ts";
import { modelFor } from "./models.ts";
import { ToolRegistry, type ExternalContext, type TurnDoc, type WakeContext, type WakeWriter } from "./registry.ts";
import { ThreadSession, Turn, turnFailure, type QueryFn, type UserBlock } from "./session.ts";
import { buildSystemPrompt, coachBlock, contextHeader, isCoachSeat, stripHeaders, type CoachSeat, type ViewContext } from "./system-prompt.ts";
import { decideTool, WEB_TOOLS } from "./tool-gate.ts";
import { turnArtifacts } from "./turn-tools.ts";

export interface RuntimeDeps {
  cfg: Config;
  repo: Repo;
  bus: EventBus;
  memory: MemoryStore;
  queryFn: QueryFn;
  /** 도구 레지스트리. 없으면 빈 것(도구 0개 — 웹 읽기 둘만) */
  tools?: ToolRegistry;
  /** 승인 서비스 — 지난 턴 뒤 결정된 승인을 알리고, 쓰기 도구가 제안한다 */
  approvals?: ApprovalService;
  /** 소식 줄(교대) — 있으면 그 대화는 씨앗을 받고, 턴마다 교대를 판단한다 */
  line?: OttoLine;
  /** 기억 L3 사실 기록 — 있으면 말할 때마다 미리 찾아 붙인다(사실 도구는 memory 묶음이 등록) */
  facts?: FactMemory;
  /** 「오토야」 턴의 쓰기(U29 말 명령 서비스) — 없으면 그 턴도 보통 승인 카드 */
  wakeWrite?: WakeWriter;
  /**
   * 두뇌 chat 역할(O-51 ①): 대화를 열 때 물어 claude-sdk 밖 제공자면 그 QueryFn 을 쓴다. 없거나 null 이면 queryFn(Agent SDK) 그대로.
   * 그 길은 SDK 세션 파일이 없어 resume 대신 DB 최근 원문 씨앗을 시스템 지시에 붙인다(따로 연 대화 — 소식 줄은 교대 씨앗에 원문이 있다).
   */
  chatBrain?: ChatBrainPort;
}

/** 턴 종류. report: 들어온 소식으로 먼저 말하기, briefing·review·midweek: 코치 자리(O-18) */
export type TurnKind = "report" | CoachSeat;

export interface SendOptions {
  kind?: TurnKind;
  /** 이 보고가 어느 코드 세션 일로 쓰였나 → meta.source */
  source?: { host: string; sessionId: string };
  /** 첨부(사진·PDF) 내용 블록 */
  blocks?: readonly UserBlock[];
  /** 대화 시트를 연 탭·화면 */
  view?: ViewContext | null;
  /**
   * false 면 otto.report 에 push:false — 알림 엔진이 이 보고로 알림을 만들지 않는다(대화에만).
   * 브리핑·정리(U31)는 리듬 스케줄러가 제 알림(rhythm:<종류>:<날짜>)을 따로 내므로 두 번 울리지 않게.
   */
  push?: boolean;
  /** 「오토야」로 시작한 말(U29 — O-14): 이 턴의 쓰기 도구는 되돌릴 수 있으면 바로 실행, 아니면 확인 카드 */
  wake?: WakeContext;
  /** 보고 푸시를 누르면 오늘 화면 대신 이 대화를 연다(O-60 공유 — 공유마다 따로 연 대화) */
  openThread?: boolean;
  /** 바깥 에이전트(MCP otto_say — O-75)가 보낸 말: 이 턴 동안 비밀 보관함 도구를 닫는다(registry EXTERNAL_SEALED) */
  external?: ExternalContext;
  /** 등록해 둔 자동화가 도는 차례(O-118) → meta.automation, 그 턴 동안 automationBlock */
  automation?: { id: string; name: string };
}

/** 하위 프로세스(Claude Code) 환경. `env` 옵션은 process.env 를 통째로 대체하므로 필요한 것만 명시한다. */
/** token: 열쇠를 꺼내는 곳을 바꿀 때(계정 전환). 없으면 지금 계정(cfg.claudeOauthToken) */
export function childEnv(cfg: Config, configDir: string, token?: () => string | undefined): Record<string, string | undefined> {
  const pick = (k: string) => process.env[k];
  const env: Record<string, string | undefined> = {
    PATH: pick("PATH"),
    HOME: pick("HOME"),
    USER: pick("USER"),
    LANG: pick("LANG") ?? "ko_KR.UTF-8",
    TMPDIR: pick("TMPDIR"),
    // 사용자의 ~/.claude(설정·hooks·세션 기록)와 분리
    CLAUDE_CONFIG_DIR: configDir,
    // claude.ai 커넥터가 세션에 섞여 들어오지 않게
    ENABLE_CLAUDEAI_MCP_SERVERS: "false",
    CLAUDE_AGENT_SDK_CLIENT_APP: "otto/0.1",
  };
  // 토큰은 꺼낼 때마다 지금 계정 것 — SDK 가 프로세스를 띄울 때 이 칸을 읽으므로 전환 뒤 다음 호출부터 새 계정이다.
  Object.defineProperty(env, "CLAUDE_CODE_OAUTH_TOKEN", { get: () => (token ? token() : cfg.claudeOauthToken), enumerable: true, configurable: true });
  return env;
}

/** 에이전트 작업 폴더(SDK cwd)·설정 폴더 — 데이터 폴더 안(사용자 홈·저장소가 아님) */
export const agentDirs = (cfg: Pick<Config, "dataDir">) => ({ workDir: path.join(cfg.dataDir, "agent-workdir"), configDir: path.join(cfg.dataDir, "claude-config") });

/** 시스템 지시 틀·대화 모델·도구 안내가 바뀌면(배포) 소식 줄을 교대하려고 쓰는 해시 */
export function promptHash(cfg: Pick<Config, "models" | "ownerName">, tools?: ToolRegistry): string {
  return createHash("sha256")
    .update(`${modelFor(cfg, "chat")}\n${buildSystemPrompt("", { ownerName: cfg.ownerName, guides: tools?.guides() ?? [] })}`)
    .digest("hex")
    .slice(0, 16);
}

/** 보고 턴에서 "알릴 것 없음" */
export const SILENT = "(조용)"; // i18n-ignore — 모델과 맞춘 표지(화면에 안 나감)
/** 사용자가 세션에 직접 보낸 글 중 OTTO 에게 이미 알린 것(kv — 모모 열쇠 그대로): 마지막 시각과 그 시각의 메시지 id */
const CC_SENT_FED_KEY = "momo.ccSent.fed";
/** 처음(kv 없음)엔 이만큼 앞까지만 본다 */
const CC_SENT_LOOKBACK_MS = 24 * 3600_000;
/** 알릴 때 한 글의 상한 */
const CC_SENT_CHARS = 4000;
/** resume 할 세션 기록(claude-config/projects/…/<id>.jsonl)이 없을 때 Claude Code 가 내는 글(SDK 0.3.300: result error_during_execution 의 errors) */
export const isMissingSession = (error: string) => /No conversation found with session ID/i.test(error);
const isSilent = (content: string) => content.trim().replace(/[.。]$/, "") === SILENT;

export class AgentRuntime {
  private readonly deps: RuntimeDeps;
  private readonly tools: ToolRegistry;
  private readonly sessions = new Map<string, ThreadSession>();
  readonly workDir: string;
  private readonly configDir: string;
  /** 열린 세션이 어느 SDK 세션으로 열렸나(교대하면 thread 의 값이 바뀐다) */
  private readonly openedAs = new Map<string, string>();
  /** 계정 전환 차례(recycleIdle 마다 +1)와 세션마다 열 때의 차례 — 다르면 쉬는 때 다시 연다 */
  private accountGen = 0;
  private readonly openedGen = new Map<string, number>();
  /** 이 턴에 미리 찾아 붙인 사실(답 메시지에 남겨 "이 답에 쓴 기억"으로 보인다) */
  private readonly recalled = new Map<string, Fact[]>();
  /** 「오토야」 턴 중인 대화 → 그 말(U29). 턴이 끝나면 지운다 */
  private readonly wakeTurns = new Map<string, WakeContext>();
  /** 바깥 에이전트 턴 중인 대화 → 그 앱(O-75). 턴이 끝나면 지운다 */
  private readonly externalTurns = new Map<string, ExternalContext>();
  /** 자동화가 도는 중인 대화(O-118). 턴이 끝나면 지운다 */
  private readonly automationTurns = new Set<string>();
  /** 이 턴에 띄운 대화 안 문서(O-77). 답을 저장할 때 meta.docs 로 옮긴다 */
  private readonly turnDocs = new Map<string, TurnDoc[]>();
  /** resume 실패로 새 세션을 열 대화 → 씨앗(DB 최근 원문). 다음에 열 때 한 번 쓴다(C2-1) */
  private readonly recoverSeeds = new Map<string, string>();

  constructor(deps: RuntimeDeps) {
    this.deps = deps;
    this.tools = deps.tools ?? new ToolRegistry();
    const dirs = agentDirs(deps.cfg);
    this.workDir = dirs.workDir;
    this.configDir = dirs.configDir;
    mkdirSync(this.workDir, { recursive: true });
    mkdirSync(this.configDir, { recursive: true });
    const line = deps.line;
    line?.attach({ isBusy: () => this.isBusy(line.threadId), close: () => this.closeThread(line.threadId) });
  }

  get openCount(): number {
    return this.sessions.size;
  }

  /** 그 대화가 지금 「오토야」 턴 중이면 그 말(U29 — 쓰기 도구가 ToolCtx.wake 로 본다). 아니면 null */
  wakeOf(threadId: string): WakeContext | null {
    return this.wakeTurns.get(threadId) ?? null;
  }

  /** 그 대화가 지금 바깥 에이전트 턴 중이면 그 앱(O-75). 아니면 null */
  externalOf(threadId: string): ExternalContext | null {
    return this.externalTurns.get(threadId) ?? null;
  }

  /** 같은 문서를 한 턴에 여러 번 고치면 마지막 판만 */
  private attachDoc(threadId: string, d: TurnDoc): void {
    this.turnDocs.set(threadId, [...(this.turnDocs.get(threadId) ?? []).filter((x) => x.id !== d.id), d]);
  }

  isBusy(threadId: string): boolean {
    return this.sessions.get(threadId)?.busy ?? false;
  }

  /** 30초쯤마다(agent 모듈 background): 오래 쉰 세션 닫기, 소식 줄 교대 판단 */
  tick(): void {
    this.closeIdle();
    this.deps.line?.tick();
  }

  /**
   * 사용자 메시지를 보내고 턴 스트림을 돌려준다. 턴이 끝나면 assistant 메시지를 저장하고 이벤트를 발행한다.
   * kind "report": 사용자가 아니라 OTTO 에게 들어온 소식으로 여는 턴 — 답은 "보고"로 저장하고, 정확히 SILENT 만 답하면 저장하지 않는다.
   * kind briefing·review·midweek: 코치 자리 턴 — 턴 머리에 <coach> 지시를 붙이고, 보고처럼 저장하되 SILENT 여도 늘 저장한다(meta.coach, 브리핑은 meta.briefing).
   * 보고·코치 턴의 모델 호출이 실패하면(turnFailure) 저장·otto.report 없이 감사 로그(otto.<kind>.failed)만.
   * 보고 답에는 meta.title(본문 첫 줄 — 모델 없이 코드로)을 단다. source → meta.source.
   */
  send(thread: Thread, text: string, opts: SendOptions = {}): Turn {
    let session = this.getOrOpen(thread);
    // 지난 턴 이후 결정·실행된 승인 결과를 OTTO 에게 알린다(한 번만).
    const notified = this.deps.approvals?.takeUnnotified(thread.id) ?? [];
    const updates = notified.map((a) => ({
      summary: a.summary,
      status: a.status,
      execStatus: a.execStatus,
      result: a.execResult ? [a.execResult.text, a.execResult.ref && `(${a.execResult.ref})`, a.execResult.link].filter(Boolean).join(" ") : null,
    }));
    // 이 턴에 정책으로 자동 실행된 승인을 찾을 기준 시각(결과물 카드)
    const turnStartedAt = new Date().toISOString();
    // 지난 턴 뒤에 사용자가 대화에서 세션에 바로 보낸 글 — 이 턴 기록에 넣는다(한 번만)
    const direct = this.directSends(thread.id);
    const coach = isCoachSeat(opts.kind) ? `${coachBlock(opts.kind)}\n\n` : "";
    const prompt = `${contextHeader(new Date(), updates, opts.view ?? null)}\n\n${coach}${direct.text ? `${direct.text}\n\n` : ""}${text}`;
    // session.send 가 thread_busy 로 던지면 표시를 건드리지 않는다 — 앞 턴(바깥 턴일 수 있음)이 아직 돌고 있으니
    // 그 턴의 봉인(external)·말 명령(wake) 표시를 지우면 안 된다(O-75 보안 검토 3). 보낸 뒤에 바꿔도 도구 부름은 다음 틱부터라 늦지 않다.
    const first = session.send(prompt, opts.blocks ?? []);
    // 「오토야」 턴 표시(U29): 이 턴 동안만 쓰기 도구가 말 명령 서비스로 간다
    if (opts.wake) this.wakeTurns.set(thread.id, opts.wake);
    else this.wakeTurns.delete(thread.id);
    if (opts.external) this.externalTurns.set(thread.id, opts.external);
    else this.externalTurns.delete(thread.id);
    if (opts.automation) this.automationTurns.add(thread.id);
    else this.automationTurns.delete(thread.id);
    this.turnDocs.delete(thread.id);
    const turn = this.withResumeFallback(thread.id, first, text, (s) => {
      session = s;
      return s.send(prompt, opts.blocks ?? []);
    });
    direct.commit();
    this.deps.bus.publish("chat.turn_started", { threadId: thread.id, kind: opts.kind ?? "user" });
    turn.subscribe((e) => {
      if (e.type !== "done" && e.type !== "error") return;
      if (opts.wake && this.wakeTurns.get(thread.id) === opts.wake) this.wakeTurns.delete(thread.id);
      if (opts.external && this.externalTurns.get(thread.id) === opts.external) this.externalTurns.delete(thread.id);
      if (opts.automation) this.automationTurns.delete(thread.id);
      const docs = this.turnDocs.get(thread.id);
      this.turnDocs.delete(thread.id);
      const seat = isCoachSeat(opts.kind) ? opts.kind : null;
      const report = opts.kind === "report" || seat !== null;
      const onLine = !!this.deps.line && thread.id === this.deps.line.threadId;
      if (onLine) void this.afterLineTurn(thread.id, session);
      if (opts.kind === "report" && e.type === "done" && isSilent(e.content)) {
        this.deps.bus.publish("chat.turn_completed", { threadId: thread.id, messageId: null, status: "silent", kind: "report" });
        return;
      }
      // 모델 호출이 실패한 보고·코치 턴(예: 401 인증 실패 글)은 저장하지 않고 푸시도 안 한다 — 감사 로그에만.
      // 사용자가 직접 말한 보통 턴은 그대로 아래에서 저장한다(대화에 보임).
      const failure = report ? turnFailure(e) : null;
      if (failure !== null) {
        this.recalled.delete(thread.id);
        this.deps.repo.audit("core", `otto.${opts.kind}.failed`, `thread:${thread.id}`, { error: failure.slice(0, 500), ...(e.content && e.content !== failure ? { content: e.content.slice(0, 500) } : {}) });
        this.deps.bus.publish("chat.turn_completed", { threadId: thread.id, messageId: null, status: "failed", kind: opts.kind });
        return;
      }
      const autoInTurn = this.deps.repo.listApprovals({ threadId: thread.id, status: "auto_approved", limit: 50 }).filter((a) => a.createdAt >= turnStartedAt);
      const artifacts = turnArtifacts(notified, autoInTurn);
      const content = e.content || (e.type === "error" ? "(응답 실패)" : ""); // i18n-ignore — 웹이 이 글로 알아본다(conversation-model.ts)
      const title = report && e.type === "done" ? reportSummary(content).title : null;
      const recalled = this.recalled.get(thread.id);
      const msg: Message = this.deps.repo.addMessage({
        threadId: thread.id,
        role: "assistant",
        content,
        status: e.type === "done" ? "complete" : "error",
        model: e.model,
        meta: {
          ...e.meta,
          ...(e.type === "error" ? { error: e.error } : {}),
          ...(report ? { report: true } : {}),
          ...(seat === "briefing" ? { briefing: true } : {}),
          ...(seat ? { coach: seat } : {}),
          ...(title ? { title } : {}),
          ...(opts.automation ? { automation: opts.automation } : {}),
          ...(report && opts.source ? { source: { host: opts.source.host, sessionId: opts.source.sessionId } } : {}),
          ...(recalled?.length ? { recalled: recalled.map((f) => ({ id: f.id, text: f.text })) } : {}),
          // 도구 줄·결과물 — API 는 메시지의 tools·artifacts 로 꺼내 준다(repo toMessage)
          ...(e.tools?.length ? { tools: e.tools } : {}),
          ...(artifacts.length ? { artifacts } : {}),
          ...(docs?.length ? { docs } : {}),
        },
      });
      this.deps.bus.publish("chat.turn_completed", { threadId: thread.id, messageId: msg.id, status: msg.status, kind: opts.kind ?? "user" });
      this.recalled.delete(thread.id);
      if (report && msg.status === "complete")
        this.deps.bus.publish("otto.report", {
          threadId: thread.id,
          messageId: msg.id,
          preview: msg.content.replace(/\s+/g, " ").slice(0, 180),
          ...(seat === "briefing" ? { briefing: true } : {}),
          ...(seat ? { coach: seat } : {}),
          ...(opts.push === false ? { push: false } : {}),
          ...(opts.openThread ? { openThread: true } : {}),
        });
    });
    return turn;
  }

  /**
   * 안전망(C2-1): resume 한 세션의 기록 파일이 없어 턴이 「No conversation found」로 끝나면, 오류로 끝내지 않고
   * 그 대화를 새 SDK 세션 id 로 바꿔(started=0) DB 최근 원문을 씨앗으로 다시 열어 같은 턴을 한 번 더 보낸다(한 번만).
   * 실패 이벤트는 바깥으로 내보내지 않는다 — 바깥 구독자(저장·발행)는 다시 보낸 턴의 결과만 본다.
   */
  private withResumeFallback(threadId: string, first: Turn, text: string, resend: (s: ThreadSession) => Turn): Turn {
    const outer = new Turn();
    first.subscribe((e) => {
      if (e.type !== "error" || !isMissingSession(e.error) || e.content) return outer.emit(e);
      const old = this.deps.repo.getThread(threadId)?.sdkSessionId ?? "";
      this.closeThread(threadId);
      const fresh = randomUUID();
      // 방금 저장된 이번 사용자 말은 씨앗에서 뺀다(같은 턴으로 다시 보낸다)
      const all = this.deps.repo.messagesSince(threadId, null);
      while (all.length && all.at(-1)!.role === "user" && all.at(-1)!.content === text) all.pop();
      this.recoverSeeds.set(threadId, buildRecoverSeed(recentTail(all)));
      this.deps.repo.resetThreadSession(threadId, fresh);
      this.deps.repo.audit("core", "agent.resume_missing", `thread:${threadId}`, { from: old, to: fresh });
      try {
        const thread = this.deps.repo.getThread(threadId);
        if (!thread) return outer.emit(e);
        resend(this.getOrOpen(thread)).subscribe((ev) => outer.emit(ev));
      } catch {
        outer.emit(e);
      }
    });
    return outer;
  }

  /**
   * 사용자가 대화에서 세션에 바로 보낸 글 중 아직 OTTO 에게 안 알린 것 → "[사용자가 <이름> 세션에 직접 보냄] 글" 줄들(없으면 "").
   * 알린 위치는 kv 에 둔다(core 재시작에도 두 번 알리지 않게) — 턴을 실제로 보낸 뒤 commit().
   */
  private directSends(threadId: string): { text: string; commit: () => void } {
    const none = { text: "", commit: () => {} };
    const { repo, line } = this.deps;
    if (!line) return none;
    // 알린 위치는 대화마다(소식 줄은 예전 키 그대로)
    const key = threadId === line.threadId ? CC_SENT_FED_KEY : `${CC_SENT_FED_KEY}:${threadId}`;
    let fed: { at: string; ids: string[] } | null = null;
    try {
      fed = JSON.parse(repo.getKv(key) ?? "null") as { at: string; ids: string[] } | null;
    } catch {
      fed = null;
    }
    const since = fed?.at ? new Date(Date.parse(fed.at) - 1).toISOString() : new Date(Date.now() - CC_SENT_LOOKBACK_MS).toISOString();
    const done = new Set(fed?.ids ?? []);
    const fresh = repo.messagesSince(threadId, since).filter((m) => ccSentOf(m) && !done.has(m.id) && (!fed?.at || m.createdAt >= fed.at));
    if (!fresh.length) return none;
    const last = fresh.at(-1)!.createdAt;
    const text = fresh
      .map((m) => {
        const t = m.content.trim();
        return ccSentText(ccSentOf(m)!.name, t.length > CC_SENT_CHARS ? `${t.slice(0, CC_SENT_CHARS)} …(줄임)` : t); // i18n-ignore — 모델이 읽는 대화 원문
      })
      .join("\n");
    const ids = [...fresh.filter((m) => m.createdAt === last).map((m) => m.id), ...(fed?.at === last ? fed.ids : [])];
    return { text, commit: () => repo.setKv(key, JSON.stringify({ at: last, ids })) };
  }

  /** 소식 줄의 턴이 끝나면: 컨텍스트 크기로 교대 판단, 턴 도중 교대됐으면 옛 세션 닫기 */
  private async afterLineTurn(threadId: string, session: ThreadSession): Promise<void> {
    const tokens = await session.contextTokens();
    this.deps.line?.afterTurn(tokens);
    const now = this.deps.repo.getThread(threadId);
    if (now && this.openedAs.get(threadId) !== now.sdkSessionId && !session.busy) this.closeThread(threadId);
  }

  /** 대화의 세션 닫기(다음 메시지에 새로 연다) */
  closeThread(threadId: string): void {
    const s = this.sessions.get(threadId);
    if (!s || s.busy) return;
    s.close();
    this.sessions.delete(threadId);
    this.openedAs.delete(threadId);
    this.openedGen.delete(threadId);
  }

  async interrupt(threadId: string): Promise<void> {
    await this.sessions.get(threadId)?.interrupt();
  }

  /** 계정 전환 뒤: 쉬고 있는 대화 세션을 닫아 다음 메시지에 새 계정 열쇠로 다시 열게 한다(일하는 중인 세션은 그 턴 뒤 다음 메시지에 — accountGen) */
  recycleIdle(): number {
    this.accountGen++;
    let n = 0;
    for (const id of [...this.sessions.keys()]) {
      if (this.sessions.get(id)?.busy) continue;
      this.closeThread(id);
      n++;
    }
    return n;
  }

  shutdown(): void {
    for (const s of this.sessions.values()) s.close();
    this.sessions.clear();
  }

  /** 「이걸로 대화」로 연 대화면 그 보고(첫 메시지가 보고를 옮겨 온 것 — api/chat.ts POST /threads {fromMessage}) */
  private fromReport(threadId: string): { at: string; text: string } | null {
    const first = this.deps.repo.firstMessage(threadId);
    return first && first.meta && typeof first.meta === "object" && "fromReport" in first.meta ? { at: first.createdAt, text: first.content } : null;
  }

  /** 시험·진단용: thread 에 대해 SDK 에 넘길 옵션. */
  buildOptions(thread: Thread): Options {
    const { cfg, memory, line, facts, approvals } = this.deps;
    const main = !!line && thread.id === line.threadId;
    const base = buildSystemPrompt(memory.snapshot(), { ownerName: cfg.ownerName, guides: this.tools.guides() });
    return {
      model: modelFor(cfg, "chat"),
      cwd: this.workDir,
      env: childEnv(cfg, this.configDir),
      // 소식 줄: 시스템 지시 뒤에 이 교대의 씨앗(작업 기억 + 최근 원문) — 교대 동안 고정.
      // 따로 연 대화: 소식 줄의 작업 기억(읽기만) — 세션을 열 때 한 번
      // 답 언어(O-51 ②-2a): ko 면 같은 글, 아니면 끝에 답 언어 한 단락
      systemPrompt: withAnswerLanguage(`${main ? `${base}\n\n${line.seed()}` : line ? `${base}\n\n${buildSideSeed(line.working(), this.fromReport(thread.id))}` : base}${
        // resume 실패 뒤 새로 여는 대화: 이 대화의 DB 최근 원문(소식 줄은 교대 씨앗에 이미 원문이 있다)
        !main && !thread.sdkSessionStarted && this.recoverSeeds.has(thread.id) ? `\n\n${this.recoverSeeds.get(thread.id)}` : ""
      }`),
      ...(main || facts
        ? {
            hooks: {
              // SDK 가 스스로 압축하려 하면 이 턴 뒤에 교대한다(교대가 먼저여야 하지만 안전장치) — 소식 줄만
              ...(main ? { PreCompact: [{ hooks: [async () => (line.flagCompact(), {})] }] } : {}),
              // 말할 때마다 미리 찾기(모델 호출 없음): 맥락 머리(<context>·<view>·<approval_updates>·<coach>)를 뺀 본문으로 사실을 찾아 붙인다
              ...(facts
                ? {
                    UserPromptSubmit: [
                      {
                        hooks: [
                          async (input) => {
                            const body = stripHeaders(String("prompt" in input ? input.prompt : ""));
                            const found = facts.recall(body);
                            this.recalled.set(thread.id, found);
                            return found.length ? { hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: recalledBlock(found) } } : {};
                          },
                        ],
                      },
                    ],
                  }
                : {}),
            } satisfies NonNullable<Options["hooks"]>,
          }
        : {}),
      // 격리: 파일시스템 설정·CLAUDE.md·skills 끔(모모 NOTES 45행), 내장 도구는 웹 읽기 둘만
      settingSources: [],
      skills: [],
      tools: [...WEB_TOOLS],
      strictMcpConfig: true,
      mcpServers: this.tools.servers({ threadId: thread.id, wake: () => this.wakeOf(thread.id), external: () => this.externalOf(thread.id), automation: () => this.automationTurns.has(thread.id), attachDoc: (d) => this.attachDoc(thread.id, d) }, { approvals, wakeWrite: this.deps.wakeWrite }),
      permissionMode: "default",
      canUseTool: async (toolName) => decideTool(toolName, this.tools),
      includePartialMessages: true,
      ...(thread.sdkSessionStarted ? { resume: thread.sdkSessionId } : { sessionId: thread.sdkSessionId }),
    };
  }

  private getOrOpen(thread: Thread): ThreadSession {
    // resume 여부는 DB 의 최신 값으로 판단한다(이전 세션이 첫 턴을 마쳤는지).
    const fresh = this.deps.repo.getThread(thread.id) ?? thread;
    const existing = this.sessions.get(thread.id);
    if (existing && !existing.closed) {
      // 교대됐거나(thread 의 SDK 세션이 바뀜) 계정이 바뀌었으면(열쇠가 다름) 옛 세션을 닫고 새로 연다
      const same = this.openedAs.get(thread.id) === fresh.sdkSessionId && this.openedGen.get(thread.id) === this.accountGen;
      if (same || existing.busy) return existing;
      this.closeThread(thread.id);
    }
    this.evictForRoom();
    const options = this.buildOptions(fresh);
    this.recoverSeeds.delete(thread.id);
    const brainQuery =
      this.deps.chatBrain?.queryFor({
        threadId: thread.id,
        tools: this.tools,
        toolCtx: { threadId: thread.id, wake: () => this.wakeOf(thread.id), external: () => this.externalOf(thread.id), automation: () => this.automationTurns.has(thread.id), attachDoc: (d) => this.attachDoc(thread.id, d) },
        invokeDeps: { approvals: this.deps.approvals, wakeWrite: this.deps.wakeWrite },
      }) ?? null;
    if (brainQuery && fresh.sdkSessionStarted && thread.id !== this.deps.line?.threadId) {
      // 방금 저장된 이번 사용자 말(답이 아직 없는 끝 user 줄)은 씨앗에서 뺀다 — 이 턴으로 보낸다
      const all = this.deps.repo.messagesSince(thread.id, null);
      while (all.length && all.at(-1)!.role === "user") all.pop();
      if (all.length) options.systemPrompt = `${typeof options.systemPrompt === "string" ? options.systemPrompt : ""}\n\n${buildRecoverSeed(recentTail(all))}`;
    }
    const session = new ThreadSession(thread.id, brainQuery ?? this.deps.queryFn, options, {
      onSessionStarted: () => this.deps.repo.markSessionStarted(thread.id),
      onClosed: () => {
        if (this.sessions.get(thread.id) === session) this.sessions.delete(thread.id);
      },
    });
    this.sessions.set(thread.id, session);
    this.openedAs.set(thread.id, fresh.sdkSessionId);
    this.openedGen.set(thread.id, this.accountGen);
    return session;
  }

  private evictForRoom(): void {
    const max = this.deps.cfg.agent.maxOpenSessions;
    if (this.sessions.size < max) return;
    const idle = [...this.sessions.values()].filter((s) => !s.busy).sort((a, b) => a.lastActiveAt - b.lastActiveAt);
    for (const s of idle) {
      if (this.sessions.size < max) break;
      s.close();
      this.sessions.delete(s.threadId);
    }
  }

  private closeIdle(): void {
    const cutoff = Date.now() - this.deps.cfg.agent.idleCloseMs;
    for (const s of [...this.sessions.values()]) {
      if (!s.busy && s.lastActiveAt < cutoff) {
        s.close();
        this.sessions.delete(s.threadId);
      }
    }
  }
}
