// /exit 「Background work is running」 창(2026-11-12 실측 화면 그대로): 줄을 글로 찾아 커서를 맞춘 뒤에만 Enter
import { describe, expect, it } from "vitest";
import { answerExitDialog, parseExitDialog, type ExitDialogIo } from "./exit-dialog.ts";

/** 11-12 tmux 실측(2.1.316·2.1.322 같음) */
const dialog = (cursor: number, rows = ["Exit and stop tasks", "Move to background and exit", "Stay"], title = "Background work is running") =>
  [
    "⏺ ok",
    "",
    "▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔",
    `   ${title}`,
    "   The following will stop when you exit:",
    "",
    "   shell · sleep 900; echo done-bg",
    "",
    ...rows.map((r, i) => `   ${i === cursor ? "❯" : " "} ${i + 1}. ${r}`),
    "",
    "   Enter to confirm · Esc to cancel",
    "",
  ].join("\n");

class Io implements ExitDialogIo {
  keys: string[] = [];
  cursor = 0;
  open = true;
  /** 화살표를 받아도 커서가 안 움직이는 창 */
  frozen = false;
  private rows: string[];
  private title: string;
  constructor(rows = ["Exit and stop tasks", "Move to background and exit", "Stay"], title = "Background work is running") {
    this.rows = rows;
    this.title = title;
  }
  async readVisible() {
    return this.open ? dialog(this.cursor, this.rows, this.title) : "backgrounded · 6f9a5c80\n  claude attach 6f9a5c80    open in this terminal\n% ";
  }
  async sendKeys(_p: string, keys: string[]) {
    for (const k of keys) {
      this.keys.push(k);
      if (this.frozen) continue;
      if (k === "down") this.cursor = Math.min(this.rows.length - 1, this.cursor + 1);
      else if (k === "up") this.cursor = Math.max(0, this.cursor - 1);
      else if (k === "enter") this.open = false;
    }
  }
}

describe("/exit 창 읽기", () => {
  it("실측 화면: 줄 셋, 커서는 1번, 아는 창", () => {
    expect(parseExitDialog(dialog(0))).toEqual({
      known: true,
      rows: [
        { n: 1, text: "Exit and stop tasks", cursor: true },
        { n: 2, text: "Move to background and exit", cursor: false },
        { n: 3, text: "Stay", cursor: false },
      ],
    });
  });
  it("창이 없으면 null(입력칸·셸 화면)", () => {
    expect(parseExitDialog("❯ \n────\n  ⏵⏵ auto mode on (shift+tab to cycle)")).toBeNull();
    expect(parseExitDialog("backgrounded · 6f9a5c80\n% ")).toBeNull();
    expect(parseExitDialog("")).toBeNull();
  });
  it("제목이 다른 고르기 창은 모르는 창", () => {
    expect(parseExitDialog(dialog(0, ["Yes", "No"], "Switch model?"))?.known).toBe(false);
  });
});

describe("/exit 창 답하기", () => {
  it("커서가 1번(끄고 종료)에 서 있으면 아래로 한 번 옮겨 2번에 선 것을 본 뒤 Enter", async () => {
    const io = new Io();
    expect(await answerExitDialog(io, "p", 1)).toEqual({ kind: "answered" });
    expect(io.keys).toEqual(["down", "enter"]);
  });
  it("줄 순서가 달라도 글로 찾는다(3번째에 있으면 두 번, 커서가 아래 있으면 위로)", async () => {
    const a = new Io(["Exit and stop tasks", "Stay", "Move to background and exit"]);
    expect((await answerExitDialog(a, "p", 1)).kind).toBe("answered");
    expect(a.keys).toEqual(["down", "down", "enter"]);
    const b = new Io(["Move to background and exit", "Exit and stop tasks", "Stay"]);
    b.cursor = 2;
    expect((await answerExitDialog(b, "p", 1)).kind).toBe("answered");
    expect(b.keys).toEqual(["up", "up", "enter"]);
  });
  it("창이 없으면 아무 키도 보내지 않는다", async () => {
    const io = new Io();
    io.open = false;
    expect(await answerExitDialog(io, "p", 1)).toEqual({ kind: "none" });
    expect(io.keys).toEqual([]);
  });
  it("고를 줄이 없거나 모르는 창이면 Enter 를 누르지 않고 멈춘다", async () => {
    const a = new Io(["Exit and stop tasks", "Stay"]);
    expect((await answerExitDialog(a, "p", 1)).kind).toBe("stuck");
    expect(a.keys).toEqual([]);
    const b = new Io(["Exit and stop tasks", "Move to background and exit", "Stay"], "Something else");
    expect((await answerExitDialog(b, "p", 1)).kind).toBe("stuck");
    expect(b.keys).toEqual([]);
  });
  it("커서가 안 움직이면 Enter 를 누르지 않고 멈춘다", async () => {
    const io = new Io();
    io.frozen = true;
    expect((await answerExitDialog(io, "p", 1)).kind).toBe("stuck");
    expect(io.keys).not.toContain("enter");
  });
});
