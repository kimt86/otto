// otto — OTTO 를 터미널·바깥 에이전트에서 다루는 작은 CLI(O-75 — 2026-12-20 사용자 「OAuth 더하기 + 로컬 CLI」).
// OTTO core 의 MCP 입구(/mcp — machine 리스너)에 JSON-RPC 로 tools/call 만 보낸다. 새 API 를 만들지 않는다 — 도구·범위·감사 로그가 MCP 와 같다.
//   - 토큰: macOS Keychain(서비스 otto-cli-mcp-token). `otto login` 이 표준입력으로 받은 값을 넣는다 — 값은 인자·로그·화면에 나오지 않는다
//     (security -i 에 표준입력으로 명령을 넘겨 프로세스 목록에도 안 보인다).
//   - 주소: --url > OTTO_MCP_URL > ~/.config/otto/cli.json(login 때 적음) > http://127.0.0.1:8801/mcp(같은 맥의 machine 리스너 기본 포트).
//   - --json: 도구가 준 JSON 그대로(다른 에이전트가 읽기 좋게). 없으면 사람이 읽는 줄.
//   - 끝 번호: 0 됨 · 1 도구 오류 · 2 쓰는 법 틀림 · 3 인증(토큰 없음·틀림·범위 모자람) · 4 연결 실패.
// 이 파일은 바깥 입구(fetch·Keychain·파일·출력)를 주입받는다 — 시험은 가짜 서버로.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export const KEYCHAIN_SERVICE = "otto-cli-mcp-token";
export const KEYCHAIN_ACCOUNT = "otto";
export const DEFAULT_URL = "http://127.0.0.1:8801/mcp";
export const SAY_TIMEOUT_SEC = 180;
const CLIENT_INFO = { name: "otto-cli", version: "0.1.0" };

export const USAGE = `otto — talk to your OTTO from the terminal (MCP client)

usage: otto [--json] [--url URL] <command> …

  login [--url URL]            store an OTTO MCP token (read from stdin) in the macOS Keychain
  logout                       remove the stored token
  whoami                       check the connection and list the tools this token may use
  today                        today's schedule, briefing, goals, to-dos and projects
  schedule [FROM] [TO]         calendar between two days (YYYY-MM-DD, default today)
  projects [NAME]              projects and their Claude Code sessions
  session HOST SESSION_ID [--limit N]
                               recent transcript of one session
  pending                      cards waiting for you in OTTO (answer them in the OTTO app)
  say TEXT… [--timeout SEC]    talk to OTTO and print its reply           (write token)
  send PROJECT TEXT… [--new] [--dry-run]
                               give a project a task                      (write token)
  send HOST/SESSION_ID TEXT…   send a prompt to one session               (write token)
  todo list [today|open|done]  your to-dos
  todo add TITLE… [--due YYYY-MM-DD] [--time HH:MM]                      (write token)
  todo done ID                                                            (write token)
  tools                        list the MCP tools
  call TOOL [JSON]             call any tool with JSON arguments

  attach [SESSION]             attach this terminal to an OTTO session (Ctrl-\\ detaches); no name: pick from a list
         [--view]              keep the session's size
  term ls [--json]             list the terminal sessions on this machine
  term new [--name NAME] [--cwd DIR] [--no-attach] [-- COMMAND ARG…]
                               open a session (your login shell when there is no command)
  term kill SESSION            close a session and everything running in it
                               SESSION is a pane (wk…:p1), a name, or the start of either

Make a token in OTTO: Settings › Connections › MCP (tick "also allow writing" for say/send/todo).
`;

export type Cmd =
  | { kind: "help" }
  | { kind: "login"; url: string | null }
  | { kind: "logout" }
  | { kind: "whoami" }
  | { kind: "tools" }
  | { kind: "call"; tool: string; args: Record<string, unknown>; human?: "today" | "schedule" | "projects" | "session" | "pending" | "todos" | "result" }
  | { kind: "say"; text: string; timeoutSec: number };

export interface Parsed {
  json: boolean;
  url: string | null;
  cmd: Cmd;
}

export class UsageError extends Error {}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** 인자 → 명령(순수). 틀리면 UsageError */
export function parseArgs(argv: readonly string[]): Parsed {
  let json = false;
  let url: string | null = null;
  const flags = new Map<string, string | true>();
  const pos: string[] = [];
  const withValue = new Set(["--url", "--limit", "--timeout", "--due", "--time"]);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--json") json = true;
    else if (a === "-h" || a === "--help") return { json, url, cmd: { kind: "help" } };
    else if (a === "--") pos.push(...argv.slice(i + 1)), (i = argv.length);
    else if (a.startsWith("--")) {
      const [k, v] = a.includes("=") ? [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)] : [a, undefined];
      if (withValue.has(k)) {
        const val = v ?? argv[++i];
        if (val === undefined) throw new UsageError(`${k} needs a value`);
        if (k === "--url") url = val;
        else flags.set(k, val);
      } else if (k === "--new" || k === "--dry-run") flags.set(k, true);
      else throw new UsageError(`unknown option ${k}`);
    } else pos.push(a);
  }
  const [name, ...rest] = pos;
  const text = (from: string[], what: string) => {
    const s = from.join(" ").trim();
    if (!s) throw new UsageError(`${what} is missing`);
    return s;
  };
  const num = (k: string, min: number, max: number): number | undefined => {
    const v = flags.get(k);
    if (v === undefined) return undefined;
    const n = Number(v);
    if (!Number.isInteger(n) || n < min || n > max) throw new UsageError(`${k} must be a whole number ${min}–${max}`);
    return n;
  };
  const cmd = ((): Cmd => {
    switch (name) {
      case undefined:
      case "help":
        return { kind: "help" };
      case "login":
        return { kind: "login", url };
      case "logout":
        return { kind: "logout" };
      case "whoami":
        return { kind: "whoami" };
      case "tools":
        return { kind: "tools" };
      case "today":
        return { kind: "call", tool: "otto_today", args: {}, human: "today" };
      case "schedule": {
        const [from, to] = rest;
        for (const d of [from, to]) if (d !== undefined && !DAY.test(d)) throw new UsageError("dates are YYYY-MM-DD");
        return { kind: "call", tool: "otto_schedule", args: { ...(from ? { from } : {}), ...(to ? { to } : {}) }, human: "schedule" };
      }
      case "projects":
        return { kind: "call", tool: "otto_projects", args: rest.length ? { project: rest.join(" ") } : {}, human: "projects" };
      case "session": {
        const [host, id] = rest;
        if (!host || !id) throw new UsageError("session needs HOST and SESSION_ID");
        const limit = num("--limit", 1, 200);
        return { kind: "call", tool: "otto_session", args: { host, session_id: id, ...(limit ? { limit } : {}) }, human: "session" };
      }
      case "pending":
        return { kind: "call", tool: "otto_pending", args: {}, human: "pending" };
      case "say":
        return { kind: "say", text: text(rest, "what to say"), timeoutSec: num("--timeout", 1, 1800) ?? SAY_TIMEOUT_SEC };
      case "send": {
        const [target, ...words] = rest;
        if (!target) throw new UsageError("send needs a project or HOST/SESSION_ID");
        const body = text(words, "the task text");
        const slash = target.indexOf("/");
        if (slash > 0 && !flags.has("--new")) return { kind: "call", tool: "session_send", args: { host: target.slice(0, slash), session_id: target.slice(slash + 1), text: body }, human: "result" };
        return {
          kind: "call",
          tool: "project_dispatch",
          args: { project: target, text: body, ...(flags.has("--new") ? { new_session: true } : {}), ...(flags.has("--dry-run") ? { dry_run: true } : {}) },
          human: "result",
        };
      }
      case "todo": {
        const [sub, ...more] = rest;
        if (sub === "list" || sub === undefined) {
          const which = more[0] ?? "today";
          if (!["today", "open", "done"].includes(which)) throw new UsageError("todo list takes today, open or done");
          return { kind: "call", tool: "todo_list", args: { which }, human: "todos" };
        }
        if (sub === "add") {
          const due = flags.get("--due");
          const time = flags.get("--time");
          if (typeof due === "string" && !DAY.test(due)) throw new UsageError("--due is YYYY-MM-DD");
          if (typeof time === "string" && !/^\d{2}:\d{2}$/.test(time)) throw new UsageError("--time is HH:MM");
          return { kind: "call", tool: "todo_add", args: { title: text(more, "the to-do title"), ...(typeof due === "string" ? { due_date: due } : {}), ...(typeof time === "string" ? { due_time: time } : {}) }, human: "result" };
        }
        if (sub === "done") {
          const id = Number(more[0]);
          if (!Number.isInteger(id) || id < 1) throw new UsageError("todo done needs a to-do id");
          return { kind: "call", tool: "todo_done", args: { id }, human: "result" };
        }
        throw new UsageError(`unknown todo command ${sub}`);
      }
      case "call": {
        const [tool, raw] = rest;
        if (!tool) throw new UsageError("call needs a tool name");
        let args: unknown = {};
        if (raw) {
          try {
            args = JSON.parse(raw);
          } catch {
            throw new UsageError("arguments must be a JSON object");
          }
        }
        if (!args || typeof args !== "object" || Array.isArray(args)) throw new UsageError("arguments must be a JSON object");
        return { kind: "call", tool, args: args as Record<string, unknown> };
      }
      default:
        throw new UsageError(`unknown command ${name}`);
    }
  })();
  return { json, url, cmd };
}

// ── 바깥 입구 ─────────────────────────────

export interface Keychain {
  get(): string | null;
  set(token: string): void;
  remove(): boolean;
}

/** macOS security — 값은 인자로 넘기지 않는다(set 은 security -i 의 표준입력으로) */
export const macKeychain: Keychain = {
  get() {
    const r = spawnSync("security", ["find-generic-password", "-s", KEYCHAIN_SERVICE, "-a", KEYCHAIN_ACCOUNT, "-w"], { encoding: "utf8" });
    return r.status === 0 ? r.stdout.trim() || null : null;
  },
  set(token) {
    if (!/^[A-Za-z0-9_\-.~]+$/.test(token)) throw new Error("token has unexpected characters");
    const r = spawnSync("security", ["-i"], { input: `add-generic-password -U -s ${KEYCHAIN_SERVICE} -a ${KEYCHAIN_ACCOUNT} -w ${token}\n`, encoding: "utf8" });
    if (r.status !== 0) throw new Error(`security failed (${r.status})`);
  },
  remove() {
    return spawnSync("security", ["delete-generic-password", "-s", KEYCHAIN_SERVICE, "-a", KEYCHAIN_ACCOUNT], { encoding: "utf8" }).status === 0;
  },
};

export interface Io {
  fetch: typeof fetch;
  keychain: Keychain;
  env: Record<string, string | undefined>;
  out: (s: string) => void;
  err: (s: string) => void;
  /** 표준입력 전부(login) */
  readStdin: () => Promise<string>;
  /** ~/.config/otto/cli.json 읽기·쓰기 */
  config: { read(): { url?: string }; write(v: { url?: string }): void };
}

const CONFIG_FILE = path.join(os.homedir(), ".config", "otto", "cli.json");
export const fileConfig: Io["config"] = {
  read() {
    try {
      return existsSync(CONFIG_FILE) ? (JSON.parse(readFileSync(CONFIG_FILE, "utf8")) as { url?: string }) : {};
    } catch {
      return {};
    }
  },
  write(v) {
    mkdirSync(path.dirname(CONFIG_FILE), { recursive: true });
    writeFileSync(CONFIG_FILE, `${JSON.stringify(v, null, 2)}\n`, { mode: 0o600 });
  },
};

// ── MCP 부르기 ─────────────────────────────

export class CliError extends Error {
  readonly exit: number;
  constructor(message: string, exit: number) {
    super(message);
    this.exit = exit;
  }
}

export interface ToolResult {
  isError: boolean;
  text: string;
  data: unknown;
}

export class McpClient {
  private readonly url: string;
  private readonly token: string;
  private readonly fetchFn: typeof fetch;
  private id = 0;
  constructor(url: string, token: string, fetchFn: typeof fetch) {
    this.url = url;
    this.token = token;
    this.fetchFn = fetchFn;
  }

  async rpc(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    let r: Response;
    try {
      r = await this.fetchFn(this.url, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${this.token}`, "mcp-protocol-version": "2025-11-25" },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++this.id, method, params }),
      });
    } catch (e) {
      throw new CliError(`can't reach OTTO at ${this.url}: ${e instanceof Error ? e.message : String(e)}`, 4);
    }
    if (r.status === 401) throw new CliError("OTTO rejected the token — run `otto login` with a token from Settings › Connections › MCP", 3);
    if (r.status === 403) throw new CliError("this token can only read — make a token with \"also allow writing\" in OTTO", 3);
    if (r.status === 429) throw new CliError("too many failed sign-ins from here — wait a few minutes", 3);
    const body = (await r.json().catch(() => null)) as { result?: unknown; error?: { message?: string } } | null;
    if (!body) throw new CliError(`OTTO answered ${r.status} without JSON`, 4);
    if (body.error) throw new CliError(body.error.message ?? "MCP error", 1);
    return body.result;
  }

  async call(tool: string, args: Record<string, unknown>): Promise<ToolResult> {
    const r = (await this.rpc("tools/call", { name: tool, arguments: args })) as { isError?: boolean; content?: { type: string; text?: string }[] };
    const text = (r.content ?? []).map((c) => c.text ?? "").join("\n");
    let data: unknown = text;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    return { isError: r.isError === true, text, data };
  }
}

/**
 * 토큰을 실어 보낼 주소인가: https, 또는 이 컴퓨터(localhost·127.0.0.1·::1)의 http 만.
 * 다른 곳의 http 는 토큰이 평문으로 지나가므로 받지 않는다. 안 되면 까닭.
 */
export function urlProblem(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return `not a URL: ${raw}`;
  }
  if (u.protocol === "https:") return null;
  if (u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "[::1]")) return null;
  return `refusing ${u.protocol}//${u.host} — use https:// (plain http is only allowed for localhost)`;
}

// ── 사람이 읽는 줄 ─────────────────────────

type Any = Record<string, any>;
const hm = (iso: string | null | undefined) => (iso && iso.length > 10 ? new Date(iso).toTimeString().slice(0, 5) : "");
const when = (e: Any) => (e.allDay ? "all day" : `${hm(e.start)}–${hm(e.end)}`);

export function human(kind: NonNullable<Extract<Cmd, { kind: "call" }>["human"]>, d: Any | string): string {
  // 글로 답하는 도구(todo_list 등)는 그대로
  if (typeof d === "string") return d;
  const out: string[] = [];
  switch (kind) {
    case "today": {
      out.push(`${d.date}`);
      if (d.briefing) out.push("", `## ${d.briefing.title}`, String(d.briefing.text ?? "").trim());
      if (d.events?.length) out.push("", "## Schedule", ...d.events.map((e: Any) => `- ${when(e)}  ${e.title}${e.now ? "  (now)" : e.ended ? "  (done)" : ""}`));
      if (d.todos?.length) out.push("", "## To-dos", ...d.todos.map((x: Any) => `- [${x.id}] ${x.title}${x.dueTime ? ` ${x.dueTime}` : ""}${x.overdue ? " (overdue)" : ""}${x.project ? ` · ${x.project}` : ""}`));
      if (d.projects?.length) out.push("", "## Projects", ...d.projects.filter((p: Any) => !p.quiet).map((p: Any) => `- ${p.name}${p.waitingCards ? ` · ${p.waitingCards} waiting` : ""}${p.doing ? ` — ${p.doing}` : ""}`));
      for (const [k, v] of Object.entries(d.errors ?? {})) out.push(`(${k}: ${String(v)})`);
      break;
    }
    case "schedule":
      out.push(`${d.from}${d.to !== d.from ? ` … ${d.to}` : ""}`, ...(d.events?.length ? d.events.map((e: Any) => `- ${String(e.start).slice(0, 10)} ${when(e)}  ${e.title}`) : ["(nothing)"]));
      break;
    case "projects":
      for (const p of d.projects ?? []) {
        out.push(`${p.name} (${p.id})${p.waitingCards ? ` · ${p.waitingCards} waiting` : ""}`);
        if (p.doing) out.push(`  doing: ${p.doing}`);
        for (const s of p.sessions ?? []) out.push(`  - ${s.host}/${s.session_id}  ${s.name}  [${s.state}]${s.doing ? ` ${s.doing}` : ""}`);
      }
      if (!d.projects?.length) out.push("(no projects)");
      break;
    case "session":
      out.push(`${d.name}  [${d.state}]  ${d.cwd ?? ""}`);
      for (const x of d.transcript ?? []) out.push(x.kind === "tool" ? `  · ${x.name}: ${x.summary}` : `${x.kind === "user" ? "> " : x.kind === "assistant" ? "" : `(${x.kind}) `}${x.text ?? ""}`);
      break;
    case "pending":
      out.push(...(d.cards?.length ? d.cards.map((c: Any) => `- ${c.summary}  (${c.kind})`) : ["(nothing waiting)"]), ...(d.cards?.length ? ["Answer these in the OTTO app."] : []));
      break;
    case "todos":
      out.push(...(d.todos?.length ? d.todos.map((x: Any) => `- [${x.id}] ${x.title}${x.dueDate ? ` (${x.dueDate}${x.dueTime ? ` ${x.dueTime}` : ""})` : ""}${x.overdue ? " overdue" : ""}`) : ["(none)"]));
      break;
    case "result":
      out.push(typeof d === "string" ? d : JSON.stringify(d, null, 2));
      break;
  }
  return out.join("\n");
}

// ── 돌리기 ───────────────────────────────

/** 하나 돌리고 끝 번호를 돌려준다 */
export async function run(argv: readonly string[], io: Io): Promise<number> {
  let p: Parsed;
  try {
    p = parseArgs(argv);
  } catch (e) {
    if (e instanceof UsageError) {
      io.err(`otto: ${e.message}\n\n${USAGE}`);
      return 2;
    }
    throw e;
  }
  const url = p.url ?? io.env.OTTO_MCP_URL ?? io.config.read().url ?? DEFAULT_URL;
  const cmd = p.cmd;
  try {
    if (cmd.kind !== "help" && cmd.kind !== "logout") {
      const bad = urlProblem(cmd.kind === "login" && cmd.url ? cmd.url : url);
      if (bad) throw new CliError(bad, 2);
    }
    if (cmd.kind === "help") {
      io.out(USAGE);
      return 0;
    }
    if (cmd.kind === "logout") {
      io.out(io.keychain.remove() ? "Removed the token from the Keychain." : "No token was stored.");
      return 0;
    }
    if (cmd.kind === "login") {
      const token = (await io.readStdin()).trim();
      if (!token) throw new CliError("paste the token on standard input, e.g. `pbpaste | otto login`", 2);
      const loginUrl = cmd.url ?? url;
      const c = new McpClient(loginUrl, token, io.fetch);
      await c.rpc("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: CLIENT_INFO });
      io.keychain.set(token);
      if (cmd.url) io.config.write({ ...io.config.read(), url: cmd.url });
      io.out(`Signed in to ${loginUrl}. The token is in the Keychain (${KEYCHAIN_SERVICE}).`);
      return 0;
    }
    const token = io.env.OTTO_MCP_TOKEN ?? io.keychain.get();
    if (!token) throw new CliError("no token — run `otto login` first (token from OTTO Settings › Connections › MCP)", 3);
    const c = new McpClient(url, token, io.fetch);
    if (cmd.kind === "whoami" || cmd.kind === "tools") {
      const init = (await c.rpc("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: CLIENT_INFO })) as Any;
      const tools = ((await c.rpc("tools/list")) as { tools: { name: string; description: string; annotations?: { readOnlyHint?: boolean } }[] }).tools;
      if (p.json) io.out(JSON.stringify(cmd.kind === "tools" ? tools : { url, server: init.serverInfo, write: tools.some((x) => x.annotations?.readOnlyHint === false), tools: tools.map((x) => x.name) }, null, 2));
      else if (cmd.kind === "tools") io.out(tools.map((x) => `${x.name}${x.annotations?.readOnlyHint === false ? " (write)" : ""}\n    ${x.description.split(". ")[0]}`).join("\n"));
      else io.out(`${url} · ${init.serverInfo?.title ?? "OTTO"} · ${tools.some((x) => x.annotations?.readOnlyHint === false) ? "read + write" : "read only"} · ${tools.length} tools`);
      return 0;
    }
    if (cmd.kind === "say") {
      let r = await c.call("otto_say", { text: cmd.text, wait_sec: 25 });
      const until = Date.now() + cmd.timeoutSec * 1000;
      while (!r.isError && (r.data as Any)?.status !== "done" && (r.data as Any)?.status !== "error" && Date.now() < until) {
        r = await c.call("otto_reply_wait", { request_id: (r.data as Any).request_id, wait_sec: 25 });
      }
      if (r.isError) throw new CliError(r.text, 1);
      const d = r.data as Any;
      if (p.json) io.out(JSON.stringify(d, null, 2));
      else if (d.status === "done") io.out(String(d.reply ?? ""));
      else if (d.status === "error") throw new CliError(`OTTO couldn't answer: ${d.error ?? ""}`, 1);
      else io.out(`OTTO is still answering — run \`otto call otto_reply_wait '{"request_id":"${d.request_id}"}'\` or read it in the OTTO app.`);
      return d.status === "error" ? 1 : 0;
    }
    const r = await c.call(cmd.tool, cmd.args);
    if (r.isError) throw new CliError(r.text, 1);
    if (p.json || !cmd.human) io.out(typeof r.data === "string" ? r.data : JSON.stringify(r.data, null, 2));
    else io.out(human(cmd.human, r.data as Any));
    return 0;
  } catch (e) {
    if (e instanceof CliError) {
      io.err(`otto: ${e.message}`);
      return e.exit;
    }
    io.err(`otto: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}
