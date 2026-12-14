import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { freshTokens, projectFromPath, tokenLine } from "./cc-tokens.ts";
import { TokenScanner } from "./cc-tokens-scan.ts";
import { RelayToCore } from "./relay.ts";

const line = (o: { id?: string; at?: string; sid?: string; cwd?: string; side?: boolean; u?: Record<string, number>; type?: string } = {}) =>
  JSON.stringify({
    type: o.type ?? "assistant",
    timestamp: o.at ?? "2026-10-30T01:00:00.000Z",
    cwd: o.cwd ?? "/Users/me/Projects/momo",
    sessionId: o.sid ?? "s1",
    isSidechain: o.side ?? false,
    requestId: "req_1",
    message: { id: o.id ?? "msg_1", model: "claude-opus-5-5", usage: o.u ?? { input_tokens: 2, cache_creation_input_tokens: 100, cache_read_input_tokens: 5000, output_tokens: 30 } },
  });

describe("토큰 줄 읽기(cc-tokens)", () => {
  it("응답 줄 → 기록, 응답 아닌 줄·깨진 줄은 null", () => {
    const t = tokenLine(line({ side: true }))!;
    expect(t.rec).toEqual({ id: "msg_1", sessionId: "s1", model: "claude-opus-5-5", at: "2026-10-30T01:00:00.000Z", input: 2, cacheWrite: 100, cacheRead: 5000, output: 30, sub: true });
    expect(t.cwd).toBe("/Users/me/Projects/momo");
    expect(freshTokens(t.rec)).toBe(132);
    expect(t.auto).toBe(false);
    expect(tokenLine(JSON.stringify({ ...JSON.parse(line()), entrypoint: "sdk-cli" }))!.auto).toBe(true);
    expect(tokenLine(JSON.stringify({ ...JSON.parse(line()), entrypoint: "sdk-ts" }))!.auto).toBe(true);
    expect(tokenLine(JSON.stringify({ ...JSON.parse(line()), entrypoint: "cli" }))!.auto).toBe(false);
    expect(tokenLine(line({ type: "user" }))).toBeNull();
    expect(tokenLine('{"type":"assistant","usage":')).toBeNull();
    expect(tokenLine(JSON.stringify({ type: "summary", summary: "x" }))).toBeNull();
    expect(RelayToCore.safeParse({ t: "tokens", batch: "b1", records: [{ ...t.rec, project: "momo" }] }).success).toBe(true);
  });

  it("경로로 프로젝트 이름: ~/Projects/<이름>, -wt- worktree 는 원래 저장소, 세션 scratchpad 는 그 프로젝트", () => {
    const have = new Set(["momo", "sample-webapp", "soom", "soom-parts"]);
    const ex = (n: string) => have.has(n);
    expect(projectFromPath("/Users/me/Projects/momo/apps/web", "/Users/me", ex)).toBe("momo");
    expect(projectFromPath("/Users/me/Projects/momo-wt-nlux", "/Users/me", ex)).toBe("momo");
    expect(projectFromPath("/Users/me/Projects/soom-parts/world", "/Users/me", ex)).toBe("soom-parts");
    expect(projectFromPath("/private/tmp/claude-501/-Users-me-Projects-sample-webapp/abc/scratchpad", "/Users/me", ex)).toBe("sample-webapp");
    expect(projectFromPath("/private/tmp/claude-501/-Users-me-Projects-momo-wt-x/s/scratchpad", "/Users/me", (n) => n === "momo")).toBe("momo");
    expect(projectFromPath("/Users/me/HANA", "/Users/me", ex)).toBe("HANA");
    // 실행마다 새로 만드는 작업 폴더(_run) → 그 프로젝트. 맞는 프로젝트가 없으면 전처럼 마지막 폴더
    const st = (n: string) => n === "my-studio";
    expect(projectFromPath("/Users/me/my-studio-media/_run/kit-123", "/Users/me", st)).toBe("my-studio");
    expect(projectFromPath("/Users/me/my-studio-smoke-media/_run/llm/call-ab12cd_x", "/Users/me/", st)).toBe("my-studio");
    expect(projectFromPath("/Users/me/other-media/_run/kit-123", "/Users/me", st)).toBe("kit-123");
    expect(projectFromPath("/Users/me/my-studio-media/kit-123", "/Users/me", st)).toBe("kit-123");
  });
});

describe("이어 읽기(TokenScanner)", () => {
  const setup = (o: { maxBytes?: number } = {}) => {
    const dir = mkdtempSync(path.join(tmpdir(), "momo-tok-"));
    const root = path.join(dir, "projects");
    mkdirSync(path.join(root, "p1", "s1", "subagents"), { recursive: true });
    const now = Date.parse("2026-10-31T00:00:00Z");
    const mk = () => new TokenScanner({ root, statePath: path.join(dir, "state.json"), project: (c) => (c ?? "?").split("/").at(-1)!, sinceMs: 35 * 86_400_000, now: () => now, ...o });
    return { root, mk, f: path.join(root, "p1", "s1.jsonl"), sub: path.join(root, "p1", "s1", "subagents", "a.jsonl") };
  };

  it("바뀐 부분만·마지막 줄바꿈까지, 받았다고 하기 전엔 위치를 안 옮김, 서브 에이전트 폴더도", () => {
    const { mk, f, sub } = setup();
    writeFileSync(f, `${line({ id: "a" })}\n${line({ id: "a" })}\n${line({ id: "b" })}\n{"type":"assistant","partial`);
    writeFileSync(sub, `${line({ id: "c", side: true })}\n`);
    const s = mk();
    const b1 = s.scan();
    expect(b1.records.map((r) => r.id).sort()).toEqual(["a", "b", "c"]);
    expect(b1.records[0]!.project).toBe("momo");
    // 받았다고 안 하면 다음에 다시
    expect(s.scan().records).toHaveLength(3);
    s.scan().commit();
    expect(s.scan().records).toEqual([]);
    // 쓰던 줄이 끝나면 그 줄부터
    appendFileSync(f, `"}\n${line({ id: "d" })}\n`);
    const b2 = s.scan();
    expect(b2.records.map((r) => r.id)).toEqual(["d"]);
    b2.commit();
    // 다시 켜도(위치 파일) 이어서
    const s2 = mk();
    expect(s2.scan().records).toEqual([]);
    appendFileSync(f, `${line({ id: "e" })}\n`);
    expect(s2.scan().records.map((r) => r.id)).toEqual(["e"]);
  });

  it("자동 실행(claude -p·Agent SDK) 기록은 autoSuffix 를 붙인 프로젝트로", () => {
    const { mk, f, root } = setup();
    writeFileSync(f, `${line({ id: "h" })}\n${JSON.stringify({ ...JSON.parse(line({ id: "p" })), entrypoint: "sdk-cli" })}\n`);
    const s = new TokenScanner({ root, statePath: path.join(root, "..", "st2.json"), project: () => "acmeco", sinceMs: 35 * 86_400_000, now: () => Date.parse("2026-10-31T00:00:00Z"), autoSuffix: " (자동)" });
    expect(s.scan().records.map((r) => [r.id, r.project]).sort()).toEqual([
      ["h", "acmeco"],
      ["p", "acmeco (자동)"],
    ]);
    // autoSuffix 없으면 나누지 않음
    expect(mk().scan().records.every((r) => r.project === "momo")).toBe(true);
  });

  it("오래된 기록(35일 전)·오래된 파일은 건너뛰고, 상한에 걸리면 more 로 나눠 읽는다", () => {
    const { mk, f } = setup({ maxBytes: 600 });
    const lines = [line({ id: "old", at: "2026-09-01T00:00:00Z" }), ...Array.from({ length: 6 }, (_, i) => line({ id: `n${i}` }))];
    writeFileSync(f, `${lines.join("\n")}\n`);
    const s = mk();
    const got: string[] = [];
    for (let i = 0; i < 20; i++) {
      const b = s.scan();
      got.push(...b.records.map((r) => r.id));
      b.commit();
      if (!b.more && !b.records.length) break;
    }
    expect(got.sort()).toEqual(["n0", "n1", "n2", "n3", "n4", "n5"]);
  });
});
