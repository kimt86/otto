import { describe, expect, it, vi } from "vitest";
import { claudeAmong, PaneGate, PaneRefused } from "./pane-claude.ts";
import type { ClaudeProcess } from "./session-states.ts";

const proc = (pid: number, sessionId: string, terminal = true): ClaudeProcess => ({ pid, sessionId, terminal, cwd: "/w", version: null });
const states = (...ps: ClaudeProcess[]) => ({ process: (pid: number) => ps.find((p) => p.pid === pid), scan: vi.fn() });
const WK = "wkabc123:p1";
const gate = (fg: number[] | Error, ...ps: ClaudeProcess[]) =>
  new PaneGate({ paneProcesses: () => (fg instanceof Error ? Promise.reject(fg) : Promise.resolve({ shellPid: 1, foreground: fg })) }, states(...ps));

describe("칸 ↔ Claude", () => {
  it("앞 프로세스이고 사람이 연 것만 짝이다", () => {
    expect(claudeAmong([1, 5], states(proc(5, "s5")))?.sessionId).toBe("s5");
    expect(claudeAmong([5], states(proc(5, "s5", false)))).toBeNull();
    expect(claudeAmong([1], states(proc(5, "s5")))).toBeNull();
  });

  it("지킴이 칸: Claude 가 없거나 다른 세션이면 한 글자도 치지 않는다", async () => {
    const type = vi.fn(async () => 1);
    await expect(gate([1]).run(WK, "s5", type)).rejects.toThrow(PaneRefused);
    await expect(gate([9]).run(WK, undefined, type)).rejects.toThrow(PaneRefused);
    await expect(gate([5], proc(5, "s6")).run(WK, "s5", type)).rejects.toThrow(PaneRefused);
    await expect(gate(new Error("x")).run(WK, "s5", type)).rejects.toThrow(PaneRefused);
    expect(type).not.toHaveBeenCalled();
    await expect(gate([5], proc(5, "s5")).run(WK, "s5", type)).resolves.toBe(1);
  });

  it("herdr 칸: 셸만 남은 것·다른 세션만 거절하고 모르는 것은 지금처럼 보낸다", async () => {
    const type = async () => 1;
    await expect(gate([1]).run("w1:p1", "s5", type)).rejects.toThrow(PaneRefused);
    await expect(gate([5], proc(5, "s6")).run("w1:p1", "s5", type)).rejects.toThrow(PaneRefused);
    await expect(gate([9]).run("w1:p1", "s5", type)).resolves.toBe(1);
    await expect(gate(new Error("x")).run("w1:p1", "s5", type)).resolves.toBe(1);
  });

  it("조작하는 동안 잠그고, 겹치면 마지막 것이 끝날 때 푼다. 실패해도 풀린다", async () => {
    const g = gate([5], proc(5, "s5"));
    const seen: boolean[] = [];
    g.onLock((_p, l) => seen.push(l));
    let end = () => {};
    const slow = g.run(WK, "s5", () => new Promise<void>((r) => (end = r)));
    await vi.waitFor(() => expect(g.locked(WK)).toBe(true));
    await g.run(WK, "s5", async () => {});
    expect(g.locked(WK)).toBe(true);
    end();
    await slow;
    expect(g.locked(WK)).toBe(false);
    await expect(g.run(WK, "다른", async () => {})).rejects.toThrow();
    expect(g.locked(WK)).toBe(false);
    expect(seen).toEqual([true, false, true, false]);
  });
});

it("세션을 옮기는 동안에는 OTTO 의 다른 조작도 치지 못한다", async () => {
  const g = gate([5], proc(5, "s5"));
  const free = g.block(WK);
  expect(g.locked(WK)).toBe(true);
  await expect(g.run(WK, "s5", async () => 1)).rejects.toThrow("옮기는 중");
  free();
  expect(g.locked(WK)).toBe(false);
  await expect(g.run(WK, "s5", async () => 1)).resolves.toBe(1);
});
