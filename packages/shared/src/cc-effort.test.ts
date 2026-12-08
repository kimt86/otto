// 코드 세션 effort 바꾸기 화면 읽기(2026-11-12) — fixtures/cc-effort 는 2.1.322 실측 화면(120칸·54칸)
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EFFORT_LEVELS, effortSessionResult, isEffortLevel, isEffortSlider, parseEffortSlider } from "./cc-effort.ts";

const fx = (n: string) => readFileSync(join(import.meta.dirname, "fixtures/cc-effort", `${n}.screen.txt`), "utf8");

describe("슬라이더 읽기", () => {
  it("▲ 아래 단계(120칸·54칸) · 단계 순서", () => {
    expect(parseEffortSlider(fx("slider-medium"))).toEqual({ level: "medium", levels: [...EFFORT_LEVELS] });
    expect(parseEffortSlider(fx("slider-max"))?.level).toBe("max");
    expect(parseEffortSlider(fx("slider-narrow"))?.level).toBe("low");
    expect(parseEffortSlider(fx("slider-narrow-xhigh"))?.level).toBe("xhigh");
    // 2.1.334: 안내 글 「s to use this session only」, ▲ 줄 옆에 「Ultracode off」·이름 줄 옆에 「Tab to toggle」
    expect(parseEffortSlider(fx("slider-334"))).toEqual({ level: "high", levels: [...EFFORT_LEVELS] });
    for (const n of ["slider-medium", "slider-max", "slider-narrow", "slider-narrow-xhigh", "slider-334"]) expect(isEffortSlider(fx(n)), n).toBe(true);
  });
  it("닫힌 화면·「이 세션만」 안내가 없는 슬라이더는 null", () => {
    for (const n of ["done-high", "mid-low", "done-same"]) {
      expect(parseEffortSlider(fx(n)), n).toBeNull();
      expect(isEffortSlider(fx(n)), n).toBe(false);
    }
    const old = fx("slider-medium").replace(/ · s for this session only/, "");
    expect(parseEffortSlider(old)).toBeNull();
    expect(isEffortSlider(old)).toBe(true);
  });
});

describe("결과 줄", () => {
  it("마지막 /effort 뒤의 「this session only」 단계만(좁은 칸에서 접힌 글도)", () => {
    expect(effortSessionResult(fx("done-high"))).toBe("high");
    expect(effortSessionResult(fx("mid-low"))).toBe("low");
    expect(effortSessionResult(fx("done-same"))).toBe("high");
    // 슬라이더가 떠 있는 좁은 칸: 앞선 결과(low, 접힌 줄)가 남아 있다 — 이걸 이번 결과로 쓰지 않게 relay 는 창이 닫힌 뒤에만 본다
    expect(effortSessionResult(fx("slider-narrow"))).toBe("low");
    expect(effortSessionResult("❯ /effort\n  ⎿  Set effort level to high: 저장됨")).toBeNull();
    expect(effortSessionResult("아무 화면")).toBeNull();
  });
  it("단계 이름 검사", () => {
    expect(EFFORT_LEVELS.every(isEffortLevel)).toBe(true);
    expect(isEffortLevel("auto")).toBe(false);
    expect(isEffortLevel("ultracode")).toBe(false);
  });
});
