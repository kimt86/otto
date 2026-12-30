import { describe, expect, it } from "vitest";
import { agentOfCommand, AGENTS, resumeCommand } from "./agents.ts";
import { CliSignal, foldCliSignal, isCliSessionId, isPaneName, type CliPaneState } from "./cli-signals.ts";

const sig = (cue: CliSignal["cue"], state: CliSignal["state"], o: Partial<CliSignal> = {}): CliSignal =>
  CliSignal.parse({ pane: "wkab12:p1", agent: "codex", sessionId: "s1", at: "2026-12-30T00:00:00.000Z", cue, state, ...o });
const run = (...list: CliSignal[]) => list.reduce<CliPaneState | null>(foldCliSignal, null);
const start = (o: Partial<CliSignal> = {}) => sig("start", "working", o);
const ask = (o: Partial<CliSignal> = {}) => sig("ask", "waiting", o);
const answer = (o: Partial<CliSignal> = {}) => sig("answer", "working", o);
const done = (o: Partial<CliSignal> = {}) => sig("stop", "done", o);

describe("신호 접기", () => {
  it("한 차례: 시작 → 물음 → 답 → 끝", () => {
    expect(run(sig("session", "idle"))!.signal.state).toBe("idle");
    expect(run(start(), ask({ message: "Bash" }))!.signal).toMatchObject({ state: "waiting", message: "Bash" });
    const after = run(start(), ask({ message: "Bash" }), answer())!.signal;
    expect(after.state).toBe("working");
    expect(after).not.toHaveProperty("message");
    expect(run(start(), ask(), answer(), done())!.signal.state).toBe("done");
  });

  it("기다리지 않을 때 온 도구 끝은 상태를 바꾸지 않는다(끝난 뒤 뒤에서 돌던 서브 에이전트의 도구)", () => {
    const s = run(start(), done());
    expect(foldCliSignal(s, answer())).toBe(s);
  });

  it("창이 둘이면 둘 다 답해야 풀리고, 가릴 수 없는 창은 아무 답으로나 풀린다", () => {
    const two = run(start(), ask({ ask: "a" }), ask({ ask: "b" }), answer({ ask: "a" }))!;
    expect(two.signal.state).toBe("waiting");
    expect(foldCliSignal(two, answer({ ask: "x" }))).toBe(two);
    expect(foldCliSignal(two, answer({ ask: "b" }))!.signal.state).toBe("working");
    expect(run(start(), ask(), answer({ ask: "x" }))!.signal.state).toBe("working");
  });

  it("차례가 끝난 뒤 물은 것에 답하면 끝남으로 돌아간다", () => {
    expect(run(start(), done(), ask(), answer())!.signal.state).toBe("done");
  });

  it("앞 차례의 끝이 다음 차례가 시작한 뒤에 와도 무시한다. 본 적 없는 차례의 끝은 받는다", () => {
    const s = run(start({ turn: "1" }), start({ turn: "2" }));
    expect(foldCliSignal(s, done({ turn: "1" }))).toBe(s);
    expect(foldCliSignal(s, done({ turn: "9" }))!.signal.state).toBe("done");
  });

  it("뒷받침 알림은 끝을 놓쳤을 때만 쉬는 중으로 바꾼다", () => {
    const s = run(start(), done());
    expect(foldCliSignal(s, sig("settle", "idle"))).toBe(s);
    expect(run(start(), sig("settle", "idle"))!.signal.state).toBe("idle");
  });

  it("오류 뒤에 같은 차례의 끝이 와도 오류로 남고, 새 차례가 지운다", () => {
    expect(run(start(), sig("stop", "error", { message: "x" }), done())!.signal).toMatchObject({ state: "error", message: "x" });
    expect(run(start(), sig("stop", "error"), start())!.signal.state).toBe("working");
  });

  it("일하는 중에 온 다른 세션·다른 CLI 의 신호는 버린다(셸 도구로 띄운 자식이 같은 칸 이름을 물려받는다)", () => {
    const s = run(start());
    for (const o of [{ sessionId: "child" }, { agent: "gemini", sessionId: "g" }]) {
      for (const x of [sig("session", "idle", o), start(o), done(o), sig("end", "idle", o)]) expect(foldCliSignal(s, x)).toBe(s);
    }
    expect(foldCliSignal(s, start({ sessionId: "s2", switched: true }))!.signal.sessionId).toBe("s2");
  });

  it("/clear: 새 세션이 먼저 열리고 앞 세션의 끝이 늦게 와도 새 세션을 지킨다", () => {
    const s = run(start(), done(), sig("session", "idle", { sessionId: "s2" }));
    expect(s!.signal.sessionId).toBe("s2");
    expect(foldCliSignal(s, sig("end", "idle"))).toBe(s);
  });

  it("세션 ID 가 없는 신호는 앞의 ID 를 지킨다", () => {
    const { sessionId: _s, ...bare } = done();
    expect(run(start(), bare)!.signal.sessionId).toBe("s1");
  });
});

describe("이름과 ID 의 모양", () => {
  it("칸 이름", () => {
    for (const p of ["wk1a2b:p1", "w2X:p7"]) expect(isPaneName(p)).toBe(true);
    for (const p of ["", "wk1:p1\n", "x:p1", "wk1:p1; ls", null]) expect(isPaneName(p)).toBe(false);
  });
  it("세션 ID 는 옵션이나 셸 글이 될 수 없다", () => {
    for (const i of ["ses_d38b84a36ffexLvuDrNYScgUVK", "ec33ebf9-0cba-4100-8142-c61503f6c587"]) expect(isCliSessionId(i)).toBe(true);
    for (const i of ["-x", "--last", "a b", "a;b", "$(x)", "a\n", "", "a".repeat(129)]) expect(isCliSessionId(i)).toBe(false);
  });
});

describe("이어 열기", () => {
  const ID = "ec33ebf9-0cba-4100-8142-c61503f6c587";
  it("ID 를 받은 CLI 는 그 대화를 정확히 연다", () => {
    const cmd = (agent: (typeof AGENTS)[number]["id"]) => resumeCommand({ agent }, { sessionId: ID })?.command ?? null;
    expect(cmd("claude")).toBe(`claude --resume ${ID}`);
    expect(cmd("codex")).toBe(`codex resume ${ID}`);
    expect(cmd("gemini")).toBe(`gemini --resume ${ID}`);
    expect(cmd("agy")).toBe(`agy --conversation ${ID}`);
    expect(cmd("opencode")).toBe(`opencode --session ${ID}`);
    expect(cmd("grok")).toBe(`grok --resume ${ID}`);
    expect(cmd("copilot")).toBe(`copilot --resume=${ID}`);
    expect(cmd("cursor")).toBeNull();
  });

  it("ID 가 없으면 「이 폴더의 가장 최근」은 같은 폴더에 다른 칸이 없는 것이 확실할 때만", () => {
    expect(resumeCommand({ agent: "codex" }, { sameFolder: 0 })).toEqual({ how: "latest", command: "codex resume --last" });
    expect(resumeCommand({ agent: "codex" }, { sameFolder: 1 })).toBeNull();
    expect(resumeCommand({ agent: "codex" }, {})).toBeNull();
    // 폴더를 가리지 않거나 모르는 CLI 는 혼자여도 쓰지 않는다
    for (const agent of ["agy", "gemini", "opencode", "copilot"] as const) expect(resumeCommand({ agent }, { sameFolder: 0 })).toBeNull();
  });

  it("이상한 ID 면 「가장 최근」으로 물러서지 않는다", () => {
    expect(resumeCommand({ agent: "codex" }, { sessionId: "--last; rm -rf /", sameFolder: 0 })).toBeNull();
  });

  it("직접 적은 명령: 아는 CLI 면 이어 열고, 모르거나 셸 문법이 있으면 모른다고 한다", () => {
    expect(agentOfCommand("codex -m o3")?.id).toBe("codex");
    expect(agentOfCommand("/opt/homebrew/bin/opencode")?.id).toBe("opencode");
    for (const c of ["", "aider --model x", "cd x && codex", "FOO=1 codex", "codex; ls", "codex\nls"]) expect(agentOfCommand(c), c).toBeNull();
    expect(resumeCommand({ command: "codex --yolo" }, { sessionId: ID })?.command).toBe(`codex resume ${ID}`);
    expect(resumeCommand({ command: "aider" }, { sessionId: ID, sameFolder: 0 })).toBeNull();
  });
});
