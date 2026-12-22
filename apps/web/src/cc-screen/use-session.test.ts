// 세션 화면의 카드는 왼쪽 단·탭 표시와 같은 목록에서 나온다(2026-12-22).
import { describe, expect, it } from "vitest";
import type { Approval } from "../api.ts";
import { askKindsOf } from "../asking-model.ts";
import { cardsOf } from "./use-session.ts";

const card = (id: string, sessionId: string, status = "pending") => ({ id, source: "cc", action: "claude_code.decide", status, payload: { host: "h", sessionId, questions: [{}] } }) as unknown as Approval;

describe("cardsOf", () => {
  const pending = [card("1", "a"), card("2", "b"), card("3", "a", "approved")];
  it("표시가 있는 세션에는 카드가 있고, 표시가 없는 세션에는 없다", () => {
    const kinds = askKindsOf(pending);
    for (const s of ["a", "b", "c"]) expect(cardsOf(pending, "h", s, new Set()).length > 0).toBe(kinds.has(`h/${s}`));
  });
  it("방금 답한 카드는 목록을 다시 읽기 전에도 빠진다", () => {
    expect(cardsOf(pending, "h", "a", new Set(["1"]))).toEqual([]);
  });
});
