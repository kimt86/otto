// relay 연결 관리 (core 쪽). relay 전용 리스너(127.0.0.1:relayPort, 터널에 연결하지 않음)의 /relay 로 WebSocket 을 받는다.
// 첫 메시지(hello)의 호스트 토큰을 DB 의 해시와 비교하고, 이후 메시지는 CcService 로 넘긴다.
// 이벤트(seq)는 호스트별 last_seq 로 중복을 버리고 ack 한다 — relay 는 ack 받은 것만 버퍼에서 지운다.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type Server } from "node:http";
import {
  CoreToRelay,
  RELAY_PROTOCOL,
  RelayClose,
  RelayToCore,
  CAP_PROMPT_ANY_FILE,
  CAP_PROMPT_FILES,
  CAP_REFRESH,
  CAP_STATUS_DOC,
  CAP_LIVE,
  CAP_COMMANDS,
  CAP_DOCS,
  CAP_FILES,
  CAP_ICON,
  CAP_MEMO,
  CAP_DIRS,
  CAP_TERM,
  CAP_TRUST,
  CAP_MODEL,
  CAP_MODEL_LABEL,
  CAP_EFFORT,
  CAP_RESTART,
  CAP_MODE,
  CAP_REPO_ROOT,
  CAP_SHELL_BIN,
  CAP_FILES_TAB,
  CAP_FILES_SCRATCH,
  CAP_FILES_HOME,
  CAP_AGENTS,
  CAP_ACP,
  type AcpPerm,
  CORE_CAPS,
  type AgentKey,
  isPdfFile,
  PDF_MIME,
  type AskAnswers,
  type CmdItem,
  type DirEntry,
  type MemoItem,
  type FilesOp,
  type HerdrPane,
  type LiveSession,
  type HookEvent,
  type LiveState,
  type ModelFamily,
  type EffortLevel,
  type PermissionMode,
  type SettableMode,
  type PermRequest,
  type PromptFile,
  type PromptImage,
  type SessionFolder,
  type ShellInfo,
  type StatusDoc,
  type TranscriptPage,
  type SignalChange,
  type TrustAsk,
  type TokenRecord,
} from "@otto/shared";
import { WebSocketServer, type RawData, type WebSocket } from "ws";
import { decodeRelayShell, decodeRelayTerm } from "@otto/shared/shell-wire";
import type { Repo } from "../db/repo.ts";
import { language, t } from "../i18n.ts";

/** ws 가 준 이진 메시지 → 한 덩어리 바이트(조각이면 합친다) */
export function rawBytes(d: RawData): Uint8Array {
  if (Array.isArray(d)) return Buffer.concat(d);
  return d instanceof ArrayBuffer ? new Uint8Array(d) : d;
}

export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
export const newRelayToken = () => randomBytes(32).toString("base64url");

/** hello 가 끝나기 전에 받는 바이트(O-120 §7). relay 는 welcome 을 받기 전에 hello 하나만 보낸다 */
export const PRE_HELLO_BYTES = 4096;
/** 틀린 hello 를 이만큼까지만 하나씩 기록한다. 넘으면 그 창이 끝날 때까지 바로 끊고 기록하지 않는다(맞는 토큰은 늘 받는다) */
export const AUTH_FAILS = 10;
export const AUTH_WINDOW_MS = 60_000;

/** relay 에서 올라온 것을 처리하는 쪽(CcService) */
export interface RelaySink {
  hostUp(host: string): void;
  hostDown(host: string): void;
  hook(host: string, at: string, ev: HookEvent): void;
  herdr(host: string, at: string, pane: HerdrPane): void;
  herdrClosed(host: string, at: string, pane: string): void;
  snapshot(host: string, at: string, available: boolean, panes: HerdrPane[]): void;
  /** 보고 있는 세션의 진행 상태가 바뀜(O-120 — watchLive 한 칸만) */
  livePush?(host: string, sessionId: string, live: LiveState): void;
  /** 살아 있는 Claude 세션 전부의 상태(O-119) */
  liveStates(host: string, at: string, sessions: LiveSession[]): void;
  permRequest(host: string, r: PermRequest): void;
  permClosed(host: string, reqId: string, reason: "terminal" | "timeout"): void;
  usage(host: string, m: Extract<RelayToCore, { t: "usage" }>): void;
  /** 호스트의 Claude Code 설치 판(relay cc.install, 11-12) */
  install(host: string, m: Extract<RelayToCore, { t: "cc.install" }>): void;
}

/** 다른 회사 에이전트(O-55) 소식을 받는 쪽(AgentService) — Claude 세션 논리(RelaySink)와 따로 */
export interface AgentSink {
  report(host: string, m: Extract<RelayToCore, { t: "agents.report" }>): void;
  panes(host: string, m: Extract<RelayToCore, { t: "agents.panes" }>): void;
  hostDown(host: string): void;
}

/** ACP 세션(O-58) 소식을 받는 쪽(AcpService). sessions 는 core 가 가진 칸 판을 돌려준다(hub 가 acp.sync 로 relay 에 알림) */
export interface AcpSink {
  sessions(host: string, m: Extract<RelayToCore, { t: "acp.sessions" }>): { sessionId: string; epoch: string | null; rev: number }[];
  session(host: string, m: Extract<RelayToCore, { t: "acp.session" }>): void;
  items(host: string, m: Extract<RelayToCore, { t: "acp.items" }>): void;
  perm(host: string, perm: AcpPerm): void;
  permClosed(host: string, reqId: string, reason: "answered" | "cancelled" | "ended"): void;
  hostDown(host: string): void;
}

/** OTTO 전용 셸 쪽(ShellService)으로 넘기는 것 */
export interface ShellSink {
  /** 출력 바이트(UTF-8). relay 가 이진 프레임으로 보냈으면 그 자리를 그대로 가리킨다(복사·JSON 없음) */
  output(host: string, shellId: string, data: Uint8Array, replay: boolean): void;
  exit(host: string, shellId: string, code: number | null, reason: string): void;
  hostDown(host: string): void;
}

/** 지킴이 터미널(O-120) 소식을 받는 쪽(TermService). 내용(data)은 지나가기만 한다 */
export interface TermSink {
  sessions(host: string, m: Extract<RelayToCore, { t: "term.sessions" }>): void;
  data(host: string, viewId: string, data: Uint8Array, size?: { cols: number; rows: number }): void;
  state(host: string, m: Extract<RelayToCore, { t: "term.state" }>): void;
  closed(host: string, m: Extract<RelayToCore, { t: "term.closed" }>): void;
  hostDown(host: string): void;
}
export type TermOpenReply = { ok: true; pane: string } | { ok: false; oldRelay?: boolean; error: string };
/** CLI 신호를 넣거나 빼면 바뀔 것(own-terminal.md §3) */
export type SignalsReply = { ok: true; state: NonNullable<SignalsResult["state"]>; files: string[]; changes: SignalChange[]; token: string } | { ok: false; oldRelay?: boolean; error: string };
type SignalsResult = Extract<RelayToCore, { t: "signals.result" }>;

export type Delivery = { ok: true } | { ok: false; error: string };
export type ShellListReply = { ok: true; shells: ShellInfo[] } | { ok: false; error: string };
export type TranscriptReply = { ok: true; page: TranscriptPage } | { ok: false; error: string };
export type FoldersReply = { ok: true; folders: SessionFolder[] } | { ok: false; error: string };
/** 폴더 둘러보기 답(새 프로젝트 시트, caps dirs.browse). oldRelay: relay 가 dirs 를 모름 */
export type DirsReply =
  | { ok: true; path: string; home: string; parent: string | null; dirs: { name: string; repo: boolean }[]; more?: boolean }
  | { ok: false; oldRelay?: boolean; error: string };
/** trust: 신뢰 질문이 떠서 사용자의 답을 기다림(relay caps cc.trust — 옛 relay 는 보내지 않는다) */
export type StartReply = { ok: true; pane: string; note?: string; workspace?: string; worktreePath?: string } | { ok: false; error: string; trust?: TrustAsk };
/**
 * 신뢰 답 결과: accepted(수락 키를 보내 세션이 뜸) / declined(탭을 닫음).
 * 실패: mismatch(화면이 바뀌어 아무것도 안 함) · gone(relay 가 그 대기를 모름 — 만료·relay 재시작) · 그 밖(error)
 */
export type TrustReply =
  | { ok: true; outcome: "accepted"; pane: string; note?: string; workspace?: string; worktreePath?: string }
  | { ok: true; outcome: "declined" }
  | { ok: false; outcome?: "mismatch" | "gone"; error: string };
/** 세션 닫기 결과: tabClosed — 남은 빈 셸 탭까지 닫음, note — 탭을 남긴 까닭 등 */
/** 세션 업데이트 답(11-12). version: 다시 뜬 뒤 상태줄에서 본 판(못 봤으면 없음). oldRelay: relay 가 cc.restart 를 모름 */
export type RestartReply = { ok: true; version?: string; mode?: PermissionMode; modeRestored?: boolean; note?: string } | { ok: false; oldRelay?: boolean; error: string };
export type InstallUpdateReply = { ok: true; installed?: string } | { ok: false; oldRelay?: boolean; error: string };
export type ExitReply = { ok: true; tabClosed: boolean; note?: string } | { ok: false; error: string };
/** 상태 문서 답: 폴더에 CURRENT.md·HANDOFF.md 가 없으면 doc: null(오류 아님). noSession: core 가 모르는 세션 */
export type StatusDocReply = { ok: true; doc: StatusDoc | null } | { ok: false; noSession?: boolean; error: string };
/** 화면 진행 상태 답. oldRelay: relay 가 cc.live 를 모름(웹은 409 와 「relay 업데이트가 필요합니다」) */
/** 모델 바꾸기 답(그 세션만, 11-10): model 은 바뀐 모델 화면 이름(「Sonnet 5.5」), 이미 그 모델이면 changed false */
/** 권한 모드 바꾸기 답(11-10): 바뀐 뒤 상태 줄 모드, 이미 그 모드면 changed false. 실패해도 지금 모드를 알면 mode */
export type ModeReply = { ok: true; mode: PermissionMode; changed: boolean } | { ok: false; error: string; mode?: PermissionMode };
export type EffortReply = { ok: true; level: EffortLevel; changed: boolean } | { ok: false; error: string };
/** rows: 선택 창의 판 줄 전부(relay caps cc.model.label, 11-12). oldLabel: relay 가 판 이름 고르기를 몰라 종류로만 골랐음 */
export type ModelReply = { ok: true; model: string; changed: boolean; labels?: string[]; rows?: string[] } | { ok: false; error: string; oldLabel?: boolean };
export type LiveReply = { ok: true; live: LiveState } | { ok: false; oldRelay?: boolean; error: string };
/** 슬래시 명령 목록 답(장비 것만 — 내장은 CcService 가 앞에 붙인다). oldRelay: relay 가 cc.commands 를 모름(웹은 409, 내장 목록만) */
export type CommandsReply = { ok: true; items: CmdItem[] } | { ok: false; oldRelay?: boolean; error: string };
/** 문서 글 읽기 답(OTTO 도구 cc_read_file): ok 는 relay 가 읽어 본 결과(status ok·missing·denied). ok=false 는 읽기 자체를 못 함 */
export type DocReadReply =
  | { ok: true; status: "ok"; text: string; truncated?: boolean; size?: number; mtime?: string }
  | { ok: true; status: "missing" }
  | { ok: true; status: "denied"; reason: string; binary?: boolean; size?: number }
  | { ok: false; oldRelay?: boolean; error: string };
/** 세션 메모 파일 답(.momo/memos, 11-26). oldRelay: relay 가 cc.memo 를 모름 */
export type MemoReply =
  | { ok: true; status: "ok"; items?: MemoItem[]; name?: string; text?: string; size?: number; mtime?: string; sha256?: string }
  | { ok: true; status: "conflict"; sha256?: string; size?: number; mtime?: string }
  | { ok: true; status: "missing" | "exists" }
  | { ok: true; status: "denied"; reason: string }
  | { ok: false; oldRelay?: boolean; error: string };
export type MemoCmd = { op: "list" | "read" | "write" | "rename" | "trash"; name?: string; to?: string; text?: string; base?: string | null };
/** 폴더 목록 답(파일 탭). oldRelay: relay 가 files 를 모름 */
export type DocDirReply =
  | { ok: true; status: "ok"; entries: DirEntry[]; truncated: boolean }
  | { ok: true; status: "missing" }
  | { ok: true; status: "denied"; reason: string }
  | { ok: false; oldRelay?: boolean; error: string };
/** 프로젝트 대표 이미지 답: path 는 레포 뿌리 기준 상대 경로(null = 없음). oldRelay: relay 가 files.icon 을 모름 */
export type DocIconReply = { ok: true; path: string | null } | { ok: false; oldRelay?: boolean; error: string };
/** 파일 탭 답(O-24): r 은 relay 가 보낸 그대로(모양 검사는 FilesService 가 op 마다 FilesResultOf 로). oldRelay: relay 가 files.tab 을 모름 */
export type FilesReply = { ok: true; r: unknown } | { ok: false; oldRelay?: boolean; error: string };
/** 에이전트 칸 화면 답(O-55). oldRelay: relay 가 다른 에이전트를 모름 */
export type AgentScreenReply = { ok: true; screen: string; status?: string } | { ok: false; oldRelay?: boolean; error: string };
export type AgentsProbeReply = { ok: true } | { ok: false; oldRelay?: boolean; error: string };
/** ACP 새 세션 답(O-58) */
export type AcpStartReply = { ok: true; sessionId: string; note?: string } | { ok: false; error: string };
export type Reply = TermOpenReply | SignalsReply | DirsReply | AcpStartReply | AgentScreenReply | Delivery | TranscriptReply | ShellListReply | FoldersReply | StartReply | TrustReply | ExitReply | StatusDocReply | LiveReply | CommandsReply | DocReadReply | DocDirReply | DocIconReply | FilesReply | MemoReply | ModelReply | EffortReply | RestartReply | InstallUpdateReply | ModeReply;
/** relay 가 화면 진행 상태를 읽어 답하기를 기다리는 시간(원문 3.3절) */
export const LIVE_WAIT_MS = 5000;
/** relay 가 명령·스킬 목록을 읽어 답하기를 기다리는 시간 */
export const COMMANDS_WAIT_MS = 10_000;
/** relay 가 문서 목록·글·원본 조각을 읽어 답하기를 기다리는 시간 */
export const DOCS_WAIT_MS = 15_000;
/** 옛 relay(cc.live 없음)일 때 웹에 보이는 안내 */
export const liveOldRelay = () => t("coreWork.ccRelayUpdateNeeded");

/** 옛 relay 라 이 기능을 못 쓸 때의 까닭(조용히 빠지지 않게 늘 글로 돌려준다) */
export const oldRelay = (host: string, what: string) => t("coreWork.ccOldRelay", { host, what });

interface Waiter {
  resolve: (d: Reply) => void;
  timer: NodeJS.Timeout;
}

/** 소켓 없는 호스트가 요청 하나에 내는 답(hub 의 Reply 모양 그대로) */
export type LocalAnswer = (m: CoreToRelay) => Reply | Promise<Reply>;

export class RelayHub {
  private readonly repo: Repo;
  private sink: RelaySink | undefined;
  private shellSink: ShellSink | undefined;
  private agentSink: AgentSink | undefined;
  private acpSink: AcpSink | undefined;
  private termSink: TermSink | undefined;
  /** 토큰 사용량 기록을 받아 두는 곳(cc/tokens.ts TokenStore) */
  private tokenSink: { add(host: string, records: readonly TokenRecord[]): number } | undefined;
  private readonly conns = new Map<string, WebSocket>();
  /** 호스트별로 지금 붙은 relay 가 hello 에서 알린 기능(caps) */
  private readonly caps = new Map<string, Set<string>>();
  private readonly waiters = new Map<string, Waiter>();
  /** 소켓 없이 core 안에서 답하는 호스트(미리 보기 가짜 relay — cc/demo-relay.ts). 운영 데이터에는 없다 */
  private readonly locals = new Map<string, { caps: Set<string>; answer: LocalAnswer }>();
  private server: Server | undefined;
  private wss: WebSocketServer | undefined;
  private closed = false;
  private machineIdOf: (host: string) => string | null = () => null;
  private authFails = { since: 0, n: 0 };
  private readonly log: (m: string) => void;

  constructor(repo: Repo, log: (m: string) => void = (m) => console.log(`[otto-core] ${m}`)) {
    this.repo = repo;
    this.log = log;
  }

  setSink(sink: RelaySink): void {
    this.sink = sink;
  }

  setShellSink(sink: ShellSink): void {
    this.shellSink = sink;
  }

  setAgentSink(sink: AgentSink): void {
    this.agentSink = sink;
  }

  setTermSink(sink: TermSink): void {
    this.termSink = sink;
  }

  /** 터미널 메시지(붙기·입력·크기·멈춤·떠남)는 기다리지 않고 보낸다. relay 가 없거나 옛 판이면 false */
  sendTerm(host: string, m: Extract<CoreToRelay, { t: "term.attach" | "term.input" | "term.resize" | "term.flow" | "term.detach" | "live.watch" }>): boolean {
    const ws = this.conns.get(host);
    if (!ws || !this.hasCap(host, CAP_TERM)) return false;
    ws.send(JSON.stringify(m));
    return true;
  }

  private termGate(host: string): { ok: false; oldRelay: true; error: string } | null {
    return this.conns.has(host) && !this.hasCap(host, CAP_TERM) ? { ok: false, oldRelay: true, error: oldRelay(host, t("coreWork.ccOwTerm")) } : null;
  }

  openTerm(host: string, o: Omit<Extract<CoreToRelay, { t: "term.open" }>, "t" | "cmdId">): Promise<TermOpenReply> {
    const cmdId = randomBytes(12).toString("base64url");
    return Promise.resolve(this.termGate(host) ?? this.request<TermOpenReply>(host, `term:${cmdId}`, { t: "term.open", cmdId, ...o }, 30_000));
  }

  closeTerm(host: string, pane: string): Promise<Delivery> {
    const cmdId = randomBytes(12).toString("base64url");
    return Promise.resolve(this.termGate(host) ?? this.request(host, `cmd:${cmdId}`, { t: "term.close", cmdId, pane }, 20_000));
  }

  labelTerm(host: string, pane: string, label: string): Promise<Delivery> {
    const cmdId = randomBytes(12).toString("base64url");
    return Promise.resolve(this.termGate(host) ?? this.request(host, `cmd:${cmdId}`, { t: "term.label", cmdId, pane, label }, 10_000));
  }

  /** CLI 신호를 넣거나 뺄 때 바뀔 내용(token 없음) 또는 사용자가 본 그 내용대로 쓰기(token) */
  signals(host: string, agent: string, on: boolean, token?: string): Promise<SignalsReply> {
    const cmdId = randomBytes(12).toString("base64url");
    return Promise.resolve(this.termGate(host) ?? this.request<SignalsReply>(host, `sig:${cmdId}`, token ? { t: "signals.apply", cmdId, agent, on, token } : { t: "signals.plan", cmdId, agent, on }, 15_000));
  }

  /** 그 칸 앞에서 도는 것이 이 세션일 때만 보내라는 표(relay 가 알 때만 싣는다) */
  private only(host: string, sessionId: string | undefined): { sessionId?: string } {
    return sessionId && this.hasCap(host, CAP_TERM) ? { sessionId } : {};
  }

  setAcpSink(sink: AcpSink): void {
    this.acpSink = sink;
  }

  setTokenSink(sink: { add(host: string, records: readonly TokenRecord[]): number }): void {
    this.tokenSink = sink;
  }

  /** 셸 메시지(열기·입력·크기·떠남·끝내기)는 기다리지 않고 보낸다. relay 가 없으면 false. */
  sendShell(host: string, m: Extract<CoreToRelay, { t: "shell.open" | "shell.input" | "shell.resize" | "shell.detach" | "shell.kill" | "shell.flow" }>): boolean {
    const ws = this.conns.get(host);
    if (!ws) return false;
    // 흐름 제어는 아는 relay 에만(옛 relay 는 모르는 메시지를 형식 오류로 버린다)
    if (m.t === "shell.flow" && !this.caps.get(host)?.has(CAP_SHELL_BIN)) return false;
    ws.send(JSON.stringify(m));
    return true;
  }

  listShells(host: string): Promise<ShellListReply> {
    const cmdId = randomBytes(12).toString("base64url");
    return this.request(host, `sh:${cmdId}`, { t: "shell.list", cmdId }, 10_000);
  }


  /**
   * 이미 열린 리스너(OTTO core 의 relay 리스너 — 127.0.0.1 전용)에 /relay WebSocket upgrade 를 붙인다(cc 모듈 attach).
   * 모모는 hub 가 제 http 서버를 열었다(listen). OTTO 는 U03 이 연 relay 리스너(/healthz)를 같이 쓴다.
   */
  attach(server: Server): void {
    // i18n-ignore — 운영 오류(코드가 두 번 붙임)
    if (this.wss) throw new Error("relay hub 가 이미 붙었다");
    this.wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 });
    server.on("upgrade", (req, socket, head) => {
      // 브라우저(Origin 있음)에서 온 연결은 받지 않는다
      if (req.url !== "/relay" || req.headers.origin) {
        socket.destroy();
        return;
      }
      this.wss!.handleUpgrade(req, socket, head, (ws) => {
        // 누구인지 모르는 동안에는 큰 프레임을 모으지 않는다(ws 의 maxPayload 는 연결 뒤에 바꿀 수 없어 소켓에서 센다)
        let got = head.length;
        const count = (d: Buffer) => {
          got += d.length;
          if (got > PRE_HELLO_BYTES) socket.destroy();
        };
        // ws 보다 먼저 센다. 한 덩이로 온 것은 끊은 뒤에도 ws 가 읽으므로 accept 에서 한 번 더 본다
        socket.prependListener("data", count);
        if (got > PRE_HELLO_BYTES) socket.destroy();
        this.accept(ws, () => socket.off("data", count));
      });
    });
  }

  /** 그 relay 가 hello 에 실어야 하는 기기 id(기기에 설치한 relay 만). 이 맥의 relay 는 null */
  setMachineIdOf(f: (host: string) => string | null): void {
    this.machineIdOf = f;
  }

  /** 틀린 hello 를 셈한다. 이 창에서 기록할 몫이 남았으면 true */
  private authFailed(): boolean {
    const now = Date.now();
    if (now - this.authFails.since > AUTH_WINDOW_MS) this.authFails = { since: now, n: 0 };
    this.authFails.n++;
    if (this.authFails.n === AUTH_FAILS + 1) this.log(`relay 인증 실패가 1분에 ${AUTH_FAILS}번을 넘음 — 잠시 기록하지 않고 끊는다`);
    return this.authFails.n <= AUTH_FAILS;
  }

  /** 제 http 서버를 열어 붙는다(시험·단독 실행용 — 운영 core 는 attach) */
  listen(port: number, host = "127.0.0.1"): Promise<number> {
    this.server = createServer((_req, res) => res.writeHead(404).end());
    this.attach(this.server);
    return new Promise((resolve, reject) => {
      this.server!.once("error", reject);
      this.server!.listen(port, host, () => {
        const a = this.server!.address();
        resolve(typeof a === "object" && a ? a.port : port);
      });
    });
  }

  close(): void {
    // OTTO core 는 끈 뒤에도 프로세스가 살아 있을 수 있다(시험·재시작) — 닫힌 DB 를 건드리지 않게 연결 표를 먼저 비우고
    // 늦게 오는 close·message 는 버린다(모모는 끄면 프로세스가 끝나 이 일이 없었다)
    this.closed = true;
    const open = [...this.conns.values()];
    this.conns.clear();
    this.caps.clear();
    this.locals.clear();
    // i18n-ignore — relay 에 보내는 소켓 닫기 까닭(운영 기록)
    for (const ws of open) ws.close(1001, "core 종료");
    this.wss?.close();
    this.server?.close();
  }

  connectedHosts(): string[] {
    return [...new Set([...this.conns.keys(), ...this.locals.keys()])];
  }

  isConnected(host: string): boolean {
    return this.conns.has(host) || this.locals.has(host);
  }

  /**
   * 소켓 없이 core 안에서 답하는 호스트를 붙인다(미리 보기 가짜 relay). 요청은 answer 가 바로 답한다.
   * 같은 이름의 진짜 relay 가 붙어 있으면 그쪽이 먼저다.
   */
  attachLocal(host: string, caps: readonly string[], answer: LocalAnswer): void {
    this.locals.set(host, { caps: new Set(caps), answer });
    this.sink?.hostUp(host);
  }

  /** 해제한 호스트를 바로 끊는다 */
  disconnect(host: string): void {
    // i18n-ignore — relay 에 보내는 소켓 닫기 까닭(운영 기록)
    this.conns.get(host)?.close(RelayClose.unauthorized, "호스트 해제됨");
  }

  /** 권한 결정을 보내고, relay 가 세션에 전달했는지 기다린다 */
  sendDecision(host: string, reqId: string, behavior: "allow" | "deny", message?: string, answers?: AskAnswers): Promise<Delivery> {
    return this.request(host, `perm:${reqId}`, { t: "perm.decision", reqId, behavior, ...(message ? { message } : {}), ...(answers ? { answers } : {}) }, 10_000);
  }

  /** 그 호스트에 붙은 relay 가 이 기능을 아는지 */
  hasCap(host: string, cap: string): boolean {
    return (this.caps.get(host) ?? this.locals.get(host)?.caps)?.has(cap) ?? false;
  }

  /** repoRoot 는 hello caps cc.repoRoot 를 알린 relay 것만 받는다(F2-4 — 아니면 칸을 떼어 예전처럼 cwd 로 묶이게) */
  private repoRootOk<T extends { repoRoot?: string | undefined }>(host: string, v: T): T {
    if (v.repoRoot === undefined || this.hasCap(host, CAP_REPO_ROOT)) return v;
    const { repoRoot: _drop, ...rest } = v;
    return rest as T;
  }

  /**
   * 세션에 프롬프트(글·사진·PDF)를 보내고 결과를 기다린다.
   * PDF 가 없으면 files 필드를 빼서 예전 모양 그대로 보낸다. PDF 가 있는데 relay 가 prompt.files 를 모르면(옛 relay —
   * 모르는 필드를 조용히 버려 글만 가 버린다) 보내지 않고 실패로 돌려준다.
   */
  sendPrompt(host: string, pane: string, text: string, images: PromptImage[] = [], files: PromptFile[] = [], sessionId?: string): Promise<Delivery> {
    let out = files;
    if (files.length && this.conns.has(host) && !this.hasCap(host, CAP_PROMPT_ANY_FILE)) {
      // 옛 relay(caps 없음): 파일을 모르는 필드로 버려 글만 가 버린다 → 보내지 않는다
      if (!this.hasCap(host, CAP_PROMPT_FILES)) return Promise.resolve({ ok: false, error: oldRelay(host, t("coreWork.ccOwAttach")) });
      // PDF 만 아는 relay(prompt.files): mime 이 application/pdf 가 아니면 prompt 메시지를 통째로 버린다(응답 없음) → PDF 아닌 것은 보내지 않는다
      const other = files.find((f) => !isPdfFile(f));
      if (other) return Promise.resolve({ ok: false, error: oldRelay(host, t("coreWork.ccOwNonPdf", { name: other.name })) });
      // 이름으로만 PDF 인 것도 그 relay 가 받는 모양으로
      out = files.map((f) => (f.mime === PDF_MIME ? f : { ...f, mime: PDF_MIME }));
    }
    const cmdId = randomBytes(12).toString("base64url");
    return this.request(host, `cmd:${cmdId}`, { t: "prompt", cmdId, pane, ...this.only(host, sessionId), text, images, ...(out.length ? { files: out } : {}) }, out.length ? 60_000 : 30_000);
  }

  /** 세션 폴더의 상태 문서(CURRENT.md, 없으면 HANDOFF.md). relay 가 status.doc 을 알아야 한다. */
  statusDoc(host: string, cwd: string): Promise<StatusDocReply> {
    if (this.conns.has(host) && !this.hasCap(host, CAP_STATUS_DOC)) return Promise.resolve({ ok: false, error: oldRelay(host, t("coreWork.ccOwStatusDoc")) });
    const cmdId = randomBytes(12).toString("base64url");
    return this.request(host, `doc:${cmdId}`, { t: "status.doc", cmdId, cwd }, 10_000);
  }

  /** 세션 pane 의 Claude Code 화면 진행 상태(푼 값만). relay 가 cc.live 를 알아야 한다 — 모르면 보내지 않는다(옛 relay 는 모르는 메시지를 버려 5초를 그냥 기다리게 됨). */
  /**
   * sub: 세션 ID 와 실행 중 서브 에이전트(G7) — relay 가 그 기록 끝에서 서브 에이전트의 마지막 도구(live.subagents)와
   * 지금 도는 쉘·모니터(live.shells, 2026-11-02)를 붙인다(옛 relay 는 이 칸들을 버린다)
   */
  live(host: string, pane: string, sub?: { sessionId: string; agents: string[] }): Promise<LiveReply> {
    if (this.conns.has(host) && !this.hasCap(host, CAP_LIVE)) return Promise.resolve({ ok: false, oldRelay: true, error: t("coreWork.ccOldRelayLive", { host, what: t("coreWork.ccOwLive") }) });
    const cmdId = randomBytes(12).toString("base64url");
    return this.request(host, `live:${cmdId}`, { t: "live", cmdId, pane, ...(sub ? { sessionId: sub.sessionId } : {}), ...(sub?.agents.length ? { agents: sub.agents } : {}) }, LIVE_WAIT_MS);
  }

  /** 세션 폴더 기준 장비의 슬래시 명령·스킬 목록(이름·설명·인자 안내만). relay 가 cc.commands 를 알아야 한다 — 모르면 보내지 않는다. */
  commands(host: string, cwd: string): Promise<CommandsReply> {
    if (this.conns.has(host) && !this.hasCap(host, CAP_COMMANDS)) return Promise.resolve({ ok: false, oldRelay: true, error: t("coreWork.ccOldRelayLive", { host, what: t("coreWork.ccOwCommands") }) });
    const cmdId = randomBytes(12).toString("base64url");
    return this.request(host, `cmds:${cmdId}`, { t: "commands", cmdId, cwd }, COMMANDS_WAIT_MS);
  }

  /** 문서 글 하나(256KB). path 는 레포 뿌리 기준 상대 경로 — relay 가 다시 검사한다 */
  docsRead(host: string, cwd: string, path: string): Promise<DocReadReply> {
    if (this.conns.has(host) && !this.hasCap(host, CAP_DOCS)) return Promise.resolve({ ok: false, oldRelay: true, error: t("coreWork.ccOldRelayLive", { host, what: t("coreWork.ccOwDocs") }) });
    if (this.conns.has(host) && !this.hasCap(host, CAP_FILES)) return Promise.resolve({ ok: false, oldRelay: true, error: t("coreWork.ccOldRelayLive", { host, what: t("coreWork.ccOwFiles") }) });
    const cmdId = randomBytes(12).toString("base64url");
    return this.request(host, `docr:${cmdId}`, { t: "docs.read", cmdId, cwd, path }, DOCS_WAIT_MS);
  }

  /**
   * 파일 탭 명령 하나(O-24 — list·find·read·raw·edit·resolve). relay 가 files.tab 을 알아야 한다 — 모르면 보내지 않고 oldRelay(웹은 409 「relay 를 업데이트해야 합니다」).
   * edit 은 쓰기라 조금 더 기다린다.
   */
  files(host: string, cwd: string, op: FilesOp): Promise<FilesReply> {
    if (this.conns.has(host) && !this.hasCap(host, CAP_FILES_TAB)) return Promise.resolve({ ok: false, oldRelay: true, error: t("coreWork.ccOldRelayFiles", { host, what: t("coreWork.ccOwFilesTab") }) });
    // 스크래치 파일(O-50): 옛 relay 는 모르는 op 가 든 files 명령을 통째로 버린다 — 보내지 않고 oldRelay
    if ((op.op === "scratch.read" || op.op === "scratch.raw") && this.conns.has(host) && !this.hasCap(host, CAP_FILES_SCRATCH))
      return Promise.resolve({ ok: false, oldRelay: true, error: t("coreWork.ccOldRelayFiles", { host, what: t("coreWork.ccOwScratch") }) });
    // 홈 폴더(O-97)도 같다
    if ((op.op === "home.list" || op.op === "home.read" || op.op === "home.raw") && this.conns.has(host) && !this.hasCap(host, CAP_FILES_HOME))
      return Promise.resolve({ ok: false, oldRelay: true, error: t("coreWork.ccOldRelayFiles", { host, what: t("coreWork.ccOwHome") }) });
    const cmdId = randomBytes(12).toString("base64url");
    return this.request(host, `files:${cmdId}`, { t: "files", cmdId, cwd, op }, op.op === "edit" ? 30_000 : DOCS_WAIT_MS);
  }

  /** 세션 메모 파일(.momo/memos). relay 가 cc.memo 를 알아야 한다 — 모르면 보내지 않는다 */
  memo(host: string, cwd: string, cmd: MemoCmd): Promise<MemoReply> {
    if (this.conns.has(host) && !this.hasCap(host, CAP_MEMO)) return Promise.resolve({ ok: false, oldRelay: true, error: t("coreWork.ccOldRelayLive", { host, what: t("coreWork.ccOwMemo") }) });
    const cmdId = randomBytes(12).toString("base64url");
    return this.request(host, `memo:${cmdId}`, { t: "memo", cmdId, cwd, ...cmd } as CoreToRelay, DOCS_WAIT_MS);
  }

  /** 폴더 둘러보기·만들기(새 프로젝트 시트). relay 가 dirs.browse 를 알아야 한다 — 홈 아래만은 relay 가 지킨다 */
  dirs(host: string, op: "list" | "make", path: string, name?: string): Promise<DirsReply> {
    if (this.conns.has(host) && !this.hasCap(host, CAP_DIRS)) return Promise.resolve({ ok: false, oldRelay: true, error: t("coreWork.ccOldRelayLive", { host, what: t("coreWork.ccOwDirs") }) });
    const cmdId = randomBytes(12).toString("base64url");
    return this.request(host, `dirs:${cmdId}`, { t: "dirs", cmdId, op, path, ...(name ? { name } : {}) }, 10_000);
  }

  /** 폴더 하나의 목록(파일 탭). path 는 레포 뿌리 기준 상대 경로("" 는 뿌리) — relay 가 다시 검사한다 */
  docsDir(host: string, cwd: string, path: string): Promise<DocDirReply> {
    if (this.conns.has(host) && !this.hasCap(host, CAP_FILES)) return Promise.resolve({ ok: false, oldRelay: true, error: t("coreWork.ccOldRelayLive", { host, what: t("coreWork.ccOwDir") }) });
    const cmdId = randomBytes(12).toString("base64url");
    return this.request(host, `docd:${cmdId}`, { t: "docs.dir", cmdId, cwd, path }, DOCS_WAIT_MS);
  }

  /** 프로젝트 대표 이미지 경로(규칙은 @otto/shared cc-icon.ts). relay 가 files.icon 을 알아야 한다 — 모르면 보내지 않는다 */
  docsIcon(host: string, cwd: string): Promise<DocIconReply> {
    if (this.conns.has(host) && !this.hasCap(host, CAP_ICON)) return Promise.resolve({ ok: false, oldRelay: true, error: t("coreWork.ccOldRelayLive", { host, what: t("coreWork.ccOwIcon") }) });
    const cmdId = randomBytes(12).toString("base64url");
    return this.request(host, `doci:${cmdId}`, { t: "docs.icon", cmdId, cwd }, DOCS_WAIT_MS);
  }


  /** relay 가 herdr 상태를 지금 다시 보내게 한다(snapshot). relay 가 refresh 를 알아야 한다. */
  refresh(host: string): Promise<Delivery> {
    if (this.conns.has(host) && !this.hasCap(host, CAP_REFRESH)) return Promise.resolve({ ok: false, error: oldRelay(host, t("coreWork.ccOwRefresh")) });
    const cmdId = randomBytes(12).toString("base64url");
    return this.request(host, `cmd:${cmdId}`, { t: "refresh", cmdId }, 10_000);
  }

  /** 세션이 하던 일을 멈춘다(pane 에 Esc) */
  interrupt(host: string, pane: string, sessionId?: string): Promise<Delivery> {
    const cmdId = randomBytes(12).toString("base64url");
    return this.request(host, `cmd:${cmdId}`, { t: "interrupt", cmdId, pane, ...this.only(host, sessionId) }, 10_000);
  }

  /** 세션 모델을 그 세션만 바꾼다(relay 가 /model 선택 창에서 고르고 s — @otto/shared cc-model.ts). relay 가 cc.model 을 알아야 한다 */
  /** 세션 effort 를 그 세션만 바꾼다(relay caps cc.effort 일 때만 — /effort 슬라이더에서 s) */
  setEffort(host: string, pane: string, level: EffortLevel, sessionId?: string): Promise<EffortReply> {
    if (this.conns.has(host) && !this.hasCap(host, CAP_EFFORT)) return Promise.resolve({ ok: false, error: oldRelay(host, t("coreWork.ccOwEffort")) });
    const cmdId = randomBytes(12).toString("base64url");
    return this.request(host, `effort:${cmdId}`, { t: "effort.set", cmdId, pane, ...this.only(host, sessionId), level }, 40_000);
  }

  /** label(「Fable 5.2」)은 relay 가 판 이름 고르기(cc.model.label)를 알 때만 보낸다 — 옛 relay 는 그 칸을 버려 종류의 첫 줄로 가 버리므로 보내지 않고 거절 */
  setModel(host: string, pane: string, family: ModelFamily, label?: string, sessionId?: string): Promise<ModelReply> {
    if (this.conns.has(host) && !this.hasCap(host, CAP_MODEL)) return Promise.resolve({ ok: false, error: oldRelay(host, t("coreWork.ccOwModel")) });
    if (label && this.conns.has(host) && !this.hasCap(host, CAP_MODEL_LABEL)) return Promise.resolve({ ok: false, oldLabel: true, error: oldRelay(host, t("coreWork.ccOwModelLabel")) });
    const cmdId = randomBytes(12).toString("base64url");
    // relay 쪽은 단계마다 최대 5초씩 기다린다(선택 창·커서·결과·확인 창) — 넉넉히
    return this.request(host, `model:${cmdId}`, { t: "model.set", cmdId, pane, ...this.only(host, sessionId), family, ...(label ? { label } : {}) }, 40_000);
  }

  /** 세션 권한 모드를 바꾼다(relay 가 Shift+Tab 을 상태 줄이 그 모드가 될 때까지 — @otto/shared cc-mode.ts). relay 가 cc.mode 를 알아야 한다 */
  setMode(host: string, pane: string, mode: SettableMode, sessionId?: string): Promise<ModeReply> {
    if (this.conns.has(host) && !this.hasCap(host, CAP_MODE)) return Promise.resolve({ ok: false, error: oldRelay(host, t("coreWork.ccOwMode")) });
    const cmdId = randomBytes(12).toString("base64url");
    return this.request(host, `mode:${cmdId}`, { t: "mode.set", cmdId, pane, ...this.only(host, sessionId), mode }, 30_000);
  }

  /** 세션 대화 기록 한 쪽을 relay 에게서 받는다 */
  transcript(host: string, sessionId: string, opts: { before?: number; after?: number; limit: number }): Promise<TranscriptReply> {
    const cmdId = randomBytes(12).toString("base64url");
    return this.request(host, `tr:${cmdId}`, { t: "transcript", cmdId, sessionId, ...opts }, 15_000);
  }

  /** 새 세션을 띄울 수 있는 폴더 */
  sessionFolders(host: string, recent: string[]): Promise<FoldersReply> {
    const cmdId = randomBytes(12).toString("base64url");
    return this.request(host, `fo:${cmdId}`, { t: "session.folders", cmdId, recent }, 10_000);
  }

  /**
   * herdr 새 탭에 Claude Code 를 띄운다. 신뢰 질문이 뜨면 새 relay 는 탭을 둔 채 trust 를 실어 돌려준다(옛 relay 는 닫고 실패로).
   * agent(O-55): claude 가 아니면 relay 표지 CAP_AGENTS 가 있을 때만 싣는다 — 옛 relay 는 agent 칸을 버리고 Claude 를 띄우므로 보내지 않고 실패로.
   */
  startSession(host: string, cwd: string, prompt?: string, name?: string, worktree?: { branch: string; base?: string }, agent?: string): Promise<StartReply> {
    const other = agent && agent !== "claude" ? agent : undefined;
    if (other && !this.hasCap(host, CAP_AGENTS)) return Promise.resolve({ ok: false, error: oldRelay(host, t("coreWork.ccOwAgents")) });
    const cmdId = randomBytes(12).toString("base64url");
    return this.request(
      host,
      `st:${cmdId}`,
      { t: "session.start", cmdId, cwd, ...(prompt ? { prompt } : {}), ...(name ? { name } : {}), ...(worktree ? { worktree } : {}), ...(other ? { agent: other } : {}) },
      worktree ? 90_000 : 60_000,
    );
  }

  // ── ACP 세션(O-58) — relay 가 acp.sessions 를 보낸 연결(CAP_ACP)에만. 답은 prompt.result(새 세션만 acp.start.result) ──
  /** relay 가 ACP 세션을 아는가(못 하면 옛 relay 안내) */
  private acpBlock(host: string): Delivery | null {
    return this.hasCap(host, CAP_ACP) ? null : { ok: false, error: oldRelay(host, t("coreWork.ccOwAcp")) };
  }

  acpStart(host: string, agent: string, cwd: string, prompt?: string, name?: string): Promise<AcpStartReply> {
    const no = this.acpBlock(host);
    if (no) return Promise.resolve(no as AcpStartReply);
    const cmdId = randomBytes(12).toString("base64url");
    return this.request(host, `acpst:${cmdId}`, { t: "acp.start", cmdId, agent, cwd, ...(prompt ? { prompt } : {}), ...(name ? { name } : {}) }, 90_000);
  }

  private acpCmd(host: string, m: Extract<CoreToRelay, { t: "acp.prompt" | "acp.cancel" | "acp.set" | "acp.perm.answer" | "acp.close" }>, timeoutMs = 30_000): Promise<Delivery> {
    const no = this.acpBlock(host);
    if (no) return Promise.resolve(no);
    return this.request(host, `cmd:${m.cmdId}`, m, timeoutMs);
  }

  acpPrompt(host: string, sessionId: string, text: string, images: PromptImage[] = []): Promise<Delivery> {
    // 쉬는 세션이면 relay 가 session/load 로 되살린 뒤 보낸다 — 넉넉히
    return this.acpCmd(host, { t: "acp.prompt", cmdId: randomBytes(12).toString("base64url"), sessionId, text, images }, 90_000);
  }

  acpCancel(host: string, sessionId: string): Promise<Delivery> {
    return this.acpCmd(host, { t: "acp.cancel", cmdId: randomBytes(12).toString("base64url"), sessionId });
  }

  acpSet(host: string, sessionId: string, o: { modelId?: string; modeId?: string; name?: string }): Promise<Delivery> {
    return this.acpCmd(host, { t: "acp.set", cmdId: randomBytes(12).toString("base64url"), sessionId, ...o }, 90_000);
  }

  acpAnswer(host: string, reqId: string, optionId: string | null): Promise<Delivery> {
    return this.acpCmd(host, { t: "acp.perm.answer", cmdId: randomBytes(12).toString("base64url"), reqId, optionId }, 10_000);
  }

  acpClose(host: string, sessionId: string): Promise<Delivery> {
    return this.acpCmd(host, { t: "acp.close", cmdId: randomBytes(12).toString("base64url"), sessionId }, 15_000);
  }

  // ── 다른 회사 에이전트(O-55) — relay 가 agents.report 를 보낸 연결(CAP_AGENTS)에만 ──
  private agentsGate(host: string): { ok: false; oldRelay: true; error: string } | null {
    return this.hasCap(host, CAP_AGENTS) ? null : { ok: false, oldRelay: true, error: oldRelay(host, t("coreWork.ccOwAgents")) };
  }

  /** 다시 살피기(설치·판·로그인). 답은 agents.report — 받은 값은 AgentSink 로 간다 */
  probeAgents(host: string): Promise<AgentsProbeReply> {
    const gate = this.agentsGate(host);
    if (gate) return Promise.resolve(gate);
    const cmdId = randomBytes(12).toString("base64url");
    return this.request(host, `agents:${cmdId}`, { t: "agents.probe", cmdId }, 60_000);
  }

  agentScreen(host: string, pane: string): Promise<AgentScreenReply> {
    const gate = this.agentsGate(host);
    if (gate) return Promise.resolve(gate);
    const cmdId = randomBytes(12).toString("base64url");
    return this.request(host, `ascr:${cmdId}`, { t: "agent.screen", cmdId, pane }, 8_000);
  }

  agentKeys(host: string, pane: string, keys: AgentKey[]): Promise<Delivery> {
    const gate = this.agentsGate(host);
    if (gate) return Promise.resolve(gate);
    const cmdId = randomBytes(12).toString("base64url");
    return this.request(host, `cmd:${cmdId}`, { t: "agent.keys", cmdId, pane, keys }, 15_000);
  }

  agentText(host: string, pane: string, text: string): Promise<Delivery> {
    const gate = this.agentsGate(host);
    if (gate) return Promise.resolve(gate);
    const cmdId = randomBytes(12).toString("base64url");
    return this.request(host, `cmd:${cmdId}`, { t: "agent.text", cmdId, pane, text }, 30_000);
  }

  agentClose(host: string, pane: string): Promise<Delivery> {
    const gate = this.agentsGate(host);
    if (gate) return Promise.resolve(gate);
    const cmdId = randomBytes(12).toString("base64url");
    return this.request(host, `cmd:${cmdId}`, { t: "agent.close", cmdId, pane }, 15_000);
  }

  /**
   * 신뢰 질문에 사용자가 카드로 고른 답을 relay 로(relay caps cc.trust 일 때만 — 옛 relay 는 이 메시지를 몰라 그냥 버린다).
   * 수락이면 relay 가 수락 키를 보내고 입력칸·이름·첫 요청까지 기다리므로 넉넉히 기다린다.
   */
  answerTrust(host: string, trustId: string, accept: boolean): Promise<TrustReply> {
    if (this.conns.has(host) && !this.hasCap(host, CAP_TRUST)) return Promise.resolve({ ok: false, error: oldRelay(host, t("coreWork.ccOwTrust")) });
    const cmdId = randomBytes(12).toString("base64url");
    return this.request(host, `trust:${cmdId}`, { t: "session.trust", cmdId, trustId, accept }, 90_000);
  }

  /** worktree 작업 공간(작업 폴더·herdr 작업공간)을 치운다. 브랜치는 남는다 */
  removeWorktree(host: string, workspace: string): Promise<Delivery> {
    const cmdId = randomBytes(12).toString("base64url");
    return this.request(host, `cmd:${cmdId}`, { t: "worktree.remove", cmdId, workspace }, 30_000);
  }

  /** 쉬고 있는 세션에 /exit 를 보내 끝나게 한다(relay 가 herdr 상태를 다시 보고, Claude Code 가 빠져나갈 때까지 기다린다) */
  /** 세션 업데이트(relay caps cc.restart 일 때만): /exit → 같은 칸에서 claude --resume → 권한 모드 되돌림 */
  restartSession(host: string, pane: string, sessionId: string): Promise<RestartReply> {
    if (this.conns.has(host) && !this.hasCap(host, CAP_RESTART)) return Promise.resolve({ ok: false, oldRelay: true, error: oldRelay(host, t("coreWork.ccOwRestart")) });
    const cmdId = randomBytes(12).toString("base64url");
    return this.request(host, `restart:${cmdId}`, { t: "session.restart", cmdId, pane, sessionId }, 90_000);
  }

  /** 호스트의 Claude Code 설치 판 올리기(relay caps cc.restart 일 때만, npm -g) */
  updateInstall(host: string): Promise<InstallUpdateReply> {
    if (this.conns.has(host) && !this.hasCap(host, CAP_RESTART)) return Promise.resolve({ ok: false, oldRelay: true, error: oldRelay(host, t("coreWork.ccOwInstall")) });
    const cmdId = randomBytes(12).toString("base64url");
    return this.request(host, `install:${cmdId}`, { t: "cc.install.update", cmdId }, 300_000);
  }

  exitSession(host: string, pane: string, sessionId?: string): Promise<ExitReply> {
    const cmdId = randomBytes(12).toString("base64url");
    return this.request(host, `ex:${cmdId}`, { t: "session.exit", cmdId, pane, ...this.only(host, sessionId) }, 30_000);
  }

  private request<R extends Reply>(host: string, key: string, m: CoreToRelay, timeoutMs: number): Promise<R> {
    const ws = this.conns.get(host);
    const local = ws ? undefined : this.locals.get(host);
    if (local) return Promise.resolve(local.answer(m)).then((r) => r as R, (e: unknown) => ({ ok: false, error: e instanceof Error ? e.message : String(e) }) as R);
    if (!ws) return Promise.resolve({ ok: false, error: t("coreWork.ccRelayNotConnected", { host }) } as R);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.waiters.delete(key);
        resolve({ ok: false, error: t("coreWork.ccRelayNoReply", { host }) } as R);
      }, timeoutMs);
      this.waiters.set(key, { resolve: resolve as (d: Reply) => void, timer });
      ws.send(JSON.stringify(m));
    });
  }

  private settle(key: string, d: Reply): void {
    const w = this.waiters.get(key);
    if (!w) return;
    this.waiters.delete(key);
    clearTimeout(w.timer);
    w.resolve(d);
  }

  private accept(ws: WebSocket, known: () => void): void {
    let host: string | undefined;
    // i18n-ignore — relay 에 보내는 소켓 닫기 까닭(운영 기록)
    const helloTimer = setTimeout(() => ws.close(RelayClose.unauthorized, "hello 없음"), 5000);
    const send = (m: CoreToRelay) => ws.send(JSON.stringify(m));

    ws.on("message", (data, isBinary) => {
      if (this.closed) return;
      if (!host && (isBinary || rawBytes(data).length > PRE_HELLO_BYTES)) {
        clearTimeout(helloTimer);
        ws.terminate();
        return;
      }
      // 이진 프레임은 셸·터미널 출력뿐(shell-wire.ts — hello 뒤에만)
      if (isBinary) {
        const bytes = rawBytes(data);
        const f = host ? decodeRelayShell(bytes) : null;
        const tf = host && !f ? decodeRelayTerm(bytes) : null;
        if (f) this.shellSink?.output(host!, f.shellId, f.data, f.replay);
        else if (tf) this.termSink?.data(host!, tf.viewId, tf.data, tf.size);
        else this.log(`relay 이진 메시지 형식 오류${host ? ` (${host})` : ""}`);
        return;
      }
      let m: RelayToCore;
      try {
        m = RelayToCore.parse(JSON.parse(String(data)));
      } catch {
        this.log(`relay 메시지 형식 오류${host ? ` (${host})` : ""}`);
        // i18n-ignore — relay 에 보내는 소켓 닫기 까닭(운영 기록)
        if (!host) ws.close(RelayClose.protocol, "형식 오류");
        return;
      }

      if (!host) {
        if (m.t !== "hello") {
          // i18n-ignore — relay 에 보내는 소켓 닫기 까닭(운영 기록)
          ws.close(RelayClose.unauthorized, "hello 먼저");
          return;
        }
        clearTimeout(helloTimer);
        if (m.protocol !== RELAY_PROTOCOL) {
          // i18n-ignore — relay 에 보내는 소켓 닫기 까닭(운영 기록)
          ws.close(RelayClose.protocol, `프로토콜 ${RELAY_PROTOCOL} 이 필요함`);
          return;
        }
        const h = this.repo.getHost(m.host);
        const tokenOk = h && !h.revokedAt && safeEqual(h.tokenHash, hashToken(m.token));
        const want = tokenOk ? this.machineIdOf(m.host) : null;
        const ok = tokenOk && (want === null || (m.machineId !== undefined && safeEqual(hashToken(want), hashToken(m.machineId))));
        if (!ok) {
          if (this.authFailed()) this.repo.audit("core", "relay.auth_failed", m.host, { reason: !h ? "unknown_host" : h.revokedAt ? "revoked" : tokenOk ? "machine_id" : "bad_token" });
          // i18n-ignore — relay 에 보내는 소켓 닫기 까닭(운영 기록)
          ws.close(RelayClose.unauthorized, "인증 실패");
          return;
        }
        host = m.host;
        known();
        // 설치 확인용 접속(install-check)은 상태를 바꾸지 않는다
        const check = m.version === "install-check";
        const lastSeq = check ? (h.lastSeq ?? 0) : this.repo.hostConnected(host, m.epoch, m.version);
        if (!check) {
          const old = this.conns.get(host);
          this.conns.set(host, ws);
          this.caps.set(host, new Set(m.caps ?? []));
          // i18n-ignore — relay 에 보내는 소켓 닫기 까닭(운영 기록)
          old?.close(RelayClose.replaced, "새 연결로 바뀜");
          this.repo.audit("core", "relay.connected", host, { version: m.version, ...(m.caps?.length ? { caps: m.caps } : {}) });
          this.log(`relay 연결: ${host} v${m.version}`);
        }
        // 이 core 가 아는 기능(서브 에이전트 hook 등) — 옛 relay 는 이 필드를 버린다
        send({ t: "welcome", lastSeq, caps: [...CORE_CAPS], lang: language() });
        if (!check) this.sink?.hostUp(host);
        return;
      }

      try {
        this.handle(host, m, send);
      } catch (e) {
        this.log(`relay 메시지 처리 실패 (${host}, ${m.t}): ${e instanceof Error ? e.message : String(e)}`);
      }
    });

    ws.on("close", () => {
      clearTimeout(helloTimer);
      if (!host || this.conns.get(host) !== ws) return;
      this.conns.delete(host);
      this.caps.delete(host);
      this.repo.touchHost(host);
      this.repo.audit("core", "relay.disconnected", host, {});
      this.log(`relay 끊김: ${host}`);
      this.sink?.hostDown(host);
      this.shellSink?.hostDown(host);
      this.agentSink?.hostDown(host);
      this.acpSink?.hostDown(host);
      this.termSink?.hostDown(host);
    });
    ws.on("error", () => {
      // close 가 뒤따라 온다
    });
  }

  private handle(host: string, m: RelayToCore, send: (m: CoreToRelay) => void): void {
    switch (m.t) {
      case "hello":
        return;
      case "event":
        // 이미 받은 seq(재전송 중복)는 처리하지 않고 ack 만 한다
        if (this.repo.advanceHostSeq(host, m.seq)) this.sink?.hook(host, m.at, this.repoRootOk(host, m.ev));
        send({ t: "ack", seq: m.seq });
        return;
      case "herdr":
        this.sink?.herdr(host, m.at, this.repoRootOk(host, m.pane));
        return;
      case "herdr.closed":
        this.sink?.herdrClosed(host, m.at, m.pane);
        return;
      case "snapshot":
        this.repo.touchHost(host);
        this.sink?.snapshot(host, m.at, m.available, m.panes.map((p) => this.repoRootOk(host, p)));
        return;
      case "sessions.live":
        this.sink?.liveStates(host, m.at, m.sessions);
        return;
      case "perm.request":
        this.sink?.permRequest(host, m);
        return;
      case "perm.closed":
        this.sink?.permClosed(host, m.reqId, m.reason);
        return;
      case "perm.delivered":
        this.settle(`perm:${m.reqId}`, m.ok ? { ok: true } : { ok: false, error: m.error ?? t("coreWork.ccDeliverFailed") });
        return;
      case "prompt.result":
        this.settle(`cmd:${m.cmdId}`, m.ok ? { ok: true } : { ok: false, error: m.error ?? t("coreWork.ccSendFailed") });
        return;
      case "mode.result":
        this.settle(`mode:${m.cmdId}`, m.ok && m.mode ? { ok: true, mode: m.mode, changed: m.changed ?? true } : { ok: false, error: m.error ?? t("coreWork.ccModeFailed"), ...(m.mode ? { mode: m.mode } : {}) });
        return;
      case "effort.result":
        this.settle(`effort:${m.cmdId}`, m.ok && m.level ? { ok: true, level: m.level, changed: m.changed ?? true } : { ok: false, error: m.error ?? t("coreWork.ccEffortFailed") });
        return;
      case "model.result":
        this.settle(`model:${m.cmdId}`, m.ok && m.model ? { ok: true, model: m.model, changed: m.changed ?? true, ...(m.labels ? { labels: m.labels } : {}), ...(m.rows ? { rows: m.rows } : {}) } : { ok: false, error: m.error ?? t("coreWork.ccModelFailed") });
        return;
      case "transcript.result":
        this.settle(`tr:${m.cmdId}`, m.ok && m.page ? { ok: true, page: m.page } : { ok: false, error: m.error ?? t("coreWork.ccTranscriptFailed") });
        return;
      case "shell.output":
        this.shellSink?.output(host, m.shellId, Buffer.from(m.data, "utf8"), m.replay);
        return;
      case "shell.exit":
        this.shellSink?.exit(host, m.shellId, m.code, m.reason);
        return;
      case "shell.list.result":
        this.settle(`sh:${m.cmdId}`, { ok: true, shells: m.shells });
        return;
      case "usage":
        this.sink?.usage(host, m);
        return;
      case "tokens":
        // 저장한 뒤에만 받았다고 답한다(relay 는 그때 읽은 위치를 저장). 저장이 안 되면 답하지 않아 relay 가 다시 보낸다
        if (!this.tokenSink) return;
        this.tokenSink.add(host, m.records);
        send({ t: "tokens.ack", batch: m.batch });
        return;
      case "session.folders.result":
        this.settle(`fo:${m.cmdId}`, { ok: true, folders: m.folders });
        return;
      case "dirs.result":
        this.settle(
          `dirs:${m.cmdId}`,
          m.ok && m.path && m.home
            ? { ok: true, path: m.path, home: m.home, parent: m.parent ?? null, dirs: m.dirs ?? [], ...(m.more ? { more: true } : {}) }
            : { ok: false, error: m.error ?? t("coreWork.ccOwDirs") },
        );
        return;
      case "status.doc.result":
        this.settle(
          `doc:${m.cmdId}`,
          // relay 의 notFound(파일이 둘 다 없음)는 "아직 없음" — 실패가 아니라 빈 값
          m.ok && m.doc ? { ok: true, doc: m.doc } : m.notFound ? { ok: true, doc: null } : { ok: false, error: m.error ?? t("coreWork.ccStatusDocFailed") },
        );
        return;
      case "live.result":
        this.settle(`live:${m.cmdId}`, m.ok && m.live ? { ok: true, live: m.live } : { ok: false, error: m.error ?? t("coreWork.ccLiveFailed") });
        return;
      case "commands.result":
        this.settle(`cmds:${m.cmdId}`, m.ok && m.items ? { ok: true, items: m.items } : { ok: false, error: m.error ?? t("coreWork.ccCommandsFailed") });
        return;
      case "docs.read.result":
        this.settle(
          `docr:${m.cmdId}`,
          !m.ok || !m.status
            ? { ok: false, error: m.error ?? t("coreWork.ccDocFailed") }
            : m.status === "ok"
              ? m.text === undefined
                ? { ok: false, error: t("coreWork.ccDocFailed") }
                : { ok: true, status: "ok", text: m.text, ...(m.truncated ? { truncated: true } : {}), ...(m.size !== undefined ? { size: m.size } : {}), ...(m.mtime ? { mtime: m.mtime } : {}) }
              : m.status === "denied"
                ? { ok: true, status: "denied", reason: m.reason ?? t("coreWork.ccDocDenied"), ...(m.binary ? { binary: true } : {}), ...(m.size !== undefined ? { size: m.size } : {}) }
                : { ok: true, status: "missing" },
        );
        return;
      case "memo.result":
        this.settle(
          `memo:${m.cmdId}`,
          !m.ok || !m.status
            ? { ok: false, error: m.error ?? t("coreWork.ccMemoFailed") }
            : m.status === "denied"
              ? { ok: true, status: "denied", reason: m.reason ?? t("coreWork.ccMemoDenied") }
              : m.status === "conflict"
                ? { ok: true, status: "conflict", ...(m.sha256 ? { sha256: m.sha256 } : {}), ...(m.size !== undefined ? { size: m.size } : {}), ...(m.mtime ? { mtime: m.mtime } : {}) }
                : m.status === "ok"
                  ? {
                      ok: true,
                      status: "ok",
                      ...(m.items ? { items: m.items } : {}),
                      ...(m.name ? { name: m.name } : {}),
                      ...(m.text !== undefined ? { text: m.text } : {}),
                      ...(m.size !== undefined ? { size: m.size } : {}),
                      ...(m.mtime ? { mtime: m.mtime } : {}),
                      ...(m.sha256 ? { sha256: m.sha256 } : {}),
                    }
                  : { ok: true, status: m.status },
        );
        return;
      case "docs.dir.result":
        this.settle(
          `docd:${m.cmdId}`,
          !m.ok
            ? { ok: false, error: m.error ?? t("coreWork.ccDirFailed") }
            : m.status === "missing"
              ? { ok: true, status: "missing" }
              : m.status === "denied"
                ? { ok: true, status: "denied", reason: m.reason ?? t("coreWork.ccDirDenied") }
                : m.entries
                  ? { ok: true, status: "ok", entries: m.entries, truncated: m.truncated ?? false }
                  : { ok: false, error: t("coreWork.ccDirFailed") },
        );
        return;
      case "docs.icon.result":
        this.settle(`doci:${m.cmdId}`, m.ok ? { ok: true, path: m.path ?? null } : { ok: false, error: m.error ?? t("coreWork.ccIconFailed") });
        return;
      case "files.result":
        this.settle(`files:${m.cmdId}`, m.ok ? { ok: true, r: m.r } : { ok: false, error: m.error ?? t("coreWork.ccFileReadFailed") });
        return;
      case "session.restart.result":
        this.settle(
          `restart:${m.cmdId}`,
          m.ok
            ? { ok: true, ...(m.version ? { version: m.version } : {}), ...(m.mode ? { mode: m.mode } : {}), ...(m.modeRestored !== undefined ? { modeRestored: m.modeRestored } : {}), ...(m.note ? { note: m.note } : {}) }
            : { ok: false, error: m.error ?? t("coreWork.ccRestartFailed") },
        );
        return;
      case "cc.install.update.result":
        this.settle(`install:${m.cmdId}`, m.ok ? { ok: true, ...(m.installed ? { installed: m.installed } : {}) } : { ok: false, error: m.error ?? t("coreWork.ccInstallFailed") });
        return;
      case "cc.install":
        this.sink?.install(host, m);
        return;
      case "agents.report":
        // 이 연결의 relay 는 다른 에이전트 명령을 안다(hello caps 를 늘리지 않으려고 이 소식으로 표지를 붙인다 — relay.ts CAP_AGENTS)
        this.caps.get(host)?.add(CAP_AGENTS);
        this.agentSink?.report(host, m);
        if (m.cmdId) this.settle(`agents:${m.cmdId}`, { ok: true });
        return;
      case "agents.panes":
        this.agentSink?.panes(host, m);
        return;
      // ACP 세션(O-58): acp.sessions 를 보낸 relay 는 ACP 명령을 안다(hello caps 를 늘리지 않는 표지 — relay.ts CAP_ACP)
      case "acp.sessions": {
        this.caps.get(host)?.add(CAP_ACP);
        const have = this.acpSink?.sessions(host, m) ?? [];
        for (const h of have) send({ t: "acp.sync", sessionId: h.sessionId, epoch: h.epoch, rev: h.rev });
        return;
      }
      case "acp.session":
        this.acpSink?.session(host, m);
        return;
      case "acp.items":
        this.acpSink?.items(host, m);
        return;
      case "acp.perm":
        this.acpSink?.perm(host, m.perm);
        return;
      case "acp.perm.closed":
        this.acpSink?.permClosed(host, m.reqId, m.reason);
        return;
      case "acp.start.result":
        this.settle(`acpst:${m.cmdId}`, m.ok && m.sessionId ? { ok: true, sessionId: m.sessionId, ...(m.note ? { note: m.note } : {}) } : { ok: false, error: m.error ?? t("coreWork.ccStartFailed") });
        return;
      case "term.sessions":
        this.termSink?.sessions(host, m);
        return;
      case "term.state":
        this.termSink?.state(host, m);
        return;
      case "term.closed":
        this.termSink?.closed(host, m);
        return;
      case "term.open.result":
        this.settle(`term:${m.cmdId}`, m.ok && m.pane ? { ok: true, pane: m.pane } : { ok: false, error: m.error ?? t("coreWork.ccTermOpenFailed") });
        return;
      case "signals.result":
        this.settle(`sig:${m.cmdId}`, m.ok && m.state && m.token ? { ok: true, state: m.state, files: m.files ?? [], changes: m.changes ?? [], token: m.token } : { ok: false, error: m.error ?? t("coreWork.ccSignalsFailed") });
        return;
      case "live.push":
        this.sink?.livePush?.(host, m.sessionId, m.live);
        return;
      case "agent.screen.result":
        this.settle(`ascr:${m.cmdId}`, m.ok && m.screen !== undefined ? { ok: true, screen: m.screen, ...(m.status ? { status: m.status } : {}) } : { ok: false, error: m.error ?? t("coreWork.ccAgentScreenFailed") });
        return;
      case "session.exit.result":
        this.settle(`ex:${m.cmdId}`, m.ok ? { ok: true, tabClosed: m.tabClosed ?? false, ...(m.note ? { note: m.note } : {}) } : { ok: false, error: m.error ?? t("coreWork.ccExitFailed") });
        return;
      case "session.start.result":
        this.settle(
          `st:${m.cmdId}`,
          m.ok && m.pane
            ? { ok: true, pane: m.pane, ...(m.note ? { note: m.note } : {}), ...(m.workspace ? { workspace: m.workspace } : {}), ...(m.worktreePath ? { worktreePath: m.worktreePath } : {}) }
            : { ok: false, error: m.error ?? t("coreWork.ccStartFailed"), ...(!m.ok && m.trust ? { trust: m.trust } : {}) },
        );
        return;
      case "session.trust.result":
        this.settle(
          `trust:${m.cmdId}`,
          m.ok && m.outcome === "accepted" && m.pane
            ? { ok: true, outcome: "accepted", pane: m.pane, ...(m.note ? { note: m.note } : {}), ...(m.workspace ? { workspace: m.workspace } : {}), ...(m.worktreePath ? { worktreePath: m.worktreePath } : {}) }
            : m.ok && m.outcome === "declined"
              ? { ok: true, outcome: "declined" }
              : m.outcome === "mismatch"
                ? { ok: false, outcome: "mismatch", error: t("coreWork.ccTrustMismatch") }
                : m.outcome === "gone"
                  ? { ok: false, outcome: "gone", error: t("coreWork.ccTrustGone") }
                  : { ok: false, error: m.error ?? t("coreWork.ccTrustSendFailed") },
        );
        return;
    }
  }
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
