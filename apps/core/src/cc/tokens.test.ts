// Claude Code 토큰 사용량 저장·집계(cc/tokens.ts)
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { TokenRecord } from "@otto/shared";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { AGENT_HOST, AGENT_PROJECT, AgentTokenReader, TokenStore } from "./tokens.ts";

const NOW = Date.parse("2026-10-31T03:00:00Z"); // KST 10-31 12:00
const rec = (id: string, o: Partial<TokenRecord> = {}): TokenRecord => ({
  id,
  sessionId: "s1",
  project: "momo",
  model: "claude-opus-5-5",
  at: "2026-10-31T01:00:00.000Z",
  input: 1,
  cacheWrite: 100,
  cacheRead: 1000,
  output: 10,
  sub: false,
  ...o,
});

describe("토큰 저장·집계(TokenStore)", () => {
  it("세션마다 마지막 답의 모델(11-10 코드 세션 머리) — 서브 에이전트·<synthetic>·오래된 것 빼고", () => {
    const repo = new Repo(openDb(":memory:"));
    const s = new TokenStore(repo, () => NOW);
    s.add("mbp", [
      rec("a", { at: "2026-10-31T01:00:00.000Z", model: "claude-opus-5-5" }),
      rec("b", { at: "2026-10-31T02:00:00.000Z", model: "claude-sonnet-5-5" }),
      rec("c", { at: "2026-10-31T02:30:00.000Z", model: "claude-haiku-5-5", sub: true }),
      rec("d", { at: "2026-10-31T02:40:00.000Z", model: "<synthetic>" }),
      rec("e", { sessionId: "old", at: "2026-10-01T00:00:00.000Z" }),
    ]);
    const m = s.lastModels();
    expect(m.get("mbp/s1")).toEqual({ model: "claude-sonnet-5-5", at: "2026-10-31T02:00:00.000Z" });
    expect(m.has("mbp/old")).toBe(false);
  });
  it("같은 응답은 마지막 값 하나, 기간(KST 날)·프로젝트별·날마다·모델별·세션 순서", () => {
    const repo = new Repo(openDb(":memory:"));
    const s = new TokenStore(repo, () => NOW);
    s.add("mbp", [rec("a"), rec("a", { output: 20 }), rec("b", { project: "demo", sessionId: "s2", cacheWrite: 5000, model: "claude-sonnet-5-5" })]);
    // KST 10-30 23:30(= UTC 14:30) 은 「오늘」 밖, 7일 안
    s.add("mbp", [rec("c", { at: "2026-10-30T14:30:00.000Z" })]);
    // KST 10-31 00:10(= UTC 10-30 15:10) 은 오늘
    s.add("mbp", [rec("d", { at: "2026-10-30T15:10:00.000Z", sessionId: "s3" })]);
    // 다른 호스트의 같은 id 는 다른 응답
    s.add("other", [rec("a")]);
    const today = s.summary("today");
    expect([today.from, today.to]).toEqual(["2026-10-31", "2026-10-31"]);
    expect(today.totals.responses).toBe(4);
    expect(today.totals.output).toBe(20 + 10 + 10 + 10);
    expect(today.byProject.map((p) => [p.project, p.sessions])).toEqual([
      ["demo", 1],
      ["momo", 3],
    ]);
    expect(today.byModel[0]!.model).toBe("claude-sonnet-5-5");
    expect(today.topSessions[0]).toMatchObject({ host: "mbp", sessionId: "s2", project: "demo", name: null });
    const week = s.summary("7d");
    expect(week.from).toBe("2026-10-25");
    expect(week.byDay.map((d) => d.date)).toEqual(["2026-10-25", "2026-10-26", "2026-10-27", "2026-10-28", "2026-10-29", "2026-10-30", "2026-10-31"]);
    expect(week.byDay.find((d) => d.date === "2026-10-30")!.projects).toEqual({ momo: 111 });
    expect(week.totals.responses).toBe(5);
  });

  it("90일 지난 줄 지우기", () => {
    const repo = new Repo(openDb(":memory:"));
    const s = new TokenStore(repo, () => NOW);
    s.add("mbp", [rec("old", { at: "2026-07-01T00:00:00.000Z" }), rec("new")]);
    expect(s.sweep()).toBe(1);
    expect(s.summary("30d").totals.responses).toBe(1);
  });

  it("OTTO 에이전트 기록은 core 가 직접 읽어 호스트 「OTTO」·프로젝트 「OTTO 앱」으로", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "momo-ctok-"));
    const root = path.join(dir, "projects", "-agent");
    mkdirSync(root, { recursive: true });
    const line = (id: string) =>
      JSON.stringify({ type: "assistant", timestamp: "2026-10-31T01:00:00.000Z", cwd: "/x/data/agent-workdir", sessionId: "m1", message: { id, model: "claude-opus-5-5", usage: { input_tokens: 3, output_tokens: 4 } } });
    writeFileSync(path.join(root, "m1.jsonl"), `${line("x")}\n${line("y")}\n`);
    const repo = new Repo(openDb(":memory:"));
    const store = new TokenStore(repo, () => NOW);
    const r = new AgentTokenReader({ root: path.join(dir, "projects"), statePath: path.join(dir, "st.json"), store, now: () => NOW });
    r.tick();
    r.tick();
    const s = store.summary("today");
    expect(s.byProject).toMatchObject([{ project: AGENT_PROJECT, responses: 2, input: 6, output: 8 }]);
    expect(s.hosts).toEqual([{ host: AGENT_HOST, lastAt: "2026-10-31T01:00:00.000Z" }]);
  });
  it("모모 때 이미 센 응답(호스트 「모모」에 같은 id)은 옮겨 온 세션 기록에서 다시 세지 않는다 — C2-1", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "momo-ctok-"));
    const root = path.join(dir, "projects", "-agent");
    mkdirSync(root, { recursive: true });
    const line = (id: string) =>
      JSON.stringify({ type: "assistant", timestamp: "2026-10-31T01:00:00.000Z", cwd: "/x/data/agent-workdir", sessionId: "m1", message: { id, model: "claude-opus-5-5", usage: { input_tokens: 3, output_tokens: 4 } } });
    writeFileSync(path.join(root, "m1.jsonl"), `${line("old")}\n${line("new")}\n`);
    const repo = new Repo(openDb(":memory:"));
    const store = new TokenStore(repo, () => NOW);
    store.add("모모", [rec("old")]);
    new AgentTokenReader({ root: path.join(dir, "projects"), statePath: path.join(dir, "st.json"), store, now: () => NOW }).tick();
    const ids = (repo.db.prepare("SELECT host, msg_id FROM cc_tokens ORDER BY msg_id").all() as { host: string; msg_id: string }[]).map((r) => `${r.host}/${r.msg_id}`);
    expect(ids).toEqual([`${AGENT_HOST}/new`, "모모/old"]);
  });
});
