// 코드 세션 권한 모드 바꾸기(2026-11-10): 가짜 pane — Shift+Tab 돌이 auto → manual → accept edits → plan → auto(2.1.321 실측)
import { describe, expect, it } from "vitest";
import { SHIFT_TAB } from "@otto/shared";
import { switchMode, type ModePane } from "./mode-switch.ts";

const LINES = { auto: "⏵⏵ auto mode on (shift+tab to cycle)", default: "⏸ manual mode on", acceptEdits: "⏵⏵ accept edits on (shift+tab to cycle)", plan: "⏸ plan mode on (shift+tab to cycle)" } as const;
const T = { waitMs: 60, pollMs: 5, clearMs: 200 };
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
    expect(r).toMatchObject({ absent: true });
  });
  it("돌이에 계획이 없으면 처음 모드(auto)에서 멈춘다", async () => {
    const f = fake({ start: "auto", cycle: ["auto", "default", "acceptEdits"] });
    expect(await switchMode(f.io, "p", "plan", T)).toMatchObject({ ok: false, mode: "auto", absent: true });
    expect(f.sent).toHaveLength(3);
  });

  /** 누를 때마다 script 의 다음 것. 함수면 그때 화면을 정한다 */
  function scripted(start: string, script: ((at: number) => string)[]) {
    let n = 0;
    let since = Date.now();
    let show: (at: number) => string = () => start;
    const io: ModePane = {
      async sendText() {
        show = script[n++] ?? show;
        since = Date.now();
      },
      async readVisible() {
        return `${"─".repeat(30)}\n  ${show(Date.now() - since)}`;
      },
    };
    return { io, n: () => n };
  }
  it("도중에 창이 떠 모드가 안 보이면 누르지 않고, 닫히면 처음 모드로 되돌린다", async () => {
    const f = scripted(LINES.auto, [() => LINES.default, (at) => (at < 120 ? "Do you want to proceed?" : LINES.acceptEdits), () => LINES.plan, () => LINES.auto]);
    const r = await switchMode(f.io, "p", "plan", T);
    expect(r).toMatchObject({ ok: false, mode: "auto" });
    expect("absent" in r).toBe(false);
    expect(f.n()).toBe(4);
  });
  it("창이 닫히지 않으면 더 누르지 않고, 확인하라고 알린다", async () => {
    const f = scripted(LINES.auto, [() => LINES.default, () => "Do you want to proceed?"]);
    const r = await switchMode(f.io, "p", "plan", T);
    expect(r).toEqual({ ok: false, error: expect.stringContaining("창이 떠서") });
    expect(f.n()).toBe(2);
  });
  it("되돌리지 못하면 지금 모드와 처음 모드를 말한다", async () => {
    const f = scripted(LINES.auto, [() => LINES.default]);
    const r = await switchMode(f.io, "p", "plan", T);
    expect(r).toMatchObject({ ok: false, mode: "default" });
    expect(r.ok ? "" : r.error).toMatch(/되돌리지 못했습니다.*수동.*자동/);
  });
  it("처음 모드가 돌이에 없으면(don't ask) 수동에 둔다", async () => {
    const seq = ["auto", "default", "acceptEdits", "auto", "default"] as const;
    const f = scripted("⏵⏵ don't ask on", seq.map((m) => () => LINES[m]));
    expect(await switchMode(f.io, "p", "plan", T)).toMatchObject({ ok: false, mode: "default", absent: true });
  });
});
