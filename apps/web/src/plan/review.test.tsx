// 돌아보기(D2-2, docs/design.md §5.2) 받아들임: 전체 화면 지면, 위에 4칸 눈금, 네 걸음 ① 한 것(OTTO 초안을 편지처럼, 고칠 수 있음)
// ② 못 이룬 목표마다 「이어가기 · 줄이기 · 내려놓기」(OTTO 권함은 점선 밑줄) ③ 다음 ④ 알게 된 것(누르면 「기억함」), 끝에 주 단추 「이대로 닫기」.
// 중간 보기(기간 마지막 날 전)에는 낱말이 흐리게 놓이고 고르기·닫기가 없다. 안 끝낸 지난 기간 링크, 보관 권함은 보관 API 한 번. 자료는 모두 가짜.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PlanSpace } from "./plan-view.tsx";
import type { MissedGoal, PendingReview, Review, ReviewApi, ReviewLevel } from "./review-api.ts";
import { endsWithBatchim, glueParticles, letterOf, letterTo, parseProgress, parseShrink, periodWord, reachedGoal, ReviewBody, reviewActions, type ArchivedMap, type ReviewActions, type ShrinkMap } from "./review-view.tsx";

const missed = (id: string, text: string, o: Partial<MissedGoal> = {}): MissedGoal => ({
  id,
  text,
  progress: "1/4",
  measurable: true,
  current: 1,
  target: 4,
  recommend: "shrink",
  why: "지금 속도로는 3번쯤이에요.",
  shrinkTo: 3,
  choices: ["carry", "shrink", "drop"],
  decided: null,
  ...o,
});

function review(level: ReviewLevel, o: Partial<Review> = {}, draft: Partial<Review["draft"]> = {}): Review {
  return {
    id: 7,
    level,
    periodStart: level === "week" ? "2026-12-07" : "2026-12-01",
    periodEnd: level === "week" ? "2026-12-13" : "2026-12-31",
    title: level === "week" ? "이번 주 돌아보기" : "이번 달 돌아보기",
    status: "draft",
    draft: {
      level,
      period: { start: "2026-12-07", end: "2026-12-13" },
      done: { goals: [{ id: "g9", text: "책 한 권 읽기", progress: "1/1" }], todos: 3, todoTitles: [], records: [{ source: "workout", label: "운동", count: 1 }] },
      missed: [missed("g1", "운동 4번"), missed("g2", "일기 5번", { recommend: "carry", shrinkTo: 4, target: 5 }), missed("g3", "방 정리", { measurable: false, recommend: "carry", choices: ["carry", "drop"], shrinkTo: null, target: null, progress: "체크 전" })],
      next: [{ fromId: "g1", text: "운동 3번", choice: "shrink", target: 3 }],
      learnings: [{ key: "l1234abcd", text: "화요일에 가장 많이 끝냈어요.", factId: null }],
      untouched: { flagged: true, todos: 2, records: 1, touched: 0, upperGoals: 2, line: "이번 주 한 일이 어느 달 목표에도 닿지 않았어요." },
      archive: [],
      body: "",
      ...draft,
    },
    note: "",
    decisions: { goals: {}, learnings: {} },
    createdAt: "2026-12-08T00:00:00.000Z",
    updatedAt: "2026-12-08T00:00:00.000Z",
    doneAt: null,
    ...o,
  };
}

function setup(r: Review) {
  const api = {
    decide: vi.fn(async () => ({ review: r })),
    saveLearning: vi.fn(async () => ({ review: r })),
    finish: vi.fn(async () => ({ review: { ...r, status: "done" as const } })),
    archiveProject: vi.fn(async () => ({})),
  };
  const s = { review: r as Review | null, shrink: {} as ShrinkMap, note: "", archived: {} as ArchivedMap };
  const onError = vi.fn();
  const act: ReviewActions = reviewActions(api, {
    get: () => s,
    setReview: (x) => (s.review = x),
    setShrink: (m) => (s.shrink = m),
    setNote: (t) => (s.note = t),
    setArchived: (m) => (s.archived = m),
    setBusy: () => {},
    onError,
  });
  return { api, s, act, onError };
}

const TODAY = "2026-12-09";
const html = (r: Review, step = 0, more: { shrink?: ShrinkMap; note?: string; pending?: PendingReview[]; archived?: ArchivedMap; writing?: boolean; today?: string } = {}) =>
  renderToStaticMarkup(
    <ReviewBody review={r} shrink={more.shrink ?? {}} note={more.note ?? ""} act={setup(r).act} ui={{ step, writing: !!more.writing }} today={more.today ?? TODAY} {...(more.pending ? { pending: more.pending } : {})} {...(more.archived ? { archived: more.archived } : {})} />,
  );
const row = (h: string, id: string) => h.slice(h.indexOf(`data-missed="${id}"`), h.indexOf("</li>", h.indexOf(`data-missed="${id}"`)));

describe("돌아보기 — 그리기", () => {
  it("전체 화면 지면 + 4칸 눈금, ① 한 것은 OTTO 초안을 편지처럼(머리·서명) 놓고 고칠 수 있다", () => {
    const r = review("week", { early: false, daysLeft: 0 }, { body: "이번 주 한 것: 이룬 목표 1개, 끝낸 할 일 3개." });
    const h = html(r, 0, { today: "2026-12-13" });
    expect(h).toContain('class="plan-full"');
    expect(h.match(/plan-ticks__tick/g)?.length).toBeGreaterThanOrEqual(4);
    expect(h).toContain('aria-current="step"');
    expect(h).toContain("data-letter");
    expect(h).toContain("12월 둘째 주에게");
    // 편지는 OTTO 가 문장으로 쓴다(core 규칙 글의 쌍점 나열을 그대로 놓지 않는다)
    // 짧은 「…」+조사는 줄바꿈 없는 한 덩어리 — 조사가 줄 머리에 혼자 오지 않는다
    expect(h).toContain('<p class="t-lead"><span class="plan-letter__glue">「책 한 권 읽기」를</span> 이뤘어요.</p>');
    expect(h).toContain('<span class="plan-letter__glue">「운동 4번」은</span> 셋 모자랐어요.');
    expect(h).toContain('<span class="plan-letter__glue">「방 정리」는</span> 끝내지 못했어요.');
    expect(h).not.toContain("한 것:");
    expect(h).toContain("OTTO");
    expect(h).toContain("고치기");
    expect(h).toContain("책 한 권 읽기");
    // 고치는 중이면 명조 글쓰기 칸, 내가 고친 글이 편지가 된다
    const w = html(r, 0, { writing: true, note: "내가 다시 쓴 편지" });
    expect(w).toContain("<textarea");
    expect(w).toContain("내가 다시 쓴 편지");
    expect(letterTo(review("month"))).toBe("12월에게");
    // 그 달 1일이 든 주가 첫째 주: 11.30–12.6 은 12월 첫째 주
    expect(letterTo(review("week", { periodStart: "2026-11-30", periodEnd: "2026-12-06" }))).toBe("12월 첫째 주에게");
    expect(letterTo(review("week", { periodStart: "2026-11-23", periodEnd: "2026-11-29" }))).toBe("11월 다섯째 주에게"); // 11.1(일)이 든 10.26–11.1 이 11월 첫째 주
  });

  it("② 못 이룬 목표마다 「이어가기 · 줄이기 · 내려놓기」 낱말, OTTO 권함은 점선(suggested), 셀 수 없으면 줄이기 없음", () => {
    const h = html(review("week"), 1);
    const g1 = row(h, "g1");
    for (const w of ["이어가기", "줄이기", "내려놓기"]) expect(g1).toContain(w);
    expect(g1).toMatch(/d-word--suggested"[^>]*aria-label="줄이기\(OTTO 권함\)"/);
    expect(row(h, "g2")).toMatch(/d-word--suggested"[^>]*aria-label="이어가기\(OTTO 권함\)"/);
    expect(row(h, "g3")).not.toContain("줄이기");
    expect(h).not.toContain("d-button"); // 주 단추는 끝 걸음에만
  });

  it("③ 다음 목표와 안 닿은 것 한 마디, 달이면 보관 권함, ④ 알게 된 것 + 주 단추 「이대로 닫기」", () => {
    const n = html(review("week"), 2);
    expect(n).toContain('data-next="g1"');
    expect(n).toContain("운동 3번");
    expect(n).toContain("data-untouched");
    const archive = [{ projectId: "p1", name: "가짜 프로젝트", quietDays: 41, lastActiveAt: null }];
    expect(html(review("month", {}, { archive }), 2)).toContain('data-archive="p1"');
    expect(html(review("week", {}, { archive }), 2)).not.toContain("data-archive");
    const l = html(review("week"), 3);
    expect(l).toContain("화요일에 가장 많이 끝냈어요.");
    expect(l).toContain("기억하기");
    expect(l).toContain("이대로 닫기");
    expect(l.match(/class="d-button/g)).toHaveLength(1);
  });

  it("줄이기 칸·고른 것·기억함·끝난 돌아보기", () => {
    expect(html(review("week"), 1, { shrink: { g1: "3" } })).toContain('data-shrink="g1"');
    const r = review("week", { decisions: { goals: {}, learnings: { l1234abcd: { factId: 1, text: "x" } } } }, { missed: [missed("g1", "운동 4번", { decided: { choice: "drop", nextId: null, at: "x" } })] });
    expect(html(r, 1)).toContain('data-decided="drop"');
    expect(html(r, 1)).toContain("내려놓았어요");
    expect(html(r, 3)).toContain("기억함");
    const d = html(review("week", { status: "done", note: "수고했어" }), 3);
    expect(d).toContain("data-finished");
    expect(d).toContain("수고했어");
    expect(d).not.toContain("이대로 닫기");
  });
});

describe("돌아보기 화면 — 단추 일", () => {
  it("내려놓기를 누르면 고르기 API 를 부르고, 이어가기도 그렇다", async () => {
    const { api, act } = setup(review("week"));
    await act.choose(missed("g1", "운동 4번"), "drop");
    expect(api.decide).toHaveBeenCalledWith(7, "g1", "drop");
    await act.choose(missed("g2", "일기"), "carry");
    expect(api.decide).toHaveBeenLastCalledWith(7, "g2", "carry");
  });

  it("줄이기는 칸을 열어 기본값을 보이고, 줄인 값을 넣은 뒤에야 API 를 부른다", async () => {
    const { api, s, act } = setup(review("week"));
    const g = missed("g1", "운동 4번");
    act.openShrink(g);
    expect(s.shrink).toEqual({ g1: "3" });
    expect(api.decide).not.toHaveBeenCalled();
    act.setShrink("g1", "2");
    await act.shrink(g);
    expect(api.decide).toHaveBeenCalledWith(7, "g1", "shrink", 2);
    expect(s.shrink).toEqual({});
  });

  it("줄인 값이 잘못이면(목표 이상·0·글) API 를 부르지 않는다", async () => {
    const { api, act } = setup(review("week"));
    const g = missed("g1", "운동 4번");
    for (const bad of ["4", "0", "abc", ""]) {
      act.setShrink("g1", bad);
      await act.shrink(g);
    }
    expect(api.decide).not.toHaveBeenCalled();
    expect(parseShrink("3", g)).toBe(3);
    expect(parseShrink("5", g)).toBeNull();
  });

  it("알게 된 것 저장 단추가 저장 API 를 부른다", async () => {
    const { api, act } = setup(review("week"));
    await act.saveLearning("l1234abcd");
    expect(api.saveLearning).toHaveBeenCalledWith(7, "l1234abcd");
  });

  it("한두 마디를 넣고 끝내기를 누르면 완료 API 에 마디가 실린다, 비면 마디 없이", async () => {
    const a = setup(review("week"));
    a.act.setNote("  이번 주는 바빴어  ");
    await a.act.finish();
    expect(a.api.finish).toHaveBeenCalledWith(7, "이번 주는 바빴어");
    expect(a.s.review?.status).toBe("done");
    const b = setup(review("week"));
    await b.act.finish();
    expect(b.api.finish).toHaveBeenCalledWith(7, undefined);
  });

  it("끝난 돌아보기에는 API 를 부르지 않고, 실패하면 onError 로 간다", async () => {
    const done = setup(review("week", { status: "done" }));
    await done.act.choose(missed("g1", "x"), "drop");
    await done.act.finish();
    expect(done.api.decide).not.toHaveBeenCalled();
    expect(done.api.finish).not.toHaveBeenCalled();
    const bad = setup(review("week"));
    bad.api.decide.mockRejectedValueOnce(new Error("409"));
    await bad.act.choose(missed("g1", "x"), "drop");
    expect(bad.onError).toHaveBeenCalledTimes(1);
  });
});

describe("돌아보기 주소", () => {
  it("#/plan/review/<level>/<시작일> 은 돌아보기 지면을 연다", () => {
    const api = { open: vi.fn(), decide: vi.fn(), saveLearning: vi.fn(), finish: vi.fn(), archiveProject: vi.fn() } satisfies ReviewApi;
    expect(api.open).not.toHaveBeenCalled(); // 정적 그림에서는 effect 가 안 돈다
    expect(renderToStaticMarkup(<PlanSpace path={["review", "month", "2026-12-01"]} />)).toContain('aria-label="돌아보기"');
  });
});

describe("G3-1 중간 보기·지난 기간·보관", () => {
  const early = (level: ReviewLevel = "week") =>
    review(
      level,
      { early: true, daysLeft: 4 },
      { early: true, daysLeft: 4, next: [], learnings: [], missed: [missed("g1", "운동 4번", { recommend: "carry", why: "1/4 — 아직 4일 남았어요.", choices: [], shrinkTo: null })] },
    );

  it("중간 보기: 눈썹 글에 남은 날, 낱말은 흐리게(권함 점선은 보임), 닫기 없음", () => {
    const h = html(early());
    expect(h).toContain("나흘 남음, 미리 보기");
    const m = html(early(), 1);
    expect(row(m, "g1")).toMatch(/disabled=""/);
    expect(row(m, "g1")).toContain("d-word--suggested");
    expect(m).toContain("일요일 저녁에 고를 수 있어요");
    expect(html(early(), 3)).not.toContain("이대로 닫기");
    expect(html(early(), 3)).toContain("계획으로");
    expect(html(review("week", { early: false, daysLeft: 0 }), 3)).toContain("이대로 닫기");
  });

  it("중간 보기에서는 단추 일이 API 를 부르지 않는다", async () => {
    const { api, act } = setup(early());
    await act.choose(missed("g1", "운동 4번"), "drop");
    await act.finish();
    await act.saveLearning("l1234abcd");
    expect(api.decide).not.toHaveBeenCalled();
    expect(api.finish).not.toHaveBeenCalled();
    expect(api.saveLearning).not.toHaveBeenCalled();
  });

  it("안 끝낸 지난 주·달이 있으면 마무리하기 링크가 그려진다", () => {
    const pending: PendingReview[] = [
      { level: "week", periodStart: "2026-11-30", periodEnd: "2026-12-06", url: "/#/plan/review/week/2026-11-30" },
      { level: "month", periodStart: "2026-11-01", periodEnd: "2026-11-30", url: "/#/plan/review/month/2026-11-01" },
    ];
    const h = html(early(), 0, { pending });
    expect(h).toContain('href="#/plan/review/week/2026-11-30"');
    expect(h).toContain("지난 주 돌아보기 마무리하기");
    expect(h).toContain('href="#/plan/review/month/2026-11-01"');
    expect(h).toContain("지난 달 돌아보기 마무리하기");
    expect(html(early())).not.toContain("마무리하기");
  });

  it("보관 권함 줄마다 「보관」 단추, 누르면 보관 API 를 한 번 부르고 「보관했어요」", async () => {
    const archive = [
      { projectId: "p1", name: "가짜 프로젝트", quietDays: 41, lastActiveAt: null },
      { projectId: "p2", name: "가짜 실험", quietDays: 33, lastActiveAt: null },
    ];
    const r = review("month", { early: true, daysLeft: 20 }, { archive, early: true, daysLeft: 20 });
    const h = html(r, 2);
    expect(h.match(/>보관</g)).toHaveLength(2);
    const { api, s, act } = setup(r);
    await act.archive("p1");
    await act.archive("p1");
    expect(api.archiveProject).toHaveBeenCalledTimes(1);
    expect(api.archiveProject).toHaveBeenCalledWith("p1");
    expect(s.archived).toEqual({ p1: true });
    const after = html(r, 2, { archived: s.archived });
    expect(after).toContain("보관했어요");
    expect(after.match(/>보관</g)).toHaveLength(1);
  });
});

describe("D2-2 다듬기 — 편지·지난 주·걸음 이름", () => {
  it("중간 보기 편지는 「N일 남았어요」로 시작하는 문장이고 쌍점 나열·「0개」·caption 숫자 되풀이가 없다", () => {
    const r = review(
      "week",
      { early: true, daysLeft: 4 },
      {
        early: true,
        daysLeft: 4,
        done: { goals: [], todos: 6, todoTitles: [], records: [{ source: "workout", label: "운동", count: 2 }, { source: "diary", label: "일기", count: 2 }] },
        missed: [missed("g1", "러닝 3번", { current: 1, target: 3, unit: "번" }), missed("g2", "일기 5편 쓰기", { current: 2, target: 5, unit: "편" })],
        body: "중간 보기: 이번 주는 아직 4일 남았어요.\n이번 주 한 것: 이룬 목표 0개, 끝낸 할 일 6개.",
      },
    );
    const letter = letterOf(r, TODAY);
    expect(letter.split("\n")[0]).toMatch(/^나흘 남았어요\./);
    expect(letter).toContain("「러닝 3번」은 두 번 남았어요.");
    expect(letter).toContain("「일기 5편 쓰기」는 세 편 남았어요.");
    expect(letter).toContain("일요일 저녁에 같이 돌아봐요.");
    expect(letter).not.toMatch(/:|0개|중간 보기|6/);
    const h = html(r);
    expect(h).toContain("끝낸 할 일 6 · 운동 2 · 일기 2"); // 숫자는 caption 줄에만
  });

  it("지난 주는 「지난 주 돌아보기」, ④ 빈 문장도 지난 주, 뒤로 낱말은 걸음 이름 그대로(「← 다음 목표」)", () => {
    const r = review("week", { periodStart: "2026-11-30", periodEnd: "2026-12-06", early: false, daysLeft: 0 }, { learnings: [] });
    expect(periodWord(r, TODAY)).toBe("지난 주");
    expect(periodWord(review("week"), TODAY)).toBe("이번 주");
    expect(periodWord(review("week", { periodStart: "2026-11-16", periodEnd: "2026-11-22" }), TODAY)).toBe("그 주");
    expect(html(r)).toContain("지난 주 돌아보기 · 11.30 – 12.6");
    const last = html(r, 3);
    expect(last).toContain("지난 주에 OTTO 가 짚은 것은 아직 없어요.");
    expect(last).toContain("← 다음 목표");
    expect(html(r, 1)).toContain("다음 목표 →");
  });

  it("받침: 끝 괄호 덧말을 떼고, 숫자는 읽는 소리로", () => {
    expect(endsWithBatchim("러닝 3번(한 번은 10km)")).toBe(true);
    expect(endsWithBatchim("일기 5편 쓰기")).toBe(false);
    expect(endsWithBatchim("러닝 10")).toBe(true);
    expect(endsWithBatchim("책 2")).toBe(false);
  });
});

describe("J4-2 — 편지와 표가 같은 말, 조사 줄바꿈", () => {
  const week = (goals: Review["draft"]["done"]["goals"]) =>
    review("week", { periodStart: "2026-11-30", periodEnd: "2026-12-06" }, { done: { goals, todos: 4, todoTitles: [], records: [] }, missed: [] });

  it("2/3 은 이룬 것이 아님 — 편지에 「이뤘어요」로 쓰지 않고 표에서도 솔색이 아니다", () => {
    const r = week([
      { id: "g1", text: "러닝 3번", progress: "2/3" },
      { id: "g2", text: "일기 5편", progress: "5/5" },
    ]);
    const letter = letterOf(r, TODAY);
    expect(letter).toContain("「일기 5편」을 이뤘어요.");
    expect(letter).not.toMatch(/「러닝 3번」[^.]*이뤘어요/);
    expect(letter).toContain("「러닝 3번」은 한 번 모자란 채로 끝냈어요.");
    const h = html(r);
    const fact = (id: string) => h.slice(h.indexOf(`data-done-goal="${id}"`), h.indexOf("</p>", h.indexOf(`data-done-goal="${id}"`)));
    expect(fact("g1")).not.toContain("plan-rv-fact__num--reached");
    expect(fact("g1")).not.toContain("data-reached");
    expect(fact("g2")).toContain("plan-rv-fact__num--reached");
  });

  it("이룸 판단: 센 값 ≥ 목표값, 체크(끝냄)·원(상한일 수 있음)은 core 판단", () => {
    expect(reachedGoal({ progress: "3/3" })).toBe(true);
    expect(reachedGoal({ progress: "4/3" })).toBe(true);
    expect(reachedGoal({ progress: "2/3" })).toBe(false);
    expect(reachedGoal({ progress: "38.2/40km" })).toBe(false);
    expect(reachedGoal({ progress: "74.2/70km" })).toBe(true);
    expect(reachedGoal({ progress: "끝냄" })).toBe(true);
    expect(reachedGoal({ progress: "320,000/400,000원" })).toBe(true);
    expect(parseProgress("12,000/300,000원")).toEqual({ current: 12000, target: 300000, unit: "원" });
    expect(parseProgress("?/2")).toBeNull();
    const km = letterOf(week([{ id: "g1", text: "러닝 40km", progress: "32.5/40km" }]), TODAY);
    expect(km).toContain("「러닝 40km」는 7.5km 모자란 채로 끝냈어요.");
    expect(km).not.toContain("이뤘어요");
  });

  it("짧은 「…」+조사는 통째로, 긴 것은 낫표 안 마지막 낱말 + 」 + 조사만 한 덩어리", () => {
    expect(glueParticles("「책 한 권 끝내기」를 이뤘어요.")).toEqual([
      { text: "「책 한 권 끝내기」를", glue: true },
      { text: " 이뤘어요.", glue: false },
    ]);
    expect(glueParticles("그래서 「아주 길게 늘여 쓴 목표 문장 하나」는 남았어요.")).toEqual([
      { text: "그래서 「아주 길게 늘여 쓴 목표 문장 ", glue: false },
      { text: "하나」는", glue: true },
      { text: " 남았어요.", glue: false },
    ]);
    expect(glueParticles("「러닝」과 「책」은").filter((x) => x.glue).map((x) => x.text)).toEqual(["「러닝」과", "「책」은"]);
    expect(glueParticles("그냥 문장")).toEqual([{ text: "그냥 문장", glue: false }]);
    // 이어 붙이면 원래 글 그대로
    const t = "「일기 7편」은 다섯 편 모자랐어요. 「러닝 40km」는 2.1km 모자랐어요.";
    expect(glueParticles(t).map((x) => x.text).join("")).toBe(t);
  });
});

describe("영어판(O-51 ②-2b) — 편지와 지면", () => {
  it("영어 편지는 조사·고유어 없이 영어 문장, 목표 글만 따온다. 지면 글에도 목표 글 밖 한글이 없다", async () => {
    const { setLanguage } = await import("@otto/shared/i18n");
    const { addBundle } = await import("../i18n.ts");
    addBundle("en", (await import("@otto/shared/i18n/en/all-web")).default);
    setLanguage("en");
    try {
      const r = review(
        "week",
        { early: true, daysLeft: 4 },
        { early: true, daysLeft: 4, missed: [missed("g1", "run", { current: 1, target: 3, unit: "" }), missed("g2", "journal", { current: 2, target: 5, unit: "entries" })] },
      );
      const letter = letterOf(r, TODAY);
      expect(letter.split("\n")[0]).toBe("4 days to go. You reached “책 한 권 읽기”.");
      expect(letter).toContain("“run” has 2 to go. “journal” has 3 entries to go.");
      expect(letter).toContain("Let's look back together Sunday evening.");
      expect(letterTo(review("week", { periodStart: "2026-11-30", periodEnd: "2026-12-06" }))).toBe("Dear first week of December,");
      for (const step of [0, 1, 2, 3]) {
        const h = html(review("week", { early: false, daysLeft: 0 }), step)
          .replace(/<!-- -->/g, "")
          .replace(/<[^>]+>/g, " ")
          .replace(/책 한 권 읽기|운동 4번|일기 5번|방 정리|운동 3번|운동|체크 전|지금 속도로는 3번쯤이에요\.|화요일에 가장 많이 끝냈어요\.|이번 주 한 일이 어느 달 목표에도 닿지 않았어요\./g, "");
        expect(h).not.toMatch(/[가-힣]/);
      }
    } finally {
      setLanguage("ko");
    }
  });
});
