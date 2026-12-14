// 계획 영어판(O-51 ②-2b): 한국어는 옮기기 전 글 그대로(바이트 같음), 영어는 글 묶음 en/plan.ts.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { setLanguage } from "@otto/shared/i18n";
import en from "@otto/shared/i18n/en/all-web";
import { addBundle } from "../i18n.ts";
import { capSentence, leftText, periodLine, shortWon } from "./altitude.ts";
import { countLine, obstacleLine as ivObstacleLine } from "./interview-view.tsx";
import { blockLabel, obstacleLine } from "./plan-model.ts";
import type { PlanOverview } from "./plan-api.ts";
import { resetLines, ResetSheetBody } from "./reset-view.tsx";
import { letterTo } from "./review-view.tsx";
import type { Review } from "./review-api.ts";

beforeAll(() => addBundle("en", en));
afterEach(() => setLanguage("ko"));

const text = (html: string) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, "");
const ov = { upcoming: { year: { period: { start: "2027-01-01", end: "2027-12-31" } } } } as unknown as PlanOverview;
const month = { level: "month", periodStart: "2026-12-01", periodEnd: "2026-12-31" } as Review;
const counts = { year: 3, month: 0, week: 1, direction: true, areas: 2, interviews: 1, todos: 0, tags: 0 };
const preview = { label: "2026 계획", counts, empty: false } as never;

describe("계획 — 한국어는 옮기기 전 글 그대로", () => {
  it("고유어 셈·받침·날짜", () => {
    expect(capSentence("이번 주", 6)).toBe("이번 주 목표가 여섯이에요. 하나 내려놓을까요?");
    expect(leftText("2026-12-17", "2026-12-13")).toBe("나흘 남음");
    expect(periodLine("month", { start: "2026-12-01", end: "2026-12-31" }, "2026-11-20")).toBe("12월 · 11일 뒤 시작");
    expect(blockLabel(ov, "nextYear")).toBe("2027년");
    expect(obstacleLine({ if: "비 오는 날", then: "" })).toBe("막힐 때 — 비 오는 날");
    expect(ivObstacleLine({ if: "장애물 없음", then: "" })).toBe("장애물 없음");
    expect(countLine({ total: 5, kept: 3, dropped: 1, blank: 1 })).toBe("5개 가운데 3개 확정 · 1개 뺌 · 빈칸 1개");
    expect(letterTo(month)).toBe("12월에게");
    expect(shortWon(92_000)).toBe("9.2만");
    expect(resetLines(counts)).toEqual(["올해 목표 3개 · 이번 주 목표 1개와 세는 법·장애물", "인생 방향 · 영역 2개", "마치지 않은 인터뷰 1개"]);
  });
  it("처음부터 다시 시트", () => {
    const html = text(renderToStaticMarkup(<ResetSheetBody preview={preview} busy={false} act={{ reset: async () => {}, closeReset: () => {} }} />));
    expect(html).toContain("지금 계획은 「2026 계획」으로 보관돼요. 계획 손질 › 지난 계획에서 언제든 되살릴 수 있어요.");
    expect(html).toContain("그만두기");
  });
});

describe("계획 — 영어", () => {
  it("셈·날짜·편지 머리", () => {
    setLanguage("en");
    expect(capSentence("This week", 6)).toBe("This week has 6 goals. Let one go?");
    expect(leftText("2026-12-17", "2026-12-13")).toBe("4 days left");
    expect(leftText("2026-12-14", "2026-12-13")).toBe("1 day left");
    expect(periodLine("month", { start: "2026-12-01", end: "2026-12-31" }, "2026-11-20")).toBe("Dec · starts in 11 days");
    expect(blockLabel(ov, "nextYear")).toBe("2027");
    expect(obstacleLine({ if: "rainy days", then: "indoor bike" })).toBe("If stuck — rainy days → indoor bike");
    expect(ivObstacleLine({ if: "장애물 없음", then: "" })).toBe("No obstacle");
    expect(countLine({ total: 5, kept: 3, dropped: 1, blank: 1 })).toBe("3 of 5 confirmed · 1 removed · 1 blank");
    expect(letterTo(month)).toBe("Dear December,");
    expect(shortWon(92_000)).toBe("92K");
    expect(resetLines(counts)).toEqual(["3 goals this year · 1 goal this week, with how they're measured and obstacles", "Life direction · 2 areas", "1 unfinished interview"]);
  });
  it("처음부터 다시 시트에 한글이 없다", () => {
    setLanguage("en");
    const html = text(renderToStaticMarkup(<ResetSheetBody preview={{ ...(preview as object), label: "Plan 2026" } as never} busy={false} act={{ reset: async () => {}, closeReset: () => {} }} />));
    expect(html).toContain("Your current plan will be archived as “Plan 2026”.");
    expect(html).not.toMatch(/[가-힣]/);
  });
});
