// 지킴이 클라이언트·지킴이 칸·herdr 와 섞기(O-120). 지킴이는 가짜 소켓(keeper-fake.test-util.ts)이다.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { CliSignal, HerdrPane, LiveSession } from "@otto/shared";
import { TermInfo } from "@otto/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HerdrClient, HerdrError } from "./herdr.ts";
import { KeeperClient } from "./keeper-client.ts";
import { FakeKeeper, type FakeSession } from "./keeper-fake.test-util.ts";
import { ENDED_AFTER_MS, KeeperTerminal, resumeLine } from "./keeper-terminal.ts";
import { MixedTerminal } from "./mixed-terminal.ts";
import { PaneRefused } from "./pane-claude.ts";
import type { StatusModel } from "./session-model.ts";
import type { ClaudeProcess } from "./session-states.ts";
import type { Terminal, TerminalUpdate } from "./terminal.ts";
import { Worktrees } from "./worktree.ts";

let dir: string;
let fake: FakeKeeper;
let client: KeeperClient;
let now: number;
const claudes = new Map<number, ClaudeProcess>();
const status = new Map<string, LiveSession["status"]>();
const states = {
  process: (pid: number) => claudes.get(pid),
  get: (sessionId: string) => (status.has(sessionId) ? { sessionId, status: status.get(sessionId)!, since: "2026-12-30T00:00:00.000Z" } : undefined),
  scan: () => {},
};
const signals = new Map<string, CliSignal>();
const models = new Map<string, StatusModel>();
let given: string | null = null;
const screenOf = (mode: string) => `${"─".repeat(40)}\n❯ \n${"─".repeat(40)}\n  ${mode}`;
const AUTO = screenOf("⏵⏵ auto mode on");
const PLAN = screenOf("⏸ plan mode on");
let term: KeeperTerminal;

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "otto-k-"));
  claudes.clear();
  status.clear();
  signals.clear();
  models.clear();
  given = null;
  now = 1_000_000;
  fake = await new FakeKeeper(dir).listen();
  client = new KeeperClient({ dir, client: "test" });
  term = new KeeperTerminal(client, states, { now: () => now, models: { status: (sid) => models.get(sid) ?? null, given: async () => given }, signals: { get: (p) => signals.get(p) ?? null, forget: (p) => void signals.delete(p) } });
});
afterEach(async () => {
  client.stop();
  await fake.close();
  rmSync(dir, { recursive: true, force: true });
});

const up = async () => {
  client.start();
  await vi.waitFor(() => expect(client.available).toBe(true));
};
const runClaude = (f: FakeSession, sessionId = "s1", st: LiveSession["status"] = "idle") => {
  const pid = f.s.pid + 1;
  f.fg = [{ pid, name: "claude" }];
  claudes.set(pid, { pid, sessionId, terminal: true, cwd: "/w/app", version: "2.1.358", startedAt: 5000 });
  status.set(sessionId, st);
};
const bareShell = (f: FakeSession) => void (f.fg = [{ pid: f.s.pid, name: "zsh" }]);

describe("지킴이 칸", () => {
  it("앞 프로세스로 Claude 를 알고, 상태는 상태 파일로 안다. 이어 열 명령을 적는다", async () => {
    const f = fake.add({ meta: { workspace: "일감" } });
    runClaude(f, "s1", "waiting");
    await up();
    const { claude } = await term.listAll();
    expect(claude).toEqual([{ pane: f.s.pane, tabId: f.s.pane, sessionId: "s1", status: "blocked", cwd: "/w/app", title: "", workspace: "일감" }]);
    await vi.waitFor(() => expect(fake.sessions.get(f.s.id)!.s.resume).toBe("claude --resume s1"));
    expect(fake.sessions.get(f.s.id)!.s).toMatchObject({ minCols: 80, meta: { workspace: "일감", agent: "claude", sessionId: "s1" } });
    term.setMode("s1", "plan");
    await vi.waitFor(() => expect(fake.sessions.get(f.s.id)!.s.resume).toBe("claude --resume s1 --permission-mode plan"));
    for (const t of term.terms(() => false)) expect(TermInfo.parse(t)).toMatchObject({ kind: "claude", sessionId: "s1" });
  });

  it("권한을 건너뛰는 모드는 이어 열 때 되살리지 않는다", () => {
    expect(resumeLine("claude", "s", "bypassPermissions")).toBe("claude --resume s");
    expect(resumeLine("claude", "s", "default")).toBe("claude --resume s --permission-mode manual");
  });

  it("옮겨 온 세션은 처음 띄운 인자를 붙여 다시 연다. 같은 key 로 두 번 열어도 칸은 하나다", async () => {
    await up();
    const o = { cwd: "/w/app", line: "--resume s1 --permission-mode auto --model m --settings 'a b'", label: "세션", key: "job:0", sessionId: "s1", mode: "auto", model: "m", effort: null, args: "--settings 'a b'", workspace: null };
    const pane = await term.openConversation(o);
    expect(await term.openConversation(o)).toBe(pane);
    expect(term.paneOfKey("job:0")).toBe(pane);
    const f = [...fake.sessions.values()].find((x) => x.s.pane === pane)!;
    expect(f.s.command).toBe(`claude ${o.line}`);
    expect(f.s.resume).toBe("claude --resume s1 --permission-mode auto --model m --settings 'a b'");
    runClaude(f, "s1");
    term.setMode("s1", "plan");
    await term.listAll();
    await vi.waitFor(() => expect(fake.sessions.get(f.s.id)!.s.resume).toBe("claude --resume s1 --permission-mode plan --model m --settings 'a b'"));
    expect(term.resumeFor(pane, "s1", "default")).toBe("claude --resume s1 --permission-mode manual --model m --settings 'a b'");
  });

  describe("지금 모델로 다시 연다", () => {
    const resume = (f: FakeSession) => fake.sessions.get(f.s.id)!.s.resume;
    const S = (model: string, effort: string | null = "high", mtime = 6000): StatusModel => ({ model, effort, mtime });
    const look = async () => {
      await term.listAll();
      await new Promise((r) => setTimeout(r, 30));
    };
    it("답 없이 바꾼 모델·effort 도 다음 주기에 고쳐 적는다. 상태줄을 못 읽어도 적은 값은 남는다", async () => {
      const f = fake.add();
      f.screen = AUTO;
      runClaude(f);
      term.setMode("s1", "auto");
      models.set("s1", S("claude-opus-5-5"));
      await up();
      await look();
      expect(resume(f)).toBe("claude --resume s1 --permission-mode auto --model claude-opus-5-5 --effort high");
      models.set("s1", S("claude-opus-5-6[1m]", "medium", 7000));
      term.statesChanged();
      await vi.waitFor(() => expect(resume(f)).toBe("claude --resume s1 --permission-mode auto --model 'claude-opus-5-6[1m]' --effort medium"));
      models.clear();
      await look();
      expect(resume(f)).toContain("--model 'claude-opus-5-6[1m]' --effort medium");
      // relay 가 다시 켜져도 남는다
      const other = new KeeperTerminal(client, states, { now: () => now });
      await other.listAll();
      await new Promise((r) => setTimeout(r, 30));
      expect(resume(f)).toContain("--model 'claude-opus-5-6[1m]' --effort medium");
      expect(other.resumeFor(f.s.pane, "s1", "auto")).toContain("--model 'claude-opus-5-6[1m]' --effort medium");
      expect(other.resumeFor(f.s.pane, "s1", "auto", { model: "m2", effort: null })).toBe("claude --resume s1 --permission-mode auto --model m2");
      expect(other.resumeFor(f.s.pane, "s2", "auto")).toBe("claude --resume s2 --permission-mode auto");
    });
    it("앞 프로세스가 남긴 상태줄은 쓰지 않는다", async () => {
      const f = fake.add({ meta: { agent: "claude", sessionId: "s1", mode: "auto", model: "now", effort: "low" } });
      f.screen = AUTO;
      runClaude(f);
      models.set("s1", S("old", "high", 4999));
      await up();
      await look();
      expect(resume(f)).toBe("claude --resume s1 --permission-mode auto --model now --effort low");
    });
    it("계획 모드에서는 고쳐 적지 않고, 나오면 적는다(hook 이 알리기 전이어도 화면으로 안다)", async () => {
      const f = fake.add({ meta: { agent: "claude", sessionId: "s1", mode: "auto", model: "claude-haiku-5-5", effort: null } });
      f.screen = PLAN;
      runClaude(f);
      models.set("s1", S("claude-sonnet-5-6"));
      await up();
      await look();
      expect(resume(f)).toBe("claude --resume s1 --permission-mode plan --model claude-haiku-5-5");
      f.screen = AUTO;
      term.setMode("s1", "auto");
      await look();
      expect(resume(f)).toBe("claude --resume s1 --permission-mode auto --model claude-sonnet-5-6 --effort high");
    });
    it("다른 대화로 바뀌면 앞 대화의 모델을 물려주지 않고, 별명으로 띄웠으면 별명을 남긴다", async () => {
      const f = fake.add({ meta: { agent: "claude", sessionId: "s0", mode: "auto", model: "old", effort: "low" } });
      f.screen = AUTO;
      runClaude(f);
      await up();
      await look();
      expect(resume(f)).not.toContain("--model");
      expect(fake.sessions.get(f.s.id)!.s.meta.model).toBeNull();
      given = "opusplan";
      models.set("s1", S("claude-sonnet-5-6"));
      await look();
      expect(resume(f)).toContain("--model opusplan --effort high");
    });
    it("인자에 든 모델과 겹치지 않는다", () => {
      const now = { model: "m", effort: "low" };
      expect(resumeLine("claude", "s", "auto", "--model old --settings 'it'\\''s --model x' --effort=high", now)).toBe("claude --resume s --permission-mode auto --model m --effort low --settings 'it'\\''s --model x'");
      expect(resumeLine("claude", "s", "auto", "--model old --verbose")).toBe("claude --resume s --permission-mode auto --model old --verbose");
      // 읽지 못하는 모양이면 건드리지 않고 겹쳐 주지도 않는다
      expect(resumeLine("claude", "s", "auto", '--model "a b"', now)).toBe('claude --resume s --permission-mode auto --model "a b"');
    });
  });

  describe("터미널에서 바꾼 권한 모드를 화면으로 따라 적는다", () => {
    const MANUAL = screenOf("⏸ manual mode on");
    const EDITS = screenOf("⏵⏵ accept edits on");
    const arg = (f: FakeSession) => /--permission-mode (\S+)/.exec(fake.sessions.get(f.s.id)!.s.resume ?? "")?.[1] ?? null;
    const reads = () => fake.calls.filter((c) => c.op === "screen").length;
    const settle = () => new Promise((r) => setTimeout(r, 30));
    /** 화면이 바뀜(출력이 나옴) */
    const show = async (f: FakeSession, screen: string, after = 5_000) => {
      now += after;
      f.screen = screen;
      fake.emit({ ev: "activity", session: f.s.id, at: now, busy: false });
      await settle();
    };
    const watch = () => term.subscribe({ onUpdate: () => {}, onConnected: () => {}, onDisconnected: () => {} });
    const begin = async (mode = "auto", screen = AUTO) => {
      watch();
      const f = fake.add({ meta: { agent: "claude", sessionId: "s1", mode } });
      f.screen = screen;
      runClaude(f);
      await up();
      await term.listAll();
      await settle();
      return f;
    };

    it("좁힌 것은 바로 적는다", async () => {
      const f = await begin();
      expect(arg(f)).toBe("auto");
      await show(f, MANUAL);
      expect(arg(f)).toBe("manual");
      await show(f, PLAN);
      expect(arg(f)).toBe("plan");
    });
    it("넓힌 것은 얼마 뒤 다시 읽어도 같을 때만 적는다", async () => {
      const f = await begin("default", MANUAL);
      await show(f, EDITS);
      expect(arg(f)).toBe("manual");
      await show(f, AUTO, 500);
      now += 2_000;
      term.statesChanged();
      await settle();
      expect(arg(f)).toBe("manual");
      now += 1_000;
      term.statesChanged();
      await settle();
      expect(arg(f)).toBe("auto");
    });
    it("화면을 못 읽으면 그대로 두고, 그 앞에 본 넓은 모드도 잊는다", async () => {
      const f = await begin("default", MANUAL);
      await show(f, AUTO);
      await show(f, "Do you want to proceed?");
      await show(f, AUTO);
      expect(arg(f)).toBe("manual");
    });
    it("적어 둔 모드가 없으면 auto 는 다시 읽고 적고, 수동은 바로 적는다", async () => {
      const f = fake.add();
      f.screen = AUTO;
      const g = fake.add();
      g.screen = MANUAL;
      runClaude(f, "s1");
      runClaude(g, "s2");
      await up();
      await term.listAll();
      await settle();
      expect([arg(f), arg(g)]).toEqual([null, "manual"]);
      now += 5_000;
      term.statesChanged();
      await settle();
      expect(arg(f)).toBe("auto");
    });
    it("늦게 온 hook 이 넓혀도 다음에 화면대로 좁힌다", async () => {
      const f = await begin("default", MANUAL);
      term.setMode("s1", "auto");
      await settle();
      term.statesChanged();
      await settle();
      expect(arg(f)).toBe("manual");
    });
    it("쉬는 칸은 다시 읽지 않고, 일하는 칸은 주기마다 읽는다", async () => {
      const f = await begin();
      const n = reads();
      for (let i = 0; i < 5; i++) {
        now += 5_000;
        term.statesChanged();
        await settle();
      }
      expect(reads()).toBe(n);
      fake.emit({ ev: "activity", session: f.s.id, at: now, busy: true });
      await settle();
      const m = reads();
      now += 5_000;
      term.statesChanged();
      await settle();
      expect(reads()).toBe(m + 1);
    });
  });

  it("Claude 가 끝난 칸에는 글·키를 한 글자도 치지 않는다", async () => {
    const f = fake.add();
    runClaude(f);
    await up();
    await term.prompt(f.s.pane, "안녕");
    expect(f.typed).toEqual(["안녕⏎"]);
    bareShell(f);
    await expect(term.prompt(f.s.pane, "rm -rf x")).rejects.toThrow(PaneRefused);
    await expect(term.sendText(f.s.pane, "x")).rejects.toThrow(PaneRefused);
    await expect(term.sendKeys(f.s.pane, ["enter"])).rejects.toThrow(PaneRefused);
    // Claude 가 있던 칸에서 사용자가 다른 것을 띄웠을 때도
    f.fg = [{ pid: 9, name: "vim" }];
    await vi.waitFor(() => expect(client.get(f.s.pane)!.meta.agent).toBe("claude"));
    await expect(term.prompt(f.s.pane, "x")).rejects.toThrow(PaneRefused);
    expect(f.typed).toHaveLength(1);
    // 셸에 치는 길은 셸만 있을 때만
    await expect(term.runInShell(f.s.pane, "ls")).rejects.toThrow(PaneRefused);
    bareShell(f);
    await term.runInShell(f.s.pane, "ls");
    expect(f.typed.at(-1)).toBe("ls⏎");
  });

  it("사용자가 끝낸 세션만 이어 열 명령을 비운다(바로가 아니라 얼마 뒤 — 꺼지는 중일 수 있다)", async () => {
    const f = fake.add();
    runClaude(f);
    await up();
    await term.listAll();
    const cur = () => fake.sessions.get(f.s.id)!.s;
    await vi.waitFor(() => expect(cur().resume).toContain("s1"));
    bareShell(f);
    await term.listAll();
    now += ENDED_AFTER_MS - 1;
    await term.listAll();
    expect(cur().resume).toContain("s1");
    now += 1;
    await term.listAll();
    await vi.waitFor(() => expect(cur().resume).toBeNull());
    expect(cur().meta.sessionId).toBeUndefined();
  });

  it("되살아나 아직 Claude 가 안 뜬 칸의 명령은 비우지 않는다", async () => {
    const f = fake.add({ restored: true, resume: "claude --resume s9", meta: { agent: "claude", sessionId: "s9" } });
    await up();
    await term.listAll();
    now += ENDED_AFTER_MS * 10;
    await term.listAll();
    await new Promise((r) => setTimeout(r, 30));
    expect(fake.sessions.get(f.s.id)!.s.resume).toBe("claude --resume s9");
  });

  it("다른 CLI: 신호로 상태와 이어 열 명령을 알고, 끝나면 신호를 잊는다", async () => {
    await up();
    const s = await term.openTerm({ cwd: "/w", command: "codex --model x", cols: 90, rows: 30, key: "k1" });
    expect((await term.openTerm({ cwd: "/w", command: "codex --model x", cols: 90, rows: 30, key: "k1" })).id).toBe(s.id);
    const f = fake.sessions.get(s.id)!;
    f.fg = [{ pid: 77, name: "node" }];
    expect((await term.listAll()).agents).toMatchObject([{ agent: "codex", status: "unknown" }]);
    signals.set(s.pane, { pane: s.pane, agent: "codex", sessionId: "c-1", state: "waiting", at: "2026-12-30T00:00:00.000Z", cue: "ask", message: "허락?" });
    expect((await term.listAll()).agents).toMatchObject([{ status: "blocked", signal: { state: "waiting", message: "허락?" } }]);
    await vi.waitFor(() => expect(f.s.resume).toBe("codex resume c-1"));
    bareShell(f);
    expect((await term.listAll()).agents).toEqual([]);
    expect(signals.size).toBe(0);
  });

  it("알던 Claude 가 살아 있거나 셸이 조용하면 프로세스를 다시 읽지 않는다(ps 는 비싸다). 상태는 바로 바뀐다", async () => {
    const f = fake.add();
    fake.add();
    runClaude(f);
    await up();
    await term.listAll();
    const n = () => fake.calls.filter((c) => c.op === "procs").length;
    const before = n();
    const got: unknown[] = [];
    term.onChanged(() => got.push(term.current().claude[0]?.status));
    status.set("s1", "busy");
    now += 1;
    term.statesChanged();
    expect(got.at(-1)).toBe("working");
    await new Promise((r) => setTimeout(r, 30));
    expect(n()).toBe(before);
    now += 60_000;
    term.statesChanged();
    await vi.waitFor(() => expect(n()).toBe(before + 2));
  });

  it("agy 는 서버를 나눠 쓰지 않게 띄운다", async () => {
    await up();
    const { pane } = await term.openAgent({ cwd: "/w", agent: "agy", label: "x" });
    expect(client.get(pane)!.command).toBe("agy --no-server");
  });

  it("소식: 뜨면 pane, Claude 만 끝나면 plain 과 다시 읽기, 칸이 닫히면 closed", async () => {
    const got: TerminalUpdate[] = [];
    const stop = term.subscribe({ onUpdate: (u) => got.push(u), onConnected: () => {}, onDisconnected: () => {} });
    await up();
    const f = fake.add();
    runClaude(f);
    fake.emit({ ev: "activity", session: f.s.id, at: 1, busy: true });
    await vi.waitFor(() => expect(got.at(-1)).toMatchObject({ kind: "pane", pane: { sessionId: "s1", status: "idle" } }));
    status.set("s1", "busy");
    term.statesChanged();
    await vi.waitFor(() => expect(got.at(-1)).toMatchObject({ pane: { status: "working" } }));
    bareShell(f);
    claudes.clear(); // 끝나면 상태 파일도 사라진다
    term.statesChanged();
    await vi.waitFor(() => expect(got.slice(-2)).toEqual([{ kind: "plain", pane: f.s.pane }, { kind: "workspaces" }]));
    await term.closePane(f.s.pane);
    await vi.waitFor(() => expect(got.at(-1)).toEqual({ kind: "closed", pane: f.s.pane }));
    expect(client.sessions()).toEqual([]);
    stop();
  });
});

describe("지킴이 클라이언트", () => {
  it("소켓이 없으면 없는 대로, 뜨면 붙는다. 끊기면 마지막 값을 지키고 다시 붙는다", async () => {
    const f = fake.add();
    runClaude(f);
    await up();
    await term.listAll();
    await fake.close();
    await vi.waitFor(() => expect(client.available).toBe(false));
    expect((await term.listAll()).claude).toMatchObject([{ sessionId: "s1" }]);
    await expect(term.prompt(f.s.pane, "x")).rejects.toThrow();
    await fake.listen();
    await vi.waitFor(() => expect(client.available).toBe(true), { timeout: 3000 });
    await term.prompt(f.s.pane, "다시");
    expect(f.typed).toEqual(["다시⏎"]);
  });

  it("옛 세대는 새 세션을 거절한다 → 새 세대에 연다. 두 세대의 세션을 합쳐 본다", async () => {
    fake.retired = true;
    fake.add();
    const g2 = await new FakeKeeper(dir, "g2").listen();
    await up();
    await vi.waitFor(() => expect(fake.calls.length > 1 && g2.calls.length > 1).toBe(true));
    const s = await term.openTerm({ cwd: "/w", cols: 80, rows: 24 });
    expect(g2.sessions.has(s.id)).toBe(true);
    expect(client.sessions()).toHaveLength(2);
    await g2.close();
  });

  it("화면: 스냅숏이 늘 먼저, 출력은 빠짐없이. 보기도 칠 수 있다. 끊기면 lost, 없으면 gone", async () => {
    const f = fake.add();
    f.screen = "화면";
    await up();
    const got: string[] = [];
    const h = { snapshot: (c: number, r: number, d: string) => got.push(`S${c}x${r}:${d}`), output: (d: Uint8Array) => got.push(Buffer.from(d).toString()), size: () => {}, exited: () => got.push("exit"), closed: (w: string) => got.push(w) };
    const a = client.openView(f.s.pane, { cols: 80, rows: 24, view: false }, h);
    await vi.waitFor(() => expect(got).toEqual(["S120x40:화면", "바로"]));
    a.input("ls\r");
    await vi.waitFor(() => expect(f.typed).toEqual(["ls\r"]));
    const b = client.openView(f.s.pane, { cols: 80, rows: 24, view: true }, { ...h, snapshot: () => {}, output: () => {}, closed: () => {} });
    await vi.waitFor(() => expect(fake.calls.filter((c) => c.op === "attach")).toHaveLength(2));
    b.input("폰");
    fake.output(f.s.id, "더");
    await vi.waitFor(() => expect(got.at(-1)).toBe("더"));
    expect(f.typed).toEqual(["ls\r", "폰"]);
    await fake.close();
    await vi.waitFor(() => expect(got.at(-1)).toBe("lost"));
    client.openView("wkzzzzzz:p1", { cols: 80, rows: 24, view: true }, h);
    await vi.waitFor(() => expect(got.at(-1)).toBe("gone"));
  });
});

describe("herdr 와 섞기", () => {
  const hp: HerdrPane = { pane: "w1:p1", tabId: "t1", sessionId: "h1", status: "idle", cwd: "/h", title: "" };
  const mixed = (listAll: () => Promise<{ claude: HerdrPane[]; agents: [] }>) => new MixedTerminal({ listAll } as unknown as Terminal, term, new Worktrees(path.join(dir, "wt.json")), () => now);

  it("herdr 가 없는 것은 정상이다(진짜 클라이언트로 없는 소켓)", async () => {
    await up();
    const m = new MixedTerminal(new HerdrClient(path.join(dir, "none.sock")), term, new Worktrees(path.join(dir, "wt.json")));
    expect(await m.listAll()).toEqual({ claude: [], agents: [] });
  });

  it("herdr 를 못 읽으면 마지막 값을, 본 적이 없으면 partial 을 준다. 사라지면 1분 뒤에 뺀다", async () => {
    const f = fake.add();
    runClaude(f);
    await up();
    let fail: Error | null = new Error("시간 초과");
    const m = mixed(async () => {
      if (fail) throw fail;
      return { claude: [hp], agents: [] };
    });
    expect(await m.listAll()).toMatchObject({ claude: [{ sessionId: "s1" }], partial: "시간 초과" });
    fail = null;
    expect((await m.listAll()).claude.map((p) => p.sessionId)).toEqual(["h1", "s1"]);
    fail = new Error("시간 초과");
    now += 3_600_000;
    expect((await m.listAll()).claude).toHaveLength(2);
    fail = new HerdrError("없음", "ENOENT");
    expect((await m.listAll()).claude).toHaveLength(1);
    fail = null;
    await m.listAll();
    fail = new HerdrError("없음", "ENOENT");
    now += 30_000;
    expect((await m.listAll()).claude).toHaveLength(2);
    now += 31_000;
    expect((await m.listAll()).claude).toHaveLength(1);
  });

  it("지킴이가 없으면 openAgent 는 null — herdr 로 연다", async () => {
    expect(await mixed(async () => ({ claude: [], agents: [] })).openAgent({ cwd: "/w", agent: "claude", label: "x" })).toBeNull();
  });
  it("지킴이도 herdr 도 없으면 herdr 소켓이 아니라 지킴이가 꺼졌다고 알린다", async () => {
    const m = new MixedTerminal(new HerdrClient(path.join(dir, "none.sock")), term, new Worktrees(path.join(dir, "wt.json")));
    await expect(m.createTab("/w", "x")).rejects.toThrow("지킴이");
  });
});
