// 세션 업데이트(2026-11-12): 가짜 herdr 로 차례 확인 — /exit → agent.start(--resume) → 입력칸 → 권한 모드 되돌림 → 상태줄 version
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { HerdrStatus } from "@otto/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PaneInfo } from "./terminal.ts";
import { RestartError, SessionRestarter, type RestartHerdr } from "./restart-session.ts";

const SID = "7c430ab1-bb3a-47c0-9884-ce906ef6187d";
const claude = (status: HerdrStatus): PaneInfo => ({ agent: "claude", status, tabId: "w1:t5", workspaceId: "w1" });
const shell: PaneInfo = { agent: null, status: "unknown", tabId: "w1:t5", workspaceId: "w1" };
const READY = (mode: string, ver = "2.1.316") => `  ▐▛███▛█   Claude Code v${ver}\n❯ /exit\n────────────\n❯ \n────────────\n  mbp │ momo │ ⎇ main │ Fable 5.2/medium\n  ${mode} (shift+tab to cycle)`;
const T = { exitTimeoutMs: 100, readyTimeoutMs: 300, settleMs: 0, pollMs: 5 };

let dir: string;
beforeEach(() => (dir = mkdtempSync(path.join(tmpdir(), "otto-restart-"))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const statusFile = (sid: string) => path.join(dir, `${sid}.json`);
const writeStatus = (version: string) => writeFileSync(statusFile(SID), JSON.stringify({ session_id: SID, version }));

class Fake implements RestartHerdr {
  calls: string[] = [];
  phase: "before" | "exiting" | "shell" | "starting" | "ready" = "before";
  status: HerdrStatus;
  modeBefore = "⏵⏵ auto mode on";
  modeAfter = "⏵⏵ auto mode on";
  stuckExit = false;
  /** /exit 때 「Background work is running」 창이 뜨는 세션: 커서 자리(null = 창 없음) */
  dialogCursor: number | null = null;
  dialogRows = ["Exit and stop tasks", "Move to background and exit", "Stay"];
  keys: string[] = [];
  private dialogScreen() {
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
      }
    }
  }
  chosen: string | null = null;
  noConversation = false;
  constructor(status: HerdrStatus) {
    this.status = status;
  }
  /** 옛 프로세스가 agent 가 사라진 뒤에도 잠깐 남아 있는 모양 */
  lingerMs = 15;
  goneAt = 0;
  async paneProcesses() {
    const linger = this.phase === "shell" && Date.now() - this.goneAt < this.lingerMs;
    return { shellPid: 100, foreground: linger ? [100, 101] : [100] };
  }
  async paneInfo() {
    if (this.phase === "before") return claude(this.status);
    if (this.phase === "exiting") {
      if (this.stuckExit || this.dialogCursor !== null) return claude("idle");
      this.phase = "shell";
      this.goneAt = Date.now();
      return shell;
    }
    if (this.phase === "shell") return shell;
    return claude("idle");
  }
  async prompt(pane: string, text: string) {
    this.calls.push(`prompt ${pane} ${text}`);
    if (text === "/exit") this.phase = "exiting";
  }
  async readVisible() {
    if (this.phase === "before") return READY(this.modeBefore);
    if (this.phase === "exiting" && this.dialogCursor !== null) return this.dialogScreen();
    if (this.phase === "ready") return READY(this.modeAfter, "2.1.322");
    // 셸(옛 입력칸이 스크롤백에 남은 모양 — clear 전) 또는 뜨는 중
    if (this.phase === "starting" && this.noConversation) return "No conversation found with session ID: x\n$ ";
    return this.phase === "shell" ? READY(this.modeBefore) : "";
  }
  async sendText(pane: string, text: string) {
    this.calls.push(`text ${pane} ${JSON.stringify(text)}`);
    if (text.startsWith("clear; claude --resume ")) {
      this.phase = "starting";
      setTimeout(() => {
        if (this.noConversation) return;
        this.phase = "ready";
        writeStatus("2.1.322");
      }, 20);
    }
    // Shift+Tab(ESC [ Z) 한 번이면 원래 모드로 돌아간 셈
    if (text === "\u001b[Z") this.modeAfter = this.modeBefore;
  }
}

describe("세션 업데이트 차례", () => {
  it("쉬는 세션: /exit → 빠져나가면 같은 칸에 agent.start(--resume 세션) → 입력칸 → 새 판을 상태줄에서 읽는다. 모드가 같으면 건드리지 않는다", async () => {
    writeStatus("2.1.316");
    const h = new Fake("idle");
    const r = await new SessionRestarter(h, statusFile, T).restart("w1:p9", SID);
    expect(r).toEqual({ version: "2.1.322", mode: "auto" });
    expect(h.calls).toEqual(["prompt w1:p9 /exit", `text w1:p9 ${JSON.stringify(`clear; claude --resume ${SID}\n`)}`]);
  });
  it("지금 모델·effort 로 다시 띄운다(끝내기 전에 읽는다)", async () => {
    const h = new Fake("idle");
    const asked: unknown[] = [];
    await new SessionRestarter(h, statusFile, T, undefined, async (sid, mode) => {
      asked.push([sid, mode, h.calls.length]);
      return { model: "claude-opus-5-6[1m]", effort: "medium" };
    }).restart("w1:p9", SID);
    expect(asked).toEqual([[SID, "auto", 0]]);
    expect(h.calls[1]).toBe(`text w1:p9 ${JSON.stringify(`clear; claude --resume ${SID} --model 'claude-opus-5-6[1m]' --effort medium\n`)}`);
  });
  it("모드를 주면 그 모드로 연다. 모델은 지금 모드로 읽는다", async () => {
    const h = new Fake("idle");
    h.modeAfter = "⏸ plan mode on";
    const asked: unknown[] = [];
    const r = await new SessionRestarter(h, statusFile, T, undefined, async (_sid, mode) => (asked.push(mode), { model: "m", effort: null })).restart("w1:p9", SID, "plan");
    expect(asked).toEqual(["auto"]);
    expect(h.calls[1]).toBe(`text w1:p9 ${JSON.stringify(`clear; claude --resume ${SID} --permission-mode plan --model m\n`)}`);
    expect(r).toEqual({ version: "2.1.322", mode: "plan" });
    expect(h.calls).toHaveLength(2);
  });
  it("다시 뜬 뒤 권한 모드가 달라졌으면 원래대로(Shift+Tab) 되돌린다", async () => {
    const h = new Fake("done");
    h.modeAfter = "⏸ manual mode on";
    const r = await new SessionRestarter(h, statusFile, T).restart("w1:p9", SID);
    expect(r).toMatchObject({ mode: "auto", modeRestored: true });
    expect(h.calls.filter((c) => c.includes("\\u001b[Z") || c.includes("[Z")).length).toBeGreaterThan(0);
  });
  it("일하는 중·답 기다림·모름·Claude Code 없음이면 아무것도 보내지 않는다", async () => {
    for (const [status, re] of [
      ["working", /일하는 중/],
      ["blocked", /답을 기다리는/],
      ["unknown", /모르는/],
    ] as const) {
      const h = new Fake(status);
      const e = await new SessionRestarter(h, statusFile, T).restart("w1:p9", SID).catch((x: unknown) => x);
      expect(e).toBeInstanceOf(RestartError);
      expect((e as Error).message).toMatch(re);
      expect(h.calls).toEqual([]);
    }
  });
  it("agent 가 사라진 뒤에도 옛 프로세스가 남아 있으면 끝날 때까지 기다리고, 안 끝나면 다시 띄우지 않는다", async () => {
    const h = new Fake("idle");
    h.lingerMs = 10_000;
    const e = await new SessionRestarter(h, statusFile, T).restart("w1:p9", SID).catch((x: unknown) => x);
    expect((e as Error).message).toMatch(/옛 프로세스가 남아 있어/);
    expect(h.calls).toEqual(["prompt w1:p9 /exit"]);
  });
  it("대화 기록이 없는 세션(No conversation found)은 실패로", async () => {
    const h = new Fake("idle");
    h.noConversation = true;
    const e = await new SessionRestarter(h, statusFile, T).restart("w1:p9", SID).catch((x: unknown) => x);
    expect((e as Error).message).toMatch(/No conversation found/);
  });
  it("/exit 뒤에도 안 끝나면 다시 띄우지 않는다", async () => {
    const h = new Fake("idle");
    h.stuckExit = true;
    const e = await new SessionRestarter(h, statusFile, T).restart("w1:p9", SID).catch((x: unknown) => x);
    expect((e as Error).message).toMatch(/아직 끝나지 않았습니다/);
    expect(h.calls).toEqual(["prompt w1:p9 /exit"]);
  });
  it("/exit 때 돌던 백그라운드 작업 창이 뜨면 「Move to background and exit」을 골라 끝내고 같은 세션으로 다시 띄운다", async () => {
    writeStatus("2.1.316");
    const h = new Fake("idle");
    h.dialogCursor = 0;
    const r = await new SessionRestarter(h, statusFile, T).restart("w1:p9", SID);
    expect(h.keys).toEqual(["down", "enter"]);
    expect(h.chosen).toBe("Move to background and exit");
    expect(r.version).toBe("2.1.322");
    expect(r.note).toMatch(/백그라운드 세션으로 옮겼습니다/);
    expect(h.calls).toEqual(["prompt w1:p9 /exit", `text w1:p9 ${JSON.stringify(`clear; claude --resume ${SID}\n`)}`]);
  });
  it("그 창에 고를 줄이 없으면 Enter 를 누르지 않고 멈춘다(다시 띄우지 않음)", async () => {
    const h = new Fake("idle");
    h.dialogCursor = 0;
    h.dialogRows = ["Exit and stop tasks", "Stay"];
    const e = await new SessionRestarter(h, statusFile, T).restart("w1:p9", SID).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(RestartError);
    expect((e as Error).message).toMatch(/다시 띄우기 멈춤 — 터미널에서 확인/);
    expect(h.keys).toEqual([]);
    expect(h.calls).toEqual(["prompt w1:p9 /exit"]);
  });
});
