// 같은 운동 맞추기 시험(H1-1): 손·말로 적은 운동과 워치·건강 입구가 보낸 같은 운동이 두 줄이 되어 주 목표 셈이 부풀지 않게.
// 시각 고정 2026-12-08 10:00 한국 시각. 모델 없음(규칙 파서만). 시험 자료는 모두 가짜 id·가짜 이름.
import { beforeEach, describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { periodOf } from "../plan/period.ts";
import { SOURCES, type CountMeasure } from "../plan/measure.ts";
import { CustomStore } from "./custom.ts";
import { ingestHealth } from "./health.ts";
import { LineService } from "./line.ts";
import { RecordRegistry } from "./registry.ts";
import { RecordStore } from "./store.ts";
import { findWorkoutTwin, WORKOUT_APP, WorkoutStore } from "./workout.ts";

const NOW = Date.parse("2026-12-08T10:00:00+09:00");
let repo: Repo;
let records: RecordStore;
let workout: WorkoutStore;
let lines: LineService;

beforeEach(() => {
  repo = new Repo(openDb(":memory:"));
  const registry = new RecordRegistry();
  registry.register(WORKOUT_APP);
  const bus = new EventBus(repo);
  records = new RecordStore(repo, registry, bus);
  workout = new WorkoutStore(repo, records, bus);
  lines = new LineService({ repo, records, registry, workout, custom: new CustomStore(repo, bus), model: null, bus, now: () => NOW });
});

const rows = () => (repo.db.prepare("SELECT COUNT(*) AS n FROM rec_workout").get() as { n: number }).n;
/** 가짜 워치 러닝(2026-12-08 20:00~20:32) */
const watchRun = (id = "FAKE-0001", over: Record<string, unknown> = {}) => ({
  source: "health",
  workouts: [{ id, type: "Outdoor Run", start: "2026-12-08T20:00:00+09:00", end: "2026-12-08T20:32:00+09:00", durationS: 1950, distanceKm: 5.02, energyKcal: 350, ...over }],
});
/** 주 목표 「운동 N번」(plan 셈 그대로) */
const weekWorkouts = () => {
  const m: CountMeasure = { source: "workout", agg: "count", period: "week", target: 4 };
  return SOURCES.workout.count({ db: repo.db, records }, periodOf("week", "2026-12-08"), m);
};
const weekRunKm = () => {
  const m: CountMeasure = { source: "workout", agg: "sum", field: "distance", filter: { kind: "run" }, period: "week", target: 20 };
  return SOURCES.workout.count({ db: repo.db, records }, periodOf("week", "2026-12-08"), m);
};

describe("손으로 적은 뒤 워치가 보냄(건강 입구)", () => {
  it("(a) 말로 적은 러닝 5km 뒤 같은 날 5km → created 0·merged 1, 줄 수 그대로, ext_id 가 붙고 빈 칸만 채움", async () => {
    const r = await lines.submit("5km 32분 뛰었어");
    expect(r.made).toHaveLength(1);
    const before = records.get("workout", r.made[0]!.id)!;
    expect(before).toMatchObject({ extId: null, distanceM: 5000, durationS: 1920, startTime: null, place: null });

    const res = ingestHealth(records, repo, watchRun());
    expect(res).toMatchObject({ received: 1, created: 0, updated: 0, merged: 1, failed: [] });
    expect(rows()).toBe(1);
    const after = records.get("workout", before.id)!;
    expect(after).toMatchObject({ extId: "health:FAKE-0001", distanceM: 5000, durationS: 1920, startTime: "20:00", place: "outdoor", energyKcal: 350, title: "Outdoor Run" });
    expect(after.source).toBe("manual"); // 사용자가 적은 줄 — 출처를 덮지 않음
    expect(after.sourceLineId).toBe(r.line.id);
    const audit = repo.listAudit().find((a) => a.action === "health.ingest")!;
    expect(audit.detail).toMatchObject({ created: 0, merged: 1 });
    // (e) 주 목표 「운동 4번」·「러닝 20km」은 한 번만
    expect(weekWorkouts()).toBe(1);
    expect(weekRunKm()).toBe(5);
  });

  it("(b) 같은 ext_id 를 다시 보내면 updated 1(두 번째 합치기 없음), 사용자가 적은 값은 여전히 그대로", async () => {
    await lines.submit("5km 32분 뛰었어");
    expect(ingestHealth(records, repo, watchRun()).merged).toBe(1);
    const again = ingestHealth(records, repo, watchRun("FAKE-0001", { distanceKm: 5.3, avgHr: 150 }));
    expect(again).toMatchObject({ created: 0, updated: 1, merged: 0 });
    expect(rows()).toBe(1);
    const [row] = records.list("workout");
    expect(row).toMatchObject({ distanceM: 5000, durationS: 1920, hr: 150, extId: "health:FAKE-0001" });
  });

  it("(c) 거리가 크게 다른 같은 날 러닝·다른 날·다른 종류·몸은 새 줄", async () => {
    await lines.submit("5km 32분 뛰었어");
    expect(ingestHealth(records, repo, watchRun("FAKE-10K", { distanceKm: 10, durationS: 3600 }))).toMatchObject({ created: 1, merged: 0 });
    expect(ingestHealth(records, repo, watchRun("FAKE-DAY", { start: "2026-12-09T07:00:00+09:00", end: "2026-12-09T07:32:00+09:00" }))).toMatchObject({ created: 1, merged: 0 });
    expect(ingestHealth(records, repo, watchRun("FAKE-SWIM", { type: "Swimming", distanceKm: undefined }))).toMatchObject({ created: 1, merged: 0 });
    records.create("workout", { date: "2026-12-08", kind: "body", weightKg: 70 });
    expect(
      ingestHealth(records, repo, { source: "health", workouts: [{ id: "FAKE-BODY", kind: "body", start: "2026-12-08T08:00:00+09:00", weightKg: 70.2 }] }),
    ).toMatchObject({ created: 1, merged: 0 });
    expect(rows()).toBe(6);
    // 손으로 적은 5km 줄은 그대로 ext_id 없음
    expect(records.list("workout").filter((r) => r.extId === null).map((r) => r.kind).sort()).toEqual(["body", "run"]);
  });

  it("시간이 20% 넘게 다르면 새 줄, 한쪽이 비면 그 조건은 통과", async () => {
    records.create("workout", { date: "2026-12-08", kind: "run", distanceM: 5000, durationS: 1200 });
    expect(ingestHealth(records, repo, watchRun("FAKE-SLOW")).created).toBe(1);
    records.create("workout", { date: "2026-12-07", kind: "run", distanceM: 5000 });
    expect(ingestHealth(records, repo, watchRun("FAKE-NOTIME", { start: "2026-12-07T20:00:00+09:00", end: "2026-12-07T20:40:00+09:00", durationS: 2400 })).merged).toBe(1);
  });

  it("후보가 둘이면 시작 시각이 가까운 것, 시작 시각이 없어 못 고르면 새 줄", () => {
    const a = records.create("workout", { date: "2026-12-08", kind: "run", distanceM: 5000, startTime: "07:00" });
    const b = records.create("workout", { date: "2026-12-08", kind: "run", distanceM: 5000, startTime: "19:50" });
    expect(ingestHealth(records, repo, watchRun()).merged).toBe(1);
    expect(records.get("workout", b.id)!.extId).toBe("health:FAKE-0001");
    expect(records.get("workout", a.id)!.extId).toBeNull();

    records.create("workout", { date: "2026-12-10", kind: "run", distanceM: 5000 });
    records.create("workout", { date: "2026-12-10", kind: "run", distanceM: 5000 });
    expect(findWorkoutTwin(repo.db, { date: "2026-12-10", kind: "run", distanceM: 5000, startTime: "08:00" }, "manual")).toBeNull();
  });

  it("웨이트는 그날 ext_id 없는 웨이트 줄이 정확히 하나일 때만 맞춘다", () => {
    records.create("workout", { date: "2026-12-08", kind: "weight", title: "가짜 하체" });
    const strength = (id: string) => ({ source: "health", workouts: [{ id, type: "Traditional Strength Training", start: "2026-12-08T18:00:00+09:00", durationS: 3000 }] });
    expect(ingestHealth(records, repo, strength("FAKE-W1")).merged).toBe(1);
    records.create("workout", { date: "2026-12-09", kind: "weight" });
    records.create("workout", { date: "2026-12-09", kind: "weight" });
    expect(findWorkoutTwin(repo.db, { date: "2026-12-09", kind: "weight" }, "manual")).toBeNull();
  });
});

describe("워치가 먼저, 한 줄이 뒤(records.line 운동 항목)", () => {
  it("(d) 워치 줄이 있으면 「5km 32분 뛰었어」가 새 줄을 만들지 않고, 되돌려도 워치 줄이 남는다", async () => {
    expect(ingestHealth(records, repo, watchRun()).created).toBe(1);
    const watch = records.list("workout")[0]!;
    const r = await lines.submit("5km 32분 뛰었어");
    expect(rows()).toBe(1);
    expect(r.line.status).toBe("applied");
    expect(r.made).toEqual([expect.objectContaining({ app: "workout", id: watch.id, matched: true })]);
    expect(r.notice).toMatch(/이미 있는 운동 기록에 맞췄어요$/);
    // 워치가 잰 값은 덮지 않음
    expect(records.get("workout", watch.id)).toMatchObject({ distanceM: 5020, durationS: 1950, sourceLineId: null, extId: "health:FAKE-0001" });
    expect(records.getLine(r.line.id)!.parsed).toMatchObject({ made: [], matched: [{ app: "workout", id: watch.id, filled: [], sets: false }] });
    // (e) 한 번만 셈
    expect(weekWorkouts()).toBe(1);

    const u = lines.undo(r.line.id);
    expect(u.deleted).toBe(0);
    expect(u.notice).toContain("맞춘 운동 기록 1개는 남겨 두었어요");
    expect(rows()).toBe(1);
    expect(records.get("workout", watch.id)).toMatchObject({ extId: "health:FAKE-0001", distanceM: 5020 });
    expect(weekWorkouts()).toBe(1);
  });

  it("한 줄이 채운 빈 칸·세트는 되돌리면 비워지고, 이미 맞춘 워치 줄에 두 번째 한 줄은 새 줄", async () => {
    ingestHealth(records, repo, { source: "health", workouts: [{ id: "FAKE-W2", type: "Traditional Strength Training", start: "2026-12-08T18:00:00+09:00", durationS: 3000 }] });
    const watch = records.list("workout")[0]!;
    const r = await lines.submit("스쿼트 60kg 5회 3세트");
    expect(rows()).toBe(1);
    const merged = workout.get(watch.id)!;
    expect(merged.sets.length).toBeGreaterThan(0);
    expect(merged.title).toBe("Traditional Strength Training"); // 워치 제목은 그대로(비어 있지 않음)

    const second = await lines.submit("스쿼트 60kg 5회 3세트");
    expect(second.made[0]!.matched).toBeUndefined();
    expect(rows()).toBe(2);

    lines.undo(r.line.id);
    expect(workout.get(watch.id)!.sets).toEqual([]);
    expect(rows()).toBe(2);
  });

  it("다른 날·거리가 크게 다른 워치 줄이면 새 줄", async () => {
    ingestHealth(records, repo, watchRun("FAKE-10K", { distanceKm: 10, durationS: 3600 }));
    await lines.submit("5km 32분 뛰었어");
    expect(rows()).toBe(2);
  });
});
