// 기록 영어판(O-51 ②-2b) — 한국어 글은 바이트 그대로, en 이면 영어(한글 없음).
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { setLanguage } from "@otto/shared/i18n";
import en from "@otto/shared/i18n/en/all-web";
import { addBundle } from "../i18n.ts";
import { leadSentence, todaySlots } from "./book/book-data.ts";
import { dayHeadText, monthWord } from "./book/dates.ts";
import { compareText, emptySentence } from "./book/lens-head.tsx";
import { SlotLines } from "./book/slot-lines.tsx";
import { monthLabel, SOURCE_LABEL, timeLabel } from "./calendar/calendar-model.ts";
import { outsideNote } from "./calendar/calendar-data.ts";
import { fullDay } from "./model.ts";
import { dayLabel, longDayLabel } from "./writing/lens-kit.ts";
import { HEALTH_STEPS } from "../health-ingest-api.ts";

beforeAll(() => addBundle("en", en));
afterEach(() => setLanguage("ko"));

const HANGUL = /[가-힣]/;
const slots = () => todaySlots([], [{ app: "diary" }], 20);

describe("기록 글 — 한국어는 그대로", () => {
  it("ko 글 바이트 고정", () => {
    expect(dayHeadText("2026-12-08")).toBe("12월 8일 화");
    expect(dayLabel("2026-12-08")).toBe("12월 8일 화");
    expect(longDayLabel("2026-12-08")).toBe("12월 8일 화요일");
    expect(fullDay("2026-11-09")).toBe("2026년 11월 9일 월요일");
    expect(monthLabel("2026-12")).toBe("2026년 12월");
    expect(monthWord("2025-12", "2026")).toBe("2025 · 12월");
    expect(SOURCE_LABEL.custom).toBe("만든 앱");
    expect(timeLabel({ key: "a", source: "event", title: "x", start: "2026-12-08", end: "2026-12-08" })).toBe("종일");
    expect(leadSentence(slots(), 0)).toBe("아침, 점심, 저녁과 일기가 아직이에요.");
    expect(leadSentence([], 3)).toBe("오늘 장이 잘 채워지고 있어요.");
    expect(compareText(180_000, 100_000, "won")).toBe("지난달 이맘때보다 8만 많음");
    expect(emptySentence("돈", null, null)).toBe("돈 줄이 아직 없어요.");
    expect(emptySentence("돈", "2025-10-26", { from: "2026-11-01", to: "2026-12-14" })).toBe("요즘 6주에는 돈 줄이 없어요 · 마지막 2025년 10월 26일");
    expect(outsideNote({ state: "error", message: "x" })).toBe("Google 일정을 못 읽어 기록만 보여요 — x");
    expect(HEALTH_STEPS[2]).toBe("「URL 내용 가져오기」: POST, 머리 Authorization: Bearer <토큰>, 몸 JSON {source, workouts}.");
    expect(renderToStaticMarkup(<SlotLines slots={slots()} onFill={() => {}} />)).toContain("아직 없는 것");
  });
});

describe("기록 글 — 영어", () => {
  it("en 이면 영어, 한글 없음", () => {
    setLanguage("en");
    expect(dayHeadText("2026-12-08")).toBe("Tue, Dec 8");
    expect(longDayLabel("2026-12-08")).toBe("Tuesday, December 8");
    expect(fullDay("2026-11-09")).toBe("Monday, November 9, 2026");
    expect(monthLabel("2026-12")).toBe("December 2026");
    expect(leadSentence(slots(), 0)).toBe("Still to log: Breakfast, Lunch, Dinner and Diary.");
    expect(compareText(180_000, 100_000, "won")).toBe("₩80,000 more than this time last month");
    expect(HEALTH_STEPS.length).toBe(4);
    const all = [
      ...HEALTH_STEPS,
      SOURCE_LABEL.custom,
      emptySentence("Money", "2025-10-26", { from: "2026-11-01", to: "2026-12-14" }),
      outsideNote({ state: "off" }) ?? "",
      renderToStaticMarkup(<SlotLines slots={slots()} onFill={() => {}} />),
    ];
    for (const s of all) expect(HANGUL.test(s), s).toBe(false);
  });
});
