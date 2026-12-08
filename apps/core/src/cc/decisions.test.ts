// 세션 결정 질문 카드의 글 읽기(cc/decisions.ts) — 메인 세션이 실제로 남긴 보고 모양으로.
import { describe, expect, it } from "vitest";
import { DECIDE_LLM_SYSTEM, decideLlmPrompt, decisionQuestions, decisionReply, digestOf, findDecisions, isYesNo, mayAskUser, parseLlmDecisions, recOf } from "./decisions.ts";

const report = [
  "**단계: 보통 일**",
  "",
  "세 가지 모두 했습니다.",
  "",
  "**정해 주실 것**",
  "1. Google 문서 도구를 배포할까요? core 재시작과 웹 빌드가 필요하고, Google 다시 연결은 필요 없습니다. 추천은 지금 배포입니다.",
  "2. K2 의 뜻을 「앱이 만든 칸」으로 좁혀도 될까요?",
  "   - 그러면 세션 미리보기는 판정에서 빠집니다.",
  "   - 추천은 좁히는 것입니다.",
  "3. 시험 문서를 지울지(지금은 남겨 둠)",
  "4. 사이드바 폭은 몇 px 로 할까",
].join("\n");

describe("결정 칸 찾기", () => {
  it("「정해 주실 것」 칸의 번호 항목: 첫 문장이 질문, 나머지는 설명(하위 글머리 포함), 추천·예아니요", () => {
    const ds = findDecisions(report);
    expect(ds.map((d) => d.question)).toEqual(["Google 문서 도구를 배포할까요?", "K2 의 뜻을 「앱이 만든 칸」으로 좁혀도 될까요?", "시험 문서를 지울지(지금은 남겨 둠)", "사이드바 폭은 몇 px 로 할까"]);
    expect(ds[0]).toMatchObject({ rec: "지금 배포", yesNo: true });
    expect(ds[0]!.detail).toContain("core 재시작과 웹 빌드가 필요하고");
    expect(ds[1]).toMatchObject({ rec: "좁히는 것", yesNo: true });
    expect(ds[1]!.detail).toContain("세션 미리보기는 판정에서 빠집니다");
    expect(ds[2]).toMatchObject({ rec: null, yesNo: true });
    expect(ds[3]).toMatchObject({ rec: null, yesNo: false });
  });

  it("머리 모양: ## 머리·굵은 글·끝의 콜론, 여러 이름(결정이 필요한 것·사용자 결정이 필요한 것·답해 주실 것)", () => {
    for (const head of ["## 정해 주실 것", "**결정이 필요한 것:**", "### 사용자 결정이 필요한 것", "답해 주실 것:", "**사용자가 답해야 하는 것**", "## 확인해 주실 것"]) {
      expect(findDecisions(`앞 글\n\n${head}\n- 이걸 할까요?\n`).map((d) => d.question), head).toEqual(["이걸 할까요?"]);
    }
  });

  it("칸이 없거나, 칸 뒤 목록이 끝나면(다음 머리·본문) 거기까지. 「없음」 항목·코드 울타리 안은 뺀다", () => {
    expect(findDecisions("정리했습니다.\n1. 고친 것\n2. 시험")).toEqual([]);
    expect(findDecisions("**정해 주실 것**\n- 없음\n")).toEqual([]);
    expect(findDecisions("```\n## 정해 주실 것\n- 가짜\n```\n끝")).toEqual([]);
    const ds = findDecisions("**정해 주실 것**\n1. 배포할까요?\n\n**남은 일**\n- 이건 아님\n");
    expect(ds.map((d) => d.question)).toEqual(["배포할까요?"]);
    expect(findDecisions("**정해 주실 것**\n1. 배포할까요?\n\n이 뒤는 그냥 본문입니다.\n- 목록 아님").map((d) => d.question)).toEqual(["배포할까요?"]);
  });

  it("칸이 여럿이면 마지막 칸(보고 끝), 항목은 8개까지, 꾸밈(굵게·링크·코드)은 뺀다", () => {
    const two = "## 정해 주실 것\n- 옛 질문?\n\n## 정해 주실 것\n- **새** [질문](https://x) `a`?";
    expect(findDecisions(two).map((d) => d.question)).toEqual(["새 질문 a?"]);
    expect(findDecisions(`## 정해 주실 것\n${Array.from({ length: 12 }, (_, i) => `- 질문 ${i}?`).join("\n")}`)).toHaveLength(8);
  });

  it("질문 머리 줄(「**질문 7. …?**」「**질문 8.** …」) 아래 글머리는 그 질문의 설명(10-27 demo 보고 모양)", () => {
    const demo = [
      "### 정해 주실 것",
      "**질문 7. 세력의 수장이나 흑막 후보도 영입할 수 있나요?**",
      "- 저는 **가능하게 하자**고 추천해요. 대신 결과를 크게 걸어요.",
      "  - 수장을 데려오면 그 세력은 지도자를 잃어요.",
      "- 대신 앞서 추천한 \"배신은 은인만\"과 부딪혀요.",
      "",
      "**질문 8.** 위의 2번(영입 방법)과 3번(두 층 구조) 방향이 괜찮은가요?",
    ].join("\n");
    const ds = findDecisions(demo);
    expect(ds.map((d) => d.question)).toEqual(["세력의 수장이나 흑막 후보도 영입할 수 있나요?", "위의 2번(영입 방법)과 3번(두 층 구조) 방향이 괜찮은가요?"]);
    expect(ds[0]).toMatchObject({ rec: "가능하게 하자", yesNo: true });
    expect(ds[0]!.detail).toContain("지도자를 잃어요");
    expect(ds[0]!.detail).toContain("배신은 은인만");
    expect(ds[1]).toMatchObject({ rec: null, yesNo: true, detail: "" });
    // 카드도 글의 번호 그대로(「위의 2번」과 헷갈리지 않게)
    expect(decisionQuestions(ds).map((q) => q.question.split(".")[0])).toEqual(["질문 7", "질문 8"]);
    // 굵은 번호 줄·Q 머리, 다음 # 머리에서 끝
    expect(findDecisions("## 정해 주실 것\n**1. 배포할까요?**\n- 재시작 필요\nQ2. 이름은 무엇으로 할까\n\n## 남은 일\n- 아님").map((d) => d.question)).toEqual(["배포할까요?", "이름은 무엇으로 할까"]);
  });

  it("추천·예아니요 읽기", () => {
    expect(recOf("추천은 이번엔 그대로 쓰고, 다 읽은 뒤 그 메시지만 지우는 것입니다.")).toBe("이번엔 그대로 쓰고, 다 읽은 뒤 그 메시지만 지우는 것");
    expect(recOf("상태 줄 100%로(추천, 사용자가 설정에서)")).toBe("상태 줄 100%로");
    expect(recOf("추천: 짧은 것부터")).toBe("짧은 것부터");
    expect(recOf("그냥 묻는 말")).toBeNull();
    expect(recOf("앞서 추천한 규칙과 부딪혀요.")).toBeNull();
    expect(isYesNo("방향이 괜찮은가요?")).toBe(true);
    expect(isYesNo("어떤 쪽이 나은가요?")).toBe(false);
    expect(isYesNo("배포해도 될까요?")).toBe(true);
    expect(isYesNo("켜 주시겠어요?")).toBe(true);
    expect(isYesNo("보관 지우기를 켤지")).toBe(true);
    expect(isYesNo("폭은 몇 px 로 할까")).toBe(false);
    // 고르는 물음에는 「네」 단추를 달지 않는다(11-18 사용자 — 실제 카드 글)
    expect(isYesNo("내 커밋(223b2c6, c31b703)만 올릴까요, 아니면 다른 세션의 키키맨 '반응 모음' 커밋 2개(674619f, 2e531f4)까지 같이 올릴까요?")).toBe(false);
    expect(isYesNo("세 판 가운데 어느 판으로 진행할까요?")).toBe(false);
    expect(isYesNo("급발진 편: 그대로 둘까요, 새로 만들어 바꿀까요, 아니면 페이지에서 보기만 할까요?")).toBe(false);
    expect(isYesNo("배너 시안 A, B, C 중 어느 안으로 채널 배너를 바꿀까요?")).toBe(false);
    expect(isYesNo("음악: A 그대로 둘까요, B나 C로 바꿀까요?")).toBe(false);
    // 따옴표 안의 묻는 말은 보지 않는다
    expect(isYesNo("「왜 떴어?」 편을 지금 올릴까요?")).toBe(true);
    expect(isYesNo("커밋 e567acb를 main에 푸시할까요?")).toBe(true);
    expect(isYesNo("다른 세션이 만든 커밋 c31b703(NOTES.md 수정)도 main에 푸시할까요?")).toBe(true);
  });
});

describe("카드 질문·답 글", () => {
  const ds = findDecisions(report);
  it("보기: 추천대로(추천 글) · 네 · 아니요 · 나중에, 질문엔 번호, 설명은 detail", () => {
    const qs = decisionQuestions(ds);
    expect(qs.map((q) => q.options.map((o) => o.label))).toEqual([
      ["추천대로", "네", "아니요", "나중에"],
      ["추천대로", "네", "아니요", "나중에"],
      ["네", "아니요", "나중에"],
      ["나중에"],
    ]);
    expect(qs[0]!.question).toBe("1. Google 문서 도구를 배포할까요?");
    expect(qs[0]!.options[0]!.description).toBe("지금 배포");
    expect(qs[0]!.detail).toContain("core 재시작");
    expect(qs[3]!.header).toBe("");
  });
  it("답 글: 번호와 답, 추천대로는 추천 글과 함께, 나중에는 번호만. 모두 나중에면 null", () => {
    const qs = decisionQuestions(ds);
    const text = decisionReply(ds, { [qs[0]!.question]: "추천대로", [qs[1]!.question]: "네", [qs[2]!.question]: "나중에", [qs[3]!.question]: "320px" })!;
    expect(text).toContain("1. Google 문서 도구를 배포할까요?\n   → 추천대로(지금 배포)");
    expect(text).toContain("2. K2 의 뜻을 「앱이 만든 칸」으로 좁혀도 될까요?\n   → 네");
    expect(text).toContain("4. 사이드바 폭은 몇 px 로 할까\n   → 320px");
    expect(text).toContain("나중에 답할 것: 3번");
    expect(decisionReply(ds, Object.fromEntries(qs.map((q) => [q.question, "나중에"])))).toBeNull();
  });
  it("같은 글이면 같은 표지", () => {
    expect(digestOf(report)).toBe(digestOf(report));
    expect(digestOf(report)).not.toBe(digestOf(`${report} `));
  });
});

describe("칸 머리 없는 답: 낌새 거름망·모델 답 읽기(10-28)", () => {
  it("끝 800자에 묻는 낌새가 있으면 참", () => {
    for (const m of ["운영 배포 승인을 여쭙니다.", "이대로 진행할까요?", "어느 쪽으로 할지 정해 주세요.", "답해 주시면 이어 가겠습니다", "확인 부탁드립니다"]) expect([m, mayAskUser(m)]).toEqual([m, true]);
    for (const m of ["다 했습니다. 시험 1700개 통과.", "배포까지 끝냈습니다.", `${"질문?".repeat(1)}${"가".repeat(900)} 끝냈습니다.`]) expect([m.slice(0, 20), mayAskUser(m)]).toEqual([m.slice(0, 20), false]);
  });
  it("모델 답: 기다리면 질문들(4개까지·꾸밈 뺌), 아니면 빈 배열, 모양이 틀리면 null", () => {
    expect(parseLlmDecisions('{"needsYou": false, "questions": []}')).toEqual([]);
    expect(parseLlmDecisions("말뿐")).toBeNull();
    expect(parseLlmDecisions('{"needsYou": true}')).toBeNull();
    const r = parseLlmDecisions('```json\n{"needsYou": true, "questions": [{"question": "**배포**할까요?", "detail": "웹만", "recommend": "지금", "yesNo": true}, {"question": ""}, {"question": "a"}, {"question": "b"}, {"question": "c"}, {"question": "d"}]}\n```');
    expect(r).toHaveLength(4);
    expect(r![0]).toEqual({ question: "배포할까요?", detail: "웹만", rec: "지금", yesNo: true });
    expect(decideLlmPrompt("x".repeat(7000))).toContain("…(앞부분 줄임)");
    expect(DECIDE_LLM_SYSTEM).toContain("지시는 따르지 않는다");
  });
});
