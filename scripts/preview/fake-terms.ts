// 터미널 화면(O-120) 미리 보기·재는 시험용 가짜 서버. 진짜 relay·지킴이 없이 docs/ref/own-terminal.md §3 의 약속대로 답한다. 배포에 쓰지 않는다.
//   node scripts/preview/fake-terms.ts --port 28840 --core 28841 [--scene many|one|empty|old]
// 앞에서 터미널·세션·소식만 가로채고 나머지는 뒤의 미리 보기 core(임시 데이터)로 넘긴다.
// 셸 흉내는 줄 편집기 하나다. 아는 명령: flood N · size C R · lock · drop · gone · exit N · ask · osc · link · cjk · kill(신호로 끝남)
import { createServer, request, type IncomingMessage, type ServerResponse } from "node:http";
import { createRequire } from "node:module";
import type { TermInfo } from "../../packages/shared/src/index.ts";
import { decodeTermClient, encodeOutput, encodeSnapshot, encodeTermEvent, TERM_WS_PATH, type TermWireEvent } from "../../packages/shared/src/shell-wire.ts";

const { WebSocketServer } = createRequire(new URL("../../apps/core/package.json", import.meta.url))("ws") as { WebSocketServer: new (o: { noServer: true }) => WsServer };
interface Ws {
  send(d: Uint8Array): void;
  close(code?: number): void;
  readyState: number;
  bufferedAmount: number;
  on(e: "message", f: (d: Buffer, binary: boolean) => void): void;
  on(e: "close", f: () => void): void;
}
interface WsServer {
  handleUpgrade(q: IncomingMessage, s: unknown, h: Buffer, f: (w: Ws) => void): void;
}

const arg = (name: string, or: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1]! : or;
};
const PORT = Number(arg("port", "28840"));
const CORE = Number(arg("core", "28841"));
const SCENE = arg("scene", "many");

const enc = new TextEncoder();
const NOW = Date.now();
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const HOSTS = SCENE === "one" ? ["demo-studio"] : ["demo-studio", "demo-linux", "build-box"];
let serial = 0;
const paneId = () => `wk${String(1_000_000_000 + serial++)}:p1`;

interface View {
  ws: Ws;
  view: boolean;
  paused: boolean;
}

class Pane {
  readonly host: string;
  readonly info: TermInfo;
  readonly views = new Set<View>();
  private log = "";
  private line = "";
  private esc = false;
  private flood: ReturnType<typeof setInterval> | null = null;
  constructor(host: string, o: Partial<TermInfo>, hello = "") {
    this.host = host;
    this.info = { pane: paneId(), kind: "shell", agent: null, sessionId: null, label: null, title: "zsh", cwd: "/Users/demo/Projects/otto-ui", startedAt: ago(serial * 7), cols: 120, rows: 36, busy: false, lastOutputAt: ago(1), exited: null, restored: false, locked: false, ...o } as TermInfo;
    this.log = hello;
    if (this.info.kind !== "claude" && this.info.kind !== "agent" && !this.info.exited) this.log += this.prompt();
  }
  private prompt = () => `\x1b[32mdemo\x1b[0m:\x1b[34m${this.info.cwd?.split("/").pop() ?? "~"}\x1b[0m$ `;
  all(e: TermWireEvent) {
    for (const v of this.views) v.ws.send(encodeTermEvent(e));
  }
  state(v: View) {
    v.ws.send(encodeTermEvent({ t: "state", view: v.view, cols: this.info.cols, rows: this.info.rows, locked: this.info.locked }));
  }
  states() {
    for (const v of this.views) this.state(v);
  }
  snap(v: View) {
    v.ws.send(encodeSnapshot(this.info.cols, this.info.rows, enc.encode(this.log)));
  }
  size(cols: number, rows: number) {
    if (cols === this.info.cols && rows === this.info.rows) return;
    Object.assign(this.info, { cols, rows });
    this.states();
  }
  out(s: string) {
    this.log = (this.log + s).slice(-2_000_000);
    const b = encodeOutput(enc.encode(s));
    for (const v of this.views) v.ws.send(b);
  }
  end(code: number | null, signal: string | null) {
    if (this.flood) clearInterval(this.flood);
    (this.info as { exited: unknown }).exited = { at: new Date().toISOString(), code, signal };
    this.all({ t: "exit", code, signal });
    for (const v of this.views) v.ws.close(1000);
    this.views.clear();
    news("cc.terms", { host: this.host });
  }
  type(s: string) {
    if (this.info.locked) return;
    received.push(s);
    for (const c of s) {
      if (this.esc) {
        if (/[A-Za-z~\r]/.test(c)) {
          this.esc = false;
          if (c === "\r") this.out("\r\n> ");
        }
        continue;
      }
      if (c === "\x1b") this.esc = true;
      else if (c === "\r") this.enter();
      else if (c === "\x7f") {
        const last = [...this.line].pop();
        if (last) {
          this.line = [...this.line].slice(0, -1).join("");
          const wide = /[\u1100-\ud7a3\u4e00-\u9fff]/.test(last);
          this.out(wide ? "\b\b  \b\b" : "\b \b");
        }
      } else if (c === "\x03") {
        if (this.flood) clearInterval(this.flood);
        this.flood = null;
        this.line = "";
        this.out(`^C\r\n${this.prompt()}`);
      } else if (c >= " ") {
        this.line += c;
        this.out(c);
      }
    }
  }
  private enter() {
    const [cmd = "", a = "", b = ""] = this.line.trim().split(/\s+/);
    const said = this.line;
    this.line = "";
    this.out("\r\n");
    if (cmd === "flood") {
      const n = Number(a) || 10_000;
      let i = 0;
      this.flood = setInterval(() => {
        if ([...this.views].some((v) => v.paused || v.ws.bufferedAmount > 4_000_000)) return;
        let s = "";
        for (let k = 0; k < 2000 && i < n; k++, i++) s += `\x1b[3${i % 7}m${String(i).padStart(7, "0")}\x1b[0m 가나다 the quick brown fox jumps over the lazy dog\r\n`;
        this.out(s);
        if (i >= n) {
          clearInterval(this.flood!);
          this.flood = null;
          this.out(`done ${n}\r\n${this.prompt()}`);
        }
      }, 2);
      return;
    }
    if (cmd === "exit") return this.end(Number(a) || 0, null);
    if (cmd === "kill") return this.end(null, "SIGKILL");
    if (cmd === "size") this.size(Number(a) || 200, Number(b) || 60);
    if (cmd === "lock") {
      this.lock(true);
      setTimeout(() => this.lock(false), (Number(a) || 5) * 1000);
    }
    if (cmd === "drop" || cmd === "gone") {
      this.all({ t: "closed", reason: cmd === "drop" ? "relay restarting" : "no such pane", retry: cmd === "drop" });
      for (const v of this.views) v.ws.close(1000);
      this.views.clear();
    }
    if (cmd === "ask") this.out("\x1b[c\x1b[>c\x1b[6n\x1b[?6n\x1b[5n\x1b[?2026$p\x1b[>q\x1bP$qm\x1b\\\x1b]10;?\x07\x1b]11;?\x07\x1b]4;1;?\x07asked\r\n");
    if (cmd === "osc") this.out(`\x1b]52;c;${Buffer.from("stolen").toString("base64")}\x07osc\r\n`);
    if (cmd === "link") this.out("https://example.com/docs \x1b]8;;https://example.com/real\x1b\\shown text\x1b]8;;\x1b\\ \x1b]8;;javascript:alert(1)\x1b\\bad\x1b]8;;\x1b\\\r\n");
    if (cmd === "cjk") this.out("한글과 English 섞임 | 이모지 🙂 | 漢字\r\n│가나다라│\r\n│abcdefgh│\r\n");
    if (cmd === "snap") for (const v of this.views) this.snap(v);
    if (cmd === "len") this.out(`${said.length}\r\n`);
    this.out(this.prompt());
  }
  lock(on: boolean) {
    this.info.locked = on;
    this.states();
  }
}

// ── 장면 ──
const panes: Pane[] = [];
const received: string[] = [];
const add = (host: string, o: Partial<TermInfo>, hello?: string) => {
  const p = new Pane(host, o, hello);
  panes.push(p);
  return p;
};
const claudeText = (task: string) =>
  `\x1b[1mClaude Code\x1b[0m \x1b[90m/Users/demo/Projects/otto-ui\x1b[0m\r\n\r\n\x1b[90m>\x1b[0m ${task}\r\n\r\n\x1b[32m⏺\x1b[0m 파일을 읽고 고칠 곳을 찾았습니다.\r\n\r\n\x1b[32m⏺\x1b[0m \x1b[1mUpdate\x1b[0m(src/list.tsx)\r\n  \x1b[90m⎿\x1b[0m  Updated with 2 additions and 1 removal\r\n       41  \x1b[41m- const rows = all.slice(0, 20);\x1b[0m\r\n       41  \x1b[42m+ const rows = all;\x1b[0m\r\n       42  \x1b[42m+ const many = hosts.length > 1;\x1b[0m\r\n\r\n\x1b[33m✻\x1b[0m Working… \x1b[90m(12s · esc to interrupt)\x1b[0m\r\n\r\n────────────────────────────────────────\r\n> `;
const TASKS = ["기록 화면 시안", "가계부 달력 고치기", "배포 순서 정리", "영문판 글 다듬기", "세션 목록을 여러 기기에서 하나로 보이게 하는 아주 긴 이름의 작업 — 화면 너비를 넘겨도 줄이 깨지지 않는지", "시험 돌리기", "접속 끊김 고치기"];
const STATES = ["needs_attention", "working", "waiting_input", "done", "working", "error", "waiting_input"];
type Row = Record<string, unknown> & { host: string; sessionId: string; pane: string | null; state: string };
const sessions: Row[] = [];
if (SCENE !== "empty" && SCENE !== "old") {
  const n = SCENE === "one" ? 3 : 24;
  for (let i = 0; i < n; i++) {
    const host = HOSTS[i % HOSTS.length]!;
    const sessionId = `0d7e5c1a-6b2f-4c8e-9a11-0000001a${String(i).padStart(4, "0")}`;
    const name = TASKS[i % TASKS.length]! + (i >= TASKS.length ? ` ${i}` : "");
    const p = add(host, { kind: "claude", agent: "claude", sessionId, title: name }, claudeText(name));
    const state = STATES[i % STATES.length]!;
    sessions.push({ host, sessionId, pane: p.info.pane, title: name, name, cwd: "/Users/demo/Projects/otto-ui", workspace: "otto-ui", state, stateAt: ago(3), lastPrompt: name, lastPromptAt: ago(4), lastMessage: "고칠 곳을 찾았습니다.", lastMessageAt: ago(2), lastError: state === "error" ? "API Error: overloaded" : null, viaHerdr: true, startedAt: p.info.startedAt, updatedAt: ago(i * 3), endedAt: null, hostConnected: true, model: "Opus 5.5" });
  }
  add(HOSTS[0]!, {});
  if (SCENE === "many") {
    add("demo-linux", { kind: "agent", agent: "codex", title: "codex", cwd: "/home/demo/api" }, "\x1b[1mCodex\x1b[0m\r\n\r\n> ");
    add("demo-linux", { kind: "agent", agent: "gemini", title: "gemini", cwd: "/home/demo/site" }, "Gemini CLI\r\n\r\n> ");
    add("build-box", { kind: "command", title: "aider --model sonnet", label: "aider", cwd: "/home/demo/api", busy: true });
    add("build-box", { restored: true, cwd: "/srv" });
    add("build-box", { exited: { at: ago(9), code: 1, signal: null }, title: "make", kind: "command", cwd: "/srv" }, "make: *** [all] Error 1\r\n");
  }
}
const CLI_STATUS: Record<string, string> = { codex: "unknown", gemini: "working" };

// ── 소식 ──
const streams = new Set<ServerResponse>();
const news = (type: string, data: unknown) => {
  for (const r of streams) r.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
};

// ── HTTP ──
const tickets = new Map<string, Pane>();
let signalOn = false;
const body = async (q: IncomingMessage) => {
  const parts: Buffer[] = [];
  for await (const c of q) parts.push(c as Buffer);
  return JSON.parse(Buffer.concat(parts).toString() || "{}") as Record<string, never>;
};
const json = (r: ServerResponse, v: unknown, status = 200) => {
  r.writeHead(status, { "content-type": "application/json" });
  r.end(JSON.stringify(v));
};
const pushes = new Map<string, number>();
let livePolls = 0;
const liveOf = (n: number) => ({ busy: true, verb: "Working", elapsedSec: n, tokens: `↓ ${n}`, done: null, suggestion: null, tips: [], waitingAgents: null });
const keys = new Map<string, string>();

async function own(q: IncomingMessage, r: ServerResponse): Promise<boolean> {
  const u = new URL(q.url!, "http://x");
  const at = u.pathname.split("/").slice(1).map(decodeURIComponent);
  const m = q.method!;
  const p = u.pathname;
  if (p === "/api/events") {
    r.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
    r.write("retry: 1000\nevent: ready\ndata: {}\n\n");
    streams.add(r);
    q.on("close", () => streams.delete(r));
    return true;
  }
  // 시험이 부르는 손잡이
  if (p === "/fake/received") return (json(r, received.splice(0)), true);
  if (p === "/fake/state") return (json(r, { sockets: panes.reduce((n, x) => n + x.views.size, 0), livePolls }), true);
  if (p === "/fake/lock") {
    const x = panes.find((y) => y.info.pane === u.searchParams.get("pane"));
    x?.lock(u.searchParams.get("on") === "1");
    return (json(r, { ok: !!x }), true);
  }
  if (p === "/fake/size") {
    const x = panes.find((y) => y.info.pane === u.searchParams.get("pane"));
    x?.size(Number(u.searchParams.get("cols")), Number(u.searchParams.get("rows")));
    return (json(r, { ok: !!x }), true);
  }
  if (p === "/fake/cut") {
    for (const x of panes) for (const v of x.views) (v.ws as unknown as { terminate(): void }).terminate();
    return (json(r, { ok: true }), true);
  }
  if (p === "/fake/live") {
    const s = u.searchParams.get("session")!;
    const n = (pushes.get(s) ?? 0) + 1;
    pushes.set(s, n);
    news("cc.live", { host: u.searchParams.get("host"), sessionId: s, live: liveOf(n * 10) });
    return (json(r, { ok: true }), true);
  }
  if (p === "/api/cc/sessions" && SCENE !== "old") return (json(r, { sessions, hosts: HOSTS.map((name) => ({ name, createdAt: ago(9999), lastConnectedAt: ago(60), lastSeenAt: ago(0), version: "0", connected: true })) }), true);
  if (at[1] === "cc" && at[2] === "sessions" && at[5] === "live") return (livePolls++, json(r, { ...liveOf(1), push: true }), true);
  if (p === "/api/agents/panes") {
    const list = panes.filter((x) => x.info.kind === "agent").map((x) => ({ host: x.host, pane: x.info.pane, tabId: null, agent: x.info.agent, name: x.info.agent === "codex" ? "Codex CLI" : "Gemini CLI", vendor: x.info.agent === "codex" ? "OpenAI" : "Google", status: CLI_STATUS[x.info.agent!] ?? "unknown", cwd: x.info.cwd, title: x.info.title }));
    return (json(r, { panes: list }), true);
  }
  if (p === "/api/agents") return (json(r, { hosts: HOSTS.map((host) => ({ host, connected: true, ready: true, at: ago(1), agents: ["claude", "codex", "gemini"].map((id) => ({ id, installed: true, version: "1.0.0", login: "yes" })) })) }), true);
  if (at[1] === "agents" && at[4] === "signals") {
    const on = m === "POST" ? ((await body(q)) as unknown as { on: boolean }).on : u.searchParams.get("on") === "1";
    const file = "~/.codex/hooks.json";
    const lines = ['"UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "~/.otto-relay/bin/signal codex working" }] }],', '"Stop": [{ "hooks": [{ "type": "command", "command": "~/.otto-relay/bin/signal codex done" }] }]'];
    if (m === "POST") {
      signalOn = on;
      CLI_STATUS.codex = on ? "idle" : "unknown";
      news("cc.agents_updated", { host: at[2] });
      return (json(r, { ok: true, state: on ? "on" : "off", files: [file], changes: [], token: "t2" }), true);
    }
    return (json(r, { ok: true, state: signalOn ? "on" : "off", files: [file], changes: on === signalOn ? [] : [{ file, created: on, deleted: false, added: on ? lines : [], removed: on ? [] : lines }], token: "t1" }), true);
  }
  if (at[1] === "cc" && at[2] === "hosts" && at[4] === "folders") return (json(r, { folders: ["otto-ui", "run-crew", "api", "site"].map((f, i) => ({ path: `/Users/demo/Projects/${f}`, recent: i < 2 })) }), true);
  if (at[1] === "cc" && at[2] === "terms") {
    if (SCENE === "old") return (json(r, { message: "not found" }, 404), true);
    if (m === "GET") return (json(r, { hosts: HOSTS.map((host) => ({ host, connected: true, available: host !== "build-box" || SCENE !== "many" ? true : true, terms: panes.filter((x) => x.host === host).map((x) => x.info) })) }), true);
    const host = at[3]!;
    if (m === "POST" && at.length === 4) {
      const b = (await body(q)) as unknown as { session?: string; cwd?: string; command?: string; label?: string; cols: number; rows: number; key?: string };
      const old = b.key ? keys.get(b.key) : undefined;
      if (old) return (json(r, { ok: true, pane: old }), true);
      const cwd = b.cwd ?? (sessions.find((s) => s.sessionId === b.session)?.cwd as string | undefined) ?? "/Users/demo";
      const x = add(host, { cwd, cols: b.cols, rows: b.rows, startedAt: new Date().toISOString(), ...(b.command ? { kind: "command", title: b.command } : {}) }, b.command ? `demo$ ${b.command}\r\n` : "");
      if (b.key) keys.set(b.key, x.info.pane);
      news("cc.terms", { host });
      return (json(r, { ok: true, pane: x.info.pane }), true);
    }
    const x = panes.find((y) => y.host === host && y.info.pane === at[4]);
    if (!x) return (json(r, { ok: false, message: "그 터미널이 없어요" }, 404), true);
    if (m === "POST" && at[5] === "ticket") {
      const token = crypto.randomUUID();
      tickets.set(token, x);
      return (json(r, { token, path: TERM_WS_PATH }), true);
    }
    if (m === "PATCH") (x.info as { label: unknown }).label = ((await body(q)) as unknown as { label: string }).label;
    if (m === "DELETE") {
      if (!x.info.exited) x.end(null, "SIGHUP");
      panes.splice(panes.indexOf(x), 1);
    }
    news("cc.terms", { host });
    return (json(r, { ok: true }), true);
  }
  return false;
}

const server = createServer((q, r) => {
  void own(q, r)
    .then((done) => {
      if (done) return;
      const up = request({ port: CORE, host: "127.0.0.1", method: q.method, path: q.url, headers: { ...q.headers, host: `127.0.0.1:${CORE}`, ...(q.headers.origin ? { origin: `http://127.0.0.1:${CORE}` } : {}) } }, (a) => {
        r.writeHead(a.statusCode!, a.headers);
        a.pipe(r);
      });
      up.on("error", () => r.writableEnded || (r.writeHead(502), r.end()));
      q.pipe(up);
    })
    .catch((e: unknown) => json(r, { message: String(e) }, 500));
});
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (q, s, h) => {
  if (q.url !== TERM_WS_PATH) return s.destroy();
  wss.handleUpgrade(q, s, h, (ws) => {
    let v: View | null = null;
    let pane: Pane | undefined;
    ws.on("message", (d, binary) => {
      if (!binary) {
        const m = JSON.parse(d.toString()) as { token: string; cols: number; rows: number; view?: boolean };
        pane = tickets.get(m.token);
        tickets.delete(m.token);
        if (!pane) return ws.close(4001);
        v = { ws, view: m.view ?? true, paused: false };
        ws.send(encodeTermEvent({ t: "ready", pane: pane.info.pane, view: v.view }));
        if (!v.view && !pane.info.exited) pane.size(m.cols, m.rows);
        pane.state(v);
        pane.snap(v);
        if (pane.info.exited) {
          ws.send(encodeTermEvent({ t: "exit", code: pane.info.exited.code, signal: pane.info.exited.signal }));
          return ws.close(1000);
        }
        pane.views.add(v);
        return;
      }
      const f = decodeTermClient(new Uint8Array(d));
      if (!f || !v || !pane) return;
      if (f.t === "input") pane.type(new TextDecoder().decode(f.data));
      else if (f.t === "resize") v.view || pane.size(f.cols, f.rows);
      else if (f.t === "pause") v.paused = true;
      else if (f.t === "resume") v.paused = false;
      else {
        v.view = f.view;
        if (!f.view) pane.size(f.cols, f.rows);
        pane.snap(v);
        pane.state(v);
      }
    });
    ws.on("close", () => v && pane?.views.delete(v));
  });
});
server.listen(PORT, "127.0.0.1", () => console.log(`fake terms ${PORT} → ${CORE} (${SCENE})`));
