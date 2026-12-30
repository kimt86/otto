import { describe, expect, it } from "vitest";
import type { HerdrStatus } from "@otto/shared";
import { ExitError, SessionCloser, type ExitHerdr } from "./close-session.ts";
import type { PaneInfo } from "./terminal.ts";

const claude = (status: HerdrStatus): PaneInfo => ({ agent: "claude", status, tabId: "w1:t5", workspaceId: "w1" });
const shell: PaneInfo = { agent: null, status: "unknown", tabId: "w1:t5", workspaceId: "w1" };

/** pane 정보는 차례로(마지막 것은 계속), 부른 것을 모아 둔다 */
class FakeHerdr implements ExitHerdr {
  calls: string[] = [];
  infos: (PaneInfo | null)[];
  procs = { shellPid: 100 as number | null, foreground: [100] };
  panes = 1;
  tabs = 3;
  constructor(infos: (PaneInfo | null)[]) {
    this.infos = infos;
  }
  async paneInfo() {
    return this.infos.length > 1 ? this.infos.shift()! : this.infos[0]!;
  }
  async prompt(pane: string, text: string) {
    this.calls.push(`prompt ${pane} ${text}`);
  }
  async paneProcesses() {
    return this.procs;
  }
  async tabPaneCount() {
    return this.panes;
  }
  async workspaceTabCount() {
    return this.tabs;
  }
  async closeTab(tabId: string) {
    this.calls.push(`close ${tabId}`);
  }
  /** /exit 때 「Background work is running」 창이 뜨는 세션: 커서 자리(null = 창 없음). Enter 로 고르면 Claude Code 가 빠져나간다 */
  dialogCursor: number | null = null;
  dialogRows = ["Exit and stop tasks", "Move to background and exit", "Stay"];
  keys: string[] = [];
  chosen: string | null = null;
  async readVisible() {
    if (this.dialogCursor === null) return "❯ \n  ⏵⏵ auto mode on (shift+tab to cycle)";
    return ["   Background work is running", "   The following will stop when you exit:", "", "   shell · sleep 900", "", ...this.dialogRows.map((r, i) => `   ${i === this.dialogCursor ? "❯" : " "} ${i + 1}. ${r}`), "", "   Enter to confirm · Esc to cancel"].join("\n");
  }
  async sendKeys(_pane: string, keys: string[]) {
    for (const k of keys) {
      this.keys.push(k);
      if (this.dialogCursor === null) continue;
      if (k === "down") this.dialogCursor = Math.min(this.dialogRows.length - 1, this.dialogCursor + 1);
      else if (k === "up") this.dialogCursor = Math.max(0, this.dialogCursor - 1);
      else if (k === "enter") {
        this.chosen = this.dialogRows[this.dialogCursor]!;
        this.dialogCursor = null;
        this.infos = [shell];
      }
    }
  }
}

const fast = { exitTimeoutMs: 60, pollMs: 5 };

describe("세션 닫기(/exit)", () => {
  it("쉬는 세션: /exit → Claude Code 가 빠져나가면 빈 셸 탭(탭에 pane 하나, 작업공간의 마지막 탭 아님)을 닫는다", async () => {
    for (const status of ["idle", "done"] as const) {
      const h = new FakeHerdr([claude(status), claude(status), shell]);
      await expect(new SessionCloser(h, fast).exit("w1:p9")).resolves.toEqual({ tabClosed: true });
      expect(h.calls).toEqual(["prompt w1:p9 /exit", "close w1:t5"]);
    }
  });

  it("작업 중·응답 기다림·모름이면 아무것도 보내지 않는다", async () => {
    for (const [status, re] of [
      ["working", /작업 중/],
      ["blocked", /응답/],
      ["unknown", /모르는/],
    ] as const) {
      const h = new FakeHerdr([claude(status)]);
      const e = await new SessionCloser(h, fast).exit("w1:p9").catch((x: unknown) => x);
      expect(e).toBeInstanceOf(ExitError);
      expect((e as Error).message).toMatch(re);
      expect(h.calls).toEqual([]);
    }
  });

  it("이미 Claude Code 가 없거나 pane 이 없으면 보내지 않고 끝난 것으로", async () => {
    const h = new FakeHerdr([shell]);
    await expect(new SessionCloser(h, fast).exit("w1:p9")).resolves.toMatchObject({ tabClosed: false, note: expect.stringContaining("이미") });
    const gone = new FakeHerdr([null]);
    await expect(new SessionCloser(gone, fast).exit("w1:p9")).resolves.toMatchObject({ tabClosed: false, note: expect.stringContaining("이미") });
    expect([...h.calls, ...gone.calls]).toEqual([]);
  });

  it("/exit 때 돌던 백그라운드 작업 창이 뜨면 「Move to background and exit」을 골라 닫고, 그 사실을 알린다", async () => {
    const h = new FakeHerdr([claude("idle")]);
    h.dialogCursor = 0;
    const r = await new SessionCloser(h, fast).exit("w1:p9");
    expect(h.keys).toEqual(["down", "enter"]);
    expect(h.chosen).toBe("Move to background and exit");
    expect(r.tabClosed).toBe(true);
    expect(r.note).toMatch(/백그라운드 세션으로 옮겼습니다/);
    expect(h.calls).toEqual(["prompt w1:p9 /exit", "close w1:t5"]);
  });

  it("그 창에 고를 줄이 없으면 Enter 를 누르지 않고 멈춘다(탭도 안 닫음)", async () => {
    const h = new FakeHerdr([claude("idle")]);
    h.dialogCursor = 0;
    h.dialogRows = ["Exit and stop tasks", "Stay"];
    const e = await new SessionCloser(h, fast).exit("w1:p9").catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ExitError);
    expect((e as Error).message).toMatch(/닫기 멈춤 — 터미널에서 확인/);
    expect(h.keys).toEqual([]);
    expect(h.calls).toEqual(["prompt w1:p9 /exit"]);
  });

  it("시간 안에 안 끝나면 실패로 알리고 죽이지 않는다(탭도 안 닫음)", async () => {
    const h = new FakeHerdr([claude("idle")]);
    await expect(new SessionCloser(h, fast).exit("w1:p9")).rejects.toThrow(/아직 끝나지 않았습니다/);
    expect(h.calls).toEqual(["prompt w1:p9 /exit"]);
  });

  it("셸에서 다른 것이 돌거나, 탭에 pane 이 여럿이거나, 작업공간의 마지막 탭이면 탭은 남긴다", async () => {
    const cases: [string, (h: FakeHerdr) => void][] = [
      ["다른 것", (h) => (h.procs = { shellPid: 100, foreground: [100, 222] })],
      ["다른 pane", (h) => (h.panes = 2)],
      ["마지막 탭", (h) => (h.tabs = 1)],
    ];
    for (const [why, set] of cases) {
      const h = new FakeHerdr([claude("idle"), shell]);
      set(h);
      const r = await new SessionCloser(h, fast).exit("w1:p9");
      expect(r).toMatchObject({ tabClosed: false, note: expect.stringContaining(why) });
      expect(h.calls).toEqual(["prompt w1:p9 /exit"]);
    }
  });

  it("빠져나가며 pane 까지 사라졌으면 그대로 성공", async () => {
    const h = new FakeHerdr([claude("idle"), null]);
    await expect(new SessionCloser(h, fast).exit("w1:p9")).resolves.toEqual({ tabClosed: false });
  });
});
