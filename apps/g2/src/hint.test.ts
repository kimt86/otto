import { getTextWidth } from "@evenrealities/pretext";
import { describe, expect, it } from "vitest";
import { HINT_MS, HintCard, hintBlock, hintContent, hintTopic, recapBlock, whenText, wrapText, type Hint } from "./hint.ts";

// 2026-10-22 은 목요일
const task: Hint = { id: 7, scene: "commitment", kind: "task", title: "시안 보내기", due: "2026-10-22", time: null };
const answer: Hint = { id: 9, scene: "curious", kind: "answer", title: "식물이 빛 에너지를 써서 물과 이산화탄소로 포도당 같은 양분을 만드는 일", due: null, time: null };
const schedule: Hint = { id: 11, scene: "schedule", kind: "busy", title: "월 10/26 15:00 · 디자인 회의", due: "2026-10-26", time: "15:00" };
/** 가운데 칸 글 폭(576 - 여백 4×2 - 여유 16), 6줄 */
const W = 552;
const L = 6;

describe("힌트 글(0.2.0): 주제 / 빈 줄 / 내용", () => {
  it("장면마다 주제: 약속·기한은 「할 일?」(일정이면 「일정?」), 궁금증 답, 일정 확인", () => {
    expect(hintTopic(task)).toBe("할 일?");
    expect(hintTopic({ ...task, kind: "event" })).toBe("일정?");
    expect(hintTopic(answer)).toBe("궁금증 답");
    expect(hintTopic(schedule)).toBe("일정 확인");
    expect(hintTopic({ ...task, scene: "새장면" })).toBe("힌트");
    // 0.2.7: core 가 보낸 머리글이 있으면 그것
    expect(hintTopic({ ...answer, scene: "recall", head: "지난 이야기" })).toBe("지난 이야기");
    expect(hintTopic({ ...answer, head: "궁금증 답" })).toBe("궁금증 답");
    expect(hintTopic({ ...task, head: "요점" })).toBe("요점");
  });

  it("내용: 약속·기한은 제목 · 날짜(할 일은 「까지」), 나머지는 제목 그대로", () => {
    expect(hintContent(task)).toBe("시안 보내기 · 목 10/22까지");
    expect(hintContent({ ...task, kind: "event", title: "디자인 미팅", due: "2026-10-27", time: "15:00" })).toBe("디자인 미팅 · 화 10/27 15:00");
    expect(hintContent({ ...task, due: null })).toBe("시안 보내기");
    expect(hintContent(schedule)).toBe("월 10/26 15:00 · 디자인 회의");
    expect(whenText(null, "09:30")).toBe("09:30");
  });

  it("칸(0.3.13): 머리글 없이 내용만(남은 줄까지 — 넘치면 끝 「…」), 줄마다 indent 로 들여 쓰고 글라스 글꼴 폭 안", () => {
    expect(hintBlock(task, W, L)).toEqual(["시안 보내기 · 목 10/22까지"]);
    const a = hintBlock(answer, W, L);
    expect(a.join(" ")).toBe(answer.title);
    const ind = "      ";
    const long = hintBlock({ ...answer, title: "가나다라 ".repeat(60) }, W, 4, undefined, ind);
    expect(long).toHaveLength(4);
    expect(long.every((l) => l.startsWith(ind))).toBe(true);
    expect(long.at(-1)!.endsWith("…")).toBe(true);
    for (const l of long) expect(getTextWidth(l)).toBeLessThanOrEqual(W);
  });

  it("지금 대화 요점(0.3.13): 머리글 없이 요점 하나에 한 줄(indent 들여쓰기), lines 개까지, 넘치면 「…」, 폭 안", () => {
    const ind = "      ";
    expect(recapBlock(["견적 320만 원 합의", "다음 회의 화 3시"], W, 4, undefined, ind)).toEqual([`${ind}견적 320만 원 합의`, `${ind}다음 회의 화 3시`]);
    const long = recapBlock(["가".repeat(80), "둘", "셋", "넷", "다섯"], W, 4, undefined, ind);
    expect(long).toHaveLength(4);
    expect(long[0]!.endsWith("…")).toBe(true);
    for (const l of long) expect(getTextWidth(l)).toBeLessThanOrEqual(W);
  });

  it("긴 글 나누기: 띄어쓰기에서 끊고, 띄어쓰기 없는 긴 글도 폭 안에서 자른다", () => {
    const long = wrapText("가".repeat(100), W, 2);
    expect(long).toHaveLength(2);
    expect(long[1]!.endsWith("…")).toBe(true);
    for (const l of long) expect(getTextWidth(l)).toBeLessThanOrEqual(W);
    expect(wrapText("짧은 글", W, 3)).toEqual(["짧은 글"]);
  });
});

describe("힌트 카드 — 띄우기·사라짐", () => {
  it("OTTO가 정한 시간(showMs)만큼, 없으면 기본 10초 보이고 사라진다", () => {
    const c = new HintCard();
    expect(c.lines(0, W, L)).toBeNull();
    c.show(task, 1000);
    expect(c.lines(1000, W, L)?.[0]).toBe("시안 보내기 · 목 10/22까지");
    expect(c.nextChange(1000)).toBe(1000 + HINT_MS);
    expect(HINT_MS).toBe(10_000);
    expect(c.lines(1000 + HINT_MS - 1, W, L)).not.toBeNull();
    expect(c.lines(1000 + HINT_MS, W, L)).toBeNull();
    c.show({ ...task, showMs: 20_000 }, 50_000);
    expect(c.nextChange(50_000)).toBe(70_000);
  });

  it("새 카드가 오면 앞 카드를 바꾼다", () => {
    const c = new HintCard();
    c.show(task, 0);
    c.show({ ...task, id: 8, title: "보고서 내기", showMs: 5000 }, 2000);
    expect(c.lines(2000, W, L)?.[0]).toContain("보고서 내기");
    expect(c.nextChange(2000)).toBe(7000);
  });
});
