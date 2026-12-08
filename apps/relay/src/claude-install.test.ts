// Claude Code 설치 판(2026-11-12): 가짜 실행기로 판·방식·올리기
import { describe, expect, it } from "vitest";
import { ClaudeInstall, type InstallRunner } from "./claude-install.ts";

function fake(o: { claude?: string; npmView?: string; which?: string; prefix?: string; fail?: string[] }) {
  const calls: string[] = [];
  const r: InstallRunner = {
    async run(cmd, args) {
      const line = `${cmd} ${args.join(" ")}`;
      calls.push(line);
      if (o.fail?.some((f) => line.startsWith(f))) throw new Error(`${line}: 실패`);
      if (cmd === "claude") return `${o.claude ?? "2.1.322"} (Claude Code)\n`;
      if (cmd === "npm" && args[0] === "view") return `${o.npmView ?? "2.1.322"}\n`;
      if (cmd === "npm" && args[0] === "prefix") return `${o.prefix ?? "/opt/homebrew"}\n`;
      if (cmd === "sh") return `${o.which ?? "/opt/homebrew/bin/claude"}\n`;
      return "";
    },
  };
  const real = (p: string) => (p === "/opt/homebrew/bin/claude" ? "/opt/homebrew/lib/node_modules/@anthropic-ai/claude-code/bin/claude.exe" : p);
  return { calls, inst: new ClaudeInstall(r, real) };
}

describe("설치 판", () => {
  it("설치 판·npm 최신·방식(npm 전역)", async () => {
    const f = fake({ claude: "2.1.316", npmView: "2.1.322" });
    expect(await f.inst.info()).toEqual({ installed: "2.1.316", latest: "2.1.322", way: "npm-global" });
  });
  it("네트워크·명령이 실패하면 그 칸만 null, 네이티브 설치면 way null", async () => {
    expect(await fake({ fail: ["npm view"] }).inst.info()).toEqual({ installed: "2.1.322", latest: null, way: "npm-global" });
    expect(await fake({ which: "/Users/a/.local/bin/claude" }).inst.info()).toMatchObject({ way: null });
    expect(await fake({ fail: ["claude"] }).inst.installed()).toBeNull();
  });
  it("올리기: npm 전역일 때만 npm install -g @latest, 아니면 거절", async () => {
    const f = fake({});
    await expect(f.inst.update()).resolves.toBe("2.1.322");
    expect(f.calls).toContain("npm install -g @anthropic-ai/claude-code@latest --no-audit --no-fund --loglevel=error");
    await expect(fake({ which: "/Users/a/.local/bin/claude" }).inst.update()).rejects.toThrow(/npm 전역 설치가 아니라/);
  });
});

describe("설치 판 다시 읽기(올리는 중엔 실행 파일이 잠깐 없다)", () => {
  /** 처음 failN 번은 claude --version 이 실패하는 실행기 */
  function flaky(failN: number) {
    let n = 0;
    const waits: number[] = [];
    const r: InstallRunner = {
      async run(cmd, args) {
        if (cmd === "claude") {
          if (n++ < failN) throw new Error("claude --version: ENOENT");
          return "2.1.325 (Claude Code)\n";
        }
        if (cmd === "npm" && args[0] === "view") return "2.1.325\n";
        if (cmd === "npm" && args[0] === "prefix") return "/opt/homebrew\n";
        if (cmd === "sh") return "/opt/homebrew/bin/claude\n";
        return "";
      },
    };
    const inst = new ClaudeInstall(r, (p) => (p === "/opt/homebrew/bin/claude" ? "/opt/homebrew/lib/node_modules/@anthropic-ai/claude-code/bin/claude.exe" : p));
    return { inst, waits, sleep: async (ms: number) => void waits.push(ms) };
  }
  it("처음엔 못 읽어도 조금 뒤 다시 읽어 판을 알린다", async () => {
    const f = flaky(2);
    expect(await f.inst.infoSettled(4, 20_000, f.sleep)).toMatchObject({ installed: "2.1.325", latest: "2.1.325" });
    expect(f.waits).toEqual([20_000, 20_000]);
  });
  it("바로 읽히면 기다리지 않는다. 끝까지 못 읽으면 모르는 채로(null) 돌려준다", async () => {
    const ok = flaky(0);
    expect((await ok.inst.infoSettled(4, 20_000, ok.sleep)).installed).toBe("2.1.325");
    expect(ok.waits).toEqual([]);
    const bad = flaky(99);
    expect((await bad.inst.infoSettled(3, 5, bad.sleep)).installed).toBeNull();
    expect(bad.waits).toEqual([5, 5]);
  });
});
