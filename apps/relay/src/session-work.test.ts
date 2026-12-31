import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { oneShotPassed, readSessionWork, WorkReader } from "./session-work.ts";

const T0 = new Date(2026, 11, 30, 12, 0).getTime();
const HOUR = 3600_000;
let n = 0;
const at = (ms: number) => new Date(ms).toISOString();
const use = (name: string, input: object, ms = T0) => {
  const id = `t${++n}`;
  return { id, line: JSON.stringify({ type: "assistant", timestamp: at(ms), message: { content: [{ type: "tool_use", id, name, input }] } }) };
};
const res = (id: string, text: string, ms = T0) => JSON.stringify({ type: "user", timestamp: at(ms), message: { content: [{ type: "tool_result", tool_use_id: id, content: [{ type: "text", text }] }] } });
const call = (name: string, input: object, text: string, ms = T0) => {
  const u = use(name, input, ms);
  return { id: u.id, lines: [u.line, res(u.id, text, ms)] };
};
const work = (lines: string[], now = T0 + HOUR, since = T0 - HOUR) => {
  const r = new WorkReader(since);
  for (const l of lines) r.line(l);
  return r.done(now);
};
const launched = "Async agent launched successfully. (internal)\nagentId: abc123 (internal ID)";

describe("서브 에이전트", () => {
  it("끝남 알림이 올 때까지 도는 것", () => {
    const a = call("Agent", { prompt: "x" }, launched);
    expect(work(a.lines)).toMatchObject({ agents: 1, jobs: 0 });
    const note = (body: string) => JSON.stringify({ type: "queue-operation", content: `<task-notification>${body}<status>completed</status></task-notification>` });
    expect(work([...a.lines, note(`<tool-use-id>${a.id}</tool-use-id>`)]).agents).toBe(0);
    expect(work([...a.lines, note("<task-id>abc123</task-id>")]).agents).toBe(0);
    expect(work([...a.lines, ...call("TaskStop", { task_id: "abc123" }, "stopped").lines]).agents).toBe(0);
  });
  it("앞에서 기다린 것과 앞 프로세스가 띄운 것은 세지 않는다", () => {
    expect(work(call("Agent", {}, "보고: 다 했습니다").lines).agents).toBe(0);
    expect(work(call("Agent", {}, launched, T0 - 2 * HOUR).lines).agents).toBe(0);
  });
  it("워크플로", () => {
    expect(work(call("Workflow", {}, "Workflow launched in background. Task ID: wo1\nSummary: x").lines).agents).toBe(1);
  });
});

describe("예약", () => {
  const every = (ms = T0) => call("CronCreate", { cron: "17 18 * * *" }, "Scheduled recurring job 484f5d6a (Every day at 6:17 PM). Session-only. Auto-expires after 7 days.", ms).lines;
  it("되풀이하는 일은 지우거나 기한이 지날 때까지", () => {
    expect(work(every()).jobs).toBe(1);
    expect(work([...every(), ...call("CronDelete", { id: "484f5d6a" }, "Cancelled job 484f5d6a.").lines]).jobs).toBe(0);
    expect(work(every(), T0 + 8 * 24 * HOUR).jobs).toBe(0);
  });
  it("앞 프로세스에서 예약한 것은 세지 않는다", () => {
    expect(work(every(T0 - 2 * HOUR)).jobs).toBe(0);
  });
  it("한 번짜리는 그때가 지나면 없다", () => {
    const once = call("CronCreate", { cron: "17 19 30 12 *", recurring: false }, "Scheduled one-shot task 04719828 (17 19 30 12 *). Next run: x").lines;
    expect(work(once, T0 + HOUR).jobs).toBe(1);
    expect(work(once, T0 + 8 * HOUR).jobs).toBe(0);
    expect(oneShotPassed("0 1 1 1 *", T0, T0 + HOUR)).toBe(false);
    expect(oneShotPassed("0 1 1 1 *", T0, T0 + 48 * HOUR)).toBe(true);
    expect(oneShotPassed("*/5 * * * *", T0, T0 + 24 * HOUR)).toBe(false);
  });
  it("다시 깨우기", () => {
    const w = call("ScheduleWakeup", { delaySeconds: 1800 }, "Next wakeup scheduled for 12:30").lines;
    expect(work(w, T0 + 60_000).jobs).toBe(1);
    expect(work(w, T0 + HOUR).jobs).toBe(0);
    expect(work([...w, ...call("ScheduleWakeup", { stop: true }, "stopped").lines], T0 + 60_000).jobs).toBe(0);
  });
});

it("파일은 붙은 줄만 이어 읽고, 쓰는 중인 끝줄은 다음에 읽는다", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "otto-work-"));
  try {
    const f = path.join(dir, "a.jsonl");
    const a = call("Agent", {}, launched);
    writeFileSync(f, `${a.lines[0]}\n${a.lines[1]!.slice(0, 40)}`);
    expect(await readSessionWork(f, 0, T0)).toMatchObject({ agents: 0, jobs: 0 });
    appendFileSync(f, `${a.lines[1]!.slice(40)}\n`);
    expect((await readSessionWork(f, 0, T0)).agents).toBe(1);
    appendFileSync(f, `${JSON.stringify({ type: "queue-operation", content: `<task-notification><tool-use-id>${a.id}</tool-use-id></task-notification>` })}\n`);
    expect((await readSessionWork(f, 0, T0)).agents).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
