// 매일 질문 화면 시험(O-29): 오늘 자리(질문·고르기·점수·받아쓰기·건너뛰기·위기 안내·초안 줄·알게 된 것), 연속 기록이 없는지,
// 일기 초안 편집(출처 표시·인용 표시·글자 수·확정 버튼). DOM 없이 renderToStaticMarkup. 자료는 지어낸 것.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { currentAsk, slotOf, type DailyAsk, type DailyView, type DiaryDraft } from "./daily-api.ts";
import { DailyCardBody, type DailyActions } from "./daily-card.tsx";
import { DiaryDraftBody } from "./diary-draft.tsx";

const noop: DailyActions = { answer: () => {}, skip: () => {}, accept: () => {}, reject: () => {} };
const ask = (o: Partial<DailyAsk>): DailyAsk => ({
  id: 1,
  kind: "question",
  qid: "e13_feeling_word",
  text: "오늘 기분에 가장 가까운 말은요?",
  form: "choice",
  choices: ["홀가분", "뿌듯", "평온", "들뜸", "지침", "답답"],
  source: null,
  status: "open",
  answer: null,
  reflection: null,
  parentId: null,
  closed: null,
  ...o,
});
const view = (o: Partial<DailyView>): DailyView => ({
  day: "2026-12-14",
  eveningDay: "2026-12-14",
  settings: { morning: "08:00", evening: "21:00", mode: "on" },
  mode: "on",
  morning: [],
  evening: [],
  eveningAt: "21:00",
  why: null,
  crisis: null,
  draft: null,
  insights: [],
  ...o,
});
const html = (v: DailyView) => renderToStaticMarkup(<DailyCardBody view={v} act={noop} />);

describe("매일 질문 자리", () => {
  it("아무것도 없으면 그리지 않는다", () => {
    expect(html(view({}))).toBe("");
  });

  it("저녁: 답한 질문은 작게(답 — 반영), 지금 질문은 크게 보기와 함께, 남은 수만", () => {
    const v = view({
      evening: [
        ask({ id: 1, status: "answered", answer: "홀가분", reflection: "「홀가분」, 그렇게 적어 둘게요." }),
        ask({ id: 2, qid: "e27_good_thing", text: "오늘 잘된 일 하나와 그게 잘된 까닭은요?", form: "short", choices: [] }),
        ask({ id: 3, qid: "e36_meal", text: "식사 기록에 오늘 점심 김치찌개가 있어요. 그중 기억에 남는 건요?", source: "식사 기록 · 오늘" }),
      ],
    });
    expect(slotOf(v)).toBe("evening");
    expect(currentAsk(v.evening)?.id).toBe(2);
    const h = html(v);
    expect(h).toContain("저녁 질문");
    expect(h).toContain(" — 「홀가분」, 그렇게 적어 둘게요.");
    expect(h).toContain("오늘 잘된 일 하나와 그게 잘된 까닭은요?");
    expect(h).toContain("이어서 1개 더");
    expect(h).toContain("건너뛰기");
    expect(h).toContain('class="daily-answer"');
    expect(h).not.toMatch(/연속|일째|놓친|streak/);
  });

  it("답한 줄에 「고치기」, 고친 답은 「고침」, 위기로 닫힌 답은 고치지 않는다(O-29 판정)", () => {
    const act: DailyActions = { ...noop, edit: () => {}, undoCrisis: () => {}, pass: () => {} };
    const v = view({ evening: [ask({ id: 1, status: "answered", answer: "홀가분", edited: true }), ask({ id: 2, status: "answered", answer: "x", closed: "crisis" })] });
    const h = renderToStaticMarkup(<DailyCardBody view={v} act={act} />);
    expect(h).toContain('data-edit="1"');
    expect(h).not.toContain('data-edit="2"');
    expect(h).toContain("· 고침");
  });

  it("거리두기 질문은 도움말을 질문과 따로 한 줄로", () => {
    const h = html(view({ evening: [ask({ id: 5, qid: "e28_distancing", text: "힘든 하루였네요. 친구가 오늘 같은 날을 보냈다면 뭐라고 해 주겠어요?", form: "short", choices: [], hint: "한 줄이면 충분해요." })] }));
    expect(h).toMatch(/class="t-caption daily-ask__hint">한 줄이면 충분해요\.</);
    expect(h).not.toContain("data-choices");
  });

  it("위기 안내: 119 와 「그런 뜻이 아니었어요」, 알게 된 것에 「넘김」", () => {
    const act: DailyActions = { ...noop, edit: () => {}, undoCrisis: () => {}, pass: () => {} };
    const h = renderToStaticMarkup(
      <DailyCardBody
        view={view({
          crisis: ["말해 줘서 고마워요.", "지금 위급하면 119 에 전화해 주세요."],
          crisisDay: "2026-12-14",
          insights: [{ id: 3, week: "2026-12-14", key: "k", text: "t", basis: "b", sensitive: false, status: "proposed" }],
        })}
        act={act}
      />,
    );
    expect(h).toContain('href="tel:119"');
    expect(h).toContain("그런 뜻이 아니었어요");
    expect(h).toContain("data-crisis-chat");
    expect(h).toContain("넘김");
  });

  it("글 질문도 그날 보기와 「다른 것 — 직접 쓰기」 칸을 같이 둔다", () => {
    const h = html(view({ evening: [ask({ id: 2, qid: "e27_good_thing", text: "오늘 잘된 일 하나는요?", form: "choice", choices: ["5.2km 러닝", "주간 회의", "일이 잘 풀렸다"] })] }));
    expect(h).toContain("data-choices");
    expect(h).toContain("5.2km 러닝");
    expect(h).toContain('placeholder="다른 것 — 직접 쓰기"');
  });

  it("점수 질문은 0–10 열한 칸, 출처 한 줄", () => {
    const h = html(view({ morning: [ask({ qid: "m06_energy", form: "scale", choices: [], text: "10은 가장 가뿐한 아침…몇 점이에요?", source: "기록 · 어제" })] }));
    expect((h.match(/daily-scale__n/g) ?? []).length).toBe(11);
    expect(h).toContain("출처 · 기록 · 어제");
    expect(h).toContain("아침 질문");
  });

  it("위기 안내는 번호와 전화 링크, 초안 줄·알게 된 것(민감 후보는 묻는 말)", () => {
    const h = html(
      view({
        crisis: ["말해 줘서 고마워요. 오늘은 질문을 여기서 멈출게요.", "자살예방상담전화 109, 정신건강위기상담 1577-0199 는 24시간 받아요."],
        draft: { day: "2026-12-13", status: "draft", chars: 212, sentences: 6, quotes: 1, preview: "" },
        insights: [{ id: 5, week: "2026-12-14", key: "mood-workout-홀가분", text: "운동한 날엔 기분 답이 '홀가분'인 날이 많았어요.", basis: "운동하고 기분을 답한 3일 가운데 2일", sensitive: true, status: "proposed" }],
      }),
    );
    expect(h).toContain('href="tel:109"');
    expect(h).toContain("1577-0199");
    expect(h).toContain('href="#/today/diary/2026-12-13"');
    expect(h).toContain("212자 · 들은 말 1개");
    expect(h).toContain("이런 게 보이는데, 적어 둘까요?");
    expect(h).toContain("운동하고 기분을 답한 3일 가운데 2일");
  });
});

describe("일기 초안 편집", () => {
  const draft: DiaryDraft = {
    day: "2026-12-14",
    status: "draft",
    sentences: [
      { text: "오늘 하루는 회의만 하다 끝났다.", src: "answer", refs: ["a5"], quote: false },
      { text: "운동 기록: 테니스 60분.", src: "record", refs: ["r1"], quote: false },
      { text: "들은 말: 「발표는 제가 먼저 할게요」.", src: "heard", refs: ["q1"], quote: true },
    ],
    sources: [{ id: "a5", kind: "answer", label: "저녁 질문", text: "회의만 하다 끝났다", q: "오늘 하루를 한 줄로 쓰면요?" }],
    mood: "😌",
    note: null,
    by: "rules",
    diaryId: null,
    maxChars: 600,
    maxQuotes: 2,
  };
  it("문장마다 출처, 인용 표시, 글자 수·들은 말 수, 확정 버튼", () => {
    const h = renderToStaticMarkup(<DiaryDraftBody draft={draft} />);
    expect(h).toContain("내 답");
    expect(h).toContain("기록");
    expect(h).toContain("들은 대화");
    expect(h).toContain("인용");
    expect(h).toMatch(/\d+자 · 들은 말 1개/);
    expect(h).toContain("확정해서 일기에 넣기");
    expect(h).toContain('aria-pressed="true"');
    expect(h).toContain("재료 · 초안이 기댄 것");
  });
  it("확정한 초안은 고칠 수 없고 기록으로 가는 링크", () => {
    const h = renderToStaticMarkup(<DiaryDraftBody draft={{ ...draft, status: "confirmed", diaryId: 9 }} />);
    expect(h).not.toContain("확정해서 일기에 넣기");
    expect(h).toContain("#/records/words");
  });
});
