import { execFileSync, spawn } from "node:child_process";
import { describe, expect, it } from "vitest";
import { claudeMissing, modelArg, parseProcOutput, parseStartArgs, readProcArgs, resumeArgs, shellWord, shellWords } from "./claude-args.ts";

const parse = (...a: string[]) => parseStartArgs(["claude", ...a]);

describe("떠 있는 프로세스의 argv", () => {
  it("띄어쓰기·따옴표·빈 값이 든 인자도 나뉜 그대로 읽는다", async () => {
    const args = ["a b", "it's", 'say "hi" $HOME', "", "끝"];
    const c = spawn(process.execPath, ["-e", "setTimeout(()=>{},20000)", ...args], { env: { ...process.env, HERDR_PANE_ID: "w1:p1", CLAUDE_X_TEST: "secret-value" }, stdio: "ignore" });
    try {
      const p = await readProcArgs(c.pid!);
      expect(p!.argv.slice(3)).toEqual(args);
      expect(p!.pane).toBe("w1:p1");
      expect(p!.envNames).toContain("CLAUDE_X_TEST");
      expect(JSON.stringify(p)).not.toContain("secret-value");
    } finally {
      c.kill();
    }
  });
  it("없는 프로세스면 null", async () => {
    expect(await readProcArgs(99_999_999)).toBeNull();
    expect(parseProcOutput("")).toBeNull();
  });
});

describe("되살릴 시작 인자", () => {
  it("대화 고르기와 첫 요청은 버리고 나머지는 그대로", () => {
    expect(parse("--resume", "abc", "--settings", '{"a":1}', "첫 요청")).toEqual({ keep: ["--settings", '{"a":1}'], model: null, dirs: [] });
    expect(parse("-c", "--verbose", "--", "--model", "x")).toEqual({ keep: ["--verbose"], model: null, dirs: [] });
    expect(parse("-n", "이름", "--model=opus", "--effort", "high", "--permission-mode", "plan", "하자")).toEqual({ keep: [], model: "opus", dirs: [] });
    expect(parse("-w", "브랜치", "--remote-control", "--ide")).toEqual({ keep: ["--ide"], model: null, dirs: [] });
  });
  it("여러 값을 받는 인자는 다음 인자까지", () => {
    expect(parse("--add-dir", "../a", "/b", "--allowedTools", "Bash(git *)", "Edit", "--model", "haiku")).toEqual({ keep: ["--add-dir", "../a", "/b", "--allowedTools", "Bash(git *)", "Edit"], model: "haiku", dirs: ["../a", "/b"] });
  });
  it("권한 건너뛰기는 「쓸 수 있음」으로만 되살린다", () => {
    expect(parse("--dangerously-skip-permissions")).toMatchObject({ keep: ["--allow-dangerously-skip-permissions"] });
  });
  it("모르는 인자면 되살리지 않는다", () => {
    expect(parse("--brand-new", "값")).toEqual({ unknown: "--brand-new" });
    expect(parse("-p", "hi")).toEqual({ unknown: "-p" });
  });
  it("모델은 지금 것. 띄울 때의 별명이 지금 모델과 같으면 별명 그대로", () => {
    expect(modelArg(null, "claude-opus-5-6")).toBe("claude-opus-5-6");
    expect(modelArg("opus", "claude-opus-5-6")).toBe("opus");
    expect(modelArg("opus", "claude-haiku-5-5")).toBe("claude-haiku-5-5");
    expect(modelArg("opus", "claude-opus-5-6[1m]")).toBe("claude-opus-5-6[1m]");
    expect(modelArg("opusplan", "claude-sonnet-5-6")).toBe("opusplan");
    expect(modelArg("opusplan", "claude-haiku-5-5")).toBe("claude-haiku-5-5");
    expect(modelArg("opus[1m]", "claude-opus-5-6[1m]")).toBe("opus[1m]");
  });
  it("이어 열 인자", () => {
    const n = { sessionId: "s", mode: "default" as const, model: "claude-opus-5-6", effort: "high", name: "내 세션", remote: true };
    expect(resumeArgs({ keep: ["--add-dir", "/b"], model: null, dirs: ["/b"] }, n)).toEqual(["--resume", "s", "--permission-mode", "manual", "--model", "claude-opus-5-6", "--effort", "high", "--name", "내 세션", "--add-dir", "/b", "--remote-control"]);
    expect(resumeArgs({ keep: [], model: null, dirs: [] }, { ...n, effort: null, name: null, remote: false })).toEqual(["--resume", "s", "--permission-mode", "manual", "--model", "claude-opus-5-6"]);
  });
});

describe("셸에 칠 모양", () => {
  it("셸이 읽으면 처음 인자와 같다", () => {
    const words = ["plain", "it's", 'a "b" $HOME `x` \\n', "", "claude-opus-5-6[1m]", "*?~", "한글 띄움", "!hist"];
    const out = execFileSync("/bin/sh", ["-c", `for a in ${shellWords(words)}; do printf '%s\\0' "$a"; done`], { encoding: "utf8" });
    expect(out.split("\0").slice(0, -1)).toEqual(words);
  });
  it("줄바꿈이 든 것은 칠 수 없다", () => {
    expect(shellWord("a\nb")).toBeNull();
    expect(shellWords(["a", "b\tc"])).toBeNull();
  });
});

it("claude 명령이 없다는 셸의 줄", () => {
  expect(claudeMissing("$ claude\nzsh: command not found: claude\n$")).toBe(true);
  expect(claudeMissing("bash: claude: command not found")).toBe(true);
  expect(claudeMissing("zsh: no such file or directory: /opt/x/claude")).toBe(true);
  expect(claudeMissing("zsh: command not found: git")).toBe(false);
});
