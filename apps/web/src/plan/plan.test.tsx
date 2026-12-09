// 계획 「고도」(D2-2, docs/design.md §5.2·§6-3) 받아들임.
// 지면: 한 장에 이번 주 → 이번 달 → 올해 → (다가오는 해) → 인생, 글이 lead → title → display 로 커진다. 접이식 카드·+ 아이콘 카드 없음.
// 주 목표 = 명조 문장 + 요일 점 줄 + 「3/4」 + 세는 법·위 목표 caption. 달 = 주 눈금 진척 선, 해 = 열두 달 띠, 인생 = 숫자 없는 display 문장.
// 고도 눈금 「주 · 달 · 해 · 생」, 줄기(묶인 목표만 선, 켠 목표의 줄기만 인주). 목표 더하기 → OTTO 가 세는 법을 되묻고 「맞아요」를 눌러야 저장.
// 상한 한 마디. 인터뷰: 질문 하나가 display, 위에 「n / m」, 답은 아래 OTTO 줄. 확정 전에는 저장되지 않는다.
// DOM 이 없는 시험 환경이라 그리기는 renderToStaticMarkup, 단추 일은 planActions·interviewActions 로 본다. 자료는 모두 가짜(지어낸 목표).
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { TabScreen } from "../App.tsx";
import { parseHash } from "../nav.ts";
import type { ProjectBoard } from "../projects/projects-api.ts";
import type { ConfirmResult, CreateResult, DraftPatch, Goal, GoalPatch, InterviewView, Level, LifeInput, LifePlan, Measure, MeasureDraft, PlanApi, PlanOverview } from "./plan-api.ts";
import { IDLE, startEdit, withCheck, withTarget, type EditState, type LifeEdit } from "./plan-model.ts";
import { capSentence, chainOf, countWord, dayWord, laneX, leftText, LIFE_NODE, LOOSE_X, periodLine, progressParts, shortWon, stemsOf, touchedDays, weekDots, yearBand } from "./altitude.ts";
import { emptyAdd, emptyUi, planActions, PlanBody, type AddMap, type Beats, type PlanActions, type PlanUi } from "./plan-view.tsx";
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
    beats: vi.fn(async () => ({ date: "2026-12-08", beats: {} as Beats })),
    goalTodos: vi.fn(async (_id: string, _p: { start: string; end: string }) => [] as Awaited<ReturnType<PlanApi["goalTodos"]>>),
    pendingReviews: vi.fn(async () => ({ pending: [] as Awaited<ReturnType<PlanApi["pendingReviews"]>>["pending"] })),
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
function planHarness(f: ReturnType<typeof fakePlan>, beats: Beats = {}) {
  const st = { view: null as PlanOverview | null, add: emptyAdd() as AddMap, edit: null as EditState | null, life: null as LifeEdit | null, ui: emptyUi() as PlanUi, board: null as ProjectBoard | null };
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
    ui: () => st.ui,
    setUi: (u) => {
      st.ui = u;
    },
    reload: async () => {
      st.view = await f.api.overview();
    },
    onError: (e) => errors.push(e),
  });
  const html = () => renderToStaticMarkup(<PlanBody view={st.view!} beats={beats} add={st.add} board={st.board} act={act} ui={st.ui} edit={st.edit} life={st.life} />);
  return { st, act, html, errors };
}

const LIFE: LifePlan = {
  direction: "몸과 마음이 가벼운 사람으로 오래 일한다. 만드는 일로 하루를 채운다. 돈은 선택지가 되게.",
  areas: [{ id: 1, name: "건강", vision: "마흔에도 웃으며 뛴다.", sort: 0 }],
  updatedAt: "2026-12-01T00:00:00.000Z",
};

/** 사다리 한 벌: 올해 러닝 → 이번 달 러닝 → 이번 주 러닝, 묶이지 않은 주 목표 하나, 끝냄 고리 목표 하나 */
function ladder() {
  const y = goal("y1", "year", "올해 러닝 300km", { source: "workout", agg: "sum", field: "distance", period: "year", target: 300 }, { progress: { kind: "count", current: 120, target: 300, direction: "atLeast", achieved: false, over: false, text: "120/300km" } });
  const m = goal("m1", "month", "이번 달 러닝 80km", { source: "workout", agg: "sum", field: "distance", period: "month", target: 80 }, { parentId: "y1", progress: { kind: "count", current: 38, target: 80, direction: "atLeast", achieved: false, over: false, text: "38/80km" } });
  const w = goal("w1", "week", "러닝 4번", workout(4), { parentId: "m1", progress: { kind: "count", current: 3, target: 4, direction: "atLeast", achieved: false, over: false, text: "3/4" } });
  const loose = goal("w2", "week", "일기 5편 쓰기", { source: "diary", agg: "count", period: "week", target: 5 }, { explain: "일기 편수, 월~일, 5편이면 달성" });
  const chk = goal("w3", "week", "방 정리", { source: "check" });
  return [y, m, w, loose, chk];
}
const BEATS: Beats = { w1: [1, 0, 1, 1, null, null, null], w2: [0, 0, 0, null, null, null, null], m1: [10, 28, 0, null, null], y1: [0, 0, 0, 0, 0, 0, 0, 0, 20, 40, 50, 10] };

const between = (s: string, a: string, b: string) => {
  const i = s.indexOf(a);
  return i < 0 ? "" : s.slice(i, s.indexOf(b, i + a.length) < 0 ? undefined : s.indexOf(b, i + a.length));
};

describe("고도 — 셈", () => {
  it("기간 한 줄·남은 날(고유어)·세는 말·상한 한 마디", () => {
    expect(periodLine("week", { start: "2026-12-07", end: "2026-12-13" }, "2026-12-09")).toBe("12.7 – 12.13 · 나흘 남음");
    expect(periodLine("month", { start: "2026-12-01", end: "2026-12-31" }, "2026-12-09")).toBe("12월 · 22일 남음");
    expect(periodLine("year", { start: "2027-01-01", end: "2027-12-31" }, "2026-12-09")).toBe("2027 · 23일 뒤 시작");
    expect(leftText("2026-12-13", "2026-12-13")).toBe("오늘 끝나요");
    expect(dayWord(1)).toBe("하루");
    expect(countWord(6)).toBe("여섯");
    expect(capSentence("이번 주", 6)).toBe("이번 주 목표가 여섯이에요. 하나 내려놓을까요?");
    expect(capSentence("올해", 11)).toBe("올해 목표가 11개예요. 하나 내려놓을까요?");
  });

  it("세는 꼴: 요일 점 줄·닿은 요일·만 원 줄임·열두 달 띠", () => {
    expect(weekDots(BEATS.w1)).toEqual([true, false, true, true, false, false, false]);
    expect(weekDots(undefined)).toBeNull();
    expect(touchedDays(BEATS.w1, { start: "2026-12-07" })).toBe("월 · 수 · 목");
    expect(shortWon(92_000)).toBe("9.2만");
    const money = goal("e", "month", "외식비 35만 원 이하", { source: "expense", agg: "sum", period: "month", target: 350_000, direction: "atMost" }, { progress: { kind: "count", current: 92_000, target: 350_000, direction: "atMost", achieved: false, over: false, text: "92,000/350,000원" } });
    expect(progressParts(money)).toEqual(["9.2만", "35만", "원"]);
    const band = yearBand(ladder()[0]!, BEATS.y1, "2026-12-09");
    expect(band).toHaveLength(12);
    expect(band[0]!.shade).toBe(0);
    expect(band[10]!.shade).toBe(4); // 50 ≥ 한 달 몫 25
    expect(band[11]).toMatchObject({ now: true });
  });

  it("줄기: 묶인 목표만 선, 올해 목표는 인생 문장으로, 켜면 위아래 줄기 전체", () => {
    const f = fakePlan(ladder(), LIFE);
    const st = stemsOf(f.overview());
    expect(st.up.get("w1")).toBe("m1");
    expect(st.up.get("m1")).toBe("y1");
    expect(st.up.get("y1")).toBe(LIFE_NODE);
    expect(st.up.has("w2")).toBe(false);
    expect(st.lane.has("w2")).toBe(false); // 선 없음
    // lane 은 가는 높이로: 달로 가는 선 0 · 해로 가는 선 1 · 인생 줄기 2 — 많아야 셋, 올해 목표들은 한 줄기로 합친다
    expect([st.lane.get("w1"), st.lane.get("m1"), st.lane.get("y1")]).toEqual([0, 1, 2]);
    expect(st.lanes).toBeLessThanOrEqual(3);
    expect(laneX(0)).toBeGreaterThan(laneX(2)); // 인생 줄기가 가장자리 쪽
    expect(36 - laneX(0) - 3.5).toBeGreaterThanOrEqual(12); // 마디와 글(줄기 단 36px) 사이 12px 넘게
    expect(LOOSE_X).toBe(laneX(2)); // 빈 고리는 가장자리 쪽(그 층엔 인생 줄기가 없다)
    expect([...chainOf(st, "m1")].sort()).toEqual(["life", "m1", "w1", "y1"]);
    expect([...chainOf(st, "w2")]).toEqual(["w2"]);
    // 인생 문장이 없으면 올해 목표는 선이 없다
    expect(stemsOf(fakePlan(ladder()).overview()).up.has("y1")).toBe(false);
  });
});

describe("고도 — 지면", () => {
  it("네 층이 한 장에, 주는 lead·달과 해는 title·인생은 display 문장(숫자 없음), 고도 눈금 「주 · 달 · 해 · 생」", async () => {
    const h = planHarness(fakePlan(ladder(), LIFE), BEATS);
    await h.act.select(null);
    h.st.view = await fakePlan(ladder(), LIFE).api.overview();
    const html = h.html();
    for (const l of ["week", "month", "year", "life"]) expect(html).toContain(`data-layer="${l}"`);
    expect(html.indexOf('data-layer="week"')).toBeLessThan(html.indexOf('data-layer="month"'));
    expect(html.indexOf('data-layer="year"')).toBeLessThan(html.indexOf('data-layer="life"'));
    const week = between(html, 'data-goal="w1"', "</li>");
    expect(week).toContain("t-lead plan-goal__text");
    expect(week).toContain("d-dots--week");
    expect(week).toMatch(/3<span class="plan-count__slash">\/<\/span>4/);
    expect(week).toContain("운동 기록 횟수, 월~일, 4번이면 달성");
    expect(week).toContain("↑ 12월: 이번 달 러닝 80km");
    expect(between(html, 'data-goal="m1"', "</li>")).toContain("t-title plan-goal__text");
    expect(between(html, 'data-goal="m1"', "</li>")).toContain("d-progress__ticks");
    expect(between(html, 'data-goal="y1"', "</li>")).toContain("plan-band");
    const life = html.slice(html.indexOf('data-layer="life"'));
    expect(life).toContain('class="t-display plan-life__big"');
    expect(life).not.toMatch(/\d+\s*\/\s*\d+/);
    expect(life).not.toContain("d-progress");
    for (const w of ["주", "달", "해", "생"]) expect(html).toMatch(new RegExp(`d-scale__item[^>]*>.*?${w}</button>`));
    // 접이식·+ 아이콘 카드·낡은 부품 없음
    expect(html).not.toContain("⌄");
    expect(html).not.toContain("d-icon");
    expect(html).not.toMatch(/class="[^"]*(card|chip|badge)/);
    // 묶이지 않은 주 목표는 빈 고리 마디(선 없음), 묶인 것은 lane 이 있다
    expect(html).toMatch(/plan-node plan-node--loose" data-node="w2"/);
    expect(html).toMatch(/data-node="w1" data-lane="\d"/);
    // 끝냄 고리
    expect(html).toContain('data-check="w3"');
  });

  it("목표를 누르면 그 줄기만 켜지고 「닿아 있는 것」이 그 자리에서 펼쳐진다", async () => {
    const f = fakePlan(ladder(), LIFE);
    const todos = [{ id: 1, title: "한강 10km", goalId: "w1", status: "done", dueDate: null, doneAt: "2026-12-08T10:00:00.000Z" }];
    f.api.goalTodos.mockResolvedValue(todos);
    const h = planHarness(f, BEATS);
    await h.act.select(null);
    h.st.view = await f.api.overview();
    h.act.select(h.st.view.levels.month.goals[0]!);
    await vi.waitFor(() => expect(h.st.ui.touch).toEqual(todos));
    const html = h.html();
    expect(html).toContain('class="plan plan--lit"');
    expect(html).toMatch(/data-goal="m1"[^>]*data-lit=""/);
    expect(html).toMatch(/data-goal="w1"[^>]*data-lit=""/);
    expect(html).not.toMatch(/data-goal="w2"[^>]*data-lit/);
    expect(html).toMatch(/data-layer="life"[^>]*data-lit=""/);
    expect(html).toContain("닿아 있는 것");
    expect(html).toContain("한강 10km");
    // 다시 누르면 끈다
    h.act.select(h.st.view.levels.month.goals[0]!);
    expect(h.st.ui.selected).toBeNull();
  });

  it("묶이지 않은 목표를 켜면 OTTO 가 위 목표에 묶을지 묻고, 「묶기」는 parentId PATCH", async () => {
    const goals = ladder();
    goals[3] = { ...goals[3]!, text: "이번 주 러닝 늘리기" };
    const f = fakePlan(goals, LIFE);
    const h = planHarness(f, BEATS);
    h.st.view = await f.api.overview();
    h.act.select(h.st.view.levels.week.goals.find((g) => g.id === "w2")!);
    await vi.waitFor(() => expect(h.st.ui.touch).not.toBeNull());
    expect(h.html()).toContain("‘이번 달 러닝 80km’에 묶을까요?");
    await h.act.bind(h.st.view.levels.week.goals.find((g) => g.id === "w2")!, "m1");
    expect(f.api.patchGoal).toHaveBeenCalledWith("w2", { parentId: "m1" });
  });

  it("목표 더하기: 「+ 이번 주 목표」 → 밑줄 입력 → OTTO 가 세는 법을 되묻고, 「맞아요」 전에는 저장하지 않는다", async () => {
    const f = fakePlan(ladder(), LIFE);
    const h = planHarness(f);
    h.st.view = await f.api.overview();
    expect(h.html()).toContain('data-add="week"');
    h.act.openAdd("week");
    expect(h.html()).toContain('data-adding="week"');
    await h.act.draft("week", "러닝 3번 더");
    expect(h.st.add.week.step).toBe("confirm");
    let html = h.html();
    expect(html).toContain("이렇게 셀게요 — 운동 기록 횟수, 월~일, 3번이면 달성.");
    expect(html).toContain("‘이번 달 러닝 80km’에 묶을게요.");
    expect(html).toContain("맞아요");
    expect(html).toContain("고칠게요");
    expect(f.api.create).not.toHaveBeenCalled();
    // 고칠게요 → 숫자 고치기·체크로
    h.act.setFixing(true);
    h.act.setAdd("week", withTarget(h.st.add.week, 2));
    html = h.html();
    expect(html).toContain("목표 숫자");
    expect(html).toContain("2번이면 달성");
    await h.act.confirm("week");
    expect(f.api.create).toHaveBeenCalledWith(expect.objectContaining({ text: "러닝 3번 더", level: "week", parentId: "m1", measure: expect.objectContaining({ target: 2 }) }));
    expect(h.st.ui.adding).toBeNull();
    expect(h.st.ui.fresh).toMatch(/^g-new-/);
  });

  it("체크로 바꾸면 세는 법이 끝냄 체크가 된다", async () => {
    const f = fakePlan([], LIFE);
    const h = planHarness(f);
    h.st.view = await f.api.overview();
    h.act.openAdd("month");
    await h.act.draft("month", "운동 8번");
    h.act.setAdd("month", withCheck(h.st.add.month, true));
    await h.act.confirm("month");
    expect(f.api.create).toHaveBeenCalledWith(expect.objectContaining({ level: "month", measure: { source: "check" } }));
  });

  it("상한을 넘으면 장 끝에 OTTO 한 마디(저장은 막지 않는다)", async () => {
    const many = Array.from({ length: 6 }, (_, i) => goal(`w${i}`, "week", `주 목표 ${i}`, workout(2)));
    const f = fakePlan(many, LIFE);
    const h = planHarness(f);
    h.st.view = await f.api.overview();
    expect(h.html()).toContain("이번 주 목표가 여섯이에요. 하나 내려놓을까요?");
  });

  it("끝냄 고리·밀어 내려놓기(영수증 되돌리기)·고치기(글이 바뀌면 다시 묻기)·지우기 두 번", async () => {
    const f = fakePlan(ladder(), LIFE);
    const h = planHarness(f);
    h.st.view = await f.api.overview();
    const chk = h.st.view.levels.week.goals.find((g) => g.id === "w3")!;
    await h.act.check(chk);
    expect(f.api.patchGoal).toHaveBeenLastCalledWith("w3", { status: "done" });
    await h.act.dropGoal(h.st.view.levels.week.goals.find((g) => g.id === "w2")!);
    expect(f.api.patchGoal).toHaveBeenLastCalledWith("w2", { status: "dropped" });
    expect(h.html()).toContain("내려놓았어요");
    await h.act.undoDrop();
    expect(f.api.patchGoal).toHaveBeenLastCalledWith("w2", { status: "active" });
    const w1 = h.st.view.levels.week.goals.find((g) => g.id === "w1")!;
    h.act.setEdit({ ...startEdit(w1), text: "러닝 5번" });
    expect(h.html()).toContain('data-edit="w1"');
    await h.act.saveEdit();
    expect(h.st.edit?.step).toBe("confirm");
    expect(h.html()).toContain("글이 바뀌어 다시 셀게요");
    await h.act.saveEdit();
    expect(f.api.patchGoal).toHaveBeenLastCalledWith("w1", expect.objectContaining({ text: "러닝 5번" }));
    h.act.setEdit(startEdit(w1));
    await h.act.remove();
    expect(h.html()).toContain("정말 지우기");
    await h.act.remove();
    expect(f.api.removeGoal).toHaveBeenCalledWith("w1");
  });

  it("인생 고치기는 숫자 칸 없이 PUT", async () => {
    const f = fakePlan([], LIFE);
    const h = planHarness(f);
    h.st.view = await f.api.overview();
    h.act.setLife({ direction: "새 방향.", areas: [{ name: "건강", vision: "오래 뛴다" }] });
    expect(h.html()).toContain("data-life-edit");
    await h.act.saveLife();
    expect(f.api.saveLife).toHaveBeenCalledWith({ direction: "새 방향.", areas: [{ name: "건강", vision: "오래 뛴다" }] });
  });

  it("전부 비면 display 「어디로 가고 싶으세요?」 + 주 단추 하나 + 「이번 주 목표만 먼저」", async () => {
    const f = fakePlan();
    const h = planHarness(f);
    h.st.view = await f.api.overview();
    const html = h.html();
    expect(html).toContain("어디로 가고 싶으세요?");
    expect(html).toContain("OTTO 와 인터뷰로 세우기");
    expect(html.match(/class="d-button/g)?.length).toBe(1);
    expect(html).toContain("이번 주 목표만 먼저");
    h.act.openAdd("week");
    expect(h.html()).toContain('data-adding="week"');
  });

  it("다가오는 해는 core 가 줄 때만 층으로 놓인다", async () => {
    const f = fakePlan(ladder(), LIFE, { upcoming: true });
    const h = planHarness(f);
    h.st.view = await f.api.overview();
    expect(h.html()).toContain('data-layer="nextYear"');
    expect(h.html()).toContain("2027년 목표");
    const g = planHarness(fakePlan(ladder(), LIFE));
    g.st.view = await fakePlan(ladder(), LIFE).api.overview();
    expect(g.html()).not.toContain('data-layer="nextYear"');
  });

  it("#/plan 자리는 계획 화면, #/plan/interview 는 인터뷰, #/plan/review/… 는 돌아보기", () => {
    const r = (h: string) => renderToStaticMarkup(<TabScreen route={parseHash(h).route} />);
    expect(r("#/plan")).toContain("tabscreen--plan");
    expect(r("#/plan/interview")).toContain('aria-label="계획 인터뷰"');
    expect(r("#/plan/review/week/2026-12-07")).toContain('aria-label="돌아보기"');
  });
});

// ── 인터뷰 ─────────────────────────────

function ivHarness(f: ReturnType<typeof fakePlan>) {
  const st = { view: null as InterviewView | null, answer: EMPTY_ANSWER as AnswerState, edit: null as DraftEdit | null };
  const act: InterviewActions = interviewActions(f.api, {
    get: () => st,
    setView: (v) => (st.view = v),
    setAnswer: (a) => (st.answer = a),
    setEdit: (e) => (st.edit = e),
    setBusy: () => {},
    onError: (e) => {
      throw e;
    },
  });
  const html = () => renderToStaticMarkup(<InterviewBody view={st.view} answer={st.answer} edit={st.edit} act={act} />);
  return { st, act, html };
}

describe("인터뷰 — 전체 화면", () => {
  it("시작 화면: display 한 문장 + 주 단추 「처음부터」 + 낱말 둘", () => {
    const h = ivHarness(fakePlan());
    const html = h.html();
    expect(html).toContain('class="plan-full"');
    expect(html).toContain("10분이면 돼요.");
    expect(html.match(/class="d-button/g)?.length).toBe(1);
    expect(html).toContain("인생만");
    expect(html).toContain("올해 목표만");
  });

  it("질문 하나가 display 로 가운데, 위에 「1 / 4」, 답은 아래 OTTO 줄 — 보기는 낱말로 고른다", async () => {
    const f = fakePlan();
    const h = ivHarness(f);
    await h.act.start("all");
    let html = h.html();
    expect(html).toContain("plan-full__page--center");
    expect(html).toMatch(/<h1 class="t-display plan-iv-q__text">인생에서 함께 살펴볼 영역을 골라 주세요.<\/h1>/);
    expect(html).toContain(">1 / 4<");
    expect(html).toContain("data-answer=");
    expect(html).toContain('aria-label="보내기"');
    h.act.setAnswer(togglePick(h.st.answer, "건강"));
    html = h.html();
    expect(html).toMatch(/aria-pressed="true"[^>]*><span class="d-word__text">건강/);
    await h.act.answer();
    expect(f.api.interviewAnswer).toHaveBeenCalledWith("t-iv", ["건강"], "q-areas");
    expect(h.html()).toContain(">2 / 4<");
  });

  it("초안은 고칠 수 있는 글로 놓이고 「확정」해야 저장된다(고친 칸만 PATCH 뒤 confirm)", async () => {
    const f = fakePlan();
    const h = ivHarness(f);
    await h.act.start("all");
    h.act.setAnswer({ text: "", picked: ["건강"] });
    await h.act.answer();
    h.act.setAnswer({ text: "꾸준히", picked: [] });
    await h.act.answer();
    h.act.setAnswer({ text: "책 읽기", picked: [] });
    await h.act.answer();
    expect(h.st.view?.step).toBe("draft");
    expect(f.s.life.direction).toBe("");
    const html = h.html();
    expect(html).toContain("이렇게 정리했어요.");
    expect(html).toContain("확정");
    h.act.setEdit({ ...h.st.edit!, direction: "몸과 마음을 함께 돌본다" });
    expect(draftPatch(h.st.view!.draft!, h.st.edit!)).toEqual({ direction: "몸과 마음을 함께 돌본다" });
    await h.act.confirm();
    expect(f.api.interviewEditDraft).toHaveBeenCalledWith("t-iv", { direction: "몸과 마음을 함께 돌본다" });
    expect(f.api.interviewConfirm).toHaveBeenCalled();
    expect(f.s.life.direction).toBe("몸과 마음을 함께 돌본다");
    expect(h.html()).toContain("계획에 놓았어요.");
  });
});

void IDLE;
