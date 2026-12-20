// otto CLI 시험(O-75): 인자 가르기와 가짜 MCP 서버(fetch)로 명령마다 — 토큰은 Keychain 가짜, 값이 화면·인자에 안 나오는지.
import { describe, expect, it } from "vitest";
import { DEFAULT_URL, parseArgs, run, urlProblem, UsageError, type Io } from "./cli.ts";

const TOKEN = "otto_mcp_fake-token-for-test-only";

/** 가짜 MCP 서버: tools/call 이름별 답. 받은 요청을 남긴다 */
function fakeServer(answers: Record<string, (args: any) => unknown>, o: { status?: number; scope?: "read" | "write" } = {}) {
  const calls: { url: string; auth: string | null; body: any }[] = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    const auth = new Headers(init.headers).get("authorization");
    calls.push({ url, auth, body });
    if (o.status) return new Response(null, { status: o.status });
    if (auth !== `Bearer ${TOKEN}`) return new Response(null, { status: 401 });
    const reply = (result: unknown) => new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, result }), { headers: { "content-type": "application/json" } });
    if (body.method === "initialize") return reply({ protocolVersion: "2025-11-25", serverInfo: { name: "otto-live", title: "OTTO" } });
    if (body.method === "tools/list") return reply({ tools: [{ name: "otto_today", description: "Today. More.", annotations: { readOnlyHint: true } }, ...(o.scope === "write" ? [{ name: "otto_say", description: "Say.", annotations: { readOnlyHint: false } }] : [])] });
    const f = answers[body.params.name];
    if (!f) return reply({ content: [{ type: "text", text: `Unknown tool ${body.params.name}` }], isError: true });
    const r = f(body.params.arguments);
    return reply({ content: [{ type: "text", text: typeof r === "string" ? r : JSON.stringify(r) }], isError: false });
  }) as unknown as typeof fetch;
  return { fetchFn, calls };
}

function io(fetchFn: typeof fetch, o: { token?: string | null; stdin?: string; env?: Record<string, string> } = {}) {
  const out: string[] = [];
  const err: string[] = [];
  let stored: string | null = o.token === undefined ? TOKEN : o.token;
  let cfg: { url?: string } = {};
  const x: Io = {
    fetch: fetchFn,
    keychain: { get: () => stored, set: (t) => void (stored = t), remove: () => (stored ? ((stored = null), true) : false) },
    env: o.env ?? {},
    out: (s) => void out.push(s),
    err: (s) => void err.push(s),
    readStdin: async () => o.stdin ?? "",
    config: { read: () => cfg, write: (v) => void (cfg = v) },
  };
  return { io: x, out, err, stored: () => stored, cfg: () => cfg };
}

describe("parseArgs", () => {
  it("명령 → 도구·인자", () => {
    expect(parseArgs(["today"]).cmd).toEqual({ kind: "call", tool: "otto_today", args: {}, human: "today" });
    expect(parseArgs(["--json", "schedule", "2026-12-21", "2026-12-24"])).toMatchObject({ json: true, cmd: { tool: "otto_schedule", args: { from: "2026-12-21", to: "2026-12-24" } } });
    expect(parseArgs(["projects", "가짜", "앱"]).cmd).toMatchObject({ args: { project: "가짜 앱" } });
    expect(parseArgs(["session", "mac", "s-1", "--limit", "10"]).cmd).toMatchObject({ tool: "otto_session", args: { host: "mac", session_id: "s-1", limit: 10 } });
    expect(parseArgs(["say", "오늘", "뭐", "해?"]).cmd).toEqual({ kind: "say", text: "오늘 뭐 해?", timeoutSec: 180 });
    expect(parseArgs(["send", "mac/s-1", "테스트", "고쳐"]).cmd).toMatchObject({ tool: "session_send", args: { host: "mac", session_id: "s-1", text: "테스트 고쳐" } });
    expect(parseArgs(["send", "otto", "README", "다듬기", "--new", "--dry-run"]).cmd).toMatchObject({ tool: "project_dispatch", args: { project: "otto", text: "README 다듬기", new_session: true, dry_run: true } });
    expect(parseArgs(["todo", "add", "우유", "사기", "--due", "2026-12-21", "--time=09:00"]).cmd).toMatchObject({ tool: "todo_add", args: { title: "우유 사기", due_date: "2026-12-21", due_time: "09:00" } });
    expect(parseArgs(["todo", "done", "7"]).cmd).toMatchObject({ tool: "todo_done", args: { id: 7 } });
    expect(parseArgs(["todo"]).cmd).toMatchObject({ tool: "todo_list", args: { which: "today" } });
    expect(parseArgs(["call", "records_read", '{"app":"memo"}']).cmd).toEqual({ kind: "call", tool: "records_read", args: { app: "memo" } });
    expect(parseArgs(["--url", "http://127.0.0.1:28801/mcp", "login"])).toMatchObject({ url: "http://127.0.0.1:28801/mcp", cmd: { kind: "login" } });
    expect(parseArgs([]).cmd).toEqual({ kind: "help" });
  });

  it("틀린 쓰는 법은 UsageError", () => {
    for (const a of [["nope"], ["schedule", "내일"], ["session", "mac"], ["say"], ["send", "otto"], ["todo", "done", "x"], ["todo", "add", "x", "--due", "12/21"], ["call", "x", "[1]"], ["--limit"], ["--what"]])
      expect(() => parseArgs(a), a.join(" ")).toThrow(UsageError);
  });
});

describe("run(가짜 서버)", () => {
  it("login: 표준입력 토큰을 확인한 뒤 Keychain 에, 값은 출력에 없다 · --url 은 설정에 적는다", async () => {
    const s = fakeServer({});
    const x = io(s.fetchFn, { token: null, stdin: `${TOKEN}\n` });
    expect(await run(["login", "--url", "http://127.0.0.1:28801/mcp"], x.io)).toBe(0);
    expect(x.stored()).toBe(TOKEN);
    expect(x.cfg()).toEqual({ url: "http://127.0.0.1:28801/mcp" });
    expect(s.calls[0]!.url).toBe("http://127.0.0.1:28801/mcp");
    expect(x.out.join("\n")).not.toContain(TOKEN);
    // 틀린 토큰은 넣지 않는다
    const y = io(s.fetchFn, { token: null, stdin: "otto_mcp_wrong" });
    expect(await run(["login"], y.io)).toBe(3);
    expect(y.stored()).toBeNull();
    expect(await run(["logout"], x.io)).toBe(0);
    expect(x.stored()).toBeNull();
  });

  it("today 는 사람이 읽는 줄, --json 은 도구 JSON 그대로 · 주소 기본값", async () => {
    const day = { date: "2026-12-20", briefing: { title: "아침 브리핑", text: "오늘은 가짜 회의 하나" }, events: [{ title: "가짜 회의", start: "2026-12-20T05:00:00Z", end: "2026-12-20T06:00:00Z", allDay: false }], todos: [{ id: 3, title: "가짜 할 일", overdue: true }], projects: [{ name: "가짜앱", waitingCards: 1, doing: "결제" }], errors: {} };
    const s = fakeServer({ otto_today: () => day });
    const x = io(s.fetchFn);
    expect(await run(["today"], x.io)).toBe(0);
    const text = x.out.join("\n");
    expect(text).toContain("## 아침 브리핑");
    expect(text).toContain("가짜 회의");
    expect(text).toContain("[3] 가짜 할 일 (overdue)");
    expect(text).toContain("가짜앱 · 1 waiting — 결제");
    expect(s.calls[0]!.url).toBe(DEFAULT_URL);
    expect(s.calls[0]!.body).toMatchObject({ method: "tools/call", params: { name: "otto_today", arguments: {} } });
    const y = io(s.fetchFn, { env: { OTTO_MCP_URL: "http://127.0.0.1:28802/mcp" } });
    expect(await run(["--json", "today"], y.io)).toBe(0);
    expect(JSON.parse(y.out[0]!)).toEqual(day);
    expect(s.calls.at(-1)!.url).toBe("http://127.0.0.1:28802/mcp");
  });

  it("say 는 답이 올 때까지 otto_reply_wait 로 이어 기다린다", async () => {
    let polls = 0;
    const s = fakeServer({
      otto_say: (a) => ({ request_id: "say_1", status: "running", echo: a.text }),
      otto_reply_wait: (a) => (++polls < 2 ? { request_id: a.request_id, status: "running" } : { request_id: a.request_id, status: "done", reply: "가짜 답" }),
    });
    const x = io(s.fetchFn);
    expect(await run(["say", "오늘", "어때?"], x.io)).toBe(0);
    expect(x.out).toEqual(["가짜 답"]);
    expect(s.calls.map((c) => c.body.params?.name)).toEqual(["otto_say", "otto_reply_wait", "otto_reply_wait"]);
    expect(s.calls[0]!.body.params.arguments).toEqual({ text: "오늘 어때?", wait_sec: 25 });
  });

  it("오류: 토큰 없음 3 · 401 3 · 읽기 토큰 403 3 · 도구 오류 1 · 연결 실패 4 · 쓰는 법 2", async () => {
    const ok = fakeServer({});
    expect(await run(["today"], io(ok.fetchFn, { token: null }).io)).toBe(3);
    expect(await run(["today"], io(ok.fetchFn, { token: "otto_mcp_wrong" }).io)).toBe(3);
    expect(await run(["todo", "add", "x"], io(fakeServer({}, { status: 403 }).fetchFn).io)).toBe(3);
    const x = io(ok.fetchFn);
    expect(await run(["pending"], x.io)).toBe(1);
    expect(x.err[0]).toContain("Unknown tool otto_pending");
    const down = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    expect(await run(["today"], io(down).io)).toBe(4);
    expect(await run(["frobnicate"], io(ok.fetchFn).io)).toBe(2);
  });

  it("글로 답하는 도구(todo_list)는 글 그대로", async () => {
    const x = io(fakeServer({ todo_list: (a) => `오늘 할 일 1개\n[3] 가짜 (${a.which})` }).fetchFn);
    expect(await run(["todo", "list"], x.io)).toBe(0);
    expect(x.out).toEqual(["오늘 할 일 1개\n[3] 가짜 (today)"]);
  });

  it("토큰을 평문으로 다른 곳에 보내지 않는다: https 와 이 컴퓨터 http 만", async () => {
    const s = fakeServer({ otto_today: () => ({}) });
    const x = io(s.fetchFn, { env: { OTTO_MCP_URL: "http://otto.example.com/mcp" } });
    expect(await run(["today"], x.io)).toBe(2);
    expect(x.err[0]).toContain("https");
    expect(s.calls).toHaveLength(0);
    const y = io(s.fetchFn, { token: null, stdin: TOKEN });
    expect(await run(["login", "--url", "http://10.0.0.5:8801/mcp"], y.io)).toBe(2);
    expect(y.stored()).toBeNull();
    for (const ok of ["https://otto-api.example.com/mcp", "http://localhost:8801/mcp", "http://127.0.0.1:28801/mcp", "http://[::1]:8801/mcp"]) expect(urlProblem(ok), ok).toBeNull();
    expect(urlProblem("ftp://x/mcp")).not.toBeNull();
  });

  it("whoami 는 읽기/쓰기 범위를 알려 준다", async () => {
    const r = io(fakeServer({}).fetchFn);
    await run(["whoami"], r.io);
    expect(r.out[0]).toContain("read only");
    const w = io(fakeServer({}, { scope: "write" }).fetchFn);
    await run(["whoami"], w.io);
    expect(w.out[0]).toContain("read + write");
  });
});
