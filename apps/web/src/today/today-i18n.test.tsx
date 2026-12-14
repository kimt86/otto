// 오늘 자리 영어판(O-51 ②-2b): 한국어는 옮기기 전 글과 바이트가 같고, 주인 언어가 en 이면 영어.
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { setLanguage } from "@otto/shared/i18n";
import en from "@otto/shared/i18n/en/all-web";
import { candidateMeta } from "../candidates/candidate-box.tsx";
import { dateShort } from "../home.ts";
import { addBundle } from "../i18n.ts";
import { countsText } from "../insights.ts";
import { eveningLetter } from "./today.tsx";
import { mastheadOf, untilText } from "./today-model.ts";
import { repeatText } from "./todo-model.ts";

beforeAll(() => addBundle("en", en));
afterEach(() => setLanguage("ko"));

const NOW = Date.parse("2026-12-09T03:00:00Z"); // 서울 12월 9일 수요일

describe("한국어는 그대로", () => {
  it("날짜·셈·편지 글", () => {
    expect(mastheadOf("2026-12-09").eyebrow).toBe("2026 · 수요일 · 343번째 날");
    expect(mastheadOf("2026-12-09").label).toBe("12월 9일 수요일");
    expect(dateShort(NOW)).toBe("12월 9일 (수)");
    expect(untilText(80)).toBe("1시간 20분 뒤");
    expect(candidateMeta({ kind: "promise", dueDate: "2026-12-12", dueTime: "15:00", projectName: "가짜앱" })).toBe("약속, 12월 12일 15:00, 가짜앱");
    expect(repeatText({ kind: "weekly", days: ["MO", "WE"], monthDay: 1 })).toBe("매주 월·수");
    expect(countsText({ points: 3, decisions: 2, todos: 1, questions: 0, hints: 0 })).toBe("결정 2, 할 일 1");
    expect(eveningLetter({ reached: 2, notReached: 3, left: 7 })).toEqual(["오늘은 다섯 가지를 끝냈어요.", "그중 두 가지가 목표에 닿았어요.", "일곱 가지가 내일로 넘어가요."]);
  });
});

describe("주인 언어가 en 이면 영어", () => {
  it("같은 함수가 영어로", () => {
    setLanguage("en");
    expect(mastheadOf("2026-12-09").eyebrow).toBe("2026 · Wednesday · Day 343");
    expect(mastheadOf("2026-12-09").label).toBe("Wednesday, Dec 9");
    expect(untilText(80)).toBe("in 1h 20m");
    expect(candidateMeta({ kind: "promise", dueDate: "2026-12-12", dueTime: "15:00", projectName: "App" })).toBe("Promise, Dec 12 15:00, App");
    expect(repeatText({ kind: "weekly", days: ["MO", "WE"], monthDay: 1 })).toBe("Weekly on Mon·Wed");
    expect(countsText({ points: 3, decisions: 1, todos: 2, questions: 0, hints: 0 })).toBe("1 decision, 2 to-dos");
    expect(eveningLetter({ reached: 1, notReached: 0, left: 0 })).toEqual(["You finished 1 thing today, all moving a goal forward.", "Nothing left over — a clean close."]);
  });
});
