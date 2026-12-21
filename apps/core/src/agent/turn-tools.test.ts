// S2a 계약 7(모모 agent/turn-tools.test.ts): OTTO 답 메시지의 도구 줄(tools)·결과물(artifacts)
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Options, Query, SDKMessage, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import { ApprovalService } from "../approvals/service.ts";
import { loadConfig } from "../config.ts";
import { openDb } from "../db/db.ts";
import { Repo, type Approval } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { MemoryStore } from "../memory/store.ts";
import { PolicyFile } from "../policy/policy.ts";
import { ToolRegistry, type ToolCtx } from "./registry.ts";
import { AgentRuntime } from "./runtime.ts";
import type { Turn, TurnEvent } from "./session.ts";
import { artifactOf, ToolTracker, toolSummary, turnArtifacts } from "./turn-tools.ts";

// 가짜 토큰(검사 스크립트가 진짜로 오인하지 않게 나눠 쓴다)
const FAKE = ["sk", "ant", "oat01", "ABCDEFGHIJKLMNOPQRST"].join("-");

describe("도구 줄", () => {
  it("요약은 입력의 대표 칸 한 줄, 비밀값 가림, 160자", () => {
    expect(toolSummary({ query: "설계서 찾기", max: 5 })).toBe("설계서 찾기");
    expect(toolSummary({ max: 5, includeDone: true })).toBe("max=5 includeDone=true");
    expect(toolSummary({ text: `토큰은 ${FAKE} 이다` })).toBe("토큰은 [가림] 이다");
    expect(toolSummary({ content: "줄\n바꿈" })).toBe("줄 바꿈");
    expect(toolSummary({ text: "가".repeat(500) }).length).toBeLessThan(180);
    expect(toolSummary(null)).toBe("");
  });

  it("tool_use 와 tool_result 를 짝짓고, 실패는 오류 첫 줄을 붙이고, 결과가 없으면 ok=false", () => {
    const t = new ToolTracker();
    t.use("1", "mcp__google__drive_search", { query: "설계서" });
    t.use("2", "mcp__google__calendar_create_event", { summary: "회의" });
    t.use("3", "mcp__memory__memory_read", { name: "core" });
    t.result("1", false, [{ type: "text", text: "x".repeat(10_000) }]);
    t.result("2", true, [{ type: "text", text: "\nGoogle 다시 연결 필요: invalid_grant\n자세히" }]);
    t.result("없음", false, "");
    expect(t.finish()).toEqual([
      { name: "mcp__google__drive_search", summary: "설계서", ok: true },
      { name: "mcp__google__calendar_create_event", summary: "회의 — Google 다시 연결 필요: invalid_grant", ok: false },
      { name: "mcp__memory__memory_read", summary: "core", ok: false },
    ]);
  });
});

describe("결과물", () => {
  const ap = (o: Partial<Approval>): Approval =>
    ({ id: "a", action: "google.gmail_create_draft", summary: "메일 초안: 견적", status: "approved", execStatus: "succeeded", execResult: { text: "초안", link: "https://mail.google.com/mail/u/0/#drafts" }, ...o }) as Approval;

  it("실행에 성공한 것만, 종류는 행동 이름으로, 링크는 https 만", () => {
    expect(artifactOf(ap({}))).toEqual({ kind: "draft", title: "메일 초안: 견적", url: "https://mail.google.com/mail/u/0/#drafts" });
    expect(artifactOf(ap({ action: "google.calendar_create_event", execResult: { text: "x" } }))).toEqual({ kind: "event", title: "메일 초안: 견적" });
    expect(artifactOf(ap({ action: "google.gmail_send" }))).toMatchObject({ kind: "link" });
    expect(artifactOf(ap({ action: "claude_code.start_session", execResult: { text: "x" } }))).toBeNull();
    expect(artifactOf(ap({ execStatus: "failed" }))).toBeNull();
    expect(artifactOf(ap({ execResult: { text: "x", link: "javascript:alert(1)" } }))).toEqual({ kind: "draft", title: "메일 초안: 견적" });
  });

  it("알림으로 받은 것 중 자동 실행 것은 빼고(그 턴에 이미 넣음), 같은 승인은 한 번", () => {
    const auto = ap({ id: "x", status: "auto_approved", action: "google.tasks_create_task" });
    expect(turnArtifacts([ap({ id: "a" }), auto], [auto]).map((a) => a.kind)).toEqual(["draft", "task"]);
  });
});

describe("OTTO 답 저장(runtime)", () => {
  const finish = (turn: Turn) => new Promise<TurnEvent>((resolve) => turn.subscribe((e) => (e.type === "done" || e.type === "error" ? resolve(e) : undefined)));

  it("메인 턴의 도구 줄과 결과물이 답 메시지의 tools·artifacts 로 저장되고 API 모양으로 돌아온다", async () => {
    const dataDir = mkdtempSync(path.join(tmpdir(), "otto-tt-"));
    writeFileSync(path.join(dataDir, "policy.yaml"), "auto_approve: []\n");
    const repo = new Repo(openDb(":memory:"));
    const bus = new EventBus(repo);
    const approvals = new ApprovalService({ repo, bus, policy: new PolicyFile(path.join(dataDir, "policy.yaml")) });
    const t = repo.createThread();
    let turnNo = 0;
    const queryFn = ({ prompt }: { prompt: AsyncIterable<SDKUserMessage>; options: Options }): Query => {
      async function* gen(): AsyncGenerator<SDKMessage, void> {
        yield { type: "system", subtype: "init", model: "fake" } as unknown as SDKMessage;
        for await (const _m of prompt) {
          turnNo++;
          const as = (content: unknown[], parent: string | null = null) => ({ type: "assistant", message: { content }, parent_tool_use_id: parent }) as unknown as SDKMessage;
          const us = (content: unknown[], parent: string | null = null) => ({ type: "user", message: { role: "user", content }, parent_tool_use_id: parent }) as unknown as SDKMessage;
          if (turnNo === 1) {
            yield as([{ type: "tool_use", id: "t1", name: "mcp__google__drive_search", input: { query: "설계서", api_key: "abcdefghijklmnop" } }]);
            yield as([{ type: "tool_use", id: "sub", name: "Read", input: { file_path: "/x" } }], "t9"); // 서브 에이전트 안 — 빼기
            yield us([{ type: "tool_result", tool_use_id: "t1", is_error: false, content: [{ type: "text", text: "결과 ".repeat(5000) }] }]);
            yield as([{ type: "tool_use", id: "t2", name: "mcp__google__tasks_create_task", input: { title: "견적 보내기" } }]);
            // 정책 자동 실행으로 이 턴에 만들어진 할 일
            const a = repo.createApproval({ source: "agent", threadId: t.id, action: "google.tasks_create_task", summary: "할 일: 견적 보내기", detail: "", payload: {}, ttlMs: 60_000, auto: true });
            repo.startExecution(a.id);
            repo.finishExecution(a.id, true, { text: "추가함", link: "https://tasks.google.com/x" });
            yield us([{ type: "tool_result", tool_use_id: "t2", is_error: false, content: "자동 실행됨" }]);
          }
          yield { type: "result", subtype: "success", result: `답${turnNo}`, total_cost_usd: 0 } as unknown as SDKMessage;
        }
      }
      const g = gen() as Query;
      g.close = () => {};
      g.interrupt = async () => {};
      return g;
    };
    const runtime = new AgentRuntime({ cfg: loadConfig({ OTTO_DATA_DIR: dataDir }), repo, bus, memory: new MemoryStore(path.join(dataDir, "memory")), queryFn, approvals });
    try {
      await finish(runtime.send(t, "찾아 줘"));
      const m1 = repo.listMessages(t.id).at(-1)!;
      expect(m1.tools).toEqual([
        { name: "mcp__google__drive_search", summary: "설계서", ok: true },
        { name: "mcp__google__tasks_create_task", summary: "견적 보내기", ok: true },
      ]);
      expect(m1.artifacts).toEqual([{ kind: "task", title: "할 일: 견적 보내기", url: "https://tasks.google.com/x" }]);
      expect(JSON.stringify(m1)).not.toContain("결과 결과");
      expect(JSON.stringify(m1)).not.toContain("abcdefghijklmnop");
      // 다음 턴: 그사이 사용자가 승인해 실행된 초안이 approval_updates 로 알려지면 그 답의 결과물로
      const d = repo.createApproval({ source: "agent", threadId: t.id, action: "google.gmail_create_draft", summary: "메일 초안: 견적", detail: "", payload: {}, ttlMs: 60_000, auto: false });
      repo.decideApproval(d.id, "approved");
      repo.startExecution(d.id);
      repo.finishExecution(d.id, true, { text: "초안", link: "https://mail.google.com/mail/u/0/#drafts" });
      await finish(runtime.send(t, "어떻게 됐어"));
      const m2 = repo.listMessages(t.id).at(-1)!;
      expect(m2.tools).toBeUndefined();
      expect(m2.artifacts).toEqual([{ kind: "draft", title: "메일 초안: 견적", url: "https://mail.google.com/mail/u/0/#drafts" }]);
    } finally {
      runtime.shutdown();
    }
  });
});

describe("답에 붙는 대화 안 문서(O-77)", () => {
  it("이 턴에 띄운 문서가 그 답의 meta.docs 로 남고(같은 문서는 마지막 판), 다음 답에는 넘어가지 않는다", async () => {
    const dataDir = mkdtempSync(path.join(tmpdir(), "otto-td-"));
    writeFileSync(path.join(dataDir, "policy.yaml"), "auto_approve: []\n");
    const repo = new Repo(openDb(":memory:"));
    const bus = new EventBus(repo);
    let ctx: ToolCtx | null = null;
    class Tools extends ToolRegistry {
      override servers(...a: Parameters<ToolRegistry["servers"]>) {
        ctx = a[0];
        return super.servers(...a);
      }
    }
    let turnNo = 0;
    const queryFn = ({ prompt }: { prompt: AsyncIterable<SDKUserMessage>; options: Options }): Query => {
      async function* gen(): AsyncGenerator<SDKMessage, void> {
        yield { type: "system", subtype: "init", model: "fake" } as unknown as SDKMessage;
        for await (const _m of prompt) {
          if (++turnNo === 1) for (const v of [1, 2]) ctx!.attachDoc!({ id: "abcde12345", v, title: "제주 이틀" });
          yield { type: "result", subtype: "success", result: `답${turnNo}`, total_cost_usd: 0 } as unknown as SDKMessage;
        }
      }
      return Object.assign(gen() as Query, { close: () => {}, interrupt: async () => {} });
    };
    const t = repo.createThread();
    const runtime = new AgentRuntime({ cfg: loadConfig({ OTTO_DATA_DIR: dataDir }), repo, bus, memory: new MemoryStore(path.join(dataDir, "memory")), queryFn, tools: new Tools() });
    const ask = (s: string) => new Promise<void>((r) => runtime.send(t, s).subscribe((e) => (e.type === "done" || e.type === "error") && r()));
    try {
      await ask("표로 보여 줘");
      expect(repo.listMessages(t.id).at(-1)!.meta?.docs).toEqual([{ id: "abcde12345", v: 2, title: "제주 이틀" }]);
      await ask("고마워");
      expect(repo.listMessages(t.id).at(-1)!.meta?.docs).toBeUndefined();
    } finally {
      runtime.shutdown();
    }
  });
});

describe("도구 줄 요약에 비밀번호를 넣지 않는다", () => {
  it("gmail_read_attachment: 첨부 이름만, password 는 어떤 경우에도 빠진다", () => {
    expect(toolSummary({ message_id: "m1", name: "내역.zip", password: "pw-123456" })).toBe("내역.zip");
    const fallback = toolSummary({ message_id: "m1", password: "pw-123456", offset: 0, sheet: "1" });
    expect(fallback).not.toContain("pw-123456");
    expect(fallback).toContain("message_id=m1");
  });
});
