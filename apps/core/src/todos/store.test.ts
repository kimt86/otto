// 할 일 저장소·반복·권하기 시험(U21). 시험 자료는 모두 가짜(실제 할 일·이름 없음).
// 시계는 2026-12-07(월) 10:00 KST 로 고정한다.
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { migrate } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { insertFakeGoal } from "../plan/fake-goal.ts";
import { describeRepeat, nextDate, normalizeRepeat, RepeatRuleError } from "./repeat.ts";
import { TodoError, TodoStore } from "./store.ts";
import { sameWord, suggestByWords, WordOverlapSuggester, words } from "./suggest.ts";

const MON = Date.parse("2026-12-07T10:00:00+09:00");
let clock = MON;
let repo: Repo;
let store: TodoStore;

function addProject(id: string, name: string, archived = false) {
  repo.db
    .prepare("INSERT INTO projects (id, name, kind, created_by, created_at, archived_at) VALUES (?, ?, 'manual', 'user', ?, ?)")
    .run(id, name, "2026-12-01T00:00:00.000Z", archived ? "2026-12-02T00:00:00.000Z" : null);
}

beforeEach(() => {
  clock = MON;
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  migrate(db);
  repo = new Repo(db);
  store = new TodoStore({ repo, bus: new EventBus(repo), now: () => clock });
});

describe("할 일 만들기·완료·되살리기·지우기", () => {
  it("목표·프로젝트 없이 만들 수 있고, 완료하면 done_at 이 찍히고 오늘 목록에서 빠지고 끝낸 목록에 나온다", () => {
    const { todo, created } = store.create({ title: "가짜 서류 내기" });
    expect(created).toBe(true);
    expect(todo).toMatchObject({ status: "open", goalId: null, projectId: null, dueDate: null, source: "manual", doneAt: null });
    expect(store.listToday().map((t) => t.id)).toEqual([todo.id]);

    clock = MON + 3600_000;
    const { todo: done, next } = store.complete(todo.id);
    expect(next).toBeNull();
    expect(done.status).toBe("done");
    expect(done.doneAt).toBe(new Date(clock).toISOString());
    const row = repo.db.prepare("SELECT done_at FROM todos WHERE id = ?").get(todo.id) as { done_at: string };
    expect(row.done_at).toBe(done.doneAt);
    expect(store.listToday()).toEqual([]);
    expect(store.listFinished().map((t) => t.id)).toEqual([todo.id]);
    expect(store.listFinished({ from: "2026-12-07", to: "2026-12-07" }).map((t) => t.id)).toEqual([todo.id]);
    expect(store.listFinished({ from: "2026-12-08" })).toEqual([]);

    const back = store.reopen(todo.id);
    expect(back).toMatchObject({ status: "open", doneAt: null });
    expect(store.listToday().map((t) => t.id)).toEqual([todo.id]);
    expect(store.listFinished()).toEqual([]);

    expect(store.drop(todo.id).status).toBe("dropped");
    expect(store.listToday()).toEqual([]);
    expect(store.listFinished({ status: "dropped" }).map((t) => t.id)).toEqual([todo.id]);

    expect(store.remove(todo.id)).toBe(true);
    expect(store.get(todo.id)).toBeNull();
    expect(store.remove(todo.id)).toBe(false);
    const actions = repo.listAudit().filter((a) => a.target === `todo:${todo.id}`).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["todos.created", "todos.done", "todos.reopened", "todos.dropped", "todos.deleted"]));
    // 감사 로그에는 제목 글이 없다
    expect(JSON.stringify(repo.listAudit())).not.toContain("가짜 서류");
  });

  it("오늘 목록 = 날짜 없음 + 오늘 마감 + 지난 마감(밀림 표시), 내일 마감은 빠진다. 마감 있는 것 먼저", () => {
    const none = store.create({ title: "날짜 없음" }).todo;
    const today = store.create({ title: "오늘", dueDate: "2026-12-07", dueTime: "15:00" }).todo;
    const past = store.create({ title: "지난", dueDate: "2026-12-03" }).todo;
    const future = store.create({ title: "내일", dueDate: "2026-12-08" }).todo;
    const list = store.listToday();
    expect(list.map((t) => t.id)).toEqual([past.id, today.id, none.id]);
    expect(list.find((t) => t.id === past.id)!.overdue).toBe(true);
    expect(list.find((t) => t.id === today.id)!.overdue).toBe(false);
    expect(store.listOpen().map((t) => t.id)).toContain(future.id);
    // 한국 날짜 기준: 12-07 23:30 KST(= 14:30Z)도 아직 12-07
    clock = Date.parse("2026-12-07T23:30:00+09:00");
    expect(store.listToday().map((t) => t.id)).not.toContain(future.id);
    clock = Date.parse("2026-12-08T00:10:00+09:00");
    expect(store.listToday().map((t) => t.id)).toContain(future.id);
  });

  it("고치기는 준 칸만, null 은 비우기. 틀린 칸은 invalid", () => {
    const t = store.create({ title: "가짜", dueDate: "2026-12-09", notes: "메모" }).todo;
    const u = store.update(t.id, { dueDate: null, title: "고친 가짜" });
    expect(u).toMatchObject({ title: "고친 가짜", dueDate: null, notes: "메모" });
    expect(() => store.update(t.id, { dueDate: "2026-02-30" })).toThrow(TodoError);
    expect(() => store.update(t.id, { dueTime: "25:00" })).toThrow(TodoError);
    expect(() => store.update(t.id, { status: "done" })).toThrow(TodoError);
    expect(() => store.create({ title: "" })).toThrow(TodoError);
    expect(() => store.create({ title: "x", remindAt: "2026-12-08 09:00" })).toThrow(TodoError);
    expect(() => store.update(999, { title: "x" })).toThrow(TodoError);
  });

  it("같은 (source, source_ref) 로 두 번 넣으면 한 줄, source_ref 없으면 매번 새 줄", () => {
    const a = store.create({ title: "가져온 할 일" }, { source: "google", sourceRef: "g-123" });
    const b = store.create({ title: "가져온 할 일(다시)" }, { source: "google", sourceRef: "g-123" });
    expect(a.created).toBe(true);
    expect(b.created).toBe(false);
    expect(b.todo.id).toBe(a.todo.id);
    expect(b.todo.title).toBe("가져온 할 일");
    // 다른 출처의 같은 ref 는 다른 줄
    expect(store.create({ title: "나날로그" }, { source: "nanalog", sourceRef: "g-123" }).created).toBe(true);
    store.create({ title: "손으로" });
    store.create({ title: "손으로" });
    const n = repo.db.prepare("SELECT source, COUNT(*) AS n FROM todos GROUP BY source ORDER BY source").all();
    expect(n).toEqual([
      { source: "google", n: 1 },
      { source: "manual", n: 2 },
      { source: "nanalog", n: 1 },
    ]);
    // 표 자체도 막는다(부분 UNIQUE 인덱스)
    expect(() =>
      repo.db.prepare("INSERT INTO todos (title, source, source_ref, created_at, updated_at) VALUES ('x', 'google', 'g-123', 'a', 'a')").run(),
    ).toThrow(/UNIQUE/);
  });
});

describe("목표·프로젝트 묶기", () => {
  it("project_id 는 하나만 — 새로 묶으면 바뀌고, null 이면 떼고, 없는 프로젝트·배열은 invalid", () => {
    addProject("p1", "가짜 앱");
    addProject("p2", "이사 준비");
    const t = store.create({ title: "견적 받기", projectId: "p1" }).todo;
    expect(t).toMatchObject({ projectId: "p1", projectName: "가짜 앱" });
    expect(store.link(t.id, { projectId: "p2" })).toMatchObject({ projectId: "p2", projectName: "이사 준비" });
    expect(() => store.link(t.id, { projectId: ["p1", "p2"] })).toThrow(TodoError);
    expect(() => store.link(t.id, { projectId: "nope" })).toThrow(/없는 프로젝트/);
    // 목표는 goals 표의 것만(v32 — U26 이 잇는다)
    expect(() => store.link(t.id, { goalId: "g-1" })).toThrow(/없는 목표/);
    insertFakeGoal(repo.db, "g-1");
    expect(store.link(t.id, { goalId: "g-1" })).toMatchObject({ goalId: "g-1", projectId: "p2" });
    expect(store.link(t.id, { projectId: null })).toMatchObject({ projectId: null, goalId: "g-1" });
    // 프로젝트를 지우면 할 일은 남고 묶음만 빠진다
    store.link(t.id, { projectId: "p1" });
    repo.db.prepare("DELETE FROM projects WHERE id = 'p1'").run();
    expect(store.get(t.id)!.projectId).toBeNull();
    expect(store.listOpen({ goalId: "g-1" }).map((x) => x.id)).toEqual([t.id]);
  });

  it("권하기: '운동' 목표에 '헬스 가기' 는 안 권하고 '운동 30분' 은 권한다. 프로젝트 이름도 겹치면 후보, 보관·이미 묶인 것은 뺌", async () => {
    store.setGoalSource(() => [
      { id: "g-run", text: "운동" },
      { id: "g-read", text: "책 24권 읽기" },
    ]);
    addProject("p1", "가짜 앱 출시");
    addProject("p2", "옛 앱", true);
    const gym = store.create({ title: "헬스 가기" }).todo;
    const run = store.create({ title: "운동 30분" }).todo;
    const app = store.create({ title: "앱 스크린샷 찍기", projectId: null }).todo;
    expect((await store.suggest(gym.id)).goals).toEqual([]);
    const s = await store.suggest(run.id);
    expect(s.by).toBe("word-overlap");
    expect(s.goals.map((g) => g.id)).toEqual(["g-run"]);
    expect(s.goals[0]!.why).toEqual(["운동"]);
    expect(s.projects).toEqual([]);
    const a = await store.suggest(app.id);
    expect(a.projects.map((p) => p.id)).toEqual(["p1"]);
    store.link(app.id, { projectId: "p1" });
    expect((await store.suggest(app.id)).projects).toEqual([]);
    // 권하기는 묶지 않는다
    expect(store.get(run.id)!.goalId).toBeNull();
  });

  it("권하기는 바꿔 끼울 수 있다(모델 권하기 자리)", async () => {
    const t = store.create({ title: "아무거나" }).todo;
    store.setGoalSource(() => [{ id: "g", text: "전혀 다른 말" }]);
    store.setSuggester({ name: "fake-model", suggest: async (_t, targets) => targets.map((x) => ({ ...x, why: ["모델이 고름"], score: 1 })) });
    const s = await store.suggest(t.id);
    expect(s).toMatchObject({ by: "fake-model", goals: [{ id: "g", why: ["모델이 고름"] }] });
  });

  it("목표가 없으면 목표 후보는 비어 있고, 기본 출처는 goals 표의 진행 중 목표를 읽는다", () => {
    expect(store.targets().filter((t) => t.kind === "goal")).toEqual([]);
    insertFakeGoal(repo.db, "g-a", "운동 4번");
    insertFakeGoal(repo.db, "g-b", "내려놓은 목표", "dropped");
    expect(store.targets().filter((t) => t.kind === "goal")).toEqual([{ kind: "goal", id: "g-a", text: "운동 4번" }]);
  });

  it("목표를 지우면 묶인 할 일은 남고 묶음만 빠진다(트리거), 표에 바로 없는 goal_id 를 넣으면 막힌다", () => {
    insertFakeGoal(repo.db, "g-x");
    const t = store.create({ title: "묶인 일", goalId: "g-x" }).todo;
    repo.db.prepare("DELETE FROM goals WHERE id = 'g-x'").run();
    expect(store.get(t.id)!.goalId).toBeNull();
    expect(() => repo.db.prepare("UPDATE todos SET goal_id = 'nope' WHERE id = ?").run(t.id)).toThrow(/goal_not_found/);
  });
});

describe("반복", () => {
  it("매주 월·수 할 일을 월요일에 완료하면 수요일 날짜로 다음 할 일이 하나 생긴다(시각 고정)", () => {
    addProject("p1", "가짜 앱");
    insertFakeGoal(repo.db, "g-1");
    const t = store.create({ title: "주간 정리", dueDate: "2026-12-07", dueTime: "09:30", remindAt: "2026-12-07T09:00:00+09:00", repeat: "FREQ=WEEKLY;BYDAY=WE,MO", projectId: "p1", goalId: "g-1" }).todo;
    expect(t.repeat).toBe("FREQ=WEEKLY;BYDAY=MO,WE");
    expect(t.repeatText).toBe("매주 월·수");
    const { next } = store.complete(t.id);
    expect(next).toMatchObject({ title: "주간 정리", dueDate: "2026-12-09", dueTime: "09:30", status: "open", repeat: t.repeat, repeatFrom: t.id, projectId: "p1", goalId: "g-1" });
    expect(next!.remindAt).toBe(new Date("2026-12-09T09:00:00+09:00").toISOString());
    // 다시 완료해도(되살렸다가) 다음 것은 하나만
    store.reopen(t.id);
    expect(store.complete(t.id).next!.id).toBe(next!.id);
    expect(store.listOpen().filter((x) => x.title === "주간 정리")).toHaveLength(1);
    // 다음 것을 끝내면 그다음 월요일
    expect(store.complete(next!.id).next!.dueDate).toBe("2026-12-14");
  });

  it("밀린 반복 할 일을 늦게 끝내면 다음 것은 오늘 뒤 첫 규칙 날, 마감일 없는 반복은 오늘부터 첫 규칙 날로 시작", () => {
    const late = store.create({ title: "물 주기", dueDate: "2026-12-02", repeat: "FREQ=WEEKLY;BYDAY=WE" }).todo; // 지난 수요일
    expect(store.complete(late.id).next!.dueDate).toBe("2026-12-09");
    const daily = store.create({ title: "약 먹기", repeat: "daily" }).todo;
    expect(daily.dueDate).toBe("2026-12-07");
    expect(store.complete(daily.id).next!.dueDate).toBe("2026-12-08");
    const monthly = store.create({ title: "카드값", repeat: "FREQ=MONTHLY;BYMONTHDAY=31" }).todo;
    expect(monthly.dueDate).toBe("2026-12-31");
    clock = Date.parse("2026-12-31T12:00:00+09:00");
    expect(store.complete(monthly.id).next!.dueDate).toBe("2027-01-31");
    expect(() => store.create({ title: "x", repeat: "FREQ=YEARLY" })).toThrow(TodoError);
  });

  it("버린 반복 할 일은 다음 것을 만들지 않는다", () => {
    const t = store.create({ title: "x", dueDate: "2026-12-07", repeat: "weekdays" }).todo;
    store.drop(t.id);
    expect(store.listOpen()).toEqual([]);
  });

  it("규칙 풀기·다음 날짜", () => {
    expect(normalizeRepeat("weekdays")).toBe("FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR");
    expect(normalizeRepeat("RRULE:freq=daily")).toBe("FREQ=DAILY");
    expect(normalizeRepeat("")).toBeNull();
    expect(describeRepeat("FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR")).toBe("평일");
    expect(describeRepeat("FREQ=MONTHLY;BYMONTHDAY=15")).toBe("매월 15일");
    for (const bad of ["FREQ=WEEKLY", "FREQ=WEEKLY;BYDAY=XX", "FREQ=DAILY;INTERVAL=2", "FREQ=MONTHLY;BYMONTHDAY=32", "FREQ=HOURLY", "FREQ"]) {
      expect(() => normalizeRepeat(bad)).toThrow(RepeatRuleError);
    }
    // 평일: 금 → 월
    expect(nextDate("weekdays", "2026-12-11")).toBe("2026-12-14");
    // 매월 31일: 1월 31일 → 2월 28일(말일)
    expect(nextDate("FREQ=MONTHLY;BYMONTHDAY=31", "2027-01-31")).toBe("2027-02-28");
    expect(nextDate("FREQ=MONTHLY;BYMONTHDAY=15", "2026-12-15")).toBe("2027-01-15");
  });
});

describe("알림 시각", () => {
  it("reminders(from, to) 는 열린 할 일 중 그 사이 알림만(알림 엔진 U30 이 읽음)", () => {
    const a = store.create({ title: "a", remindAt: "2026-12-07T11:00:00+09:00" }).todo;
    const b = store.create({ title: "b", remindAt: "2026-12-07T13:00:00+09:00" }).todo;
    store.create({ title: "c" });
    expect(a.remindAt).toBe("2026-12-07T02:00:00.000Z");
    expect(store.reminders("2026-12-07T10:00:00+09:00", "2026-12-07T12:00:00+09:00").map((t) => t.id)).toEqual([a.id]);
    store.complete(a.id);
    expect(store.reminders("2026-12-07T00:00:00+09:00", "2026-12-08T00:00:00+09:00").map((t) => t.id)).toEqual([b.id]);
  });
});

describe("낱말 겹침", () => {
  it("낱말·같은 말", () => {
    expect(words("운동 30분, 헬스 가기!")).toEqual(["운동", "헬스"]);
    expect(sameWord("운동을", "운동")).toBe(true);
    expect(sameWord("운동장에서", "운동")).toBe(false);
    expect(sameWord("책", "책상")).toBe(false);
    expect(suggestByWords("헬스 가기", [{ kind: "goal", id: "g", text: "운동" }])).toEqual([]);
    expect(suggestByWords("독서 30분", [{ kind: "goal", id: "g", text: "운동 30분" }])).toEqual([]);
  });

  it("WordOverlapSuggester 는 제목과 메모를 함께 본다", async () => {
    const s = new WordOverlapSuggester();
    expect((await s.suggest({ title: "저녁", notes: "운동 하고" }, [{ kind: "goal", id: "g", text: "운동" }])).map((x) => x.id)).toEqual(["g"]);
  });
});

describe("시각 있는 할 일의 알림 시각 기본값(G3-3)", () => {
  const at = (s: string) => new Date(Date.parse(`${s}+09:00`)).toISOString();

  it("마감 날짜+시각만 주면 remindAt 은 그 한국 시각의 UTC ISO", () => {
    const { todo } = store.create({ title: "가짜 치과", dueDate: "2026-12-09", dueTime: "15:00" });
    expect(todo.remindAt).toBe("2026-12-09T06:00:00.000Z");
  });
  it("remindAt:null 명시는 알림 없음, 시각 없는 할 일은 null, 지난 시각은 null, 직접 준 값은 그대로", () => {
    expect(store.create({ title: "a", dueDate: "2026-12-09", dueTime: "15:00", remindAt: null }).todo.remindAt).toBeNull();
    expect(store.create({ title: "b", dueDate: "2026-12-09" }).todo.remindAt).toBeNull();
    expect(store.create({ title: "c", dueTime: "15:00" }).todo.remindAt).toBeNull();
    expect(store.create({ title: "d", dueDate: "2026-12-07", dueTime: "09:00" }).todo.remindAt).toBeNull();
    expect(store.create({ title: "e", dueDate: "2026-12-09", dueTime: "15:00", remindAt: "2026-12-09T09:00:00+09:00" }).todo.remindAt).toBe(at("2026-12-09T09:00:00"));
  });
  it("기본으로 잡힌 알림은 마감 시각·날짜를 바꾸면 따라가고, 시각을 없애면 사라진다", () => {
    const { todo } = store.create({ title: "가짜 치과", dueDate: "2026-12-09", dueTime: "15:00" });
    expect(store.update(todo.id, { dueTime: "16:30" }).remindAt).toBe(at("2026-12-09T16:30:00"));
    expect(store.update(todo.id, { dueDate: "2026-12-10" }).remindAt).toBe(at("2026-12-10T16:30:00"));
    expect(store.update(todo.id, { title: "새 제목" }).remindAt).toBe(at("2026-12-10T16:30:00"));
    expect(store.update(todo.id, { dueTime: null }).remindAt).toBeNull();
  });
  it("사용자가 따로 정한 알림은 마감을 바꿔도 그대로, 알림을 직접 같이 주면 그 값", () => {
    const a = store.create({ title: "a", dueDate: "2026-12-09", dueTime: "15:00", remindAt: "2026-12-09T09:00:00+09:00" }).todo;
    expect(store.update(a.id, { dueTime: "16:00" }).remindAt).toBe(at("2026-12-09T09:00:00"));
    const b = store.create({ title: "b", dueDate: "2026-12-09", dueTime: "15:00" }).todo;
    expect(store.update(b.id, { dueTime: "16:00", remindAt: null }).remindAt).toBeNull();
    const c = store.create({ title: "c", dueDate: "2026-12-09", dueTime: "15:00", remindAt: null }).todo;
    expect(store.update(c.id, { dueTime: "16:00" }).remindAt).toBeNull();
  });
  it("지난 시각으로 옮기면 알림은 없어지고, 반복 다음 것은 알림을 같은 날 수만큼 민다", () => {
    const { todo } = store.create({ title: "가짜 치과", dueDate: "2026-12-09", dueTime: "15:00" });
    expect(store.update(todo.id, { dueDate: "2026-12-06" }).remindAt).toBeNull();
    const r = store.create({ title: "매일", dueDate: "2026-12-08", dueTime: "15:00", repeat: "daily" }).todo;
    const next = store.complete(r.id).next!;
    expect(next.dueDate).toBe("2026-12-09");
    expect(next.remindAt).toBe(at("2026-12-09T15:00:00"));
  });
});
