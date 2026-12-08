// 오늘 탭 할 일 줄 동작(U35b) 받아들임(가짜 API): 체크하면 완료 API 를 부르고 줄이 지난 할 일로 간다, 편집 시트에서 반복(매주 월·수)·알림 시각을
// 바꿔 저장하면 PATCH 에 반복 규칙(repeat → 표 repeat_rule)·알림 시각(remindAt → 표 remind_at)이 실린다, 권함 줄 「묶기」가 todo_link API 를 부른다,
// 한 줄 입력으로 넣으면 POST /api/todos, 「후보 N」 을 누르면 후보함이 펼쳐지고 넣기·버리기가 후보 API 를 부른다, 지난 할 일 보기가 끝난 할 일을 보인다.
// DOM 이 없는 시험 환경이라 그리기는 renderToStaticMarkup, 단추 일은 todoActions(가짜 fetch 로 실제 todosApi·candidatesApi)로 본다. 시험 자료는 모두 가짜.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { candidatesApi, type Candidate } from "../candidates/candidates-api.ts";
import type { TodayView } from "./today-api.ts";
import { toggleOpen } from "./today-model.ts";
import { TodayBody, type TodayActions } from "./today-view.tsx";
import { draftOf, patchOf, remindIso, remindParts, repeatForm, repeatRule, repeatText, toggleDay, withDone } from "./todo-model.ts";
import { CAND_KEY, DONE_KEY, UPCOMING_KEY, emptyPane, TodoEditSheet, todoActions, type TodoActions, type TodoPane } from "./todo-view.tsx";
import { todosApi, type Todo } from "./todos-api.ts";

const TODAY = "2026-12-08";
const noop: TodayActions = { accept: async () => {}, bulk: async () => {}, toggle: () => {} };

const todo = (o: Partial<Todo> = {}): Todo => ({
  id: 7,
  title: "보고서 쓰기",
  notes: "",
  dueDate: TODAY,
  dueTime: null,
  remindAt: null,
  repeat: null,
  repeatText: null,
  repeatFrom: null,
  goalId: null,
  projectId: null,
  projectName: null,
  status: "open",
  doneAt: null,
  source: "manual",
  sourceRef: null,
  sort: 0,
  createdAt: "2026-12-07T00:00:00.000Z",
  updatedAt: "2026-12-07T00:00:00.000Z",
  overdue: false,
  ...o,
});

const cand = (id: number, text: string, o: Partial<Candidate> = {}): Candidate => ({
  id,
  kind: "todo",
  text,
  dueDate: null,
  dueTime: null,
  talkRef: "talk:41",
  talk: { id: 41, startedAt: "2026-12-08T05:05:00.000Z", title: "가짜 주간 회의" },
  projectId: null,
  projectName: null,
  status: "pending",
  todoId: null,
  recordLineId: null,
  createdAt: "2026-12-08T06:00:00.000Z",
  decidedAt: null,
  ...o,
});

function view(candidates = 2): TodayView {
  return {
    now: "2026-12-08T01:00:00.000Z",
    date: TODAY,
    weekday: 2,
    strip: null,
    ladder: {
      levels: [],
      todos: [
        { id: 7, title: "보고서 쓰기", overdue: false, dueDate: TODAY, dueTime: null, goalId: null, projectId: null, projectName: null },
        { id: 8, title: "운동 30분", overdue: false, dueDate: null, dueTime: null, goalId: null, projectId: null, projectName: null },
      ],
      candidates,
    },
    board: null,
    events: [],
    g2: null,
    errors: {},
  };
}

// ── 가짜 fetch ─────────────────────────────

interface Call {
  url: string;
  method: string;
  body: unknown;
}
let calls: Call[] = [];
type Route = (c: Call) => unknown;
function fakeFetch(routes: Record<string, Route>) {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const c: Call = { url, method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(c);
      const key = `${c.method} ${url}`;
      const r = routes[key];
      if (!r) return new Response(JSON.stringify({ error: "not_found", message: key }), { status: 404, headers: { "content-type": "application/json" } });
      return new Response(JSON.stringify(r(c)), { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
}

/** 오늘 한 장·할 일 칸 상태를 들고 todoActions 를 만든다 */
function harness(v0 = view()) {
  const s = { v: v0, p: emptyPane() as TodoPane, reloads: 0, errors: [] as unknown[] };
  const act = todoActions(todosApi, candidatesApi, {
    view: (f) => void (s.v = f(s.v)),
    pane: (f) => void (s.p = f(s.p)),
    reload: () => void s.reloads++,
    onError: (e) => void s.errors.push(e),
    date: () => TODAY,
  });
  return { s, act };
}

const html = (v: TodayView, open: Set<string> = new Set(), pane: TodoPane = emptyPane(), tact?: TodoActions) =>
  renderToStaticMarkup(<TodayBody view={v} open={open} act={noop} pane={pane} {...(tact ? { tact } : {})} />);
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  calls = [];
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("완료 체크", () => {
  it("줄마다 체크 단추가 있고, 누르면 POST /api/todos/:id/done 을 부르고 줄이 지난 할 일로 간다", async () => {
    expect(html(view())).toMatch(/data-done="7"/);
    fakeFetch({ "POST /api/todos/7/done": () => ({ todo: todo({ status: "done", doneAt: "2026-12-08T02:00:00.000Z" }), next: null }) });
    const { s, act } = harness();
    await act.check(7);
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(["POST /api/todos/7/done"]);
    expect(s.v.ladder!.todos.map((t) => t.id)).toEqual([8]);
    expect(s.p.done!.map((t) => t.id)).toEqual([7]);
    expect(s.p.busy).toBeNull();
    expect(s.reloads).toBe(1);
    // 그림: 오늘 목록에서 빠지고, 지난 할 일을 펼치면 거기 있다
    const out = html(s.v, new Set([DONE_KEY]), s.p);
    const list = out.slice(out.indexOf('class="today-todos__list"'), out.indexOf('data-block="done"'));
    expect(list).not.toContain("보고서 쓰기");
    const done = out.slice(out.indexOf('data-block="done-list"'));
    expect(done).toMatch(/data-done-todo="7"/);
    expect(done).toContain("보고서 쓰기");
    expect(done).toContain("12월 8일 끝냄");
  });

  it("반복 할 일을 끝내면 다음 것이 오늘 것일 때만 목록에 남는다", () => {
    const later = withDone(view(), 7, todo({ id: 9, dueDate: "2026-12-10" }));
    expect(later.ladder!.todos.map((t) => t.id)).toEqual([8]);
    const same = withDone(view(), 7, todo({ id: 9, dueDate: TODAY }));
    expect(same.ladder!.todos.map((t) => t.id)).toEqual([8, 9]);
  });

  it("완료가 실패하면 줄은 남고 오류를 알린다", async () => {
    fakeFetch({});
    const { s, act } = harness();
    await act.check(7);
    expect(s.v.ladder!.todos.map((t) => t.id)).toEqual([7, 8]);
    expect(s.errors).toHaveLength(1);
  });
});

describe("편집 시트", () => {
  it("제목을 누르면 GET /api/todos/:id 로 열고(목표·프로젝트 목록·권함도 받음) 시트에 여덟 칸이 있다", async () => {
    expect(html(view())).toMatch(/data-edit="7"/);
    fakeFetch({
      "GET /api/todos/7": () => ({ todo: todo({ notes: "가짜 메모" }) }),
      [`GET /api/plan/goals?date=${TODAY}`]: () => ({ goals: [{ id: "w1", level: "week", text: "운동 4번", status: "active" }] }),
      "GET /api/projects": () => ({ now: 0, projects: [{ id: "p1", name: "가짜앱" }], quietOver30d: [] }),
      "GET /api/todos/7/suggest": () => ({ goals: [], projects: [], by: "words" }),
    });
    const { s, act } = harness();
    await act.edit(7);
    expect(s.p.editing!.todo.notes).toBe("가짜 메모");
    expect(s.p.editing!.options).toEqual({ goals: [{ id: "w1", text: "운동 4번", level: "week" }], projects: [{ id: "p1", name: "가짜앱" }] });
    const out = renderToStaticMarkup(<TodoEditSheet editing={s.p.editing!} date={TODAY} act={act} />);
    for (const name of ["title", "notes", "dueDate", "dueTime", "repeat", "remindDate", "remindTime", "goalId", "projectId"]) expect(out, name).toContain(`name="${name}"`);
    for (const label of ["제목", "메모", "날짜", "시각", "반복", "알림 시각", "목표", "프로젝트"]) expect(out, label).toContain(label);
    expect(out).toContain("이번 주 · 운동 4번");
    expect(out).toContain("가짜앱");
  });

  it("반복(매주 월·수)·알림 시각을 바꿔 저장하면 PATCH 에 반복 규칙·알림 시각만 실린다", async () => {
    fakeFetch({
      "PATCH /api/todos/7": (c) => ({ todo: todo({ repeat: (c.body as { repeat: string }).repeat, remindAt: "2026-12-08T00:00:00.000Z" }) }),
    });
    const { s, act } = harness();
    s.p = { ...s.p, editing: { todo: todo(), options: null, suggest: [] } };
    // 시트에서 하는 일: 반복 「매주」 고르고 월·수 켬, 알림 시각 09:00
    const t = todo();
    let d = draftOf(t, TODAY);
    d = { ...d, repeat: toggleDay(toggleDay({ ...d.repeat, kind: "weekly" }, "WE"), "MO"), remindTime: "09:00" };
    expect(repeatText(d.repeat)).toBe("매주 월·수");
    await act.save(t, d);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe("PATCH");
    expect(calls[0]!.url).toBe("/api/todos/7");
    // core 칸 이름 repeat·remindAt(표 칸 repeat_rule·remind_at — api/todos.ts TodoFields)
    expect(calls[0]!.body).toEqual({ repeat: "FREQ=WEEKLY;BYDAY=MO,WE", remindAt: "2026-12-08T09:00:00+09:00" });
    expect(s.p.editing).toBeNull();
    expect(s.reloads).toBe(1);
  });

  it("바뀐 칸이 없으면 부르지 않고 닫는다, 비운 칸은 null 로 보낸다", async () => {
    fakeFetch({ "PATCH /api/todos/7": () => ({ todo: todo({ dueDate: null }) }) });
    const { s, act } = harness();
    const t = todo({ repeat: "FREQ=DAILY", remindAt: "2026-12-08T00:00:00.000Z", goalId: "w1" });
    s.p = { ...s.p, editing: { todo: t, options: null, suggest: [] } };
    await act.save(t, draftOf(t, TODAY));
    expect(calls).toHaveLength(0);
    expect(s.p.editing).toBeNull();
    // 같은 순간을 다른 시간대로 써도 바뀐 것이 아니다
    expect(draftOf(t, TODAY).remindTime).toBe("09:00");
    const cleared = { ...draftOf(t, TODAY), dueDate: "", repeat: { kind: "none" as const, days: [], monthDay: 1 }, remindTime: "", goalId: "" };
    expect(patchOf(t, cleared, TODAY)).toEqual({ dueDate: null, repeat: null, remindAt: null, goalId: null });
  });

  it("반복 규칙 고르기 ↔ RRULE(core repeat.ts 와 같은 꼴)", () => {
    for (const r of ["FREQ=DAILY", "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", "FREQ=WEEKLY;BYDAY=MO,WE", "FREQ=MONTHLY;BYMONTHDAY=15"]) expect(repeatRule(repeatForm(r))).toBe(r);
    expect(repeatForm("FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR").kind).toBe("weekdays");
    expect(repeatRule({ kind: "weekly", days: [], monthDay: 1 })).toBeNull();
    expect(repeatForm(null).kind).toBe("none");
    expect(remindParts("2026-12-08T00:30:00.000Z")).toEqual({ date: TODAY, time: "09:30" });
    expect(remindIso("", "07:00", "2026-12-09")).toBe("2026-12-09T07:00:00+09:00");
    expect(remindIso("2026-12-08", "", TODAY)).toBeNull();
  });
});

describe("권함 줄", () => {
  const sug = { goals: [{ kind: "goal" as const, id: "w1", text: "운동 4번", why: ["운동"], score: 1 }], projects: [], by: "words" };

  it("한 줄 입력으로 넣으면 POST /api/todos 를 부르고 목록에 붙고, OTTO 권함이 그 줄 아래 권함 줄로 온다", async () => {
    expect(html(view())).toMatch(/<form class="todo-add" data-block="todo-add">.*name="title"/);
    fakeFetch({
      "POST /api/todos": () => ({ todo: todo({ id: 21, title: "운동 30분 더", dueDate: null }), created: true }),
      "GET /api/todos/21/suggest": () => sug,
    });
    const { s, act } = harness();
    expect(await act.add("   ")).toBe(false);
    expect(calls).toHaveLength(0);
    expect(await act.add("  운동 30분 더 ")).toBe(true);
    expect(calls[0]).toEqual({ url: "/api/todos", method: "POST", body: { title: "운동 30분 더" } });
    expect(s.v.ladder!.todos.map((t) => t.id)).toEqual([7, 8, 21]);
    await flush();
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(["POST /api/todos", "GET /api/todos/21/suggest"]);
    expect(s.p.suggests[21]!.map((x) => x.id)).toEqual(["w1"]);
    const out = html(s.v, new Set(), s.p);
    expect(out).toMatch(/data-suggest-for="21"/);
    expect(out).toContain("목표 「운동 4번」");
    expect(out).toMatch(/data-link="goal:w1"/);
  });

  it("「묶기」는 todo_link API(POST /api/todos/:id/link)를 부르고 권함 줄이 사라진다", async () => {
    fakeFetch({ "POST /api/todos/8/link": () => ({ todo: todo({ id: 8, title: "운동 30분", dueDate: null, goalId: "w1" }) }) });
    const { s, act } = harness();
    s.p = { ...s.p, suggests: { 8: sug.goals } };
    expect(await act.link(8, sug.goals[0]!)).toBe(true);
    expect(calls).toEqual([{ url: "/api/todos/8/link", method: "POST", body: { goalId: "w1" } }]);
    expect(s.p.suggests[8]).toBeUndefined();
    expect(s.v.ladder!.todos.find((t) => t.id === 8)!.goalId).toBe("w1");
    expect(html(s.v, new Set(), s.p)).not.toContain("data-suggest-for=");
    // 프로젝트 권함은 projectId 로
    fakeFetch({ "POST /api/todos/8/link": () => ({ todo: todo({ id: 8, dueDate: null, projectId: "p1" }) }) });
    await act.link(8, { kind: "project", id: "p1", text: "가짜앱", why: [], score: 1 });
    expect(calls[0]!.body).toEqual({ projectId: "p1" });
  });

  it("「아니요」는 API 없이 줄만 접는다", () => {
    fakeFetch({});
    const { s, act } = harness();
    s.p = { ...s.p, suggests: { 8: sug.goals } };
    act.dismiss(8);
    expect(s.p.suggests).toEqual({});
    expect(calls).toHaveLength(0);
  });
});

describe("후보 N 펼침", () => {
  it("「후보 N」 줄을 누르면 후보함이 펼쳐지고(후보 API 로 받음) 줄마다 어느 대화에서 나왔나 한 줄이 있다", async () => {
    const closed = html(view(2));
    expect(closed).toMatch(/data-block="candidates" aria-expanded="false" data-toggle="todo:candidates"/);
    expect(closed).not.toContain('data-block="candidate-box"');
    fakeFetch({ "GET /api/candidates?status=pending": () => ({ candidates: [cand(11, "가짜 후보 하나"), cand(12, "가짜 후보 둘", { kind: "promise", dueDate: "2026-12-11", talk: null, talkRef: null })], pending: 2 }) });
    const { s, act } = harness();
    await act.loadCandidates();
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(["GET /api/candidates?status=pending"]);
    const open = toggleOpen(new Set(), CAND_KEY);
    const out = html(s.v, open, s.p);
    expect(out).toContain('aria-expanded="true" data-toggle="todo:candidates"');
    const box = out.slice(out.indexOf('data-block="candidate-box"'));
    expect(box).toMatch(/data-candidate="11"/);
    expect(box).toContain("12월 8일(화) 14:05 대화, 가짜 주간 회의");
    expect(box).toMatch(/href="#\/heard\/talks\/41" data-talk="41"/);
    expect(box).toContain("약속, 12월 11일");
    expect(box).toMatch(/data-cand-accept="11"/);
    expect(box).toMatch(/data-cand-drop="12"/);
    // 받기 전에는 받는 중
    expect(html(view(2), open, emptyPane())).toContain("후보를 불러오는 중");
  });

  it("넣기·버리기가 후보 API 를 부르고 줄이 빠지며 후보 수가 준다", async () => {
    fakeFetch({
      "POST /api/candidates/11/accept": () => ({ candidate: cand(11, "가짜 후보 하나", { status: "accepted", todoId: 30 }), todo: { id: 30, title: "가짜 후보 하나" }, recordLineId: null }),
      "POST /api/candidates/12/drop": () => ({ candidate: cand(12, "가짜 후보 둘", { status: "dropped" }) }),
    });
    const { s, act } = harness(view(2));
    s.p = { ...s.p, cands: [cand(11, "가짜 후보 하나"), cand(12, "가짜 후보 둘")] };
    await act.cand.accept(11);
    expect(s.p.cands!.map((c) => c.id)).toEqual([12]);
    expect(s.v.ladder!.candidates).toBe(1);
    expect(s.reloads).toBe(1); // 넣은 할 일을 오늘 목록에 보이려고
    await act.cand.drop(12);
    expect(s.p.cands).toEqual([]);
    expect(s.v.ladder!.candidates).toBe(0);
    expect(s.p.candBusy).toBeNull();
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(["POST /api/candidates/11/accept", "POST /api/candidates/12/drop"]);
    // 다 처리하면 후보 줄도 없다
    expect(html(s.v, new Set([CAND_KEY]), s.p)).not.toContain('data-block="candidates"');
  });
});

describe("지난 할 일", () => {
  it("「지난 할 일」 줄을 누르면 GET /api/todos?view=done 으로 끝난 할 일을 보이고, 되살리기는 reopen API", async () => {
    const closed = html(view());
    expect(closed).toMatch(/data-block="done" aria-expanded="false" data-toggle="todo:done"/);
    expect(closed).not.toContain('data-block="done-list"');
    fakeFetch({
      "GET /api/todos?view=done&limit=30": () => ({ todos: [todo({ id: 3, title: "가짜 끝낸 일", status: "done", doneAt: "2026-12-07T10:00:00.000Z", projectName: "가짜앱" })] }),
      "POST /api/todos/3/reopen": () => ({ todo: todo({ id: 3, title: "가짜 끝낸 일", dueDate: null }) }),
    });
    const { s, act } = harness();
    await act.loadDone();
    const out = html(s.v, new Set([DONE_KEY]), s.p);
    const list = out.slice(out.indexOf('data-block="done-list"'));
    expect(list).toContain("가짜 끝낸 일");
    expect(list).toContain("12월 7일 끝냄, 가짜앱");
    expect(list).toMatch(/data-reopen="3"/);
    await act.reopen(3);
    expect(s.p.done).toEqual([]);
    expect(s.v.ladder!.todos.map((t) => t.id)).toEqual([7, 8, 3]);
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(["GET /api/todos?view=done&limit=30", "POST /api/todos/3/reopen"]);
    expect(html(view(), new Set([DONE_KEY]), { ...emptyPane(), done: [] })).toContain("끝낸 할 일이 없어요");
  });
});

describe("다가오는 할 일(G4-1)", () => {
  const open = (list: Todo[]) => ({ "GET /api/todos?view=open&limit=500": () => ({ todos: list }) });
  const future = [
    todo({ id: 21, title: "가짜 다음 주 일", dueDate: "2026-12-15" }),
    todo({ id: 20, title: "가짜 내일 일", dueDate: "2026-12-09", dueTime: "14:00", projectName: "가짜앱" }),
    todo({ id: 22, title: "가짜 오늘 일", dueDate: TODAY }),
    todo({ id: 23, title: "가짜 날짜 없는 일", dueDate: null }),
    todo({ id: 24, title: "가짜 지난 일", dueDate: "2026-12-01", overdue: true }),
  ];

  it("접힌 줄은 개수 배지 없이 「다가오는 할 일」 한 줄, 펼치면 내일 이후만 날짜 오름차순", async () => {
    const closed = html(view());
    expect(closed).toMatch(/data-block="upcoming" aria-expanded="false" data-toggle="todo:upcoming"/);
    expect(closed).not.toContain('data-block="upcoming-list"');
    fakeFetch(open(future));
    const { s, act } = harness();
    await act.loadUpcoming();
    expect(s.p.upcoming!.map((t) => t.id)).toEqual([20, 21]);
    const out = html(s.v, new Set([UPCOMING_KEY]), s.p);
    const list = out.slice(out.indexOf('data-block="upcoming-list"'), out.indexOf('data-block="done"'));
    expect(list.indexOf("가짜 내일 일")).toBeGreaterThan(-1);
    expect(list.indexOf("가짜 내일 일")).toBeLessThan(list.indexOf("가짜 다음 주 일"));
    expect(list).toContain("12월 9일 14:00, 가짜앱");
    expect(list).not.toContain("가짜 오늘 일");
    expect(list).not.toContain("가짜 날짜 없는 일");
    expect(list).not.toContain("가짜 지난 일");
    expect(list).toMatch(/data-edit="20"/);
  });

  it("없으면 빈 글, 받는 중이면 불러오는 글", () => {
    expect(html(view(), new Set([UPCOMING_KEY]), { ...emptyPane(), upcoming: [] })).toContain("다가오는 할 일이 없어요");
    expect(html(view(), new Set([UPCOMING_KEY]))).toContain("다가오는 할 일을 불러오는 중");
  });

  it("편집 시트에서 날짜를 내일로 바꾸면 오늘 목록에서 빠지고 다가오는 목록에 나타난다", async () => {
    fakeFetch({
      ...open([]),
      "PATCH /api/todos/7": () => ({ todo: todo({ dueDate: "2026-12-09" }) }),
    });
    const { s, act } = harness();
    await act.loadUpcoming();
    expect(s.p.upcoming).toEqual([]);
    await act.save(todo(), { ...draftOf(todo(), TODAY), dueDate: "2026-12-09" });
    expect(s.v.ladder!.todos.map((t) => t.id)).toEqual([8]);
    expect(s.p.upcoming!.map((t) => t.id)).toEqual([7]);
  });

  it("다가오는 줄에서 날짜를 오늘로 당기면 오늘 목록으로 오고 다가오는 목록에서 빠진다", async () => {
    const t20 = todo({ id: 20, title: "가짜 내일 일", dueDate: "2026-12-09" });
    fakeFetch({
      ...open([t20]),
      "PATCH /api/todos/20": () => ({ todo: { ...t20, dueDate: TODAY } }),
    });
    const { s, act } = harness();
    await act.loadUpcoming();
    expect(s.p.upcoming!.map((t) => t.id)).toEqual([20]);
    await act.save(t20, { ...draftOf(t20, TODAY), dueDate: TODAY });
    expect(s.p.upcoming).toEqual([]);
    expect(s.v.ladder!.todos.map((t) => t.id)).toEqual([7, 8, 20]);
  });

  it("다가오는 줄 체크는 같은 done 이고 줄이 빠진다(반복이면 다음 것이 앞날일 때 들어온다)", async () => {
    const t20 = todo({ id: 20, dueDate: "2026-12-09" });
    fakeFetch({
      ...open([t20]),
      "POST /api/todos/20/done": () => ({ todo: { ...t20, status: "done" }, next: todo({ id: 25, dueDate: "2026-12-16" }) }),
    });
    const { s, act } = harness();
    await act.loadUpcoming();
    await act.check(20);
    expect(s.p.upcoming!.map((t) => t.id)).toEqual([25]);
  });

  it("펼치기 전(null)에는 고쳐도 목록을 만들지 않는다", async () => {
    fakeFetch({ "PATCH /api/todos/7": () => ({ todo: todo({ dueDate: "2026-12-09" }) }) });
    const { s, act } = harness();
    await act.save(todo(), { ...draftOf(todo(), TODAY), dueDate: "2026-12-09" });
    expect(s.p.upcoming).toBeNull();
  });
});
