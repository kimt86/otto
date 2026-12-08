import { describe, expect, it } from "vitest";
import { byDay, countsText, dayLabel, dueShort, insightsNote, rangeDates, todoAction } from "./insights.ts";

const NOW = Date.parse("2026-10-20T06:00:00.000Z"); // 15:00 KST 화요일

describe("대화 정리 기간", () => {
  it("칩 → 한국 날짜 범위(둘 다 포함)", () => {
    expect(rangeDates("today", NOW)).toEqual({ from: "2026-10-20", to: "2026-10-20" });
    expect(rangeDates("yesterday", NOW)).toEqual({ from: "2026-10-19", to: "2026-10-19" });
    expect(rangeDates("7d", NOW)).toEqual({ from: "2026-10-14", to: "2026-10-20" });
    expect(rangeDates("30d", NOW)).toEqual({ from: "2026-09-21", to: "2026-10-20" });
    expect(rangeDates("day", NOW, "2026-10-03")).toEqual({ from: "2026-10-03", to: "2026-10-03" });
    expect(rangeDates("day", NOW, "")).toEqual({ from: "2026-10-20", to: "2026-10-20" });
    // 한국 자정 직후(UTC 로는 전날)
    expect(rangeDates("today", Date.parse("2026-10-20T15:30:00.000Z")).from).toBe("2026-10-21");
  });

  it("날짜 머리: 시작한 한국 날짜로 묶고 오늘·어제 표시", () => {
    const t = (iso: string) => ({ startedAt: iso });
    const g = byDay([t("2026-10-20T05:00:00.000Z"), t("2026-10-19T16:00:00.000Z"), t("2026-10-19T10:00:00.000Z"), t("2026-10-17T01:00:00.000Z")]);
    expect(g.map((x) => [x.day, x.talks.length])).toEqual([
      ["2026-10-20", 2],
      ["2026-10-19", 1],
      ["2026-10-17", 1],
    ]);
    expect(dayLabel("2026-10-20", NOW)).toBe("오늘, 10월 20일 화요일");
    expect(dayLabel("2026-10-19", NOW)).toBe("어제, 10월 19일 월요일");
    expect(dayLabel("2026-10-17", NOW)).toBe("10월 17일 토요일");
    expect(dueShort("2026-10-22")).toBe("10/22(목)");
  });
});

describe("대화 정리 카드·할 일 줄", () => {
  it("항목 수 글은 있는 것만", () => {
    expect(countsText({ points: 3, decisions: 2, todos: 1, questions: 0, hints: 2 })).toBe("결정 2, 할 일 1, 힌트 2");
    expect(countsText({ points: 3, decisions: 0, todos: 0, questions: 0, hints: 0 })).toBe("");
    expect(countsText(null)).toBe("");
  });

  it("할 일 올리기: 내 것·모름만, 기다림·실행 중·추가됨이면 버튼 없음, 거절·만료·실패면 다시", () => {
    const a = (status: string, execStatus: string | null = null) => ({ id: "x", status, execStatus }) as never;
    expect(todoAction({ who: "other", approval: null }).can).toBe(false);
    expect(todoAction({ who: "unknown", approval: null }).can).toBe(true);
    expect(todoAction({ who: "me", approval: a("pending") })).toEqual({ can: false, label: "승인 기다림, 한눈에 맨 위", tone: "wait" });
    expect(todoAction({ who: "me", approval: a("approved", "running") }).label).toBe("추가하는 중");
    expect(todoAction({ who: "me", approval: a("approved", "succeeded") })).toMatchObject({ can: false, tone: "done" });
    expect(todoAction({ who: "me", approval: a("approved", "failed") })).toMatchObject({ can: true, tone: "bad" });
    expect(todoAction({ who: "me", approval: a("denied") })).toMatchObject({ can: true, label: "거절함" });
    expect(todoAction({ who: "me", approval: a("expired") })).toMatchObject({ can: true, label: "만료됨" });
  });
});

describe("상세의 항목 정리 상태 글(작업 #23)", () => {
  const base = { state: "done" as const, retryAt: null, canRetry: false, insights: null };
  const empty = { points: [], decisions: [], todos: [], questions: [], truncated: false };
  it("'정리 중'은 서버가 줄에 세웠을 때(pending)만, 다시 정리 버튼 없음", () => {
    expect(insightsNote({ ...base, insightsState: "pending" })).toEqual({ text: "AI 가 항목을 정리하는 중… (잠시 뒤 채워집니다)", retry: false });
    // 끝나지 않은 묶음·짧은 묶음은 요약 자리 글로
    expect(insightsNote({ ...base, state: "settling", insightsState: "none" })).toBeNull();
    expect(insightsNote({ ...base, insightsState: "short" })).toBeNull();
  });

  it("실패해 기다림·두 번 실패·정리할 것 없음은 다른 글 + 다시 정리", () => {
    expect(insightsNote({ ...base, insightsState: "retry", retryAt: "2026-10-20T06:30:00.000Z", canRetry: true })).toEqual({
      text: "항목 정리에 실패했습니다 — 15:30쯤 저절로 다시 해 봅니다.",
      retry: true,
    });
    expect(insightsNote({ ...base, insightsState: "failed", canRetry: true })).toEqual({ text: "항목 정리에 두 번 실패했습니다 — 원문을 보거나 다시 정리해 보세요.", retry: true });
    expect(insightsNote({ ...base, insightsState: "failed" })).toEqual({ text: "항목을 정리하지 못했습니다(AI 연결 없음) — 원문을 보세요.", retry: false });
    expect(insightsNote({ ...base, insightsState: "ready", insights: empty, canRetry: true })).toEqual({ text: "결정·할 일·질문으로 정리할 것이 없는 대화입니다.", retry: true });
    expect(insightsNote({ ...base, insightsState: "ready", insights: { ...empty, points: [{ text: "x", refs: [] }] } })).toBeNull();
  });
});
