import { describe, expect, it } from "vitest";
import { plainLine, reportSummary, TITLE_MAX } from "./report-summary.ts";

describe("보고 제목·요점(모델 없이 본문에서)", () => {
  it("제목은 첫 줄(마크다운 기호 뺌), 요점은 다음 목록 앞 3줄", () => {
    const s = reportSummary("\n## soom-mind 질문 카드 형식을 **맞춤**\n\n- 앞 말을 잇는 질문을 `follow` 칸으로\n- 검사기와 첫 묶음 약 200줄\n- 셋째\n- 넷째\n\n뒤 문단");
    expect(s).toEqual({ title: "soom-mind 질문 카드 형식을 맞춤", points: ["앞 말을 잇는 질문을 follow 칸으로", "검사기와 첫 묶음 약 200줄", "셋째"], list: true });
  });

  it("목록이 없으면 첫 문단 하나(줄은 이어 붙임), 코드 블록은 요점으로 안 씀", () => {
    expect(reportSummary("끝났어요.\n밤사이 세션 3개가\n끝났습니다.\n\n- 뒤 목록")).toEqual({ title: "끝났어요.", points: ["밤사이 세션 3개가 끝났습니다."], list: false });
    expect(reportSummary("코드를 고쳤어요\n\n```ts\nconst a = 1;\n```")).toEqual({ title: "코드를 고쳤어요", points: [], list: false });
    expect(reportSummary("한 줄뿐")).toEqual({ title: "한 줄뿐", points: [], list: false });
    expect(reportSummary("  \n\n")).toEqual({ title: null, points: [], list: false });
  });

  it("「요약:」 뒤 목록은 목록으로", () => {
    expect(reportSummary("세션이 끝났어요\n요약:\n- 하나\n- 둘")).toEqual({ title: "세션이 끝났어요", points: ["하나", "둘"], list: true });
  });

  it("브리핑 줄(**라벨** 한 줄)은 「라벨 · 글」 — 첫 줄이 제목, 나머지가 요점", () => {
    expect(reportSummary("**일정** 14:00 테니스, 19:30 가족 저녁\n**할 일** 견적 메일 회신(오늘)\n**대화** 어제 들은 대화 6개\n**프로젝트** soom 3개 끝남\n**사용자 필요** 질문 1")).toEqual({
      title: "일정 · 14:00 테니스, 19:30 가족 저녁",
      points: ["할 일 · 견적 메일 회신(오늘)", "대화 · 어제 들은 대화 6개", "프로젝트 · soom 3개 끝남"],
      list: true,
    });
  });

  it("긴 첫 줄은 첫 문장까지, 문장 끝이 없으면 잘라 「…」", () => {
    const long = `${"가".repeat(30)} 끝났습니다. ${"나".repeat(90)}`;
    expect(reportSummary(long).title).toBe(`${"가".repeat(30)} 끝났습니다.`);
    const t = reportSummary("다".repeat(200)).title!;
    expect(t.length).toBe(TITLE_MAX);
    expect(t.endsWith("…")).toBe(true);
  });

  it("첫 줄이 목록 줄이면 기호를 떼고 제목으로", () => {
    expect(reportSummary("- 첫 일 끝남\n- 둘째 일").title).toBe("첫 일 끝남");
    expect(reportSummary("- 첫 일 끝남\n- 둘째 일").points).toEqual(["둘째 일"]);
  });

  it("한 줄 글: 링크는 글만, 인용 기호 뺌", () => {
    expect(plainLine("> [PR #3](https://x) 올림  ")).toBe("PR #3 올림");
  });
});
