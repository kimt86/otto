// 계획 인터뷰 규칙 시험(O-26): 말 종류 가드 · 칸 검사 · 한 메시지 규칙 · 대본. 시험 자료는 지어낸 것.
import { describe, expect, it } from "vitest";
import {
  AREA_CHOICES,
  checkReply,
  isDoneText,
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
    expect(dir.map((c) => c.label)).toEqual(["건강을 중심에", "가족을 중심에"]);
    expect(dir[0]!.value).toBe("건강을 삶의 중심에 두고 산다"); // 숫자가 든 모습은 방향 값에 숫자를 옮기지 않는다
    expect(validateDirection(dir[0]!.value).ok).toBe(true);
    expect(scriptHypotheses(slots[1]!, ctx)[0]).toMatchObject({ label: "지난번 적은 모습", value: "아프지 않은 몸" });
    expect(AREA_CHOICES).toContain("취미·놀이");
  });
});
