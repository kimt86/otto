// 지킴이(O-120)가 뜬 실제 Claude Code 2.1.358 화면 — 폭 80·120·200 에서 지금 풀이기가 맞는 값을 내는지. 세션 하나(haiku)를 지킴이에서 돌리며 떴다.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { inputEmpty, isEffortSlider, isModelPicker, isTrustScreen, modeOfScreen, parseEffortSlider, parseLive, parseModelPicker, parseMoreRow, parsePendingReply, trustAcceptKeys, trustScreenPath } from "./index.ts";

const read = (name: string, w: number, ext: "txt" | "ansi") => readFileSync(path.join(import.meta.dirname, "fixtures/cc-keeper", `${name}-${w}.screen.${ext}`), "utf8");

describe.each([80, 120, 200])("지킴이 화면 폭 %i", (w) => {
  it("쉬는 중: 끝난 줄·제안·모드, 입력칸이 비었다(흐린 제안은 글이 아니다)", () => {
    const a = read("idle", w, "ansi");
    expect(parseLive(a)).toMatchObject({ busy: false, done: { verb: "Sautéed", durationSec: 2 }, suggestion: "cat made.txt", mode: "default" });
    expect(inputEmpty(a)).toBe(true);
    expect(modeOfScreen(read("idle", w, "txt"))).toBe("default");
  });
  it("작업 중", () => {
    const l = parseLive(read("working", w, "ansi"));
    expect(l).toMatchObject({ busy: true, verb: "Puzzling", tokens: "↓ 115", done: null });
    expect(l.elapsedSec).toBeGreaterThanOrEqual(10);
  });
  it("권한 창: 쉬는 것으로 읽지 않고, 도는 도구의 설명을 답 글로 읽지 않는다", () => {
    expect(parseLive(read("perm", w, "ansi"))).toMatchObject({ busy: false, done: null, suggestion: null });
    expect(inputEmpty(read("perm", w, "ansi"))).toBe(false);
    expect(parsePendingReply(read("perm", w, "txt"))).toBeNull();
  });
  it("모델·effort 고르기", () => {
    const t = read("picker", w, "txt");
    expect(isModelPicker(t)).toBe(true);
    expect(parseModelPicker(t)?.map((r) => r.label)).toEqual(["Default (recommended)", "Opus 5.6", "Fable 5.2", "Sonnet 5.6", "Haiku 5.5"]);
    expect(parseModelPicker(t)?.find((r) => r.cursor)?.label).toBe("Haiku 5.5");
    expect(parseMoreRow(t)).toEqual({ cursor: false, expanded: false });
    expect(isEffortSlider(read("effort", w, "txt"))).toBe(true);
    expect(parseEffortSlider(read("effort", w, "txt"))?.level).toBe("low");
  });
  it("신뢰 창: 2.1.358 은 「Trust this folder?」 아래에 폴더를 적는다", () => {
    const t = read("trust", w, "txt");
    expect(isTrustScreen(t)).toBe(true);
    expect(trustScreenPath(t)).toBe("/work/fixture-folder");
    expect(trustAcceptKeys(t)).toEqual(["down", "enter"]);
  });
});

it("창 바로 위가 도는 도구면 답 글이 아니다(⏺ 가 깜박여 없는 때도, 그 앞에 답 글이 있어도)", () => {
  const screen = (mark: string) => ["⏺ 먼저 파일을 봅니다.", "", `${mark} Creating a file`, "  ⎿  $ touch a", "", "─".repeat(40), " Bash command", "", " Do you want to proceed?", " ❯ 1. Yes"].join("\n");
  expect(parsePendingReply(screen("⏺"))).toBeNull();
  expect(parsePendingReply(screen(" "))).toBeNull();
});
