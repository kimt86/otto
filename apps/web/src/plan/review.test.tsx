// 돌아보기(D2-2, docs/design.md §5.2) 받아들임: 전체 화면 지면, 위에 4칸 눈금, 네 걸음 ① 한 것(OTTO 초안을 편지처럼, 고칠 수 있음)
// ② 못 이룬 목표마다 「이어가기 · 줄이기 · 내려놓기」(OTTO 권함은 점선 밑줄) ③ 다음 ④ 알게 된 것(누르면 「기억함」), 끝에 주 단추 「이대로 닫기」.
// 중간 보기(기간 마지막 날 전)에는 낱말이 흐리게 놓이고 고르기·닫기가 없다. 안 끝낸 지난 기간 링크, 보관 권함은 보관 API 한 번. 자료는 모두 가짜.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PlanSpace } from "./plan-view.tsx";
import type { MissedGoal, PendingReview, Review, ReviewApi, ReviewLevel } from "./review-api.ts";
import { letterTo, parseShrink, ReviewBody, reviewActions, type ArchivedMap, type ReviewActions, type ShrinkMap } from "./review-view.tsx";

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

const html = (r: Review, step = 0, more: { shrink?: ShrinkMap; note?: string; pending?: PendingReview[]; archived?: ArchivedMap; writing?: boolean } = {}) =>
  renderToStaticMarkup(<ReviewBody review={r} shrink={more.shrink ?? {}} note={more.note ?? ""} act={setup(r).act} ui={{ step, writing: !!more.writing }} {...(more.pending ? { pending: more.pending } : {})} {...(more.archived ? { archived: more.archived } : {})} />);
const row = (h: string, id: string) => h.slice(h.indexOf(`data-missed="${id}"`), h.indexOf("</li>", h.indexOf(`data-missed="${id}"`)));

describe("돌아보기 — 그리기", () => {
  it("전체 화면 지면 + 4칸 눈금, ① 한 것은 OTTO 초안을 편지처럼(머리·서명) 놓고 고칠 수 있다", () => {
    const r = review("week", {}, { body: "러닝 3번을 채웠어요.\n일기는 하나 모자랐어요." });
    const h = html(r);
    expect(h).toContain('class="plan-full"');
    expect(h.match(/plan-ticks__tick/g)?.length).toBeGreaterThanOrEqual(4);
    expect(h).toContain('aria-current="step"');
    expect(h).toContain("data-letter");
    expect(h).toContain("12월 둘째 주에게");
    expect(h).toContain('<p class="t-lead">러닝 3번을 채웠어요.</p>');
    expect(h).toContain("OTTO");
    expect(h).toContain("고치기");
    expect(h).toContain("책 한 권 읽기");
    // 고치는 중이면 명조 글쓰기 칸, 내가 고친 글이 편지가 된다
    const w = html(r, 0, { writing: true, note: "내가 다시 쓴 편지" });
    expect(w).toContain("<textarea");
    expect(w).toContain("내가 다시 쓴 편지");
    expect(letterTo(review("month"))).toBe("12월에게");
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
