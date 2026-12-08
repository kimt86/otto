// 운동·건강 입구 저장소 시험(U23). 시험 자료는 모두 가짜(실제 기록·계정 없음).
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { migrate } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { HEALTH_TOKEN_KV, HealthToken, ingestHealth, kindOfType } from "./health.ts";
import { RecordRegistry } from "./registry.ts";
import { parseDuration, RecordError, RecordStore } from "./store.ts";
import { fmtPace, kstDate, paceSecPerKm, WORKOUT_APP, weekRange, WorkoutStore } from "./workout.ts";

let repo: Repo;
let records: RecordStore;
let workouts: WorkoutStore;

beforeEach(() => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  migrate(db);
  repo = new Repo(db);
  const registry = new RecordRegistry();
  registry.register(WORKOUT_APP);
  const bus = new EventBus(repo);
  records = new RecordStore(repo, registry, bus);
  workouts = new WorkoutStore(repo, records, bus);
});

describe("웨이트 세트", () => {
  it("웨이트 운동 하나에 세트 3개(종목·무게·횟수)를 넣고 읽으면 순서대로 나온다", () => {
    const w = workouts.create(
      { date: "2026-12-08", kind: "weight", title: "가짜 하체" },
      {
        sets: [
          { exercise: "스쿼트", weightKg: 60, reps: 5 },
          { exercise: "스쿼트", weightKg: "70kg", reps: "5" },
          { exercise: "런지", weightKg: 20, reps: 12, note: "양쪽" },
        ],
      },
    );
    const got = workouts.get(w.id)!;
    expect(got.kind).toBe("weight");
    expect(got.sets).toEqual([
      { seq: 1, exercise: "스쿼트", weightKg: 60, reps: 5, note: "" },
      { seq: 2, exercise: "스쿼트", weightKg: 70, reps: 5, note: "" },
      { seq: 3, exercise: "런지", weightKg: 20, reps: 12, note: "양쪽" },
    ]);
  });

  it("세트를 통째로 바꾸면 새 순서가 되고, 운동을 지우면 세트도 지워진다", () => {
    const w = workouts.create({ date: "2026-12-08", kind: "웨이트" }, { sets: [{ exercise: "벤치프레스", weightKg: 40, reps: 10 }] });
    const after = workouts.setSets(w.id, [
      { exercise: "데드리프트", weightKg: 80, reps: 3 },
      { exercise: "턱걸이", reps: 8 },
    ])!;
    expect(after.sets.map((s) => [s.seq, s.exercise, s.weightKg])).toEqual([
      [1, "데드리프트", 80],
      [2, "턱걸이", null],
    ]);
    expect(repo.listAudit().some((a) => a.action === "records.updated" && a.target === `workout:${w.id}`)).toBe(true);
    expect(records.delete("workout", w.id)).toBe(true);
    expect(repo.db.prepare("SELECT COUNT(*) AS n FROM rec_workout_sets").get()).toEqual({ n: 0 });
  });

  it("틀린 세트는 거절하고 운동도 만들지 않는다, 러닝에는 세트를 못 붙인다", () => {
    expect(() => workouts.create({ date: "2026-12-08", kind: "weight" }, { sets: [{ exercise: "", reps: -1 }] })).toThrow(RecordError);
    expect(() => workouts.create({ date: "2026-12-08", kind: "weight" }, { sets: [{ exercise: "스쿼트", sets: 3 }] })).toThrow(/모르는 칸/);
    expect(() => workouts.create({ date: "2026-12-08", kind: "run" }, { sets: [{ exercise: "스쿼트" }] })).toThrow(/웨이트/);
    expect(records.list("workout")).toEqual([]);
    const run = workouts.create({ date: "2026-12-08", kind: "run" });
    expect(() => workouts.setSets(run.id, [{ exercise: "스쿼트" }])).toThrow(/웨이트/);
    expect(workouts.setSets(9999, [])).toBeUndefined();
  });
});

describe("러닝·몸", () => {
  it("러닝은 거리·시간에서 페이스를 계산한다(적힌 페이스 글이 있으면 그것을 보인다)", () => {
    const r = workouts.create({ date: "2026-12-08", kind: "run", distanceM: 5000, durationS: "32:00", hr: 150, place: "실외" });
    expect(r.durationS).toBe(1920);
    expect(r.distanceKm).toBe(5);
    expect(r.paceSecPerKm).toBe(384);
    expect(r.paceLabel).toBe("6'24\"/km");
    expect(r.hr).toBe(150);
    expect(r.place).toBe("outdoor");
    const typed = records.update("workout", r.id, { pace: "6'20\"" })!;
    expect(typed.paceLabel).toBe("6'20\"");
    expect(typed.paceSecPerKm).toBe(384);
    // 칸 하나만 고쳐도 다른 metrics 는 그대로, 빈 값은 지운다
    const cleared = records.update("workout", r.id, { hr: null })!;
    expect(cleared.hr).toBeNull();
    expect(cleared.place).toBe("outdoor");
    expect(cleared.pace).toBe("6'20\"");
    // 거리나 시간이 없으면 페이스 없음
    expect(workouts.create({ date: "2026-12-08", kind: "run", distanceM: 3000 }).paceSecPerKm).toBeNull();
  });

  it("페이스·시간 글자 도우미", () => {
    expect(paceSecPerKm(10_000, 3000)).toBe(300);
    expect(paceSecPerKm(0, 3000)).toBeNull();
    expect(fmtPace(365)).toBe("6'05\"/km");
    expect(parseDuration("1:02:03")).toBe(3723);
    expect(parseDuration("45")).toBe(2700);
    expect(parseDuration(90)).toBe(90);
    expect(parseDuration("1:61")).toBe(false);
  });

  it("몸(체성분)은 metrics 에 들고, 계획 셈 sum·where 가 JSON 칸에도 돈다", () => {
    const b = workouts.create({ date: "2026-12-08", kind: "몸", weightKg: 70.2, fatPct: 18.5, device: "인바디 270" });
    expect(b).toMatchObject({ kind: "body", weightKg: 70.2, fatPct: 18.5, device: "인바디 270" });
    workouts.create({ date: "2026-12-08", kind: "other", title: "가짜 수영", energyKcal: 300 });
    workouts.create({ date: "2026-12-09", kind: "other", title: "가짜 걷기", energyKcal: 120 });
    expect(records.aggregate("workout", { agg: "sum", field: "energyKcal", from: "2026-12-08", to: "2026-12-09" })).toBe(420);
    expect(records.aggregate("workout", { agg: "count", where: { device: "인바디 270" } })).toBe(1);
    expect(records.aggregate("workout", { agg: "count", where: { kind: "운동 한 번" } })).toBe(2);
  });

  it("레지스트리 정의: 종류 넷(러닝·웨이트·몸·운동 한 번), JSON 칸 정의는 낱값만", () => {
    expect(WORKOUT_APP.fields.find((f) => f.key === "kind")!.options!.map((o) => o.label)).toEqual(["러닝", "웨이트", "몸", "운동 한 번"]);
    const bad = new RecordRegistry([]);
    expect(() => bad.register({ app: "x", label: "x", icon: "x", fields: [{ key: "tags", col: "tags", type: "list", label: "t", json: "m" }] })).toThrow(/JSON/);
  });

  it("같은 ext_id 로 두 번 넣으면 한 줄, 한 줄(source_line_id)로 찾고 지운다", () => {
    records.upsertByExtId("workout", "import:1", { date: "2026-12-01", kind: "run", distanceM: 3000 });
    records.upsertByExtId("workout", "import:1", { date: "2026-12-01", kind: "run", distanceM: 3100 });
    expect(records.list("workout").map((r) => r.distanceM)).toEqual([3100]);
    const line = records.addLine({ text: "가짜 5km 32분", via: "text" });
    const w = workouts.create({ date: "2026-12-02", kind: "run", distanceM: 5000, durationS: 1920 }, { sourceLineId: line.id });
    expect(records.recordsByLine(line.id).workout!.map((r) => r.id)).toEqual([w.id]);
    expect(records.deleteByLine(line.id)).toBe(1);
    expect(records.list("workout")).toHaveLength(1);
  });
});

describe("주 운동 횟수", () => {
  const seed = () => {
    for (const [date, kind] of [
      ["2026-12-06", "other"], // 지난주 일요일
      ["2026-12-07", "other"], // 월
      ["2026-12-09", "run"],
      ["2026-12-09", "weight"],
      ["2026-12-10", "body"], // 몸은 안 셈
      ["2026-12-13", "other"], // 일
      ["2026-12-14", "run"], // 다음 주 월
    ] as const)
      workouts.create({ date, kind });
  };

  it("월~일 범위", () => {
    expect(weekRange("2026-12-09")).toEqual({ from: "2026-12-07", to: "2026-12-13" });
    expect(weekRange("2026-12-07")).toEqual({ from: "2026-12-07", to: "2026-12-13" });
    expect(weekRange("2026-12-13")).toEqual({ from: "2026-12-07", to: "2026-12-13" });
    expect(() => weekRange("12/09")).toThrow(RecordError);
  });

  it("'other' 운동도 주 횟수에 세고 몸은 뺀다(월~일, 시각 고정)", () => {
    seed();
    // 2026-12-07 00:30 한국 시각(월요일) — UTC 로는 일요일 15:30
    const monday = new Date("2026-12-06T15:30:00Z");
    expect(kstDate(monday)).toBe("2026-12-07");
    const w = workouts.weekCount(undefined, monday);
    expect(w).toEqual({ from: "2026-12-07", to: "2026-12-13", count: 4, days: 3, byKind: { run: 1, weight: 1, body: 0, other: 2 } });
    // 일요일 23:59(한국)까지는 같은 주, 00:00 부터 다음 주
    expect(workouts.weekCount(undefined, new Date("2026-12-13T14:59:00Z")).count).toBe(4);
    expect(workouts.weekCount(undefined, new Date("2026-12-13T15:00:00Z"))).toMatchObject({ from: "2026-12-14", count: 1 });
    expect(workouts.weekCount("2026-12-01").count).toBe(1);
  });
});

describe("건강 입구", () => {
  const body = (over: Record<string, unknown> = {}) => ({
    source: "health",
    workouts: [{ id: "FAKE-UUID-1", type: "Outdoor Run", start: "2026-12-08T07:00:00+09:00", end: "2026-12-08T07:32:00+09:00", distanceKm: "5.0", avgHr: 152, ...over }],
  });

  it("운동 이름 → 종류", () => {
    expect(kindOfType("Running")).toBe("run");
    expect(kindOfType("treadmill_running")).toBe("run");
    expect(kindOfType("Traditional Strength Training")).toBe("weight");
    expect(kindOfType("strength_training")).toBe("weight");
    expect(kindOfType("Swimming")).toBe("other");
  });

  it("같은 ext_id 를 두 번 보내면 한 줄만 남고 두 번째는 고침", () => {
    expect(ingestHealth(records, repo, body())).toMatchObject({ received: 1, created: 1, updated: 0, failed: [] });
    expect(ingestHealth(records, repo, body({ avgHr: 155 }))).toMatchObject({ created: 0, updated: 1 });
    const rows = records.list("workout");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      extId: "health:FAKE-UUID-1",
      date: "2026-12-08",
      startTime: "07:00",
      kind: "run",
      place: "outdoor",
      distanceM: 5000,
      durationS: 1920,
      hr: 155,
      source: "health",
      paceSecPerKm: 384,
    });
    // Garmin 이 같은 id 를 보내도 출처가 달라 다른 줄
    ingestHealth(records, repo, { ...body(), source: "garmin" });
    expect(records.list("workout")).toHaveLength(2);
    expect(repo.listAudit().filter((a) => a.action === "health.ingest")).toHaveLength(3);
  });

  it("한국 날짜로 넣는다(UTC 밤 = 한국 다음 날), 틀린 운동만 failed", () => {
    const r = ingestHealth(records, repo, {
      workouts: [
        { id: "a", type: "Swimming", start: "2026-12-07T16:00:00Z", durationS: 1800 },
        { id: "b", type: "Running", start: "어제" },
        { id: "c", start: "2026-12-07T16:00:00Z", distanceM: -1 },
      ],
    });
    expect(r.created).toBe(1);
    expect(r.failed.map((f) => f.id)).toEqual(["b", "c"]);
    expect(records.list("workout")[0]).toMatchObject({ date: "2026-12-08", kind: "other", title: "Swimming", source: "health" });
  });

  it("몸 꼴이 틀리면 거절", () => {
    expect(() => ingestHealth(records, repo, { workouts: "x" })).toThrow(RecordError);
    expect(() => ingestHealth(records, repo, { source: "fitbit", workouts: [] })).toThrow(/source/);
    expect(() => ingestHealth(records, repo, { workouts: [], extra: 1 })).toThrow(/모르는 칸/);
  });

  it("토큰: 만들기 전엔 늘 거절, 해시만 kv 에, 새로 만들면 옛 것은 못 씀, 지우면 닫힘", () => {
    const t = new HealthToken(repo);
    expect(t.check("Bearer x")).toBe(false);
    const a = t.issue();
    expect(repo.getKv(HEALTH_TOKEN_KV)).toMatch(/^[0-9a-f]{64}$/);
    expect(repo.getKv(HEALTH_TOKEN_KV)).not.toContain(a);
    expect(t.check(`Bearer ${a}`)).toBe(true);
    expect(t.check(a)).toBe(false);
    expect(t.check(`Bearer ${a}x`)).toBe(false);
    const b = t.issue();
    expect(t.check(`Bearer ${a}`)).toBe(false);
    expect(t.check(`bearer ${b}`)).toBe(true);
    t.revoke();
    expect(t.check(`Bearer ${b}`)).toBe(false);
    expect(JSON.stringify(repo.listAudit())).not.toContain(b);
  });
});
