// 세션 상황: 그 답의 것인지(todo-model.ts situationOf — 쉬는 세션 줄 아래 「세션이 한 일」). 「여기까지」 띠·「다음 할 일」은 12-04 지움.
import { describe, expect, it } from "vitest";
import { ses } from "./test-fixtures.ts";
import { situationOf } from "./todo-model.ts";

const AT = "2026-10-21T01:00:00Z";
const sit = (o: Record<string, unknown> = {}) => ({ asked: "마이크 입력 넣어 달라고 함", did: "배포·정리 끝, 보고함", wait: null, next: "폰에서 마이크 눌러 보기", from: AT, at: AT, ...o });

describe("situationOf — 그 답의 상황만", () => {
  it("상황의 from 이 마지막 답 시각과 같을 때만, 일하는 중이면 null", () => {
    expect(situationOf(ses("a", "done", { lastMessageAt: AT, situation: sit() }))?.did).toBe("배포·정리 끝, 보고함");
    expect(situationOf(ses("a", "done", { lastMessageAt: "2026-10-21T01:01:00Z", situation: sit() }))).toBeNull();
    expect(situationOf(ses("a", "working", { lastMessageAt: AT, situation: sit() }))).toBeNull();
    expect(situationOf(ses("a", "done", { lastMessageAt: AT }))).toBeNull();
  });
});
