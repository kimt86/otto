import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { RelayToCore } from "@otto/shared";
import { projectResolver, TokenSender } from "./tokens.ts";

const line = (id: string, cwd = "/Users/me/Projects/momo") =>
  JSON.stringify({ type: "assistant", timestamp: "2026-10-30T01:00:00.000Z", cwd, sessionId: "s1", message: { id, model: "m", usage: { input_tokens: 1, output_tokens: 2 } } });

function setup(o: { lines?: number; can?: boolean } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-rtok-"));
  const root = path.join(dir, "projects");
  mkdirSync(path.join(root, "p"), { recursive: true });
  writeFileSync(path.join(root, "p", "s.jsonl"), Array.from({ length: o.lines ?? 3 }, (_, i) => line(`m${i}`)).join("\n") + "\n");
  const sent: Extract<RelayToCore, { t: "tokens" }>[] = [];
  let can = o.can ?? true;
  const mk = () =>
    new TokenSender({
      root,
      statePath: path.join(dir, "state.json"),
      home: "/Users/me",
      canSend: () => can,
      send: (m) => (m.t === "tokens" && sent.push(m), true),
      project: () => "momo",
      now: () => Date.parse("2026-10-31T00:00:00Z"),
    });
  return { mk, sent, setCan: (v: boolean) => (can = v), file: path.join(root, "p", "s.jsonl") };
}

describe("relay 토큰 보내기(TokenSender)", () => {
  it("core 가 못 받으면(caps 없음) 안 보내고, 받으면 보낸 뒤 답을 다 받아야 위치를 저장", () => {
    const { mk, sent, setCan } = setup({ can: false });
    const s = mk();
    s.tick();
    expect(sent).toHaveLength(0);
    setCan(true);
    s.tick();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.records.map((r) => r.id)).toEqual(["m0", "m1", "m2"]);
    // 답 없이 끊김 → 다시 붙으면 같은 것을 다시
    s.onDown();
    s.tick();
    expect(sent).toHaveLength(2);
    s.onAck(sent[1]!.batch);
    s.tick();
    expect(sent).toHaveLength(2);
    // 다시 켜도(위치 파일) 다시 안 보냄
    const s2 = mk();
    s2.tick();
    expect(sent).toHaveLength(2);
    s.stop();
    s2.stop();
  });

  it("2000줄 넘으면 묶음을 나눠 보내고 모두 받아야 저장", () => {
    const { mk, sent } = setup({ lines: 4500 });
    const s = mk();
    s.tick();
    expect(sent.map((m) => m.records.length)).toEqual([2000, 2000, 500]);
    s.onAck(sent[0]!.batch);
    s.onAck(sent[1]!.batch);
    s.stop();
    // 하나 못 받았으니 다시 켜면 다시
    const s2 = mk();
    s2.tick();
    expect(sent.length).toBe(6);
    s2.stop();
  });

  it("프로젝트 이름: git 공통 폴더(worktree 는 원래 저장소), 하위 모듈, git 밖은 경로 규칙", () => {
    const git = (cwd: string) =>
      cwd.includes("wt-x") ? "/Users/me/Projects/momo/.git" : cwd.includes("sub") ? "/Users/me/Projects/big/.git/modules/libx" : null;
    const p = projectResolver("/Users/me", git);
    const tmp = mkdtempSync(path.join(tmpdir(), "wt-x-"));
    const sub = mkdtempSync(path.join(tmpdir(), "sub-"));
    expect(p(tmp)).toBe("momo");
    expect(p(sub)).toBe("libx");
    expect(p("/Users/me/Projects/gone-wt-1/x")).toBe("gone-wt-1");
    expect(p(null)).toBe("(알 수 없음)");
  });
});
