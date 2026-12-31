// relay → core WebSocket 연결 하나. relay 쪽에서만 연결한다(호스트에 포트를 열지 않음).
// 끊기면 지수 백오프로 다시 붙고, 붙으면 core 가 마지막으로 받은 seq 다음부터 버퍼를 다시 보낸다.
import { CORE_CAP_SUBAGENT_HOOKS, CoreToRelay, RELAY_CAPS, RELAY_PROTOCOL, RelayClose, SUBAGENT_HOOKS, type AskAnswers, type HookEvent, type ModelFamily, type EffortLevel, type PromptFile, type SettableMode, type PromptImage, type RelayToCore } from "@otto/shared";
import type { EventBuffer } from "./buffer.ts";
import { setLanguage, t as tr } from "./i18n.ts";

export interface LinkHandlers {
  /** welcome 을 받아 쓸 수 있게 됨 */
  onReady(): void;
  /** 끊김 */
  onDown(reason: string): void;
  /** core 가 토큰 기록 묶음을 받았다(caps cc.tokens) */
  onTokensAck?(batch: string): void;
  onDecision(reqId: string, behavior: "allow" | "deny", message: string | undefined, answers?: AskAnswers): void;
  onPrompt(cmdId: string, pane: string, text: string, images: PromptImage[], files: PromptFile[], sessionId?: string): void;
  onInterrupt(cmdId: string, pane: string, sessionId?: string): void;
  /** 모델을 그 세션만 바꾼다(model-switch.ts). 없으면(시험용 핸들러) 모른다고 답한다 */
  onModel?(cmdId: string, pane: string, family: ModelFamily, label?: string, sessionId?: string): void;
  onEffort?(cmdId: string, pane: string, level: EffortLevel, sessionId?: string): void;
  onRestart?(cmdId: string, pane: string, sessionId: string, mode?: SettableMode): void;
  onInstallUpdate?(cmdId: string): void;
  /** 권한 모드 바꾸기(mode-switch.ts). 없으면 모른다고 답한다 */
  onMode?(cmdId: string, pane: string, mode: SettableMode, sessionId?: string): void;
  /** worktree 작업 공간 치우기 */
  onWorktreeRemove(cmdId: string, workspace: string): void;
  /** 세션 닫기(쉬는 Claude Code 에 /exit) */
  onSessionExit(cmdId: string, pane: string, sessionId?: string): void;
  onTranscript(cmdId: string, sessionId: string, opts: { before?: number; after?: number; limit: number }): void;
  /** OTTO 전용 셸 */
  /** 새 세션: 폴더 목록 / 띄우기 */
  onSession(m: Extract<CoreToRelay, { t: "session.folders" | "session.start" }>): void;
  /** 신뢰 질문에 사용자가 카드로 고른 답(caps cc.trust) */
  onTrust(cmdId: string, trustId: string, accept: boolean): void;
  /** 상태 문서(CURRENT.md·HANDOFF.md) 읽기 */
  onStatusDoc(cmdId: string, cwd: string): void;
  /** herdr 상태 다시 보내기 */
  onRefresh(cmdId: string): void;
  /** 세션 화면 진행 상태 읽기(caps cc.live) */
  onLive(cmdId: string, pane: string, o?: { sessionId?: string; agents?: string[] }): void;
  /** 세션 폴더 기준 슬래시 명령·스킬 목록(caps cc.commands) */
  onCommands(cmdId: string, cwd: string): void;
  /** OTTO 도구의 레포 읽기·대표 이미지(caps docs·files·files.icon) */
  onDocs(m: Extract<CoreToRelay, { t: "docs.read" | "docs.dir" | "docs.icon" }>): void;
  /** 세션 화면 파일 탭(caps files.tab, O-24) */
  onFiles?(m: Extract<CoreToRelay, { t: "files" }>): void;
  /** 세션 메모 파일(caps cc.memo) */
  onMemo?(m: Extract<CoreToRelay, { t: "memo" }>): void;
  /** 폴더 둘러보기·만들기(caps dirs.browse) */
  onDirs?(m: Extract<CoreToRelay, { t: "dirs" }>): void;
  /** 다른 회사 에이전트(O-55): 다시 살피기 · 화면 읽기 · 키 · 글 · 닫기 */
  onAgent?(m: Extract<CoreToRelay, { t: "agents.probe" | "agent.screen" | "agent.keys" | "agent.text" | "agent.close" }>): void;
  /** 터미널(caps term, O-120) */
  onTerm?(m: Extract<CoreToRelay, { t: `term.${string}` }>): void;
  /** 진행 상태 밀어 주기(caps term) */
  onLiveWatch?(m: Extract<CoreToRelay, { t: "live.watch" }>): void;
  /** CLI 신호 켜기·끄기(caps term) */
  onSignals?(m: Extract<CoreToRelay, { t: `signals.${string}` }>): void;
  /** ACP 세션(O-58): 띄우기 · 보내기 · 멈추기 · 바꾸기 · 승인 답 · 닫기 · 판 맞추기 */
  onAcp?(m: AcpCommandMsg): void;
}

/** core → relay ACP 명령(O-58) */
export type AcpCommandMsg = Extract<CoreToRelay, { t: "acp.start" | "acp.prompt" | "acp.cancel" | "acp.set" | "acp.perm.answer" | "acp.close" | "acp.sync" }>;

/** 이 core 가 받을 수 있는 hook 이벤트인가(옛 core 는 SubagentStart·SubagentStop 이름을 몰라 메시지를 통째로 버린다) */
export function coreAccepts(ev: HookEvent, coreCaps: ReadonlySet<string>): boolean {
  return !SUBAGENT_HOOKS.includes(ev.hook) || coreCaps.has(CORE_CAP_SUBAGENT_HOOKS);
}

export interface LinkOptions {
  url: string;
  host: string;
  token: string;
  version: string;
  /** 기기에 설치할 때 받은 id(O-120). 이 맥의 relay 에는 없다 */
  machineId?: string | undefined;
  buffer: EventBuffer;
  handlers: LinkHandlers;
  /** 테스트용 */
  WebSocketImpl?: typeof WebSocket;
  log?: (msg: string) => void;
}

/** 있을 때만 넘기는 마지막 인자 */
const only = (v: string | undefined): [] | [string] => (v === undefined ? [] : [v]);

export function backoffMs(attempt: number): number {
  return Math.min(30_000, 1000 * 2 ** Math.min(attempt, 5));
}

export class CoreLink {
  private readonly o: LinkOptions;
  private ws: WebSocket | undefined;
  private ready = false;
  private attempt = 0;
  private timer: NodeJS.Timeout | undefined;
  private stopped = false;
  /** 지금 붙은 core 가 welcome 으로 알린 기능(옛 core 는 비어 있음) */
  private coreCaps: ReadonlySet<string> = new Set();

  constructor(o: LinkOptions) {
    this.o = o;
  }

  get isReady(): boolean {
    return this.ready;
  }

  /** 지금 붙은 core 가 welcome 으로 알린 기능인가 */
  hasCoreCap(cap: string): boolean {
    return this.ready && this.coreCaps.has(cap);
  }

  /** 지금 붙은 core 가 이 hook 이벤트를 받을 수 있나 */
  accepts(ev: HookEvent): boolean {
    return coreAccepts(ev, this.coreCaps);
  }

  start(): void {
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
    this.ws?.close();
  }

  /** 연결되어 있을 때만 보낸다. 보냈으면 true. */
  send(m: RelayToCore): boolean {
    if (!this.ready || !this.ws || this.ws.readyState !== 1) return false;
    this.ws.send(JSON.stringify(m));
    return true;
  }

  /** 이진 프레임(터미널 출력 — shell-wire.ts encodeRelayTerm). core 가 caps 로 받겠다고 한 때만 부른다 */
  sendBinary(frame: Uint8Array<ArrayBuffer>): boolean {
    if (!this.ready || !this.ws || this.ws.readyState !== 1) return false;
    this.ws.send(frame);
    return true;
  }

  private connect(): void {
    if (this.stopped) return;
    const WS = this.o.WebSocketImpl ?? WebSocket;
    const ws = new WS(this.o.url);
    this.ws = ws;
    ws.addEventListener("open", () => {
      ws.send(
        JSON.stringify({
          t: "hello",
          protocol: RELAY_PROTOCOL,
          host: this.o.host,
          token: this.o.token,
          version: this.o.version,
          epoch: this.o.buffer.epoch,
          // 이 relay 가 아는 기능 — core 는 prompt.files 가 있어야 PDF 를, prompt.anyfile 이 있어야 다른 파일을 보낸다(status.doc·refresh·cc.live·cc.commands 도 같다)
          caps: [...RELAY_CAPS],
          ...(this.o.machineId ? { machineId: this.o.machineId } : {}),
        } satisfies RelayToCore),
      );
    });
    ws.addEventListener("message", (e) => this.onMessage(String(e.data)));
    ws.addEventListener("close", (e) => {
      if (this.ws !== ws) return;
      this.ws = undefined;
      const wasReady = this.ready;
      this.ready = false;
      const reason = e.code === RelayClose.unauthorized ? "토큰이 틀렸거나 해제된 호스트" : e.reason || `연결 끊김 (${e.code})`; // i18n-ignore — onDown 로그로만 쓰임
      if (wasReady) this.o.handlers.onDown(reason);
      if (this.stopped) return;
      // 토큰이 틀렸으면 자주 두드리지 않는다
      const wait = e.code === RelayClose.unauthorized ? 5 * 60_000 : backoffMs(this.attempt++);
      this.o.log?.(`core 연결 끊김: ${reason} — ${Math.round(wait / 1000)}초 뒤 다시 연결`);
      this.timer = setTimeout(() => this.connect(), wait);
    });
    ws.addEventListener("error", () => {
      // close 가 뒤따라 온다
    });
  }

  /**
   * 모르는 메시지. 내용은 적지 않는다(사용자가 친 글이 들어 있을 수 있다).
   * 옛 core 의 OTTO 전용 셸(shell.* — 터미널이 대신한다)은 화면이 기다리지 않게 끝났다고 답한다.
   */
  private unknown(text: string): void {
    let m: { t?: unknown; shellId?: unknown; cmdId?: unknown } = {};
    try {
      m = (JSON.parse(text) ?? {}) as typeof m;
    } catch {
      // 아래에서 적는다
    }
    if (m.t === "shell.open") this.ws?.send(JSON.stringify({ t: "shell.exit", shellId: m.shellId, code: null, reason: tr("relay.shellRemoved") }));
    else if (m.t === "shell.list") this.ws?.send(JSON.stringify({ t: "shell.list.result", cmdId: m.cmdId, shells: [] }));
    else if (typeof m.t !== "string" || !m.t.startsWith("shell.")) this.o.log?.(`core 메시지 형식 오류: ${typeof m.t === "string" ? m.t.slice(0, 40) : "?"} (${text.length}자)`);
  }

  private onMessage(text: string): void {
    let m: CoreToRelay;
    try {
      m = CoreToRelay.parse(JSON.parse(text));
    } catch {
      this.unknown(text);
      return;
    }
    switch (m.t) {
      case "welcome": {
        this.ready = true;
        this.attempt = 0;
        this.coreCaps = new Set(m.caps ?? []);
        // 주인 언어(O-51 ②-2b) — 옛 core 는 보내지 않아 지금 언어(OTTO_LANGUAGE 또는 ko) 그대로. 모르는 이름이면 setLanguage 가 무시
        if (m.lang) setLanguage(m.lang);
        const buf = this.o.buffer;
        buf.ack(m.lastSeq);
        // 옛 core 가 모르는 이벤트(서브 에이전트)는 건너뛴다 — 버퍼에는 남지만 뒤 이벤트의 ack 로 함께 지워진다
        const pending = buf.after(m.lastSeq).filter((e) => this.accepts(e.ev));
        for (const e of pending) this.ws!.send(JSON.stringify({ t: "event", seq: e.seq, at: e.at, ev: e.ev } satisfies RelayToCore));
        this.o.log?.(`core 연결됨 — 밀린 이벤트 ${pending.length}개 보냄${m.caps?.length ? ` (core 기능 ${m.caps.join(",")})` : ""}`);
        this.o.handlers.onReady();
        return;
      }
      case "ack":
        this.o.buffer.ack(m.seq);
        return;
      case "tokens.ack":
        this.o.handlers.onTokensAck?.(m.batch);
        return;
      case "perm.decision":
        this.o.handlers.onDecision(m.reqId, m.behavior, m.message, m.answers);
        return;
      case "prompt":
        this.o.handlers.onPrompt(m.cmdId, m.pane, m.text, m.images, m.files ?? [], ...only(m.sessionId));
        return;
      case "interrupt":
        this.o.handlers.onInterrupt(m.cmdId, m.pane, ...only(m.sessionId));
        return;
      case "mode.set":
        if (this.o.handlers.onMode) this.o.handlers.onMode(m.cmdId, m.pane, m.mode, ...only(m.sessionId));
        else this.ws?.send(JSON.stringify({ t: "mode.result", cmdId: m.cmdId, ok: false, error: tr("relay.unknownMode") } satisfies RelayToCore));
        return;
      case "session.restart":
        if (this.o.handlers.onRestart) this.o.handlers.onRestart(m.cmdId, m.pane, m.sessionId, ...(m.mode ? [m.mode] : []));
        else this.ws?.send(JSON.stringify({ t: "session.restart.result", cmdId: m.cmdId, ok: false, error: tr("relay.unknownRestart") } satisfies RelayToCore));
        return;
      case "cc.install.update":
        if (this.o.handlers.onInstallUpdate) this.o.handlers.onInstallUpdate(m.cmdId);
        else this.ws?.send(JSON.stringify({ t: "cc.install.update.result", cmdId: m.cmdId, ok: false, error: tr("relay.unknownInstallUpdate") } satisfies RelayToCore));
        return;
      case "effort.set":
        if (this.o.handlers.onEffort) this.o.handlers.onEffort(m.cmdId, m.pane, m.level, ...only(m.sessionId));
        else this.ws?.send(JSON.stringify({ t: "effort.result", cmdId: m.cmdId, ok: false, error: tr("relay.unknownEffort") } satisfies RelayToCore));
        return;
      case "model.set":
        if (this.o.handlers.onModel) this.o.handlers.onModel(m.cmdId, m.pane, m.family, m.label, ...only(m.sessionId));
        else this.ws?.send(JSON.stringify({ t: "model.result", cmdId: m.cmdId, ok: false, error: tr("relay.unknownModel") } satisfies RelayToCore));
        return;
      case "worktree.remove":
        this.o.handlers.onWorktreeRemove(m.cmdId, m.workspace);
        return;
      case "session.exit":
        this.o.handlers.onSessionExit(m.cmdId, m.pane, ...only(m.sessionId));
        return;
      case "transcript":
        this.o.handlers.onTranscript(m.cmdId, m.sessionId, {
          limit: m.limit,
          ...(m.before !== undefined ? { before: m.before } : {}),
          ...(m.after !== undefined ? { after: m.after } : {}),
        });
        return;
      case "session.folders":
      case "session.start":
        this.o.handlers.onSession(m);
        return;
      case "session.trust":
        this.o.handlers.onTrust(m.cmdId, m.trustId, m.accept);
        return;
      case "status.doc":
        this.o.handlers.onStatusDoc(m.cmdId, m.cwd);
        return;
      case "refresh":
        this.o.handlers.onRefresh(m.cmdId);
        return;
      case "live":
        this.o.handlers.onLive(m.cmdId, m.pane, m.sessionId ? { sessionId: m.sessionId, ...(m.agents?.length ? { agents: m.agents } : {}) } : undefined);
        return;
      case "commands":
        this.o.handlers.onCommands(m.cmdId, m.cwd);
        return;
      case "docs.read":
      case "docs.dir":
      case "docs.icon":
        this.o.handlers.onDocs(m);
        return;
      case "files":
        this.o.handlers.onFiles?.(m);
        return;
      case "memo":
        this.o.handlers.onMemo?.(m);
        return;
      case "dirs":
        this.o.handlers.onDirs?.(m);
        return;
      case "agents.probe":
      case "agent.screen":
      case "agent.keys":
      case "agent.text":
      case "agent.close":
        if (this.o.handlers.onAgent) this.o.handlers.onAgent(m);
        else if (m.t === "agent.screen") this.ws?.send(JSON.stringify({ t: "agent.screen.result", cmdId: m.cmdId, ok: false, error: "agents" } satisfies RelayToCore));
        else if (m.t !== "agents.probe") this.ws?.send(JSON.stringify({ t: "prompt.result", cmdId: m.cmdId, ok: false, error: "agents" } satisfies RelayToCore));
        return;
      case "term.attach":
      case "term.input":
      case "term.resize":
      case "term.flow":
      case "term.detach":
      case "term.open":
      case "term.close":
      case "term.label":
        this.o.handlers.onTerm?.(m);
        return;
      case "live.watch":
        this.o.handlers.onLiveWatch?.(m);
        return;
      case "signals.plan":
      case "signals.apply":
        this.o.handlers.onSignals?.(m);
        return;
      case "acp.start":
      case "acp.prompt":
      case "acp.cancel":
      case "acp.set":
      case "acp.perm.answer":
      case "acp.close":
      case "acp.sync":
        if (this.o.handlers.onAcp) this.o.handlers.onAcp(m);
        else if (m.t === "acp.start") this.ws?.send(JSON.stringify({ t: "acp.start.result", cmdId: m.cmdId, ok: false, error: "acp" } satisfies RelayToCore));
        else if (m.t !== "acp.sync") this.ws?.send(JSON.stringify({ t: "prompt.result", cmdId: m.cmdId, ok: false, error: "acp" } satisfies RelayToCore));
        return;
    }
  }
}
