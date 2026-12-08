import { afterEach, describe, expect, it, vi } from "vitest";
import { isLimitError, isLimitText, isModelFailureText, limitResetAt, ModelError, onModelLimit, resultError } from "./ask.ts";

afterEach(() => onModelLimit(null));

describe("모델 실패 가르기(11-05 — 한도는 success + is_error 로 온다)", () => {
  it("성공이면 null, is_error 면 글을 담은 ModelError", () => {
    expect(resultError({ subtype: "success", result: "ok" })).toBeNull();
    const e = resultError({ subtype: "success", is_error: true, result: "Failed to authenticate. API Error: 401" })!;
    expect(e).toBeInstanceOf(ModelError);
    expect(e.limit).toBe(false);
    expect(e.message).toContain("Failed to authenticate");
    expect(resultError({ subtype: "error_max_turns" })!.message).toContain("error_max_turns");
  });

  it("한도 글이면 limit 이고 등록한 곳에 글·열쇠를 알린다(한도 아닌 실패는 안 알림)", () => {
    const hook = vi.fn();
    onModelLimit(hook);
    const env = { CLAUDE_CODE_OAUTH_TOKEN: "tok-B" };
    const e = resultError({ subtype: "success", is_error: true, result: "You've hit your 5-hour limit · resets 6:30pm (Asia/Seoul)" }, env)!;
    expect(isLimitError(e)).toBe(true);
    expect(e.message).toMatch(/^모델 실패\(한도\)/);
    expect(hook).toHaveBeenCalledWith("You've hit your 5-hour limit · resets 6:30pm (Asia/Seoul)", "tok-B");
    resultError({ subtype: "success", is_error: true, result: "Failed to authenticate" }, env);
    expect(hook).toHaveBeenCalledTimes(1);
  });

  it("알림 쪽이 throw 해도 호출 실패는 그대로", () => {
    onModelLimit(() => {
      throw new Error("boom");
    });
    expect(resultError({ subtype: "success", is_error: true, result: "usage limit reached" })!.limit).toBe(true);
  });

  it("isModelFailureText — 저장할 글 자리에 온 실패 글만(한국어 요약 속 낱말은 아님)", () => {
    for (const t of ["You've hit your session limit · resets 6:30pm (Asia/Seoul)", "  Claude AI usage limit reached|1762264800 ", "API Error: 500 {\"type\":\"error\"}", "Failed to authenticate. API Error: 401", "Invalid API key · Please run /login"])
      expect(isModelFailureText(t), t).toBe(true);
    for (const t of ["", "rate limit 때문에 API 를 바꾸기로 함.", "G2 앱 시험 순서를 정함.", `The team discussed the usage limit of the new plan. ${"x".repeat(300)}`])
      expect(isModelFailureText(t), t).toBe(false);
  });

  it("isLimitText", () => {
    for (const t of ["You've hit your limit · resets 3pm", "You've hit your weekly limit", "Claude AI usage limit reached|1762264800", "rate_limit_error", "API Error: 429"]) expect(isLimitText(t), t).toBe(true);
    for (const t of ["Failed to authenticate", "답 모양", "overloaded"]) expect(isLimitText(t), t).toBe(false);
  });
});

describe("limitResetAt — 「resets 6:30pm」 서울 시각", () => {
  const at = (kst: string) => Date.parse(`${kst}+09:00`);
  it("오늘 그 시각, 지났으면 내일", () => {
    expect(limitResetAt("hit your limit · resets 6:30pm (Asia/Seoul)", at("2026-11-04T15:00:00"))).toBe(at("2026-11-04T18:30:00"));
    expect(limitResetAt("resets 6:30pm", at("2026-11-04T19:00:00"))).toBe(at("2026-11-05T18:30:00"));
    expect(limitResetAt("resets 12am", at("2026-11-04T19:00:00"))).toBe(at("2026-11-05T00:00:00"));
    expect(limitResetAt("resets at 9am", at("2026-11-04T08:00:00"))).toBe(at("2026-11-04T09:00:00"));
  });
  it("못 읽으면 지금 + 15분(또는 준 값)", () => {
    const now = at("2026-11-04T15:00:00");
    expect(limitResetAt("usage limit reached", now)).toBe(now + 15 * 60_000);
    expect(limitResetAt("resets 25pm", now, 1000)).toBe(now + 1000);
  });
});
