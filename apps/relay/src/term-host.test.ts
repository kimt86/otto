// 웹이 보는 터미널·지킴이 셸·진행 화면 밀어 주기·신호 켜기(O-120). 지킴이는 가짜 소켓이다.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CoreToRelay, RelayToCore, type LiveState, type TermInfo } from "@otto/shared";
import { decodeRelayTerm } from "@otto/shared/shell-wire";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { currentPane } from "./herdr.ts";
import { HookServer } from "./hooks.ts";
import { KeeperClient } from "./keeper-client.ts";
import { FakeKeeper } from "./keeper-fake.test-util.ts";
import { KeeperTerminal } from "./keeper-terminal.ts";
import { LivePush, type LiveWatch } from "./live-push.ts";
import { SessionStarter } from "./new-session.ts";
import { PaneGate } from "./pane-claude.ts";
import { answerSignals, changedLines } from "./signal-setup.ts";
import { TermHost } from "./term-host.ts";

let dir: string;
let fake: FakeKeeper;
let client: KeeperClient;
let term: KeeperTerminal;
let gate: PaneGate;
const states = { process: () => undefined, get: () => undefined, scan: () => {} };

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "otto-t-"));
  fake = await new FakeKeeper(dir).listen();
  client = new KeeperClient({ dir, client: "test" });
  term = new KeeperTerminal(client, states);
  gate = new PaneGate(term, states);
  client.start();
  await vi.waitFor(() => expect(client.available).toBe(true));
});
afterEach(async () => {
  client.stop();
  await fake.close();
  rmSync(dir, { recursive: true, force: true });
});

const td = new TextDecoder();
function host() {
  const got: string[] = [];
  const lists: TermInfo[][] = [];
  const h = new TermHost({
    client,
    term,
    gate,
    send: (m) => {
      expect(RelayToCore.safeParse(m).success).toBe(true);
      if (m.t === "term.sessions") lists.push(m.sessions);
      if (m.t === "term.state") got.push(`state ${m.viewId} ${m.view ? "보기" : "쓰기"} ${m.cols}x${m.rows}${m.locked ? " 잠김" : ""}`);
      else if (m.t === "term.closed") got.push(`closed ${m.viewId} ${m.reason} ${m.code ?? "-"}${m.closed ? " 닫음" : ""}`);
      else if (m.t === "term.open.result" || m.t === "prompt.result") got.push(`${m.t} ${m.ok}`);
    },
    sendBinary: (b) => {
      const f = decodeRelayTerm(b)!;
      got.push(`${f.size ? "S" : "O"} ${f.viewId} ${td.decode(f.data)}`);
    },
    ready: () => true,
    now: () => "2026-12-30T00:00:00.000Z",
    log: () => {},
  });
  const say = (m: object) => h.handle(CoreToRelay.parse(m) as never);
  return { h, got, say, lists };
}

describe("터미널 화면", () => {
  it("한 칸에 둘이 붙는다: 스냅숏부터 이어 받고, 보기도 칠 수 있고, 잠긴 동안은 아무도 치지 못한다", async () => {
    const f = fake.add();
    f.screen = "화면";
    await vi.waitFor(() => expect(client.get(f.s.pane)).toBeDefined());
    const { h, got, say } = host();
    say({ t: "term.attach", viewId: "view-aaaa", pane: f.s.pane, cols: 80, rows: 24, view: false });
    await vi.waitFor(() => expect(got).toEqual(["state view-aaaa 쓰기 120x40", "S view-aaaa 화면", "O view-aaaa 바로"]));
    say({ t: "term.attach", viewId: "view-bbbb", pane: f.s.pane, cols: 80, rows: 24, view: true });
    await vi.waitFor(() => expect(got.at(-1)).toBe("O view-bbbb 바로"));
    fake.output(f.s.id, "둘 다");
    await vi.waitFor(() => expect(got.slice(-2).sort()).toEqual(["O view-aaaa 둘 다", "O view-bbbb 둘 다"]));
    say({ t: "term.input", viewId: "view-bbbb", data: "폰" });
    await vi.waitFor(() => expect(f.typed).toEqual(["폰"]));
    const release = gate.hold(f.s.pane);
    expect(got.at(-1)).toContain("잠김");
    say({ t: "term.input", viewId: "view-aaaa", data: "잠긴 동안" });
    release();
    say({ t: "term.input", viewId: "view-aaaa", data: "ls\r" });
    await vi.waitFor(() => expect(f.typed).toEqual(["폰", "ls\r"]));
    say({ t: "term.resize", viewId: "view-aaaa", cols: 90, rows: 30 });
    await vi.waitFor(() => expect(got.slice(-2).sort()).toEqual(["state view-aaaa 쓰기 90x30", "state view-bbbb 보기 90x30"]));
    fake.exit(f.s.id, 3);
    await vi.waitFor(() => expect(got.slice(-2).sort()).toEqual(["closed view-aaaa ended 3", "closed view-bbbb ended 3"]));
    // 닫아서 끝난 것이면 그렇다고 넘긴다
    const g = fake.add();
    await vi.waitFor(() => expect(client.get(g.s.pane)).toBeDefined());
    say({ t: "term.attach", viewId: "view-cccc", pane: g.s.pane, cols: 80, rows: 24, view: false });
    fake.exit(g.s.id, 1, true);
    await vi.waitFor(() => expect(got.at(-1)).toBe("closed view-cccc ended 1 닫음"));
    h.stop();
  });

  it("로그인하러 연 칸: 에이전트 칸으로 치지 않고, 끝나면 알리고, 1분 뒤 화면 기록째 치운다", async () => {
    let now = Date.now();
    const t = new KeeperTerminal(client, states, { now: () => now });
    const ends = vi.fn();
    t.onTaskEnd(ends);
    const stop = t.subscribe({ onConnected: () => {}, onUpdate: () => {}, onDisconnected: () => {}, onError: () => {} } as never);
    const { h, say, lists } = host();
    for (const task of ["login:claude", "install:claude"]) say({ t: "term.open", cmdId: task, command: "claude auth login; exit", task, key: task, cols: 80, rows: 24 });
    await vi.waitFor(() => expect(client.sessions()).toHaveLength(2));
    h.sendList();
    await vi.waitFor(() => expect(lists.at(-1)?.map((x) => [x.task, x.kind, x.agent])).toEqual([["login:claude", "command", null], ["install:claude", "command", null]]));
    for (const s of client.sessions()) fake.exit(s.id, 0);
    await vi.waitFor(() => expect(ends).toHaveBeenCalledTimes(2));
    t.statesChanged();
    await new Promise((r) => setTimeout(r, 30));
    expect(client.sessions()).toHaveLength(2);
    now += 120_000;
    t.statesChanged();
    await vi.waitFor(() => expect(client.sessions().map((s) => s.meta.task)).toEqual(["install:claude"]));
    stop();
    h.stop();
  });

  it("새 터미널: 없는 폴더면 열지 않는다. 연 기기는 목록에 실린다. 끝내면 목록에서 빠진다", async () => {
    const { h, got, say, lists } = host();
    say({ t: "term.open", cmdId: "c1", cwd: "/없는/폴더", cols: 80, rows: 24 });
    await vi.waitFor(() => expect(got).toEqual(["term.open.result false"]));
    expect(fake.sessions.size).toBe(0);
    say({ t: "term.open", cmdId: "c2", cwd: dir, command: "htop", key: "k", machine: "m_aaaaaaaaaa", cols: 80, rows: 24 });
    await vi.waitFor(() => expect(got.at(-1)).toBe("term.open.result true"));
    const [s] = client.sessions();
    expect(s).toMatchObject({ command: "htop", cwd: dir, meta: { machine: "m_aaaaaaaaaa" } });
    h.sendList();
    expect(lists.at(-1)).toMatchObject([{ kind: "command", machine: "m_aaaaaaaaaa" }]);
    say({ t: "term.close", cmdId: "c3", pane: s!.pane });
    await vi.waitFor(() => expect(got.at(-1)).toBe("prompt.result true"));
    expect(client.sessions()).toEqual([]);
    h.stop();
  });
});

describe("진행 화면 밀어 주기", () => {
  const m = (ttlMs: number, pane = "wkabc123:p1"): LiveWatch => ({ t: "live.watch", pane, sessionId: "s1", ttlMs });
  it("화면이 바뀌면 바로, 같은 값이면 보내지 않고, 기한이 지나면 그만", async () => {
    let n = 0;
    let now = 1000;
    const read = vi.fn(async () => ({ ok: true as const, live: { n } as unknown as LiveState }));
    const send = vi.fn();
    const p = new LivePush(read, send, () => now);
    p.watch(m(1000));
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    now += 200;
    p.screen("abc123");
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    expect(send).toHaveBeenCalledTimes(1);
    n = 1;
    now += 200;
    p.screen("abc123");
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    now += 5000;
    p.screen("abc123");
    await new Promise((r) => setTimeout(r, 20));
    expect(read).toHaveBeenCalledTimes(3);
    // herdr 칸은 화면 소식이 없다
    p.watch(m(1000, "w1:p1"));
    await new Promise((r) => setTimeout(r, 20));
    expect(read).toHaveBeenCalledTimes(3);
  });
});

describe("CLI 신호 켜기", () => {
  const ask = (home: string, m: object) => {
    const r = answerSignals(CoreToRelay.parse({ cmdId: "c", agent: "gemini", ...m }) as never, { home, env: {}, port: 28899, stateDir: path.join(home, "relay"), now: () => new Date() });
    expect(RelayToCore.safeParse(r).success).toBe(true);
    return r;
  };
  it("보여 준 그 내용일 때만 쓰고, 사용자의 다른 줄은 싣지 않는다. 빼면 원래대로", () => {
    const home = path.join(dir, "home");
    const file = path.join(home, ".gemini/settings.json");
    mkdirSync(path.dirname(file), { recursive: true });
    mkdirSync(path.join(home, "relay"));
    const before = '{\n  "theme": "x",\n  "apiKey": "비밀값"\n}\n';
    writeFileSync(file, before);
    const plan = ask(home, { t: "signals.plan", on: true });
    expect(plan).toMatchObject({ ok: true, state: "off", changes: [{ file: "~/.gemini/settings.json", created: false, removed: [] }] });
    expect(plan.changes![0]!.added.length).toBeGreaterThan(3);
    expect(JSON.stringify(plan)).not.toContain("비밀값");
    expect(readFileSync(file, "utf8")).toBe(before);
    writeFileSync(file, before.replace("x", "y"));
    expect(ask(home, { t: "signals.apply", on: true, token: plan.token }).ok).toBe(false);
    expect(readFileSync(file, "utf8")).toBe(before.replace("x", "y"));
    const again = ask(home, { t: "signals.plan", on: true });
    expect(ask(home, { t: "signals.apply", on: true, token: again.token })).toMatchObject({ ok: true, state: "on", changes: [] });
    const off = ask(home, { t: "signals.plan", on: false });
    expect(ask(home, { t: "signals.apply", on: false, token: off.token })).toMatchObject({ ok: true, state: "off" });
    expect(readFileSync(file, "utf8")).toBe(before.replace("x", "y"));
  });
  it("여러 곳에 더한 줄만 고른다", () => {
    expect(changedLines("a\nb\nc", "a\nX\nb,\nY\nc")).toEqual({ added: ["X", "Y"], removed: [] });
    expect(changedLines(null, "a\n\nb")).toEqual({ added: ["a", "b"], removed: [] });
    expect(changedLines("a\nb", null)).toEqual({ added: [], removed: ["a", "b"] });
  });
});

describe("hook", () => {
  it("Grok 이 돌린 Claude hook 은 받지 않는다. 신호 주소는 어댑터로 넘긴다. 권한 모드를 알린다", async () => {
    const event = vi.fn();
    const mode = vi.fn();
    const s = new HookServer({ event, permRequest: () => {}, permClosed: () => {}, mode }, { holdMs: 1000, cliSignals: { handle: (q, r) => !!q.url?.startsWith("/cli-hooks/") && !!r.writeHead(204).end() } });
    const port = await s.listen(0);
    const post = (url: string, body: object) => fetch(`http://127.0.0.1:${port}${url}`, { method: "POST", headers: { "content-type": "application/json", "x-herdr-pane": "wkabc123:p1" }, body: JSON.stringify(body) });
    await post("/hooks", { hook_event_name: "SessionStart", session_id: "g1", hookEventName: "session_start", sessionId: "g1" });
    expect((await post("/cli-hooks/grok", {})).status).toBe(204);
    expect(event).not.toHaveBeenCalled();
    await post("/hooks", { hook_event_name: "Stop", session_id: "s1", permission_mode: "plan" });
    expect(event.mock.calls[0]![0]).toMatchObject({ sessionId: "s1", pane: "wkabc123:p1" });
    expect(mode).toHaveBeenCalledWith("s1", "plan");
    s.close();
  });
  it("지킴이 칸은 다른 칸으로 바꾸지 않고, herdr 칸이 지킴이 칸으로 바뀌지도 않는다", () => {
    const p = (pane: string) => ({ pane, tabId: null, sessionId: "s1", status: "idle" as const, cwd: null, title: "" });
    expect(currentPane([p("w1:p9")], "s1", "wkabc123:p1")).toBe("wkabc123:p1");
    expect(currentPane([p("wkabc123:p1")], "s1", "w1:p1")).toBe("w1:p1");
    expect(currentPane([p("w1:p9")], "s1", "w1:p1")).toBe("w1:p9");
  });
});

describe("새 세션을 지킴이에서", () => {
  it("openAgent 로 열면 herdr 를 부르지 않고, 이름·첫 요청을 넣는 동안 잠근다. null 이면 herdr 길", async () => {
    const ready = `${"─".repeat(40)}\n❯ \n${"─".repeat(40)}\n`;
    const sent: string[] = [];
    let locked = 0;
    const h = {
      openAgent: vi.fn(async (_o: object): Promise<{ pane: string } | null> => ({ pane: "wkabc123:p1" })),
      hold: () => (locked++, () => void locked--),
      createTab: vi.fn(async () => ({ tabId: "t", pane: "w1:p1" })),
      startClaude: vi.fn(async () => {}),
      closeTab: async () => {}, closeWorkspace: async () => {}, createWorktree: vi.fn(async () => ({ workspace: "wt-0123456789ab", pane: "" })), removeWorktree: vi.fn(async () => {}),
      readVisible: async () => `${ready}Session renamed`,
      agentReady: async () => true,
      sendKeys: async () => {},
    };
    const st = new SessionStarter(h, { send: async (_p: string, t: string) => void sent.push(`${locked}:${t}`) } as never, () => ({}), { readyTimeoutMs: 200, pollMs: 5 });
    expect(await st.start(dir, "일해", "이름", undefined, undefined, "cmd1")).toEqual({ pane: "wkabc123:p1" });
    expect(sent).toEqual(["1:/rename 이름", "1:일해"]);
    expect(locked).toBe(0);
    expect(h.openAgent.mock.calls[0]![0]).toMatchObject({ agent: "claude", label: "이름", key: "cmd1" });
    expect(h.createTab).not.toHaveBeenCalled();
    // worktree: 작업 폴더에서 열고, 못 열면 치운다
    expect(await st.start(dir, undefined, undefined, { branch: "b" })).toMatchObject({ pane: "wkabc123:p1", workspace: "wt-0123456789ab" });
    expect(h.openAgent.mock.calls[1]![0]).toMatchObject({ cwd: expect.stringMatching(/\.momo-worktrees\/b$/), workspace: "b" });
    h.openAgent.mockRejectedValueOnce(new Error("x"));
    await expect(st.start(dir, undefined, undefined, { branch: "b" })).rejects.toThrow();
    expect(h.removeWorktree).toHaveBeenCalledTimes(1);
    h.openAgent.mockResolvedValueOnce(null);
    expect(await st.start(dir)).toEqual({ pane: "w1:p1" });
    expect(h.startClaude).toHaveBeenCalled();
  });
});
