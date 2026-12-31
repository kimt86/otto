// otto-relay 진입점. launchd 가 scripts/run-relay.sh 를 거쳐 띄운다(토큰은 Keychain otto-relay-token → 환경 변수 OTTO_RELAY_TOKEN).
//   hooks(127.0.0.1:hookPort) ─┐
//   herdr 소켓 구독 ────────────┼─→ core (relay 가 여는 WebSocket 하나)
//   core 의 결정·프롬프트 ←──────┘
import os from "node:os";
import path from "node:path";
import { closeSync, openSync, readFileSync, readSync, realpathSync, statSync } from "node:fs";
import { agentSpec, CORE_CAP_ACP, CORE_CAP_AGENTS, CORE_CAP_LIVE_STATE, CORE_CAP_TERM, MODE_LABEL, type AgentPane, type AgentProbe, type HerdrPane, type HookEvent, type RelayToCore } from "@otto/shared";
import { withAgentMeta } from "./agent-meta.ts";
import { EventBuffer } from "./buffer.ts";
import { loadRelayConfig } from "./config.ts";
import { CoreLink } from "./core-link.ts";
import { currentPane, HerdrClient } from "./herdr.ts";
import { HookServer } from "./hooks.ts";
import type { Terminal } from "./terminal.ts";
import { CliSignals } from "./cli-signals/index.ts";
import { KeeperClient, keeperDir } from "./keeper-client.ts";
import { KeeperTerminal } from "./keeper-terminal.ts";
import { LivePush } from "./live-push.ts";
import { MixedTerminal } from "./mixed-terminal.ts";
import { PaneGate, PaneRefused } from "./pane-claude.ts";
import { answerSignals } from "./signal-setup.ts";
import { TermHost } from "./term-host.ts";
import { Worktrees } from "./worktree.ts";
import { SessionStates } from "./session-states.ts";
import { readKinds, SessionKinds } from "./session-kind.ts";
import { switchMode } from "./mode-switch.ts";
import { freshModel, modelFor, readGivenModel, statusModel } from "./session-model.ts";
import { switchModel } from "./model-switch.ts";
import { switchEffort } from "./effort-switch.ts";
import { TabNames } from "./tab-names.ts";
import { SessionRestarter, RestartError } from "./restart-session.ts";
import { ClaudeInstall } from "./claude-install.ts";
import { NoticeWatch } from "./notice-dialog.ts";
import { answerDialog, parseDialog } from "./claude-dialog.ts";
import { dialogOpen, PromptSender } from "./prompt.ts";
import { isTrusted, SessionStarter, startReply, trustedRoots, trustReply } from "./new-session.ts";
import { ExitError, SessionCloser } from "./close-session.ts";
import { LastStops, taskSummary } from "./left-tasks.ts";
import { readSession, SessionMover } from "./move-session.ts";
import { MoveJobs } from "./move-jobs.ts";
import { readProcArgs } from "./claude-args.ts";
import { PidCheck } from "./claude-pid.ts";
import { readSessionWork } from "./session-work.ts";
import { readTranscript, SessionNames, TranscriptFinder } from "./transcript.ts";
import { BranchCache, readRemote, readRepoRoot, repoFields } from "./git-branch.ts";
import { readStatusDoc } from "./status-doc.ts";
import { readLive, type LiveHerdr } from "./live.ts";
import { readRunningShells } from "./shell-tasks.ts";
import { readSubagentTools } from "./subagent-tools.ts";
import { listCommands } from "./commands.ts";
import { answerDocs } from "./docs.ts";
import { answerFiles } from "./files.ts";
import { answerMemo } from "./memo.ts";
import { answerDirs } from "./dirs.ts";
import { readAccountKey, readSessions, RemoteControlKeeper } from "./remote-control.ts";
import { UsageWatcher } from "./usage.ts";
import { CORE_CAP_TOKENS, TokenSender } from "./tokens.ts";
import { bootLanguage, t as tr } from "./i18n.ts";
import { findBin, probeAll, realProbeDeps, searchDirs } from "./agent-probe.ts";
import { AcpError, AcpHost } from "./acp-host.ts";
import { AgentPaneError, closeAgentPane, readAgentScreen, sendAgentKeys, sendAgentText } from "./agent-screen.ts";

const log = (m: string) => console.log(`[otto-relay] ${new Date().toISOString()} ${m}`);
const version = (JSON.parse(readFileSync(path.join(import.meta.dirname, "../package.json"), "utf8")) as { version: string }).version;

// 처음 언어: OTTO_LANGUAGE(없으면 ko). core 가 welcome 에 주인 언어를 실으면 그것으로 바뀐다(core-link.ts, O-51 ②-2b)
bootLanguage();
const cfg = loadRelayConfig();
const token = process.env.OTTO_RELAY_TOKEN;
if (!token) {
  log("OTTO_RELAY_TOKEN 이 없음 — pnpm relay:install 로 설치했는지 확인");
  process.exit(78); // launchd 가 너무 자주 다시 띄우지 않게(ThrottleInterval) 설정 오류 코드로 끝낸다
}

/** 새 세션을 띄우고 이름·첫 요청을 넣는 동안에도 그 칸을 잠근다 */
function withHold(t: Terminal, g: PaneGate): Terminal & { hold(pane: string): () => void } {
  return Object.assign(Object.create(t) as Terminal, { hold: (pane: string) => g.hold(pane) });
}

const buffer = new EventBuffer(cfg.dir);
const now = () => new Date().toISOString();
const herdrOnly = new HerdrClient(process.env.HERDR_SOCKET_PATH ?? path.join(os.homedir(), ".config/herdr/herdr.sock"));
// 지킴이 터미널(O-120): 새 세션은 지킴이에서 연다. 지킴이가 없으면 herdr 에서. OTTO_TERMINAL=herdr 면 지킴이를 아예 쓰지 않는다(되돌리기)
const useKeeper = process.env.OTTO_TERMINAL !== "herdr";
// 세션 상태(O-119): Claude Code 가 스스로 적는 파일. 여기 있는 세션은 herdr 의 짐작을 쓰지 않는다
const states: SessionStates = new SessionStates(path.join(os.homedir(), ".claude", "sessions"), (sessions) => {
  if (link.hasCoreCap(CORE_CAP_LIVE_STATE)) send({ t: "sessions.live", at: now(), sessions });
  for (const s of sessions) hooks.paneStatus(s.sessionId, s.status === "waiting" ? "blocked" : s.status === "busy" ? "working" : "idle");
  keeperTerm.statesChanged();
  notices.update(sessions);
});
// Claude Code 가 저 스스로 띄운 안내 창 → 질문 카드
const notices: NoticeWatch = new NoticeWatch({
  paneOf: (sid) => [...latest.values()].find((p) => p.sessionId === sid)?.pane ?? null,
  read: async (pane, sid) => {
    await gate.check(pane, sid);
    return herdr.readVisible(pane);
  },
  run: (pane, sid, f) => gate.run(pane, sid, f),
  keys: (pane, k) => herdr.sendKeys(pane, k),
  locked: (pane) => gate.locked(pane),
  held: (sid) => hooks.holds(sid),
  request: (r) => {
    log(`안내 창 ${r.sessionId.slice(0, 8)} ${r.pane}`);
    send(r);
  },
  closed: (reqId) => send({ t: "perm.closed", reqId, reason: "terminal" }),
});
const cliSignals = new CliSignals((s) => {
  log(`CLI 신호 ${s.agent} ${s.state} ${s.pane}`);
  keeperTerm.signalChanged(s.pane);
});
const statusFile = (sid: string) => path.join(cfg.dir, "statusline", `${sid}.json`);
const keeper = new KeeperClient({ dir: keeperDir(), client: `relay/${version}`, log });
const keeperTerm = new KeeperTerminal(keeper, states, { log, signals: cliSignals, models: { status: (sid) => statusModel(statusFile(sid)), given: readGivenModel }, claudeCommand: process.env.OTTO_CLAUDE_COMMAND });
const herdr: Terminal = useKeeper ? new MixedTerminal(herdrOnly, keeperTerm, new Worktrees(path.join(cfg.dir, "worktrees.json"))) : herdrOnly;
// 세션에 치는 길은 모두 이 문을 지난다: 앞에서 도는 것이 그 세션의 Claude 인지 보고, 끝날 때까지 사람 입력을 막는다
const gate = new PaneGate(herdr, states);
const prompts = new PromptSender(herdr, path.join(cfg.dir, "uploads"));
const transcripts = new TranscriptFinder();
const starter = new SessionStarter(withHold(herdr, gate), prompts, undefined, undefined, log);
const closer = new SessionCloser(herdr);
// 세션 업데이트(11-12): /exit → 같은 칸에서 claude --resume → 권한 모드 되돌림. 상태줄 파일로 새 판을 읽는다
const restarter = new SessionRestarter(herdr, statusFile, undefined, log, async (sid, mode) => {
  const p = states.processes().find((x) => x.sessionId === sid);
  return p ? modelFor(freshModel(statusModel(statusFile(sid)), p.startedAt), mode, await readGivenModel(p.pid)) : null;
});
// 설치 판(11-12): 시작 때·6시간마다·올린 뒤 core 에 cc.install
const install = new ClaudeInstall();
let installBusy = false;
const sendInstall = async () => {
  try {
    // 설치 판을 못 읽으면 20초 간격으로 세 번 더(올리는 중이면 실행 파일이 잠깐 없다)
    const i = await install.infoSettled();
    link.send({ t: "cc.install", at: now(), ...i });
    log(`Claude Code 설치 판 ${i.installed ?? "모름"} · 최신 ${i.latest ?? "모름"} · ${i.way ?? "방식 모름"}`);
  } catch (e) {
    log(`설치 판 확인 실패: ${errText(e)}`);
  }
};
// 상태줄 중계가 남긴 JSON → 세션 컨텍스트·계정 사용량(그때그때의 값이라 core 가 없으면 버린다)
const usage = new UsageWatcher(path.join(cfg.dir, "statusline"), (m) => void link.send(m));
// 세션 기록 토큰 사용량(10-31): core 가 cc.tokens 를 알린 때만, 받았다는 답을 받으면 읽은 위치 저장
const tokens = new TokenSender({
  root: path.join(os.homedir(), ".claude", "projects"),
  statePath: path.join(cfg.dir, "tokens-state.json"),
  home: os.homedir(),
  canSend: () => link.hasCoreCap(CORE_CAP_TOKENS),
  send: (m) => link.send(m),
  log,
});
// Remote Control 켜 두기(O-54): 정한 프로젝트의 세션에서 꺼지면 다시 켠다
const remoteControl = new RemoteControlKeeper({
  herdr: {
    list: () => herdr.list(),
    readVisible: (pane) => herdr.readVisible(pane),
    readVisibleAnsi: (pane) => herdr.readVisibleAnsi(pane),
    prompt: (pane, text) => gate.run(pane, undefined, () => herdr.prompt(pane, text)),
    sendKeys: (pane, keys) => gate.run(pane, undefined, () => herdr.sendKeys(pane, keys)),
  },
  projects: cfg.remoteControlProjects ?? [],
  home: os.homedir(),
  sessions: () => readSessions(path.join(os.homedir(), ".claude", "sessions")),
  account: () => readAccountKey(path.join(os.homedir(), ".claude.json")),
  log,
});
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** core 로. 옮기는 중인 세션은 옛 칸에서 쉬는 모습으로 거른다(move-session.ts) */
const send = (m: RelayToCore) => {
  const x = mover ? mover.screen(m) : m;
  if (x) link.send(x);
};

// 다른 회사 코딩 에이전트(O-55): 설치·판·로그인 살피기와 Claude 가 아닌 herdr 칸. core 가 caps agents 를 알린 때만 보낸다(옛 core 는 모르는 메시지)
const agentPanes = new Map<string, AgentPane>();
let agentPanesTimer: NodeJS.Timeout | undefined;
let probing: Promise<AgentProbe[]> | null = null;
const agentsOk = () => link.hasCoreCap(CORE_CAP_AGENTS);
const sendAgentPanes = () => {
  if (agentsOk()) send({ t: "agents.panes", at: now(), available: true, panes: [...agentPanes.values()].slice(0, 100) });
};
const queueAgentPanes = () => {
  clearTimeout(agentPanesTimer);
  agentPanesTimer = setTimeout(sendAgentPanes, 300);
};
const sendAgentsReport = async (cmdId?: string): Promise<void> => {
  if (!agentsOk()) return;
  // 겹쳐 부르면 한 번만 살피고(명령이 여럿 — 판·로그인 확인), 기다린 쪽마다 제 답(cmdId)을 보낸다
  const mine = !probing;
  probing ??= probeAll(realProbeDeps()).finally(() => {
    probing = null;
  });
  try {
    const agents = await probing;
    send({ t: "agents.report", at: now(), ...(cmdId ? { cmdId } : {}), agents });
    if (mine) log(`에이전트 살핌: ${agents.filter((a) => a.installed).map((a) => `${a.id} ${a.version ?? "?"}/${a.login}`).join(", ") || "없음"}`);
  } catch (e) {
    log(`에이전트 살피기 실패: ${errText(e)}`);
  }
};

// ACP 세션(O-58 — acp-host.ts): 에이전트를 세션마다 자식 프로세스로. core 가 acp 를 알 때만 소식을 보낸다
const acpDirs = searchDirs(process.env.PATH, os.homedir());
const isProgram = (p: string): boolean => {
  try {
    return statSync(p).isFile() && (statSync(p).mode & 0o111) !== 0;
  } catch {
    return false;
  }
};
const acp = new AcpHost({
  dir: cfg.dir,
  send: (m) => link.send(m),
  ready: () => link.hasCoreCap(CORE_CAP_ACP),
  binOf: (agent) => {
    const spec = agentSpec(agent);
    if (!spec) return null;
    for (const b of spec.bins) {
      const f = findBin(b, acpDirs, isProgram);
      if (f) return f;
    }
    return null;
  },
  home: os.homedir(),
  version,
  log,
});
const acpFail = (e: unknown) => (e instanceof AcpError ? e.message : errText(e)).slice(0, 400);

const termOk = () => link.hasCoreCap(CORE_CAP_TERM);
const terms = new TermHost({ client: keeper, term: keeperTerm, gate, send: (m) => send(m), sendBinary: (b) => void link.sendBinary(b), ready: termOk, now, log });
keeperTerm.onChanged(() => terms.changed());
// 로그인·설치로 연 칸이 끝나면 바로 다시 살핀다(화면이 1분을 기다리지 않게)
keeperTerm.onTaskEnd(() => {
  void sendAgentsReport();
  void sendInstall();
});
/** 그 칸의 진행 상태: 화면 + 세션 기록 끝의 서브 에이전트·쉘 */
const liveOf = (pane: string, o?: { sessionId?: string | undefined; agents?: string[] | undefined }, from: LiveHerdr = herdr) => {
  // 실행 중 서브 에이전트의 지금 도구(G7): 그 세션 기록 폴더의 subagents/agent-<id>.jsonl 끝에서
  const file = o?.sessionId ? transcripts.find(o.sessionId) : null;
  const subagents = file && o?.agents?.length ? () => readSubagentTools(file, o.sessionId!, o.agents!) : undefined;
  // 지금 도는 쉘·모니터(2026-11-02): 같은 세션 기록 끝에서
  const shells = file ? () => readRunningShells(file) : undefined;
  return readLive(from, pane, { ...(subagents ? { subagents } : {}), ...(shells ? { shells } : {}) });
};
const livePush = new LivePush(
  (m) =>
    liveOf(m.pane, m, {
      paneInfo: (p) => Promise.resolve(keeperTerm.knownInfo(p)),
      readVisibleAnsi: (p) => keeperTerm.readVisibleAnsi(p),
      readRecentText: (p, n) => keeperTerm.readRecentText(p, n),
    }),
  (m) => {
    if (termOk()) send(m);
  },
);
keeper.listen({
  event: (e) => {
    if (e.ev === "screen") livePush.screen(e.session);
  },
});

// 세션 이름(/rename)은 herdr 가 모른다 → 대화 기록에서 읽어 pane 정보에 붙인다.
// 보낼 때는 읽어 둔 이름을 바로 붙이고(순서가 꼬이지 않게), 기록을 새로 읽어 이름이 바뀌었으면 그 pane 의 마지막 상태로 한 번 더 보낸다.
const names = new SessionNames();
// herdr 탭 이름도 세션 이름에 맞춘다(11-18 사용자 「herdr 탭 이름도 같이 변경해줘」 — tab-names.ts)
const tabNames = new TabNames(herdr, log);
// 세션 폴더의 git 브랜치(계약 1) — herdr 소식·hook 이벤트에 붙인다(옛 core 는 이 필드를 버린다)
const branches = new BranchCache();
// 세션 폴더의 git 저장소 맨 위 폴더(F2-4, hello caps cc.repoRoot) — 같은 자리에 붙인다(core 가 프로젝트를 이 폴더로 묶음)
const repoRoots = new BranchCache(readRepoRoot);
// 그 저장소의 원격 주소(다듬은 것 — 계정·토큰은 뺀다): 기기가 달라도 같은 저장소를 한 프로젝트로 묶는 데 쓴다
const repoRemotes = new BranchCache((root) => readRemote(root) ?? undefined);
let hookQueue: Promise<void> = Promise.resolve();
let workspaceTimer: NodeJS.Timeout | undefined;
const latest = new Map<string, HerdrPane>();
const nameFile = (p: HerdrPane) => (p.sessionId ? transcripts.find(p.sessionId) : null);
function withName(p: HerdrPane): HerdrPane {
  latest.set(p.pane, p);
  const f = nameFile(p);
  const name = f ? names.cached(f) : undefined;
  const branch = branches.get(p.cwd);
  if (name) void tabNames.sync(p.tabId, name);
  return { ...p, ...(name ? { name } : {}), ...(branch ? { branch } : {}), ...repoFields(p.cwd, repoRoots, repoRemotes) };
}

function watchName(p: HerdrPane): void {
  const f = nameFile(p);
  if (!f) return;
  const before = names.cached(f);
  names.refresh(f).then(
    (name) => {
      const cur = latest.get(p.pane);
      if (name && cur?.sessionId === p.sessionId) void tabNames.sync(cur.tabId, name);
      if (name && name !== before && cur?.sessionId === p.sessionId) send({ t: "herdr", at: now(), pane: { ...cur, name } });
    },
    (e: unknown) => log(`세션 이름 읽기 실패 ${p.sessionId?.slice(0, 8)}: ${errText(e)}`),
  );
}

async function sendSnapshot(): Promise<void> {
  if (!link.isReady) return;
  try {
    const { claude: panes, agents, partial } = await herdr.listAll();
    latest.clear();
    if (partial) {
      // 한쪽(herdr)을 못 읽음: 목록 전체라고 하면 core 가 빠진 세션을 끝난 것으로 본다 → 아는 칸만 하나씩
      send({ t: "snapshot", at: now(), available: false, panes: [] });
      for (const p of panes) send({ t: "herdr", at: now(), pane: withName(p) });
      log(`herdr 목록 실패: ${partial}`);
    } else send({ t: "snapshot", at: now(), available: true, panes: panes.map(withName) });
    panes.forEach(herdrStatus);
    panes.forEach(watchName);
    agentPanes.clear();
    for (const a of agents) agentPanes.set(a.pane, a);
    sendAgentPanes();
  } catch (e) {
    send({ t: "snapshot", at: now(), available: false, panes: [] });
    if (agentsOk()) send({ t: "agents.panes", at: now(), available: false, panes: [] });
    log(`herdr 목록 실패: ${e instanceof Error ? e.message : String(e)}`);
  }
}

// 세션 옮기기(O-120): herdr 칸의 세션을 지킴이 칸으로. 할 일은 move-cli.ts 가 파일로 맡긴다
/** 세션마다 마지막 Stop 뒤에 남은 일. relay 를 다시 켜도 남는다 */
const lastStops = new LastStops(path.join(cfg.dir, "last-stops.json"));
const moveDir = path.join(cfg.dir, "move");
const mover: SessionMover | null = useKeeper
  ? new SessionMover({
      herdr: herdrOnly,
      keeper: keeperTerm,
      states,
      alive: new PidCheck().alive,
      block: (pane) => gate.block(pane),
      held: (sid) => hooks.holds(sid),
      lastStop: (sid) => lastStops.get(sid),
      transcript: (sid) => transcripts.find(sid),
      nameOf: (f) => names.refresh(f),
      shells: readRunningShells,
      work: readSessionWork,
      procArgs: readProcArgs,
      installed: () => !!process.env.OTTO_CLAUDE_COMMAND || !!findBin("claude", acpDirs, isProgram),
      trusted: (dir) => {
        try {
          return isTrusted(realpathSync(dir), trustedRoots(JSON.parse(readFileSync(path.join(os.homedir(), ".claude.json"), "utf8"))));
        } catch {
          return false;
        }
      },
      session: (pid) => readSession(path.join(os.homedir(), ".claude", "sessions"), pid),
      statusFile,
      send: (m) => send(m),
      shown: () => {
        states.resend();
        void sendSnapshot();
      },
      dir: moveDir,
      log,
    })
  : null;
const moveJobs = mover
  ? new MoveJobs({
      dir: moveDir,
      mover,
      running: () => states.processes().map((p) => p.sessionId),
      say: (pane, sid, text) => gate.run(pane, sid, () => prompts.send(pane, text, [])),
      said: (sid, text) => transcriptTail(transcripts.find(sid)).includes(JSON.stringify(text).slice(1, -1)),
      log,
    })
  : null;
/** 대화 기록의 끝 1MB */
function transcriptTail(file: string | null): string {
  if (!file) return "";
  const fd = openSync(file, "r");
  try {
    const size = statSync(file).size;
    const b = Buffer.alloc(Math.min(size, 1024 * 1024));
    readSync(fd, b, 0, b.length, size - b.length);
    return b.toString("utf8");
  } finally {
    closeSync(fd);
  }
}

const sessionKinds = new SessionKinds(() => readKinds(path.join(os.homedir(), ".claude", "sessions")));
/** herdr 가 본 상태는 상태 파일이 없는 세션(옛 Claude Code)에만 */
const herdrStatus = (p: HerdrPane) => {
  if (!p.sessionId || !states.get(p.sessionId)) hooks.paneStatus(p.sessionId, p.status);
};
const hooks = new HookServer(
  {
    event: (raw) => {
      // herdr 에서 옮긴 창이면 옛 pane 대신 지금 pane(currentPane)
      const pane = currentPane(latest.values(), raw.sessionId, raw.pane);
      const ev = pane === raw.pane ? raw : { ...raw, pane };
      log(`hook ${ev.hook} ${ev.sessionId.slice(0, 8)} ${ev.pane ?? "-"}${pane === raw.pane ? "" : ` (옮김 ${raw.pane})`}${ev.source ? ` (${ev.source})` : ""}`);
      if (ev.hook === "SessionEnd") lastStops.delete(ev.sessionId);
      // 옮기는 중인 세션의 끝남·다시 뜸은 core 에 보내지 않는다(버퍼에도 넣지 않는다)
      if (mover && !mover.hook(ev)) return;
      const at = now();
      // 세션 이름을 붙여서 보낸다. 기록을 읽는 동안에도 받은 순서대로 버퍼에 쌓이게 줄을 세운다.
      hookQueue = hookQueue.then(async () => {
        const f = transcripts.find(ev.sessionId);
        const name = f ? await names.refresh(f).catch(() => names.cached(f)) : undefined;
        const branch = branches.get(ev.cwd);
        const full = await withAgentMeta({ ...ev, ...(name ? { name } : {}), ...(branch ? { branch } : {}), ...repoFields(ev.cwd, repoRoots, repoRemotes) }, f);
        const e = buffer.append(at, full);
        // 옛 core 가 모르는 이벤트(서브 에이전트)는 보내지 않는다(버퍼에 남았다가 뒤 이벤트 ack 로 지워짐)
        if (link.accepts(e.ev)) send({ t: "event", seq: e.seq, at: e.at, ev: e.ev });
      }).catch((e: unknown) => log(`hook 이벤트 처리 실패: ${errText(e)}`)); // 한 번 실패해도 줄이 멈추지 않게
    },
    left: (sessionId, tasks) => {
      lastStops.set(sessionId, Date.now(), tasks);
      if (tasks?.length) log(`hook Stop ${sessionId.slice(0, 8)} 뒤의 일: ${taskSummary(tasks)}`);
    },
    permRequest: (raw) => {
      const pane = currentPane(latest.values(), raw.sessionId, raw.pane);
      const r = pane === raw.pane ? raw : { ...raw, pane };
      log(`hook PermissionRequest ${r.sessionId.slice(0, 8)} ${r.pane ?? "-"} ${r.toolName}`);
      // core 와 끊겨 못 보냈으면 붙잡은 채로 둔다 — 다시 붙을 때 onReady 의 resendHeld 가 보낸다
      send(r);
    },
    permClosed: (reqId, reason) => {
      log(`권한 요청 닫힘 ${reqId.slice(0, 8)} (${reason})`);
      send({ t: "perm.closed", reqId, reason });
    },
    mode: (sessionId, mode) => keeperTerm.setMode(sessionId, mode),
  },
  {
    holdMs: cfg.holdSeconds * 1000,
    background: (id) => sessionKinds.isBackground(id),
    cliSignals,
    dialogs: {
      file: path.join(cfg.dir, "held.json"),
      look: async (sessionId, hookPane) => {
        const pane = currentPane(latest.values(), sessionId, hookPane);
        if (!pane) return null;
        // 칸이 다른 세션의 것이면(끝나고 새로 열림) 그 화면을 보지 않는다
        const live = states.get(sessionId);
        if (!live) return { dialog: null, waiting: false };
        await gate.check(pane, sessionId);
        return { dialog: parseDialog(await herdr.readVisible(pane)), waiting: live.status === "waiting" };
      },
      answer: (r, behavior, answers) => {
        const pane = currentPane(latest.values(), r.sessionId, r.pane) ?? "";
        log(`권한 창에 답함 ${r.sessionId.slice(0, 8)} ${pane} ${behavior}`);
        return gate.run(pane, r.sessionId, () => answerDialog({ read: () => herdr.readVisible(pane), keys: (k) => herdr.sendKeys(pane, k), text: (s) => herdr.sendText(pane, s) }, r, behavior, answers));
      },
    },
    asking: async (sessionId, hookPane) => {
      if (states.get(sessionId)?.status === "waiting") return true;
      const pane = currentPane(latest.values(), sessionId, hookPane);
      if (!pane) return null;
      const p = await herdr.paneInfo(pane);
      if (!p) return false; // 칸이 닫힘
      if (p.status === "blocked") return true;
      return dialogOpen(await herdr.readVisible(pane));
    },
  },
);

const link: CoreLink = new CoreLink({
  url: cfg.coreUrl,
  host: cfg.host,
  token,
  version,
  machineId: cfg.machineId,
  buffer,
  log,
  handlers: {
    onReady: () => {
      const n = hooks.resendHeld();
      notices.resend();
      if (n) log(`기다리던 권한 요청 ${n}개를 core 에 다시 보냄`);
      void sendSnapshot();
      terms.sendList();
      states.resend();
      usage.resend();
      tokens.onReady();
      void sendInstall();
      void sendAgentsReport();
      acp.onReady();
    },
    onTokensAck: (batch) => tokens.onAck(batch),
    onDown: (reason) => {
      tokens.onDown();
      terms.detachAll();
      livePush.stop();
      // 권한 요청은 놓지 않는다(터미널 대화상자는 그대로, 다시 붙으면 카드 다시)
      if (hooks.heldCount) log(`core 끊김(${reason}) — 기다리던 권한 요청 ${hooks.heldCount}개는 붙잡아 둠`);
    },
    onDecision: (reqId, behavior, message, answers) => {
      if (answers) log(`질문 답 전달 ${reqId.slice(0, 8)} (${Object.keys(answers).length}개)`);
      void (notices.has(reqId) ? notices.decide(reqId, behavior, answers) : hooks.decide(reqId, behavior, message, answers)).then((r) => send(r.ok ? { t: "perm.delivered", reqId, ok: true } : { t: "perm.delivered", reqId, ok: false, error: r.error.slice(0, 400) }));
    },
    onPrompt: (cmdId, pane, text, images, files, sessionId) => {
      if (images.length) log(`사진 ${images.length}장과 함께 보냄 ${pane}`);
      if (files.length) log(`첨부 파일 ${files.length}개와 함께 보냄 ${pane}`);
      gate.run(pane, sessionId, () => prompts.send(pane, text, images, files)).then(
        () => send({ t: "prompt.result", cmdId, ok: true }),
        (e: unknown) => send({ t: "prompt.result", cmdId, ok: false, error: errText(e) }),
      );
    },
    // Esc 는 한 번만: 쉬고 있을 때 두 번이면 Claude Code 가 되감기 메뉴를 연다
    onInterrupt: (cmdId, pane, sessionId) => {
      log(`멈추기(Esc) ${pane}`);
      gate.run(pane, sessionId, () => herdr.sendKeys(pane, ["esc"])).then(
        () => send({ t: "prompt.result", cmdId, ok: true }),
        (e: unknown) => send({ t: "prompt.result", cmdId, ok: false, error: errText(e) }),
      );
    },
    // 모델 바꾸기(그 세션만, 11-10): 같은 pane 에 겹쳐 보내지 않는다(core 도 세션마다 하나씩만 보낸다)
    onModel: (cmdId, pane, family, label, sessionId) => {
      log(`모델 바꾸기 ${label ?? family} ${pane}`);
      gate.run(pane, sessionId, () => switchModel(herdr, pane, family, undefined, label)).then(
        (r) => {
          log(r.ok ? `모델 ${r.model}${r.changed ? "" : "(그대로)"} ${pane}` : `모델 바꾸기 실패 ${pane}: ${r.error}`);
          send(r.ok ? { t: "model.result", cmdId, ok: true, model: r.model, changed: r.changed, labels: r.labels, rows: r.rows } : { t: "model.result", cmdId, ok: false, error: r.error });
        },
        (e: unknown) => send({ t: "model.result", cmdId, ok: false, error: errText(e) }),
      );
    },
    // 세션 업데이트(11-12): 쉬는 세션에 /exit → 같은 칸에서 claude --resume <세션> → 권한 모드 되돌림
    onRestart: (cmdId, pane, sessionId, mode) => {
      log(`세션 업데이트 ${pane}${mode ? ` — ${mode} 모드로` : ""}`);
      gate.run(pane, sessionId, () => restarter.restart(pane, sessionId, mode)).then(
        (r) => {
          log(`세션 다시 띄움 ${pane} — 판 ${r.version ?? "모름"}${r.mode ? ` · 모드 ${r.mode}` : ""}${r.note ? ` — ${r.note}` : ""}`);
          if (r.mode) keeperTerm.setMode(sessionId, r.mode);
          send({ t: "session.restart.result", cmdId, ok: true, ...r });
          void sendSnapshot();
        },
        (e: unknown) => {
          log(`세션 업데이트 안 함 ${pane}: ${errText(e)}`);
          send({ t: "session.restart.result", cmdId, ok: false, error: e instanceof RestartError || e instanceof PaneRefused ? e.message : tr("relay.restartFailed", { error: errText(e) }) });
          void sendSnapshot();
        },
      );
    },
    // 설치 판 올리기(11-12): npm -g — 사용자가 앱에서 누른 것이 승인. 끝나면 cc.install 을 다시 보낸다
    onInstallUpdate: (cmdId) => {
      if (installBusy) return send({ t: "cc.install.update.result", cmdId, ok: false, error: tr("relay.installBusy") });
      installBusy = true;
      log("Claude Code 설치 판 올리기 시작");
      install.update().then(
        (v) => {
          log(`Claude Code 설치 판 올림 → ${v ?? "모름"}`);
          send({ t: "cc.install.update.result", cmdId, ok: true, ...(v ? { installed: v } : {}) });
        },
        (e: unknown) => {
          log(`설치 판 올리기 실패: ${errText(e)}`);
          send({ t: "cc.install.update.result", cmdId, ok: false, error: errText(e).slice(0, 400) });
        },
      ).finally(() => {
        installBusy = false;
        void sendInstall();
      });
    },
    // effort 바꾸기(11-12): /effort 슬라이더에서 고르고 s — 그 세션만(설정 파일 그대로)
    onEffort: (cmdId, pane, level, sessionId) => {
      log(`effort 바꾸기 ${level} ${pane}`);
      gate.run(pane, sessionId, () => switchEffort(herdr, pane, level)).then(
        (r) => {
          log(r.ok ? `effort ${r.level}${r.changed ? "" : "(그대로)"} ${pane}` : `effort 바꾸기 실패 ${pane}: ${r.error}`);
          send(r.ok ? { t: "effort.result", cmdId, ok: true, level: r.level, changed: r.changed } : { t: "effort.result", cmdId, ok: false, error: r.error });
        },
        (e: unknown) => send({ t: "effort.result", cmdId, ok: false, error: errText(e) }),
      );
    },
    // 권한 모드 바꾸기(11-10): Shift+Tab 을 상태 줄이 그 모드가 될 때까지
    onMode: (cmdId, pane, mode, sessionId) => {
      log(`모드 바꾸기 ${mode} ${pane}`);
      gate.run(pane, sessionId, () => switchMode(herdr, pane, mode)).then(
        (r) => {
          log(r.ok ? `모드 ${r.mode}${r.changed ? "" : "(그대로)"} ${pane}` : `모드 바꾸기 실패 ${pane}: ${r.error}`);
          const sid = sessionId ?? keeperTerm.sessionOf(pane);
          if (r.mode && sid) keeperTerm.setMode(sid, r.mode);
          send(r.ok ? { t: "mode.result", cmdId, ok: true, mode: r.mode, changed: r.changed } : { t: "mode.result", cmdId, ok: false, ...(mode === "plan" && r.absent ? { error: tr("relay.modePlanSidebar", { now: MODE_LABEL[r.mode!] }), reopen: true } : { error: r.error }), ...(r.mode ? { mode: r.mode } : {}) });
        },
        (e: unknown) => send({ t: "mode.result", cmdId, ok: false, error: errText(e) }),
      );
    },
    onTerm: (m) => terms.handle(m),
    onLiveWatch: (m) => livePush.watch(m),
    // 사용자의 CLI 설정 파일은 사용자가 본 그 내용일 때만 쓴다(signal-setup.ts). 기록에는 종류만
    onSignals: (m) => {
      const r = answerSignals(m, { home: os.homedir(), env: process.env, port: cfg.hookPort, stateDir: cfg.dir, now: () => new Date() });
      if (m.t === "signals.apply") log(`CLI 신호 ${m.on ? "넣기" : "빼기"} ${m.agent} — ${r.ok ? "됨" : r.error}`);
      send(r);
    },
    onWorktreeRemove: (cmdId, workspace) => {
      log(`worktree 치우기 ${workspace}`);
      herdr.removeWorktree(workspace).then(
        () => send({ t: "prompt.result", cmdId, ok: true }),
        (e: unknown) => send({ t: "prompt.result", cmdId, ok: false, error: errText(e) }),
      );
    },
    onSessionExit: (cmdId, pane, sessionId) => {
      log(`세션 닫기(/exit) ${pane}`);
      const release = gate.hold(pane);
      gate
        .check(pane, sessionId)
        // Claude 가 이미 없는 칸이면 closer 가 그렇다고 답한다. 다른 세션이거나 확인하지 못했으면 여기서 멈춘다
        .catch((e: unknown) => {
          if (!(e instanceof PaneRefused) || e.why !== "none") throw e;
        })
        .then(() => closer.exit(pane))
        .finally(release)
        .then(
        (r) => {
          log(`세션 닫음 ${pane}${r.tabClosed ? " — 탭도 닫음" : ""}${r.note ? ` — ${r.note}` : ""}`);
          send({ t: "session.exit.result", cmdId, ok: true, tabClosed: r.tabClosed, ...(r.note ? { note: r.note } : {}) });
          // 끝난 pane 이 목록에 바로 반영되게
          void sendSnapshot();
        },
        (e: unknown) => {
          log(`세션 닫기 안 함 ${pane}: ${errText(e)}`);
          send({ t: "session.exit.result", cmdId, ok: false, error: e instanceof ExitError || e instanceof PaneRefused ? e.message : tr("relay.exitFailed", { error: errText(e) }) });
        },
      );
    },
    onSession: (m) => {
      if (m.t === "session.folders") {
        send({ t: "session.folders.result", cmdId: m.cmdId, folders: starter.folders(m.recent) });
        return;
      }
      log(`새 세션 ${m.cwd}${m.worktree ? ` worktree ${m.worktree.branch}` : ""}${m.name ? ` 이름 ${m.name}` : ""}${m.prompt ? " (첫 요청 있음)" : ""}`);
      void startReply(starter, m).then((r) => {
        send(r);
        if (r.ok) {
          log(`새 세션 띄움 ${r.pane}`);
          // 새 pane 이 목록에 바로 보이게
          void sendSnapshot();
        } else if (!r.trust) log(`새 세션 실패: ${r.error}`);
      });
    },
    // 신뢰 질문에 사용자가 카드로 고른 답(caps cc.trust): 화면을 다시 보고 수락 키 하나 / 키 없이 탭 닫기
    onTrust: (cmdId, trustId, accept) => {
      void trustReply(starter, { t: "session.trust", cmdId, trustId, accept }).then((r) => {
        send(r);
        if (r.outcome === "accepted") void sendSnapshot();
        if (!r.ok) log(`신뢰 답 ${accept ? "수락" : "거절"} 안 됨: ${r.outcome ?? r.error}`);
      });
    },
    onStatusDoc: (cmdId, cwd) => {
      readStatusDoc(cwd).then(
        (r) => {
          if (r.ok) send({ t: "status.doc.result", cmdId, ok: true, doc: r.doc });
          else if ("notFound" in r) send({ t: "status.doc.result", cmdId, ok: false, notFound: true });
          else {
            log(`상태 문서 읽기 거절 ${cwd}: ${r.error}`);
            send({ t: "status.doc.result", cmdId, ok: false, error: r.error });
          }
        },
        (e: unknown) => send({ t: "status.doc.result", cmdId, ok: false, error: tr("relay.statusDocFailed", { error: errText(e) }) }),
      );
    },
    onRefresh: (cmdId) => {
      log("새로고침 — herdr 상태 다시 보냄");
      sendSnapshot().then(
        () => send({ t: "prompt.result", cmdId, ok: true }),
        (e: unknown) => send({ t: "prompt.result", cmdId, ok: false, error: errText(e) }),
      );
    },
    // 화면 진행 상태: 1~2초마다 오므로 성공은 기록하지 않는다(원문 7절). 화면 원문은 보내지 않고 푼 값만
    onLive: (cmdId, pane, o) => {
      liveOf(pane, o).then(
        (r) => send(r.ok ? { t: "live.result", cmdId, ok: true, live: r.live } : { t: "live.result", cmdId, ok: false, error: r.error }),
        (e: unknown) => send({ t: "live.result", cmdId, ok: false, error: tr("relay.liveFailed", { error: errText(e) }) }),
      );
    },
    // 슬래시 명령·스킬 목록: 이름·설명·인자 안내만(본문은 보내지 않음). 기록에는 개수만
    onCommands: (cmdId, cwd) => {
      listCommands(cwd).then(
        (r) => {
          if (r.ok) send({ t: "commands.result", cmdId, ok: true, items: r.items });
          else {
            log(`명령 목록 읽기 거절: ${r.error}`);
            send({ t: "commands.result", cmdId, ok: false, error: r.error });
          }
        },
        (e: unknown) => send({ t: "commands.result", cmdId, ok: false, error: tr("relay.commandsFailed", { error: errText(e) }) }),
      );
    },
    // OTTO 도구 cc_list_files·cc_read_file 의 레포 읽기와 프로젝트 대표 이미지 찾기. 기록에는 종류·개수·길이만(성공한 읽기는 남기지 않음)
    onDocs: (m) => {
      void answerDocs(m, log).then(send);
    },
    // 세션 화면 파일 탭(O-24 — files.ts). 기록에는 종류·길이만
    onFiles: (m) => {
      void answerFiles(m, log).then(send);
    },
    // 세션 메모 파일(.momo/memos, 11-26). 기록에는 종류·길이만
    onMemo: (m) => {
      void answerMemo(m, log).then(send);
    },
    // 폴더 둘러보기·만들기(새 프로젝트 시트) — 만들 때만 기록
    onDirs: (m) => {
      void answerDirs(m, log).then(send);
    },
    // 다른 회사 에이전트(O-55): 기록에는 종류·칸만(화면·글은 남기지 않는다)
    onAgent: (m) => {
      const fail = (e: unknown) => (e instanceof AgentPaneError ? e.message : errText(e)).slice(0, 400);
      const done = (cmdId: string, p: Promise<unknown>) =>
        p.then(
          () => send({ t: "prompt.result", cmdId, ok: true }),
          (e: unknown) => send({ t: "prompt.result", cmdId, ok: false, error: fail(e) }),
        );
      switch (m.t) {
        case "agents.probe":
          void sendAgentsReport(m.cmdId);
          return;
        case "agent.screen":
          readAgentScreen(herdr, m.pane).then(
            (r) => send({ t: "agent.screen.result", cmdId: m.cmdId, ok: true, screen: r.screen, status: r.status }),
            (e: unknown) => send({ t: "agent.screen.result", cmdId: m.cmdId, ok: false, error: fail(e) }),
          );
          return;
        case "agent.keys":
          log(`에이전트 키 ${m.keys.join(" ")} ${m.pane}`);
          void done(m.cmdId, sendAgentKeys(herdr, m.pane, m.keys));
          return;
        case "agent.text":
          log(`에이전트에 글 보냄 ${m.pane} (${m.text.length}자)`);
          void done(m.cmdId, sendAgentText(herdr, m.pane, m.text));
          return;
        case "agent.close":
          log(`에이전트 칸 닫기 ${m.pane}`);
          void done(
            m.cmdId,
            closeAgentPane(herdr, m.pane).then(() => {
              agentPanes.delete(m.pane);
              queueAgentPanes();
            }),
          );
          return;
      }
    },
    // ACP 세션(O-58): 기록에는 종류·세션 앞 8자만(글은 남기지 않는다)
    onAcp: (m) => {
      // 앞 relay 의 에이전트에 붙는 중이면 다 붙고 나서
      const done = (cmdId: string, f: () => unknown) =>
        acp.settled.then(f).then(
          () => send({ t: "prompt.result", cmdId, ok: true }),
          (e: unknown) => send({ t: "prompt.result", cmdId, ok: false, error: acpFail(e) }),
        );
      switch (m.t) {
        case "acp.sync":
          acp.sync(m.sessionId, m.epoch, m.rev);
          return;
        case "acp.start":
          log(`ACP 새 세션 ${m.agent} ${m.cwd}${m.name ? ` 이름 ${m.name}` : ""}${m.prompt ? " (첫 요청 있음)" : ""}`);
          acp.start({ agent: m.agent, cwd: m.cwd, prompt: m.prompt, name: m.name }).then(
            (r) => send({ t: "acp.start.result", cmdId: m.cmdId, ok: true, sessionId: r.sessionId, ...(r.note ? { note: r.note } : {}) }),
            (e: unknown) => {
              log(`ACP 새 세션 실패: ${acpFail(e)}`);
              send({ t: "acp.start.result", cmdId: m.cmdId, ok: false, error: acpFail(e) });
            },
          );
          return;
        case "acp.prompt":
          log(`ACP 보냄 ${m.sessionId.slice(0, 8)} (${m.text.length}자${m.images.length ? `, 사진 ${m.images.length}` : ""})`);
          void done(m.cmdId, () => acp.prompt(m.sessionId, m.text, m.images));
          return;
        case "acp.cancel":
          log(`ACP 멈추기 ${m.sessionId.slice(0, 8)}`);
          void done(m.cmdId, () => acp.cancel(m.sessionId));
          return;
        case "acp.set":
          log(`ACP 바꾸기 ${m.sessionId.slice(0, 8)}${m.modelId ? ` 모델 ${m.modelId}` : ""}${m.modeId ? ` 모드 ${m.modeId}` : ""}${m.name ? " 이름" : ""}`);
          void done(m.cmdId, () => acp.set(m.sessionId, { modelId: m.modelId, modeId: m.modeId, name: m.name }));
          return;
        case "acp.perm.answer":
          log(`ACP 승인 답 ${m.reqId.slice(0, 12)} ${m.optionId ?? "cancelled"}`);
          void done(m.cmdId, () => acp.answer(m.reqId, m.optionId));
          return;
        case "acp.close":
          void done(m.cmdId, () => acp.close(m.sessionId));
          return;
      }
    },
    onTranscript: (cmdId, sessionId, opts) => {
      const file = transcripts.find(sessionId);
      if (!file) {
        send({ t: "transcript.result", cmdId, ok: false, error: tr("relay.transcriptMissing") });
        return;
      }
      readTranscript(file, opts).then(
        (page) => send({ t: "transcript.result", cmdId, ok: true, page }),
        (e: unknown) => send({ t: "transcript.result", cmdId, ok: false, error: errText(e) }),
      );
    },
  },
});

states.start();
if (useKeeper) keeper.start();
const stopHerdr = herdr.subscribe({
  onConnected: () => {
    log("터미널 소식 받기 시작");
    void sendSnapshot();
  },
  onDisconnected: (err) => log(`터미널 소식 끊김: ${err}`),
  onUpdate: (u) => {
    if (u.kind === "pane") {
      send({ t: "herdr", at: now(), pane: withName(u.pane) });
      herdrStatus(u.pane);
      watchName(u.pane);
    } else if (u.kind === "closed") {
      latest.delete(u.pane);
      send({ t: "herdr.closed", at: now(), pane: u.pane });
      if (agentPanes.delete(u.pane)) queueAgentPanes();
    } else if (u.kind === "agent") {
      agentPanes.set(u.pane.pane, u.pane);
      queueAgentPanes();
    } else if (u.kind === "plain") {
      if (agentPanes.delete(u.pane)) queueAgentPanes();
    } else {
      // 워크스페이스 이름이 바뀜(또는 생김·닫힘) → 목록과 이름을 새로 읽어 전체를 다시 보낸다(몰려 오면 한 번만)
      clearTimeout(workspaceTimer);
      workspaceTimer = setTimeout(() => void sendSnapshot(), 300);
    }
  },
});
// 놓친 변화(워크스페이스 이름 포함 — herdr.ts 머리 주석)가 있어도 1분 안에 맞춰지게
const snapTimer = setInterval(() => void sendSnapshot(), 60_000);

const port = await hooks.listen(cfg.hookPort);
const adopted = hooks.adopt();
if (adopted) log(`앞 relay 가 붙잡고 있던 권한 요청 ${adopted}개를 창에서 찾는 중`);
log(`시작 v${version} — 호스트 ${cfg.host}, hooks http://127.0.0.1:${port}/hooks, core ${cfg.coreUrl}, 버퍼 ${buffer.size}개`);
link.start();
usage.start();
setInterval(() => void sendInstall(), 6 * 3600_000).unref();
setInterval(() => void sendAgentsReport(), 6 * 3600_000).unref();
tokens.start();
remoteControl.start();
moveJobs?.start();

function shutdown(sig: string) {
  log(`${sig} — 종료`);
  clearInterval(snapTimer);
  clearTimeout(workspaceTimer);
  clearTimeout(agentPanesTimer);
  usage.stop();
  tokens.stop();
  remoteControl.stop();
  moveJobs?.stop();
  // 지킴이의 칸은 그대로 둔다 — 화면만 뗀다
  terms.stop();
  livePush.stop();
  keeper.stop();
  acp.stopAll();
  stopHerdr();
  states.stop();
  notices.stop();
  hooks.close();
  link.stop();
  setTimeout(() => process.exit(0), 300).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
