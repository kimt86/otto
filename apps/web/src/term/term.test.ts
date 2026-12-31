// 터미널 화면의 셈·연결·목록(O-120). 약속은 docs/ref/own-terminal.md §3
import { Terminal } from "@xterm/xterm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { decodeTermClient, encodeOutput, encodeSnapshot, encodeTermEvent } from "@otto/shared/shell-wire";
import { NotFoundError } from "../api.ts";
import { ses } from "../cc-screen/test-fixtures.ts";
import type { TermHost, TermInfo } from "./api.ts";
import { fitSize, sameSize, shrinkFont } from "./fit.ts";
import { exitNote, findTerm, forgetCommand, isSshTerm, isTermPane, lastLinkIn, looksSecret, looseTerms, recentCommands, rememberCommand, rememberView, reopenHash, termHash, termState, termSub, termTitle, viewOf } from "./model.ts";
import { axisOf, followX, splitY } from "./pan.ts";
import { quiet } from "./quiet.ts";
import { railRows } from "./rail.tsx";
import { chunks, liveSockets, retryWait, TermSocket, type TermSocketHandlers } from "./socket.ts";
import { TermsStore } from "./use-terms.ts";

const term = (o: Partial<TermInfo> = {}): TermInfo => ({ pane: "wkaa:p1", kind: "shell", agent: null, sessionId: null, label: null, title: "zsh", cwd: "/home/a/api", startedAt: "2026-12-30T00:00:00Z", cols: 80, rows: 24, busy: false, lastOutputAt: null, exited: null, restored: false, locked: false, ...o }) as TermInfo;
const host = (name: string, terms: TermInfo[], available = true): TermHost => ({ host: name, connected: true, available, terms });
const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};
afterEach(() => vi.useRealTimers());

describe("크기", () => {
  const cell = { width: 7, height: 16 };
  it("칸에 들어가는 크기. 숨은 칸은 세지 않는다", () => {
    expect(fitSize({ width: 854, height: 768 }, cell)).toEqual({ cols: 120, rows: 48 });
    expect(fitSize({ width: 0, height: 0 }, cell)).toBeNull();
    expect(fitSize({ width: 60, height: 20 }, cell)).toEqual({ cols: 20, rows: 5 });
  });
  it("다른 화면의 큰 크기는 글자를 줄여 보이고, 11 아래로는 줄이지 않는다. 더 작게 고른 글자는 그대로", () => {
    expect(shrinkFont({ width: 854, height: 768 }, cell, 14, { cols: 100, rows: 30 })).toBe(14);
    expect(shrinkFont({ width: 854, height: 768 }, cell, 14, { cols: 150, rows: 48 })).toBe(11);
    expect(shrinkFont({ width: 374, height: 600 }, cell, 12, { cols: 120, rows: 36 })).toBe(11);
    expect(shrinkFont({ width: 374, height: 600 }, cell, 10, { cols: 120, rows: 36 })).toBe(10);
  });
  it("같은 크기", () => {
    expect(sameSize({ cols: 1, rows: 2 }, { cols: 1, rows: 2 })).toBe(true);
    expect(sameSize(null, { cols: 1, rows: 2 })).toBe(false);
  });
});

describe("밀기", () => {
  it("한 번에 한 방향. 조금 움직인 것은 아직 모른다", () => {
    expect([axisOf(3, 5), axisOf(20, 12), axisOf(-9, 12)]).toEqual([null, "x", "y"]);
  });
  it("올릴 때는 화면 → 지난 줄, 내릴 때는 지난 줄 → 화면", () => {
    expect(splitY(-50, 30, 100, 0)).toEqual({ screen: -30, history: -20 });
    expect(splitY(50, 0, 100, 20)).toEqual({ screen: 30, history: 20 });
    expect(splitY(500, 90, 100, 0)).toEqual({ screen: 10, history: 0 });
  });
  it("커서가 밖이면 따라가고, 왼쪽 끝에서 보이면 왼쪽 끝", () => {
    expect(followX(10, 6, 200, 374)).toBe(0);
    expect(followX(80, 6, 0, 374)).toBe(80 * 6 + 24 - 374);
    expect(followX(80, 6, 200, 374)).toBe(200);
  });
});

describe("이름·상태·목록", () => {
  it("지킴이 칸만 실제 터미널", () => {
    expect([isTermPane("wk1:p1"), isTermPane("w2:p1"), isTermPane(null)]).toEqual([true, false, false]);
    expect(termHash("a", "wk1:p1")).toBe("#/workshop/term/a/wk1%3Ap1");
  });
  it("이름은 붙인 이름 → CLI·명령·셸과 폴더", () => {
    expect(termTitle(term({ label: "배포" }), "터미널")).toBe("배포");
    expect(termTitle(term(), "터미널")).toBe("터미널 · api");
    expect(termTitle(term({ kind: "command", title: "aider" }), "터미널")).toBe("aider · api");
  });
  it("모르는 것은 모름, 셸은 글이 나오는지만", () => {
    expect(termState(term({ busy: true }), undefined)).toBe("busy");
    expect(termState(term(), undefined)).toBe("quiet");
    const a = term({ kind: "agent", agent: "codex", busy: true });
    expect(termState(a, undefined)).toBe("unknown");
    expect(termState(a, { status: "unknown" })).toBe("unknown");
    expect(termState(a, { status: "blocked" })).toBe("ask");
    expect(termState(term({ exited: { at: "", code: 0, signal: null } }), undefined)).toBe("exited");
  });
  it("세션 목록에 있는 Claude 는 두 줄이 되지 않는다", () => {
    const hosts = [host("mbp", [term({ pane: "wk1:p1", kind: "claude", sessionId: "s1" }), term({ pane: "wk2:p1", kind: "claude", sessionId: null }), term({ pane: "wk3:p1" })])];
    const sessions = [ses("s1", "working"), ses("s2", "working", { pane: "wk2:p1" })];
    expect(looseTerms(hosts, sessions).map((r) => r.term.pane)).toEqual(["wk3:p1"]);
    expect(findTerm(hosts, "mbp", "wk3:p1")?.kind).toBe("shell");
    expect(findTerm(hosts, "x", "wk3:p1")).toBeUndefined();
  });
  it("기기 이름은 여럿일 때만", () => {
    const r = { host: "mbp", term: term({ restored: true }) };
    expect(termSub(r, false, "다시 열림")).toBe("~/api · 다시 열림");
    expect(termSub(r, true, "다시 열림")).toContain("mbp · ");
  });
  it("옆 목록: 답을 기다리는 것이 맨 위, 나머지는 새로 연 것 먼저 — 상태가 바뀌어도 자리는 그대로", () => {
    const hosts = [host("b", [term({ pane: "wk9:p1", startedAt: "2026-12-30T05:00:00Z" })])];
    const s = [ses("old", "needs_attention", { startedAt: "2026-12-30T01:00:00Z" }), ses("mid", "working", { startedAt: "2026-12-30T03:00:00Z" }), ses("gone", "ended")];
    const ids = (x: typeof s) => railRows(x, hosts, [], new Map() as never, true, "").map((r) => r.f.id);
    expect(ids(s)).toEqual(["mbp/old", "term:b/wk9:p1", "mbp/mid"]);
    expect(ids([s[0]!, { ...s[1]!, state: "waiting_input" }, s[2]!])).toEqual(ids(s));
  });
});

describe("로그인 주소 찾기", () => {
  const l = (text: string, wrapped = false) => ({ text, wrapped });
  const U = "https://claude.com/cai/oauth/authorize?code=true&client_id=aaaa&state=bbbb_cccc";
  it("접힌 줄과 프로그램이 폭에 맞춰 끊은 줄을 잇는다", () => {
    expect(lastLinkIn([l("Opening browser… visit:"), l(U.slice(0, 40)), l(U.slice(40), true), l("Paste code here if prompted > ")], 40)).toBe(U);
    expect(lastLinkIn([l(U.slice(0, 40)), l(U.slice(40)), l(""), l("Paste code here")], 40)).toBe(U);
    expect(lastLinkIn([l(`Visit ${U}.`), l("then")], 200)).toBe(U);
  });
  it("마지막 것을 고르고, 그 기기 안으로 가는 주소와 http 는 뺀다", () => {
    expect(lastLinkIn([l("https://a.example.com/x"), l("https://auth.example.com/device"), l("https://localhost:1455/cb http://b.example.com")], 80)).toBe("https://auth.example.com/device");
    expect(lastLinkIn([l("$ ls")], 80)).toBeNull();
  });
});

describe("이 브라우저의 기억", () => {
  it("보기는 세션마다", () => {
    const s = memory();
    expect(viewOf("a/1", s)).toBeNull();
    rememberView("a/1", "term", s);
    expect([viewOf("a/1", s), viewOf("a/2", s)]).toEqual(["term", null]);
  });
  it("친 명령은 기기마다 최근 것부터 여덟, 지울 수 있다", () => {
    const s = memory();
    for (let i = 0; i < 10; i++) rememberCommand("a", `run ${i}`, s);
    rememberCommand("a", "run 5", s);
    expect(recentCommands("a", s).slice(0, 2)).toEqual(["run 5", "run 9"]);
    expect(recentCommands("a", s)).toHaveLength(8);
    expect(recentCommands("b", s)).toEqual([]);
    forgetCommand("a", "run 5", s);
    expect(recentCommands("a", s)).not.toContain("run 5");
  });
  it("비밀처럼 보이는 명령은 기억하지 않는다", () => {
    const s = memory();
    const bad = ["OPENAI_KEY=abc codex", "tool --api-key x", "mysql -phunter2", "git clone https://u:pw@example.com/r", `x ${"a1".repeat(16)}`, "curl -H 'Authorization: x'", "tool --token=1"];
    for (const c of bad) rememberCommand("a", c, s);
    expect(bad.filter((c) => !looksSecret(c))).toEqual([]);
    expect(recentCommands("a", s)).toEqual([]);
    expect(["aider --model sonnet", "npm run dev", "htop", "python3 -m http.server"].filter(looksSecret)).toEqual([]);
  });
});

describe("되묻는 말", () => {
  const answers = async (text: string) => {
    const t = new Terminal({ allowProposedApi: true });
    const out: string[] = [];
    t.onData((d) => out.push(d));
    quiet(t as never);
    await new Promise<void>((r) => t.write(text, r));
    return out.join("");
  };
  it("터미널이 아무 답도 하지 않는다", async () => {
    expect(await answers("\x1b[c\x1b[>c\x1b[=c\x1b[5n\x1b[6n\x1b[?6n\x1b[4$p\x1b[?2026$p\x1b[>q\x1bP$qm\x1b\\\x1b]10;?\x07\x1b]11;?\x07\x1b]4;1;?\x07")).toBe("");
  });
});

// ── 연결 ──
class FakeWs {
  static made: FakeWs[] = [];
  readyState = 0;
  bufferedAmount = 0;
  binaryType = "";
  sent: (string | Uint8Array)[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  readonly url: string;
  constructor(url: string) {
    this.url = url;
    FakeWs.made.push(this);
  }
  send(d: string | Uint8Array) {
    this.sent.push(d);
  }
  close() {
    this.readyState = 3;
    this.onclose?.();
  }
  up() {
    this.readyState = 1;
    this.onopen?.();
  }
  get(b: Uint8Array) {
    this.onmessage?.({ data: b.slice().buffer });
  }
  inputs() {
    return this.sent
      .filter((x): x is Uint8Array => typeof x !== "string")
      .map((x) => decodeTermClient(x))
      .map((f) => (f?.t === "input" ? new TextDecoder().decode(f.data) : `<${f?.t}>`));
  }
}
const joined = async () => {
  vi.stubGlobal("location", { protocol: "https:", host: "otto.test" });
  const log: string[] = [];
  const h: TermSocketHandlers = {
    onReady: (v) => log.push(`ready ${v}`),
    onState: (s) => log.push(`state ${s.cols}x${s.rows} ${s.locked}`),
    onSnapshot: (s, d) => log.push(`snap ${s.cols}x${s.rows} ${new TextDecoder().decode(d)}`),
    onOutput: (d) => log.push(`out ${new TextDecoder().decode(d)}`),
    onExit: (c, s, closed) => log.push(`exit ${c} ${s}${closed ? " 닫음" : ""}`),
    onClosed: (r, again) => log.push(`closed ${r} ${again}`),
  };
  const c = new TermSocket(h);
  await c.connect("a", "wk1:p1", async () => ({ cols: 80, rows: 24, view: false, scrollback: 5000 }), FakeWs as never, async () => ({ token: "t", path: "/api/cc/terms/ws" }));
  const ws = FakeWs.made.at(-1)!;
  ws.up();
  return { c, ws, log };
};

describe("연결", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("표는 주소가 아니라 첫 메시지에 싣고, 온 프레임을 차례대로 넘긴다", async () => {
    const { c, ws, log } = await joined();
    expect(ws.url).not.toContain("t=");
    expect(JSON.parse(ws.sent[0] as string)).toEqual({ token: "t", cols: 80, rows: 24, view: false, scrollback: 5000 });
    const enc = new TextEncoder();
    ws.get(encodeTermEvent({ t: "ready", pane: "wk1:p1", view: false }));
    ws.get(encodeTermEvent({ t: "state", view: false, cols: 80, rows: 24, locked: true }));
    ws.get(encodeSnapshot(80, 24, enc.encode("화면")));
    ws.get(encodeOutput(enc.encode("글")));
    ws.get(encodeTermEvent({ t: "exit", code: 3, signal: null }));
    ws.close();
    expect(log).toEqual(["ready false", "state 80x24 true", "snap 80x24 화면", "out 글", "exit 3 null"]);
    c.close();
    const b = await joined();
    b.ws.get(encodeTermEvent({ t: "exit", code: 1, signal: null, closed: true }));
    expect(b.log).toEqual(["exit 1 null 닫음"]);
    b.c.close();
  });
  it("까닭 없이 끊기면 다시 붙을 것으로, 없는 칸은 아닌 것으로 알린다", async () => {
    const a = await joined();
    a.ws.close();
    expect(a.log).toEqual(["closed null true"]);
    const b = await joined();
    b.ws.get(encodeTermEvent({ t: "closed", reason: "없음", retry: false }));
    b.ws.close();
    expect(b.log).toEqual(["closed 없음 false"]);
  });
  it("끊긴 동안 친 것은 버린다 — 다시 붙었을 때 한꺼번에 들어가지 않게", async () => {
    const { c, ws } = await joined();
    c.input("a");
    ws.close();
    c.input("rm -rf x\r");
    expect(ws.inputs()).toEqual(["a"]);
  });
  it("큰 붙여넣기는 밀리면 쉬었다 보내고, 뒤에 친 것이 앞지르지 않는다", async () => {
    const { c, ws } = await joined();
    vi.useFakeTimers();
    const big = "가🙂b".repeat(40_000);
    ws.bufferedAmount = 1_000_000;
    c.input(big);
    c.input("끝");
    expect(ws.inputs()).toEqual([]);
    ws.bufferedAmount = 0;
    vi.advanceTimersByTime(50);
    expect(ws.inputs().join("")).toBe(`${big}끝`);
    c.close();
  });
  it("닫으면 소켓이 남지 않는다", async () => {
    const before = liveSockets();
    const { c } = await joined();
    expect(liveSockets()).toBe(before + 1);
    c.close();
    expect(liveSockets()).toBe(before);
  });
  it("나누기는 짝 글자를 가르지 않고, 다시 붙기는 1초부터 15초까지", () => {
    expect(chunks("a🙂b", 2)).toEqual(["a", "🙂", "b"]);
    expect([0, 1, 2, 3, 4, 9].map(retryWait)).toEqual([1000, 2000, 4000, 8000, 15000, 15000]);
  });
});

describe("터미널 목록 읽기", () => {
  it("몰려온 소식은 한 번으로 묶고, 보는 화면이 없으면 읽지 않는다", async () => {
    vi.useFakeTimers();
    const read = vi.fn(async () => ({ hosts: [host("a", [])] }));
    const s = new TermsStore(read);
    s.refresh();
    await vi.advanceTimersByTimeAsync(1000);
    expect(read).toHaveBeenCalledTimes(0);
    const off = s.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(0);
    for (let i = 0; i < 20; i++) s.refresh();
    await vi.advanceTimersByTimeAsync(1000);
    expect(read).toHaveBeenCalledTimes(2);
    off();
  });
  it("못 읽어도 마지막에 읽은 것을 둔다. 터미널을 모르는 옛 core 는 빈 목록", async () => {
    let fail: Error | null = null;
    const s = new TermsStore(async () => {
      if (fail) throw fail;
      return { hosts: [host("a", [term()])] };
    });
    s.subscribe(() => {});
    await s.load();
    fail = new Error("net");
    await s.load();
    expect(s.get().hosts[0]?.terms).toHaveLength(1);
    const old = new TermsStore(async () => Promise.reject(new NotFoundError("x")));
    await old.load();
    expect(old.get()).toEqual({ hosts: [], loaded: true });
  });
});

describe("끝난 터미널", () => {
  it("닫은 것과 exit 로 끝난 셸은 코드를 보이지 않는다", () => {
    for (const code of [0, 1, 127, null]) expect(exitNote(code, null, false)).toBeNull();
    expect(exitNote(null, "SIGHUP", false)).toBeNull();
  });
  it("죽은 것은 신호를, 끊긴 ssh 는 255 를 보인다", () => {
    expect(exitNote(null, "SIGKILL", false)).toEqual({ signal: "SIGKILL" });
    expect(exitNote(255, null, true)).toEqual({ code: 255 });
    expect(exitNote(1, null, true)).toBeNull();
    expect(exitNote(255, null, false)).toBeNull();
  });
  it("ssh 칸은 그 기기로 다시 열고, 나머지는 그 자리의 셸을 연다", () => {
    expect(reopenHash(term({ kind: "command", machine: "m_abcdefghij" }))).toBe("#/workshop/machines/m_abcdefghij/ssh");
    expect(reopenHash(term({ kind: "command", machine: "tailnet:laptop" }))).toBe("#/tools/remote/laptop/ssh");
    // 이 맥, 설치한 기기의 셸, 직접 적은 명령
    for (const x of [term({ machine: "self" }), term({ machine: "m_abcdefghij" }), term({ kind: "command" }), undefined]) {
      expect(reopenHash(x)).toBeNull();
      expect(isSshTerm(x)).toBe(false);
    }
  });
});
