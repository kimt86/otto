import { describe, expect, it, vi } from "vitest";
import type { Fact } from "./api.ts";
import { FACT_DONE, groupByKind, recentFacts, runFactOp, whoLabel, type FactApi } from "./memory.ts";

const NOW = Date.parse("2026-10-20T03:00:00.000Z");
const fact = (id: number, kind: string, subject: string, daysAgo: number, o: Partial<Fact> = {}): Fact => ({
  id,
  kind,
  subject,
  text: `${subject} ${id}`,
  keywords: "",
  saidBy: "me",
  sourceType: null,
  sourceId: null,
  createdBy: "agent",
  createdAt: new Date(NOW - daysAgo * 86_400_000).toISOString(),
  validFrom: "",
  validTo: null,
  supersededBy: null,
  ...o,
});

describe("OTTO의 머리 — 기억 칸", () => {
  it("누가 기억했나", () => {
    expect(whoLabel({ createdBy: "agent" })).toBe("대화 중, OTTO");
    expect(whoLabel({ createdBy: "consolidation" })).toBe("쉴 때 정리");
    expect(whoLabel({ createdBy: "me" })).toBe("사용자");
  });

  it("새로 기억한 것: 최근 7일·열린 것만, 새것부터", () => {
    const fs = [fact(1, "person", "지훈", 1), fact(2, "plan", "나", 0.2), fact(3, "person", "엄마", 9), fact(4, "place", "부산", 2, { validTo: "x" })];
    expect(recentFacts(fs, NOW).map((f) => f.id)).toEqual([2, 1]);
    expect(recentFacts(fs, NOW, 30).map((f) => f.id)).toEqual([2, 1, 3]);
  });

  it("종류별 묶음: 정한 순서(사람 → 취향 → 계획 …), 모르는 종류는 뒤, 묶음 안은 대상 가나다 → 새것", () => {
    const g = groupByKind([fact(1, "plan", "나", 1), fact(2, "person", "지훈", 3), fact(3, "zzz", "?", 1), fact(4, "person", "엄마", 1), fact(5, "person", "엄마", 0)]);
    expect(g.map((x) => [x.label, x.facts.map((f) => f.id)])).toEqual([
      ["사람", [5, 4, 2]],
      ["계획·약속", [1]],
      ["zzz", [3]],
    ]);
  });
});

describe("사실 고치기·더는 아님·잊기(결과는 토스트 한마디 — 리디자인 S2c)", () => {
  const apiOf = (fail = false): FactApi & { [k: string]: ReturnType<typeof vi.fn> } => {
    const f = () => vi.fn(async () => (fail ? Promise.reject(new Error("서버 오류")) : { ok: true }));
    return { memoryEdit: f(), memoryClose: f(), memoryForget: f() };
  };
  const f = { id: 7, text: "치과는 금요일 오후가 편하다" };

  it("고치기: 앞뒤 공백을 떼고 그 사실 id 로 PATCH, 토스트는 「기억을 고쳤습니다」 + 새 글", async () => {
    const a = apiOf();
    const r = await runFactOp(a, f, { op: "edit", text: "  치과는 토요일 오전  ", subject: " 치과 " });
    expect(a.memoryEdit).toHaveBeenCalledWith(7, { text: "치과는 토요일 오전", subject: "치과" });
    expect(r).toEqual({ ok: true, title: FACT_DONE.edit, body: "치과는 토요일 오전" });
  });

  it("빈 글로는 고치지 않는다(API 를 안 부름)", async () => {
    const a = apiOf();
    const r = await runFactOp(a, f, { op: "edit", text: "   ", subject: "" });
    expect(r.ok).toBe(false);
    expect(a.memoryEdit).not.toHaveBeenCalled();
  });

  it("더는 아님·잊기: 그 API 만 부르고 토스트 본문은 사실 글(40자에서 줄임)", async () => {
    const a = apiOf();
    expect(await runFactOp(a, f, { op: "close" })).toEqual({ ok: true, title: "‘더는 아님’으로 옮겼습니다", body: f.text });
    expect(a.memoryClose).toHaveBeenCalledWith(7);
    const long = { id: 8, text: "가".repeat(50) };
    expect(await runFactOp(a, long, { op: "forget" })).toEqual({ ok: true, title: "잊었습니다", body: `${"가".repeat(40)}…` });
    expect(a.memoryForget).toHaveBeenCalledWith(8);
    expect(a.memoryEdit).not.toHaveBeenCalled();
  });

  it("실패하면 오류를 돌려준다(화면은 오류 토스트)", async () => {
    const r = await runFactOp(apiOf(true), f, { op: "forget" });
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.error instanceof Error && r.error.message).toBe("서버 오류");
  });
});
