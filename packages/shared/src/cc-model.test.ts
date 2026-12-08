// 코드 세션 모델 바꾸기 화면 읽기(2026-11-10) — fixtures/cc-model 은 2.1.321 실측 화면
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { familyLabels, familyOf, isModelPicker, newestLabels, modelLabel, parseModelPicker, parseMoreRow, parseSwitchConfirm, sessionOnlyResult } from "./cc-model.ts";

const fx = (n: string) => readFileSync(join(import.meta.dirname, "fixtures/cc-model", `${n}.screen.txt`), "utf8");

describe("모델 이름", () => {
  it("모델 ID → 화면 이름, 모르면 null", () => {
    expect(modelLabel("claude-opus-5-5")).toBe("Opus 5.5");
    expect(modelLabel("claude-sonnet-4-5-20250929")).toBe("Sonnet 4.5");
    expect(modelLabel("claude-fable-5-2")).toBe("Fable 5.2");
    expect(modelLabel("claude-opus-5")).toBe("Opus 5");
    expect(modelLabel("claude-haiku-5-5[1m]")).toBe("Haiku 5.5");
    expect(modelLabel("<synthetic>")).toBeNull();
    expect(modelLabel(null)).toBeNull();
    expect(familyOf("Sonnet 5.5")).toBe("sonnet");
    expect(familyOf("Default (recommended)")).toBeNull();
  });
});

describe("선택 창 읽기(실측 2.1.321)", () => {
  it("번호 줄 다섯: Default 는 종류 없음, ✔ 는 지금 모델, ❯ 는 커서", () => {
    const rows = parseModelPicker(fx("picker"))!;
    expect(rows.map((r) => [r.n, r.label, r.family, r.cursor, r.current])).toEqual([
      [1, "Default (recommended)", null, false, false],
      [2, "Opus 5.5", "opus", true, true],
      [3, "Fable 5.2", "fable", false, false],
      [4, "Sonnet 5.5", "sonnet", false, false],
      [5, "Haiku 5.5", "haiku", false, false],
    ]);
  });
  it("좁은 칸(54칸 실측): 접힌 안내 줄도 읽고, 보이는 두 줄만", () => {
    const rows = parseModelPicker(fx("picker-narrow"))!;
    expect(rows.map((r) => [r.n, r.label, r.family, r.cursor, r.current])).toEqual([
      [1, "Default (recommended)", null, false, false],
      [2, "Opus 5.5", "opus", true, true],
    ]);
  });
  it("목록이 넘치면 줄 앞 ↑ 표시(실측) — 커서가 More models 면 커서 줄 없음, 그래도 선택 창으로 안다", () => {
    const sc = "   Select model\n\n   ↑ 5.  Haiku 5.5 ✔            Fastest for quick\n   ❯ ▸   More models\n\n   Enter to expand · Esc to cancel";
    expect(parseModelPicker(sc)).toBeNull();
    expect(isModelPicker(sc)).toBe(true);
    const sc2 = "   Select model\n   ❯ ↓ 5.  Haiku 5.5 ✔            Fastest\n   Enter to set as default · s to use this session only · Esc to cancel";
    expect(parseModelPicker(sc2)).toEqual([{ n: 5, label: "Haiku 5.5", family: "haiku", cursor: true, current: true }]);
  });
  it("결과 줄이 좁은 칸에서 접혀도", () => {
    expect(sessionOnlyResult("❯ /model\n  ⎿  Set model to Sonnet 5.5 for this\n     session only\n")).toBe("Sonnet 5.5");
  });
  it("「s 로 이 세션만」 안내가 없으면 선택 창으로 보지 않는다(기본값을 바꿀 위험)", () => {
    expect(parseModelPicker(fx("picker").replace("s to use this session only · ", ""))).toBeNull();
    expect(parseModelPicker(fx("done"))).toBeNull();
  });
  it("1M 줄은 고르지 않는다", () => {
    const rows = parseModelPicker(fx("picker").replace("5.  Haiku 5.5   ", "5.  Opus 5.5 (1M)"))!;
    expect(rows[4]!.family).toBeNull();
  });
  it("확인 창: 커서가 Yes 줄", () => {
    expect(parseSwitchConfirm(fx("confirm"))).toEqual({ yesCursor: true });
    expect(parseSwitchConfirm(fx("confirm").replace("   ❯ 1. Yes", "     1. Yes").replace("     2. No", "   ❯ 2. No"))).toEqual({ yesCursor: false });
    expect(parseSwitchConfirm(fx("picker"))).toBeNull();
  });
  it("결과: 마지막 `/model` 뒤의 「for this session only」만 — 앞의 「saved as your default」 줄은 아님", () => {
    expect(sessionOnlyResult(fx("done"))).toBe("Sonnet 5.5");
    expect(sessionOnlyResult(fx("confirm"))).toBeNull();
    expect(sessionOnlyResult(fx("picker"))).toBeNull();
  });
});

describe("시트 버전 이름(11-10)", () => {
  it("선택 창 줄 → 종류별 이름(1M·Default 줄은 빼고)", () => {
    const rows = parseModelPicker(readFileSync(join(import.meta.dirname, "fixtures/cc-model/picker.screen.txt"), "utf8"))!;
    const l = familyLabels(rows);
    expect(Object.keys(l).length).toBeGreaterThan(0);
    for (const [f, v] of Object.entries(l)) expect(familyOf(v)).toBe(f);
  });
  it("모델 ID 들 → 종류마다 가장 높은 판", () => {
    expect(newestLabels(["claude-opus-5", "claude-opus-5-5", "claude-opus-4-8", "claude-haiku-4-5-20251001", "claude-haiku-5-5", "<synthetic>", "claude-sonnet-5-5"])).toEqual({ opus: "Opus 5.5", sonnet: "Sonnet 5.5", haiku: "Haiku 5.5" });
    expect(newestLabels([])).toEqual({});
  });
});

describe("「More models」 줄(11-12 실측 2.1.322)", () => {
  it("접힘(▸)·펼침(▾, 커서 ❯)·커서가 거기면 s 안내가 없어 loose 로만 읽힌다", () => {
    const collapsed = readFileSync(join(import.meta.dirname, "fixtures/cc-model/picker-collapsed.screen.txt"), "utf8");
    const expanded = readFileSync(join(import.meta.dirname, "fixtures/cc-model/picker-expanded.screen.txt"), "utf8");
    expect(parseMoreRow(collapsed)).toEqual({ cursor: false, expanded: false });
    expect(parseModelPicker(collapsed)!.map((r) => r.label)).toEqual(["Default (recommended)", "Opus 5.5", "Fable 5.2", "Sonnet 5.5", "Haiku 5.5"]);
    expect(parseMoreRow(expanded)).toEqual({ cursor: true, expanded: true });
    expect(parseModelPicker(expanded)).toBeNull();
    const rows = parseModelPicker(expanded, true)!;
    expect(rows.map((r) => [r.n, r.label, r.family])).toEqual([
      [1, "Default (recommended)", null],
      [2, "Opus 5.5", "opus"],
      [3, "Fable 5.2", "fable"],
      [4, "Sonnet 5.5", "sonnet"],
      [5, "Haiku 5.5", "haiku"],
      [6, "Fable 5.1", "fable"],
      [7, "Haiku 4.5", "haiku"],
      [8, "Sonnet 5", "sonnet"],
      [9, "Opus 5", "opus"],
      [10, "Fable 5", "fable"],
      [11, "Opus 4.8", "opus"],
    ]);
    expect(rows.some((r) => r.cursor)).toBe(false);
    expect(parseMoreRow("아무 화면")).toBeNull();
  });
});
