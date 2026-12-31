// 세션 옮기기(O-120, docs/ref/own-terminal.md §7): herdr 칸의 Claude 세션 하나를 지킴이 칸으로.
// 지키는 것 하나: 같은 대화를 두 프로세스가 함께 여는 순간이 없다. 둘이 같은 기록 파일에 쓰면 대화가 갈라진다.
//   그래서 여는 일 앞에는 늘 「먼저 것이 끝났다」를 pid 와 시작 시각으로 확인한다. 확인하지 못하면 열지 않고, 이어 열 명령을 남긴다(stuck).
// 차례(걸음마다 current.json 에 적는다 — relay 가 죽었다 켜지면 그 걸음부터 잇는다):
//   ready   다 적어 둠. 아직 아무것도 치지 않음
//   exiting /exit 를 넣고 Enter 를 누르려 함. 창이 뜨면(「Background work is running」) Esc 로 취소하고 물러난다
//   gone    옛 프로세스가 끝난 것을 확인함
//   opening 지킴이에 새 칸을 만듦(key 가 있어 두 번 만들어지지 않는다)
//   opened  새 칸이 있음. 세션 ID·모드·모델·effort·hook 의 칸 이름을 확인하는 중
//   checked 다 맞음. 이제 core 에 새 칸을 알리고 옛 칸을 닫는다
//   done    결과만 남음(할 일 쪽이 거두어 갈 때까지)
//   undo    확인하지 못함. 새 칸을 끝내고, 끝난 것을 확인하고, 옛 칸에서 다시 연다
// 그동안 core 에는 그 세션을 「옛 칸에서 쉬는 중」으로 보인다(screen·hides). 끝남·다시 뜸 소식이 가면 세션이 끝난 것이 되고, 안 읽은 「끝냄」 표시가 사라진다.
import { readFileSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { inputEmpty, isTrustScreen, modeOfScreen, parseLive, type HerdrPane, type HookEvent, type LiveSession, type LiveShell, type PermissionMode, type RelayToCore, type SettableMode } from "@otto/shared";
import { isKeeperPane } from "@otto/shared/keeper";
import { claudeMissing, parseStartArgs, resumeArgs, settable, shellWord, shellWords, type ProcArgs, type StartArgs } from "./claude-args.ts";
import { parseExitDialog } from "./exit-dialog.ts";
import type { HerdrClient } from "./herdr.ts";
import type { KeeperTerminal } from "./keeper-terminal.ts";
import { leftNow, type LastStop, type LeftTask } from "./left-tasks.ts";
import { switchMode } from "./mode-switch.ts";
import { claudeAmong } from "./pane-claude.ts";
import { writePrivate } from "./private-file.ts";
import { dialogOpen, pickerOpen } from "./prompt.ts";
import type { ClaudeProcess, SessionStates } from "./session-states.ts";
import type { SessionWork } from "./session-work.ts";
import { t as tr } from "./i18n.ts";

/** 옮기지 않는 까닭. wait: 기다리면 풀릴 수 있다(--when-idle 이 다시 본다) */
export interface Why {
  text: string;
  wait: boolean;
}

export interface MoveRecord {
  sessionId: string;
  pid: number;
  procStart?: string | undefined;
  startedAt?: number | undefined;
  cwd: string;
  args: StartArgs;
  mode: PermissionMode;
  model: string;
  effort: string | null;
  name: string | null;
  /** 대화 기록에 이름이 없어 --name 으로 붙여야 함 */
  giveName: boolean;
  workspace: string | null;
  title: string;
  remote: boolean;
  envNames: string[];
  old: { pane: string; tabId: string | null; workspaceId: string | null };
  /** 옮기는 동안 core 에 보일 모습 */
  shown: { pane: HerdrPane; live: LiveSession };
}

/** notes: 막지는 않지만 옮기기 전에 알아 둘 것 */
export type Inspection = { ok: true; record: MoveRecord; line: string; notes: string[] } | { ok: false; why: Why[]; pane: string | null; name: string | null; line: string | null; notes: string[] };

/** 남은 일의 종류를 사람 말로: 「모니터 2, MCP 작업 1」. 모르는 종류는 Claude Code 가 부른 이름 그대로 */
function kindList(tasks: readonly LeftTask[]): string {
  const n = new Map<string, number>();
  for (const t of tasks) n.set(t.type, (n.get(t.type) ?? 0) + 1);
  const known: Record<string, string> = { shell: tr("relay.taskShell"), monitor: tr("relay.taskMonitor"), subagent: tr("relay.taskSubagent"), workflow: tr("relay.taskWorkflow"), teammate: tr("relay.taskTeammate"), "MCP task": tr("relay.taskMcp"), "cloud session": tr("relay.taskCloud") };
  return [...n].map(([k, c]) => `${(Object.hasOwn(known, k) && known[k]) || tr("relay.taskOther", { type: k })} ${c}`).join(", ");
}

type Step = "ready" | "exiting" | "gone" | "opening" | "opened" | "checked" | "undo" | "done";
interface Journal {
  v: 1;
  id: string;
  step: Step;
  record: MoveRecord;
  line: string;
  startedAt: number;
  openedAt: number | null;
  pane: string | null;
  pid: number | null;
  hook: boolean;
  why: string | null;
  resumed: boolean;
  result?: MoveResult;
}

export interface MoveResult {
  /** moved 옮김 · kept 아무것도 바뀌지 않음(옛 칸에서 그대로) · back 되돌림(옛 칸에서 다시 엶) · stuck 닫힌 채로 남음 — command 로 직접 연다 */
  outcome: "moved" | "kept" | "back" | "stuck";
  why?: string;
  /** relay 가 다시 켜졌거나 그 사이 입력칸이 바뀌어 그만둠 — 다시 해도 된다 */
  retry?: boolean;
  pane: string | null;
  oldPid: number;
  newPid: number | null;
  notes: string[];
  command?: string;
}

export interface MoveTiming {
  pollMs: number;
  /** /exit 뒤 옛 프로세스가 끝나기까지 */
  exitMs: number;
  /** 새 칸에서 다 확인되기까지 */
  upMs: number;
  /** 새 칸을 끝낸 뒤 그 프로세스가 사라지기까지 */
  killMs: number;
  /** 지킴이가 답하지 않을 때 기다리는 시간 */
  keeperMs: number;
  /** 셸만 이만큼 보이면 안 뜬 것 */
  bareMs: number;
  /** claude 실행 파일이 없을 때 기다리는 시간 */
  installMs: number;
}
const TIMING: MoveTiming = { pollMs: 250, exitMs: 30_000, upMs: 90_000, killMs: 15_000, keeperMs: 60_000, bareMs: 15_000, installMs: 60_000 };

export interface MoveDeps {
  herdr: Pick<HerdrClient, "list" | "paneInfo" | "paneProcesses" | "readVisible" | "readVisibleAnsi" | "sendText" | "sendKeys" | "tabPaneCount" | "workspaceTabCount" | "closeTab" | "closePane">;
  keeper: Pick<KeeperTerminal, "available" | "claudeCommand" | "openConversation" | "paneOfKey" | "has" | "paneProcesses" | "readVisible" | "readVisibleAnsi" | "sendText" | "sendKeys" | "closePane" | "sessionOf" | "list" | "setMode">;
  states: Pick<SessionStates, "processes" | "process" | "get" | "scan">;
  alive: (pid: number, id: { procStart?: string | undefined; startedAt?: number | undefined }) => boolean;
  block: (pane: string) => () => void;
  /** 답을 기다리는 권한 요청·질문(붙잡은 hook) */
  held: (sessionId: string) => boolean;
  /** 마지막 Stop hook 이 알린, 뒤에 남은 일(left-tasks.ts) */
  lastStop: (sessionId: string) => LastStop | null;
  transcript: (sessionId: string) => string | null;
  nameOf: (file: string) => Promise<string | undefined>;
  shells: (file: string) => Promise<LiveShell[]>;
  work: (file: string, since: number) => Promise<SessionWork>;
  procArgs: (pid: number) => Promise<ProcArgs | null>;
  /** Claude Code 가 묻지 않고 여는 폴더인가(new-session.ts isTrusted) */
  trusted: (dir: string) => boolean;
  /** claude 실행 파일이 지금 있나. 전역 설치가 판을 바꾸는 몇 초 동안 없어진다(2026-12-31 실측: 1분에 세 번) */
  installed: () => boolean;
  /** 상태 파일의 이름(readSession) */
  session: (pid: number) => SessionInfo | null;
  statusFile: (sessionId: string) => string;
  /** core 에 보낸다 */
  send: (m: RelayToCore) => void;
  /** 가리던 것을 풀었다: 상태와 목록을 새로 보낸다 */
  shown: () => void;
  dir: string;
  log: (m: string) => void;
  now?: () => number;
  timing?: Partial<MoveTiming>;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** 상태줄 파일의 모델·effort. 없으면 null */
export function statusModel(file: string): { model: string | null; effort: string | null; mtime: number } | null {
  try {
    const mtime = statSync(file).mtimeMs;
    const d = JSON.parse(readFileSync(file, "utf8")) as { model?: { id?: unknown }; effort?: { level?: unknown } };
    return { model: typeof d.model?.id === "string" ? d.model.id : null, effort: typeof d.effort?.level === "string" ? d.effort.level : null, mtime };
  } catch {
    return null;
  }
}

export interface SessionInfo {
  name: string | null;
  /** 사람이 붙인 이름인가. 저절로 붙은 것(auto)은 --name 으로 주지 않는다 — 주면 사람이 붙인 것이 되어 더 바뀌지 않는다(실측 2.1.358) */
  given: boolean;
  /** Remote Control 이 켜져 있나 */
  on: boolean;
}
/** ~/.claude/sessions/<pid>.json 에서 */
export function readSession(dir: string, pid: number): SessionInfo | null {
  try {
    const d = JSON.parse(readFileSync(path.join(dir, `${pid}.json`), "utf8")) as Record<string, unknown>;
    const name = typeof d.name === "string" && d.name ? d.name : null;
    return { name, given: name !== null && d.nameSource === "user", on: typeof d.bridgeSessionId === "string" && d.bridgeSessionId !== "" };
  } catch {
    return null;
  }
}

/** 입력 상자의 글(없으면 null) */
export function inputText(screen: string): string | null {
  const lines = screen.split("\n");
  const rules = lines.flatMap((l, i) => (/─{10,}/.test(l) ? [i] : []));
  if (rules.length < 2) return null;
  const box = lines.slice(rules.at(-2)! + 1, rules.at(-1));
  if (!box.length || !/^\s*❯/.test(box[0]!)) return null;
  return box.join("\n").replace(/^\s*❯/, "").replaceAll(" ", " ").trim();
}

/** 이어 열 때 「긴 대화를 요약해서 열까요」 창. 통째로 여는 줄과 커서 */
export function parseResumeChoice(screen: string): { cursor: number; full: number } | null {
  const rows = screen.split("\n").flatMap((l) => {
    const m = /^\s*(❯)?\s*(?:\d+\.\s+)?(Resume from summary\b.*|Resume full session as-is\b.*|Don['’]t ask me again\b.*)$/.exec(l);
    return m ? [{ cursor: !!m[1], text: m[2]! }] : [];
  });
  const full = rows.findIndex((r) => r.text.startsWith("Resume full"));
  const cursor = rows.findIndex((r) => r.cursor);
  return full >= 0 && cursor >= 0 ? { cursor, full } : null;
}

/** 대화 기록 폴더 이름(Claude Code 가 cwd 로 만든다) */
const slug = (cwd: string) => cwd.replace(/[^a-zA-Z0-9]/g, "-");

export class SessionMover {
  private readonly d: MoveDeps;
  private readonly t: MoveTiming;
  private readonly now: () => number;
  private readonly file: string;
  private cur: Journal | null;
  private busy = false;

  constructor(d: MoveDeps) {
    this.d = d;
    this.t = { ...TIMING, ...d.timing };
    this.now = d.now ?? Date.now;
    this.file = path.join(d.dir, "current.json");
    // 다시 켜지자마자 가린다: 첫 목록에서 그 세션이 빠지면 core 가 끝난 것으로 안다
    this.cur = this.load();
    if (this.cur?.step === "done") {
      this.finished = { id: this.cur.id, result: this.cur.result! };
      this.cur = null;
    }
  }

  /** 끝났지만 아직 거두어 가지 않은 결과 */
  finished: { id: string; result: MoveResult } | null = null;

  /** 결과를 할 일 쪽에 적었다 */
  clear(): void {
    this.finished = null;
    rmSync(this.file, { force: true });
  }

  private load(): Journal | null {
    try {
      const j = JSON.parse(readFileSync(this.file, "utf8")) as Journal;
      return j.v === 1 && typeof j.record?.sessionId === "string" ? { ...j, resumed: true } : null;
    } catch {
      return null;
    }
  }

  private step(step: Step, more: Partial<Journal> = {}): void {
    this.cur = { ...this.cur!, ...more, step };
    writePrivate(this.file, this.cur);
    this.d.log(`세션 옮기기 ${this.cur.record.sessionId.slice(0, 8)} — ${step}${this.cur.pane ? ` ${this.cur.pane}` : ""}`);
  }

  // ── core 에 보일 것 ──

  /** 옮기는 중인 세션인가 */
  hides(sessionId: string | null | undefined): boolean {
    return !!sessionId && this.cur?.record.sessionId === sessionId;
  }

  /** core 로 가는 말을 거른다: 옮기는 세션은 옛 칸에서 쉬는 모습 그대로 */
  screen(m: RelayToCore): RelayToCore | null {
    const r = this.cur?.record;
    if (!r) return m;
    if (m.t === "sessions.live") return { ...m, sessions: [...m.sessions.filter((s) => s.sessionId !== r.sessionId), r.shown.live] };
    if (m.t === "snapshot") return m.available ? { ...m, panes: [...m.panes.filter((p) => p.sessionId !== r.sessionId && p.pane !== r.old.pane), r.shown.pane] } : m;
    if (m.t === "herdr") return m.pane.sessionId === r.sessionId || m.pane.pane === r.old.pane ? null : m;
    if (m.t === "herdr.closed") return m.pane === r.old.pane ? null : m;
    return m;
  }

  /** hook 하나를 core 로 넘겨도 되나. 끝남·이어 엶은 옮기기가 만든 것이라 넘기지 않는다 */
  hook(ev: HookEvent): boolean {
    const j = this.cur;
    if (!j || ev.sessionId !== j.record.sessionId) return true;
    if (ev.hook === "SessionStart") {
      if (ev.pane && ev.pane === (j.pane ?? this.d.keeper.paneOfKey(j.id))) j.hook = true;
      return false;
    }
    return ev.hook !== "SessionEnd";
  }

  // ── 옮길 수 있나 ──

  private opens(sessionId: string): ClaudeProcess[] {
    this.d.states.scan();
    return this.d.states.processes().filter((p) => p.sessionId === sessionId);
  }

  /** herdr 칸에서 도는 Claude 세션들 */
  async candidates(): Promise<string[]> {
    const out: string[] = [];
    for (const p of await this.d.herdr.list()) {
      const c = claudeAmong((await this.d.herdr.paneProcesses(p.pane).catch(() => ({ foreground: [] as number[] }))).foreground, this.d.states);
      const id = c?.sessionId ?? p.sessionId;
      if (id && !out.includes(id)) out.push(id);
    }
    return out;
  }

  /** 아무것도 바꾸지 않고 살핀다 */
  async inspect(sessionId: string): Promise<Inspection> {
    const why: Why[] = [];
    const notes: string[] = [];
    const no = (text: string, wait = false) => void why.push({ text, wait });
    const fail = (pane: string | null = null, name: string | null = null, line: string | null = null): Inspection => ({ ok: false, why, pane, name, line, notes });
    if (this.busy && this.hides(sessionId)) return no(tr("relay.moveBusy"), true), fail();
    const open = this.opens(sessionId);
    if (!open.length) return no(tr("relay.moveNotRunning")), fail();
    if (open.length > 1) return no(tr("relay.moveOpenTwice")), fail();
    const p = open[0]!;
    const s = this.d.session(p.pid);
    const name = s?.name ?? null;
    if (!p.terminal) return no(tr("relay.moveNotTerminal")), fail(null, name);
    if (!this.d.keeper.available) no(tr("relay.keeperDown"), true);
    if (!this.d.installed()) no(tr("relay.moveNoClaude"), true);

    // 칸: herdr 가 말하는 세션이 아니라 앞 프로세스의 pid 로 찾는다
    let pane: HerdrPane | null = null;
    let shell: number | null = null;
    const all = await this.d.herdr.list();
    for (const c of [...all].sort((a, b) => Number(b.sessionId === sessionId) - Number(a.sessionId === sessionId))) {
      const pr = await this.d.herdr.paneProcesses(c.pane).catch(() => null);
      if (!pr?.foreground.includes(p.pid)) continue;
      pane = c;
      shell = pr.shellPid;
      break;
    }
    if (!pane) {
      const mine = (await this.d.keeper.list().catch(() => [])).find((x) => x.sessionId === sessionId);
      return no(mine ? tr("relay.moveAlready", { pane: mine.pane }) : tr("relay.moveNoPane")), fail(mine?.pane ?? null, name);
    }
    if (shell === null || shell === p.pid) no(tr("relay.moveNoShell"));

    const live = this.d.states.get(sessionId);
    if (live?.status !== "idle") no(live ? tr(`relay.moveState_${live.status as "busy" | "waiting" | "shell"}`) : tr("relay.moveNoState"), !!live);
    if (this.d.held(sessionId)) no(tr("relay.moveHeld"), true);
    const text = await this.d.herdr.readVisible(pane.pane).catch(() => "");
    const ansi = await this.d.herdr.readVisibleAnsi(pane.pane).catch(() => "");
    if (dialogOpen(text) || pickerOpen(text) || parseExitDialog(text)) no(tr("relay.moveDialog"), true);
    else if (!inputEmpty(ansi)) no(tr("relay.moveInput"), true);
    const seen = parseLive(ansi);
    const mode = modeOfScreen(text);
    if (!mode) no(tr("relay.moveNoMode"), true);

    const transcript = this.d.transcript(sessionId);
    let title: string | undefined;
    if (!transcript) no(tr("relay.moveNoTranscript"));
    else {
      // 이어 열기는 그 폴더의 기록에서 찾는다. 세션이 폴더를 옮겨 다녔으면 어디서 열지 알 수 없다
      if (path.basename(path.dirname(transcript)).slice(0, 200) !== slug(p.cwd ?? "").slice(0, 200)) no(tr("relay.moveCwd"));
      title = await this.d.nameOf(transcript).catch(() => undefined);
      const since = p.startedAt ?? 0;
      const [work, shells] = await Promise.all([this.d.work(transcript, since), this.d.shells(transcript)]);
      const bg = seen.bgCount ?? { shells: 0, monitors: 0 };
      const running = Math.max(bg.shells + bg.monitors, shells.filter((x) => x.background && Date.parse(x.startedAt) >= since).length);
      if (running && live?.status !== "shell") no(tr("relay.moveShells", { n: running }), true);
      const agents = Math.max(work.agents, seen.waitingAgents ?? 0);
      if (agents) no(tr("relay.moveAgents", { n: agents }), true);
      const left = leftNow(this.d.lastStop(sessionId), work, since);
      // 위에서 이미 말한 종류는 되풀이하지 않는다
      const told = (type: string) => (type === "shell" || type === "monitor" ? running > 0 || live?.status === "shell" : (type === "subagent" || type === "workflow") && agents > 0);
      const more = left.running.filter((t) => !told(t.type));
      if (left.unknown) no(tr("relay.moveBackgroundUnknown"), true);
      else if (more.length) no(tr("relay.moveBackground", { kinds: kindList(more) }), true);
      if (left.watches) notes.push(tr("relay.moveWatches", { n: left.watches }));
      if (work.jobs) no(tr("relay.moveJobs", { n: work.jobs }), true);
    }

    const status = statusModel(this.d.statusFile(sessionId));
    if (!status?.model) no(tr("relay.moveNoModel"));
    // 계획 모드의 상태 줄에는 정한 모델이 아니라 답하는 모델이 나온다(haiku → sonnet, opusplan → opus. 실측 2.1.358)
    if (mode === "plan") no(tr("relay.movePlanModel"), true);
    const proc = await this.d.procArgs(p.pid);
    const args = proc ? parseStartArgs(proc.argv) : null;
    if (!args) no(tr("relay.moveNoArgs"));
    else if ("unknown" in args) no(tr("relay.moveUnknownArg", { arg: args.unknown }));
    // 신뢰를 다시 묻는 폴더면 새 칸에서도 옛 칸에서도 그 창에서 멈춘다. OTTO 는 그 물음에 답하지 않는다
    else if (p.cwd && [p.cwd, ...args.dirs.map((d) => path.resolve(p.cwd!, d))].some((d) => !this.d.trusted(d))) no(tr("relay.moveTrustAgain"));
    if (!args || "unknown" in args || !mode || !status?.model || !live || !p.cwd) return fail(pane.pane, name);

    const giveName = !!s?.given && name !== title;
    const record: MoveRecord = {
      sessionId,
      pid: p.pid,
      procStart: p.procStart,
      startedAt: p.startedAt,
      cwd: p.cwd,
      args,
      mode,
      model: status.model,
      effort: status.effort,
      name,
      giveName,
      workspace: pane.workspace ?? null,
      title: pane.title,
      remote: s?.on ?? false,
      envNames: proc!.envNames,
      old: { pane: pane.pane, tabId: pane.tabId, workspaceId: (await this.d.herdr.paneInfo(pane.pane).catch(() => null))?.workspaceId ?? null },
      shown: { pane: { ...pane, sessionId, ...(title ? { name: title } : {}) }, live },
    };
    const line = shellWords(resumeArgs(args, { sessionId, mode, model: record.model, effort: record.effort, name: giveName ? name : null, remote: record.remote }));
    if (!line || shellWord(p.cwd) === null) no(tr("relay.moveControlChar"));
    else if (line.length > 4000) no(tr("relay.moveLongArgs"));
    return why.length || !line ? fail(pane.pane, name, line) : { ok: true, record, line, notes };
  }

  // ── 옮기기 ──

  /** 끊긴 채 남은 옮기기의 id(없으면 null) */
  get leftover(): string | null {
    return !this.busy && this.cur ? this.cur.id : null;
  }

  async move(id: string, i: Extract<Inspection, { ok: true }>): Promise<MoveResult> {
    if (this.cur || this.busy || this.finished) throw new Error(tr("relay.moveBusy"));
    this.busy = true;
    this.cur = { v: 1, id, step: "ready", record: i.record, line: i.line, startedAt: this.now(), openedAt: null, pane: null, pid: null, hook: false, why: null, resumed: false };
    return this.guarded();
  }

  /** relay 가 다시 켜졌을 때 남은 걸음부터 */
  async resume(): Promise<MoveResult> {
    if (!this.cur || this.busy) throw new Error(tr("relay.moveBusy"));
    this.busy = true;
    this.d.log(`세션 옮기기 이어서 ${this.cur.record.sessionId.slice(0, 8)} — ${this.cur.step}`);
    return this.guarded();
  }

  private async guarded(): Promise<MoveResult> {
    const j = this.cur!;
    const free = [this.d.block(j.record.old.pane)];
    let out: MoveResult | null = null;
    try {
      writePrivate(this.file, j);
      return (out = await this.run(free));
    } catch (e) {
      // 생각하지 못한 오류: 대화가 어디에 열려 있는지로 말한다
      const c = this.cur ?? j;
      const open = this.opens(j.record.sessionId)[0];
      return (out = this.result(open ? (open.pid === j.record.pid ? "kept" : "stuck") : "stuck", errText(e), { pane: open ? (open.pid === j.record.pid ? j.record.old.pane : c.pane) : null, newPid: open && open.pid !== j.record.pid ? open.pid : null }, j));
    } finally {
      for (const f of free) f();
      this.lift();
      writePrivate(this.file, { ...j, step: "done", result: out! });
      this.finished = { id: j.id, result: out! };
      this.busy = false;
    }
  }

  private lift(): void {
    if (!this.cur) return;
    this.cur = null;
    this.d.shown();
  }

  private command(r: MoveRecord, line: string): string {
    return `cd ${shellWord(r.cwd) ?? "."} && claude ${line}`;
  }

  private result(outcome: MoveResult["outcome"], why: string | null, o: Partial<MoveResult> = {}, j: Journal = this.cur!): MoveResult {
    const r: MoveResult = { outcome, ...(why ? { why } : {}), pane: null, oldPid: j.record.pid, newPid: null, notes: [], ...(outcome === "stuck" ? { command: this.command(j.record, j.line) } : {}), ...o };
    this.d.log(`세션 옮기기 ${j.record.sessionId.slice(0, 8)} 끝 — ${outcome}${r.pane ? ` ${r.pane}` : ""}${why ? `: ${why}` : ""}`);
    return r;
  }

  private async run(free: (() => void)[]): Promise<MoveResult> {
    const r = this.cur!.record;
    if (this.cur!.resumed && this.cur!.openedAt !== null) {
      // 막 켜져 지킴이의 목록을 아직 못 받았다: 새 칸이 없는 것으로 보면 멀쩡한 것을 되돌린다
      await this.until(async () => this.d.keeper.available, this.t.keeperMs);
      await sleep(Math.min(1_000, this.t.pollMs * 4));
    }
    if (this.cur!.step === "ready" || this.cur!.step === "exiting") {
      const kept = await this.leave();
      if (kept) return kept;
      this.step("gone");
    }
    if (this.cur!.step === "gone" || this.cur!.step === "opening") {
      const why = await this.open();
      if (why) this.step("undo", { why });
    }
    if (this.cur!.pane) free.push(this.d.block(this.cur!.pane));
    if (this.cur!.step === "opened") {
      const why = await this.verify();
      if (why) this.step("undo", { why });
      else this.step("checked");
    }
    if (this.cur!.step === "undo") return this.undo();

    const j = this.cur!;
    const pane = j.pane!;
    this.d.keeper.setMode(r.sessionId, r.mode);
    // 새 칸을 먼저 알리고 옛 칸을 닫는다: 거꾸로면 core 가 닫힌 칸의 세션을 끝낸다
    const done = this.result("moved", null, { pane, newPid: j.pid });
    this.lift();
    this.d.send({ t: "herdr", at: new Date(this.now()).toISOString(), pane: { ...r.shown.pane, pane, tabId: pane, status: "idle" } });
    done.notes.push(...(await this.notes(r, j.pid)));
    const kept = await this.closeOld(r);
    if (kept) done.notes.push(kept);
    return done;
  }

  // ── 나오기 ──

  private aliveOld(): boolean {
    const r = this.cur!.record;
    return this.d.alive(r.pid, { procStart: r.procStart, startedAt: r.startedAt });
  }

  /** /exit 로 옛 Claude 를 끝낸다. 끝나지 않았으면 그대로 둔 결과 */
  private async leave(): Promise<MoveResult | null> {
    const r = this.cur!.record;
    const pane = r.old.pane;
    const keep = async (why: string, retry = false): Promise<MoveResult | null> => {
      await this.untype(pane);
      // 물러나는 사이에 끝났으면 이어서 옮긴다(닫힌 채로 두지 않는다)
      if (!this.aliveOld()) return null;
      return this.result("kept", why, { pane, ...(retry ? { retry } : {}) });
    };
    if (!this.aliveOld()) return null;
    if (this.cur!.resumed) {
      // Enter 를 눌렀는지 알 수 없다: 잠깐 기다려 보고 그대로면 처음부터 다시
      if (this.cur!.step === "exiting" && (await this.waitExit(Math.min(this.t.exitMs, 10_000))) === null) return null;
      return keep(tr("relay.moveRestarted"), true);
    }
    // 글자만 먼저 넣고, 입력칸이 정확히 그 글자일 때만 Enter: 그 사이 사람이 쓰기 시작한 글과 섞여 보내지지 않게
    await this.d.herdr.sendText(pane, "/exit");
    const typed = await this.until(async () => inputText(await this.d.herdr.readVisible(pane)) === "/exit", 5_000);
    this.d.states.scan();
    if (!typed || this.d.states.get(r.sessionId)?.status !== "idle" || this.d.held(r.sessionId)) return keep(tr("relay.moveTyped"), true);
    this.step("exiting");
    await this.d.herdr.sendKeys(pane, ["enter"]);
    const why = await this.waitExit(this.t.exitMs);
    return why === null ? null : keep(why);
  }

  /** 옛 프로세스가 끝나면 null, 아니면 까닭 */
  private async waitExit(ms: number): Promise<string | null> {
    const { pane } = this.cur!.record.old;
    const until = this.now() + ms;
    for (;;) {
      if (!this.aliveOld()) return null;
      const d = parseExitDialog(await this.d.herdr.readVisible(pane).catch(() => ""));
      if (d) {
        await this.d.herdr.sendKeys(pane, ["esc"]);
        await this.until(async () => !parseExitDialog(await this.d.herdr.readVisible(pane)), 5_000);
        return tr("relay.moveExitDialog");
      }
      if (this.now() >= until) return tr("relay.moveStillUp");
      await sleep(this.t.pollMs);
    }
  }

  /** 넣어 둔 /exit 를 지운다. 사람이 이어 쓴 글이 있으면 건드리지 않는다 */
  private async untype(pane: string): Promise<void> {
    try {
      if (inputText(await this.d.herdr.readVisible(pane)) === "/exit") await this.d.herdr.sendKeys(pane, Array<string>(5).fill("backspace"));
    } catch {
      // 못 읽으면 그대로 둔다
    }
  }

  private async until(f: () => Promise<boolean>, ms: number): Promise<boolean> {
    const end = this.now() + ms;
    for (;;) {
      if (await f().catch(() => false)) return true;
      if (this.now() >= end) return false;
      await sleep(this.t.pollMs);
    }
  }

  // ── 새 칸 ──

  /** 새 칸을 만든다. 못 만들었으면 까닭 */
  private async open(): Promise<string | null> {
    const j = this.cur!;
    const r = j.record;
    // 다시 켜진 뒤라면 이미 만들었을 수 있다
    if (j.step === "opening" && (await this.until(async () => this.d.keeper.paneOfKey(j.id) !== null, 3_000))) {
      this.step("opened", { pane: this.d.keeper.paneOfKey(j.id) });
      return null;
    }
    if (this.opens(r.sessionId).length) return tr("relay.moveOpenElsewhere");
    // 여기서 돌아서면 새 칸은 만들어진 적이 없다(openedAt 이 비어 있다)
    if (!(await this.until(async () => this.d.keeper.available, 10_000))) return tr("relay.keeperDown");
    // 판을 바꾸는 중이면 끝나기를 기다린다. 끝내 없으면 그대로 해 보고 되돌리기에 맡긴다
    await this.until(async () => this.d.installed(), this.t.installMs);
    this.step("opening", { openedAt: this.now() });
    try {
      const pane = await this.d.keeper.openConversation({
        cwd: r.cwd,
        line: j.line,
        label: r.name || r.title || path.basename(r.cwd),
        key: j.id,
        sessionId: r.sessionId,
        mode: r.mode,
        args: r.args.keep.length ? shellWords(r.args.keep) : null,
        workspace: r.workspace,
      });
      this.step("opened", { pane });
      return null;
    } catch (e) {
      return tr("relay.moveOpenFailed", { error: errText(e) });
    }
  }

  /** 새 칸의 세션이 옛것과 같은지. 같으면 null */
  private async verify(): Promise<string | null> {
    const j = this.cur!;
    const r = j.record;
    const pane = j.pane!;
    const until = this.now() + this.t.upMs;
    let bareSince: number | null = null;
    let triedMode = false;
    let upAt: number | null = null;
    let missing = "";
    for (;;) {
      if (!this.d.keeper.has(pane)) return tr("relay.moveNewGone");
      const screen = await this.d.keeper.readVisible(pane).catch(() => "");
      const pr = await this.d.keeper.paneProcesses(pane).catch(() => null);
      const c = pr ? claudeAmong(pr.foreground, this.d.states) : null;
      if (c && c.sessionId !== r.sessionId) return tr("relay.moveOtherSession");
      if (c) {
        if (this.cur!.pid !== c.pid) this.step("opened", { pid: c.pid });
        upAt ??= this.now();
        const status = statusModel(this.d.statusFile(r.sessionId));
        const fresh = !!status && status.mtime > (j.openedAt ?? 0);
        const mode = modeOfScreen(screen);
        if (mode && mode !== r.mode && !triedMode && settable(r.mode) && this.d.states.get(r.sessionId)?.status === "idle") {
          triedMode = true;
          await switchMode(this.d.keeper, pane, r.mode as SettableMode).catch(() => {});
          continue;
        }
        // relay 가 꺼진 사이에 온 hook 은 못 받는다 — 그때는 그 프로세스가 hook 에 실을 칸 이름을 직접 본다
        const hook = this.cur!.hook || (this.now() - upAt > 5_000 && (await this.d.procArgs(c.pid))?.pane === pane);
        missing = !mode ? tr("relay.moveNoMode") : mode !== r.mode ? tr("relay.moveModeDiffers", { want: r.mode, got: mode }) : !fresh ? tr("relay.moveNoStatusLine") : status!.model !== r.model ? tr("relay.moveModelDiffers", { want: r.model, got: status!.model ?? "-" }) : status!.effort !== r.effort ? tr("relay.moveEffortDiffers", { want: r.effort ?? "-", got: status!.effort ?? "-" }) : !hook ? tr("relay.moveNoHook") : this.d.states.get(r.sessionId)?.status !== "idle" ? tr("relay.moveNotIdle") : "";
        if (!missing) return null;
        // 모드는 우리가 되돌려 보았고, 더 기다린다고 바뀌지 않는다
        if (mode && mode !== r.mode && (triedMode || !settable(r.mode)) && this.now() - upAt > 5_000) return missing;
      } else {
        if (/No conversation found with session ID/.test(screen)) return tr("relay.moveNoConversation");
        if (claudeMissing(screen)) return tr("relay.startNoClaude");
        if (isTrustScreen(screen)) return tr("relay.moveTrust");
        const bare = !!pr && pr.foreground.length > 0 && pr.foreground.every((x) => x === pr.shellPid);
        bareSince = bare ? (bareSince ?? this.now()) : null;
        if (bareSince !== null && this.now() - bareSince > this.t.bareMs) return tr("relay.moveNewNotUp");
        missing = tr("relay.moveNewNotUp");
      }
      await this.chooseFull(this.d.keeper, pane, screen);
      if (this.now() >= until) return missing;
      await sleep(this.t.pollMs);
    }
  }

  /** 「요약해서 열까요」에는 통째로 연다고 답한다 — 옛 칸의 대화와 같은 것이어야 한다 */
  private async chooseFull(io: Pick<HerdrClient, "readVisible" | "sendKeys">, pane: string, screen: string): Promise<void> {
    let c = parseResumeChoice(screen);
    for (let n = 0; c && c.cursor !== c.full && n < 4; n++) {
      await io.sendKeys(pane, [c.cursor < c.full ? "down" : "up"]);
      await sleep(this.t.pollMs);
      c = parseResumeChoice(await io.readVisible(pane).catch(() => ""));
    }
    if (c && c.cursor === c.full) {
      await io.sendKeys(pane, ["enter"]);
      await sleep(this.t.pollMs * 2);
    }
  }

  // ── 되돌리기 ──

  private async undo(): Promise<MoveResult> {
    const j = this.cur!;
    const r = j.record;
    const why = j.why ?? "";
    // 1. 새 칸을 끝낸다. 지킴이가 답하지 않으면 끝났는지 알 수 없다 — 되살아나 두 번 열릴 수 있어 열지 않는다
    if (j.openedAt !== null && !(await this.until(async () => this.d.keeper.available, this.t.keeperMs))) return this.result("stuck", `${why} · ${tr("relay.keeperDown")}`);
    const pane = j.pane ?? this.d.keeper.paneOfKey(j.id);
    if (pane && this.d.keeper.has(pane)) {
      const closed = await this.until(async () => {
        await this.d.keeper.closePane(pane);
        return !this.d.keeper.has(pane);
      }, this.t.killMs);
      if (!closed) return this.result("stuck", `${why} · ${tr("relay.moveNewStays")}`, { pane });
    }
    // 2. 옛 칸에서 이미 다시 열었나(되돌리다 relay 가 꺼졌을 때)
    const inOld = async () => {
      const pr = await this.d.herdr.paneProcesses(r.old.pane).catch(() => null);
      this.d.states.scan();
      const c = pr ? claudeAmong(pr.foreground, this.d.states) : null;
      return { c: c?.sessionId === r.sessionId ? c : null, bare: !!pr && pr.shellPid !== null && pr.foreground.every((x) => x === pr.shellPid) };
    };
    let back = await inOld();
    if (!back.c) {
      // 3. 그 대화를 연 프로세스가 하나도 없을 때만 연다
      if (!(await this.until(async () => this.opens(r.sessionId).length === 0, this.t.killMs))) return this.result("stuck", `${why} · ${tr("relay.moveOpenElsewhere")}`);
      if (!(await this.until(async () => (back = await inOld()).bare || !!back.c, 10_000))) return this.result("stuck", `${why} · ${tr("relay.moveOldBusy")}`);
    }
    if (!back.c) {
      const open = async () => {
        await this.until(async () => this.d.installed(), this.t.installMs);
        await this.d.herdr.sendText(r.old.pane, `clear; ${this.command(r, j.line)}\n`);
      };
      await open();
      let screen = "";
      let tries = 0;
      const up = await this.until(async () => {
        back = await inOld();
        if (back.c) return true;
        screen = await this.d.herdr.readVisible(r.old.pane);
        // 하필 판을 바꾸는 중이었다: 셸만 남은 것을 보고 다시 친다
        if (claudeMissing(screen) && back.bare && tries < 5) {
          tries++;
          await sleep(this.t.bareMs / 5);
          await open();
          return false;
        }
        await this.chooseFull(this.d.herdr, r.old.pane, screen);
        return false;
      }, this.t.upMs);
      if (!up) return this.result("stuck", `${why} · ${claudeMissing(screen) ? tr("relay.startNoClaude") : tr("relay.moveOldNotUp")}`);
    }
    const notes: string[] = [];
    // 화면이 그려질 때까지. 모드는 되돌리되, 못 되돌려도 대화는 열려 있다
    let mode: PermissionMode | null = null;
    await this.until(async () => (mode = modeOfScreen(await this.d.herdr.readVisible(r.old.pane))) !== null, 20_000);
    if (mode !== r.mode) {
      const m = settable(r.mode) && mode ? await switchMode(this.d.herdr, r.old.pane, r.mode as SettableMode).catch(() => null) : null;
      if (!m?.ok) notes.push(tr("relay.moveModeDiffers", { want: r.mode, got: mode ?? "-" }));
    }
    return this.result("back", why, { pane: r.old.pane, newPid: back.c!.pid, notes });
  }

  // ── 마무리 ──

  private async notes(r: MoveRecord, pid: number | null): Promise<string[]> {
    const out: string[] = [];
    if (!pid) return out;
    const now = (await this.d.procArgs(pid))?.envNames ?? r.envNames;
    const lost = r.envNames.filter((n) => !now.includes(n));
    if (lost.length) out.push(tr("relay.moveEnvLost", { names: lost.join(", ") }));
    if (r.name && r.giveName && this.d.session(pid)?.name !== r.name) out.push(tr("relay.moveNameDiffers", { name: r.name }));
    if (r.remote && !(await this.until(async () => this.d.session(pid)?.on === true, 20_000))) out.push(tr("relay.moveRemoteOff"));
    return out;
  }

  /** 옛 칸을 닫는다. 남겼으면 까닭 */
  private async closeOld(r: MoveRecord): Promise<string | null> {
    const { pane, tabId, workspaceId } = r.old;
    if (isKeeperPane(pane)) return null;
    try {
      const bare = await this.until(async () => {
        const p = await this.d.herdr.paneProcesses(pane);
        return p.shellPid !== null && p.foreground.every((x) => x === p.shellPid);
      }, 5_000);
      if (!bare) return tr("relay.tabKept", { why: tr("relay.keepShellBusy") });
      if (!tabId || (await this.d.herdr.tabPaneCount(tabId)) !== 1) {
        await this.d.herdr.closePane(pane);
        return null;
      }
      // worktree 는 herdr 작업공간과 묶여 있다. 그 작업공간의 마지막 탭을 닫으면 작업 폴더를 치울 길이 없어진다
      if (r.cwd.includes("/.momo-worktrees/") && (!workspaceId || (await this.d.herdr.workspaceTabCount(workspaceId)) < 2)) return tr("relay.tabKept", { why: tr("relay.keepLastTab") });
      await this.d.herdr.closeTab(tabId);
      return null;
    } catch (e) {
      return tr("relay.tabKept", { why: tr("relay.keepTidyFailed", { error: errText(e) }) });
    }
  }
}
