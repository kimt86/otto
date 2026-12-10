// 밤 일기 초안 시험(O-29): 근거 가드(감정·결론·숫자·지어낸 말·인용)·인용 상한·길이·규칙 초안·알게 된 것 후보. 자료는 모두 가짜.
import { describe, expect, it } from "vitest";
import { answerSources, capLength, checkSentence, guardDraft, heardSources, quotable, recordSources, ruleDraft, type DiarySource } from "./diary.ts";
import { richFacts } from "./fixtures.test-helper.ts";
import { causal, diaryLine } from "./rules.ts";
import { weeklyCandidates } from "./insights.ts";

const ans = answerSources([
  { id: 1, slot: "morning", qid: "m06_energy", q: "오늘 아침 몸 에너지는 몇 점이에요?", answer: "6", vals: {}, followup: false },
  { id: 2, slot: "evening", qid: "e13_feeling_word", q: "오늘 기분에 가장 가까운 말은요?", answer: "지침", vals: {}, followup: false },
  { id: 3, slot: "evening", qid: "e27_good_thing", q: "오늘 잘된 일 하나와 그게 잘된 까닭은요?", answer: "보고서 넘김, 어제 미리 해둬서", vals: {}, followup: false },
  { id: 4, slot: "evening", qid: "e25_tomorrow_step", q: "내일 가장 작은 걸음은요?", answer: "스트레칭 10분", vals: { goal: "체중 77kg 되기" }, followup: false },
]);
const facts = richFacts("2026-12-17", {
  heard: [
    {
      id: 10,
      at: "2026-12-17T05:10:00.000Z",
      summary: "점심에 팀원과 다음 주 발표 순서를 정했다",
      lines: [
        { id: 1, text: "발표는 제가 먼저 할게요", speaker: "1" },
        { id: 2, text: "병원 다녀와서 좀 늦었어요", speaker: "2" },
      ],
    },
    { id: 11, at: "2026-12-17T09:00:00.000Z", summary: null, lines: [{ id: 3, text: "이번 달 카드값이 많이 나왔네", speaker: "1" }, { id: 4, text: "오늘은 일찍 들어가자", speaker: "2" }] },
    { id: 12, at: "2026-12-17T11:00:00.000Z", summary: null, lines: [{ id: 5, text: "내일 비 온대요", speaker: "1" }] },
  ],
});
const sources: DiarySource[] = [...ans, ...recordSources(facts), ...heardSources(facts)];
const map = new Map(sources.map((s) => [s.id, s]));

describe("일기 가드", () => {
  it("재료 그대로의 문장은 통과한다", () => {
    expect(checkSentence({ text: "보고서를 넘겼다. 어제 미리 해둬서.", refs: ["a3"] }, map).ok).toBe(true);
    expect(checkSentence({ text: "5.2km 러닝을 31분 했다.", refs: ["r2"] }, map).ok).toBe(true);
  });
  it("꼴만 바뀐 같은 낱말(먹었다·뛰었고·김치찌개였고·썼다)은 통과한다 — 원형 맞추기", () => {
    // 재료: r1 달력, r2 「오늘 한 일」 한 줄(운동 5.2km 러닝 31분 · 식사 점심 김치찌개, 저녁 삼겹살 · 지출)
    const id = (label: string) => sources.find((x) => x.label.startsWith(label))!.id;
    const meal = id("운동·식사");
    const work = meal;
    const spend = meal;
    const natural = [
      { text: "점심은 김치찌개였고 저녁엔 삼겹살을 먹었다.", refs: [meal] },
      { text: "5.2km를 31분 동안 뛰었다.", refs: [work] },
      { text: "회식 2차에 4.8만 원을 썼다.", refs: [spend] },
    ];
    for (const n of natural) expect(checkSentence(n, map).ok, n.text).toBe(true);
    // 달력 「19:00 팀 회식」 = 저녁 7시, 「점심엔」 = 점심에는
    expect(checkSentence({ text: "저녁 7시에 팀 회식이 있었다.", refs: [id("달력")] }, map).ok).toBe(true);
    expect(checkSentence({ text: "점심엔 김치찌개를 먹었다.", refs: [meal] }, map).ok).toBe(true);
    expect(checkSentence({ text: "그래도 5.2km를 뛰었다.", refs: [work] }, map).why).toMatch(/결론/);
    // 원형 맞추기를 끄면(예전 가드) 걸린다 — 평가의 바뀐 문장 수 비교에 쓴다
    expect(natural.filter((n) => !checkSentence(n, map, { lemma: false }).ok).length).toBeGreaterThan(0);
  });
  it("원형 맞추기를 해도 넣은 감정·숫자·결론·지어낸 말은 그대로 막는다", () => {
    const work = "r2";
    expect(checkSentence({ text: "5.2km를 뛰고 뿌듯했다.", refs: [work] }, map).why).toMatch(/감정/);
    expect(checkSentence({ text: "7km를 뛰었다.", refs: [work] }, map).why).toMatch(/숫자/);
    expect(checkSentence({ text: "5.2km를 뛰었고 내일도 해야겠다.", refs: [work] }, map).why).toMatch(/결론/);
    expect(checkSentence({ text: "한강에서 친구와 자전거를 탔다.", refs: [work] }, map).why).toMatch(/재료에 없는 말/);
  });
  it("근거 없는 문장·없는 근거는 버린다", () => {
    expect(checkSentence({ text: "보고서를 넘겼다.", refs: [] }, map).why).toBe("근거 없음");
    expect(checkSentence({ text: "보고서를 넘겼다.", refs: ["zz"] }, map).why).toBe("없는 근거");
  });
  it("사용자가 하지 않은 감정·결론·교훈·다짐은 버린다", () => {
    expect(checkSentence({ text: "보고서를 넘겨서 뿌듯했다.", refs: ["a3"] }, map).why).toMatch(/감정/);
    expect(checkSentence({ text: "보고서를 넘겼다. 내일은 더 잘해야겠다.", refs: ["a3"] }, map).why).toMatch(/결론/);
    expect(checkSentence({ text: "미리 해두는 게 중요하다는 걸 깨달았다.", refs: ["a3"] }, map).ok).toBe(false);
    // 사용자가 한 감정은 괜찮다
    expect(checkSentence({ text: "오늘 기분은 지침.", refs: ["a2"] }, map).ok).toBe(true);
  });
  it("재료에 없는 숫자·없는 말은 버린다", () => {
    expect(checkSentence({ text: "10km 러닝을 했다.", refs: ["r2"] }, map).why).toMatch(/숫자/);
    expect(checkSentence({ text: "보고서 덕분에 팀장님께 칭찬을 받았다.", refs: ["a3"] }, map).ok).toBe(false);
  });
  it("인용은 재료 글 그대로만", () => {
    expect(checkSentence({ text: "「발표는 제가 먼저 할게요」라는 말을 들었다.", refs: ["q1"] }, map).ok).toBe(true);
    expect(checkSentence({ text: "「발표는 내가 다 할게」라는 말을 들었다.", refs: ["q1"] }, map).ok).toBe(false);
  });
});

describe("인용 상한·막는 말", () => {
  it("남의 건강·돈 말은 인용 후보에서 빠진다", () => {
    expect(quotable("병원 다녀와서 좀 늦었어요")).toBe(false);
    expect(quotable("이번 달 카드값이 많이 나왔네")).toBe(false);
    expect(quotable("발표는 제가 먼저 할게요")).toBe(true);
    const q = heardSources(facts).filter((s) => s.kind === "quote");
    expect(q.map((s) => s.text)).toEqual(["발표는 제가 먼저 할게요", "오늘은 일찍 들어가자", "내일 비 온대요"]);
  });
  it("모델이 인용을 셋 써도 둘까지만 남는다(규칙 초안도 둘)", () => {
    const raw = [
      { text: "「발표는 제가 먼저 할게요」라는 말을 들었다.", refs: ["q1"] },
      { text: "「오늘은 일찍 들어가자」라는 말을 들었다.", refs: ["q2"] },
      { text: "「내일 비 온대요」라는 말을 들었다.", refs: ["q3"] },
    ];
    const g = guardDraft(raw, sources);
    expect(g.sentences.filter((s) => s.quote).length).toBe(2);
    expect(g.dropped.length).toBe(1);
    expect(ruleDraft(sources).filter((s) => s.quote).length).toBeLessThanOrEqual(2);
  });
});

describe("초안 짜기", () => {
  it("가드에 걸린 문장은 원래 말(규칙 문장)로 바꾸고, 빠뜨린 답은 제자리에 넣는다 — 모든 문장에 근거", () => {
    const raw = [
      { text: "보고서를 넘겨서 뿌듯한 하루였다.", refs: ["a3"] },
      { text: "5.2km 러닝을 31분 했다.", refs: ["r2"] },
    ];
    const g = guardDraft(raw, sources);
    expect(g.dropped.map((d) => d.why)[0]).toMatch(/감정|결론/);
    for (const s of g.sentences) {
      expect(s.refs.length).toBeGreaterThan(0);
      expect(checkSentence(s, map).ok).toBe(true);
    }
    // 저녁 답 재료 3개가 모두 들어 있다(아침 답 a1 은 저녁이 이어 묻지 않으면 재료가 아니다 — O-29 판정)
    expect(sources.some((x) => x.id === "a1")).toBe(false);
    for (const id of ["a2", "a3", "a4"]) expect(g.sentences.some((s) => s.refs.includes(id))).toBe(true);
    // 내일 이야기가 맨 끝
    expect(g.sentences.at(-1)!.refs).toContain("a4");
  });
  it("규칙 초안의 모든 문장이 가드를 넘고, 600자 안, 「달력:」 머리말·마침표 앞 빈칸이 없다", () => {
    const d = ruleDraft(sources);
    for (const s of d) expect(s.text).not.toMatch(/^[가-힣·\s]+:\s|\s\./);
    // 화자 번호 같은 기계 말은 쓰지 않는다
    expect(d.some((s) => /화자/.test(s.text))).toBe(false);
    for (const s of d) expect(checkSentence(s, map)).toEqual({ ok: true, why: null });
    expect(d.reduce((n, s) => n + s.text.length + 1, 0)).toBeLessThanOrEqual(600);
  });
  it("길면 기록·들은 대화부터 빼고 답은 지킨다", () => {
    const long = Array.from({ length: 12 }, (_v, i) => ({ text: "가".repeat(60), src: i % 2 ? ("record" as const) : ("answer" as const), refs: [`x${i}`], quote: false }));
    const c = capLength(long, 400);
    expect(c.every((s) => s.src === "answer")).toBe(true);
  });
});

describe("일기 문장 꼴(Fable 재판정)", () => {
  it("보기 답은 질문의 뜻을 살린 문장으로, 이어 물음은 머리말 없이 부모 답과 한 문장", () => {
    expect(causal("시간이 있었다")).toBe("시간이 있어서");
    expect(causal("미리 정해 뒀다")).toBe("미리 정해 둬서");
    expect(causal("꼼꼼히 챙겼다")).toBe("꼼꼼히 챙겨서");
    expect(causal("가족")).toBeNull();
    expect(diaryLine("e40_one_year_scene", "가족", { goal: "부수입 12번 만들기" })).toBe("부수입 12번 만들기를 이루면 가족에게 가장 먼저 말하고 싶다.");
    expect(diaryLine("e27_good_thing.f", "시간이 있었다", { p: "6.0km 러닝" })).toBe("6.0km 러닝은 시간이 있어서 잘됐다.");
    expect(diaryLine("e42_easy_person", "없었다", {})).toBe("오늘은 특별히 편했던 사람이 없었다.");
    for (const qid of ["e19_like_me.f", "e27_good_thing.f", "e41_energy_up.f", "e30_closer", "e38_note_tomorrow"]) expect(diaryLine(qid, "끝까지 했다", { p: "러닝", goal: "g" })).not.toMatch(/^[가-힣 ]+:\s/);
  });
  it("거리두기 답은 「친구라면 「…」라고 해 줬을 거다」로만, 앞의 힘든 답은 그대로 따로", () => {
    const src = answerSources([
      { id: 7, slot: "evening", qid: "", q: "어떤 점이 좋았어요?", answer: "몰라 오늘 진짜 힘들었다 짜증났다", vals: {}, followup: true },
      { id: 8, slot: "evening", qid: "e28_distancing", q: "친구가 오늘 같은 날을 보냈다면 뭐라고 해 주겠어요?", answer: "진짜 힘들었겠다 짜증날 만도 해 오늘은 그냥 푹 쉬어", vals: {}, followup: true },
    ]);
    const m = new Map(src.map((x) => [x.id, x]));
    expect(ruleDraft(src).map((x) => x.text)).toEqual(["몰라 오늘 진짜 힘들었다 짜증났다.", "친구라면 「진짜 힘들었겠다 짜증날 만도 해 오늘은 그냥 푹 쉬어」라고 해 줬을 거다."]);
    expect(checkSentence({ text: "친구라면 「진짜 힘들었겠다 짜증날 만도 해 오늘은 그냥 푹 쉬어」라고 해 줬을 거다.", refs: ["a8"] }, m).ok).toBe(true);
    // 뜻을 바꿔 옮긴 모델 문장은 버린다
    expect(checkSentence({ text: "진짜 힘들었다, 짜증날 만도 해.", refs: ["a8"] }, m).why).toBe("거리두기 답의 꼴");
    expect(checkSentence({ text: "「진짜 힘들었겠다」라는 말을 화자 1이 했다.", refs: ["a8"] }, m).ok).toBe(false);
  });
  it("저녁에 쓸 답이 없으면 아침 답이라도 쓴다(답한 날엔 초안)", () => {
    const src = answerSources([
      { id: 1, slot: "morning", qid: "m07_done_one", q: "q", answer: "아이 수영 강습", vals: {}, followup: false },
      { id: 2, slot: "evening", qid: "e13_feeling_word", q: "q", answer: "몰라", vals: {}, followup: false },
    ]);
    expect(src.map((x) => x.id)).toEqual(["a1"]);
  });
});

describe("알게 된 것 후보", () => {
  it("분모를 쓰고, 데이터가 모자라면 만들지 않는다", () => {
    expect(weeklyCandidates([{ day: "2026-12-14", qid: "m06_energy", answer: "5" }], new Set())).toEqual([]);
    // 요일: 답한 날 6일 이상·견줄 요일마다 3일 이상. 운동한 날 기분: 운동 안 한 날과 견준다(O-29 Fable 판정)
    const rows = [
      { day: "2026-11-16", qid: "m06_energy", answer: "4" },
      { day: "2026-11-23", qid: "m06_energy", answer: "4" },
      { day: "2026-11-30", qid: "m06_energy", answer: "3" },
      { day: "2026-11-19", qid: "m06_energy", answer: "7" },
      { day: "2026-11-26", qid: "m06_energy", answer: "8" },
      { day: "2026-12-03", qid: "m06_energy", answer: "7" },
      { day: "2026-12-14", qid: "e13_feeling_word", answer: "홀가분" },
      { day: "2026-12-16", qid: "e13_feeling_word", answer: "홀가분" },
      { day: "2026-12-18", qid: "e13_feeling_word", answer: "지침" },
      { day: "2026-12-15", qid: "e13_feeling_word", answer: "지침" },
      { day: "2026-12-17", qid: "e13_feeling_word", answer: "홀가분" },
      { day: "2026-12-19", qid: "e13_feeling_word", answer: "지침" },
    ];
    const c = weeklyCandidates(rows, new Set(["2026-12-14", "2026-12-16", "2026-12-18"]));
    expect(c.find((x) => x.key.startsWith("energy-low"))).toMatchObject({ text: expect.stringContaining("월요일"), basis: expect.stringContaining("월요일 3일") });
    expect(c.find((x) => x.key.startsWith("mood-workout"))).toMatchObject({ sensitive: true, basis: "운동한 날 3일 가운데 2일, 운동 안 한 날 3일 가운데 1일" });
    // 두 날뿐인 요일은 말하지 않는다
    expect(weeklyCandidates(rows.slice(1), new Set()).find((x) => x.key.startsWith("energy-low"))).toBeUndefined();
    // 운동 안 한 날이 모자라면 견줄 수 없어 만들지 않는다
    expect(weeklyCandidates(rows.slice(0, 9), new Set(["2026-12-14", "2026-12-16", "2026-12-18"])).find((x) => x.key.startsWith("mood-workout"))).toBeUndefined();
    // 낱말 세기 후보는 없다
    expect(c.some((x) => x.key.startsWith("good-word"))).toBe(false);
  });
});
