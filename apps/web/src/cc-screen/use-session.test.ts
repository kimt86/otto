// 세션 화면의 카드는 왼쪽 단·탭 표시와 같은 목록에서 나온다(2026-12-22).
import { describe, expect, it } from "vitest";
import type { Approval } from "../api.ts";
import { askKindsOf } from "../asking-model.ts";
import { cardsOf, keepPage, KEPT_SESSIONS, keptPage } from "./use-session.ts";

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

describe("받아 둔 기록 기억하기(O-101)", () => {
  const page = (end: number) => ({ items: [], start: 0, end });
  it("나갔다 와도 그대로고, 여덟 개를 넘으면 가장 오래전에 본 것부터 잊는다", () => {
    for (let i = 0; i < KEPT_SESSIONS; i++) keepPage(`h/${i}`, page(i));
    keepPage("h/0", page(100)); // 다시 본 세션은 맨 뒤로
    keepPage("h/new", page(1));
    expect([keptPage("h/0")?.end, keptPage("h/1"), keptPage("h/2")?.end, keptPage("h/new")?.end]).toEqual([100, null, 2, 1]);
  });
});
