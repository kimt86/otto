// 코드 세션 권한 모드 읽기(2026-11-10) — fixtures/cc-mode 는 2.1.321 실측 상태 줄
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { modeOfLine, modeOfScreen } from "./cc-mode.ts";

const fx = (n: string) => readFileSync(join(import.meta.dirname, "fixtures/cc-mode", `${n}.screen.txt`), "utf8");

describe("권한 모드 읽기", () => {
  it("실측 상태 줄 넷: auto·manual(default)·accept edits·plan", () => {
    expect(modeOfScreen(fx("auto"))).toBe("auto");
    expect(modeOfScreen(fx("manual"))).toBe("default");
    expect(modeOfScreen(fx("accept"))).toBe("acceptEdits");
    expect(modeOfScreen(fx("plan"))).toBe("plan");
  });
  it("문서의 나머지 둘·모르는 줄", () => {
    expect(modeOfLine("  ⏵⏵ bypass permissions on (shift+tab to cycle)")).toBe("bypassPermissions");
    expect(modeOfLine("  ⏵⏵ don't ask on")).toBe("dontAsk");
    expect(modeOfLine("  ? for shortcuts")).toBeNull();
  });
  it("입력 상자 아래에서만 찾는다 — 대화 글 속 같은 글엔 안 속는다", () => {
    const sc = `⏺ 상태 줄이 「⏸ manual mode on」 이면 수동입니다\n${"─".repeat(40)}\n❯ \n${"─".repeat(40)}\n  ⏵⏵ auto mode on (shift+tab to cycle)`;
    expect(modeOfScreen(sc)).toBe("auto");
    expect(modeOfScreen(`⏺ ⏸ manual mode on 이라고 씀\n${"─".repeat(40)}\n❯ \n${"─".repeat(40)}\n  ? for shortcuts`)).toBeNull();
  });
});
