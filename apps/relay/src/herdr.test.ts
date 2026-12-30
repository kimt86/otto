// herdr 워크스페이스 이름(W4). 가짜 herdr 소켓 서버가 실제 응답 모양(2026-10-22 `herdr agent list`·`herdr workspace list`·
// events.subscribe, herdr 0.7.5 protocol 17 — 읽기만 해서 본뜸)을 그대로 돌려준다. 운영 herdr 에는 아무것도 쓰지 않는다.
import { mkdtempSync, rmSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import type { HerdrPane } from "@otto/shared";
import { afterEach, describe, expect, it } from "vitest";
import { cleanWorkspaceLabel, currentPane, HerdrClient, pickWorkspace, toPane, workspaceLabels } from "./herdr.ts";
import type { TerminalUpdate } from "./terminal.ts";

// 실제 응답에서 두 워크스페이스만 남김(값·필드 모양 그대로)
const AGENTS = [
  {
    agent: "claude",
    agent_session: { agent: "claude", kind: "id", source: "herdr:claude", value: "94f9ee7f-1d45-47c2-b3ca-8c4f9d3252c0" },
    agent_status: "working",
    cwd: "/Users/tkuser/Projects/momo",
    focused: false,
    foreground_cwd: "/Users/tkuser/Projects/momo",
    pane_id: "w8:p1",
    revision: 421,
    state_change_seq: 1630,
    tab_id: "w8:t1",
    terminal_id: "term_65e3f8e9e8e7f28",
    terminal_title: "◐ main",
    terminal_title_stripped: "◐ main",
    workspace_id: "w8",
  },
  {
    agent: "claude",
    agent_session: { agent: "claude", kind: "id", source: "herdr:claude", value: "4a78a92b-378a-478a-87ea-c5a74a764945" },
    agent_status: "idle",
    cwd: "/Users/tkuser/Projects/nanalog",
    focused: true,
    foreground_cwd: "/Users/tkuser/Projects/nanalog",
    pane_id: "w1P:p1",
    revision: 4,
    state_change_seq: 1616,
    tab_id: "w1P:t1",
    terminal_id: "term_65e5cfc78ed865c",
    terminal_title: "✳ main",
    terminal_title_stripped: "main",
    workspace_id: "w1P",
  },
  {
    // 세션 ID 를 아직 모르는 pane(실제 응답의 wakka-bot 처럼 agent_session 이 없음)
    agent: "claude",
    agent_status: "done",
    cwd: "/Users/tkuser/Projects/wakka-bot",
    focused: false,
    foreground_cwd: "/Users/tkuser/Projects/wakka-bot",
    pane_id: "w1Q:p1",
    revision: 10,
    state_change_seq: 1625,
    tab_id: "w1Q:t1",
    terminal_id: "term_65e5cff0d283d5d",
    terminal_title: "✳ main",
    terminal_title_stripped: "main",
    workspace_id: "w1Q",
  },
];

const workspace = (id: string, label: string, n: number) => ({
  active_tab_id: `${id}:t1`,
  agent_status: "idle",
  focused: false,
  label,
  number: n,
  pane_count: 1,
  tab_count: 1,
  workspace_id: id,
});

/** 가짜 herdr: 줄 단위 JSON 요청에 답하고, 구독 연결에는 이벤트를 밀어 넣을 수 있다 */
class FakeHerdr {
  readonly dir = mkdtempSync(path.join(os.tmpdir(), "otto-herdr-"));
  readonly sock = path.join(this.dir, "h.sock");
  labels: Record<string, string> = { w8: "momo", w1P: "nanalog", w1Q: "wakka-bot" };
  workspaceListFails = false;
  /** 이 구독 종류가 들어 있으면 거절(옛 herdr 흉내) */
  rejectSub: string | null = null;
  /** 워크스페이스 작업 폴더(실제 응답: git 저장소에서 연 momo 만 worktree 가 있음) */
  checkouts: Record<string, string> = { w8: "/Users/tkuser/Projects/momo" };
  readonly calls: string[] = [];
  /** 탭·워크스페이스 만들기 요청의 params */
  readonly created: { method: string; params: unknown }[] = [];
  readonly subRequests: string[][] = [];
  private subs: net.Socket[] = [];
  private readonly server: net.Server;

  constructor() {
    this.server = net.createServer((c) => {
      let buf = "";
      c.on("data", (d) => {
        buf += d.toString("utf8");
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const req = JSON.parse(buf.slice(0, i)) as { id: string; method: string; params: { subscriptions?: { type: string }[] } };
          buf = buf.slice(i + 1);
          this.calls.push(req.method);
          this.answer(c, req);
        }
      });
      c.on("error", () => {});
    });
  }

  listen(): Promise<void> {
    return new Promise((res) => this.server.listen(this.sock, res));
  }

  private answer(c: net.Socket, req: { id: string; method: string; params: { subscriptions?: { type: string }[] } }) {
    const reply = (result: unknown) => c.write(`${JSON.stringify({ id: req.id, result })}\n`);
    if (req.method === "agent.list") return reply({ agents: AGENTS });
    if (req.method === "workspace.list") {
      if (this.workspaceListFails) return c.write(`${JSON.stringify({ id: req.id, error: { code: "internal", message: "boom" } })}\n`);
      return reply({
        type: "workspace_list",
        workspaces: Object.entries(this.labels).map(([id, l], n) => ({
          ...workspace(id, l, n + 1),
          ...(this.checkouts[id] ? { worktree: { checkout_path: this.checkouts[id], is_linked_worktree: false, repo_key: `${this.checkouts[id]}/.git`, repo_name: l, repo_root: this.checkouts[id] } } : {}),
        })),
      });
    }
    if (req.method === "tab.create" || req.method === "workspace.create") {
      this.created.push({ method: req.method, params: req.params });
      const ws = (req.params as { workspace_id?: string }).workspace_id ?? "w2A";
      const tab = { tab_id: `${ws}:t9`, workspace_id: ws };
      const root_pane = { pane_id: `${ws}:p9`, tab_id: `${ws}:t9`, workspace_id: ws };
      if (req.method === "tab.create") return reply({ type: "tab_created", tab, root_pane });
      return reply({ type: "workspace_created", workspace: workspace(ws, "x", 9), tab, root_pane });
    }
    if (req.method === "events.subscribe") {
      const types = (req.params.subscriptions ?? []).map((s) => s.type);
      this.subRequests.push(types);
      if (this.rejectSub && types.includes(this.rejectSub)) {
        return c.write(`${JSON.stringify({ id: req.id, error: { code: "invalid_params", message: `unknown subscription ${this.rejectSub}` } })}\n`);
      }
      this.subs.push(c);
      return reply({ type: "subscription_started" });
    }
    c.write(`${JSON.stringify({ id: req.id, error: { code: "unknown_method", message: req.method } })}\n`);
  }

  /** 구독한 연결 모두에 이벤트({event, data} — 실제 모양) */
  emit(event: string, data: Record<string, unknown>) {
    for (const s of this.subs) s.write(`${JSON.stringify({ data: { type: event, ...data }, event })}\n`);
  }

  get subscribers() {
    return this.subs.length;
  }

  close() {
    for (const s of this.subs) s.destroy();
    this.server.close();
    rmSync(this.dir, { recursive: true, force: true });
  }
}

const fakes: FakeHerdr[] = [];
const stops: (() => void)[] = [];
afterEach(() => {
  for (const s of stops.splice(0)) s();
  for (const f of fakes.splice(0)) f.close();
});

async function setup() {
  const f = new FakeHerdr();
  fakes.push(f);
  await f.listen();
  return { f, client: new HerdrClient(f.sock) };
}

async function until(cond: () => boolean, ms = 2000) {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("기다리다 시간 초과");
    await new Promise((r) => setTimeout(r, 10));
  }
}

function subscribe(client: HerdrClient, retryMs = 50) {
  const got: TerminalUpdate[] = [];
  let connected = 0;
  stops.push(client.subscribe({ onUpdate: (u) => got.push(u), onConnected: () => connected++, onDisconnected: () => {} }, retryMs));
  return { got, connected: () => connected };
}

describe("새 세션을 넣을 워크스페이스", () => {
  const ws = [
    { workspace_id: "w8", label: "momo", number: 1, worktree: { checkout_path: "/Users/a/Projects/momo" } },
    { workspace_id: "w1R", label: "acmeco", number: 4 },
    { workspace_id: "w1V", label: "Soom", number: 7 },
  ];
  it("작업 폴더가 같은 곳 → 이름이 폴더 이름과 같은 곳(대소문자 무시) → 작업 폴더의 하위 폴더 → 없음", () => {
    expect(pickWorkspace("/Users/a/Projects/momo", ws)).toBe("w8");
    expect(pickWorkspace("/Users/a/Projects/momo/", ws)).toBe("w8");
    expect(pickWorkspace("/Users/a/Projects/acmeco", ws)).toBe("w1R");
    expect(pickWorkspace("/Users/a/Projects/soom", ws)).toBe("w1V");
    expect(pickWorkspace("/Users/a/Projects/momo/apps/web", ws)).toBe("w8");
    expect(pickWorkspace("/Users/a/Projects/momo-old", ws)).toBeNull();
    expect(pickWorkspace("/Users/a/Projects/nanalog", ws)).toBeNull();
  });
  it("작업 폴더 일치가 이름 일치보다 먼저, 같은 조건이 여럿이면 번호가 앞인 것, 바로가기 경로는 실제 경로로", () => {
    const two = [
      { workspace_id: "w9", label: "momo", number: 9 },
      { workspace_id: "w3", label: "다른 이름", number: 3, worktree: { checkout_path: "/link/momo" } },
      { workspace_id: "w2", label: "momo", number: 2 },
    ];
    expect(pickWorkspace("/Users/a/Projects/momo", two, (p) => p.replace("/link", "/Users/a/Projects"))).toBe("w3");
    expect(pickWorkspace("/Users/a/Projects/momo", two)).toBe("w2");
  });
});

describe("hook 의 pane → 지금 pane", () => {
  const pane = (p: string, sessionId: string | null) => ({ pane: p, sessionId, status: "working", cwd: "/p/momo", title: "x", tabId: null }) as HerdrPane;
  it("창을 다른 워크스페이스로 옮겨(pane.move) hook 의 pane 이 herdr 에 없으면 같은 세션의 지금 pane(10-27 g2-plugin w1R:p2 → w8:p3)", () => {
    expect(currentPane([pane("w8:p1", "main"), pane("w8:p3", "g2")], "g2", "w1R:p2")).toBe("w8:p3");
  });
  it("hook 의 pane 이 살아 있으면 그대로(다른 세션 ID 가 보여도 — /clear 직후 herdr 가 늦음), 모르는 세션·pane 없음도 그대로", () => {
    expect(currentPane([pane("w1:p1", "old"), pane("w2:p1", "new")], "new", "w1:p1")).toBe("w1:p1");
    expect(currentPane([pane("w8:p1", "main")], "g2", "w1R:p2")).toBe("w1R:p2");
    expect(currentPane([pane("w8:p3", "g2")], "g2", null)).toBeNull();
  });
});

describe("워크스페이스 이름 정리", () => {
  it("앞뒤 공백을 떼고, 빈 글은 없음, 100자까지", () => {
    expect(cleanWorkspaceLabel("  momo ")).toBe("momo");
    expect(cleanWorkspaceLabel("   ")).toBeUndefined();
    expect(cleanWorkspaceLabel(null)).toBeUndefined();
    expect(cleanWorkspaceLabel("가".repeat(150))).toHaveLength(100);
    expect(workspaceLabels({ workspaces: [{ workspace_id: "w1", label: " a " }, { workspace_id: "w2", label: "" }, { label: "x" }] })).toEqual(new Map([["w1", "a"]]));
  });

  it("toPane: workspace_id 의 이름을 붙이고, 모르면 빼 둔다", () => {
    const labels = new Map([["w8", "momo"]]);
    expect(toPane(AGENTS[0]!, labels)).toEqual({
      pane: "w8:p1",
      tabId: "w8:t1",
      sessionId: "94f9ee7f-1d45-47c2-b3ca-8c4f9d3252c0",
      status: "working",
      cwd: "/Users/tkuser/Projects/momo",
      title: "main",
      workspace: "momo",
    });
    expect(toPane(AGENTS[1]!, labels)).not.toHaveProperty("workspace");
    expect(toPane(AGENTS[1]!)).not.toHaveProperty("workspace");
  });
});

describe("새 탭 넣을 곳 (가짜 herdr, 실제 응답 모양)", () => {
  it("그 폴더의 워크스페이스에 탭을 연다 — herdr 가 보고 있는 워크스페이스가 아니라(10-27 g2-plugin 이 acmeco 에 들어간 일)", async () => {
    const { f, client } = await setup();
    f.labels = { w8: "momo", w1R: "acmeco" };
    expect(await client.createTab("/Users/tkuser/Projects/momo", "momo")).toEqual({ tabId: "w8:t9", pane: "w8:p9" });
    expect(f.created).toEqual([{ method: "tab.create", params: { workspace_id: "w8", cwd: "/Users/tkuser/Projects/momo", label: "momo", focus: false } }]);
  });
  it("맞는 워크스페이스가 없으면 그 폴더로 새 워크스페이스(newWorkspace), 닫기는 workspace.close", async () => {
    const { f, client } = await setup();
    expect(await client.createTab("/Users/tkuser/Projects/serve-time", "serve-time")).toEqual({ tabId: "w2A:t9", pane: "w2A:p9", newWorkspace: "w2A" });
    expect(f.created).toEqual([{ method: "workspace.create", params: { cwd: "/Users/tkuser/Projects/serve-time", label: "serve-time", focus: false } }]);
  });
});

describe("herdr 워크스페이스 이름 (가짜 herdr, 실제 응답 모양)", () => {
  it("list(): workspace.list 의 label 을 workspace_id 로 묶어 pane 에 붙인다", async () => {
    const { client } = await setup();
    const panes = await client.list();
    expect(panes.map((p) => [p.pane, p.workspace, p.title, p.sessionId])).toEqual([
      ["w8:p1", "momo", "main", "94f9ee7f-1d45-47c2-b3ca-8c4f9d3252c0"],
      ["w1P:p1", "nanalog", "main", "4a78a92b-378a-478a-87ea-c5a74a764945"],
      ["w1Q:p1", "wakka-bot", "main", null],
    ]);
  });

  it("list() 는 부를 때마다 이름을 새로 읽는다(이벤트를 놓쳐도 1분 스냅숏이 맞춘다)", async () => {
    const { f, client } = await setup();
    expect((await client.list())[0]!.workspace).toBe("momo");
    f.labels.w8 = "모모 서버";
    expect((await client.list())[0]!.workspace).toBe("모모 서버");
  });

  it("workspace.list 가 실패하면 전에 읽은 이름을 그대로 쓰고 pane 목록은 보낸다", async () => {
    const { f, client } = await setup();
    await client.list();
    f.workspaceListFails = true;
    f.labels.w8 = "바뀐 이름";
    const panes = await client.list();
    expect(panes).toHaveLength(3);
    expect(panes[0]!.workspace).toBe("momo");
  });

  it("이름 바뀜: workspace_renamed 가 오면 다시 읽으라는 신호, 다시 읽은 뒤 pane_updated 에 새 이름", async () => {
    const { f, client } = await setup();
    await client.list();
    const { got, connected } = subscribe(client);
    await until(() => connected() === 1);
    expect(f.subRequests[0]).toEqual(["pane.updated", "pane.closed", "pane.exited", "workspace.created", "workspace.updated", "workspace.renamed", "workspace.closed"]);

    // herdr workspace rename w8 "모모 서버" 를 흉내
    f.labels.w8 = "모모 서버";
    f.emit("workspace_renamed", { workspace_id: "w8", label: "모모 서버" });
    await until(() => got.some((u) => u.kind === "workspaces"));

    // relay(main.ts)는 이때 스냅숏을 다시 보낸다 → list() 가 새 이름
    expect((await client.list()).find((p) => p.pane === "w8:p1")!.workspace).toBe("모모 서버");
    f.emit("pane_updated", { pane: AGENTS[0] });
    await until(() => got.some((u) => u.kind === "pane"));
    const p = got.find((u) => u.kind === "pane");
    expect(p?.kind === "pane" && p.pane.workspace).toBe("모모 서버");
  });

  it("구독 직후 다시 오는 옛 workspace_created 의 label 은 믿지 않는다(목록이 이긴다)", async () => {
    const { f, client } = await setup();
    const { got, connected } = subscribe(client);
    await until(() => connected() === 1);
    // 실제로 본 것: 지금 목록은 w1P=nanalog 인데 다시 온 이벤트는 다른 label
    f.emit("workspace_created", { workspace: workspace("w1P", "acmeco", 5) });
    await until(() => got.length === 1);
    expect(got[0]).toEqual({ kind: "workspaces" });
    expect((await client.list()).find((p) => p.pane === "w1P:p1")!.workspace).toBe("nanalog");
  });

  it("워크스페이스 구독을 거절하는 herdr 면 빼고 다시 구독한다(pane 소식은 계속)", async () => {
    const { f, client } = await setup();
    f.rejectSub = "workspace.renamed";
    const { got, connected } = subscribe(client);
    await until(() => connected() === 1);
    expect(f.subRequests).toHaveLength(2);
    expect(f.subRequests[1]).toEqual(["pane.updated", "pane.closed", "pane.exited"]);
    f.emit("pane_updated", { pane: AGENTS[1] });
    await until(() => got.length === 1);
    expect(got[0]!.kind).toBe("pane");
  });
});

describe("다른 에이전트 칸(O-55)", () => {
  it("toAgentPane 은 Claude 가 아닌 에이전트만, toPane 은 Claude 만 — 한 칸을 둘이 함께 내지 않는다", async () => {
    const { toAgentPane } = await import("./herdr.ts");
    const agy = { agent: "agy", agent_status: "blocked", cwd: "/tmp/x", pane_id: "w2:p1", tab_id: "w2:t1", terminal_title: "◐ agy", workspace_id: "w2" };
    expect(toAgentPane(agy, new Map([["w2", "scratch"]]))).toEqual({ pane: "w2:p1", tabId: "w2:t1", agent: "agy", status: "blocked", cwd: "/tmp/x", title: "agy", workspace: "scratch" });
    expect(toPane(agy)).toBeNull();
    expect(toAgentPane(AGENTS[0]!)).toBeNull();
    expect(toAgentPane({ agent: null, pane_id: "w2:p2" })).toBeNull();
    expect(toAgentPane({ agent: "Weird Name", pane_id: "w2:p3" })).toBeNull();
  });
});
