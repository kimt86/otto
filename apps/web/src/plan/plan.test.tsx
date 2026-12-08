// 계획 탭(U36) 받아들임: 덩어리 차례 주·월·연·인생이고 주만 처음에 펼침, 목표 문장 → 세는 법 확인 줄 → 「맞아요」를 눌러야 저장,
// 주 목표 5개에 하나 더 넣으면 OTTO 한 마디가 보이지만 저장은 됨, 셀 수 없는 목표는 체크 상자·셀 수 있는 목표는 「3/4」, 인생 덩어리에 숫자 없음,
// 인터뷰에서 답하면 답 API → 다음 질문, 초안 영역·목표를 고치고 확정하면 draft PATCH 뒤 confirm API, 확정 전에는 인생 덩어리가 비어 있음.
// F1-1: 목표 줄 고치기(글 → 세는 법 다시 확인·숫자·위 목표 묶기/풀기)·내려놓기·지우기, 인생 손 고침(PUT life), 다가오는 해(2027년) 덩어리.
// DOM 이 없는 시험 환경이라 그리기는 renderToStaticMarkup, 단추 일은 planActions·interviewActions 로 본다. 자료는 모두 가짜(가짜 API — 메모리 상태).
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { TabScreen } from "../App.tsx";
import { parseHash } from "../nav.ts";
import type { ProjectBoard, ProjectView } from "../projects/projects-api.ts";
import type { ConfirmResult, CreateResult, DraftPatch, Goal, GoalPatch, InterviewView, Level, LifeInput, LifePlan, Measure, MeasureDraft, PlanApi, PlanOverview } from "./plan-api.ts";
import {
  BLOCKS,
  editParent,
  editPatch,
  editTarget,
  explainWithTarget,
  initialOpen,
  initialOpenFor,
  IDLE,
  lifeInput,
  lifeProblem,
  startEdit,
  startLifeEdit,
  type EditState,
  type LifeEdit,
  projectsByGoal,
  suggestParent,
  toggleBlock,
  withCheck,
  withTarget,
  type AddState,
} from "./plan-model.ts";
import { emptyAdd, planActions, PlanBody, planLive, PlanSpace, type AddMap, type PlanActions } from "./plan-view.tsx";
import { relayData, type DataEvent } from "../live-data.ts";
import { manualTimers } from "../test-timers.ts";
import { draftPatch, EMPTY_ANSWER, InterviewBody, interviewActions, togglePick, type AnswerState, type DraftEdit, type InterviewActions } from "./interview-view.tsx";

// ── 가짜 API(메모리) ─────────────────────────────

const PERIODS: Record<Level, { start: string; end: string }> = {
  week: { start: "2026-12-07", end: "2026-12-13" },
  month: { start: "2026-12-01", end: "2026-12-31" },
  year: { start: "2026-01-01", end: "2026-12-31" },
};
const CAPS: Record<Level, number> = { week: 5, month: 3, year: 5 };
/** 다가오는 해(가짜 오늘 2026-12-08 의 다음 해) */
const NEXT_YEAR = { start: "2027-01-01", end: "2027-12-31" };

function goal(id: string, level: Level, text: string, measure: Measure, o: Partial<Goal> = {}): Goal {
  const count = measure.source !== "check";
  return {
    id,
    level,
    periodStart: PERIODS[level].start,
    periodEnd: PERIODS[level].end,
    text,
    parentId: null,
    measure,
    explain: count ? `운동 기록 횟수, 월~일, ${measure.target}번이면 달성` : "셀 수 있는 기록이 없어 완료 체크로 확인",
    status: "active",
    doneAt: null,
    sort: 0,
    createdAt: "2026-12-07T00:00:00.000Z",
    updatedAt: "2026-12-07T00:00:00.000Z",
    progress: count ? { kind: "count", current: 0, target: measure.target, direction: "atLeast", achieved: false, over: false, text: `0/${measure.target}` } : { kind: "check", done: false },
    source: null,
    fromId: null,
    ...o,
  };
}

const workout = (target: number, period: Level = "week"): Measure => ({ source: "workout", agg: "count", period, target });

/** 가짜 계획 API. o.upcoming 이면 다음 해 목표가 없어도 다가오는 해 묶음을 준다(core: 12월이면 늘 — 시험은 있고 없음을 둘 다 본다) */
function fakePlan(goals: Goal[] = [], life: LifePlan = { direction: "", areas: [], updatedAt: null }, o: { upcoming?: boolean } = {}) {
  const s = { goals: [...goals], life, interview: null as InterviewView | null };
  let n = 0;
  const live = (g: Goal) => g.status === "active" || g.status === "done";
  const overview = (): PlanOverview => {
    const levels = {} as PlanOverview["levels"];
    for (const l of ["year", "month", "week"] as Level[]) {
      const gs = s.goals.filter((g) => g.level === l && g.periodStart === PERIODS[l].start && live(g));
      levels[l] = { level: l, period: PERIODS[l], goals: gs, cap: CAPS[l], count: gs.length, overCap: gs.length > CAPS[l] };
    }
    const next = s.goals.filter((g) => g.level === "year" && g.periodStart === NEXT_YEAR.start && live(g));
    const upcoming = next.length || o.upcoming ? { year: { level: "year" as const, period: NEXT_YEAR, goals: next, cap: CAPS.year, count: next.length, overCap: next.length > CAPS.year } } : {};
    return { date: "2026-12-08", levels, upcoming, life: s.life };
  };
  const iv = (o: Partial<InterviewView>): InterviewView => ({
    threadId: "t-iv",
    scope: "all",
    year: 2027,
    step: "areas",
    question: null,
    draft: null,
    progress: { done: 0, total: 4 },
    startedAt: "2026-12-08T00:00:00.000Z",
    updatedAt: "2026-12-08T00:00:00.000Z",
    confirmedAt: null,
    ...o,
  });
  const Q = {
    areas: { id: "q-areas", step: "areas" as const, text: "인생에서 함께 살펴볼 영역을 골라 주세요.", base: "", by: "list" as const, choices: ["건강", "일", "가족"] },
    direction: { id: "q-dir", step: "direction" as const, text: "한두 문장으로 묶으면 어떤 방향일까요?", base: "", by: "list" as const },
    goals: { id: "q-goals", step: "goals" as const, text: "2027년에 이루고 싶은 목표를 한 줄에 하나씩 적어 주세요.", base: "", by: "list" as const },
  };
  const api = {
    overview: vi.fn(async () => overview()),
    draft: vi.fn(async (text: string, level: Level): Promise<MeasureDraft> => {
      const m = text.match(/(\d+)번/);
      if (!m) return { measure: { source: "check" }, explain: "셀 수 있는 기록이 없어 완료 체크로 확인", by: "none", level };
      return { measure: workout(Number(m[1]), level), explain: `운동 기록 횟수, 월~일, ${m[1]}번이면 달성`, by: "rule", level };
    }),
    create: vi.fn(async (input: { text: string; level: Level; measure: Measure; parentId?: string; date?: string }): Promise<CreateResult> => {
      const next = input.level === "year" && input.date?.startsWith("2027");
      const g = goal(`g-new-${++n}`, input.level, input.text, input.measure, { parentId: input.parentId ?? null, ...(next ? { periodStart: NEXT_YEAR.start, periodEnd: NEXT_YEAR.end } : {}) });
      s.goals.push(g);
      const ov = overview();
      const lv = next ? ov.upcoming!.year! : ov.levels[input.level];
      return { goal: g, cap: { level: input.level, cap: lv.cap, count: lv.count, overCap: lv.overCap }, draft: null, suggested: [] };
    }),
    patchGoal: vi.fn(async (id: string, patch: GoalPatch) => {
      const i = s.goals.findIndex((x) => x.id === id);
      const g = { ...s.goals[i]! };
      if (patch.text !== undefined) g.text = patch.text;
      if (patch.parentId !== undefined) g.parentId = patch.parentId;
      if (patch.measure !== undefined) {
        g.measure = patch.measure;
        g.progress = patch.measure.source === "check" ? { kind: "check", done: false } : { kind: "count", current: 0, target: patch.measure.target, direction: "atLeast", achieved: false, over: false, text: `0/${patch.measure.target}` };
      }
      g.status = patch.status ?? g.status;
      if (g.progress.kind === "check") g.progress = { kind: "check", done: g.status === "done" };
      s.goals[i] = g;
      return { goal: g };
    }),
    removeGoal: vi.fn(async (id: string) => {
      s.goals = s.goals.filter((g) => g.id !== id);
      return { ok: true as const };
    }),
    saveLife: vi.fn(async (input: LifeInput): Promise<LifePlan> => {
      s.life = { direction: input.direction, areas: input.areas.map((a, i) => ({ id: i + 1, name: a.name, vision: a.vision, sort: i })), updatedAt: "2026-12-08T01:00:00.000Z" };
      return s.life;
    }),
    board: vi.fn(async (): Promise<ProjectBoard> => ({ now: 0, projects: [], quietOver30d: [] })),
    interviewLatest: vi.fn(async () => ({ interview: s.interview })),
    interviewStart: vi.fn(async () => {
      s.interview = iv({ step: "areas", question: Q.areas });
      return { resumed: false, interview: s.interview };
    }),
    interviewAnswer: vi.fn(async (_t: string, answer: unknown, questionId?: string) => {
      const cur = s.interview!;
      if (questionId !== cur.question?.id) throw new Error("다른 질문");
      if (cur.step === "areas") s.interview = iv({ step: "direction", question: Q.direction, progress: { done: 1, total: 4 } });
      else if (cur.step === "direction") s.interview = iv({ step: "goals", question: Q.goals, progress: { done: 2, total: 4 } });
      else
        s.interview = iv({
          step: "draft",
          progress: { done: 4, total: 4 },
          draft: {
            year: 2027,
            scope: "all",
            direction: "몸과 마음을 함께 돌보며 꾸준히 배운다",
            areas: [
              { name: "건강", vision: "아프지 않고 오래 달리는 사람" },
              { name: "일", vision: "작은 것을 끝까지 만드는 사람" },
            ],
            yearGoals: [
              { text: "운동 꾸준히 하기", measure: { source: "check" }, explain: "셀 수 있는 기록이 없어 완료 체크로 확인", overCap: false },
              { text: "책 읽기", measure: { source: "check" }, explain: "셀 수 있는 기록이 없어 완료 체크로 확인", overCap: false },
            ],
            cap: { level: "year", cap: 5, count: 2, overCap: false },
            overCap: false,
          },
        });
      void answer;
      return { interview: s.interview! };
    }),
    interviewEditDraft: vi.fn(async (_t: string, patch: DraftPatch) => {
      const d = s.interview!.draft!;
      s.interview = iv({
        ...s.interview!,
        draft: {
          ...d,
          ...(patch.direction !== undefined ? { direction: patch.direction } : {}),
          ...(patch.areas ? { areas: patch.areas } : {}),
          ...(patch.yearGoals ? { yearGoals: patch.yearGoals.map((g) => ({ text: g.text, measure: g.measure ?? { source: "check" }, explain: "", overCap: false })) } : {}),
        },
      });
      return { interview: s.interview };
    }),
    interviewConfirm: vi.fn(async (): Promise<ConfirmResult> => {
      const d = s.interview!.draft!;
      s.life = { direction: d.direction, areas: d.areas.map((a, i) => ({ id: i + 1, name: a.name, vision: a.vision, sort: i })), updatedAt: "2026-12-08T00:00:00.000Z" };
      const made = d.yearGoals.map((g, i) => goal(`y-${i}`, "year", g.text, g.measure));
      s.goals.push(...made);
      s.interview = iv({ ...s.interview!, step: "confirmed", confirmedAt: "2026-12-08T00:00:00.000Z" });
      return { interview: s.interview, life: s.life, goals: made, skipped: [], cap: { level: "year", cap: 5, count: made.length, overCap: false } };
    }),
  } satisfies PlanApi;
  return { api, s, overview };
}

/** 화면 상태를 들고 planActions 를 돌리는 작은 틀(React 없이) */
function planHarness(f: ReturnType<typeof fakePlan>) {
  const st = { view: null as PlanOverview | null, add: emptyAdd() as AddMap, open: initialOpen(), board: null as ProjectBoard | null, edit: null as EditState | null, life: null as LifeEdit | null };
  const errors: unknown[] = [];
  const act: PlanActions = planActions(f.api, {
    overview: () => st.view,
    add: (l) => st.add[l],
    setAdd: (l, s) => {
      st.add = { ...st.add, [l]: s };
    },
    edit: () => st.edit,
    setEdit: (e) => {
      st.edit = e;
    },
    life: () => st.life,
    setLife: (e) => {
      st.life = e;
    },
    reload: async () => {
      st.view = await f.api.overview();
    },
    toggle: (b) => {
      st.open = toggleBlock(st.open, b);
    },
    onError: (e) => errors.push(e),
  });
  const html = () => renderToStaticMarkup(<PlanBody view={st.view!} open={st.open} add={st.add} board={st.board} act={act} edit={st.edit} life={st.life} />);
  return { st, act, html, errors };
}

const at = (s: string, needle: string) => {
  const i = s.indexOf(needle);
  expect(i, needle).toBeGreaterThanOrEqual(0);
  return i;
};
/** data-block 덩어리 하나의 그린 글 */
const block = (s: string, b: string) => {
  const from = at(s, `data-block="${b}"`);
  const next = BLOCKS.map((x) => s.indexOf(`data-block="${x}"`, from + 1)).filter((i) => i > from);
  return s.slice(from, next.length ? Math.min(...next) : undefined);
};

describe("계획 덩어리", () => {
  it("차례는 이번 주 → 이번 달 → 올해 → 인생이고 처음에는 주만 펼쳐져 있다", async () => {
    const f = fakePlan([goal("w1", "week", "운동 4번", workout(4)), goal("m1", "month", "책 2권 읽기", { source: "check" }), goal("y1", "year", "올해 마라톤 완주", { source: "check" })]);
    const h = planHarness(f);
    h.st.view = await f.api.overview();
    const s = h.html();
    const idx = BLOCKS.filter((b) => b !== "nextYear").map((b) => at(s, `data-block="${b}"`));
    expect(idx).toEqual([...idx].sort((a, b) => a - b));
    expect(BLOCKS).toEqual(["week", "month", "year", "nextYear", "life"]);
    // 다음 해 목표가 없고 core 가 다가오는 해를 주지 않으면 그 덩어리는 없다
    expect(s).not.toContain('data-block="nextYear"');
    expect(s).toContain('data-block="week" data-open="true"');
    for (const b of ["month", "year", "life"]) expect(s).toContain(`data-block="${b}" data-open="false"`);
    // 펼친 주 덩어리만 목표 줄이 보인다
    expect(block(s, "week")).toContain('data-goal="w1"');
    expect(block(s, "month")).not.toContain('data-goal="m1"');
    // 머리를 누르면 펼침
    h.act.toggle("month");
    expect(block(h.html(), "month")).toContain('data-goal="m1"');
    // 주·달 머리에 돌아보기(U36b 주소), 인생 머리에 인터뷰
    expect(block(s, "week")).toContain('href="#/plan/review/week/2026-12-07"');
    expect(block(s, "month")).toContain('href="#/plan/review/month/2026-12-01"');
    expect(block(s, "life")).toContain('href="#/plan/interview"');
  });

  it("셀 수 없는 목표는 체크 상자, 셀 수 있는 목표는 「3/4」 글이 보인다 — 체크를 누르면 끝냄 API", async () => {
    const w = goal("w1", "week", "운동 4번", workout(4), { progress: { kind: "count", current: 3, target: 4, direction: "atLeast", achieved: false, over: false, text: "3/4" } });
    const c = goal("w2", "week", "부모님께 전화", { source: "check" });
    const f = fakePlan([w, c]);
    const h = planHarness(f);
    h.st.view = await f.api.overview();
    const s = h.html();
    const lineOf = (id: string) => s.slice(at(s, `data-goal="${id}"`), s.indexOf("</li>", at(s, `data-goal="${id}"`)));
    expect(lineOf("w1")).toContain(">3/4<");
    expect(lineOf("w1")).not.toContain('type="checkbox"');
    expect(lineOf("w2")).toContain('type="checkbox"');
    expect(lineOf("w2")).not.toContain("data-progress");
    await h.act.check(h.st.view!.levels.week.goals[1]!);
    expect(f.api.patchGoal).toHaveBeenCalledWith("w2", { status: "done" });
    expect(h.html()).toMatch(/data-goal="w2"[^]*?type="checkbox"[^>]*checked/);
    // 셀 수 있는 목표는 체크 API 를 부르지 않는다
    await h.act.check(w);
    expect(f.api.patchGoal).toHaveBeenCalledTimes(1);
  });

  it("묶인 프로젝트(확인한 태그만)는 목표 줄 아래 「이름, 요즘 상황」 한 줄", async () => {
    const f = fakePlan([goal("w1", "week", "가짜앱 출시 준비", { source: "check" })]);
    const p = (id: string, name: string, o: Partial<ProjectView>): ProjectView => ({
      id,
      key: id,
      name,
      kind: "repo",
      createdBy: "auto",
      createdAt: "2026-12-01T00:00:00.000Z",
      lastActiveAt: "2026-12-06T03:00:00.000Z",
      lastAt: null,
      archivedAt: null,
      repos: [],
      goalTags: [],
      summary: null,
      cwd: null,
      doing: null,
      doingFrom: null,
      counts: { working: 0, waiting: 0, needsYou: 0, done: 0 },
      myTurn: 0,
      sessions: [],
      folded: false,
      ...o,
    });
    const board: ProjectBoard = {
      now: 0,
      projects: [p("p1", "가짜앱", { goalTags: [{ goalId: "w1", suggested: false }], summary: { lines: ["로그인 화면 고치는 중"], at: null } }), p("p2", "권함만", { goalTags: [{ goalId: "w1", suggested: true }] })],
      quietOver30d: [p("p3", "조용한일", { goalTags: [{ goalId: "w1", suggested: false }] })],
    };
    const h = planHarness(f);
    h.st.view = await f.api.overview();
    h.st.board = board;
    const s = h.html();
    expect(s).toContain("가짜앱, 로그인 화면 고치는 중");
    expect(s).toContain("조용한일, 최근 활동 12/6");
    expect(s).not.toContain("권함만");
    expect(projectsByGoal(null).size).toBe(0);
  });

  it("인생 덩어리에 숫자가 없다(방향 문장 + 영역 모습)", async () => {
    const f = fakePlan([goal("y1", "year", "책 24권", workout(24, "year"))], {
      direction: "가족과 건강을 먼저 두고 천천히 깊게 일한다",
      areas: [
        { id: 1, name: "건강", vision: "아프지 않고 오래 걷는 사람", sort: 0 },
        { id: 2, name: "가족", vision: "저녁을 함께 먹는 집", sort: 1 },
      ],
      updatedAt: "2026-12-01T00:00:00.000Z",
    });
    const h = planHarness(f);
    h.st.view = await f.api.overview();
    h.act.toggle("life");
    const life = block(h.html(), "life");
    expect(life).toContain("가족과 건강을 먼저 두고 천천히 깊게 일한다");
    expect(life).toContain("저녁을 함께 먹는 집");
    expect(life).toContain("인터뷰로 다시 세우기");
    expect(life).not.toContain("data-progress");
    expect(life.replace(/<[^>]*>/g, "")).not.toMatch(/\d/);
  });
});

describe("목표 더하기", () => {
  it("문장을 넣으면 세는 법 확인 줄이 뜨고, 「맞아요」를 눌러야 저장된다", async () => {
    const f = fakePlan();
    const h = planHarness(f);
    h.st.view = await f.api.overview();
    h.act.setAdd("week", { step: "text", text: "" });
    expect(block(h.html(), "week")).toContain('data-add="text"');
    await h.act.draft("week", "이번 주 운동 4번");
    expect(f.api.draft).toHaveBeenCalledWith("이번 주 운동 4번", "week");
    expect(f.api.create).not.toHaveBeenCalled();
    const s = block(h.html(), "week");
    expect(s).toContain("data-measure-line");
    expect(s).toContain("운동 기록 횟수, 월~일, 4번이면 달성");
    expect(s).toContain("맞아요");
    expect(h.st.view.levels.week.goals).toHaveLength(0);
    await h.act.confirm("week");
    expect(f.api.create).toHaveBeenCalledWith({ text: "이번 주 운동 4번", level: "week", measure: workout(4) });
    expect(h.st.add.week.step).toBe("saved");
    expect(block(h.html(), "week")).toContain("이번 주 운동 4번");
    expect(h.st.view!.levels.week.goals).toHaveLength(1);
  });

  it("확인 줄에서 숫자를 고치거나 체크로 바꾸면 그 세는 법으로 저장한다", async () => {
    const f = fakePlan();
    const h = planHarness(f);
    h.st.view = await f.api.overview();
    await h.act.draft("week", "운동 4번");
    h.act.setAdd("week", withTarget(h.st.add.week, 3));
    expect(block(h.html(), "week")).toContain("3번이면 달성");
    h.act.setAdd("week", withCheck(h.st.add.week, true));
    expect(block(h.html(), "week")).toContain("완료 체크로 확인");
    h.act.setAdd("week", withCheck(h.st.add.week, false));
    expect(block(h.html(), "week")).toContain("4번이면 달성");
    h.act.setAdd("week", withCheck(h.st.add.week, true));
    await h.act.confirm("week");
    expect(f.api.create).toHaveBeenCalledWith({ text: "운동 4번", level: "week", measure: { source: "check" } });
  });

  it("주 목표가 5개인데 하나 더 넣으면 OTTO 한 마디가 보이지만 저장은 된다", async () => {
    const f = fakePlan(Array.from({ length: 5 }, (_, i) => goal(`w${i}`, "week", `가짜 목표 ${i}`, { source: "check" })));
    const h = planHarness(f);
    h.st.view = await f.api.overview();
    expect(block(h.html(), "week")).not.toContain("하나 내려놓을까요?");
    await h.act.draft("week", "편지 쓰기");
    // 확인 줄에서 미리 한 마디
    expect(block(h.html(), "week")).toContain("data-cap-warn");
    await h.act.confirm("week");
    expect(f.api.create).toHaveBeenCalledTimes(1);
    const s = block(h.html(), "week");
    expect(s).toContain("편지 쓰기");
    expect(s).toContain("data-cap");
    expect(s).toContain("이번 주 목표가 6개예요. 하나 내려놓을까요?");
    expect(h.st.add.week).toMatchObject({ step: "saved", overCap: true, count: 6 });
  });

  it("위 목표 묶기 권함: 낱말이 겹치는 위 층 목표를 권하고(풀 수 있음) 묶어서 저장한다", async () => {
    const f = fakePlan([goal("m1", "month", "이번 달 운동 12번", workout(12, "month")), goal("m2", "month", "가족 여행 계획", { source: "check" })]);
    const h = planHarness(f);
    h.st.view = await f.api.overview();
    await h.act.draft("week", "이번 주 운동 3번");
    const s = h.st.add.week as Extract<AddState, { step: "confirm" }>;
    expect(s.suggestedParent).toBe("m1");
    expect(s.parentId).toBe("m1");
    const w = block(h.html(), "week");
    expect(w).toMatch(/data-parent="m1"[^>]*>[^]*?권함/);
    await h.act.confirm("week");
    expect(f.api.create).toHaveBeenCalledWith({ text: "이번 주 운동 3번", level: "week", measure: workout(3), parentId: "m1" });
    // 올해 목표는 위 묶음이 없다
    await h.act.draft("year", "운동 100번");
    expect(block(h.html(), "year")).not.toContain("data-parents");
  });

  it("빈 문장은 초안을 부르지 않고, 초안 실패는 글 칸으로 돌아간다", async () => {
    const f = fakePlan();
    const h = planHarness(f);
    h.st.view = await f.api.overview();
    await h.act.draft("week", "   ");
    expect(f.api.draft).not.toHaveBeenCalled();
    f.api.draft.mockRejectedValueOnce(new Error("가짜 실패"));
    await h.act.draft("week", "운동");
    expect(h.st.add.week).toEqual({ step: "text", text: "운동" });
    expect(h.errors).toHaveLength(1);
  });
});

describe("목표 고치기(F1-1)", () => {
  it("줄의 「고치기」 → 목표 숫자·위 목표 묶기를 고쳐 「저장」하면 바뀐 칸만 PATCH, 풀기는 parentId null", async () => {
    const f = fakePlan([goal("m1", "month", "이번 달 운동 12번", workout(12, "month")), goal("w1", "week", "이번 주 운동 4번", workout(4))]);
    const h = planHarness(f);
    h.st.view = await f.api.overview();
    expect(block(h.html(), "week")).toContain('data-edit="w1"');
    h.act.setEdit(startEdit(h.st.view.levels.week.goals[0]!));
    const w = block(h.html(), "week");
    expect(w).toContain('data-edit-goal="w1"');
    expect(w).toContain('value="이번 주 운동 4번"');
    expect(w).toContain('type="number"');
    expect(w).toContain('data-parent="m1"');
    // 고친 것 없이 저장 → API 없음, 칸 닫힘
    await h.act.saveEdit();
    expect(f.api.patchGoal).not.toHaveBeenCalled();
    expect(h.st.edit).toBeNull();
    h.act.setEdit(editParent(editTarget(startEdit(h.st.view.levels.week.goals[0]!), 3), "m1"));
    expect(block(h.html(), "week")).toContain("3번이면 달성");
    await h.act.saveEdit();
    expect(f.api.patchGoal).toHaveBeenLastCalledWith("w1", { measure: workout(3), parentId: "m1" });
    expect(h.st.edit).toBeNull();
    expect(block(h.html(), "week")).toContain(">0/3<");
    // 다시 열어 위 목표 풀기
    h.act.setEdit(editParent(startEdit(h.st.view!.levels.week.goals[0]!), null));
    await h.act.saveEdit();
    expect(f.api.patchGoal).toHaveBeenLastCalledWith("w1", { parentId: null });
  });

  it("글을 바꾸면 저장 전에 세는 법 초안을 다시 받아 확인 줄 — 「맞아요」를 눌러야 글·세는 법 PATCH", async () => {
    const f = fakePlan([goal("w1", "week", "이번 주 운동 4번", workout(4))]);
    const h = planHarness(f);
    h.st.view = await f.api.overview();
    h.act.setEdit({ ...startEdit(h.st.view.levels.week.goals[0]!), text: "이번 주 운동 5번" });
    let w = block(h.html(), "week");
    expect(w).toContain("data-remeasure");
    expect(w).toContain("세는 법 보기");
    await h.act.saveEdit();
    expect(f.api.draft).toHaveBeenCalledWith("이번 주 운동 5번", "week");
    expect(f.api.patchGoal).not.toHaveBeenCalled();
    expect(h.st.edit).toMatchObject({ step: "confirm", measure: workout(5) });
    w = block(h.html(), "week");
    expect(w).toContain('data-edit-step="confirm"');
    expect(w).toContain("이렇게 셀게요: 운동 기록 횟수, 월~일, 5번이면 달성");
    await h.act.saveEdit();
    expect(f.api.patchGoal).toHaveBeenCalledWith("w1", { text: "이번 주 운동 5번", measure: workout(5) });
    expect(block(h.html(), "week")).toContain("이번 주 운동 5번");
    // 체크로 바뀌는 글: 세는 법도 check 로
    h.act.setEdit({ ...startEdit(h.st.view!.levels.week.goals[0]!), text: "마음 편히 지내기" });
    await h.act.saveEdit();
    await h.act.saveEdit();
    expect(f.api.patchGoal).toHaveBeenLastCalledWith("w1", { text: "마음 편히 지내기", measure: { source: "check" } });
  });

  it("「내려놓기」는 status dropped PATCH 뒤 줄이 빠지고, 「지우기」는 한 번 더 물은 뒤 DELETE", async () => {
    const f = fakePlan([goal("w1", "week", "가짜 목표 하나", { source: "check" }), goal("w2", "week", "가짜 목표 둘", { source: "check" })]);
    const h = planHarness(f);
    h.st.view = await f.api.overview();
    h.act.setEdit(startEdit(h.st.view.levels.week.goals[0]!));
    expect(block(h.html(), "week")).toContain("data-drop");
    await h.act.drop();
    expect(f.api.patchGoal).toHaveBeenCalledWith("w1", { status: "dropped" });
    expect(block(h.html(), "week")).not.toContain('data-goal="w1"');
    h.act.setEdit(startEdit(h.st.view!.levels.week.goals[0]!));
    await h.act.remove();
    expect(f.api.removeGoal).not.toHaveBeenCalled();
    const w = block(h.html(), "week");
    expect(w).toContain("data-sure-remove");
    expect(w).toContain("정말 지우기");
    await h.act.remove();
    expect(f.api.removeGoal).toHaveBeenCalledWith("w2");
    expect(h.st.edit).toBeNull();
    expect(block(h.html(), "week")).toContain("아직 목표가 없어요");
  });

  it("고치기 API 가 실패하면 칸을 그대로 두고 알린다, 바뀐 칸만 고르는 셈", async () => {
    const f = fakePlan([goal("w1", "week", "운동 4번", workout(4))]);
    const h = planHarness(f);
    h.st.view = await f.api.overview();
    f.api.patchGoal.mockRejectedValueOnce(new Error("가짜 실패"));
    h.act.setEdit(editTarget(startEdit(h.st.view.levels.week.goals[0]!), 2));
    await h.act.saveEdit();
    expect(h.errors).toHaveLength(1);
    expect(h.st.edit).toMatchObject({ goalId: "w1", busy: false });
    const e = startEdit(h.st.view.levels.week.goals[0]!);
    expect(editPatch({ ...e, text: "  운동 4번 " })).toEqual({});
    expect(editPatch({ ...e, text: "  운동 6번 " })).toEqual({ text: "운동 6번" });
  });
});

describe("인생 손 고침(F1-1)", () => {
  it("「손으로 고치기」 → 방향·영역 칸(숫자 칸 없음) → 저장하면 PUT life, 덩어리에 숫자 없음", async () => {
    const f = fakePlan([], {
      direction: "가족과 건강을 먼저 두고 천천히 깊게 일한다",
      areas: [{ id: 1, name: "건강", vision: "아프지 않고 오래 걷는 사람", sort: 0 }],
      updatedAt: "2026-12-01T00:00:00.000Z",
    });
    const h = planHarness(f);
    h.st.view = await f.api.overview();
    h.act.toggle("life");
    expect(block(h.html(), "life")).toContain("손으로 고치기");
    h.act.setLife(startLifeEdit(h.st.view.life));
    let life = block(h.html(), "life");
    expect(life).toContain("data-life-edit");
    expect(life).toContain('data-edit="direction"');
    expect(life).toContain('value="아프지 않고 오래 걷는 사람"');
    expect(life).not.toContain('type="number"');
    h.act.setLife({
      direction: "  몸과 마음을 함께 돌본다 ",
      areas: [
        { name: "건강", vision: "매일 걷는 사람" },
        { name: "", vision: "" },
        { name: "배움", vision: "한 가지를 깊게" },
      ],
    });
    await h.act.saveLife();
    expect(f.api.saveLife).toHaveBeenCalledWith({
      direction: "몸과 마음을 함께 돌본다",
      areas: [
        { name: "건강", vision: "매일 걷는 사람" },
        { name: "배움", vision: "한 가지를 깊게" },
      ],
    });
    expect(h.st.life).toBeNull();
    life = block(h.html(), "life");
    expect(life).toContain("몸과 마음을 함께 돌본다");
    expect(life).toContain("한 가지를 깊게");
    expect(life.replace(/<[^>]*>/g, "")).not.toMatch(/\d/);
  });

  it("이름 없는 영역(모습만)은 저장하지 않고 알린다, 비었으면 「직접 쓰기」", async () => {
    const f = fakePlan();
    const h = planHarness(f);
    h.st.view = await f.api.overview();
    h.act.toggle("life");
    expect(block(h.html(), "life")).toContain("직접 쓰기");
    h.act.setLife({ direction: "가짜 방향", areas: [{ name: " ", vision: "모습만" }] });
    expect(lifeProblem(h.st.life!)).toBe("영역 이름을 적어 주세요");
    expect(block(h.html(), "life")).toContain("영역 이름을 적어 주세요");
    await h.act.saveLife();
    expect(f.api.saveLife).not.toHaveBeenCalled();
    expect(lifeInput({ direction: "", areas: [] })).toEqual({ direction: "", areas: [] });
  });
});

describe("다가오는 해(F1-1)", () => {
  it("12월에 다음 해 목표가 있으면 올해 뒤·인생 앞에 「2027년」 덩어리 — 올해 덩어리에는 섞이지 않고, 처음에 펼쳐진다", async () => {
    const next = goal("n1", "year", "새해 책 24권", workout(24, "year"), { periodStart: NEXT_YEAR.start, periodEnd: NEXT_YEAR.end });
    const f = fakePlan([goal("y1", "year", "올해 마무리", { source: "check" }), next]);
    const h = planHarness(f);
    h.st.view = await f.api.overview();
    h.st.open = initialOpenFor(h.st.view);
    expect([...h.st.open].sort()).toEqual(["nextYear", "week"]);
    const s = h.html();
    const order = BLOCKS.map((b) => at(s, `data-block="${b}"`));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    const ny = block(s, "nextYear");
    expect(ny).toContain(">2027년<");
    expect(ny).toContain('data-goal="n1"');
    expect(ny).not.toContain("data-review");
    h.act.toggle("year");
    const y = block(h.html(), "year");
    expect(y).toContain('data-goal="y1"');
    expect(y).not.toContain('data-goal="n1"');
    // 다음 해 덩어리에서 더하기 → 층 year + 그 해 1/1
    await h.act.draft("nextYear", "새해 운동 100번");
    expect(f.api.draft).toHaveBeenCalledWith("새해 운동 100번", "year");
    await h.act.confirm("nextYear");
    expect(f.api.create).toHaveBeenCalledWith({ text: "새해 운동 100번", level: "year", measure: workout(100, "year"), date: "2027-01-01" });
    expect(block(h.html(), "nextYear")).toContain("새해 운동 100번");
    // 다음 해 목표도 고친다
    h.act.setEdit(startEdit(h.st.view!.upcoming!.year!.goals[0]!));
    await h.act.drop();
    expect(f.api.patchGoal).toHaveBeenCalledWith("n1", { status: "dropped" });
  });

  it("core 가 12월이라 빈 다가오는 해를 주면 접힌 덩어리 + 더하기, 머리에 개수 없음", async () => {
    const f = fakePlan([], undefined, { upcoming: true });
    const h = planHarness(f);
    h.st.view = await f.api.overview();
    expect(initialOpenFor(h.st.view).has("nextYear")).toBe(false);
    expect(h.html()).toContain('data-block="nextYear" data-open="false"');
    h.act.toggle("nextYear");
    const ny = block(h.html(), "nextYear");
    expect(ny).toContain("아직 목표가 없어요");
    expect(ny).toContain("목표 더하기");
    const head = ny.slice(ny.indexOf("<header"), ny.indexOf("</header>")).replace(/<[^>]*>/g, "");
    expect(head).toBe("2027년다가오는 해");
  });
});

describe("계획 셈", () => {
  it("세는 법 한 줄 숫자 바꾸기(만원 단위 포함)", () => {
    expect(explainWithTarget("운동 기록 횟수, 월~일, 4번이면 달성", 3)).toBe("운동 기록 횟수, 월~일, 3번이면 달성");
    expect(explainWithTarget("가계부 지출 합계, 1일~말일, 30만원 이하면 달성", 250_000)).toBe("가계부 지출 합계, 1일~말일, 25만원 이하면 달성");
    expect(explainWithTarget("가계부 지출 합계, 1일~말일, 30만원 이하면 달성", 255_000)).toBe("가계부 지출 합계, 1일~말일, 255,000원 이하면 달성");
    expect(explainWithTarget("러닝 거리 합, 1일~말일, 50km이면 달성", 30)).toBe("러닝 거리 합, 1일~말일, 30km이면 달성");
    expect(explainWithTarget("운동 시간 합, 월~일, 4시간이면 달성", 2.5)).toBe("운동 시간 합, 월~일, 2.5시간이면 달성");
    expect(explainWithTarget("다 읽은 책 권수, 1월~12월, 24권이면 달성", 20)).toBe("다 읽은 책 권수, 1월~12월, 20권이면 달성");
  });
  it("위 목표 권함은 겹치는 낱말이 없으면 없음", () => {
    const ps = [goal("m1", "month", "가족 여행 계획", { source: "check" })];
    expect(suggestParent("운동 3번", ps)).toBeNull();
    expect(suggestParent("가족 저녁 여행", ps)).toBe("m1");
  });
  it("숫자 고치기는 체크 세는 법·0 이하를 받지 않는다", () => {
    const s: AddState = { step: "confirm", text: "x", measure: { source: "check" }, explain: "", drafted: { source: "check" }, draftedExplain: "", parentId: null, suggestedParent: null };
    expect(withTarget(s, 3)).toBe(s);
    expect(withTarget(IDLE, 3)).toBe(IDLE);
  });
});

// ── 인터뷰 ─────────────────────────────

function ivHarness(f: ReturnType<typeof fakePlan>) {
  const st = { view: null as InterviewView | null, answer: EMPTY_ANSWER as AnswerState, edit: null as DraftEdit | null, busy: false };
  const errors: unknown[] = [];
  const act: InterviewActions = interviewActions(f.api, {
    get: () => st,
    setView: (v) => {
      st.view = v;
    },
    setAnswer: (a) => {
      st.answer = a;
    },
    setEdit: (e) => {
      st.edit = e;
    },
    setBusy: (b) => {
      st.busy = b;
    },
    onError: (e) => errors.push(e),
  });
  const html = () => renderToStaticMarkup(<InterviewBody view={st.view} answer={st.answer} edit={st.edit} act={act} />);
  return { st, act, html, errors };
}

describe("계획 인터뷰 화면", () => {
  it("시작 → 질문에 답하면 답 API 를 부르고 다음 질문이 보인다", async () => {
    const f = fakePlan();
    const h = ivHarness(f);
    expect(h.html()).toContain("data-start");
    await h.act.start("all");
    expect(f.api.interviewStart).toHaveBeenCalledWith({ scope: "all" });
    let s = h.html();
    expect(s).toContain('data-question="q-areas"');
    expect(s).toContain('data-choice="건강"');
    h.act.setAnswer(togglePick(h.st.answer, "건강"));
    h.act.setAnswer({ ...h.st.answer, text: "일, 배움" });
    expect(h.html()).toContain('aria-pressed="true" data-choice="건강"');
    await h.act.answer();
    expect(f.api.interviewAnswer).toHaveBeenCalledWith("t-iv", ["건강", "일", "배움"], "q-areas");
    s = h.html();
    expect(s).toContain('data-question="q-dir"');
    expect(s).toContain("한두 문장으로 묶으면 어떤 방향일까요?");
    expect(h.st.answer).toEqual(EMPTY_ANSWER);
    // 빈 답은 보내지 않는다
    await h.act.answer();
    expect(f.api.interviewAnswer).toHaveBeenCalledTimes(1);
    h.act.setAnswer({ text: "몸과 마음을 함께 돌본다", picked: [] });
    await h.act.answer();
    expect(f.api.interviewAnswer).toHaveBeenLastCalledWith("t-iv", "몸과 마음을 함께 돌본다", "q-dir");
    expect(h.html()).toContain('data-question="q-goals"');
  });

  it("초안에서 영역·목표 글을 고치고 확정을 누르면 고친 칸 PATCH 뒤 confirm API — 확정 전에는 계획 인생 덩어리가 비어 있다", async () => {
    const f = fakePlan();
    const h = ivHarness(f);
    await h.act.start("all");
    for (const text of ["건강, 일", "가짜 방향", "운동 꾸준히 하기\n책 읽기"]) {
      h.act.setAnswer({ text, picked: [] });
      await h.act.answer();
    }
    expect(h.st.view!.step).toBe("draft");
    let s = h.html();
    expect(s).toContain("data-draft");
    expect(s).toContain('value="아프지 않고 오래 달리는 사람"');
    expect(s).toContain('value="운동 꾸준히 하기"');

    // 확정 전: 계획 화면 인생 덩어리는 비어 있다
    const p = planHarness(f);
    p.st.view = await f.api.overview();
    p.act.toggle("life");
    let life = block(p.html(), "life");
    expect(life).toContain("data-life-empty");
    expect(life).toContain("인터뷰로 세우기");
    expect(life).not.toContain("아프지 않고");

    const e = h.st.edit!;
    h.act.setEdit({
      ...e,
      areas: e.areas.map((a, i) => (i === 0 ? { ...a, vision: "매일 걷는 사람" } : a)),
      yearGoals: e.yearGoals.map((g, i) => (i === 1 ? { ...g, text: "책 12권 읽기" } : g)),
    });
    s = h.html();
    expect(s).toContain('value="매일 걷는 사람"');
    expect(s).toContain("확정할 때 세는 법을 다시 잡아요");
    expect(f.api.interviewConfirm).not.toHaveBeenCalled();
    await h.act.confirm();
    expect(f.api.interviewEditDraft).toHaveBeenCalledWith("t-iv", {
      areas: [
        { name: "건강", vision: "매일 걷는 사람" },
        { name: "일", vision: "작은 것을 끝까지 만드는 사람" },
      ],
      yearGoals: [{ text: "운동 꾸준히 하기", measure: { source: "check" } }, { text: "책 12권 읽기" }],
    });
    expect(f.api.interviewConfirm).toHaveBeenCalledWith("t-iv");
    expect(f.api.interviewEditDraft.mock.invocationCallOrder[0]!).toBeLessThan(f.api.interviewConfirm.mock.invocationCallOrder[0]!);
    expect(h.html()).toContain("data-confirmed");

    // 확정 뒤: 인생 덩어리에 놓인다
    p.st.view = await f.api.overview();
    life = block(p.html(), "life");
    expect(life).not.toContain("data-life-empty");
    expect(life).toContain("매일 걷는 사람");
    expect(block(p.html(), "year")).toBeTruthy();
  });

  it("고친 것이 없으면 PATCH 없이 confirm 만, 세는 법 질문은 「맞아요」 → true", async () => {
    const f = fakePlan();
    const h = ivHarness(f);
    h.st.view = {
      threadId: "t-iv",
      scope: "year",
      year: 2027,
      step: "measures",
      question: { id: "q-m", step: "measures", text: "세는 법을 이렇게 잡았어요.", base: "", by: "list", goals: [{ text: "책 24권", explain: "다 읽은 책 권수, 1월~12월, 24권이면 달성" }] },
      draft: null,
      progress: { done: 2, total: 3 },
      startedAt: "",
      updatedAt: "",
      confirmedAt: null,
    };
    f.s.interview = h.st.view;
    const s = h.html();
    expect(s).toContain("24권이면 달성");
    expect(s).toContain("맞아요");
    f.api.interviewAnswer.mockImplementationOnce(async () => ({ interview: { ...h.st.view!, question: null, step: "draft", draft: { year: 2027, scope: "year", direction: "", areas: [], yearGoals: [], cap: { level: "year", cap: 5, count: 0, overCap: false }, overCap: false } } }));
    await h.act.answer(true);
    expect(f.api.interviewAnswer).toHaveBeenCalledWith("t-iv", true, "q-m");
    f.s.interview = h.st.view;
    f.s.interview!.draft = { ...h.st.view!.draft! };
    await h.act.confirm();
    expect(f.api.interviewEditDraft).not.toHaveBeenCalled();
    expect(f.api.interviewConfirm).toHaveBeenCalledTimes(1);
  });

  it("범위 year 초안은 인생 층을 보내지 않고, 올해 목표 상한을 넘으면 OTTO 한 마디", () => {
    const d = {
      year: 2027,
      scope: "year" as const,
      direction: "있던 방향",
      areas: [{ name: "건강", vision: "있던 모습" }],
      yearGoals: Array.from({ length: 6 }, (_, i) => ({ text: `가짜 목표 ${i}`, measure: { source: "check" } as Measure, explain: "", overCap: i === 5 })),
      cap: { level: "year" as const, cap: 5, count: 6, overCap: true },
      overCap: true,
    };
    const edit: DraftEdit = { direction: "바꾼 방향", areas: [], yearGoals: d.yearGoals.slice(0, 5) };
    expect(draftPatch(d, edit)).toEqual({ yearGoals: d.yearGoals.slice(0, 5).map((g) => ({ text: g.text, measure: g.measure })) });
    const view: InterviewView = { threadId: "t", scope: "year", year: 2027, step: "draft", question: null, draft: d, progress: { done: 2, total: 2 }, startedAt: "", updatedAt: "", confirmedAt: null };
    const s = renderToStaticMarkup(<InterviewBody view={view} answer={EMPTY_ANSWER} edit={{ direction: d.direction, areas: d.areas, yearGoals: d.yearGoals }} act={{} as InterviewActions} />);
    expect(s).toContain("올해 목표가 6개예요. 하나 내려놓을까요?");
    expect(s).toContain("권장 상한 넘음");
    expect(s).not.toContain('data-edit="direction"');
  });
});

describe("계획 탭 주소", () => {
  it("#/plan 은 계획 화면, #/plan/interview 는 인터뷰, #/plan/review/… 는 돌아보기 자리(U36b)", () => {
    const route = (h: string) => parseHash(h).route;
    expect(renderToStaticMarkup(<TabScreen route={route("#/plan")} />)).toContain("계획을 불러오는 중");
    const iv = renderToStaticMarkup(<TabScreen route={route("#/plan/interview")} />);
    expect(iv).toContain('aria-label="계획 인터뷰"');
    expect(iv).toContain("인터뷰를 불러오는 중");
    expect(renderToStaticMarkup(<PlanSpace path={["review", "week", "2026-12-07"]} />)).toContain("돌아보기를 불러오는 중");
  });
});

describe("열린 계획 화면이 core 변경 이벤트에 다시 읽기(G3-2)", () => {
  const settle = () => new Promise((r) => setTimeout(r, 0));
  function live(f: ReturnType<typeof fakePlan>, h: ReturnType<typeof planHarness>) {
    const target = new EventTarget();
    const vis = new EventTarget();
    let visible = true;
    const t = manualTimers();
    const r = planLive({ reload: () => (async () => void (h.st.view = await f.api.overview()))(), target, visibility: { target: vis, visible: () => visible }, setTimer: t.setTimer, clearTimer: t.clearTimer });
    const send = (type: DataEvent["type"], data: Record<string, unknown> = {}) => relayData({ type, data }, target);
    const setVisible = (v: boolean) => {
      visible = v;
      vis.dispatchEvent(new Event("visibilitychange"));
    };
    return { r, t, send, setVisible };
  }

  it("plan.changed(비서 도구·명령이 목표를 만듦)에 /api/plan 을 다시 불러 덩어리에 보인다 — 쓰던 목표 더하기 칸·펼침은 그대로", async () => {
    const f = fakePlan([goal("w1", "week", "운동 4번", workout(4))]);
    const h = planHarness(f);
    h.st.view = await f.api.overview();
    h.act.setAdd("week", { step: "text", text: "쓰던 문장" });
    h.act.toggle("month");
    const openBefore = h.st.open;
    const l = live(f, h);
    f.api.overview.mockClear();
    // 밖(비서 도구)에서 목표가 생김
    f.s.goals.push(goal("w2", "week", "가짜 책 읽기", { source: "check" }));
    l.send("plan.changed", { id: "w2", why: "create" });
    l.send("plan.changed", { id: "w2", why: "update" });
    l.send("todos.changed");
    l.send("candidates.changed"); // 계획 탭은 받지 않음
    l.t.flush();
    await settle();
    expect(f.api.overview).toHaveBeenCalledTimes(1);
    const s = h.html();
    expect(s).toContain("가짜 책 읽기");
    expect(s).toContain('value="쓰던 문장"');
    expect(h.st.add.week).toEqual({ step: "text", text: "쓰던 문장" });
    expect(h.st.open).toBe(openBefore);
  });

  it("records.changed(기록이 늘어 진척이 바뀜)에도 다시 읽고, 숨겼다 돌아오면 한 번, 닫으면 더 받지 않는다", async () => {
    const f = fakePlan([goal("w1", "week", "운동 4번", workout(4))]);
    const h = planHarness(f);
    h.st.view = await f.api.overview();
    const l = live(f, h);
    f.s.goals[0] = { ...f.s.goals[0]!, progress: { kind: "count", current: 1, target: 4, direction: "atLeast", achieved: false, over: false, text: "1/4" } };
    l.send("records.changed", { app: "workout", op: "created" });
    l.t.flush();
    await settle();
    expect(f.api.overview).toHaveBeenCalledTimes(2);
    expect(h.html()).toContain("1/4");
    l.setVisible(false);
    l.setVisible(true);
    l.t.flush();
    await settle();
    expect(f.api.overview).toHaveBeenCalledTimes(3);
    l.r.stop();
    l.send("plan.changed");
    expect(l.t.pending()).toBe(0);
  });
});
