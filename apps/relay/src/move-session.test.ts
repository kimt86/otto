import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { HerdrPane, LiveSession, RelayToCore } from "@otto/shared";
import { MoveJobs, readReport, jobFile, type MoveJob } from "./move-jobs.ts";
import type { LastStop, LeftTask } from "./left-tasks.ts";
import type { SessionWork } from "./session-work.ts";
import { inputText, parseResumeChoice, SessionMover, type MoveDeps, type MoveTiming } from "./move-session.ts";
import { writePrivate } from "./private-file.ts";
import type { ClaudeProcess } from "./session-states.ts";

const SID = "11111111-2222-3333-4444-555555555555";
const CWD = "/w/proj";
const OLD = "w1:p1";
const MODE = { auto: "⏵⏵ auto mode on", dontAsk: "⏵⏵ don't ask on", plan: "⏸ plan mode on", acceptEdits: "⏵⏵ accept edits on" };
type Mode = keyof typeof MODE;
const RULE = "─".repeat(40);
const box = (text: string, mode: Mode) => `앞 답\n${RULE}\n❯ ${text}\n${RULE}\n  ${MODE[mode]}`;
const DIALOG = "Background work is running\nThe following will stop when you exit:\n\nshell · sleep 900\n\n❯ 1. Exit and stop tasks\n  2. Move to background and exit\n  3. Stay\n\nEnter to confirm · Esc to cancel";

const TIMING: MoveTiming = { pollMs: 2, exitMs: 60, upMs: 250, killMs: 60, keeperMs: 60, bareMs: 40, installMs: 30 };

/** 칸 둘짜리 세상: herdr 칸의 셸과 지킴이 칸. 여는 순간마다 같은 대화를 연 것이 몇인지 센다 */
class World {
  dir = mkdtempSync(path.join(os.tmpdir(), "otto-move-"));
  procs = new Map<number, ClaudeProcess & { mode: Mode; model: string; effort: string; status: LiveSession["status"] }>();
  seq = 100;
  most = 0;
  /** 칸 → 앞에서 도는 Claude 의 pid(없으면 셸만) */
  at = new Map<string, number | null>([[OLD, null]]);
  input = new Map<string, string>();
  dialog = false;
  keeperPane: { pane: string; key: string } | null = null;
  keeperUp = true;
  sent: RelayToCore[] = [];
  done: string[] = [];
  lines: string[] = [];
  held = false;
  lastStop: LastStop | null = null;
  work: SessionWork = { agents: 0, jobs: 0, lastTurn: null, ended: new Set(), watched: 0 };
  // 고장
  noExit = false;
  exitDialog = false;
  newMode: Mode | null = null;
  newModel: string | null = null;
  noStart = false;
  noHook = false;
  noKill = false;
  installed = true;
  /** 옛 칸의 셸이 이만큼은 claude 를 찾지 못한다 */
  missing = 0;
  gone = false;
  mover!: SessionMover;

  constructor() {
    this.start(OLD, "auto", "claude-opus-5-6", "high");
    this.boot();
  }

  boot() {
    this.mover = new SessionMover(this.deps());
    return this.mover;
  }

  start(pane: string, mode: Mode, model: string, effort: string) {
    const pid = this.seq++;
    this.procs.set(pid, { pid, sessionId: SID, terminal: true, cwd: CWD, version: "2.1.358", startedAt: 1, mode, model, effort, status: "idle" });
    this.at.set(pane, pid);
    this.input.set(pane, "");
    this.most = Math.max(this.most, this.procs.size);
    writeFileSync(path.join(this.dir, "status.json"), JSON.stringify({ model: { id: model }, effort: { level: effort } }));
    if (!this.noHook) this.mover?.hook({ hook: "SessionStart", sessionId: SID, pane, cwd: CWD, source: "resume" });
    return pid;
  }
  stop(pane: string) {
    const pid = this.at.get(pane);
    if (pid) this.procs.delete(pid);
    this.at.set(pane, null);
  }
  text(pane: string): string {
    if (this.dialog) return DIALOG;
    const p = this.procs.get(this.at.get(pane) ?? -1);
    return p ? box(this.input.get(pane) ?? "", p.mode) : this.gone ? "zsh: command not found: claude\n$ " : "$ ";
  }
  fg = (pane: string) => ({ shellPid: 1, foreground: [this.at.get(pane) ?? 1] });
  type(pane: string, text: string) {
    if (this.at.get(pane)) return void this.input.set(pane, (this.input.get(pane) ?? "") + text);
    this.lines.push(text);
    if ((this.gone = this.missing-- > 0)) return;
    const m = /--permission-mode (\S+) --model (\S+)(?: --effort (\S+))?/.exec(text);
    if (m) this.start(pane, m[1] as Mode, m[2]!, m[3]!);
  }
  keys(pane: string, keys: string[]) {
    for (const k of keys) {
      if (this.dialog) {
        if (k === "esc") this.dialog = false;
      } else if (k === "backspace") this.input.set(pane, this.input.get(pane)!.slice(0, -1));
      else if (k === "enter" && this.input.get(pane) === "/exit" && !this.noExit) {
        if (this.exitDialog) {
          this.dialog = true;
          this.input.set(pane, "");
        } else this.stop(pane);
      }
    }
  }

  deps(): MoveDeps {
    const pane = (): HerdrPane => ({ pane: OLD, tabId: "w1:t1", sessionId: SID, status: "idle", cwd: CWD, title: "제목", workspace: "작업" });
    return {
      herdr: {
        list: async () => (this.at.get(OLD) ? [pane()] : []),
        paneInfo: async () => ({ agent: "claude", status: "idle", tabId: "w1:t1", workspaceId: "w1" }),
        paneProcesses: async (p) => this.fg(p),
        readVisible: async (p) => this.text(p),
        readVisibleAnsi: async (p) => this.text(p),
        sendText: async (p, t) => this.type(p, t),
        sendKeys: async (p, k) => this.keys(p, k),
        tabPaneCount: async () => 1,
        workspaceTabCount: async () => 1,
        closeTab: async (t) => void this.done.push(`tab ${t}`),
        closePane: async (p) => void this.done.push(`pane ${p}`),
      },
      keeper: {
        get available() {
          return w.keeperUp;
        },
        claudeCommand: "claude",
        openConversation: async (o) => {
          if (this.keeperPane?.key === o.key) return this.keeperPane.pane;
          this.keeperPane = { pane: "wkaaaaaaaaaa:p1", key: o.key };
          this.at.set(this.keeperPane.pane, null);
          this.lines.push(o.line);
          const m = /--permission-mode (\S+) --model (\S+) --effort (\S+)/.exec(o.line)!;
          if (!this.noStart) this.start(this.keeperPane.pane, this.newMode ?? (m[1] as Mode), this.newModel ?? m[2]!, m[3]!);
          return this.keeperPane.pane;
        },
        paneOfKey: (k) => (this.keeperPane?.key === k ? this.keeperPane.pane : null),
        has: (p) => this.keeperPane?.pane === p,
        paneProcesses: async (p) => this.fg(p),
        readVisible: async (p) => this.text(p),
        readVisibleAnsi: async (p) => this.text(p),
        sendText: async () => {},
        sendKeys: async (p, k) => this.keys(p, k),
        closePane: async (p) => {
          if (this.noKill) return;
          this.stop(p);
          this.keeperPane = null;
        },
        sessionOf: () => null,
        list: async () => [],
        setMode: () => {},
      },
      states: { processes: () => [...this.procs.values()], process: (pid) => this.procs.get(pid), get: () => { const p = [...this.procs.values()][0]; return p && { sessionId: SID, status: p.status, since: "2026-01-01T00:00:00.000Z" }; }, scan: () => {} },
      alive: (pid) => this.procs.has(pid),
      block: () => () => {},
      held: () => this.held,
      lastStop: () => this.lastStop,
      transcript: () => `/p/${CWD.replace(/[^a-z]/g, "-")}/${SID}.jsonl`,
      nameOf: async () => "이름",
      shells: async () => [],
      work: async () => this.work,
      procArgs: async (pid) => (this.procs.has(pid) ? { argv: ["claude", "--settings", "a b", "첫 요청"], pane: null, envNames: [] } : null),
      trusted: () => true,
      installed: () => this.installed,
      session: () => ({ name: "이름", given: true, on: false }),
      statusFile: () => path.join(this.dir, "status.json"),
      send: (m) => void this.sent.push(m),
      shown: () => {},
      dir: path.join(this.dir, "move"),
      log: () => {},
      timing: TIMING,
    };
  }

  async move() {
    const i = await this.mover.inspect(SID);
    if (!i.ok) throw new Error(i.why.map((x) => x.text).join());
    return this.mover.move("job:0", i);
  }
  /** 대화를 연 것이 하나뿐이고 그것이 이 칸에 있다 */
  only(pane: string) {
    expect(this.most).toBe(1);
    expect(this.procs.size).toBe(1);
    expect(this.at.get(pane)).toBe([...this.procs.keys()][0]);
  }
}

let w: World;
beforeEach(() => {
  w = new World();
});
afterEach(() => rmSync(w.dir, { recursive: true, force: true }));
const step = () => (JSON.parse(readFileSync(path.join(w.dir, "move", "current.json"), "utf8")) as { step: string }).step;

describe("옮길 수 있나", () => {
  const why = async () => {
    const i = await w.mover.inspect(SID);
    return i.ok ? [] : i.why.map((x) => x.text);
  };
  it("쉬는 세션이면 되살릴 인자를 낸다", async () => {
    const i = await w.mover.inspect(SID);
    expect(i).toMatchObject({ ok: true, line: `--resume ${SID} --permission-mode auto --model claude-opus-5-6 --effort high --settings 'a b'` });
  });
  it("일하는 중·쓰던 글·카드·창이면 까닭을 모두 낸다", async () => {
    [...w.procs.values()][0]!.status = "busy";
    w.input.set(OLD, "쓰던 글");
    w.held = true;
    expect(await why()).toEqual(["일하는 중입니다", "답을 기다리는 카드가 있습니다", "입력칸에 쓰던 글이 있거나 입력칸이 보이지 않습니다"]);
  });
  it("남은 일은 종류를 대고 막고, 댓글 지켜보기는 막지 않고 알린다", async () => {
    const at = Date.now();
    const task = (type: string, watch = false, id = type): LeftTask => ({ id, type, status: "running", watch });
    w.work = { ...w.work, lastTurn: at, watched: 2 };
    w.lastStop = { at, tasks: [task("monitor", true, "a"), task("monitor", true, "b")] };
    expect(await w.mover.inspect(SID)).toMatchObject({ ok: true, notes: [expect.stringContaining("페이지 2개의 댓글 지켜보기")] });
    w.lastStop = { at, tasks: [task("MCP task"), task("monitor", true, "a"), task("new_kind"), task("subagent"), task("monitor", false, "c")] };
    expect(await why()).toEqual(["뒤에서 도는 일이 있습니다: MCP 작업 1, 모르는 종류(new_kind) 1, 서브 에이전트 1, 모니터 1"]);
    // 기록이 이미 말한 종류는 되풀이하지 않는다
    w.work = { ...w.work, agents: 1 };
    w.lastStop = { at, tasks: [task("subagent")] };
    expect(await why()).toEqual(["서브 에이전트가 1개 돌고 있습니다"]);
  });
  it("relay 가 마지막 차례의 끝을 보지 못했으면 기다린다", async () => {
    w.work = { ...w.work, lastTurn: Date.now() };
    expect(await w.mover.inspect(SID)).toMatchObject({ ok: false, why: [{ text: expect.stringContaining("마지막 차례의 끝을 보지 못해"), wait: true }] });
  });
  it("같은 대화를 둘이 열고 있으면 옮기지 않는다", async () => {
    w.start("w2:p1", "auto", "m", "high");
    expect(await why()).toEqual(["그 대화를 연 프로세스가 둘 이상입니다"]);
  });
  it("신뢰를 다시 물을 폴더·모르는 인자는 기다려도 풀리지 않는다", async () => {
    w.mover = new SessionMover({ ...w.deps(), trusted: () => false });
    expect(await w.mover.inspect(SID)).toMatchObject({ ok: false, why: [{ wait: false }] });
    w.mover = new SessionMover({ ...w.deps(), procArgs: async () => ({ argv: ["claude", "--new-thing"], pane: null, envNames: [] }) });
    expect(await w.mover.inspect(SID)).toMatchObject({ ok: false, why: [{ text: "모르는 시작 인자가 있어 되살릴 수 없습니다: --new-thing", wait: false }] });
  });
});

describe("옮기기", () => {
  it("새 칸에서 확인한 뒤 옛 탭을 닫는다", async () => {
    const r = await w.move();
    expect(r).toMatchObject({ outcome: "moved", pane: "wkaaaaaaaaaa:p1", oldPid: 100, newPid: 101, notes: [] });
    w.only("wkaaaaaaaaaa:p1");
    expect(w.done).toEqual(["tab w1:t1"]);
    expect(w.sent).toMatchObject([{ t: "herdr", pane: { pane: "wkaaaaaaaaaa:p1", sessionId: SID } }]);
    expect(statSync(path.join(w.dir, "move", "current.json")).mode & 0o777).toBe(0o600);
  });

  it("옛 Claude 가 안 끝나면 넣은 글을 지우고 그대로 둔다", async () => {
    w.noExit = true;
    expect(await w.move()).toMatchObject({ outcome: "kept", why: "옛 Claude 가 끝나지 않았습니다", pane: OLD });
    expect(w.input.get(OLD)).toBe("");
    expect(w.keeperPane).toBeNull();
    w.only(OLD);
  });

  it("뒤에서 도는 일이 있다는 창이 뜨면 취소하고 물러난다", async () => {
    w.exitDialog = true;
    expect(await w.move()).toMatchObject({ outcome: "kept", pane: OLD });
    expect(w.dialog).toBe(false);
    w.only(OLD);
  });

  it("그 사이 사람이 쓰기 시작했으면 Enter 를 누르지 않는다", async () => {
    const i = await w.mover.inspect(SID);
    if (!i.ok) throw new Error();
    w.input.set(OLD, "잠깐 ");
    expect(await w.mover.move("job:0", i)).toMatchObject({ outcome: "kept", retry: true });
    expect(w.input.get(OLD)).toBe("잠깐 /exit");
    w.only(OLD);
  }, 10_000);

  it("새 칸에서 안 뜨면 새 칸을 끝내고 옛 칸에서 같은 인자로 다시 연다", async () => {
    w.noStart = true;
    expect(await w.move()).toMatchObject({ outcome: "back", why: "새 칸에서 Claude 가 뜨지 않았습니다", pane: OLD, newPid: 101 });
    expect(w.keeperPane).toBeNull();
    expect(w.lines.at(-1)).toBe(`clear; cd /w/proj && claude ${w.lines[0]}\n`);
    expect(w.done).toEqual([]);
    w.only(OLD);
  });

  it("되돌릴 때 하필 claude 판을 바꾸는 중이면 다시 친다", async () => {
    w.newModel = "x";
    w.missing = 2;
    expect(await w.move()).toMatchObject({ outcome: "back", pane: OLD });
    expect(w.lines).toHaveLength(4);
    w.only(OLD);
  });

  it("계획 모드면 옮기지 않는다 — 정한 모델 대신 답하는 모델이 보인다", async () => {
    for (const p of w.procs.values()) p.mode = "plan";
    expect(await w.mover.inspect(SID)).toMatchObject({ ok: false, why: [{ text: "계획 모드라 정해 둔 모델을 알 수 없습니다. 계획 모드를 끄면 옮길 수 있습니다", wait: true }] });
  });

  it("claude 실행 파일이 없으면 시작하지 않는다(기다리면 풀린다)", async () => {
    w.installed = false;
    expect(await w.mover.inspect(SID)).toMatchObject({ ok: false, why: [{ text: "claude 실행 파일이 없습니다(판을 바꾸는 중일 수 있습니다)", wait: true }] });
  });

  it.each([
    ["모드", () => void (w.newMode = "dontAsk"), "권한 모드가 다릅니다(원래 auto, 지금 dontAsk)"],
    ["모델", () => void (w.newModel = "claude-haiku-5-5"), "모델이 다릅니다(원래 claude-opus-5-6, 지금 claude-haiku-5-5)"],
    ["hook", () => void (w.noHook = true), "hook 이 새 칸 이름을 싣지 않습니다"],
  ])("%s 이(가) 다르면 되돌린다", async (_n, broken, why) => {
    broken();
    expect(await w.move()).toMatchObject({ outcome: "back", why, pane: OLD });
    w.only(OLD);
  });

  it("새 칸을 끝내지 못하면 옛 칸에서 열지 않고 명령을 남긴다", async () => {
    w.newModel = "x";
    w.noKill = true;
    expect(await w.move()).toMatchObject({ outcome: "stuck", command: `cd /w/proj && claude ${w.lines[0]}` });
    expect(w.most).toBe(1);
    expect(w.at.get(OLD)).toBeNull();
  });
});

describe("core 에 보이는 것", () => {
  it("옮기는 동안 그 세션은 옛 칸에서 쉬는 모습 그대로다", async () => {
    const seen: (RelayToCore | null)[] = [];
    const orig = w.deps();
    let hook: boolean[] = [];
    w.mover = new SessionMover({
      ...orig,
      keeper: { ...orig.keeper, available: true, has: orig.keeper.has, openConversation: async (o) => {
        seen.push(
          w.mover.screen({ t: "sessions.live", at: "", sessions: [] }),
          w.mover.screen({ t: "snapshot", at: "", available: true, panes: [] }),
          w.mover.screen({ t: "herdr.closed", at: "", pane: OLD }),
          w.mover.screen({ t: "herdr.closed", at: "", pane: "w5:p1" }),
        );
        hook = [w.mover.hook({ hook: "SessionEnd", sessionId: SID, pane: OLD, cwd: CWD }), w.mover.hook({ hook: "SessionEnd", sessionId: "다른", pane: OLD, cwd: CWD }), w.mover.hook({ hook: "Stop", sessionId: SID, pane: OLD, cwd: CWD })];
        return orig.keeper.openConversation(o);
      } },
    });
    await w.move();
    expect(seen).toMatchObject([{ sessions: [{ sessionId: SID, status: "idle" }] }, { panes: [{ pane: OLD, sessionId: SID, name: "이름" }] }, null, { pane: "w5:p1" }]);
    expect(hook).toEqual([false, true, true]);
    const m: RelayToCore = { t: "herdr.closed", at: "", pane: OLD };
    expect(w.mover.screen(m)).toBe(m);
  });
});

describe("도중에 relay 가 죽음", () => {
  /** 그 걸음이 적힌 직후 멈춘 것처럼 그때의 파일로 새로 켠다 */
  const crashAt = async (want: string, prepare = () => {}) => {
    const d = w.deps();
    let saved = "";
    let state: { at: Map<string, number | null>; procs: World["procs"]; keeperPane: World["keeperPane"] } | null = null;
    const file = path.join(d.dir, "current.json");
    prepare();
    const i = await w.mover.inspect(SID);
    if (!i.ok) throw new Error();
    const m = new SessionMover({ ...d, log: () => {
      if (!saved && existsSync(file) && step() === want) {
        saved = readFileSync(file, "utf8");
        state = { at: new Map(w.at), procs: new Map(w.procs), keeperPane: w.keeperPane };
      }
    } });
    w.mover = m;
    await m.move("job:0", i);
    if (!saved) throw new Error(`없는 걸음 ${want}`);
    Object.assign(w, state!);
    w.done = [];
    w.sent = [];
    writeFileSync(file, saved);
    w.boot();
    expect(w.mover.screen({ t: "sessions.live", at: "", sessions: [] })).toMatchObject({ sessions: [{ sessionId: SID }] });
    expect(w.mover.leftover).toBe("job:0");
    return w.mover.resume();
  };
  it("/exit 를 보낸 뒤: 옛것이 그대로면 다시 해 보라고 한다", async () => {
    expect(await crashAt("exiting")).toMatchObject({ outcome: "kept", retry: true });
    w.only(OLD);
  });
  it.each(["gone", "opening", "opened", "checked"])("%s: 이어서 끝낸다", async (s) => {
    expect(await crashAt(s)).toMatchObject({ outcome: "moved", pane: "wkaaaaaaaaaa:p1" });
    w.only("wkaaaaaaaaaa:p1");
    expect(w.done).toEqual(["tab w1:t1"]);
  }, 20_000);
  it("undo: 이어서 되돌린다", async () => {
    expect(await crashAt("undo", () => void (w.newModel = "x"))).toMatchObject({ outcome: "back", pane: OLD });
    w.only(OLD);
  });
});

describe("할 일", () => {
  let now = 1_000_000;
  let said: string[] = [];
  const jobs = (settleMs = 0) => new MoveJobs({ dir: path.join(w.dir, "move"), mover: w.mover, running: () => [...w.procs.values()].map((p) => p.sessionId), say: async (pane, _s, text) => void said.push(`${pane} ${text}`), said: () => false, log: () => {}, now: () => now, settleMs });
  const put = (o: Partial<MoveJob> = {}) => {
    const j: MoveJob = { v: 1, id: "abcdef123456", kind: "move", targets: [SID.slice(0, 8)], whenIdle: false, createdAt: now, deadlineAt: now + 60_000, ...o };
    writePrivate(jobFile(path.join(w.dir, "move"), j.id), j);
    return () => readReport(path.join(w.dir, "move"), j.id);
  };
  beforeEach(() => {
    said = [];
  });

  it("check 는 아무것도 바꾸지 않는다", async () => {
    const r = put({ kind: "check", targets: "all" });
    await jobs().tick();
    expect(r()).toMatchObject({ state: "done", items: [{ outcome: "can", pane: OLD, sessionId: SID }] });
    expect(w.lines).toEqual([]);
    w.only(OLD);
  });
  it("옮기고 결과를 남기고 할 일은 지운다", async () => {
    const r = put();
    await jobs().tick();
    expect(r()).toMatchObject({ state: "done", items: [{ outcome: "moved", tries: 1 }] });
    expect(existsSync(jobFile(path.join(w.dir, "move"), "abcdef123456"))).toBe(false);
    expect(existsSync(path.join(w.dir, "move", "current.json"))).toBe(false);
  });
  it("쉴 때까지 기다렸다 옮기고 글을 보낸다. 그 사이 일을 시작하면 다시 기다린다", async () => {
    const p = [...w.procs.values()][0]!;
    p.status = "busy";
    const r = put({ whenIdle: true, then: "이어서 하자" });
    const j = jobs(1_000);
    await j.tick();
    expect(r()).toMatchObject({ state: "running", items: [{ state: "waiting", why: ["일하는 중입니다"] }] });
    p.status = "idle";
    await j.tick();
    now += 900;
    p.status = "busy";
    await j.tick();
    p.status = "idle";
    now += 900;
    await j.tick();
    expect(w.lines).toEqual([]);
    now += 1_100;
    await j.tick();
    expect(r()).toMatchObject({ state: "done", items: [{ outcome: "moved", then: "sent" }] });
    expect(said).toEqual(["wkaaaaaaaaaa:p1 이어서 하자"]);
  });
  it("기한이 지나면 하지 않고, 글도 보내지 않는다", async () => {
    [...w.procs.values()][0]!.status = "busy";
    const r = put({ whenIdle: true, then: "글" });
    const j = jobs();
    await j.tick();
    now += 61_000;
    [...w.procs.values()][0]!.status = "idle";
    await j.tick();
    expect(r()).toMatchObject({ state: "done", items: [{ outcome: "late" }] });
    expect(said).toEqual([]);
    w.only(OLD);
  });
  it("되돌렸으면 정한 글 대신 그 까닭을 알린다", async () => {
    w.noStart = true;
    put({ whenIdle: true, then: "이어서 하자" });
    const j = jobs();
    await j.tick();
    await j.tick();
    expect(said).toEqual([`${OLD} 세션을 옮기지 못했습니다. 이 세션은 원래 칸에 있습니다. 까닭: 새 칸에서 Claude 가 뜨지 않았습니다`]);
  });
  it("남이 읽거나 쓸 수 있는 할 일 파일은 버린다", async () => {
    const r = put();
    writeFileSync(jobFile(path.join(w.dir, "move"), "abcdef123456"), "{}", { mode: 0o644 });
    await jobs().tick();
    expect(r()).toBeNull();
    w.only(OLD);
  });
});

it("입력 상자의 글", () => {
  expect(inputText(box("/exit", "auto"))).toBe("/exit");
  expect(inputText(box("", "auto"))).toBe("");
  expect(inputText("$ ")).toBeNull();
});
it("요약해서 열까요 창", () => {
  const s = "This session is 3h old\n\n❯ 1. Resume from summary (instant, recommended)\n  2. Resume full session as-is\n  3. Don't ask me again\n";
  expect(parseResumeChoice(s)).toEqual({ cursor: 0, full: 1 });
  expect(parseResumeChoice(box("", "auto"))).toBeNull();
});
