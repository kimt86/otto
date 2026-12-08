// 코드 세션 권한 모드 바꾸기(2026-11-10): 가짜 pane — Shift+Tab 돌이 auto → manual → accept edits → plan → auto(2.1.321 실측)
import { describe, expect, it } from "vitest";
import { SHIFT_TAB } from "@otto/shared";
import { switchMode, type ModePane } from "./mode-switch.ts";

const LINES = { auto: "⏵⏵ auto mode on (shift+tab to cycle)", default: "⏸ manual mode on", acceptEdits: "⏵⏵ accept edits on (shift+tab to cycle)", plan: "⏸ plan mode on (shift+tab to cycle)" } as const;
const T = { waitMs: 100, pollMs: 5 };
type M = keyof typeof LINES;

function fake(o: { start: M | null; cycle?: M[]; stuck?: boolean }) {
  const cycle = o.cycle ?? (["auto", "default", "acceptEdits", "plan"] as M[]);
  let cur = o.start;
  const sent: string[] = [];
  const io: ModePane = {
    async sendText(_p, text) {
      sent.push(text);
      if (text === SHIFT_TAB && cur && !o.stuck) cur = cycle[(cycle.indexOf(cur) + 1) % cycle.length]!;
    },
    async readVisible() {
      const rule = "─".repeat(30);
      return `⏺ 답\n${rule}\n❯ \n${rule}\n  ${cur ? LINES[cur] : "? for shortcuts"} · ← 2 agents`;
    },
  };
  return { io, sent };
}

describe("권한 모드 바꾸기(Shift+Tab 돌리기)", () => {
  it("manual → auto: 세 번(accept edits·plan·auto)", async () => {
    const f = fake({ start: "default" });
    expect(await switchMode(f.io, "p", "auto", T)).toEqual({ ok: true, mode: "auto", changed: true });
    expect(f.sent).toEqual([SHIFT_TAB, SHIFT_TAB, SHIFT_TAB]);
  });
  it("auto → manual 은 한 번, 이미 그 모드면 아무것도 안 보냄", async () => {
    const f = fake({ start: "auto" });
    expect(await switchMode(f.io, "p", "default", T)).toEqual({ ok: true, mode: "default", changed: true });
    expect(f.sent).toHaveLength(1);
    const g = fake({ start: "auto" });
    expect(await switchMode(g.io, "p", "auto", T)).toEqual({ ok: true, mode: "auto", changed: false });
    expect(g.sent).toEqual([]);
  });
  it("지금 모드를 못 읽으면 아무것도 보내지 않는다", async () => {
    const f = fake({ start: null });
    expect((await switchMode(f.io, "p", "auto", T)).ok).toBe(false);
    expect(f.sent).toEqual([]);
  });
  it("눌러도 안 바뀌면 한 번만 보내고 멈춘다", async () => {
    const f = fake({ start: "default", stuck: true });
    expect(await switchMode(f.io, "p", "auto", T)).toMatchObject({ ok: false, mode: "default" });
    expect(f.sent).toHaveLength(1);
  });
  it("돌이에 auto 가 없으면(이 세션에서 못 씀) 한 바퀴 돌아 처음 모드에서 멈추고 실패", async () => {
    const f = fake({ start: "default", cycle: ["default", "acceptEdits", "plan"] });
    const r = await switchMode(f.io, "p", "auto", T);
    expect(r).toMatchObject({ ok: false });
    expect(r.ok ? 0 : r.error).toContain("쓸 수 없는 모드");
    expect(r).toMatchObject({ mode: "default" });
    expect(f.sent.length).toBe(3);
  });
});
