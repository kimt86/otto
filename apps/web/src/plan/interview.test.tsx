// 계획 인터뷰 화면 시험(O-26 → O-28): 한 턴 그림(반영 한 줄 + 질문 + 보기 + 조용한 낱말), 보내자마자 메아리·생각 점, 실시간 초안·보류 빈칸,
// 걸음 점, 다시 열기 요약, 확정(그대로·고치기·빼기, 다섯 넘으면 순서). DOM 없이 renderToStaticMarkup + interviewActions. 자료는 지어낸 것.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ConfirmResult, DraftPatch, InterviewDraft, InterviewQuestion, InterviewView, PlanApi } from "./plan-api.ts";
import { confirmCount, confirmPatch, countLine, editFromDraft, EMPTY_IV, InterviewBody, interviewActions, moveGoal, nowLine, obstacleLine, payloadFor, phaseTitle, type IvState } from "./interview-view.tsx";

const check = { source: "check" } as const;

function draft(o: Partial<InterviewDraft> = {}): InterviewDraft {
  return {
    year: 2027,
    scope: "all",
    direction: "",
    directionQuote: "",
    directionStatus: "open",
    areas: [
      { name: "건강", vision: "가볍게 뛰는 몸", quote: "가볍게 뛰는 몸이면 좋겠어", status: "set" },
      { name: "가족", vision: "", quote: "", status: "held" },
    ],
    yearGoals: [],
    cap: { level: "year", cap: 5, count: 0, overCap: false },
    overCap: false,
    held: [{ key: "vision:가족", label: "가족의 모습" }],
    ...o,
  };
}

const Q: Record<string, InterviewQuestion> = {
  direction: {
    id: "direction#3",
    step: "direction",
    slot: "direction",
    mode: "hypotheses",
    lead: "몸을 아끼는 마음이 크게 들려요.",
    text: "앞 답들을 묶어 보면 이런 쪽 같아요, 가까운 게 있나요?",
    choices: [
      { label: "건강을 중심에", description: "가볍게 뛰는 몸", value: "건강을 삶의 중심에 두고 산다" },
      { label: "편안하고 자유롭게", value: "서두르지 않고 편안하고 자유롭게 산다" },
    ],
    multi: false,
    preset: [],
    by: "model",
    summary: null,
  },
  areas: { id: "areas#0", step: "areas", slot: "areas", mode: "ask", lead: null, text: "함께 살펴볼 영역은 어디인가요?", choices: [{ label: "건강" }, { label: "일" }, { label: "가족" }], multi: true, preset: ["건강"], by: "script", summary: null },
};

function view(o: Partial<InterviewView> = {}): InterviewView {
  return {
    threadId: "t-iv",
    scope: "all",
    year: 2027,
    step: "direction",
    phase: 1,
    question: Q.direction!,
    draft: draft(),
    steps: [
      { key: "areas", label: "영역", phase: 1, status: "set", current: false },
      { key: "vision:건강", label: "건강의 모습", phase: 1, status: "set", current: false },
      { key: "vision:가족", label: "가족의 모습", phase: 1, status: "held", current: false },
      { key: "direction", label: "방향", phase: 1, status: "open", current: true },
      { key: "goals", label: "2027년 목표", phase: 2, status: "open", current: false },
    ],
    recap: ["방향 (아직) · 영역 2개 중 모습 1개", "2027년 목표는 아직이에요", "보류 1칸: 가족의 모습"],
    paused: false,
    lastKind: null,
    progress: { done: 3, total: 5 },
    startedAt: "2026-12-09T00:00:00.000Z",
    updatedAt: "2026-12-09T00:00:00.000Z",
    confirmedAt: null,
    ...o,
  };
}

type IvApi = Pick<PlanApi, "interviewStart" | "interviewAnswer" | "interviewResume" | "interviewEditDraft" | "interviewConfirm">;

function harness(api: Partial<IvApi>, init: Partial<IvState> = {}) {
  const st = { s: { ...EMPTY_IV, ...init } as IvState };
  const errors: unknown[] = [];
  const full: IvApi = {
    interviewStart: vi.fn(async () => ({ resumed: false, interview: view({ step: "areas", question: Q.areas! }) })),
    interviewAnswer: vi.fn(async () => ({ interview: view() })),
    interviewResume: vi.fn(async () => ({ interview: view() })),
    interviewEditDraft: vi.fn(async () => ({ interview: view() })),
    interviewConfirm: vi.fn(async (): Promise<ConfirmResult> => ({ interview: view({ step: "confirmed", question: null }), life: { direction: "", areas: [], updatedAt: null }, goals: [], skipped: [], cap: { level: "year", cap: 5, count: 0, overCap: false } })),
    ...api,
  };
  const act = interviewActions(full, { get: () => st.s, set: (p) => (st.s = { ...st.s, ...p }), onError: (e) => errors.push(e) });
  const html = () => renderToStaticMarkup(<InterviewBody s={st.s} act={act} />);
  return { st, act, html, api: full, errors };
}

describe("인터뷰 — 한 턴", () => {
  it("시작 화면: 1부·2부 차례, 주 단추 하나, 낱말 둘", () => {
    const html = harness({}).html();
    expect(html).toContain("이야기하며 세워요.");
    expect(html).toContain("1부 · 인생");
    expect(html).toContain("2부 · 올해");
    expect(html.match(/class="d-button/g)?.length).toBe(1);
    expect(html).toContain("인생만");
    expect(html).toContain("올해 목표만");
  });

  it("종이 판에 반영 한 줄 → 질문(display) → 보기(label+설명) → 「잘 모르겠어요 · 나중에」, 걸음 점과 실시간 초안(보류 빈칸)", () => {
    const h = harness({}, { view: view() });
    const html = h.html();
    expect(html).toContain('class="plan-full"');
    expect(html).not.toContain("d-dark");
    expect(html).toContain("1부 · 인생");
    expect(html).toMatch(/data-lead[^>]*>.*몸을 아끼는 마음이 크게 들려요\./);
    expect(html).toMatch(/<h1 class="t-display plan-iv-turn__q">앞 답들을 묶어 보면/);
    expect(html).toContain('<span class="t-ui plan-iv-choice__label">건강을 중심에</span><span class="t-caption plan-iv-choice__desc">가볍게 뛰는 몸</span>');
    expect(html).toContain("잘 모르겠어요");
    expect(html).toContain("나중에");
    // 걸음 점: 채움·보류·지금
    expect(html).toContain("plan-iv-dot plan-iv-dot--held");
    expect(html).toContain("plan-iv-dot plan-iv-dot--open plan-iv-dot--now");
    expect(html).toContain('aria-label="가족의 모습 — 보류"');
    // 지금 칸 이름 · 몇째/모두, 점선 = 보류 안내, 1부 동안 2부 차례 미리 보기
    expect(nowLine(view())).toBe("방향 · 4/5");
    expect(nowLine(view({ steps: view().steps.map((d) => ({ ...d, current: false })), question: { ...Q.direction!, slot: "gate", mode: "gate" } }))).toBe("1부 정리 · 3/5");
    expect(html).toContain("방향 · 4/5");
    expect(html).toContain("점선은 보류");
    expect(html).toContain("목표 → 세는 법 → 장애물 → 확정");
    // 초안: 정리 문장 밑에 내 말(정리와 다를 때만)
    expect(html).toContain("내 말 「가볍게 뛰는 몸이면 좋겠어」");
    // 초안: 채운 모습 + 보류 빈칸, 폰 「초안 3/5」 단추, 보내기(받아쓰기 단추는 마이크가 있는 브라우저에서만 그린다)
    expect(html).toContain("가볍게 뛰는 몸");
    expect(html).toContain('<span class="plan-iv-blank plan-iv-blank--held">보류</span>');
    expect(html).toContain("초안 3/5");
    expect(html).toContain('aria-label="보내기"');
  });

  it("보내자마자 내 말이 보이고 생각 점, 답이 오면 다음 질문 — 실패하면 글을 되돌린다", async () => {
    let release: (v: { interview: InterviewView }) => void = () => {};
    const answer = vi.fn(() => new Promise<{ interview: InterviewView }>((r) => (release = r)));
    const h = harness({ interviewAnswer: answer }, { view: view({ question: { ...Q.direction!, mode: "ask", choices: [] } }) });
    h.act.setText("몸과 가족을 먼저 챙기며 산다");
    const p = h.act.say("send");
    expect(h.st.s).toMatchObject({ busy: true, said: "몸과 가족을 먼저 챙기며 산다", text: "" });
    let html = h.html();
    expect(html).toContain("data-thinking");
    expect(html).toContain("정리하는 중…");
    expect(html).not.toContain("data-fix-said"); // 생각하는 동안은 고치기 없음
    expect(html).toContain("몸과 가족을 먼저 챙기며 산다");
    expect(html).not.toContain("plan-iv-turn__q");
    expect(answer).toHaveBeenCalledWith("t-iv", "몸과 가족을 먼저 챙기며 산다", "direction#3", undefined);
    release({ interview: view({ step: "gate", question: { ...Q.direction!, id: "gate#4", slot: "gate", mode: "gate", lead: "1부를 마쳤어요.", text: "2부로 넘어갈까요?", summary: ["방향: 몸과 가족을 먼저 챙기며 산다"] } }) });
    await p;
    html = h.html();
    expect(h.st.s.busy).toBe(false);
    expect(html).toContain("data-summary");
    expect(html).toContain("2부로 넘어갈까요?");
    expect(html).not.toContain("data-quiet"); // gate 는 보기로만
    expect(html).toContain("몸과 가족을 먼저 챙기며 산다"); // 메아리는 남는다
    expect(html).toContain("data-fix-said");
    h.act.editSaid();
    expect(h.st.s.text).toBe("몸과 가족을 먼저 챙기며 산다");
    // 실패: 글을 되돌린다
    const bad = harness({ interviewAnswer: vi.fn(async () => Promise.reject(new Error("망 끊김"))) }, { view: view({ question: { ...Q.direction!, choices: [] } }) });
    bad.act.setText("다시 보낼 말");
    await bad.act.say("send");
    expect(bad.st.s).toMatchObject({ busy: false, text: "다시 보낼 말", said: null });
    expect(bad.errors).toHaveLength(1);
  });

  it("보내는 몸: 영역은 고른 것+적은 것 배열(choice), 보기는 value, 낱말은 intent", async () => {
    const q = Q.areas!;
    expect(payloadFor(q, { text: "반려동물, 건강", picked: ["건강"] }, "send")).toEqual({ answer: ["건강", "반려동물"], intent: "choice" });
    expect(payloadFor(q, { text: "", picked: [] }, "send")).toBeNull();
    expect(payloadFor(Q.direction!, { text: "", picked: [] }, "choice", Q.direction!.choices[0])).toEqual({ answer: "건강을 삶의 중심에 두고 산다", intent: "choice" });
    expect(payloadFor(Q.direction!, { text: "", picked: [] }, "dont_know")).toEqual({ answer: "잘 모르겠어요", intent: "dont_know" });
    expect(payloadFor(Q.direction!, { text: "", picked: [] }, "skip")).toEqual({ answer: "나중에", intent: "skip" });
    const h = harness({});
    await h.act.start("all");
    expect(h.st.s.picked).toEqual(["건강"]); // 지난번 영역을 미리 골라 둠
    h.act.toggle("가족");
    expect(h.html()).toMatch(/aria-pressed="true"[^>]*><span class="t-ui plan-iv-choice__label">가족/);
    await h.act.say("send");
    expect(h.api.interviewAnswer).toHaveBeenCalledWith("t-iv", ["건강", "가족"], "areas#0", "choice");
    await h.act.say("dont_know");
    expect(h.api.interviewAnswer).toHaveBeenLastCalledWith("t-iv", "잘 모르겠어요", "direction#3", "dont_know");
  });

  it("「이렇게 적어 둘까요?」 차례는 「잘 모르겠어요」 없이 「나중에」만, 걸음 점을 누르면 초안에서 그 칸", () => {
    const h = harness(
      {},
      {
        view: view({
          question: { ...Q.direction!, mode: "confirm", lead: "방향 — 「몸을 아끼며 산다」", text: "이렇게 적어 둘까요?", choices: [{ label: "그대로 적기", description: "들은 말 그대로 초안에 적어요" }, { label: "다시 말하기" }] },
        }),
      },
    );
    const html = h.html();
    expect(html).toContain("이렇게 적어 둘까요?");
    expect(html).not.toContain("잘 모르겠어요");
    expect(html).toMatch(/data-quiet[^>]*>.*나중에/);
    h.act.focusSlot("vision:가족");
    expect(h.st.s.focus).toBe("vision:가족");
    expect(h.html()).toMatch(/data-key="vision:가족"[^>]*class="plan-iv-panel--focus"|class="plan-iv-panel--focus"[^>]*data-key="vision:가족"/);
    expect(obstacleLine({ if: "장애물 없음", then: "" })).toBe("장애물 없음");
    expect(obstacleLine({ if: "비 오면", then: "" })).toBe("막히면 비 오면"); // 할 일이 비면 화살표 없이(O-28 평가)
    expect(obstacleLine(null)).toBeNull();
  });

  it("O-28: 데이터 출처 한 줄, OTTO 가 내민 모습 초안(고쳐 쓰기 → 글 칸에), 지난 계획 「그대로 / 다시 보기」 화면엔 낱말 줄 없음", () => {
    const propose: InterviewQuestion = {
      ...Q.direction!,
      id: "vision:건강#4",
      step: "vision",
      slot: "vision:건강",
      mode: "propose",
      lead: "주말 아침 뛰고 나면 하루가 가볍다고 들었어요.",
      text: "이렇게 들렸는데, 맞게 들었어요?",
      choices: [{ label: "이대로 좋아요", value: "주말 아침마다 가볍게 뛰는 몸" }],
      proposal: "주말 아침마다 가볍게 뛰는 몸",
      source: "운동 기록 · 지난 4주",
    };
    const h = harness({}, { view: view({ question: propose }) });
    const html = h.html();
    expect(html).toMatch(/data-source[^>]*>운동 기록 · 지난 4주/);
    expect(html).toMatch(/data-proposal[\s\S]*주말 아침마다 가볍게 뛰는 몸/);
    expect(html).toContain("data-edit-proposal");
    h.act.setText(propose.proposal!);
    expect(h.st.s.text).toBe("주말 아침마다 가볍게 뛰는 몸");
    const recap = harness(
      {},
      { view: view({ step: "recap", question: { ...Q.areas!, id: "recap#0", step: "recap", slot: "recap", mode: "recap", by: "fixed", text: "다시 볼 영역만 골라 주시겠어요?", choices: [{ label: "전부 그대로" }, { label: "건강" }] } }) },
    );
    expect(recap.html()).toContain("전부 그대로");
    expect(recap.html()).not.toContain("잘 모르겠어요");
  });

  it("다시 열기: 3줄 요약 + 「이어서 · 보류한 칸부터」, 쉬던 자리면 이어서 = here", async () => {
    const h = harness({}, { view: view(), recap: true });
    let html = h.html();
    expect(html).toContain("지난번까지");
    expect(html).toContain("보류 1칸: 가족의 모습");
    expect(html).toContain("보류한 칸부터");
    await h.act.resume("held");
    expect(h.api.interviewResume).toHaveBeenCalledWith("t-iv", "held");
    expect(h.st.s.recap).toBe(false);
    const paused = harness({}, { view: view({ paused: true, question: { ...Q.direction!, slot: "gate", mode: "gate" } }) });
    html = paused.html();
    expect(html).toContain("data-recap");
    expect(phaseTitle(view())).toBe("1부 · 인생");
    expect(phaseTitle(view({ phase: 2 }))).toBe("2부 · 2027년");
  });
});

describe("인터뷰 — 확정", () => {
  const goals = ["운동 100번", "책 24권", "일기 100편", "마음 편히", "가족 여행", "새 언어"].map((t, i) => ({
    id: `g${i}`,
    text: t,
    quote: t,
    measure: check,
    explain: "셀 수 있는 기록이 없어 완료 체크로 확인",
    overCap: i >= 5,
    obstacle: i === 0 ? { if: "야근이 이어질 때", then: "점심에 20분 걷는다" } : null,
  }));
  const d = draft({ direction: "몸과 가족을 먼저 챙기며 산다", directionStatus: "set", yearGoals: goals, overCap: true, cap: { level: "year", cap: 5, count: 6, overCap: true } });

  it("O-28 끝맺음: 확정 화면 맨 위에 인정 · 방향 · 이번 주 하나", () => {
    const h = harness({}, { view: view({ step: "draft", question: null, draft: d, closing: ["「주말 아침」 같은 장면을 꺼내 주셔서 건강의 모습을 쓸 수 있었어요.", "이번 주엔 막히는 날 「10분 걷기」를 한 번 해 보는 것부터요."] }), edit: editFromDraft(d) });
    expect(h.html()).toMatch(/data-closing[\s\S]*주말 아침[\s\S]*10분 걷기/);
  });

  it("글이 기본(누르면 고치기), 항목 끝 작은 「빼기」, 아래 확정 줄 셈, 보류 칸 안내, 여섯이면 순서 고르기", () => {
    const h = harness({}, { view: view({ step: "draft", question: null, draft: d }), edit: editFromDraft(d) });
    let html = h.html();
    expect(html).toContain("이렇게 정리했어요.");
    expect(html).toContain("보류한 칸 1개는 비워 두었어요.");
    expect(html).toContain("보류한 칸은 지난번 값 그대로 둬요.");
    expect(html).not.toContain("확정하면 지난번 값이 있으면");
    expect(html).not.toContain('role="radio"');
    expect(html.match(/data-edit-item/g)?.length).toBe(1 + 2 + 6);
    expect(html.match(/data-drop[^>]*>빼기</g)?.length).toBe(1 + 2 + 6);
    expect(html).toContain("9개 가운데 8개 확정 · 빈칸 1개");
    expect(html).toContain("내 말 「가볍게 뛰는 몸이면 좋겠어」");
    // 방향을 빼면 무슨 일이 생기는지 그 자리에
    h.act.setEdit({ ...h.st.s.edit!, direction: { ...h.st.s.edit!.direction, mode: "drop" } });
    html = h.html();
    expect(html).toContain("빼면 이번 답은 버리고, 저장된 방향을 그대로 둬요");
    expect(html).toContain(">되살리기<");
    expect(countLine(confirmCount(d, h.st.s.edit!))).toBe("9개 가운데 7개 확정 · 1개 뺌 · 빈칸 1개");
    // 글을 누르면 그 자리에서 고치기
    h.act.setEdit({ ...h.st.s.edit!, direction: { ...h.st.s.edit!.direction, mode: "edit" } });
    expect(h.html()).toContain("다 고쳤어요");
    expect(html).toContain("막히면 야근이 이어질 때 → 점심에 20분 걷는다");
    expect(html).toContain("위 다섯이 먼저예요.");
    expect(html).toContain('aria-label="새 언어 위로"');
    expect(html).toContain("권장 다섯 밖");
    expect(html).not.toMatch(/>예<|>아니오</);
  });

  it("고른 것 → PATCH(빼기·고치기·순서·장애물) → 확정. 바꾼 게 없으면 PATCH 없이 확정", async () => {
    const e0 = editFromDraft(d);
    expect(confirmPatch(d, e0)).toBeNull();
    let e = moveGoal(e0, 5, -1);
    e = { ...e, direction: { mode: "edit", text: "몸과 가족을 먼저" }, areas: e.areas.map((a) => (a.name === "가족" ? { ...a, mode: "drop" } : a)), goals: e.goals.map((g) => (g.id === "g3" ? { ...g, mode: "drop" } : g.id === "g1" ? { ...g, mode: "edit", text: "책 30권", ifText: "주말 약속", thenText: "평일 밤 30쪽" } : g)) };
    const p = confirmPatch(d, e)!;
    expect(p.direction).toBe("몸과 가족을 먼저");
    expect(p.areas).toEqual([{ name: "건강", vision: "가볍게 뛰는 몸" }]);
    expect(p.yearGoals!.map((g) => g.text)).toEqual(["운동 100번", "책 30권", "일기 100편", "새 언어", "가족 여행"]);
    expect(p.yearGoals![1]).toEqual({ text: "책 30권", obstacle: { if: "주말 약속", then: "평일 밤 30쪽" } });
    expect(p.yearGoals![0]).toMatchObject({ measure: check, obstacle: { if: "야근이 이어질 때" } });
    const edit = vi.fn(async (_t: string, _p: DraftPatch) => ({ interview: view({ step: "draft", question: null, draft: d }) }));
    const h = harness({ interviewEditDraft: edit }, { view: view({ step: "draft", question: null, draft: d }), edit: e });
    await h.act.confirm();
    expect(edit).toHaveBeenCalledWith("t-iv", p);
    expect(h.api.interviewConfirm).toHaveBeenCalled();
    expect(h.html()).toContain("계획에 놓았어요.");
    const h2 = harness({}, { view: view({ step: "draft", question: null, draft: d }), edit: e0 });
    await h2.act.confirm();
    expect(h2.api.interviewEditDraft).not.toHaveBeenCalled();
    expect(h2.api.interviewConfirm).toHaveBeenCalled();
  });
});
