import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { CAP_REPO_ROOT, HerdrPane, HookEvent, RELAY_CAPS, RelayToCore, type PermRequest } from "@otto/shared";
import { EventBuffer } from "./buffer.ts";
import { DEFAULTS, PERMISSION_HOOK_TIMEOUT_S, RelayConfig } from "./config.ts";
import { backoffMs, CoreLink } from "./core-link.ts";
import { toPane } from "./herdr.ts";
import { HookServer, isAutomated, paneFrom, toHookEvent } from "./hooks.ts";
import { addRelayHooks, hookUrl, removeRelayHooks, sessionStartCommand, type Settings } from "./settings-hooks.ts";

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(path.join(os.tmpdir(), "otto-relay-"));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const ev = (n: number): HookEvent => ({ hook: "UserPromptSubmit", sessionId: "s1", pane: null, cwd: "/p", prompt: `요청 ${n}` });

describe("이벤트 버퍼", () => {
  it("ack 된 것만 지우고, 다시 열어도 seq 와 남은 이벤트가 이어진다", () => {
    const d = tmp();
    const b = new EventBuffer(d);
    for (let i = 1; i <= 5; i++) b.append(`2026-10-18T00:00:0${i}.000Z`, ev(i));
    b.ack(3);
    expect(b.after(0).map((e) => e.seq)).toEqual([4, 5]);

    const again = new EventBuffer(d);
    expect(again.epoch).toBe(b.epoch);
    expect(again.after(0).map((e) => e.ev.prompt)).toEqual(["요청 4", "요청 5"]);
    expect(again.append("2026-10-18T00:00:09.000Z", ev(6)).seq).toBe(6);
  });

  it("모두 ack 되면 파일을 비운다. 다시 열어도 seq 는 이어진다", () => {
    const d = tmp();
    const b = new EventBuffer(d);
    b.append("2026-10-18T00:00:01.000Z", ev(1));
    b.append("2026-10-18T00:00:02.000Z", ev(2));
    b.ack(2);
    expect(readFileSync(path.join(d, "events.jsonl"), "utf8")).toBe("");
    expect(new EventBuffer(d).append("2026-10-18T00:00:03.000Z", ev(3)).seq).toBe(3);
  });

  it("쓰다 끊긴 마지막 줄은 버린다", () => {
    const d = tmp();
    const b = new EventBuffer(d);
    b.append("2026-10-18T00:00:01.000Z", ev(1));
    writeFileSync(path.join(d, "events.jsonl"), `${readFileSync(path.join(d, "events.jsonl"), "utf8")}{"seq":2,"at":"x","ev":{"ho`);
    expect(new EventBuffer(d).after(0).map((e) => e.seq)).toEqual([1]);
  });

  it("상태 파일을 잃으면 epoch 를 새로 만들고 남은 이벤트 파일은 치워 둔다", () => {
    const d = tmp();
    const b = new EventBuffer(d);
    b.append("2026-10-18T00:00:01.000Z", ev(1));
    rmSync(path.join(d, "state.json"));
    const c = new EventBuffer(d);
    expect(c.epoch).not.toBe(b.epoch);
    expect(c.size).toBe(0);
    expect(c.append("2026-10-18T00:00:02.000Z", ev(2)).seq).toBe(1);
  });
});

describe("hook 입력", () => {
  it("StopFailure: 오류 종류에 자세한 글을 붙인다(로그인 문제 판단이 글을 본다)", () => {
    const e = toHookEvent({ hook_event_name: "StopFailure", session_id: "s1", error: "invalid_request", error_details: "자세히", last_assistant_message: "Your apiKeyHelper script is failing" }, "w1:p1");
    expect(e!.error).toBe("invalid_request · 자세히 · Your apiKeyHelper script is failing");
    expect(toHookEvent({ hook_event_name: "StopFailure", session_id: "s1", error: "rate_limit" }, null)!.error).toBe("rate_limit");
  });
  it("이벤트별로 필요한 값만, 마지막 답은 길어도 자르지 않는다(20만 자 넘을 때만)", () => {
    const e = toHookEvent(
      { hook_event_name: "Stop", session_id: "s1", cwd: "/p", last_assistant_message: "가".repeat(30_000), transcript_path: "/x" },
      "w1:p3",
    );
    expect(e).toMatchObject({ hook: "Stop", sessionId: "s1", pane: "w1:p3", cwd: "/p" });
    expect(e!.lastMessage!.length).toBe(30_000);
    expect(toHookEvent({ hook_event_name: "UserPromptSubmit", session_id: "s1", prompt: "나".repeat(300_000) }, null)!.prompt!.length).toBe(200_001);
    expect(toHookEvent({ hook_event_name: "PreToolUse", session_id: "s1" }, null)).toBeNull();
    expect(toHookEvent({ hook_event_name: "Stop" }, null)).toBeNull();
  });

  it("요청 글의 붙여넣기 감싸개(<pasted_content id>)는 벗기고, 보통 글은 그대로", () => {
    const body = "1줄\n```sh\npnpm test\n```\n4줄";
    const e = toHookEvent({ hook_event_name: "UserPromptSubmit", session_id: "s1", prompt: `\n\n<pasted_content id="7773">\n${body}\n</pasted_content id="7773">\n` }, null);
    expect(e!.prompt).toBe(body);
    expect(toHookEvent({ hook_event_name: "UserPromptSubmit", session_id: "s1", prompt: " 짧은 글 " }, null)!.prompt).toBe(" 짧은 글 ");
  });

  it("Stop 의 background_tasks 는 종류·상태·설명만 넘긴다(명령은 안 보냄)", () => {
    const e = toHookEvent(
      {
        hook_event_name: "Stop",
        session_id: "s1",
        background_tasks: [
          { id: "t1", type: "subagent", status: "running", description: "코드 조사", agent_type: "Explore" },
          { id: "t2", type: "shell", status: "running", description: "dev", command: "MOMO_X=1 pnpm dev" },
          "이상한 값",
        ],
      },
      null,
    );
    expect(e!.background).toEqual([
      { type: "subagent", status: "running", description: "코드 조사" },
      { type: "shell", status: "running", description: "dev" },
    ]);
    expect(toHookEvent({ hook_event_name: "Stop", session_id: "s1" }, null)!.background).toBeUndefined();
  });

  it("pane 헤더는 herdr 형식일 때만", () => {
    expect(paneFrom("w1:pT")).toBe("w1:pT");
    expect(paneFrom("")).toBeNull();
    expect(paneFrom("$HERDR_PANE_ID")).toBeNull();
    expect(paneFrom(undefined)).toBeNull();
  });

  it("herdr agent 정보 → pane (Claude Code 만)", () => {
    expect(
      toPane({
        agent: "claude",
        agent_session: { value: "s9" },
        agent_status: "blocked",
        cwd: "/p",
        pane_id: "w1:p1",
        tab_id: "w1:t1",
        terminal_title_stripped: "◐ 모모",
      }),
    ).toEqual({ pane: "w1:p1", tabId: "w1:t1", sessionId: "s9", status: "blocked", cwd: "/p", title: "모모" });
    expect(toPane({ agent: "codex", pane_id: "w1:p2" })).toBeNull();
    expect(toPane({ agent: "claude", pane_id: "w1:p2", agent_status: "weird" })!.status).toBe("unknown");
  });
});

describe("hook 서버", () => {
  async function setup(holdMs = 5000, background?: (sessionId: string) => boolean, asking?: () => Promise<boolean | null>) {
    const got: { events: HookEvent[]; perms: PermRequest[]; closed: [string, string][] } = { events: [], perms: [], closed: [] };
    // 진짜 시계(몇 ms 기다리기) 대신, 서버가 sink 를 부를 때마다 조건을 다시 본다 — 부하가 커도 사건이 오면 바로 넘어간다
    const waiters: (() => void)[] = [];
    const changed = () => {
      for (const w of waiters.splice(0)) w();
    };
    const until = (ok: () => boolean) =>
      new Promise<void>((resolve) => {
        const check = () => (ok() ? resolve() : void waiters.push(check));
        check();
      });
    const srv = new HookServer(
      {
        event: (e) => {
          got.events.push(e);
          changed();
        },
        permRequest: (r) => {
          got.perms.push(r);
          changed();
        },
        permClosed: (id, why) => {
          got.closed.push([id, why]);
          changed();
        },
      },
      { holdMs, ...(background ? { background } : {}), ...(asking ? { asking, recheckMs: 5 } : {}) },
    );
    const port = await srv.listen(0);
    const post = (body: unknown, headers: Record<string, string> = {}, signal?: AbortSignal) =>
      fetch(`http://127.0.0.1:${port}/hooks`, {
        method: "POST",
        // 기본은 herdr 안 세션(pane 헤더 있음)
        headers: { "content-type": "application/json", "x-herdr-pane": "w1:p1", ...headers },
        body: JSON.stringify(body),
        ...(signal ? { signal } : {}),
      });
    /** 권한 요청이 n 개 relay 에 닿을 때까지 */
    const perms = (n: number) => until(() => got.perms.length >= n);
    /** 붙잡던 요청이 n 개 닫힐(terminal·timeout) 때까지 */
    const closed = (n: number) => until(() => got.closed.length >= n);
    return { srv, got, post, port, perms, closed };
  }
  const perm = { hook_event_name: "PermissionRequest", session_id: "s1", cwd: "/p", tool_name: "Bash", tool_input: { command: "pnpm install" } };

  it("SessionStart command hook(curl)이 pane 과 함께 relay 에 닿는다", async () => {
    const { srv, got, port } = await setup();
    const body = JSON.stringify({ hook_event_name: "SessionStart", session_id: "s2", cwd: "/p", source: "clear" });
    const code = await new Promise<number | null>((resolve) => {
      const c = spawn("bash", ["-c", sessionStartCommand(hookUrl(port))], { env: { ...process.env, HERDR_PANE_ID: "w1:p9", CLAUDE_CODE_ENTRYPOINT: "cli" } });
      c.on("close", resolve);
      c.stdin.end(body);
    });
    expect(code).toBe(0);
    expect(got.events).toEqual([{ hook: "SessionStart", sessionId: "s2", pane: "w1:p9", cwd: "/p", source: "clear" }]);
    srv.close();
  });

  it("자동 실행(claude -p 등 X-Claude-Entrypoint sdk-*)은 이벤트도 권한 요청도 core 로 넘기지 않는다", async () => {
    const { srv, got, post, port } = await setup();
    for (const ep of ["sdk-cli", "sdk-ts"]) {
      const r = await post({ hook_event_name: "UserPromptSubmit", session_id: "auto", prompt: "자동" }, { "x-claude-entrypoint": ep });
      expect(r.status).toBe(200);
      expect(await r.text()).toBe("");
      const p = await post(perm, { "x-claude-entrypoint": ep });
      expect(p.status).toBe(200);
    }
    // SessionStart(curl)도 같은 머리글을 싣는다
    const code = await new Promise<number | null>((resolve) => {
      const c = spawn("bash", ["-c", sessionStartCommand(hookUrl(port))], { env: { ...process.env, HERDR_PANE_ID: "", CLAUDE_CODE_ENTRYPOINT: "sdk-cli" } });
      c.on("close", resolve);
      c.stdin.end(JSON.stringify({ hook_event_name: "SessionStart", session_id: "auto", cwd: "/p", source: "startup" }));
    });
    expect(code).toBe(0);
    await post({ hook_event_name: "UserPromptSubmit", session_id: "s1", prompt: "사람" }, { "x-claude-entrypoint": "cli" });
    expect(got.events.map((e) => e.sessionId)).toEqual(["s1"]);
    expect(got.perms).toHaveLength(0);
    expect([undefined, "", "cli", "claude-vscode"].map((v) => isAutomated(v))).toEqual([false, false, false, false]);
    srv.close();
  });

  it("백그라운드 세션(데몬이 띄움)이 실어 온 칸은 버린다 — 남의 칸이라 그 칸의 세션을 끝내게 된다", async () => {
    const { srv, got, post, perms } = await setup(5000, (id) => id === "bg1");
    await post({ hook_event_name: "SessionStart", session_id: "bg1", cwd: "/other", source: "startup" }, { "x-herdr-pane": "w2X:p1" });
    await post({ hook_event_name: "UserPromptSubmit", session_id: "s1", prompt: "사람" }, { "x-herdr-pane": "w2X:p1" });
    expect(got.events.map((e) => [e.sessionId, e.pane, e.bgSession])).toEqual([
      ["bg1", null, true],
      ["s1", "w2X:p1", undefined],
    ]);
    // 칸이 없으면 권한 요청도 붙잡지 않는다(herdr 밖 세션과 같이)
    const r = await post({ ...perm, session_id: "bg1" }, { "x-herdr-pane": "w2X:p1" });
    expect(r.status).toBe(200);
    void post(perm);
    await perms(1);
    expect(got.perms.map((p) => p.sessionId)).toEqual(["s1"]);
    srv.close();
  });

  it("일반 hook 은 바로 빈 응답, 이벤트는 넘긴다", async () => {
    const { srv, got, post } = await setup();
    const r = await post({ hook_event_name: "UserPromptSubmit", session_id: "s1", prompt: "안녕" }, { "x-herdr-pane": "w1:p1" });
    expect(r.status).toBe(200);
    expect(await r.text()).toBe("");
    expect(got.events).toEqual([{ hook: "UserPromptSubmit", sessionId: "s1", pane: "w1:p1", cwd: null, prompt: "안녕" }]);
    srv.close();
  });

  it("브라우저 요청(Origin)·JSON 아닌 요청은 거부", async () => {
    const { srv, got, post, port } = await setup();
    expect((await post({ hook_event_name: "Stop", session_id: "s1" }, { origin: "https://evil.example" })).status).toBe(404);
    const plain = await fetch(`http://127.0.0.1:${port}/hooks`, { method: "POST", headers: { "content-type": "text/plain" }, body: "{}" });
    expect(plain.status).toBe(404);
    expect(got.events).toHaveLength(0);
    srv.close();
  });

  it("권한 요청: 결정이 오면 hook 응답으로 돌려준다", async () => {
    const { srv, got, post, perms } = await setup();
    const pending = post(perm, { "x-herdr-pane": "w1:p1" });
    await perms(1);
    expect(got.perms[0]).toMatchObject({ sessionId: "s1", pane: "w1:p1", toolName: "Bash", toolInput: { command: "pnpm install" } });
    expect(await srv.decide(got.perms[0]!.reqId, "deny", "아직 안 돼")).toEqual({ ok: true });
    expect(await (await pending).json()).toEqual({
      hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "deny", message: "아직 안 돼" } },
    });
    // 두 번 결정할 수 없다
    expect((await srv.decide(got.perms[0]!.reqId, "allow")).ok).toBe(false);
    expect(got.closed).toEqual([]);
    srv.close();
  });

  it("질문(AskUserQuestion): 질문 전체를 따로 보내고, 답이 오면 원래 입력에 answers 를 붙여 허용한다", async () => {
    const { srv, got, post, perms } = await setup();
    const long = "아주 긴 설명 ".repeat(600);
    const questions = [
      { question: "어떤 방식으로 할까요?", header: "방식", multiSelect: false, options: [{ label: "A (추천)", description: long }, { label: "B", description: "나중에" }] },
      { question: "무엇을 넣을까요?", header: "범위", multiSelect: true, options: [{ label: "사진", description: "" }, { label: "글", description: "" }] },
    ];
    const pending = post({ ...perm, tool_name: "AskUserQuestion", tool_input: { questions } });
    await perms(1);
    // 카드용 toolInput 은 잘려도 questions 는 그대로
    expect(got.perms[0]!.questions).toEqual(questions);
    const answers = { "어떤 방식으로 할까요?": "A (추천)", "무엇을 넣을까요?": "사진, 글" };
    expect(await srv.decide(got.perms[0]!.reqId, "allow", undefined, answers)).toEqual({ ok: true });
    expect(await (await pending).json()).toEqual({
      hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow", updatedInput: { questions, answers } } },
    });
    srv.close();
  });

  it("질문 모양이 다르면 questions 없이 보통 권한 요청으로", async () => {
    const { srv, got, post, perms } = await setup();
    void post({ ...perm, tool_name: "AskUserQuestion", tool_input: { questions: "이상함" } });
    await perms(1);
    expect(got.perms[0]!.questions).toBeUndefined();
    srv.close();
  });

  it("권한 요청: 터미널에서 먼저 답하면(연결 닫힘) terminal 로 알리고, 늦은 결정은 실패", async () => {
    const { srv, got, post, perms, closed } = await setup();
    const ac = new AbortController();
    const pending = post(perm, {}, ac.signal).catch(() => null);
    await perms(1);
    ac.abort();
    await pending;
    await closed(1);
    expect(got.closed).toEqual([[got.perms[0]!.reqId, "terminal"]]);
    expect((await srv.decide(got.perms[0]!.reqId, "allow")).ok).toBe(false);
    srv.close();
  });

  it("권한 요청: 연결이 그대로여도 같은 도구가 실행되면(PostToolUse) 터미널에서 허용된 것", async () => {
    const { srv, got, post, perms } = await setup();
    const pending = post(perm);
    // 두 요청이 닿는 차례를 정해 둔다(got.perms[0] 이 pending 것)
    await perms(1);
    const other = post({ ...perm, tool_input: { command: "pnpm build" } });
    await perms(2);
    // 다른 세션·다른 입력의 실행은 상관없다
    await post({ hook_event_name: "PostToolUse", session_id: "s2", tool_name: "Bash", tool_input: perm.tool_input, tool_use_id: "t0" });
    await post({ hook_event_name: "PostToolUse", session_id: "s1", tool_name: "Bash", tool_input: { command: "ls" }, tool_use_id: "t1" });
    expect(got.closed).toEqual([]);
    const ran = await post({ hook_event_name: "PostToolUseFailure", session_id: "s1", tool_name: "Bash", tool_input: perm.tool_input, tool_use_id: "t2", error: "exit 1" });
    expect(ran.status).toBe(200);
    expect(await (await pending).text()).toBe("");
    expect(got.closed).toEqual([[got.perms[0]!.reqId, "terminal"]]);
    expect(srv.heldCount).toBe(1);
    // PostToolUse 는 core 로 보내지 않는다
    expect(got.events).toEqual([]);
    srv.close();
    await other;
  });

  it("권한 요청: 그 세션의 차례가 끝나면(Stop 등) 남은 요청은 터미널에서 결정된 것(거절 포함)", async () => {
    const { srv, got, post, perms } = await setup();
    const a = post(perm);
    // 두 요청이 닿는 차례를 정해 둔다(got.perms[0] 이 s1 것)
    await perms(1);
    const b = post({ ...perm, session_id: "s2" });
    await perms(2);
    await post({ hook_event_name: "Stop", session_id: "s1", last_assistant_message: "거절돼서 멈춤" });
    expect(await (await a).text()).toBe("");
    expect(got.closed).toEqual([[got.perms[0]!.reqId, "terminal"]]);
    expect(got.events.map((e) => e.hook)).toEqual(["Stop"]);
    expect(srv.heldCount).toBe(1);
    srv.close();
    await b;
  });

  it("권한 요청(O-104): 창이 떠 있는 채 새 글을 보내면(대기열) 카드를 거두지 않고, 그 뒤의 결정이 세션에 간다", async () => {
    let looked = 0;
    const { srv, got, post, perms } = await setup(5000, undefined, async () => (looked++, true));
    const pending = post(perm);
    await perms(1);
    await post({ hook_event_name: "UserPromptSubmit", session_id: "s1", prompt: "이것도 해 줘" });
    await post({ hook_event_name: "Stop", session_id: "s1", last_assistant_message: "본 차례 끝" });
    await new Promise((r) => setTimeout(r, 30));
    expect(looked).toBeGreaterThan(0);
    expect(got.closed).toEqual([]);
    expect((await srv.decide(got.perms[0]!.reqId, "allow")).ok).toBe(true);
    expect(await (await pending).json()).toMatchObject({ hookSpecificOutput: { decision: { behavior: "allow" } } });
    srv.close();
  });

  it("권한 요청(O-104): 창이 사라진 뒤의 새 글이면 거둔다. 한 번만 안 보이거나 모르면 둔다", async () => {
    const say: (boolean | null)[] = [false, true, null, false, false];
    const { srv, got, post, perms, closed } = await setup(5000, undefined, async () => say.shift() ?? null);
    const pending = post(perm);
    await perms(1);
    const prompt = () => post({ hook_event_name: "UserPromptSubmit", session_id: "s1", prompt: "다음" });
    for (let i = 0; i < 2; i++) {
      await prompt();
      await new Promise((r) => setTimeout(r, 30));
      expect(got.closed).toEqual([]);
    }
    await prompt();
    await closed(1);
    expect(got.closed).toEqual([[got.perms[0]!.reqId, "terminal"]]);
    await pending;
    srv.close();
  });

  it("권한 요청(O-104): 떠 있던 창이 hook 없이 사라지면(Esc·자동 거절) herdr 상태로 알고 거둔다. 본 적 없는 창은 두고 본다", async () => {
    let up = false;
    const { srv, got, post, perms, closed } = await setup(5000, undefined, async () => up);
    const pending = post(perm);
    await perms(1);
    srv.paneStatus("s1", "working");
    await new Promise((r) => setTimeout(r, 30));
    expect(got.closed).toEqual([]);
    up = true;
    srv.paneStatus("s1", "blocked");
    srv.paneStatus("s1", "working");
    await new Promise((r) => setTimeout(r, 30));
    expect(got.closed).toEqual([]);
    up = false;
    srv.paneStatus("s1", "working");
    await closed(1);
    expect(srv.heldCount).toBe(0);
    await pending;
    srv.close();
  });

  it("권한 요청: herdr 밖 세션(pane 없음)은 붙잡지 않고 바로 결정 없음 — 모모가 없을 때와 같게", async () => {
    const { srv, got, post } = await setup();
    const r = await post(perm, { "x-herdr-pane": "" });
    expect(await r.text()).toBe("");
    expect(got.perms).toEqual([]);
    expect(srv.heldCount).toBe(0);
    srv.close();
  });

  it("권한 요청: 시간이 다 되면 결정 없음 + timeout", async () => {
    const { srv, got, post } = await setup(50);
    const r = await post(perm);
    expect(await r.text()).toBe("");
    expect(got.closed).toEqual([[got.perms[0]!.reqId, "timeout"]]);
    srv.close();
  });

  it("권한 요청: core 와 끊겨도 놓지 않고, 다시 붙으면(resendHeld) 같은 요청을 다시 보내 그 결정이 세션에 간다", async () => {
    const { srv, got, post, perms } = await setup();
    // 끊기기 전부터 붙잡던 것
    const before = post(perm);
    await perms(1);
    // core 가 없는 동안 온 것(sink 는 보내지 못해도 relay 는 붙잡는다)
    const during = post({ ...perm, tool_input: { command: "pnpm build" } });
    await perms(2);
    expect(srv.heldCount).toBe(2);
    // 다시 붙음: 같은 reqId·내용 그대로 다시 보낸다
    expect(srv.resendHeld()).toBe(2);
    expect(got.perms.slice(2)).toEqual(got.perms.slice(0, 2));
    expect(await srv.decide(got.perms[2]!.reqId, "allow")).toEqual({ ok: true });
    expect(await srv.decide(got.perms[3]!.reqId, "deny", "아직")).toEqual({ ok: true });
    expect((await (await before).json()).hookSpecificOutput.decision.behavior).toBe("allow");
    expect((await (await during).json()).hookSpecificOutput.decision.behavior).toBe("deny");
    // 결정한 것은 다시 보내지 않는다
    expect(srv.resendHeld()).toBe(0);
    expect(got.closed).toEqual([]);
    srv.close();
  });

  it("권한 요청: relay 를 끄면(releaseAll) 붙잡던 것을 모두 결정 없음으로 돌려준다", async () => {
    const { srv, post, perms } = await setup();
    const pending = post(perm);
    await perms(1);
    expect(srv.heldCount).toBe(1);
    srv.releaseAll();
    expect(await (await pending).text()).toBe("");
    srv.close();
  });
});

describe("settings.json hook", () => {
  const url = hookUrl(8790);
  const existing: Settings = {
    theme: "dark",
    hooks: { SessionStart: [{ matcher: "*", hooks: [{ type: "command", command: "herdr-hook.sh" }] }] },
  };

  it("넣기: 기존 hook 은 그대로, 여러 번 해도 같다", () => {
    const once = addRelayHooks(existing, url, 1800);
    expect(addRelayHooks(once, url, 1800)).toEqual(once);
    expect(once.theme).toBe("dark");
    expect(once.hooks!.SessionStart).toHaveLength(2);
    expect(once.hooks!.SessionStart![0]).toEqual(existing.hooks!.SessionStart![0]);
    expect(once.hooks!.PermissionRequest![0]!.hooks![0]).toMatchObject({ type: "http", url, timeout: 1800, allowedEnvVars: ["HERDR_PANE_ID", "CLAUDE_CODE_ENTRYPOINT"] });
    expect(once.hooks!.Stop![0]!.hooks![0]).toMatchObject({ timeout: 5 });
    expect(Object.keys(once.hooks!).sort()).toEqual(
      ["Notification", "PermissionRequest", "PostToolUse", "PostToolUseFailure", "SessionEnd", "SessionStart", "Stop", "StopFailure", "SubagentStart", "SubagentStop", "UserPromptSubmit"].sort(),
    );
    // SessionStart 는 http 를 지원하지 않아 command(curl) 로
    expect(once.hooks!.SessionStart![1]!.hooks![0]).toEqual({ type: "command", command: sessionStartCommand(url), timeout: 5 });
    expect(once.hooks!.Stop![0]!.hooks![0]).toMatchObject({
      headers: { "X-Herdr-Pane": "$HERDR_PANE_ID", "X-Claude-Entrypoint": "$CLAUDE_CODE_ENTRYPOINT" },
      allowedEnvVars: ["HERDR_PANE_ID", "CLAUDE_CODE_ENTRYPOINT"],
    });
  });

  it("다시 넣기: 예전(머리글 없는) SessionStart 명령도 우리 것으로 알아보고 바꾼다", () => {
    const oldCmd = `curl -s -m 2 -o /dev/null -X POST -H 'Content-Type: application/json' -H "X-Herdr-Pane: \${HERDR_PANE_ID:-}" --data-binary @- '${url}' || true`;
    const old: Settings = { hooks: { SessionStart: [...existing.hooks!.SessionStart!, { hooks: [{ type: "command", command: oldCmd, timeout: 5 }] }] } };
    const next = addRelayHooks(old, url, 1800);
    expect(next.hooks!.SessionStart!.map((g) => g.hooks![0]!.command)).toEqual(["herdr-hook.sh", sessionStartCommand(url)]);
    expect(removeRelayHooks(old, url).hooks!.SessionStart).toEqual(existing.hooks!.SessionStart);
  });

  it("SessionStart 명령은 출력 없이 hook 본문을 relay 에 넘기고, relay 가 꺼져 있어도 성공한다", () => {
    const cmd = sessionStartCommand(url);
    expect(cmd).toContain("-o /dev/null");
    expect(cmd).toContain("--data-binary @-");
    expect(cmd).toContain(`'${url}'`);
    expect(cmd.endsWith("|| true")).toBe(true);
    const r = spawnSync("bash", ["-c", sessionStartCommand(hookUrl(1))], { input: "{}", env: { ...process.env, HERDR_PANE_ID: "" } });
    expect(r.status).toBe(0);
    expect(r.stdout.toString()).toBe("");
  });

  it("권한 hook 기다림은 7일, relay 는 30초 먼저 끝내고 그 값이 설정 스키마를 통과한다", () => {
    expect(PERMISSION_HOOK_TIMEOUT_S).toBe(604_800);
    expect(DEFAULTS.holdSeconds).toBe(604_770);
    // relay 의 setTimeout 은 2^31−1ms(약 24.8일)를 넘으면 바로 터진다
    expect(DEFAULTS.holdSeconds * 1000).toBeLessThan(2 ** 31 - 1);
    expect(RelayConfig.safeParse({ host: "macbook-pro", coreUrl: DEFAULTS.coreUrl, hookPort: DEFAULTS.hookPort, holdSeconds: DEFAULTS.holdSeconds }).success).toBe(true);
    const s = addRelayHooks({}, url, PERMISSION_HOOK_TIMEOUT_S);
    expect(s.hooks!.PermissionRequest![0]!.hooks![0]).toMatchObject({ timeout: 604_800 });
  });

  it("빼기: 원래대로 돌아간다", () => {
    expect(removeRelayHooks(addRelayHooks(existing, url, 1800), url)).toEqual(existing);
    expect(removeRelayHooks(addRelayHooks({}, url, 1800), url)).toEqual({});
  });
});

describe("core 연결", () => {
  /** 보낸 것을 기록하는 가짜 WebSocket */
  class FakeWS extends EventTarget {
    static last: FakeWS;
    readyState = 1;
    sent: unknown[] = [];
    constructor(_url: string) {
      super();
      FakeWS.last = this;
      queueMicrotask(() => this.dispatchEvent(new Event("open")));
    }
    send(s: string) {
      this.sent.push(JSON.parse(s));
    }
    close() {}
    receive(m: unknown) {
      this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(m) }));
    }
  }

  it("hello → welcome(lastSeq) 이면 그 다음 이벤트부터 다시 보내고 ack 로 지운다", async () => {
    const buffer = new EventBuffer(tmp());
    for (let i = 1; i <= 4; i++) buffer.append(`2026-10-18T00:00:0${i}.000Z`, ev(i));
    let ready = 0;
    const link = new CoreLink({
      url: "ws://x",
      host: "mbp",
      token: "t".repeat(40),
      version: "0.1.0",
      buffer,
      WebSocketImpl: FakeWS as unknown as typeof WebSocket,
      handlers: { onReady: () => ready++, onDown: () => {}, onDecision: () => {}, onPrompt: () => {}, onInterrupt: () => {}, onWorktreeRemove: () => {}, onSessionExit: () => {}, onTranscript: () => {}, onSession: () => {}, onTrust: () => {}, onStatusDoc: () => {}, onRefresh: () => {}, onLive: () => {}, onCommands: () => {}, onDocs: () => {} },
    });
    link.start();
    await new Promise((r) => setTimeout(r, 0));
    const ws = FakeWS.last;
    expect(ws.sent[0]).toMatchObject({ t: "hello", host: "mbp", epoch: buffer.epoch });
    expect(link.isReady).toBe(false);
    ws.receive({ t: "welcome", lastSeq: 2 });
    expect(ready).toBe(1);
    expect(ws.sent.slice(1).map((m) => (m as { seq: number }).seq)).toEqual([3, 4]);
    ws.receive({ t: "ack", seq: 4 });
    expect(buffer.size).toBe(0);
    link.stop();
  });

  it("hello 에 prompt.files 능력을 알리고, prompt 의 files 를 넘긴다(없으면 빈 목록)", async () => {
    const got: unknown[][] = [];
    const link = new CoreLink({
      url: "ws://x",
      host: "mbp",
      token: "t".repeat(40),
      version: "0.1.0",
      buffer: new EventBuffer(tmp()),
      WebSocketImpl: FakeWS as unknown as typeof WebSocket,
      handlers: { onReady: () => {}, onDown: () => {}, onDecision: () => {}, onPrompt: (...a) => void got.push(a), onInterrupt: () => {}, onWorktreeRemove: () => {}, onSessionExit: () => {}, onTranscript: () => {}, onSession: () => {}, onTrust: () => {}, onStatusDoc: () => {}, onRefresh: () => {}, onLive: () => {}, onCommands: () => {}, onDocs: () => {} },
    });
    link.start();
    await new Promise((r) => setTimeout(r, 0));
    const ws = FakeWS.last;
    expect(ws.sent[0]).toMatchObject({ t: "hello", caps: ["prompt.files", "prompt.anyfile", "status.doc", "refresh", "cc.live", "cc.commands", "docs", "files", "files.tab", "cc.trust", "cc.model", "cc.mode", "cc.effort", "cc.restart", "cc.model.label", "cc.memo", "files.icon", "cc.repoRoot", "files.scratch", "dirs.browse", "files.home", "term", "files.media"] });
    ws.receive({ t: "welcome", lastSeq: 0 });
    const file = { mime: "application/pdf", name: "설계서.pdf", data: "JVBERi0xLjc=" };
    ws.receive({ t: "prompt", cmdId: "c1", pane: "w1:p1", text: "설계대로", files: [file] });
    ws.receive({ t: "prompt", cmdId: "c2", pane: "w1:p1", text: "글만" });
    expect(got).toEqual([
      ["c1", "w1:p1", "설계대로", [], [file]],
      ["c2", "w1:p1", "글만", [], []],
    ]);
    link.stop();
  });

  it("옛 core 가 보내는 shell.* 에는 없어졌다고 답하고, 모르는 메시지는 버린다(기록에 내용을 남기지 않는다)", async () => {
    const logs: string[] = [];
    const none = () => {};
    const link = new CoreLink({
      url: "ws://x",
      host: "mbp",
      token: "t".repeat(40),
      version: "0.1.0",
      buffer: new EventBuffer(tmp()),
      log: (m) => logs.push(m),
      WebSocketImpl: FakeWS as unknown as typeof WebSocket,
      handlers: { onReady: none, onDown: none, onDecision: none, onPrompt: none, onInterrupt: none, onWorktreeRemove: none, onSessionExit: none, onTranscript: none, onSession: none, onTrust: none, onStatusDoc: none, onRefresh: none, onLive: none, onCommands: none, onDocs: none },
    });
    link.start();
    await new Promise((r) => setTimeout(r, 0));
    const ws = FakeWS.last;
    ws.receive({ t: "welcome", lastSeq: 0 });
    ws.sent.length = 0;
    logs.length = 0;
    ws.receive({ t: "shell.open", shellId: "sh1", cols: 80, rows: 24 });
    ws.receive({ t: "shell.list", cmdId: "c1" });
    ws.receive({ t: "shell.input", shellId: "sh1", data: "비밀" });
    ws.receive({ t: "future.thing", secret: "비밀" });
    expect(ws.sent).toMatchObject([{ t: "shell.exit", shellId: "sh1", code: null }, { t: "shell.list.result", cmdId: "c1", shells: [] }]);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain("future.thing");
    expect(logs[0]).not.toContain("비밀");
    link.stop();
  });

  it("repoRoot(F2-4): 새 relay ↔ 옛 core·옛 relay ↔ 새 core 어느 쪽도 깨지지 않는다(칸 없이 예전 그대로)", () => {
    const pane = { pane: "w1:p1", tabId: "t1", sessionId: "s1", status: "idle", cwd: "/p/foo/apps/web", title: "x" };
    const withRoot = { t: "herdr", at: "2026-12-08T00:00:00.000Z", pane: { ...pane, repoRoot: "/p/foo" } };
    // 옛 core(repoRoot 를 모르는 스키마): 칸만 버리고 메시지는 받는다
    const OldPane = HerdrPane.omit({ repoRoot: true });
    const OldEvent = HookEvent.omit({ repoRoot: true });
    expect(OldPane.parse(withRoot.pane)).not.toHaveProperty("repoRoot");
    expect(OldEvent.parse({ ...ev(1), repoRoot: "/p" })).not.toHaveProperty("repoRoot");
    // 새 core: 옛 relay(칸 없음)·새 relay(칸 있음) 둘 다 받는다. 절대 경로가 아니면 거절
    expect(RelayToCore.parse({ ...withRoot, pane })).toMatchObject({ pane: { cwd: "/p/foo/apps/web" } });
    expect(RelayToCore.parse({ ...withRoot, pane })).not.toHaveProperty("pane.repoRoot");
    expect(RelayToCore.parse(withRoot)).toMatchObject({ pane: { repoRoot: "/p/foo" } });
    expect(RelayToCore.safeParse({ t: "event", seq: 1, at: "2026-12-08T00:00:00.000Z", ev: { ...ev(1), repoRoot: "p" } }).success).toBe(false);
    // 원격 주소: 없어도(옛 relay) 되고, 꼴이 틀리면(계정·토큰이 섞인 글) 그 칸만 버리고 소식은 받는다
    expect(HerdrPane.parse({ ...withRoot.pane, remote: "github.com/o/foo" }).remote).toBe("github.com/o/foo");
    expect(HerdrPane.parse({ ...withRoot.pane, remote: null }).remote).toBeNull();
    expect(HookEvent.parse({ ...ev(1), repoRoot: "/p", remote: "https://u:SECRET@github.com/o/foo" }).remote).toBeUndefined();
    // core hello caps 상한(O-55 부터 40) 안
    expect(RELAY_CAPS.length).toBeLessThanOrEqual(40);
    expect(RELAY_CAPS).toContain(CAP_REPO_ROOT);
  });

  it("재연결 간격은 1초부터 두 배씩, 최대 30초", () => {
    expect([0, 1, 2, 3, 4, 5, 9].map(backoffMs)).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000]);
  });
});
