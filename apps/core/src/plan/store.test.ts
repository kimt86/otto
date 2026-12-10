// 계획 저장소·세는 법·기간 시험(U26). 시험 자료는 모두 가짜(실제 목표·기록·이름 없음).
// 시계는 2026-12-09(수) 10:00 KST 로 고정한다 — 이번 주는 12-07(월)~12-13(일).
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { migrate } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { RecordRegistry } from "../records/registry.ts";
import { RecordStore } from "../records/store.ts";
import { WORKOUT_APP } from "../records/workout.ts";
import { checkMeasure, draftByRules, draftMeasure, explain, levelFromText, MeasureError, type MeasureModel } from "./measure.ts";
import { beatPeriods } from "./beats.ts";
import { periodOf } from "./period.ts";
import { PlanError, PlanStore } from "./store.ts";

const WED = Date.parse("2026-12-09T10:00:00+09:00");
let clock = WED;
let repo: Repo;
let bus: EventBus;
let records: RecordStore;
let posts: number;
let plan: PlanStore;

beforeEach(() => {
  clock = WED;
  posts = 0;
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  migrate(db);
  repo = new Repo(db);
  bus = new EventBus(repo);
  const registry = new RecordRegistry();
  registry.register(WORKOUT_APP);
  records = new RecordStore(repo, registry, bus);
  plan = new PlanStore({ repo, bus, now: () => clock, records: () => records, countPosts: () => () => posts });
});

const workout = (date: string, kind = "run") => records.create("workout", { date, kind });
const ledger = (date: string, kind: string, amount: number, extra: Record<string, unknown> = {}) => records.create("ledger", { date, kind, amount, ...extra });
function addProject(id: string, name: string, archived = false) {
  repo.db
    .prepare("INSERT INTO projects (id, name, kind, created_by, created_at, archived_at) VALUES (?, ?, 'manual', 'user', ?, ?)")
    .run(id, name, "2026-12-01T00:00:00.000Z", archived ? "2026-12-02T00:00:00.000Z" : null);
}
const tags = (projectId: string) => repo.db.prepare("SELECT goal_id, suggested FROM project_goal_tags WHERE project_id = ? ORDER BY goal_id").all(projectId) as { goal_id: string; suggested: number }[];

describe("기간", () => {
  it("F1-2 세는 법 규칙: 쓰기는 돈이 아니다", () => {
    expect(draftByRules("글 24편 쓰기")?.measure).toMatchObject({ source: "videos", agg: "count", target: 24 });
    expect(draftByRules("블로그 글 2편 올리기")?.measure).toMatchObject({ source: "videos", agg: "count", target: 2 });
    expect(draftByRules("일기 매일 쓰기", "week")?.measure).toMatchObject({ source: "diary", agg: "count", target: 7, period: "week" });
    expect(draftByRules("이번 달 일기 매일 쓰기")?.measure).toMatchObject({ source: "diary", target: 30, period: "month" });
    expect(draftByRules("일기 3번 쓰기")?.measure).toMatchObject({ source: "diary", target: 3 });
    expect(draftByRules("식비 40만원 이하로 쓰기")?.measure).toMatchObject({ source: "expense", agg: "sum", target: 400_000, direction: "atMost" });
    expect(draftByRules("책 2권 읽기")?.measure).toMatchObject({ source: "reading", target: 2 });
    expect(draftByRules("영상 글 24편")?.measure).toMatchObject({ source: "videos", target: 24 });
    expect(draftByRules("코드 5번 쓰기")).toBeNull();
    expect(draftByRules("편지 3통 쓰기")).toBeNull();
    // 러닝 거리 합(F2-2)은 sum
    expect(draftByRules("러닝 20km 달리기")?.measure).toMatchObject({ source: "workout", agg: "sum", field: "distance", target: 20 });
  });

  it("F1-2 범주 낱말(건강·생활·교통)만으로는 지출이 아니다 — 금액·지출 낱말이 있을 때 filter 로만", () => {
    expect(draftByRules("건강을 위해 운동 4번")?.measure).toEqual({ source: "workout", agg: "count", period: "week", target: 4 });
    expect(draftByRules("러닝 주 3번으로 건강 챙기기")?.measure).toMatchObject({ source: "workout", filter: { kind: "run" }, agg: "count", target: 3 });
    expect(draftByRules("생활 습관 3개 만들기")).toBeNull();
    expect(draftByRules("규칙적인 생활 운동 3번")?.measure).toMatchObject({ source: "workout", target: 3 });
    expect(draftByRules("건강 검진 1번 받기")).toBeNull();
    expect(draftByRules("대중교통 10번 타기")).toBeNull();
    expect(draftByRules("교통비 5만원 이하")?.measure).toEqual({ source: "expense", filter: { category: "교통" }, agg: "sum", period: "week", target: 50_000, direction: "atMost" });
    expect(draftByRules("이번 달 교통비 줄이기")).toBeNull(); // 숫자 없으면 규칙은 모름
  });

  it("주는 월~일(KST), 달은 1일~말일(윤년 2월), 해는 1월 1일~12월 31일", () => {
    expect(periodOf("week", "2026-12-09")).toEqual({ start: "2026-12-07", end: "2026-12-13" });
    expect(periodOf("week", "2026-12-13")).toEqual({ start: "2026-12-07", end: "2026-12-13" });
    expect(periodOf("week", "2026-12-14")).toEqual({ start: "2026-12-14", end: "2026-12-20" });
    expect(periodOf("week", "2027-01-01")).toEqual({ start: "2026-12-28", end: "2027-01-03" });
    expect(periodOf("month", "2028-02-10")).toEqual({ start: "2028-02-01", end: "2028-02-29" });
    expect(periodOf("month", "2026-12-31")).toEqual({ start: "2026-12-01", end: "2026-12-31" });
    expect(periodOf("year", "2026-06-15")).toEqual({ start: "2026-01-01", end: "2026-12-31" });
    expect(() => periodOf("week", "2026-13-01")).toThrow();
  });

  it("오늘은 한국 날짜: 일요일 23:30 KST(UTC 로는 일요일 14:30)는 그 주에 든다, 월요일 00:30 KST 는 다음 주", async () => {
    clock = Date.parse("2026-12-13T23:30:00+09:00");
    expect(plan.today()).toBe("2026-12-13");
    expect((await plan.create({ text: "이번 주 운동 4번" })).goal.periodStart).toBe("2026-12-07");
    clock = Date.parse("2026-12-14T00:30:00+09:00");
    expect(plan.today()).toBe("2026-12-14");
    expect((await plan.create({ text: "이번 주 운동 4번" })).goal.periodStart).toBe("2026-12-14");
  });
});

describe("세는 법", () => {
  it("'이번 주 운동 4번' → {source:workout, agg:count, period:week, target:4}, 설명 '운동 기록 횟수, 월~일, 4번이면 달성'", async () => {
    const d = await draftMeasure("이번 주 운동 4번");
    expect(d.by).toBe("rule");
    expect(d.level).toBe("week");
    expect(d.measure).toEqual({ source: "workout", agg: "count", period: "week", target: 4 });
    expect(d.explain).toBe("운동 기록 횟수, 월~일, 4번이면 달성");
  });

  it("'마음 편히 지내기' 는 check(셀 기록 없음), 모델이 없으면 by none", async () => {
    const d = await draftMeasure("마음 편히 지내기");
    expect(d).toMatchObject({ measure: { source: "check" }, by: "none" });
    expect(d.explain).toContain("체크");
  });

  it("규칙 여러 개: 지출 합(만원)·이하, 일기·책·영상 글·할 일, 우리말 수, 러닝 거르기, 숫자가 없으면 규칙은 모름", () => {
    expect(draftByRules("이번 달 식비 지출 30만원 이하")?.measure).toEqual({ source: "expense", filter: { category: "식비" }, agg: "sum", period: "month", target: 300_000, direction: "atMost" });
    expect(explain(draftByRules("이번 달 식비 지출 30만원 이하")!.measure)).toBe("가계부 지출 합(식비), 1일~말일, 30만원 이하면 달성");
    expect(draftByRules("이번 주 일기 다섯 번 쓰기")?.measure).toMatchObject({ source: "diary", target: 5, period: "week" });
    expect(draftByRules("올해 책 24권 읽기")?.measure).toMatchObject({ source: "reading", target: 24, period: "year" });
    expect(explain(draftByRules("올해 책 24권 읽기")!.measure)).toBe("다 읽은 책 권수, 1월~12월, 24권이면 달성");
    expect(draftByRules("이번 달 영상 글 8편")?.measure).toMatchObject({ source: "videos", target: 8, period: "month" });
    expect(draftByRules("할 일 20개 끝내기", "month")?.measure).toMatchObject({ source: "todos", target: 20, period: "month" });
    expect(draftByRules("이번 주 러닝 3회")?.measure).toEqual({ source: "workout", filter: { kind: "run" }, agg: "count", period: "week", target: 3 });
    expect(draftByRules("운동 꾸준히 하기")).toBeNull();
    expect(levelFromText("올해 책 24권")).toBe("year");
    expect(levelFromText("책 읽기")).toBeNull();
  });

  it("모르면 light 모델(인터페이스)에 묻고, 모델이 틀린 모양을 주면 check", async () => {
    const model: MeasureModel = { name: "fake", draft: async () => ({ source: "diary", agg: "count", period: "week", target: 2 }) };
    expect(await draftMeasure("글로 마음 정리하기", { model })).toMatchObject({ by: "model", measure: { source: "diary", target: 2 } });
    const bad: MeasureModel = { name: "bad", draft: async () => ({ source: "diary", agg: "sum", period: "week", target: 2 }) as never };
    expect(await draftMeasure("글로 마음 정리하기", { model: bad })).toMatchObject({ by: "none", measure: { source: "check" } });
  });

  it("검사: 모르는 source·합할 수 없는 agg·모르는 거르기·check 에 덧붙인 칸은 거절", () => {
    expect(() => checkMeasure({ source: "sleep", agg: "count", period: "week", target: 1 })).toThrow(MeasureError);
    expect(() => checkMeasure({ source: "workout", agg: "sum", period: "week", target: 1 })).toThrow(MeasureError);
    expect(() => checkMeasure({ source: "workout", agg: "count", period: "week", target: 1, filter: { kind: "body" } })).toThrow(MeasureError);
    expect(() => checkMeasure({ source: "diary", agg: "count", period: "week", target: 1, filter: { mood: "x" } })).toThrow(MeasureError);
    expect(() => checkMeasure({ source: "check", target: 3 })).toThrow(MeasureError);
    expect(() => checkMeasure({ source: "workout", agg: "count", period: "week", target: 0 })).toThrow(MeasureError);
  });
});

describe("진척", () => {
  it("그 주 운동 3개면 3/4, 4개면 달성. 지난 주·다음 주·몸(체성분) 기록은 세지 않는다", async () => {
    const { goal } = await plan.create({ text: "이번 주 운동 4번" });
    expect(goal.measure).toEqual({ source: "workout", agg: "count", period: "week", target: 4 });
    expect(goal.explain).toBe("운동 기록 횟수, 월~일, 4번이면 달성");
    workout("2026-12-06"); // 지난 주 일요일
    workout("2026-12-14"); // 다음 주 월요일
    workout("2026-12-08", "body");
    workout("2026-12-07");
    workout("2026-12-08", "weight");
    workout("2026-12-13", "other");
    expect(plan.get(goal.id)!.progress).toMatchObject({ kind: "count", current: 3, target: 4, achieved: false, text: "3/4" });
    workout("2026-12-10");
    expect(plan.get(goal.id)!.progress).toMatchObject({ current: 4, achieved: true, text: "4/4" });
  });

  it("F2-2 「이번 달 러닝 50km」는 러닝 거리 합(km) — 웨이트·그 밖 운동은 거리 합에 안 들어간다", async () => {
    const { goal } = await plan.create({ text: "이번 달 러닝 50km" });
    expect(goal.measure).toEqual({ source: "workout", filter: { kind: "run" }, agg: "sum", field: "distance", period: "month", target: 50 });
    expect(goal.explain).toBe("러닝 거리 합, 1일~말일, 50km이면 달성");
    records.create("workout", { date: "2026-12-02", kind: "run", distanceM: 5000 });
    records.create("workout", { date: "2026-12-05", kind: "run", distanceM: 5000 });
    records.create("workout", { date: "2026-12-06", kind: "other", title: "자전거", distanceM: 20_000 });
    records.create("workout", { date: "2026-12-07", kind: "weight" });
    records.create("workout", { date: "2026-11-30", kind: "run", distanceM: 9000 });
    expect(plan.get(goal.id)!.progress).toMatchObject({ current: 10, target: 50, achieved: false, text: "10/50km" });
    records.create("workout", { date: "2026-12-08", kind: "run", distanceM: 2400 });
    expect(plan.get(goal.id)!.progress.kind === "count" && plan.get(goal.id)!.progress).toMatchObject({ current: 12.4, text: "12.4/50km" });
  });

  it("F2-2 운동 시간 합(시간)과 진척 글 꼴: 원은 천 단위 쉼표", async () => {
    const { goal } = await plan.create({ text: "이번 주 운동 4시간" });
    expect(goal.measure).toEqual({ source: "workout", agg: "sum", field: "duration", period: "week", target: 4 });
    records.create("workout", { date: "2026-12-07", kind: "run", durationS: 3600 });
    records.create("workout", { date: "2026-12-08", kind: "weight", durationS: 2700 });
    expect(plan.get(goal.id)!.progress).toMatchObject({ current: 1.75, text: "1.7/4시간" });
    const spend = await plan.create({ text: "이번 달 지출 30만원 이하" });
    ledger("2026-12-01", "expense", 12_000);
    expect(plan.get(spend.goal.id)!.progress.kind === "count" && plan.get(spend.goal.id)!.progress).toMatchObject({ text: "12,000/300,000원" });
  });

  it("지출 합 목표는 가계부 지출(expense)만 더한다 — 수입·이체·다른 통화·다른 달은 뺌", async () => {
    const { goal } = await plan.create({ text: "이번 달 지출 50만원 이하" });
    expect(goal.measure).toMatchObject({ source: "expense", agg: "sum", target: 500_000, direction: "atMost" });
    ledger("2026-12-01", "expense", 120_000);
    ledger("2026-12-20", "expense", 30_000, { category: "식비" });
    ledger("2026-12-05", "income", 3_000_000);
    ledger("2026-12-06", "transfer", 400_000);
    ledger("2026-12-07", "expense", 50, { currency: "USD" });
    ledger("2026-11-30", "expense", 999_000);
    const p = plan.get(goal.id)!.progress;
    expect(p).toMatchObject({ kind: "count", current: 150_000, target: 500_000, direction: "atMost", over: false, achieved: false });
    // atMost 는 기간을 마쳐야 달성
    clock = Date.parse("2027-01-01T09:00:00+09:00");
    expect(plan.get(goal.id)!.progress).toMatchObject({ achieved: true });
    // 범주 거르기
    const food = await plan.create({ text: "식비 지출 10만원 이하", level: "month", date: "2026-12-01" });
    expect(food.goal.progress).toMatchObject({ current: 30_000 });
  });

  it("일기 편수·다 읽은 책(완독일)·영상 글·할 일 완료 수(한국 날짜)를 센다", async () => {
    records.create("diary", { date: "2026-12-08", title: "가짜" });
    records.create("diary", { date: "2026-12-01", title: "지난 주" });
    records.create("reading", { title: "가짜 책 1", status: "done", started: "2026-10-01", finished: "2026-12-08" });
    records.create("reading", { title: "가짜 책 2", status: "reading", started: "2026-12-08" });
    posts = 2;
    const diary = await plan.create({ text: "이번 주 일기 3편" });
    const books = await plan.create({ text: "올해 책 12권" });
    const videos = await plan.create({ text: "이번 주 영상 글 2편" });
    expect(diary.goal.progress).toMatchObject({ current: 1, target: 3 });
    expect(books.goal.progress).toMatchObject({ current: 1, target: 12 });
    expect(videos.goal.progress).toMatchObject({ current: 2, achieved: true });
    // 할 일: 일요일 23:30 KST(UTC 14:30)에 끝낸 것은 그 주, 월요일 00:30 KST(UTC 일요일 15:30)는 다음 주
    const ins = repo.db.prepare("INSERT INTO todos (title, status, done_at, created_at, updated_at) VALUES ('가짜', 'done', ?, 'x', 'x')");
    ins.run("2026-12-13T14:30:00.000Z");
    ins.run("2026-12-13T15:30:00.000Z");
    const todos = await plan.create({ text: "이번 주 할 일 5개 끝내기" });
    expect(todos.goal.progress).toMatchObject({ current: 1, target: 5 });
  });

  it("F2-2 규칙 초안: 거리·시간 꼴과 횟수 꼴", () => {
    expect(draftByRules("이번 주 운동 4번")?.measure).toMatchObject({ source: "workout", agg: "count", target: 4 });
    expect(draftByRules("10km 달리기")?.measure).toMatchObject({ source: "workout", filter: { kind: "run" }, agg: "sum", field: "distance", target: 10 });
    expect(draftByRules("올해 500킬로 뛰기")?.measure).toMatchObject({ field: "distance", target: 500, period: "year" });
    expect(draftByRules("주 90분 운동")?.measure).toMatchObject({ agg: "sum", field: "duration", target: 1.5 });
    expect(draftByRules("러닝 주 3번 5km씩")?.measure).toMatchObject({ agg: "count", target: 3 });
    // 한 번 분량·페이스 문장은 기간 합이 아니다 — 예전 길(countOf → 없으면 null → check)
    expect(draftByRules("매일 30분 운동")).toBeNull();
    expect(draftByRules("운동 30분씩 주 5일")?.measure).toMatchObject({ source: "workout", agg: "count", target: 5 });
    expect(draftByRules("운동 30분씩 주 5일")?.measure.field).toBeUndefined();
    expect(draftByRules("러닝 10km 1시간 이내")).toBeNull();
    expect(draftByRules("10km 50분 안에 뛰기")).toBeNull();
    // 기간 합은 그대로
    expect(draftByRules("이번 달 러닝 50km")?.measure).toMatchObject({ agg: "sum", field: "distance", target: 50 });
    expect(() => checkMeasure({ source: "workout", agg: "sum", period: "week", target: 3 })).toThrow(MeasureError);
    expect(() => checkMeasure({ source: "workout", agg: "sum", field: "hr", period: "week", target: 3 })).toThrow(MeasureError);
  });

  it("영상 글 서비스가 없으면 현재 값은 null('?/n')", async () => {
    const p2 = new PlanStore({ repo, now: () => clock, records: () => records });
    const { goal } = await p2.create({ text: "이번 주 영상 글 2편" });
    expect(goal.progress).toMatchObject({ current: null, text: "?/2", achieved: false });
  });

  it("check 목표는 상태 done 이 곧 체크", async () => {
    const { goal } = await plan.create({ text: "마음 편히 지내기" });
    expect(goal.measure).toEqual({ source: "check" });
    expect(goal.progress).toEqual({ kind: "check", done: false });
    const done = plan.update(goal.id, { status: "done" });
    expect(done.progress).toEqual({ kind: "check", done: true });
    expect(done.doneAt).toBeTruthy();
    expect(plan.update(goal.id, { status: "active" }).doneAt).toBeNull();
  });
});

describe("상한·층·묶기", () => {
  it("주 목표 6번째를 만들면 overCap=true 지만 만들기는 막지 않는다. 다른 주·내려놓은 목표는 세지 않는다", async () => {
    await plan.create({ text: "다음 주 것", level: "week", date: "2026-12-14" });
    for (let i = 1; i <= 5; i++) {
      const r = await plan.create({ text: `주 목표 ${i}`, level: "week" });
      expect(r.cap).toMatchObject({ level: "week", cap: 5, count: i, overCap: false });
    }
    const sixth = await plan.create({ text: "주 목표 6", level: "week" });
    expect(sixth.cap).toMatchObject({ count: 6, cap: 5, overCap: true });
    expect(plan.list({ level: "week", date: "2026-12-09" })).toHaveLength(6);
    plan.update(sixth.goal.id, { status: "dropped" });
    expect(plan.capState("week", "2026-12-07")).toMatchObject({ count: 5, overCap: false });
    // 상한은 kv 로 바꾼다
    expect(plan.setCaps({ week: 3 })).toEqual({ week: 3, month: 3, year: 5 });
    expect(plan.capState("week", "2026-12-07").overCap).toBe(true);
    expect(() => plan.setCaps({ week: 0 })).toThrow(PlanError);
  });

  it("기본 상한은 주 5·월 3·연 5", () => {
    expect(plan.caps()).toEqual({ week: 5, month: 3, year: 5 });
  });

  it("월 목표는 연 목표 하나에만 묶는다: 두 개(배열)·주 목표·다른 해·올해 목표의 위 묶음은 거절, 위 목표를 지우면 묶음만 빠진다", async () => {
    const y1 = (await plan.create({ text: "올해 건강", level: "year" })).goal;
    const y2 = (await plan.create({ text: "올해 공부", level: "year" })).goal;
    const lastYear = (await plan.create({ text: "작년 것", level: "year", date: "2025-03-01" })).goal;
    const m = (await plan.create({ text: "이번 달 운동 12번", parentId: y1.id })).goal;
    expect(m).toMatchObject({ level: "month", parentId: y1.id });
    await expect(plan.create({ text: "이번 달 독서", level: "month", parentId: [y1.id, y2.id] })).rejects.toThrow(/하나만/);
    await expect(plan.create({ text: "이번 달 독서", level: "month", parentId: lastYear.id })).rejects.toThrow(/겹치지/);
    await expect(plan.create({ text: "올해 다른 것", level: "year", parentId: y1.id })).rejects.toThrow(PlanError);
    const w = (await plan.create({ text: "이번 주 운동 3번", parentId: m.id })).goal;
    await expect(plan.create({ text: "이번 주 독서", level: "week", parentId: y1.id })).rejects.toThrow(/이번 달 목표에만/);
    expect(() => plan.update(m.id, { parentId: [y1.id, y2.id] })).toThrow(/하나만/);
    expect(plan.update(m.id, { parentId: y2.id }).parentId).toBe(y2.id);
    plan.remove(y2.id);
    expect(plan.get(m.id)!.parentId).toBeNull();
    expect(plan.get(w.id)!.parentId).toBe(m.id);
  });

  it("세는 기간은 목표 층을 따른다: 화면이 월을 고르면 '주 3번' 문장도 month 로 센다", async () => {
    const { goal } = await plan.create({ text: "운동 10번", level: "month" });
    expect(goal).toMatchObject({ level: "month", periodStart: "2026-12-01", periodEnd: "2026-12-31", measure: { period: "month", target: 10 } });
    const given = await plan.create({ text: "아무 문장", level: "week", measure: { source: "diary", agg: "count", period: "year", target: 2 } });
    expect(given.goal.measure).toMatchObject({ period: "week" });
    expect(given.draft).toBeNull();
  });

  it("overview: 그 날이 든 주·달·해와 인생 층", async () => {
    await plan.create({ text: "이번 주 운동 4번" });
    await plan.create({ text: "올해 책 12권" });
    const o = plan.overview();
    expect(o.date).toBe("2026-12-09");
    expect(o.levels.week).toMatchObject({ period: { start: "2026-12-07", end: "2026-12-13" }, count: 1, cap: 5, overCap: false });
    expect(o.levels.week.goals[0]!.progress).toMatchObject({ text: "0/4" });
    expect(o.levels.month.goals).toEqual([]);
    expect(o.levels.year.goals.map((g) => g.text)).toEqual(["올해 책 12권"]);
    expect(o.life).toEqual({ direction: "", areas: [], updatedAt: null });
  });
});

describe("진척의 결(D2-2 beats)", () => {
  it("눈금 칸: 주 요일 7 · 달은 월~일로 자른 주 칸 · 해 12달", () => {
    expect(beatPeriods("week", { start: "2026-12-07", end: "2026-12-13" }).map((p) => p.start)).toEqual(["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"]);
    expect(beatPeriods("month", { start: "2026-12-01", end: "2026-12-31" })).toEqual([
      { start: "2026-12-01", end: "2026-12-06" },
      { start: "2026-12-07", end: "2026-12-13" },
      { start: "2026-12-14", end: "2026-12-20" },
      { start: "2026-12-21", end: "2026-12-27" },
      { start: "2026-12-28", end: "2026-12-31" },
    ]);
    const y = beatPeriods("year", { start: "2028-01-01", end: "2028-12-31" });
    expect(y).toHaveLength(12);
    expect(y[1]).toEqual({ start: "2028-02-01", end: "2028-02-29" });
  });

  it("셀 수 있는 목표만, 칸마다 센 값 · 안 온 칸은 null(시계 2026-12-09 수)", async () => {
    const w = (await plan.create({ text: "이번 주 운동 4번" })).goal;
    const c = (await plan.create({ text: "이번 주 대청소", level: "week", measure: { source: "check" } })).goal;
    workout("2026-12-07");
    workout("2026-12-09");
    workout("2026-12-09", "weight");
    const r = plan.beats();
    expect(r.date).toBe("2026-12-09");
    expect(r.beats[w.id]).toEqual([1, 0, 2, null, null, null, null]);
    expect(r.beats[c.id]).toBeUndefined();
  });
});

describe("다가오는 해(F1-1)", () => {
  it("12월이면 다음 해 목표가 upcoming.year 에 놓이고 올해 덩어리에는 섞이지 않는다(시계 2026-12-09)", async () => {
    // 12월인데 다음 해 목표가 없어도 빈 묶음은 놓인다(더하기 자리)
    expect(plan.overview().upcoming.year).toMatchObject({ period: { start: "2027-01-01", end: "2027-12-31" }, goals: [], count: 0, cap: 5 });
    const made = await plan.create({ text: "새해 책 24권", level: "year", date: "2027-03-01" });
    expect(made.goal).toMatchObject({ periodStart: "2027-01-01", periodEnd: "2027-12-31" });
    await plan.create({ text: "올해 마무리", level: "year" });
    const o = plan.overview();
    expect(o.levels.year.goals.map((g) => g.text)).toEqual(["올해 마무리"]);
    expect(o.upcoming.year!.goals.map((g) => g.text)).toEqual(["새해 책 24권"]);
    // 내려놓은 다음 해 목표는 빠진다
    plan.update(made.goal.id, { status: "dropped" });
    expect(plan.overview().upcoming.year!.goals).toEqual([]);
  });

  it("12월이 아니면 다음 해 목표가 있을 때만 놓인다", async () => {
    clock = Date.parse("2026-11-10T10:00:00+09:00");
    expect(plan.overview().upcoming).toEqual({});
    await plan.create({ text: "새해 마라톤", level: "year", date: "2027-01-01" });
    expect(plan.overview().upcoming.year!.goals.map((g) => g.text)).toEqual(["새해 마라톤"]);
    // 날짜를 주면 그 날 기준(1월이면 그 해가 올해, 다음 해는 없음)
    const jan = plan.overview("2027-01-05");
    expect(jan.levels.year.goals.map((g) => g.text)).toEqual(["새해 마라톤"]);
    expect(jan.upcoming).toEqual({});
  });
});

describe("인생 층", () => {
  it("방향 문장 + 영역 모습만 — 표·저장 결과에 숫자 칸이 없고, 숫자 칸을 주면 거절", () => {
    const saved = plan.saveLife({ direction: "가족과 건강을 먼저 두는 삶", areas: [{ name: "건강", vision: "몸이 가벼운 사람" }, { name: "가족", vision: "저녁을 함께 먹는 집" }] });
    expect(saved.direction).toBe("가족과 건강을 먼저 두는 삶");
    expect(saved.areas.map((a) => [a.name, a.vision])).toEqual([
      ["건강", "몸이 가벼운 사람"],
      ["가족", "저녁을 함께 먹는 집"],
    ]);
    const cols = (t: string) => (repo.db.prepare(`PRAGMA table_info(${t})`).all() as { name: string; type: string }[]).map((c) => `${c.name}:${c.type}`);
    expect(cols("life_plan")).toEqual(["id:INTEGER", "direction_md:TEXT", "updated_at:TEXT"]);
    expect(cols("life_areas")).toEqual(["id:INTEGER", "name:TEXT", "vision:TEXT", "sort:REAL"]);
    expect(() => plan.saveLife({ direction: "x", areas: [{ name: "건강", vision: "y", target: 10 }] })).toThrow(PlanError);
    expect(() => plan.saveLife({ direction: "x", areas: [], measure: { source: "workout" } })).toThrow(PlanError);
    // 다시 저장하면 영역은 통째로 바뀐다
    expect(plan.saveLife({ direction: "다시", areas: [{ name: "일" }] }).areas).toMatchObject([{ name: "일", vision: "" }]);
  });
});

describe("프로젝트 목표 태그 권함", () => {
  it("목표 'otto 출시' 를 만들면 프로젝트 otto 에 suggested=1, 겹치는 낱말이 없거나 보관한 프로젝트는 안 생긴다", async () => {
    addProject("p-otto", "otto");
    addProject("p-trip", "가족 여행");
    addProject("p-old", "otto 옛판", true);
    const { goal, suggested } = await plan.create({ text: "otto 출시", level: "month" });
    expect(suggested).toEqual(["p-otto"]);
    expect(tags("p-otto")).toEqual([{ goal_id: goal.id, suggested: 1 }]);
    expect(tags("p-trip")).toEqual([]);
    expect(tags("p-old")).toEqual([]);
    // 확인하면 suggested=0, 다시 권해도 그대로
    plan.confirmTag("p-otto", goal.id);
    expect(tags("p-otto")).toEqual([{ goal_id: goal.id, suggested: 0 }]);
    expect(plan.suggestForGoal(goal.id)).toEqual([]);
    expect(plan.projectsOf(goal.id)).toEqual([{ projectId: "p-otto", name: "otto", suggested: false }]);
  });

  it("프로젝트 'otto' 가 나중에 생겨도(버스 projects.updated create) 같은 후보가 생기고, 뗀 권함은 다시 권하지 않는다", async () => {
    const stop = plan.attachBus(bus);
    const { goal } = await plan.create({ text: "otto 출시", level: "month" });
    const other = (await plan.create({ text: "마음 편히 지내기" })).goal;
    addProject("p-otto", "otto");
    bus.publish("projects.updated", { id: "p-otto", why: "create" });
    expect(tags("p-otto")).toEqual([{ goal_id: goal.id, suggested: 1 }]);
    expect(tags("p-otto").some((t) => t.goal_id === other.id)).toBe(false);
    expect(plan.dismissTag("p-otto", goal.id)).toBe(true);
    bus.publish("projects.updated", { id: "p-otto", why: "session" });
    expect(tags("p-otto")).toEqual([]);
    // 낱말이 안 겹치는 프로젝트
    addProject("p-x", "가족 여행");
    bus.publish("projects.updated", { id: "p-x", why: "create" });
    expect(tags("p-x")).toEqual([]);
    stop();
  });

  it("목표를 지우면 태그·권함 기록·할 일 묶음이 같이 빠진다", async () => {
    addProject("p-otto", "otto");
    const { goal } = await plan.create({ text: "otto 출시" });
    repo.db.prepare("INSERT INTO todos (title, goal_id, created_at, updated_at) VALUES ('가짜', ?, 'x', 'x')").run(goal.id);
    expect(plan.remove(goal.id)).toBe(true);
    expect(tags("p-otto")).toEqual([]);
    expect(repo.db.prepare("SELECT COUNT(*) AS n FROM plan_tag_seen").get()).toEqual({ n: 0 });
    expect(repo.db.prepare("SELECT goal_id FROM todos").get()).toEqual({ goal_id: null });
    expect(plan.remove(goal.id)).toBe(false);
  });
});

describe("목표 장애물(O-26)", () => {
  it("kv 에 장애물이 있으면 목표에 붙고, 없거나 깨지면 null", async () => {
    const { goal } = await plan.create({ text: "올해 하프 마라톤 1번", level: "year" });
    expect(goal.obstacle).toBeNull();
    repo.setKv(`plan.goal.obstacle.${goal.id}`, JSON.stringify({ if: "야근이 이어질 때", then: "아침에 30분 뛴다", at: "2026-12-10T00:00:00Z" }));
    expect(plan.get(goal.id)!.obstacle).toEqual({ if: "야근이 이어질 때", then: "아침에 30분 뛴다" });
    repo.setKv(`plan.goal.obstacle.${goal.id}`, "{깨짐");
    expect(plan.get(goal.id)!.obstacle).toBeNull();
  });
});
