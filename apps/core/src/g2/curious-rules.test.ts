import { describe, expect, it } from "vitest";
import { curiousRule } from "./curious-rules.ts";

describe("궁금증 답 — 1차 규칙", () => {
  it("실녹음(10-19·10-20 자막)에서 뽑은 혼잣말 궁금증 말투는 걸린다", () => {
    for (const t of [
      "T-u-m 이 무슨 뜻이지?",
      "한 번씩 왜 이렇게 뜨지?",
      "이게 왜 굳이 샐러드에 들어있지? 약간 이런 느낌 있잖아.",
      "어, 근데 어떻게 된 거지.",
      "무슨 책이길래 그렇게 자기가 써서 내놓은 거지.",
      "영상... 나는 너무 궁금하다, 누가 만들었을까. 업체에 맡긴 것 같긴 한데.",
      "아니, 컵이 어떤 건지 모르겠어.",
      "그거 맞는데, 그게 뭔지 모르겠어. Get your drink.",
      "이번에 몇이지? 4.4.",
      "드링크가 뭐야?",
      "What does MLB stand for? Stand for?",
    ])
      expect(curiousRule(t), t).not.toBeNull();
  });

  it("요구한 꼴(이건 뭔지·뭐였지·왜 그런지·~가 뭔데·~가 뭐더라)과 영어 혼잣말", () => {
    const cases: [string, string[]][] = [
      ["이건 뭔지 모르겠네", ["unsure"]],
      ["그 영화 이름이 뭐였지?", ["recall", "term", "wonder"]],
      ["아 그 사람 누구였더라", ["recall"]],
      ["왜 그런지 모르겠다", ["unsure"]],
      ["왜 그럴까", ["wonder"]],
      ["MCP가 뭔데", ["term"]],
      ["광합성이 뭐더라", ["recall", "term"]],
      ["거기가 어디였더라.", ["recall"]],
      ["I wonder why the sky is blue", ["en"]],
      ["what was that word again", ["en"]],
    ];
    for (const [t, rules] of cases) expect(curiousRule(t)?.rules, t).toEqual(rules);
  });

  it("회의 속 낯선 약어 「~가 뭔지도 모르고」도 걸린다(11-04 힌트 쓸모 조사 후보 7)", () => {
    for (const t of ["저는 TARA가 뭔지도 모르고 들어왔어요", "RCMX가 뭔지 모르겠어"]) expect(curiousRule(t), t).not.toBeNull();
  });

  it("걸린 문장의 자리를 준다(받아쓴 한 덩어리에 문장이 여럿이어도)", () => {
    const t = "아 진짜. 그 광합성이 뭐더라? 몰라.";
    const hit = curiousRule(t)!;
    expect(t.slice(hit.at)).toMatch(/^그 광합성이 뭐더라\?/);
  });

  it("옆 사람에게 묻는 낱말·사실 물음도 걸린다(v2, 2026-10-24 — K-메모 §4.5 실녹음)", () => {
    const cases: [string, string[]][] = [
      ["UPS가 뭔데?", ["term"]],
      ["온더버더가 뭐예요?", ["term"]],
      ["가정용 UPS 대여해주는 업체도 있어?", ["fact"]],
      // v1 에선 남에게 묻는 존댓말이라 뺐다 — 낱말 뜻이라 이제 받는다(누구에게 묻는지는 2차가 본다)
      ["Them이 뭐예요?", ["term"]],
      ["MCP라는 게 무슨 뜻이에요?", ["term"]],
      ["그런 거 고쳐 주는 곳도 있나요?", ["fact"]],
    ];
    for (const [t, rules] of cases) expect(curiousRule(t)?.rules, t).toEqual(rules);
  });

  it("상대 사정을 묻는 말은 낱말 꼴이어도 안 걸린다(이름·직업·밥 먹었어?)", () => {
    for (const t of ["이름이 뭐예요?", "근데 직업이 뭐야?", "문제가 뭔데?", "밥 먹었어?", "언제 와?", "시간 있어?", "어떻게 생각해?"]) expect(curiousRule(t), t).toBeNull();
    // 꾸밈말이 있으면 떠올리기(그 영화 이름)
    expect(curiousRule("그 영화 이름이 뭐였지?")).not.toBeNull();
  });

  it("남에게 하는 질문(존댓말·이름 부르기·너·반말로 상대에게 묻기)은 안 걸린다 — 실녹음 말투", () => {
    for (const t of [
      "그게 뭐예요?",
      "스타 르네이 핵심 누구입니까?",
      "누가 마지막에 딸꾹질을 했나요?",
      "1순위는 어디로 해볼까요?",
      "Having form with가 무슨 뜻일까, 유준아.",
      "유준아, having form with가 무슨 뜻일까.",
      "니는 뭐 이번 주에 시간이 되나?",
      "너는 뭐 특이사항 없어?",
      "어제는 뭐 했어?",
      "Lee가 Kipper한테 뭘 마시라고 제안했어?",
      "왜, 뭐 일 생겼나?",
      "선배, 그거 뭐였죠?",
      "너 그게 뭔지 알아?",
    ])
      expect(curiousRule(t), t).toBeNull();
  });

  it("제안·의논·할 일 고민은 안 걸린다(오늘 뭐 먹을까?)", () => {
    for (const t of ["오늘 뭐 먹을까?", "오늘 뭐 먹지?", "아, 밥 먹어야죠. 오늘 뭐 먹지?", "그럼 언제 할까?", "뭐 하지?", "주말에 어디 갈까", "이거 어떻게 해야 되지?"])
      expect(curiousRule(t), t).toBeNull();
  });

  it("잡담·군말 '뭐'·평서 '~지'·되묻기는 안 걸린다 — 실녹음 말투", () => {
    for (const t of [
      "오늘 날씨 진짜 좋다",
      "뭐, 고의는 없었으니까 뭐.",
      "그냥 그게 무서우면 그냥 뭐 밖에 안 나가는 거지.",
      "이슈랑 뭐, 거기 첨부나 몇 개 그런 거겠지.",
      "어, 뭐, 그러니까 나는 뭐 그것도 좋다고 본다. 그러니까 네가 이제 판단을 잘해야지. 왜냐면 나는 어차피 회사 가니까, 어,",
      "어떤 장점이나 또는 한계점이 있을지 요기에 대해서.",
      "두 개를 잘한다는 뜻은 뭐냐면, 어, 이건 문제가 되지 않을까.",
      "그 신박한 모델은 뭐냐면",
      "오, 왜 잘 됐지 하면서.",
      "진짜?",
      "뭐라고?",
      "아, 그래요?",
      "괜찮은 것 같지?",
      "이거 히스 맞지?",
    ])
      expect(curiousRule(t), t).toBeNull();
  });

  it("눈앞 물건만 가리키는 물음(보여야 아는 것)은 안 걸린다", () => {
    for (const t of ["이게 뭐야?", "뭐지, 이거?", "자, 이거는 뭐야?", "저건 뭐야?", "이건 뭐야? 목에 있는 거."]) expect(curiousRule(t), t).toBeNull();
  });

  it("실시간 정보(시각·날씨·시세·뉴스·경기 결과)는 안 걸린다", () => {
    for (const t of ["지금 몇 시지?", "내일 날씨 어떻게 되더라", "어제 미국 시장 상황 어떻지?", "오늘 환율 얼마였지?", "비트코인 지금 얼마지?", "어제 경기 누가 이겼지?", "what time is it again"])
      expect(curiousRule(t), t).toBeNull();
  });
});
