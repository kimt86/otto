import { describe, expect, it } from "vitest";
import { isQuestion } from "./ask.ts";

// core(command/parse.ts·records/line API)와 web(shell/route-line.ts)이 이 함수 하나를 같이 쓴다 — 같은 문장에 같은 답.
const ASKS = [
  "이번 주 러닝 몇 번 했어?",
  "오늘 몇 km 뛰었지?",
  "오늘 몇 km 뛰었지",
  "오늘 운동 했나",
  "어제 5km 뛰었나",
  "오늘 러닝 30분 했니",
  "점심값 12,000원 맞나요",
  "오늘 일정 뭐야",
  "어디서 뛰었어",
  "어제 점심 얼마였지.",
];
const NOT_ASKS = ["점심 김치찌개 12,000원", "5km 32분 뛰었어", "내일 3시 치과 예약 전화하기", "어머니 선물 50,000원", "점심 김치찌개 12,000원이야", "내일 3시 치과 넣어 줘", ""];

describe("isQuestion(J5-1 다듬기 — 물음 꼴 한 곳)", () => {
  it("물음표 없는 물음 말끝도 묻는 말", () => {
    for (const q of ASKS) expect(isQuestion(q), q).toBe(true);
  });
  it("쓰기 줄은 묻는 말이 아님", () => {
    for (const s of NOT_ASKS) expect(isQuestion(s), s).toBe(false);
  });
});
