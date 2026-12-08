// 도구 게이트 + 레지스트리(U04): 등록된 도구와 웹 읽기 둘만 허용, 가짜 쓰기 도구는 승인 서비스(정책 ask)를 거친다.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ApprovalService } from "../approvals/service.ts";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { PolicyFile } from "../policy/policy.ts";
import { ottoTool, text, ToolRegistry } from "./registry.ts";
import { decideTool, toolPolicy } from "./tool-gate.ts";

function fakeRegistry() {
  const r = new ToolRegistry();
  r.registerTools("memory", [ottoTool({ kind: "direct", name: "memory_append", description: "x", input: {}, run: async () => text("ok") })]);
  r.registerTools("fake", [
    ottoTool({ kind: "read", name: "fake_read", description: "읽기", input: { q: z.string() }, run: async ({ q }) => text(`읽음:${q}`) }),
    ottoTool({
      kind: "write",
      name: "fake_write",
      description: "쓰기",
      action: "fake.write",
      input: { title: z.string() },
      propose: ({ title }) => ({ summary: `가짜 쓰기: ${title}`, detail: title, payload: { title } }),
    }),
  ]);
  return r;
}

function approvalsWith(policyText: string | null) {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-gate-"));
  const file = path.join(dir, "policy.yaml");
  if (policyText !== null) writeFileSync(file, policyText);
  const repo = new Repo(openDb(":memory:"));
  const bus = new EventBus(repo);
  const policy = new PolicyFile(file);
  const approvals = new ApprovalService({ repo, bus, policy });
  const threadId = repo.createThread("시험").id;
  const executed: unknown[] = [];
  approvals.register({
    id: "fake.write",
    kind: "write",
    label: "가짜 쓰기",
    execute: async (payload) => {
      executed.push(payload);
      return { text: "만들었어요" };
    },
  });
  return { repo, policy, approvals, executed, threadId };
}

describe("도구 게이트", () => {
  it("레지스트리에 등록된 도구는 허용", () => {
    const r = fakeRegistry();
    expect(decideTool("mcp__memory__memory_append", r).behavior).toBe("allow");
    expect(decideTool("mcp__fake__fake_read", r).behavior).toBe("allow");
    expect(decideTool("mcp__fake__fake_write", r).behavior).toBe("allow");
  });

  it("웹 읽기 둘(WebSearch·WebFetch)은 승인 없이 허용(모모 11-10)", () => {
    const r = new ToolRegistry();
    expect(decideTool("WebSearch", r).behavior).toBe("allow");
    expect(decideTool("WebFetch", r).behavior).toBe("allow");
  });

  it("그 밖의 내장 도구·등록 안 된 MCP 도구는 거부(모모가 박아 둔 묶음 이름도 등록이 없으면 거부)", () => {
    const r = fakeRegistry();
    for (const t of ["Bash", "Read", "Write", "Edit", "Task", "NotebookEdit", "websearch", "WebSearchX", "mcp__other__x", "mcp__memoryx__y", "mcp__memory__nope", "mcp__fake__", "mcp__fakex__fake_read", "mcp__google__gmail_send", "mcp__claude_code__cc_send_prompt", "mcp__listen__transcripts_read", "mcp__claude_ai_Gmail__send"]) {
      expect(decideTool(t, r).behavior).toBe("deny");
    }
  });

  it("정책: 읽기·direct 는 allow, 쓰기는 정책 파일 없으면 ask, auto_approve 에 있으면 auto, 등록 안 됨은 deny", () => {
    const r = fakeRegistry();
    const none = approvalsWith(null);
    expect(toolPolicy("mcp__fake__fake_read", r, none.policy).kind).toBe("allow");
    expect(toolPolicy("mcp__memory__memory_append", r, none.policy).kind).toBe("allow");
    expect(toolPolicy("mcp__fake__fake_write", r, none.policy).kind).toBe("ask");
    expect(toolPolicy("mcp__nope__x", r, none.policy).kind).toBe("deny");
    const auto = approvalsWith("auto_approve:\n  - fake.write\n");
    expect(toolPolicy("mcp__fake__fake_write", r, auto.policy).kind).toBe("auto");
  });
});

describe("레지스트리 쓰기 도구는 승인 서비스(정책)를 거친다", () => {
  it("정책 ask(기본): 부르면 승인 카드(pending)만 생기고 실행하지 않는다", async () => {
    const r = fakeRegistry();
    const s = approvalsWith(null);
    const out = await r.invoke("fake", "fake_write", { title: "회의록" }, { threadId: s.threadId }, { approvals: s.approvals });
    expect(out.isError).toBeFalsy();
    expect(out.content[0]!.text).toContain("승인 요청을 올렸어요");
    expect(s.executed).toHaveLength(0);
    const pending = s.repo.listApprovals({ status: "pending", limit: 10 });
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ action: "fake.write", threadId: s.threadId, source: "agent", summary: "가짜 쓰기: 회의록", payload: { title: "회의록" } });
  });

  it("정책 auto: 실행까지 하고 「자동 실행됨」", async () => {
    const r = fakeRegistry();
    const s = approvalsWith("auto_approve:\n  - fake.write\n");
    const out = await r.invoke("fake", "fake_write", { title: "x" }, { threadId: s.threadId }, { approvals: s.approvals });
    expect(out.content[0]!.text).toBe("자동 실행됨: 만들었어요");
    expect(s.executed).toEqual([{ title: "x" }]);
  });

  it("승인 서비스에 행동이 없으면(등록 빠짐) 정책이 거부 → 도구 오류, 승인 서비스가 없으면 오류", async () => {
    const r = new ToolRegistry();
    r.registerTools("orphan", [ottoTool({ kind: "write", name: "w", description: "x", action: "orphan.w", input: {}, propose: () => ({ summary: "s", detail: "d", payload: null }) })]);
    const s = approvalsWith(null);
    const out = await r.invoke("orphan", "w", {}, { threadId: s.threadId }, { approvals: s.approvals });
    expect(out.isError).toBe(true);
    expect(out.content[0]!.text).toContain("선언되지 않은 행동");
    expect((await r.invoke("orphan", "w", {}, { threadId: "t" })).isError).toBe(true);
  });

  it("읽기 도구는 바로 실행", async () => {
    const r = fakeRegistry();
    expect((await r.invoke("fake", "fake_read", { q: "a" }, { threadId: "t" })).content[0]!.text).toBe("읽음:a");
  });

  it("등록 검사: 묶음·도구 이름 형식, 중복, 쓰기 도구의 행동 ID", () => {
    const r = new ToolRegistry();
    r.registerTools("a", []);
    expect(() => r.registerTools("a", [])).toThrow(/중복/);
    expect(() => r.registerTools("Bad-Name", [])).toThrow(/형식/);
    const t = ottoTool({ kind: "read", name: "x", description: "", input: {}, run: async () => text("") });
    expect(() => r.registerTools("b", [t, t])).toThrow(/중복/);
    expect(() => r.registerTools("c", [ottoTool({ kind: "write", name: "w", description: "", action: "", input: {}, propose: () => ({ summary: "", detail: "", payload: null }) })])).toThrow(/행동 ID/);
    expect(r.names()).toEqual(["a"]);
  });

  it("SDK 서버는 묶음마다 하나, 등록이 없으면 비어 있다", () => {
    expect(Object.keys(new ToolRegistry().servers({ threadId: "t" }))).toEqual([]);
    expect(Object.keys(fakeRegistry().servers({ threadId: "t" }))).toEqual(["memory", "fake"]);
  });
});
