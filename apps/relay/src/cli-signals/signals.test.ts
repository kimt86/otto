// 본문은 공식 문서의 예시(어댑터 머리의 출처)와, opencode 2.2.5·copilot 1.0.22 실측에서 옮겼다.
import { execFile } from "node:child_process";
import { createServer, type Server } from "node:http";
import { request } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { CliSignal } from "@otto/shared";
import { hookCommand } from "./common.ts";
import { CliSignals, SIGNAL_ADAPTERS, SIGNAL_BODY_MAX, type SignalCli } from "./index.ts";

const now = new Date("2026-12-30T00:00:00Z");
const to = (cli: SignalCli, body: Record<string, unknown>, event: string | null = null) => {
  const s = SIGNAL_ADAPTERS[cli].toSignal(body, { pane: "wk1:p1", now, event });
  return s && CliSignal.parse(s);
};
const brief = (cli: SignalCli, body: Record<string, unknown>, event: string | null = null) => {
  const s = to(cli, body, event);
  return s && [s.cue, s.state];
};

describe("본문 → 공통 신호", () => {
  it("codex", () => {
    const b = { session_id: "thr_123", transcript_path: null, cwd: "/workspace", model: "m", permission_mode: "default", turn_id: "t1" };
    expect(to("codex", { ...b, hook_event_name: "UserPromptSubmit", prompt: "비밀" })).toEqual({ pane: "wk1:p1", agent: "codex", sessionId: "thr_123", state: "working", at: now.toISOString(), cue: "start", turn: "t1" });
    const tool = { tool_name: "Bash", tool_input: { command: "npm test" } };
    const ask = to("codex", { ...b, ...tool, hook_event_name: "PermissionRequest", tool_input: { command: "npm test", description: "needs network" } })!;
    expect(ask).toMatchObject({ cue: "ask", state: "waiting", message: "needs network" });
    // description 은 허락을 물을 때만 붙는다 — 그래도 같은 도구로 짝이 맞는다
    expect(to("codex", { ...b, ...tool, hook_event_name: "PostToolUse", tool_response: "ok" })).toMatchObject({ cue: "answer", ask: ask.ask });
    expect(to("codex", { ...b, ...tool, tool_input: { command: "ls" }, hook_event_name: "PostToolUse" })!.ask).not.toBe(ask.ask);
    expect(to("codex", { ...b, hook_event_name: "Stop", stop_hook_active: false, last_assistant_message: "x".repeat(900) })!.message).toHaveLength(501);
    expect(brief("codex", { ...b, hook_event_name: "Interrupt" })).toEqual(["stop", "idle"]);
    expect(brief("codex", { ...b, hook_event_name: "SessionStart", source: "startup" })).toEqual(["session", "idle"]);
    expect(to("codex", { ...b, hook_event_name: "SessionStart", source: "compact" })).toBeNull();
    expect(brief("codex", { session_id: "thr_123", transcript_path: "/x", cwd: "/w", hook_event_name: "SessionEnd", reason: "other" })).toEqual(["end", "idle"]);
    expect(to("codex", { ...b, hook_event_name: "PreCompact" })).toBeNull();
  });

  it("gemini", () => {
    const b = { session_id: "a1", transcript_path: "/x", cwd: "/w", timestamp: "2026-12-30T00:00:00Z" };
    expect(brief("gemini", { ...b, hook_event_name: "BeforeAgent", prompt: "x" })).toEqual(["start", "working"]);
    expect(to("gemini", { ...b, hook_event_name: "Notification", notification_type: "ToolPermission", message: "Allow?", details: {} })).toMatchObject({ state: "waiting", message: "Allow?" });
    expect(to("gemini", { ...b, hook_event_name: "Notification", notification_type: "Other", message: "x" })).toBeNull();
    expect(brief("gemini", { ...b, hook_event_name: "AfterTool" })).toEqual(["answer", "working"]);
    expect(brief("gemini", { ...b, hook_event_name: "AfterAgent", prompt_response: "ok" })).toEqual(["stop", "done"]);
    expect(brief("gemini", { ...b, hook_event_name: "SessionEnd", reason: "clear" })).toEqual(["end", "idle"]);
    expect(to("gemini", { ...b, hook_event_name: "AfterModel" })).toBeNull();
  });

  it("agy", () => {
    const b = { cwd: "/w", conversationId: "ec33ebf9-0cba-4100-8142-c61503f6c587", workspacePaths: ["/w"], modelName: "m" };
    expect(to("agy", { ...b, hookEventName: "PreInvocation", invocationNum: 3, lastUserInput: "Fix" })).toMatchObject({ cue: "start", state: "working", sessionId: b.conversationId });
    expect(to("agy", { ...b, hookEventName: "PreInvocation", rootConversationId: "other" })).toBeNull();
    const stop = (terminationReason: string, error = "") => to("agy", { ...b, rootConversationId: b.conversationId, hookEventName: "Stop", executionNum: 0, terminationReason, error, fullyIdle: true })!;
    expect(stop("NO_TOOL_CALL").state).toBe("done");
    expect(stop("USER_CANCELED").state).toBe("idle");
    expect(stop("ERROR", "boom")).toMatchObject({ state: "error", message: "boom" });
  });

  it("copilot — 이벤트 이름은 머리말에서", () => {
    const b = { sessionId: "0cb916db-26aa-40f2-86b5-1ba81b225fd2", timestamp: 1, cwd: "/w" };
    expect(brief("copilot", { ...b, source: "new" }, "sessionStart")).toEqual(["session", "idle"]);
    expect(brief("copilot", { ...b, prompt: "x" }, "userPromptSubmitted")).toEqual(["start", "working"]);
    expect(brief("copilot", { ...b, hook_event_name: "Notification", message: "m", notification_type: "permission_prompt" }, "notification")).toEqual(["ask", "waiting"]);
    expect(to("copilot", { ...b, hook_event_name: "Notification", message: "m", notification_type: "agent_idle" }, "notification")).toBeNull();
    expect(brief("copilot", { ...b, stopReason: "end_turn" }, "agentStop")).toEqual(["stop", "done"]);
    expect(to("copilot", { ...b, agentId: "sub" }, "agentStop")).toBeNull();
    expect(to("copilot", { ...b, error: { message: "bad", name: "E" }, recoverable: false }, "errorOccurred")).toMatchObject({ state: "error", message: "bad" });
    expect(to("copilot", { ...b, error: { message: "bad", name: "E" }, recoverable: true }, "errorOccurred")).toBeNull();
    // 실측(1.0.22): 첫 물음은 userPromptSubmitted → sessionStart 순서로 온다. 실패한 차례는 errorOccurred 로만 끝난다
    expect(brief("copilot", { ...b, source: "new", initialPrompt: "x" }, "sessionStart")).toEqual(["start", "working"]);
    expect(brief("copilot", { ...b, error: { message: "bad", name: "Error" }, errorContext: "model_call", recoverable: true }, "errorOccurred")).toEqual(["stop", "error"]);
    expect(to("copilot", b)).toBeNull();
  });

  const grok = { hookEventName: "stop", hook_event_name: "Stop", sessionId: "abc-123", session_id: "abc-123", cwd: "/w", workspaceRoot: "/w", timestamp: "2026-04-14T12:00:00Z", promptId: "p1" };
  it("grok", () => {
    const g = (hookEventName: string, o: Record<string, unknown> = {}) => brief("grok", { ...grok, hookEventName, ...o });
    expect(g("user_prompt_submit")).toEqual(["start", "working"]);
    expect(g("notification", { notificationType: "permission_prompt" })).toEqual(["ask", "waiting"]);
    expect(g("notification", { notificationType: "idle_prompt" })).toEqual(["settle", "idle"]);
    expect(g("notification", { notificationType: "task_complete" })).toBeNull();
    expect(g("stop", { reason: "end_turn", lastAssistantMessage: "ok" })).toEqual(["stop", "done"]);
    expect(g("stop", { reason: "shutdown" })).toEqual(["end", "idle"]);
    expect(g("stop_cancelled", { reason: "user_interrupt" })).toEqual(["stop", "idle"]);
    expect(to("grok", { ...grok, hookEventName: "stop_failure", error: "rate_limit", errorDetails: "429" })).toMatchObject({ state: "error", message: "429", turn: "p1" });
    expect(g("stop_failure", { subagentType: "explore", error: "unknown" })).toBeNull();
  });

  it("cursor — Grok 이 ~/.cursor/hooks.json 을 읽어 보낸 것은 버리고, 이메일은 싣지 않는다", () => {
    const b = { conversation_id: "c1", generation_id: "g1", model: "m", cursor_version: "1.7.2", workspace_roots: ["/w"], user_email: "me@example.com", transcript_path: null };
    expect(to("cursor", { ...b, hook_event_name: "beforeSubmitPrompt", prompt: "x", attachments: [] })).toMatchObject({ cue: "start", turn: "g1", sessionId: "c1" });
    for (const [status, state] of [["completed", "done"], ["aborted", "idle"], ["error", "error"]]) expect(to("cursor", { ...b, hook_event_name: "stop", status, loop_count: 0 })!.state).toBe(state);
    expect(JSON.stringify(to("cursor", { ...b, hook_event_name: "stop", status: "error" }))).not.toContain("example.com");
    expect(to("cursor", grok)).toBeNull();
  });

  it("opencode — 플러그인이 보내는 모양", () => {
    const s = { sessionID: "ses_d38be99f2ffebycRWFYaNckgDC" };
    expect(to("opencode", { ...s, type: "permission.asked", ask: "per_1", message: "shell" })).toMatchObject({ state: "waiting", ask: "per_1", message: "shell", switched: true });
    expect(to("opencode", { ...s, type: "permission.replied", ask: "per_1" })).toMatchObject({ cue: "answer", ask: "per_1" });
    expect(to("opencode", { ...s, type: "session.execution.failed", message: "fake bad request" })).toMatchObject({ state: "error", message: "fake bad request" });
    expect(brief("opencode", { ...s, type: "session.execution.interrupted" })).toEqual(["stop", "idle"]);
    expect(brief("opencode", { ...s, type: "otto.session", status: "idle" })).toEqual(["session", "idle"]);
    expect(brief("opencode", { ...s, type: "otto.session", status: "running" })).toEqual(["start", "working"]);
  });

  it("모양이 이상한 ID 는 싣지 않고, 빈 본문은 버린다", () => {
    expect(to("codex", { hook_event_name: "Stop", session_id: "-x; rm" })).not.toHaveProperty("sessionId");
    for (const cli of Object.keys(SIGNAL_ADAPTERS) as SignalCli[]) expect(to(cli, {})).toBeNull();
  });
});

describe("받는 곳", () => {
  let server: Server | undefined;
  afterEach(() => new Promise<void>((r) => (server ? server.close(() => r()) : r())));
  const open = async () => {
    const got: CliSignal[] = [];
    const hub = new CliSignals((s) => got.push(s), () => now);
    server = createServer((q, r) => void (hub.handle(q, r) || r.writeHead(418).end()));
    await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
    return { got, hub, port: (server.address() as { port: number }).port };
  };
  const post = (port: number, o: { path?: string; method?: string; headers?: Record<string, string>; body?: string } = {}) =>
    new Promise<number>((resolve, reject) => {
      const q = request({ host: "127.0.0.1", port, path: o.path ?? "/cli-hooks/codex", method: o.method ?? "POST", headers: { "content-type": "application/json", "x-otto-pane": "wk1:p1", ...o.headers } }, (r) => {
        r.resume();
        resolve(r.statusCode!);
      });
      q.on("error", reject);
      q.end(o.body ?? '{"hook_event_name":"UserPromptSubmit","session_id":"a"}');
    });
  const sh = (cmd: string, env: Record<string, string>, input: string) =>
    new Promise<{ code: number; out: string }>((resolve) => {
      const p = execFile("/bin/sh", ["-c", cmd], { env: { PATH: "/usr/bin:/bin", ...env } }, (err, stdout, stderr) => resolve({ code: err ? 1 : 0, out: stdout + stderr }));
      p.stdin!.end(input);
    });

  it("제 주소가 아니면 손대지 않고, 모르는 CLI·GET·브라우저·딴 Host·잘못된 칸을 막는다", async () => {
    const { got, port } = await open();
    expect(await post(port, { path: "/hooks" })).toBe(418);
    expect(await post(port, { path: "/cli-hooks/nope" })).toBe(404);
    expect(await post(port, { path: "/cli-hooks/__proto__" })).toBe(404);
    expect(await post(port, { path: "/cli-hooks/claude" })).toBe(404);
    expect(await post(port, { method: "PUT" })).toBe(404);
    expect(await post(port, { headers: { origin: "http://127.0.0.1" } })).toBe(404);
    expect(await post(port, { headers: { host: "evil.example" } })).toBe(404);
    expect(await post(port, { headers: { "content-type": "text/plain" } })).toBe(404);
    expect(await post(port, { headers: { "x-otto-pane": "" } })).toBe(400);
    expect(await post(port, { headers: { "x-otto-pane": "wk1:p1;x" } })).toBe(400);
    expect(await post(port, { body: "{" })).toBe(400);
    expect(await post(port, { body: "[]" })).toBe(400);
    expect(got).toEqual([]);
    expect(await post(port)).toBe(204);
    expect(got).toHaveLength(1);
  });

  it("큰 본문은 413, 그 뒤에도 받는다", async () => {
    const { got, port } = await open();
    const code = await post(port, { body: `{"x":"${"a".repeat(SIGNAL_BODY_MAX)}"}` }).catch(() => 413);
    expect(code).toBe(413);
    expect(await post(port)).toBe(204);
    expect(got).toHaveLength(1);
  });

  it("hook 명령을 진짜 sh 와 curl 로: 칸 안이면 보내고 정해진 답만 낸다. 사용자의 프록시를 타지 않는다", async () => {
    const { got, port } = await open();
    const body = JSON.stringify({ conversationId: "c1", hookEventName: "Stop", terminationReason: "NO_TOOL_CALL", x: "a'b\"$HOME" });
    const cmd = hookCommand(port, "agy", "Stop", '{"decision":"stop"}');
    expect(await sh(cmd, { OTTO_PANE_ID: "wk1:p1", http_proxy: "http://127.0.0.1:9" }, body)).toEqual({ code: 0, out: '{"decision":"stop"}' });
    expect(got).toMatchObject([{ agent: "agy", state: "done", sessionId: "c1" }]);
    expect(await sh(cmd, {}, body)).toEqual({ code: 0, out: '{"decision":"stop"}' });
    expect(got).toHaveLength(1);
  });

  it("copilot 명령은 이벤트 이름을 머리말로 보낸다", async () => {
    const { got, port } = await open();
    expect(await sh(hookCommand(port, "copilot", "agentStop"), { OTTO_PANE_ID: "wk1:p1" }, '{"sessionId":"s","stopReason":"end_turn"}')).toEqual({ code: 0, out: "" });
    expect(got).toMatchObject([{ agent: "copilot", state: "done" }]);
  });

  it("relay 가 꺼져 있어도 0 으로 끝난다", async () => {
    expect(await sh(hookCommand(9, "codex", "Stop"), { OTTO_PANE_ID: "wk1:p1" }, "{}")).toEqual({ code: 0, out: "" });
  });

  it("같은 상태가 되풀이되면 한 번만 알리고, forget 하면 새로 시작한다", async () => {
    const { got, hub, port } = await open();
    await post(port);
    await post(port);
    expect(got).toHaveLength(1);
    expect(hub.get("wk1:p1")?.state).toBe("working");
    hub.forget("wk1:p1");
    expect(hub.get("wk1:p1")).toBeNull();
    await post(port, { body: '{"hook_event_name":"UserPromptSubmit","session_id":"b"}' });
    expect(got.at(-1)?.sessionId).toBe("b");
  });
});
