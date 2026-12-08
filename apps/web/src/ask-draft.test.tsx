// 질문 카드에 고르다 만 답·쓰다 만 의견 남기기(2026-11-19 사용자 「의견 넣는 텍스트가 다른 데 갔다 오면 다 없어져 있다」)
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AskQuestion } from "./api.ts";
import { askDraftKey, QuestionForm, readAskDraft, writeAskDraft } from "./approvals.tsx";
import { drafts } from "./drafts.ts";

const qs: AskQuestion[] = [
  { question: "합칠까요?", header: "합치기", multiSelect: false, options: [{ label: "네 (추천)", description: "" }, { label: "아니요", description: "" }] },
  { question: "무엇을?", header: "고르기", multiSelect: true, options: [{ label: "a", description: "" }, { label: "b", description: "" }] },
];

describe("질문 카드 답 남기기", () => {
  it("남긴 글을 그대로 꺼내고, 빈 답이면 지울 글(\"\")", () => {
    const d = { picks: [[], ["b"]], other: ["다른 생각\n둘째 줄", ""] };
    expect(readAskDraft(writeAskDraft(d), qs)).toEqual(d);
    expect(writeAskDraft({ picks: [[], []], other: ["  ", ""] })).toBe("");
  });

  it("질문 모양이 바뀌었거나 깨진 값이면 맞는 것만 — 없는 보기는 버린다", () => {
    expect(readAskDraft(JSON.stringify({ p: [["없는 보기", "아니요"]], o: ["글", 3] }), qs)).toEqual({ picks: [["아니요"], []], other: ["글", ""] });
    expect(readAskDraft("{깨짐", qs)).toEqual({ picks: [[], []], other: ["", ""] });
    expect(readAskDraft("", qs)).toEqual({ picks: [[], []], other: ["", ""] });
  });

  it("draftKey 가 있으면 다시 열 때 쓴 의견·고른 답이 그대로", () => {
    const key = askDraftKey("ap-test-1");
    drafts.set(key, writeAskDraft({ picks: [[], ["a"]], other: ["카드에 적던 의견", ""] }));
    const props = { questions: qs, busy: null, hint: null, onSubmit: () => {}, onSkip: () => {}, recommend: true };
    const html = renderToStaticMarkup(<QuestionForm {...props} draftKey={key} />);
    expect(html).toContain("카드에 적던 의견");
    expect(html).toMatch(/value="a" checked=""|checked=""[^>]*value="a"|<input[^>]*checked=""/);
    // draftKey 없으면(답해야 할 것 시트) 예전처럼 빈 채로
    expect(renderToStaticMarkup(<QuestionForm {...props} />)).not.toContain("카드에 적던 의견");
    drafts.set(key, "");
  });
});
