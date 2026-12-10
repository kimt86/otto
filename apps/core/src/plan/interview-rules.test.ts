// 계획 인터뷰 규칙 시험(O-26): 말 종류 가드 · 칸 검사 · 한 메시지 규칙 · 대본. 시험 자료는 지어낸 것.
import { describe, expect, it } from "vitest";
import {
  AREA_CHOICES,
  checkReply,
  exceedsUser,
  isDoneText,
  isNoneText,
  isYesText,
  josa,
  localKind,
  parseAreaNames,
  scriptHypotheses,
  scriptTurn,
  sentenceCount,
  splitGoalLines,
  splitIfThen,
  validateDirection,
  validateGoal,
  validateObstaclePart,
  validateVision,
  type ScriptContext,
  type SlotInfo,
  type TurnMode,
} from "./interview-rules.ts";

/** 실제 실패 두 문장(2026-12-10 사용자 인터뷰 — 방향·목표로 저장·확정됐던 말). 사람 정보가 없는 말이라 그대로 둔다 */
const FAIL_DIRECTION = "글쎄, 잘 모르게";
const FAIL_GOAL = "이건 나한테 하는 말이 아닌것 같은데... 버근가?";

describe("말 종류 가드", () => {
  it("실패 두 문장은 답이 아니다(모르겠어요 · 질문/메타)", () => {
    expect(localKind(FAIL_DIRECTION)).toBe("dont_know");
    expect(localKind(FAIL_GOAL)).toBe("question_or_meta");
  });

  it("모르겠어요·메타·나중에 여러 꼴, 긴 진짜 답은 건드리지 않는다", () => {
    for (const t of ["모르겠어요", "글쎄요…", "잘 모르겠네", "생각 안 해 봤어", "딱히 없는데", "아직 없어요"]) expect(localKind(t), t).toBe("dont_know");
    for (const t of ["무슨 뜻이에요?", "이거 버그야?", "질문이 이상한데", "뭘 묻는 거예요?", "모르겠는데 이거 오류야?"]) expect(localKind(t), t).toBe("question_or_meta");
    for (const t of ["나중에", "넘어가요", "패스"]) expect(localKind(t), t).toBe("skip");
    for (const t of [
      "딱히 큰 건 없고 아이들과 저녁을 자주 먹는 아빠였으면 좋겠어요, 주말엔 같이 자전거 타고",
      "몸이 가볍고 아침에 개운하게 일어나는 사람",
      "건강, 가족, 돈",
    ])
      expect(localKind(t), t).toBeNull();
    expect(isDoneText("이 정도면 돼요")).toBe(true);
    expect(isDoneText("없어요")).toBe(true);
  });
});

describe("칸 검사", () => {
  it("방향: 실패 문장·숫자·세 문장·영역 이름만은 거절, 지향 있는 한두 문장은 받음", () => {
    expect(validateDirection(FAIL_DIRECTION).ok).toBe(false);
    expect(validateDirection(FAIL_GOAL).ok).toBe(false);
    expect(validateDirection("5년 안에 10kg 빼는 삶").ok).toBe(false);
    expect(validateDirection("건강 가족", ["건강", "가족"]).ok).toBe(false);
    expect(validateDirection("하나. 둘. 셋.").ok).toBe(false);
    expect(validateDirection("가족 곁에서 내가 고른 일로 여유 있게 산다.")).toEqual({ ok: true, value: "가족 곁에서 내가 고른 일로 여유 있게 산다." });
  });

  it("모습: 사용자 숫자는 남겨도 되지만 답이 아닌 말은 거절", () => {
    expect(validateVision("몇 년 안에 체중을 8kg 줄이고 가볍게 뛰는 몸").ok).toBe(true);
    expect(validateVision(FAIL_DIRECTION).ok).toBe(false);
    expect(validateVision("무슨 뜻이에요?").ok).toBe(false);
  });

  it("올해 목표: 그 해 안만, 메타 문장·여러 해·영역 이름은 거절", () => {
    expect(validateGoal(FAIL_GOAL, 2027).ok).toBe(false);
    expect(validateGoal("2027년 배드민턴 대회 2번 나가기", 2027).ok).toBe(true);
    expect(validateGoal("2028년 마라톤 완주", 2027).ok).toBe(false);
    expect(validateGoal("5년 안에 회사 밖 수입 만들기", 2027).ok).toBe(false);
    expect(validateGoal("건강", 2027, ["건강"]).ok).toBe(false);
    expect(validateGoal("건강 쪽", 2027).ok).toBe(false);
  });

  it("영역 글 나누기(모르겠어요 버림) · 목표 줄 · if-then · 조사", () => {
    expect(parseAreaNames("건강이랑 가족, 돈 / 모르겠어")).toEqual(["건강", "가족", "돈"]);
    expect(parseAreaNames(["취미·놀이", "취미·놀이"])).toEqual(["취미·놀이"]);
    expect(splitGoalLines("- 운동 100번\n2) 책 24권\n\n• 마음 편히")).toEqual(["운동 100번", "책 24권", "마음 편히"]);
    expect(splitIfThen("야근하는 날이면 아침에 20분 걷는다")).toEqual({ if: "야근하는 날이면", then: "아침에 20분 걷는다" });
    expect(splitIfThen("야근이 이어지는 주에는 점심에 20분 걷는다")).toEqual({ if: "야근이 이어지는 주에는", then: "점심에 20분 걷는다" });
    expect(splitIfThen("비 오는 날")).toEqual({ if: "비 오는 날", then: "" });
    expect(josa("건강", "을", "를")).toBe("건강을");
    expect(josa("취미·놀이", "을", "를")).toBe("취미·놀이를");
    expect(sentenceCount("하나요. 둘이요?")).toBe(2);
    expect(sentenceCount("끝 부호 없음")).toBe(1);
  });
});

describe("한 메시지 규칙", () => {
  const r = (lead: string | null, question: string, choices: { label: string }[] = []) => ({ lead, question, target: "x", choices });
  it("반영 한 문장 + 질문 하나만 통과", () => {
    expect(checkReply(r("몸이 가벼운 게 중요하군요.", "그날 아침엔 무엇을 하고 있나요?"), "scene", true)).toBeNull();
    expect(checkReply(r(null, "무엇이 있으면 좋을까요? 그리고 언제요?"), "ask", true)).toBe("질문이 하나가 아님");
    expect(checkReply(r("좋아요. 정말 좋아요.", "다음은요?"), "ask", false)).toMatch(/1문장/);
    expect(checkReply(r("그렇군요?", "다음은요?"), "ask", false)).toBe("lead 에 물음표");
    expect(checkReply(r(null, "왜 그게 중요한가요?"), "ask", false)).toBe("「왜」로 물음");
    expect(checkReply(r("매일 30분씩 걸어 보세요.", "어떠세요?"), "ask", false)).toBe("묻지 않은 충고");
    expect(checkReply(r(null, "체중은 10kg 정도 줄이면 될까요?"), "ask", true)).toBe("인생 층 질문에 숫자 목표");
    expect(checkReply(r(null, "가까운 게 있나요?", [{ label: "하나" }]), "hypotheses", true)).toBe("가설 칩은 2~3개");
    expect(checkReply(r(null, "이어서 말해 주실래요"), "ask", false)).toBe("질문이 하나가 아님");
    // 질문/메타: 답 + 다시 설명(두 문장 lead 까지)
    expect(checkReply(r("오류가 아니에요. 제가 묻는 차례였어요.", "지금은 올해 목표를 여쭙고 있어요. 하나만 꼽는다면요?"), "reask", false)).toBeNull();
  });

  it("대본은 모든 칸·꼴에서 규칙을 지킨다", () => {
    const ctx: ScriptContext = {
      year: 2027,
      visions: [
        { area: "건강", statement: "몇 년 안에 체중을 8kg 줄이고 가볍게 뛰는 몸" },
        { area: "가족", statement: "화내지 않고 다정한 아빠" },
      ],
      saved: { direction: "", areas: [{ name: "건강", vision: "아프지 않은 몸" }], yearGoals: [] },
      goals: ["2027년 배드민턴 대회 2번 나가기"],
      heldInPhase1: 1,
    };
    const slots: SlotInfo[] = [
      { key: "areas", label: "영역", explain: "영역을 고르는 차례예요." },
      { key: "vision:건강", label: "건강의 모습", explain: "건강의 모습을 여쭙고 있어요.", area: "건강" },
      { key: "direction", label: "방향", explain: "방향을 여쭙고 있어요." },
      { key: "gate", label: "1부 정리", explain: "2부로 갈지 여쭙고 있어요." },
      { key: "goals", label: "2027년 목표", explain: "2027년 목표를 여쭙고 있어요." },
      { key: "measures", label: "세는 법", explain: "세는 법을 확인하는 차례예요." },
      { key: "obstacle:g1", label: "장애물", explain: "장애물을 여쭙고 있어요.", goal: "2027년 배드민턴 대회 2번 나가기" },
    ];
    const modes: TurnMode[] = ["ask", "scene", "reframe", "hypotheses", "reask", "more", "plan"];
    for (const s of slots)
      for (const m of s.key === "gate" ? (["gate"] as TurnMode[]) : modes) {
        if (m === "more" && s.key !== "goals") continue;
        if (m === "plan" && !s.key.startsWith("obstacle:")) continue;
        if (m === "hypotheses" && (s.key === "areas" || s.key === "measures")) continue;
        const t = scriptTurn(s, m, ctx, "버근가?");
        const life = s.key === "areas" || s.key === "direction" || s.key.startsWith("vision:");
        expect(checkReply(t, m, life), `${s.key}/${m}: ${t.lead} | ${t.question}`).toBeNull();
        expect(t.target).toBe(s.key);
      }
    // 가설 칩은 앞 답에서 끌어낸다
    const dir = scriptHypotheses(slots[2]!, ctx);
    expect(dir.map((c) => c.label)).toEqual(["건강을 먼저", "가족을 먼저", "건강과 가족 함께"]);
    expect(dir.map((c) => c.value)).toEqual(["건강을 먼저 챙기며 산다", "가족을 먼저 챙기며 산다", "건강과 가족을 함께 아끼며 산다"]); // 모습 글(숫자)을 옮기지 않는다
    expect(validateDirection(dir[0]!.value).ok).toBe(true);
    expect(scriptHypotheses(slots[1]!, ctx)[0]).toMatchObject({ label: "지난번 적은 모습", value: "아프지 않은 몸" });
    expect(AREA_CHOICES).toContain("취미·놀이");
  });
});

/** 검토(2026-12-10 Fable)가 모델 없는 길에서 칸에 들어가는 것을 본 말들 — 지어낸 시험 글 */
const REVIEW_NON_ANSWERS = {
  longDontKnow: "글쎄 솔직히 잘 모르겠는데 그냥 지금처럼만 살면 되는 거 아닌가 싶기도 하고 그래",
  defer: "음... 그건 좀 더 생각해봐야 할 것 같아 지금 당장은 답하기가 어렵네",
  jamo: "ㅇㅇ",
  noise: "asdf",
  lunch: "오늘 점심 뭐 먹지",
  next: "그건 됐고 다음",
  none: "없어",
  abstract: "질문이 너무 추상적이라 답을 못하겠어 좀 쉽게 물어봐줘",
  saved: "잠깐만 이거 저장되는 거야…",
};

describe("검토 회귀(2026-12-10) — 길이와 상관없는 미루기·자모·딴말·명시적인 예", () => {
  const R = REVIEW_NON_ANSWERS;
  it("말 종류: 긴 모르겠어요·미루기는 dont_know, 딴말은 off_topic, 「됐고 다음」은 skip, 쉽게 물어봐·저장되는 거야는 질문", () => {
    expect(localKind(R.longDontKnow)).toBe("dont_know");
    expect(localKind(R.defer)).toBe("dont_know");
    for (const t of ["귀찮아", "아무거나 해 줘", "지금은 답하기 어려워요", "못 하겠어"]) expect(localKind(t), t).toBe("dont_know");
    expect(localKind(R.lunch)).toBe("off_topic");
    expect(localKind(R.next)).toBe("skip");
    expect(localKind(R.abstract)).toBe("question_or_meta");
    expect(localKind(R.saved)).toBe("question_or_meta");
    // 「잘 모르겠지만 ○○」은 답을 살린다
    expect(localKind("잘 모르겠지만 아이들과 저녁을 자주 먹는 아빠")).toBeNull();
  });

  it("명시적인 예만 예: 「어려워」「버그야?」「쉽게 물어봐줘」는 예가 아니다", () => {
    for (const t of ["네", "좋아요", "2부 시작", "이대로 좋아요", "응 시작하자", "그대로 적기"]) expect(isYesText(t), t).toBe(true);
    for (const t of ["어려워", "어렵네", "네 근데 이거 버그야?", R.abstract, R.saved, "그래서 뭐?"]) expect(isYesText(t), t).toBe(false);
  });

  it("칸 검사: 자모·알 수 없는 글·영역 이름 모습·지향 없는 방향·사는 방식 목표·「없어」 장애물은 거절", () => {
    for (const t of Object.values(R)) {
      expect(validateVision(t, "건강").ok, t).toBe(false);
      expect(validateDirection(t).ok, t).toBe(false);
      expect(validateGoal(t, 2027).ok, t).toBe(false);
    }
    expect(validateVision("건강", "건강").ok).toBe(false);
    expect(validateVision("ㅋㅋ").ok).toBe(false);
    expect(validateDirection("살 빼기").ok).toBe(false);
    expect(validateDirection("몸과 가족을 먼저 챙기며 여유 있게 산다").ok).toBe(true);
    expect(validateGoal("행복하게 산다", 2027).ok).toBe(false);
    expect(validateGoal("TOEIC 900", 2027).ok).toBe(true);
    expect(isNoneText(R.none)).toBe(true);
    expect(validateObstaclePart(R.none).ok).toBe(false);
  });

  it("가설 칩은 검사를 못 넘는 앞 답(ㅇㅇ)으로 만들지 않고, 설명 = 적힐 글, 방향 칩에 모습 숫자 없음", () => {
    const ctx: ScriptContext = {
      year: 2027,
      visions: [
        { area: "건강", statement: "ㅇㅇ" },
        { area: "가족", statement: "주말마다 10km 같이 걷는 가족" },
      ],
      saved: { direction: "", areas: [], yearGoals: [] },
      goals: [],
      heldInPhase1: 0,
    };
    for (const key of ["direction", "goals"]) {
      const cs = scriptHypotheses({ key, label: key, explain: "" }, ctx);
      expect(cs.length, key).toBeGreaterThanOrEqual(2);
      for (const c of cs) {
        expect(JSON.stringify(c), key).not.toContain("ㅇㅇ");
        expect(c.description, key).toBe(c.value);
        if (key === "direction") expect(c.value, key).not.toMatch(/\d/);
      }
    }
    for (const c of scriptHypotheses({ key: "vision:건강", label: "", explain: "", area: "건강" }, ctx)) expect(c.description).toBe(c.value);
  });

  it("한 메시지 규칙: 물음표 하나에 질문 둘·척도 두 단계를 잡는다", () => {
    const r = (q: string) => ({ lead: null, question: q, target: "vision:건강", choices: [] });
    expect(checkReply(r("지금 가장 아쉬운 게 무엇인가요, 그리고 그게 사라지면 뭐가 달라질까요?"), "ask", true)).toBe("물음표 하나에 질문 둘");
    expect(checkReply(r("지금 몇 점이고 1점 오르면 무엇이 달라질까요?"), "ask", false)).toMatch(/척도/);
    expect(checkReply(r("지금 건강은 10점 가운데 몇 점인가요?"), "ask", false)).toBeNull();
  });

  it("정리 문장이 사용자 말을 넘으면(빈도·숫자를 보탬) 까닭을 낸다", () => {
    expect(exceedsUser("매일 30분 걷기", "걷기를 좀 하고 싶어")).toMatch(/매일/);
    expect(exceedsUser("2027년 30분 걷기", "걷기를 좀 하고 싶어", 2027)).toMatch(/30/);
    expect(exceedsUser("2027년 책 12권 읽기", "한 달에 한 권", 2027)).toBeNull();
    expect(exceedsUser("체중 8kg 줄인 몸", "8kg 빼서 가벼운 몸")).toBeNull();
    expect(exceedsUser("2027년 하프 마라톤 1번 나가기", "올해는 하프 마라톤 하나 나가보고 싶어", 2027)).toBeNull();
  });

  it("화면 낱말은 어느 칸에도 못 들어가고, 앞 모습이 없으면 「앞에 적은 모습에서」라고 말하지 않는다", () => {
    for (const t of ["그대로 적기", "다시 말하기", "2부 시작", "나중에", "이대로 좋아요", "이 정도면 돼요"]) {
      expect(validateVision(t).ok, t).toBe(false);
      expect(validateDirection(t).ok, t).toBe(false);
      expect(validateGoal(t, 2027).ok, t).toBe(false);
    }
    const ctx: ScriptContext = { year: 2027, visions: [], saved: { direction: "", areas: [], yearGoals: [] }, goals: [], heldInPhase1: 0 };
    for (const key of ["goals", "direction"]) {
      const slot = { key, label: key, explain: "" };
      for (const m of ["hypotheses", "reframe"] as TurnMode[]) expect(scriptTurn(slot, m, ctx).question, `${key}/${m}`).not.toMatch(/앞에 적은|앞 답/);
    }
  });
});
