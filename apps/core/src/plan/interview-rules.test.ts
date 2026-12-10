// 계획 인터뷰 규칙 시험(O-26): 말 종류 가드 · 칸 검사 · 한 메시지 규칙 · 대본. 시험 자료는 지어낸 것.
import { describe, expect, it } from "vitest";
import {
  AREA_CHOICES,
  areaGoalCandidates,
  areaSeq,
  asSentence,
  weeklySteps,
  checkAnswerable,
  isAcceptText,
  isKeepText,
  repairReply,
  scriptVision,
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
    // 뒤쪽도 상황이면 쪼개지 않는다(O-28 평가 r3-fresh #30)
    expect(splitIfThen("한 주 내내 늦게 들어와 주말엔 지쳐서 눕고만 싶은 날이면")).toEqual({ if: "한 주 내내 늦게 들어와 주말엔 지쳐서 눕고만 싶은 날이면", then: "" });
    expect(splitIfThen("한 주 내내 늦게 들어와 주말엔 → 지쳐서 눕고만 싶은 날이면")).toEqual({ if: "한 주 내내 늦게 들어와 주말엔 지쳐서 눕고만 싶은 날이면", then: "" });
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
    expect(checkReply(r("좋아요. 정말 좋아요. 아주 좋아요. 또 좋아요.", "다음은요?"), "ask", false)).toMatch(/3문장/);
    // O-28: 반영 한 문장 + 데이터 한 줄은 받는다
    expect(checkReply(r("주말이 숨통이었군요. 운동 기록을 보면 지난 4주에 4번이었어요.", "그중 제일 개운했던 날은 언제였어요?"), "explore", true)).toBeNull();
    expect(checkReply(r("그렇군요?", "다음은요?"), "ask", false)).toBe("lead 에 물음표");
    expect(checkReply(r(null, "왜 그게 중요한가요?"), "ask", false)).toBe("「왜」로 물음");
    expect(checkReply(r("매일 30분씩 걸어 보세요.", "어떠세요?"), "ask", false)).toBe("묻지 않은 충고");
    expect(checkReply(r(null, "목표 체중은 10kg 정도 줄이면 될까요?"), "ask", true)).toBe("인생 층 질문에 숫자 목표");
    // 데이터로 짚는 숫자는 인생 층에서도 된다(O-28 — 이 규칙 때문에 모델 답이 버려졌다)
    expect(checkReply(r(null, "지난 4주 운동 6번 가운데 제일 개운했던 날은요?"), "explore", true)).toBeNull();
    expect(checkReply(r(null, "가까운 게 있나요?", [{ label: "하나" }]), "hypotheses", true)).toBe("가설 칩은 2~4개");
    expect(checkReply(r(null, "이어서 말해 주실래요"), "ask", false)).toBe("질문이 하나가 아님");
    // 따옴표 안 인용 물음표는 세지 않는다(장면 닻)
    expect(checkReply(r(null, "1년 뒤 누가 '요즘 어떻게 살아?' 하고 물으면, 어느 쪽으로 답하고 싶어요?"), "propose", true)).toBeNull();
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
    const modes: TurnMode[] = ["ask", "explore", "scene", "reframe", "hypotheses", "reask", "more", "plan", "propose"];
    for (const s of slots)
      for (const m of s.key === "gate" ? (["gate"] as TurnMode[]) : modes) {
        if (m === "more" && s.key !== "goals") continue;
        if (m === "plan" && !s.key.startsWith("obstacle:")) continue;
        if (m === "hypotheses" && (s.key === "areas" || s.key === "measures")) continue;
        if (m === "propose" && !s.key.startsWith("vision:") && s.key !== "direction") continue;
        if (m === "explore" && !s.key.startsWith("vision:")) continue;
        const t = scriptTurn(s, m, { ...ctx, notes: [{ q: "내년 이맘때 어느 평일 아침 뭐가 달라져 있을까요?", a: "아침에 개운하게 일어나 아이들 등교를 챙김" }] }, "버근가?");
        const life = s.key === "areas" || s.key === "direction" || s.key.startsWith("vision:");
        expect(checkReply(t, m, life), `${s.key}/${m}: ${t.lead} | ${t.question}`).toBeNull();
        // O-28: 대본도 답하기 쉬움 검사를 넘는다(영역 고르기·세는 법은 보기를 화면이 붙인다)
        if (s.key !== "areas" && s.key !== "measures") expect(checkAnswerable(t, m), `${s.key}/${m}: ${t.question}`).toBeNull();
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
        if (key === "direction") expect(c.description, key).toBe(c.value);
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

describe("O-28 답하기 쉬운 질문 · 그대로 · 고쳐 쓰기", () => {
  const r = (question: string, choices: string[] = [], lead: string | null = null) => ({ lead, question, target: "vision:건강", choices: choices.map((label) => ({ label })) });

  it("맨손 추상 질문은 막고, 기간·장면·데이터 닻이나 보기가 있으면 통과(실제 질문 두 개 — 2026-12-11)", () => {
    expect(checkAnswerable(r("이번에 함께 살펴볼 영역은 어디인가요?"), "ask")).toMatch(/맨손 추상/);
    expect(checkAnswerable(r("건강에서 몇 년 뒤 어떤 모습이면 좋을까요?"), "explore")).toMatch(/맨손 추상/);
    expect(checkAnswerable(r("건강 측면에서 어떤 모습을 바라나요?"), "ask")).toMatch(/맨손 추상/);
    expect(checkAnswerable(r("올해 이루고 싶은 목표가 뭔가요?"), "ask")).toMatch(/맨손 추상/);
    expect(checkAnswerable(r("5년 후 돈 쪽에서는 무엇이 달라져 있을까요?"), "explore")).toMatch(/먼 미래/);
    expect(checkAnswerable(r("요즘 건강은 어때요?"), "explore")).toMatch(/닻도 보기도/);
    expect(checkAnswerable(r("지금 건강은 몇 점이에요?"), "explore")).toMatch(/척도/);
    expect(checkAnswerable(r("지금 건강은 몇 점이에요? 10은 몸이 가장 가벼웠던 때, 0은 병원에 가야 할 때예요."), "explore")).toBeNull();
    expect(checkAnswerable(r("지난 2주 중 몸이 제일 가벼웠던 날은 언제였어요?"), "explore")).toBeNull();
    expect(checkAnswerable(r("내년 이맘때 어느 평일 아침, 몸이 나아졌다면 제일 먼저 뭐가 달라져 있을까요?"), "explore")).toBeNull();
    expect(checkAnswerable(r("그중 제일 개운했던 날은 언제였어요?", [], "운동 기록을 보면 지난 4주에 6번이었어요."), "explore")).toBeNull();
    expect(checkAnswerable(r("어떤 모습이 가장 가까워요?", ["가볍게 뛰는 몸", "푹 자는 생활"]), "hypotheses")).toBeNull();
    // 초안 내밀기는 초안(보기·proposal)이 있어야
    expect(checkAnswerable(r("맞게 들었어요?"), "propose")).toMatch(/초안/);
    expect(checkAnswerable({ ...r("맞게 들었어요?"), proposal: "아침에 가볍게 일어나는 몸" }, "propose")).toBeNull();
  });

  it("그대로·받아들이기 말: 「그대로야」「이것도 그대로」「지난번이랑 같아」는 그대로, 바꾸자는 말·질문은 아님", () => {
    for (const t of ["그대로야.", "이것도 그대로야.", "그대로", "지난번이랑 같아", "똑같아", "변한 거 없어", "응 그대로 둬"]) expect(isKeepText(t), t).toBe(true);
    for (const t of ["그대로야?", "그대로 말고 바꿀래", "지난번이랑 다르게 하고 싶어", "몸이 가볍고 아침에 개운한 사람"]) expect(isKeepText(t), t).toBe(false);
    for (const t of ["맞아", "좋아요", "이대로 좋아", "그대로", "네"]) expect(isAcceptText(t), t).toBe(true);
    for (const t of ["맞아?", "아니 8kg 말고 10kg", "글쎄"]) expect(isAcceptText(t), t).toBe(false);
  });

  it("작은 흠은 고쳐 쓴다: 보기 넷까지·겹친 보기 빼기·lead 물음표는 마침표·네 문장 lead 는 세 문장(「1.5회」 점은 끝이 아님)", () => {
    const x = repairReply({
      lead: "좋아요? 지난 4주 주 1.5회꼴이었어요. 셋째. 넷째.",
      question: " 언제였어요? ",
      target: "goals",
      choices: ["가", "가", "나", "다", "라", "마"].map((label) => ({ label })),
    });
    expect(x.choices.map((c) => c.label)).toEqual(["가", "나", "다", "라"]);
    expect(x.lead).toBe("좋아요. 지난 4주 주 1.5회꼴이었어요. 셋째.");
    expect(x.question).toBe("언제였어요?");
  });

  it("영역 질문열: 데이터가 있으면 출처로 짚고, 없으면 기간·보기로 — 순서는 최근 → 반대쪽 → 척도 → 내년 이맘때", () => {
    const withData = areaSeq("건강", [{ text: "지난 4주 운동 6번(러닝 3·테니스 2), 주 1.5회꼴", source: "운동 기록" }]);
    expect(withData[0]).toMatchObject({ lead: "운동 기록을 보면 지난 4주 운동 6번이에요.", source: "운동 기록" });
    expect(withData[1]!.source).toBeUndefined();
    // 대본도 출처 줄을 싣고, 지난 모습을 짚을 때도 데이터 줄을 남긴다
    const t = scriptTurn({ key: "vision:건강", label: "건강의 모습", explain: "", area: "건강" }, "explore", {
      year: 2027,
      visions: [],
      saved: { direction: "", areas: [{ name: "건강", vision: "아프지 않은 몸" }], yearGoals: [] },
      goals: [],
      heldInPhase1: 0,
      facts: [{ text: "지난 4주 운동 6번(러닝 3·테니스 2), 주 1.5회꼴", source: "운동 기록" }],
    });
    expect(t).toMatchObject({ lead: "지난번엔 「아프지 않은 몸」라고 적었어요. 운동 기록을 보면 지난 4주 운동 6번이에요.", question: "그중 몸이 제일 개운했던 날은 언제였어요?", source: "운동 기록" });
    expect(withData.at(-1)!.question).toMatch(/내년 이맘때/);
    expect(withData[2]!.question).toMatch(/^10은 .*0은 .*몇 점이에요\?$/); // 척도는 미래 장면 앞, 양 끝은 말로
    const money = areaSeq("돈", []);
    expect(money[0]!.choices.length).toBeGreaterThanOrEqual(3);
    expect(areaSeq("가계부를", [{ text: "11월 지출 312만 원(9건)", source: "가계부" }])[0]!.question).toMatch(/지난 한 달/);
    expect(areaSeq("돈", [{ text: "11월 지출 312만 원(9건)", source: "가계부" }])[0]!.lead).toBe("가계부를 보면 11월 지출 312만 원이에요.");
    for (const area of ["건강", "돈", "일", "가족", "배움", "마음", "취미·놀이", "반려동물"])
      for (const q of areaSeq(area, [])) expect(checkAnswerable({ lead: q.lead ?? null, question: q.question, target: "x", choices: q.choices }, "explore"), `${area}: ${q.question}`).toBeNull();
  });

  it("모델 없는 모습 초안: 1년 뒤 장면 답을 그대로, 답이 아닌 말은 쓰지 않는다", () => {
    expect(scriptVision([{ q: "지난 2주 몸이 가벼웠던 날은요?", a: "주말에 뛴 날" }, { q: "내년 이맘때 어느 평일 아침 뭐가 달라져 있을까요?", a: "아침에 개운하게 일어나 아이들 등교를 챙김" }], "건강")).toBe(
      "아침에 개운하게 일어나 아이들 등교를 챙김.",
    );
    expect(scriptVision([{ q: "지난 2주?", a: "몰라" }], "건강")).toBeNull();
  });

  it("if-then 화살표 꼴도 나눈다", () => {
    expect(splitIfThen("야근하고 늦게 들어온 날이면 → 씻고 10분 스트레칭만 한다")).toEqual({ if: "야근하고 늦게 들어온 날이면", then: "씻고 10분 스트레칭만 한다" });
  });
});

describe("O-28 검토(Fable) 고침 — 목표 후보·조각 초안·보기 검사", () => {
  it("기준선 한 칸 위: 정수 기준선도 올리고(주 6회꼴 → 주 7회는 안 냄), 소수는 내림 + 1", () => {
    expect(weeklySteps(1.5)).toEqual([2, 3]);
    expect(weeklySteps(2)).toEqual([3, 4]);
    expect(weeklySteps(5)).toEqual([6]);
    expect(weeklySteps(6)).toEqual([6]);
    expect(weeklySteps(6.5)).toEqual([6]);
  });

  it("영역 목표 후보: 데이터 기준선 설명, 셀 수 있는 꼴(체중·월급 밖 수입), 첫 후보가 추천", () => {
    const h = areaGoalCandidates("건강", [{ text: "지난 4주 운동 6번(러닝 3·테니스 2), 주 1.5회꼴", source: "운동 기록" }, { text: "체중 10/12 88.4kg → 12/8 86.9kg(2번 잼)", source: "몸 기록" }], 2027);
    expect(h.map((c) => c.value)).toEqual(["2027년 주 2회 운동하기", "2027년 말까지 체중 84kg 되기", "2027년 주 3회 운동하기"]);
    expect(h[1]!.description).toBe("지금 86.9kg(몸 기록) → 84kg");
    const six = areaGoalCandidates("건강", [{ text: "지난 4주 운동 24번, 주 6회꼴", source: "운동 기록" }], 2027);
    expect(six.map((c) => c.label)).toEqual(["주 6회 운동", "주 5회 운동"]); // 후보 2개 이상(O-28 평가), 주 7회는 없음
    expect(areaGoalCandidates("건강", [{ text: "지난 4주 운동 4번, 주 1회꼴 · 가장 긴 러닝 11/8 8.1km", source: "운동 기록" }], 2027).map((c) => c.label)).toEqual(["주 2회 운동", "주 3회 운동"]);
    expect(six[0]!.description).not.toBe("지금 주 6회꼴(운동 기록) → 주 7회");
    const m = areaGoalCandidates("돈", [{ text: "지난 석 달 수입 중 월급 밖 수입 2건 21만 원(메모: 블로그 광고·중고 판매)", source: "가계부" }], 2027);
    expect(m[0]).toMatchObject({ value: "2027년 월급 밖 수입 8번 만들기", description: "지금 석 달 2건(가계부) → 한 해 8번" });
    for (const a of ["가족", "배움", "마음", "취미·놀이", "일"]) expect(areaGoalCandidates(a, [], 2027).length, a).toBeGreaterThanOrEqual(1);
  });

  it("조각 답은 문장 끝으로(「…찍혀 있으면.」이 초안이 됐다)", () => {
    expect(asSentence("월급 말고 들어오는 돈이 달마다 조금씩 찍혀 있으면")).toBe("월급 말고 들어오는 돈이 달마다 조금씩 찍혀 있는 모습");
    expect(asSentence("주말마다 애들이랑 놀고")).toBe("주말마다 애들이랑 노는 모습");
    expect(asSentence("저녁마다 같이 웃고")).toBe("저녁마다 같이 웃는 모습");
    expect(asSentence("아침에 개운하게 일어나")).toBe("아침에 개운하게 일어나");
    expect(scriptVision([{ q: "내년 이맘때 통장을 열면 뭐가 보일까요?", a: "월급 말고 들어오는 돈이 달마다 찍혀 있으면" }], "돈")).toBe("월급 말고 들어오는 돈이 달마다 찍혀 있는 모습.");
  });

  it("보기 검사: 흐린 「마음에 남아요」, 무엇을 묻는데 날짜 보기, 고르기 + 설명 한 번에", () => {
    const r = (question: string, labels: string[]) => ({ lead: null, question, target: "vision:가족", choices: labels.map((label) => ({ label })) });
    expect(checkAnswerable(r("지난달 돈 쓰는 걸 돌아보면 어느 쪽이 가장 마음에 남아요?", ["외식", "학원비"]), "explore")).toMatch(/흐린 말/);
    expect(checkAnswerable(r("그날은 뭐가 달랐어요?", ["11/22 학예회", "11/30 생일"]), "explore")).toMatch(/날짜 보기/);
    expect(checkAnswerable(r("그날은 뭐가 달랐어요?", ["일찍 퇴근함", "다 같이 모임"]), "explore")).toBeNull();
    expect(checkAnswerable(r("지난 두 달 가운데 어느 날을 고르고, 그리고 뭐가 좋았는지 말해 주실래요?", ["학예회", "생일"]), "explore")).toMatch(/고르기와 설명/);
    expect(checkAnswerable(r("지난 두 달 가족 일정 가운데 제일 좋았던 날은 언제였어요?", ["학예회", "생일"]), "explore")).toBeNull();
  });
});
