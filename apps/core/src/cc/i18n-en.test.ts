// 작업실(cc/) 영어판(O-51 ②-2b): 주인 언어가 en 이면 사람에게 보이는 글이 영어로, ko 면 지금 글 그대로(한 바이트도 같게).
import { afterEach, describe, expect, it } from "vitest";
import { setLanguage } from "../i18n.ts";
import { fallbackSituation, fallbackTimeline } from "./assist.ts";
import { decisionQuestions, decisionReply, type Decision } from "./decisions.ts";
import { demoCannot } from "./demo-relay.ts";
import { tooLargeMessage } from "./files.ts";
import { liveOldRelay, oldRelay } from "./hub.ts";
import { closeBlock, describeQuestions, trustTitle } from "./service.ts";

const ds: Decision[] = [
  { question: "배포할까요?", detail: "", rec: "오늘 배포", yesNo: true },
  { question: "이름을 바꿀까요?", detail: "", rec: null, yesNo: true },
];

afterEach(() => {
  setLanguage("ko");
});

describe("cc 영어판", () => {
  it("ko 는 지금 글 그대로", () => {
    expect(closeBlock({ state: "needs_attention" }, { pendingCards: 0 })).toBe("권한·질문 카드에 답을 기다리는 중이라 닫지 않았습니다. 먼저 답하세요.");
    expect(trustTitle()).toBe("이 폴더를 Claude Code 에서 신뢰할까요?");
    expect(oldRelay("mbp", "새로고침을 못 합니다")).toBe("mbp relay 가 옛 버전이라 새로고침을 못 합니다(relay 를 다시 시작해야 합니다)");
    const qs = decisionQuestions(ds);
    expect(qs[0]!.options.map((o) => o.label)).toEqual(["추천대로", "네", "아니요", "나중에"]);
    expect(decisionReply(ds, { [qs[0]!.question]: "추천대로", [qs[1]!.question]: "나중에" })).toBe(
      "「정해 주실 것」에 답합니다(OTTO 질문 카드).\n\n1. 배포할까요?\n   → 추천대로(오늘 배포)\n\n나중에 답할 것: 2번 — 그대로 두세요.\n\n답한 것은 반영해서 진행해 주세요.",
    );
  });

  it("en 이면 사람에게 보이는 글이 영어", () => {
    setLanguage("en");
    expect(closeBlock({ state: "working" }, { pendingCards: 0 })).toBe("Not closed: it's still working. Stop it first, then close it once it's idle.");
    expect(trustTitle()).toBe("Trust this folder in Claude Code?");
    expect(liveOldRelay()).toBe("Relay update needed");
    expect(tooLargeMessage()).toMatch(/^Files over 20MB/);
    expect(demoCannot()).toBe("Not available in the preview");
    expect(fallbackTimeline(null, "").title).toBe("Session reply");
    expect(fallbackSituation({ message: "" }).did).toBe("Left a reply");
    expect(describeQuestions([{ question: "Pick", header: "", multiSelect: true, options: [] }])).toBe("Pick (choose any)");
  });

  it("en 결정 카드: 영어 보기, 카드를 만든 언어가 달라도 답을 읽는다", () => {
    setLanguage("en");
    const qs = decisionQuestions(ds);
    expect(qs[0]!.options.map((o) => o.label)).toEqual(["As recommended", "Yes", "No", "Later"]);
    // ko 때 만든 카드의 보기(「나중에」「추천대로」)로 답해도 같은 뜻으로 읽는다
    const reply = decisionReply(ds, { [qs[0]!.question]: "추천대로", [qs[1]!.question]: "나중에" });
    expect(reply).toBe("Answering the items you left for me to decide (OTTO question card).\n\n1. 배포할까요?\n   → As recommended (오늘 배포)\n\nI'll answer later: 2 — leave these as they are.\n\nPlease go ahead with the answers above.");
    expect(decisionReply(ds, { [qs[0]!.question]: "Later", [qs[1]!.question]: "Later" })).toBeNull();
  });
});
