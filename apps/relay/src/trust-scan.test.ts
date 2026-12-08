import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { TrustSpotSchema as TrustSpot, trustLines, trustRisky } from "@otto/shared";
import { gitTop, scanSpot, scanTrust } from "./trust-scan.ts";

const put = (p: string, text: string) => {
  mkdirSync(path.dirname(p), { recursive: true });
  writeFileSync(p, text);
};

describe("신뢰 카드: 살펴본 것(있는지·크기·개수만)", () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "otto-trust-")));

  it("빈 폴더: 아무것도 없음", () => {
    const d = path.join(root, "empty");
    mkdirSync(d);
    const s = scanSpot(d);
    expect(s).toEqual({ dir: d, settings: [], hooks: [], mcpServers: null, unreadable: [], commands: 0, agents: 0, skills: 0, claudeMd: null });
    expect(TrustSpot.parse(s)).toEqual(s);
    expect(trustRisky([s])).toBe(false);
    expect(trustLines([s])).toEqual([{ text: "Claude Code 가 실행할 설정 파일 없음", warn: false }]);
  });

  it("hooks·MCP·명령·에이전트·스킬·CLAUDE.md 를 센다. 본문은 담지 않는다", () => {
    const d = path.join(root, "repo");
    const secret = "SECRET-HOOK-COMMAND-xyz";
    put(path.join(d, ".claude/settings.json"), JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: "command", command: secret }] }] } }));
    put(path.join(d, ".claude/settings.local.json"), JSON.stringify({ permissions: { allow: [] } }));
    put(path.join(d, ".mcp.json"), JSON.stringify({ mcpServers: { a: { command: secret }, b: { command: "x" } } }));
    put(path.join(d, ".claude/commands/a.md"), "x");
    put(path.join(d, ".claude/commands/sub/b.md"), "x");
    put(path.join(d, ".claude/commands/readme.txt"), "x");
    put(path.join(d, ".claude/agents/r.md"), "x");
    put(path.join(d, ".claude/skills/s1/SKILL.md"), "x");
    mkdirSync(path.join(d, ".claude/skills/empty"), { recursive: true });
    put(path.join(d, "CLAUDE.md"), "# hello");
    const s = scanSpot(d);
    expect(s.hooks).toEqual(["settings.json"]);
    expect(s.settings.map((x) => x.name)).toEqual(["settings.json", "settings.local.json"]);
    expect(s.mcpServers).toBe(2);
    expect(s.commands).toBe(2);
    expect(s.agents).toBe(1);
    expect(s.skills).toBe(1);
    expect(s.claudeMd).toBe(7);
    expect(s.unreadable).toEqual([]);
    expect(JSON.stringify(s)).not.toContain(secret);
    expect(trustRisky([s])).toBe(true);
    const lines = trustLines([s]);
    expect(lines.filter((l) => l.warn).map((l) => l.text)).toEqual(["hooks 있음 (.claude/settings.json) — 신뢰하면 명령이 자동으로 돕니다", "MCP 서버 2개 (.mcp.json)"]);
    expect(JSON.stringify(lines)).not.toContain(secret);
  });

  it("깨진 JSON 은 읽지 못함(경고)", () => {
    const d = path.join(root, "broken");
    put(path.join(d, ".claude/settings.json"), "{ not json");
    put(path.join(d, ".mcp.json"), "{");
    const s = scanSpot(d);
    expect(s.unreadable).toEqual([".claude/settings.json", ".mcp.json"]);
    expect(s.hooks).toEqual([]);
    expect(trustRisky([s])).toBe(true);
  });

  it("git 최상위가 따로면 둘 다 본다(하위 폴더에서 띄움)", () => {
    const top = path.join(root, "g");
    mkdirSync(path.join(top, ".git"), { recursive: true });
    put(path.join(top, ".mcp.json"), JSON.stringify({ mcpServers: { z: {} } }));
    const sub = path.join(top, "apps/web");
    mkdirSync(sub, { recursive: true });
    expect(gitTop(sub)).toBe(top);
    const spots = scanTrust(sub);
    expect(spots.map((s) => s.dir)).toEqual([sub, top]);
    expect(spots[1]!.mcpServers).toBe(1);
    expect(scanTrust(top).map((s) => s.dir)).toEqual([top]);
    // worktree(.git 이 파일)도 최상위
    const wt = path.join(root, "wt");
    put(path.join(wt, ".git"), "gitdir: /x");
    expect(gitTop(wt)).toBe(wt);
  });
});
