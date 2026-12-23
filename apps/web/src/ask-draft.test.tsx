// 질문 카드에 고르다 만 답·쓰다 만 의견 남기기(2026-11-19 사용자 「의견 넣는 텍스트가 다른 데 갔다 오면 다 없어져 있다」)
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AskQuestion } from "./api.ts";
import { askDraftKey, optionsInline, QuestionForm, readAskDraft, shownOptions, writeAskDraft } from "./approvals.tsx";
import { countText } from "./shell/contents-column.tsx";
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

describe("보기 그리기(O-95)", () => {
  const o = (label: string, description = "") => ({ label, description });
  const q = (...options: { label: string; description: string }[]) => ({ question: "1. 끌까요?", header: "", multiSelect: false, options });
  const later = o("나중에", "이번엔 답하지 않고 그대로 둠");
  it("「추천대로(예)」와 「네」는 하나로 — 보내는 값은 추천 쪽, 까닭은 남는다", () => {
    expect(shownOptions(q(o("추천대로", "예"), o("네"), o("아니요"), later), true)).toEqual([
      { value: "추천대로", alias: "네", text: "네", desc: "", rec: true },
      { value: "아니요", text: "아니요", desc: "", rec: false },
    ]);
    expect(shownOptions(q(o("추천대로", "아니요, 다음 주에"), o("네"), o("아니요")), true).map((x) => [x.text, x.desc, x.rec])).toEqual([["네", "", false], ["아니요", "다음 주에", true]]);
    expect(shownOptions(q(o("As recommended", "Yes, tonight"), o("Yes"), o("No"), o("Later")), true).map((x) => x.text)).toEqual(["Yes", "No"]);
  });
  it("추천이 예·아니요가 아니면 합치지 않고, 결정 카드가 아니면 「나중에」도 남긴다", () => {
    expect(shownOptions(q(o("추천대로", "예약분만 취소"), o("네"), o("아니요")), true).map((x) => x.text)).toEqual(["추천대로", "네", "아니요"]);
    expect(shownOptions(q(o("네"), later)).map((x) => x.text)).toEqual(["네", "나중에"]);
  });
  it("짧은 보기는 한 줄에, 하나라도 길면 줄마다", () => {
    expect(optionsInline(shownOptions(q(o("네"), o("아니요"))))).toBe(true);
    expect(optionsInline(shownOptions(q(o("네"), o("새 형식", "직접 만든 그림과 자막만 씁니다. 첫 영상까지 이틀이 걸립니다."))))).toBe(false);
  });
  it("결정 카드는 하나만 답해도 보낼 수 있고 나머지는 나중으로, 다른 질문은 모두 답해야 한다", () => {
    const key = askDraftKey("ap-part");
    drafts.set(key, writeAskDraft({ picks: [["네"], []], other: ["", ""] }));
    const two = [q(o("네"), o("아니요"), later), { ...q(o("네"), o("아니요"), later), question: "2. 지울까요?" }];
    const html = (decide: boolean) => renderToStaticMarkup(<QuestionForm questions={two} busy={null} hint={null} onSubmit={() => {}} onSkip={() => {}} draftKey={key} decide={decide} />);
    expect(html(true)).toContain("답하지 않은 질문은 나중으로 남겨요.");
    expect(html(true)).not.toMatch(/type="submit"[^>]*disabled/);
    expect(html(false)).toMatch(/<button[^>]*disabled=""/);
    drafts.set(key, "");
  });
  it("수는 두 자리까지, 그 위는 99+", () => {
    expect([2, 99, 100, 1037].map(countText)).toEqual(["2", "99", "99+", "99+"]);
  });
});
