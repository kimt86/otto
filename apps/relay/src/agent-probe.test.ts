import { describe, expect, it } from "vitest";
import { agentSpec } from "@otto/shared";
import { exitLogin, findBin, parseClaudeAuth, probeAgent, probeAll, searchDirs, type ProbeDeps } from "./agent-probe.ts";

/** 가짜 실행기 — 실제 CLI 는 부르지 않는다 */
function fake(bins: Record<string, string>, out: Record<string, { code: number | null; stdout?: string }>): ProbeDeps & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    which: (b) => bins[b] ?? null,
    run: async (file, args) => {
      const k = `${file} ${args.join(" ")}`;
      calls.push(k);
      const r = out[k];
      if (!r) throw new Error(`no ${k}`);
      return { code: r.code, stdout: r.stdout ?? "" };
    },
  };
}

describe("에이전트 살피기(O-55)", () => {
  it("찾을 폴더: PATH + homebrew + ~/.local/bin, 겹침·상대 경로 없이", () => {
    expect(searchDirs("/usr/bin:/bin:rel:/opt/homebrew/bin", "/Users/x")).toEqual(["/usr/bin", "/bin", "/opt/homebrew/bin", "/usr/local/bin", "/Users/x/.local/bin"]);
    expect(findBin("agy", ["/a", "/b"], (p) => p === "/b/agy")).toBe("/b/agy");
    expect(findBin("../evil", ["/a"], () => true)).toBeNull();
  });

  it("claude auth status: loggedIn 만 본다(JSON 이 아니면 끝 코드)", () => {
    expect(parseClaudeAuth({ code: 0, stdout: '{"loggedIn":true,"authMethod":"claude.ai"}' })).toBe("yes");
    expect(parseClaudeAuth({ code: 1, stdout: '{"loggedIn":false}' })).toBe("no");
    expect(parseClaudeAuth({ code: 1, stdout: "not json" })).toBe("no");
    expect(parseClaudeAuth({ code: null, stdout: "" })).toBe("unknown");
  });

  it("끝 코드: 0 됨 · 1 안 됨 · 그 밖 모름", () => {
    expect(exitLogin({ code: 0, stdout: "" })).toBe("yes");
    expect(exitLogin({ code: 1, stdout: "" })).toBe("no");
    expect(exitLogin({ code: 2, stdout: "" })).toBe("unknown");
    expect(exitLogin({ code: null, stdout: "" })).toBe("unknown");
  });

  it("agy: 판(--version)과 login --status", async () => {
    const d = fake({ agy: "/h/.local/bin/agy" }, { "/h/.local/bin/agy --version": { code: 0, stdout: "1.5.30\n" }, "/h/.local/bin/agy login --status": { code: 0 } });
    expect(await probeAgent(agentSpec("agy")!, d)).toEqual({ id: "agy", installed: true, version: "1.5.30", login: "yes" });
  });

  it("opencode: 로그인 확인 길이 없어 모름, 판 「v2.2.5」 꼴도 읽는다", async () => {
    const d = fake({ opencode: "/o/opencode" }, { "/o/opencode --version": { code: 0, stdout: "opencode v2.2.5" } });
    expect(await probeAgent(agentSpec("opencode")!, d)).toEqual({ id: "opencode", installed: true, version: "2.2.5", login: "unknown" });
    expect(d.calls).toEqual(["/o/opencode --version"]);
  });

  it("없는 에이전트는 아무것도 실행하지 않는다. 판을 못 읽어도 설치됨", async () => {
    const d = fake({ claude: "/c/claude" }, { "/c/claude auth status --json": { code: 0, stdout: '{"loggedIn":true}' } });
    const all = await probeAll(d);
    expect(all.find((a) => a.id === "codex")).toEqual({ id: "codex", installed: false, version: null, login: "unknown" });
    expect(all.find((a) => a.id === "claude")).toEqual({ id: "claude", installed: true, version: null, login: "yes" });
    expect(d.calls.every((c) => c.startsWith("/c/claude"))).toBe(true);
  });
});
