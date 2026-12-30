// 허락·질문 창(claude-dialog.ts). 화면은 Claude Code 2.1.358 실측을 줄인 것.
import { mkdtempSync, readFileSync, rmSync, statSync, existsSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { PermRequest } from "@otto/shared";
import { answerDialog, canAnswer, dialogIs, parseDialog, splitAnswer, type DialogIo } from "./claude-dialog.ts";
import { HookServer } from "./hooks.ts";

const RULE = "─".repeat(60);
const DASH = "╌".repeat(60);
const req = (toolName: string, toolInput: Record<string, unknown>, more: Partial<PermRequest> = {}): PermRequest => ({ reqId: "r-12345678", sessionId: "s1", pane: "wk0123456789:p1", cwd: "/p", toolName, toolInput, permissionMode: null, deadline: new Date(Date.now() + 60_000).toISOString(), ...more }) as PermRequest;

const ROWS_BASH = ["Yes", "Yes, and don't ask again for touch commands in\n      /p", "Yes, and switch to auto mode · auto mode handles these prompts for you", "No"];
const list = (rows: string[], at: number) => rows.map((r, i) => ` ${i === at ? "❯" : " "} ${i + 1}. ${r}`).join("\n");
const bash = (cmd: string, at = 0) => `앞 글\n${RULE}\n Bash command\n 설명\n\n${DASH}\n ${cmd}\n${DASH}\n\n Do you want to proceed?\n${list(ROWS_BASH, at)}\n\n tab to amend · ctrl+x r to report unwanted prompt · esc to cancel\n`;

describe("창 읽기", () => {
  it("줄·커서를 읽고 그 물음인지 가린다", () => {
    const d = parseDialog(bash("touch a.txt"))!;
    expect(d.rows.map((r) => [r.n, r.cursor])).toEqual([[1, true], [2, false], [3, false], [4, false]]);
    expect(dialogIs(d, req("Bash", { command: "touch a.txt" }))).toBe(true);
    expect(dialogIs(d, req("Bash", { command: "rm -rf /p" }))).toBe(false);
    expect(parseDialog(`${RULE}\n❯ \n${RULE}\n  manual mode on`)).toBeNull();
  });
  it("명령 글 속의 「1. Yes」 를 고르는 줄로 읽지 않는다", () => {
    const d = parseDialog(bash("echo '\n ❯ 1. Yes\n   2. No'", 3))!;
    expect(d.rows).toHaveLength(4);
    expect(d.rows.findIndex((r) => r.cursor)).toBe(3);
  });
  it("긴 명령은 화면에서 접혀도 같은 것으로 본다", () => {
    const cmd = `node -e "${"console.log(1); ".repeat(20)}"`;
    const folded = cmd.replace(/(.{50})/g, "$1\n ");
    expect(dialogIs(parseDialog(bash(folded))!, req("Bash", { command: cmd }))).toBe(true);
    expect(dialogIs(parseDialog(bash(folded))!, req("Bash", { command: `${cmd.slice(0, 40)} other` }))).toBe(false);
  });
  it("같은 파일의 다른 고치기와 가른다", () => {
    const d = parseDialog(`${RULE}\n Edit file\n src/a.ts\n${DASH}\n 10 - const a = 1;\n 10 + const a = 2;\n${DASH}\n Do you want to make this edit to a.ts?\n${list(["Yes", "Yes, and switch to accept edits", "No"], 0)}\n esc to cancel`)!;
    expect(dialogIs(d, req("Edit", { file_path: "/p/src/a.ts", old_string: "const a = 1;", new_string: "const a = 2;" }))).toBe(true);
    expect(dialogIs(d, req("Edit", { file_path: "/p/src/a.ts", old_string: "const b = 1;", new_string: "const b = 7;" }))).toBe(false);
  });
  it("계획 창은 손으로 허락하는 줄이 있을 때만 답할 수 있다", () => {
    const plan = (rows: string[]) => parseDialog(`${RULE}\n Would you like to proceed?\n${list(rows, 0)}\n esc to cancel`)!;
    const r = req("ExitPlanMode", { plan: "x" });
    expect(canAnswer(plan(["Yes, and use auto mode", "Yes, manually approve edits", "Tell Claude what to change"]), r)).toBe(true);
    expect(canAnswer(plan(["Yes, and use auto mode", "Tell Claude what to change"]), r)).toBe(false);
  });
  it("답 글을 보기와 직접 쓴 글로 나눈다", () => {
    expect(splitAnswer("S, L", ["S", "M", "L"], true)).toEqual({ picks: [0, 2], free: null });
    expect(splitAnswer("빨강, 파랑, 그 밖", ["빨강, 파랑", "빨강"], true)).toEqual({ picks: [0], free: "그 밖" });
    expect(splitAnswer("둘 다\n아님", ["A", "B"], false)).toEqual({ picks: [], free: "둘 다 아님" });
  });
});

/** 창 하나를 흉내 낸다 */
class FakeTui implements DialogIo {
  at = 0;
  done: string | null = null;
  pressed: string[] = [];
  onKey?: (k: string) => void;
  cmd: string;
  stuck: boolean;
  constructor(cmd: string, stuck = false) {
    this.cmd = cmd;
    this.stuck = stuck;
  }
  read = async () => (this.done ? `${RULE}\n❯ \n${RULE}` : bash(this.cmd, this.at));
  text = async () => {};
  keys = async (ks: string[]) => {
    for (const k of ks) {
      this.pressed.push(k);
      this.onKey?.(k);
      if (k === "down" && !this.stuck) this.at = Math.min(3, this.at + 1);
      if (k === "up" && !this.stuck) this.at = Math.max(0, this.at - 1);
      if (k === "enter") this.done = ROWS_BASH[this.at]!;
      if (k === "esc") this.done = "esc";
    }
  };
}
const fast = { stepMs: 1 };

describe("창에 답하기", () => {
  const r = req("Bash", { command: "touch a.txt" });
  it("허락은 「Yes」, 거절은 「No」 줄에서만 Enter", async () => {
    const a = new FakeTui("touch a.txt");
    a.at = 2; // 사용자가 커서를 옮겨 둔 것
    await answerDialog(a, r, "allow", undefined, fast);
    expect(a.done).toBe("Yes");
    const b = new FakeTui("touch a.txt");
    await answerDialog(b, r, "deny", undefined, fast);
    expect(b.done).toBe("No");
  });
  it("다른 물음이면 아무것도 누르지 않는다. 옮기는 사이에 바뀌어도 Enter 를 치지 않는다", async () => {
    const a = new FakeTui("rm -rf /p");
    await expect(answerDialog(a, r, "allow", undefined, fast)).rejects.toThrow();
    expect(a.pressed).toEqual([]);
    const b = new FakeTui("touch a.txt");
    b.onKey = (k) => k === "down" && (b.cmd = "rm -rf /p");
    await expect(answerDialog(b, r, "deny", undefined, fast)).rejects.toThrow();
    expect(b.pressed).not.toContain("enter");
  });
  it("커서가 움직이지 않으면 Enter 를 치지 않고 그만둔다", async () => {
    const a = new FakeTui("touch a.txt", true);
    await expect(answerDialog(a, r, "deny", undefined, { stepMs: 1, limitMs: 300 })).rejects.toThrow();
    expect(a.pressed).not.toContain("enter");
  });
});

describe("다시 켠 relay 가 붙잡던 요청을 잇는다", () => {
  const dirs: string[] = [];
  const servers: HookServer[] = [];
  afterEach(() => {
    for (const s of servers.splice(0)) s.close();
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  const until = async (ok: () => boolean) => {
    for (const end = Date.now() + 4000; !ok(); await new Promise((r) => setTimeout(r, 5))) if (Date.now() > end) throw new Error("시간 초과");
  };
  async function relay(file: string, o: { tui?: FakeTui; waiting?: () => boolean; failOnce?: { on: boolean } } = {}) {
    const got = { perms: [] as PermRequest[], closed: [] as string[] };
    const srv = new HookServer(
      { event: () => {}, permRequest: (r) => void got.perms.push(r), permClosed: (id) => void got.closed.push(id) },
      {
        holdMs: 60_000,
        dialogs: {
          file,
          tickMs: 5,
          look: async () => ({ dialog: parseDialog(await o.tui!.read()), waiting: o.waiting?.() ?? !o.tui!.done }),
          answer: async (r, b, a) => {
            if (o.failOnce?.on) {
              o.failOnce.on = false;
              throw new Error("실패");
            }
            await answerDialog(o.tui!, r, b, a, fast);
          },
        },
      },
    );
    servers.push(srv);
    return { srv, got, port: await srv.listen(0) };
  }
  const post = (port: number, body: unknown) => fetch(`http://127.0.0.1:${port}/hooks`, { method: "POST", headers: { "content-type": "application/json", "x-herdr-pane": "wk0123456789:p1" }, body: JSON.stringify(body) }).catch(() => null);
  const body = { hook_event_name: "PermissionRequest", session_id: "s1", cwd: "/p", tool_name: "Bash", tool_input: { command: "touch a.txt" } };
  const file = () => {
    const d = mkdtempSync(path.join(os.tmpdir(), "otto-held-"));
    dirs.push(d);
    return path.join(d, "held.json");
  };

  it("파일(0600)에 적어 두고, 새 relay 는 창을 확인한 뒤 같은 reqId 로 카드를 보내 창에 답한다", async () => {
    const f = file();
    const a = await relay(f, { tui: new FakeTui("touch a.txt") });
    const pending = post(a.port, body);
    await until(() => a.got.perms.length === 1);
    expect(statSync(f).mode & 0o777).toBe(0o600);
    a.srv.close();
    await pending;
    expect(existsSync(f)).toBe(true);

    const tui = new FakeTui("touch a.txt");
    const b = await relay(f, { tui });
    expect(b.srv.adopt()).toBe(1);
    expect(b.srv.resendHeld()).toBe(0); // 창을 보기 전에는 카드가 없다
    await until(() => b.got.perms.length === 1);
    expect(b.got.perms[0]!.reqId).toBe(a.got.perms[0]!.reqId);
    expect(b.srv.resendHeld()).toBe(1);
    expect(await b.srv.decide(b.got.perms[0]!.reqId, "allow")).toEqual({ ok: true });
    expect(tui.done).toBe("Yes");
    expect((await b.srv.decide(b.got.perms[0]!.reqId, "allow")).ok).toBe(false);
    expect(existsSync(f)).toBe(false);
  });

  it("꺼진 동안 터미널에서 답했으면 카드를 띄우지 않는다. 다른 물음이 떠 있어도 그 카드를 띄우지 않는다", async () => {
    const f = file();
    const a = await relay(f, { tui: new FakeTui("touch a.txt") });
    void post(a.port, body);
    await until(() => a.got.perms.length === 1);
    a.srv.close();
    const saved = readFileSync(f, "utf8");
    const tui = new FakeTui("touch a.txt");
    tui.done = "Yes";
    const b = await relay(f, { tui });
    b.srv.adopt();
    await until(() => b.got.closed.length === 1);
    expect(b.got.perms).toHaveLength(0);
    expect(existsSync(f)).toBe(false);

    const g = file();
    writeFileSync(g, saved);
    const c = await relay(g, { tui: new FakeTui("rm other") });
    c.srv.adopt();
    await new Promise((r) => setTimeout(r, 80));
    expect(c.got.perms).toHaveLength(0);
  });

  it("창에 답하지 못했으면 새 reqId 로 다시 묻는다", async () => {
    const f = file();
    const a = await relay(f, { tui: new FakeTui("touch a.txt") });
    void post(a.port, body);
    await until(() => a.got.perms.length === 1);
    a.srv.close();
    const tui = new FakeTui("touch a.txt");
    const b = await relay(f, { tui, failOnce: { on: true } });
    b.srv.adopt();
    await until(() => b.got.perms.length === 1);
    expect(await b.srv.decide(b.got.perms[0]!.reqId, "allow")).toEqual({ ok: false, error: "실패" });
    await until(() => b.got.perms.length === 2);
    expect(b.got.perms[1]!.reqId).not.toBe(b.got.perms[0]!.reqId);
    expect(await b.srv.decide(b.got.perms[1]!.reqId, "deny")).toEqual({ ok: true });
    expect(tui.done).toBe("No");
  });
});
