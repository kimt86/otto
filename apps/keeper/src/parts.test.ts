import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { sessionEnv } from "./env.ts";
import { keyBytes, keysToBytes } from "./keys.ts";
import { tryLock } from "./lock.ts";
import { parsePs, tree } from "./procs.ts";
import { Starts } from "./starts.ts";
import { prepareDirs } from "./paths.ts";
import { countsForGeneration, generation } from "./version.ts";

describe("환경 거름", () => {
  it("§7 의 이름을 양쪽에서 모두 뺀다", () => {
    const secret = Object.fromEntries(["OPENAI_API_KEY", "SOME_KEY", "GITHUB_PAT", "GH_TOKEN", "TOKENS_X", "MY_SECRET_ID", "DB_PASSWORD", "AWS_CREDENTIALS", "DATABASE_URL", "OTTO_X", "MOMO_X", "CLAUDE_CODE_X", "CLAUDECODE", "HERDR_SOCKET_PATH", "HERDR_ENV", "SMTP_PASS", "SLACK_WEBHOOK_URL", "SENTRY_DSN", "NODE_OPTIONS", "AWS_ACCESS_KEY_ID"].map((k) => [k, "x"]));
    const e = sessionEnv({ ...secret, HOME: "/h", PATH: "/p", USER: "u", LOGNAME: "u", SHELL: "/bin/sh", TMUX: "1", FOO: "1", SSH_AUTH_SOCK: "/s" }, { ...secret, KEYBOARD: "ko", PATHS: "1", TOKENIZERS_PARALLELISM: "1" }, "abcdef");
    expect(e).toEqual({ HOME: "/h", PATH: "/p", USER: "u", LOGNAME: "u", SHELL: "/bin/sh", SSH_AUTH_SOCK: "/s", KEYBOARD: "ko", PATHS: "1", TOKENIZERS_PARALLELISM: "1", TERM: "xterm-256color", COLORTERM: "truecolor", LANG: "ko_KR.UTF-8", OTTO_PANE_ID: "wkabcdef:p1", HERDR_PANE_ID: "wkabcdef:p1" });
  });
});

describe("키", () => {
  it("이름·앞머리·응용 모드", () => {
    const t: [string, string][] = [["Enter", "\r"], ["ESC", "\x1b"], ["up", "\x1b[A"], ["Home", "\x1b[H"], ["pageup", "\x1b[5~"], ["f1", "\x1bOP"], ["f5", "\x1b[15~"], ["shift+tab", "\x1b[Z"], ["ctrl+c", "\x03"], ["C", "C"], ["가", "가"], ["+", "+"], ["alt+b", "\x1bb"], ["ctrl+up", "\x1b[1;5A"], ["ctrl+\\", "\x1c"], ["space", " "], ["ctrl+space", "\0"], ["alt+enter", "\x1b\r"]];
    for (const [k, v] of t) expect(keyBytes(k, false), k).toBe(v);
    expect(keyBytes("up", true)).toBe("\x1bOA");
    for (const k of ["", "nope", "ctrl+가", "hyper+a"]) expect(keyBytes(k, false), k).toBeNull();
    expect(keysToBytes(["a", "nope", "b"], false)).toEqual({ bad: "nope" });
  });
});

describe("프로세스 표", () => {
  it("ps 줄을 읽고 딸린 것을 모은다: 자손 + 같은 터미널. 좀비·남은 뺀다", () => {
    const out = [
      "  10     1    10    12 ttys001  Ss   Wed Dec 30 22:41:01 2026     -zsh",
      "  12    10    12    12 ttys001  S+   Wed Dec 30 22:41:02 2026     /opt/My App/claude",
      "  13    12    13    -1 ??       Ss   Wed Dec 30 22:41:02 2026     /bin/떠난 것",
      "  14     1    14    12 ttys001  S    Wed Dec  3 22:41:02 2026     sleep",
      "  15    10    15    12 ttys001  Z    Wed Dec 30 22:41:02 2026     (x)",
      "  20     1    20    20 ttys002  Ss+  Wed Dec 30 22:41:02 2026     zsh",
    ].join("\n");
    const all = parsePs(out);
    expect(all.map((p) => p.name)).toEqual(["zsh", "claude", "떠난 것", "sleep", "(x)", "zsh"]);
    expect(tree(all, 10).map((p) => p.pid).sort()).toEqual([10, 12, 13, 14]);
  });
});

describe("잠금·세는 것", () => {
  const dir = () => {
    const d = mkdtempSync(path.join(os.tmpdir(), "p-"));
    prepareDirs(d);
    return d;
  };
  it("잠금은 하나만 잡고, 다른 프로세스가 죽으면 풀린다", () => {
    const f = path.join(dir(), "l");
    const a = tryLock(f)!;
    expect(tryLock(f)).toBeNull();
    a.release();
    const code = `import {tryLock} from ${JSON.stringify(path.join(import.meta.dirname, "lock.ts"))}; if(!tryLock(process.argv[1])) process.exit(9); process.kill(process.pid,"SIGKILL")`;
    expect(() => execFileSync(process.execPath, ["--input-type=module", "-e", code, f], { stdio: "ignore" })).toThrow(/SIGKILL|Command failed/);
    tryLock(f)!.release();
  });
  it("3번 잇달아 뜨다 죽으면 멈춘다. 판이 바뀌거나 다시 켜면 새로 센다", () => {
    const d = dir();
    const go = (gen = "a", boot = "1") => new Starts(d, gen, boot).begin();
    expect([go(), go(), go(), go(), go()]).toEqual([true, true, true, false, false]);
    expect(go("b")).toBe(true);
    expect([go("b"), go("b"), go("b"), go("b", "2")]).toEqual([true, true, false, true]);
  });
  it("세대 이름은 파일 내용에서 나오고 소켓 이름이 된다", () => {
    expect(generation({})).toMatch(/^[0-9a-f]{10}$/);
    expect(() => generation({ OTTO_KEEPER_GEN: "../x" })).toThrow();
  });
  it("세대는 지킴이가 실제로 부르는 파일 모두로, 그것만으로 센다", () => {
    const seen = new Set<string>();
    const walk = (f: string): void => {
      if (seen.has(f)) return;
      seen.add(f);
      for (const m of readFileSync(path.join(import.meta.dirname, f), "utf8").matchAll(/(?:from|import\()\s*"\.\/([\w.-]+\.ts)"/g)) walk(m[1]!);
    };
    walk("main.ts");
    expect(readdirSync(import.meta.dirname).filter(countsForGeneration).sort()).toEqual([...seen].sort());
    for (const f of ["x.test.ts", "test-util.ts", "keeper-fake.test-util.ts"]) expect(countsForGeneration(f), f).toBe(false);
  });
});

describe("감독 템플릿(파일만)", () => {
  const root = path.resolve(import.meta.dirname, "../../../scripts");
  it("launchd: ensure 만 부르고, 내려도 지킴이를 버려 둔다", () => {
    const f = path.join(root, "launchd/com.akadia.otto-keeper.plist.template");
    const t = readFileSync(f, "utf8");
    expect(t).toMatch(/<string>ensure<\/string>/);
    expect(t).toMatch(/<key>AbandonProcessGroup<\/key>\s*<true\/>/);
    expect(t).toContain("<string>/opt/homebrew/bin/node</string>");
    if (process.platform === "darwin") expect(String(execFileSync("plutil", ["-lint", f]))).toMatch(/OK/);
  });
  it("systemd: KillMode=process", () => {
    const t = readFileSync(path.join(root, "systemd/otto-keeper.service.template"), "utf8");
    expect(t).toMatch(/^KillMode=process$/m);
    expect(t).toMatch(/main\.ts ensure$/m);
    expect(readFileSync(path.join(root, "systemd/otto-keeper.timer.template"), "utf8")).toMatch(/^AccuracySec=5$/m);
  });
});
