import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LastStops, leftNow, leftTasks, taskSummary, type LeftTask } from "./left-tasks.ts";
import { WorkReader } from "./session-work.ts";

// 모양은 2.1.357·2.1.358 의 Stop hook 실측
const RAW = [
  { id: "b1", type: "shell", status: "running", description: "secret words", command: "secret --token x" },
  { id: "a1", type: "subagent", status: "running", description: "secret", agent_type: "general-purpose" },
  { id: "b2", type: "monitor", status: "running", description: "artifact log", command: "tail -f x" },
  { id: "w1", type: "monitor", status: "running", description: "Artifact comments: secret page" },
];
const T = 1_800_000_000_000;
const iso = (t: number) => new Date(t).toISOString();
const work = (o: Partial<{ lastTurn: number | null; ended: Set<string>; watched: number }> = {}) => ({ lastTurn: T as number | null, ended: new Set<string>(), watched: 1, ...o });
const watch = (id: string): LeftTask => ({ id, type: "monitor", status: "running", watch: true });

describe("Stop 뒤에 남은 일", () => {
  it("내용은 버리고 종류·상태만 남긴다. 모르는 모양도 버리지 않는다", () => {
    const l = leftTasks([...RAW, "?", { type: "x" }])!;
    expect(l.map((t) => [t.type, t.watch])).toEqual([["shell", false], ["subagent", false], ["monitor", false], ["monitor", true], ["?", false], ["x", false]]);
    expect(JSON.stringify(l) + taskSummary(l)).not.toMatch(/secret|token|page/);
    expect(taskSummary([watch("a"), watch("b"), l[1]!])).toBe("monitor:running(지켜보기)×2 subagent:running");
    expect(leftTasks(undefined)).toBeNull();
  });
  it("도는 것·모르는 종류는 남기고 끝난 상태와 지켜보기는 뺀다", () => {
    const l = leftNow({ at: T, tasks: [...leftTasks(RAW)!, { id: "z", type: "shell", status: "completed", watch: false }, { id: "q", type: "new_kind", status: "paused", watch: false }] }, work(), 0);
    expect(l).toMatchObject({ unknown: false, watches: 1 });
    expect(l.running.map((t) => t.id)).toEqual(["b1", "a1", "b2", "q"]);
  });
  it("기록에 적힌 지켜보기보다 많으면 막는다", () => {
    expect(leftNow({ at: T, tasks: [watch("a"), watch("b")] }, work(), 0)).toMatchObject({ running: [{ id: "a" }, { id: "b" }], watches: 0 });
  });
  it("Stop 을 놓쳤으면 모른다고 하고, 이번 프로세스에서 끝난 차례가 없으면 남은 일도 없다", () => {
    const stop = { at: T, tasks: [] };
    expect(leftNow(stop, work({ lastTurn: T + 25 }), 0).unknown).toBe(false);
    expect(leftNow(stop, work({ lastTurn: T + 60_000 }), 0).unknown).toBe(true);
    expect(leftNow(null, work(), 0).unknown).toBe(true);
    expect(leftNow({ at: T, tasks: null }, work(), 0).unknown).toBe(true);
    // 앞 프로세스의 Stop 은 이번 것과 상관없다
    expect(leftNow({ at: T, tasks: leftTasks(RAW) }, work({ lastTurn: null }), T + 1)).toEqual({ unknown: false, running: [], watches: 0 });
  });
  it("Stop 뒤에 끝난 일은 기록의 끝남 알림으로 뺀다", () => {
    const r = new WorkReader(T - 1000);
    const note = (id: string, status: string) => JSON.stringify({ type: "queue-operation", timestamp: iso(T + 5000), content: `<task-notification>\n<task-id>${id}</task-id>\n<status>${status}</status>\n</task-notification>` });
    const end = (t: number) => JSON.stringify({ type: "system", subtype: "stop_hook_summary", timestamp: iso(t) });
    r.line(end(T - 5000)); // 앞 프로세스
    expect(r.done(T).lastTurn).toBeNull();
    r.line(note("a1", "completed"));
    r.line(end(T));
    r.line(JSON.stringify({ type: "artifact-autoreact-ledger", artifacts: { x: {} } }));
    const stop = { at: T - 10, tasks: leftTasks(RAW) };
    // Stop 앞의 알림은 목록이 이미 안다(같은 id 로 다시 깨운 에이전트가 있을 수 있다)
    expect(leftNow(stop, r.done(T), T - 1000).running.map((t) => t.id)).toEqual(["b1", "a1", "b2"]);
    r.line(note("b1", "completed"));
    r.line(note("a1", "running"));
    r.line(note("b2", "killed"));
    expect(leftNow(stop, r.done(T), T - 1000).running.map((t) => t.id)).toEqual(["a1"]);
  });
});

it("마지막 Stop 은 relay 를 다시 켜도 남는다(0600, 내용 없이)", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "left-"));
  const f = path.join(dir, "last-stops.json");
  const a = new LastStops(f);
  a.set("s1", T, leftTasks(RAW));
  a.set("s2", T, []);
  a.delete("s2");
  expect(new LastStops(f).get("s1")).toEqual({ at: T, tasks: leftTasks(RAW) });
  expect(new LastStops(f).get("s2")).toBeNull();
  expect(readFileSync(f, "utf8")).not.toMatch(/secret|token/);
  expect(statSync(f).mode & 0o777).toBe(0o600);
  writeFileSync(f, "{깨짐");
  expect(new LastStops(f).get("s1")).toBeNull();
  rmSync(dir, { recursive: true });
});
