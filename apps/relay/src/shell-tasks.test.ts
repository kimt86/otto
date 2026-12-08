// 지금 도는 쉘·모니터(2026-11-02): 기록 줄 모양은 Claude Code 2.1.31x 세션 기록에서 본 것(값은 지어낸 것).
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { mergeShells } from "./live.ts";
import { readRunningShells, runningShells, shortCommand } from "./shell-tasks.ts";

const use = (id: string, name: string, input: Record<string, unknown>, at = "2026-11-02T01:00:00.000Z") =>
  JSON.stringify({ type: "assistant", timestamp: at, message: { role: "assistant", content: [{ type: "tool_use", id, name, input }] } });
const result = (id: string, content: string, isError = false) =>
  JSON.stringify({ type: "user", message: { role: "user", content: [{ tool_use_id: id, type: "tool_result", content, ...(isError ? { is_error: true } : {}) }] } });
const note = (toolUseId: string, taskId: string, status = "completed") =>
  `<task-notification>\n<task-id>${taskId}</task-id>\n<tool-use-id>${toolUseId}</tool-use-id>\n<status>${status}</status>\n<summary>…</summary>\n</task-notification>`;
const userNote = (toolUseId: string, taskId: string) => JSON.stringify({ type: "user", message: { role: "user", content: note(toolUseId, taskId) } });
const queueNote = (toolUseId: string, taskId: string) => JSON.stringify({ type: "queue-operation", operation: "enqueue", content: note(toolUseId, taskId) });

describe("runningShells", () => {
  it("앞쪽: 결과가 없는 Bash 만, 결과가 오면 끝", () => {
    const lines = [use("t1", "Bash", { command: "pnpm -r test", description: "전체 시험 돌리기" }), use("t2", "Bash", { command: "ls", description: "목록" }), result("t2", "a\nb")];
    expect(runningShells(lines)).toEqual([{ kind: "shell", description: "전체 시험 돌리기", command: "pnpm -r test", background: false, startedAt: "2026-11-02T01:00:00.000Z" }]);
  });
  it("뒤쪽 Bash·Monitor: 띄워진 뒤 끝남 알림(사용자 줄·queue-operation)·TaskStop 이 오기 전까지", () => {
    const base = [
      use("b1", "Bash", { command: "./run.sh M2 > log 2>&1", description: "측정 다시 돌리기", run_in_background: true }),
      result("b1", "Command running in background with ID: b1e76z0c2. Output is being written to: /tmp/x.output"),
      use("m1", "Monitor", { description: "podcast.log 결과 보기", command: "tail -f podcast.log" }),
      result("m1", "Monitor started · task be15yci1e · timeout 900s"),
      use("b2", "Bash", { command: "sleep 999", description: "기다리기", run_in_background: true }),
      result("b2", "Command running in background with ID: zz9"),
    ];
    expect(runningShells(base).map((s) => [s.kind, s.description, s.background])).toEqual([
      ["shell", "측정 다시 돌리기", true],
      ["monitor", "podcast.log 결과 보기", true],
      ["shell", "기다리기", true],
    ]);
    const after = [...base, queueNote("b1", "b1e76z0c2"), userNote("b1", "b1e76z0c2"), use("k1", "TaskStop", { task_id: "zz9" })];
    expect(runningShells(after).map((s) => s.description)).toEqual(["podcast.log 결과 보기"]);
  });
  it("뒤쪽인데 띄우기가 실패하면(오류 결과) 끝, 「running」 알림은 끝이 아니다", () => {
    expect(runningShells([use("b1", "Bash", { command: "x", run_in_background: true }), result("b1", "Error: nope", true)])).toEqual([]);
    const still = [use("b1", "Bash", { command: "x", run_in_background: true }), result("b1", "Command running in background with ID: q1"), JSON.stringify({ type: "user", message: { role: "user", content: note("b1", "q1", "running") } })];
    expect(runningShells(still)).toHaveLength(1);
  });
  it("명령은 한 줄·비밀값 가림·앞부분만, 망가진 줄은 건너뜀", () => {
    const c = shortCommand("curl -H 'x'\n  API_KEY=abcdef123456 run");
    expect(c).toMatch(/^curl -H 'x' API_KEY=\S+ run$/);
    expect(c).not.toContain("abcdef123456");
    expect(shortCommand("a".repeat(500))).toHaveLength(160);
    expect(runningShells(['{"tool_use" 망가짐', use("t1", "Bash", { command: "ls" })])).toHaveLength(1);
  });
  it("api-request-blob(지난 요청 사본) 줄 속 도구 호출은 세지 않는다", () => {
    const blob = JSON.stringify({ type: "api-request-blob", message: { role: "user", content: [{ type: "tool_use", id: "old", name: "Bash", input: { command: "ls" } }] } });
    expect(runningShells([blob])).toEqual([]);
  });
  it("파일 끝을 읽는다", async () => {
    const f = path.join(mkdtempSync(path.join(os.tmpdir(), "otto-sh-")), "s.jsonl");
    writeFileSync(f, [use("t1", "Bash", { command: "make", description: "빌드" }), ""].join("\n"));
    expect((await readRunningShells(f)).map((s) => s.description)).toEqual(["빌드"]);
  });
});

describe("mergeShells — 화면과 맞추기", () => {
  const sh = (d: string, background: boolean, kind: "shell" | "monitor" = "shell") => ({ kind, description: d, command: "", background, startedAt: "" });
  const found = [sh("옛 뒤쪽", true), sh("새 뒤쪽", true), sh("모니터", true, "monitor"), sh("앞쪽", false)];
  it("앞쪽은 일하는 중일 때만, 뒤쪽은 화면의 수만큼 최근 것", () => {
    expect(mergeShells(found, { busy: true, bgCount: { shells: 1, monitors: 1 } }).map((s) => s.description)).toEqual(["새 뒤쪽", "모니터", "앞쪽"]);
    expect(mergeShells(found, { busy: false, bgCount: { shells: 0, monitors: 0 } })).toEqual([]);
  });
  it("화면에 수가 없으면 기록 그대로(앞쪽은 여전히 일하는 중일 때만)", () => {
    expect(mergeShells(found, { busy: false }).map((s) => s.description)).toEqual(["옛 뒤쪽", "새 뒤쪽", "모니터"]);
  });
});
