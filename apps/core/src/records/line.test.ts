// 한 줄 갈라 넣기 서비스 시험(U28): 규칙 → 기록(source_line_id·가계부 잇기), 모델(가짜)로 가는 줄, 되돌리기, 감사 로그.
// 시각 고정 2026-12-08 10:00 한국 시각. 모델은 가짜 LineModel 만 쓴다(실제 모델 호출 없음). 시험 자료는 모두 가짜.
import { beforeEach, describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { SOURCES, type CountMeasure } from "../plan/measure.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { CustomStore } from "./custom.ts";
import { LineError, LineService } from "./line.ts";
import { jsonFromText, modelAppSpecs, sanitizeModelAnswer, sdkLineModel, type LineModel, type LineModelInput } from "./line-model.ts";
import { RecordRegistry } from "./registry.ts";
import { RecordStore } from "./store.ts";
import { WORKOUT_APP, WorkoutStore } from "./workout.ts";

const NOW = Date.parse("2026-12-08T10:00:00+09:00");
let repo: Repo;
let registry: RecordRegistry;
let records: RecordStore;
let workout: WorkoutStore;
let custom: CustomStore;

function service(model: LineModel | null = null): LineService {
  return new LineService({ repo, records, registry, workout, custom, model, bus: new EventBus(repo), now: () => NOW });
}

beforeEach(() => {
  repo = new Repo(openDb(":memory:"));
  registry = new RecordRegistry();
  registry.register(WORKOUT_APP);
  const bus = new EventBus(repo);
  records = new RecordStore(repo, registry, bus);
  workout = new WorkoutStore(repo, records, bus);
  custom = new CustomStore(repo, bus);
});

const count = (table: string) => (repo.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

describe("규칙으로 갈라 넣기", () => {
  it("'점심 김치찌개 12,000원' → rec_ledger(지출 12000 식비) + rec_meal(점심 김치찌개), 서로 이어지고 source_line_id 가 붙는다", async () => {
    const s = service();
    const r = await s.submit("점심 김치찌개 12,000원");
    expect(r.line).toMatchObject({ status: "applied", via: "text", text: "점심 김치찌개 12,000원" });
    expect(r.made.map((m) => m.app)).toEqual(["ledger", "meal"]);
    const [ledger] = records.list("ledger");
    const [meal] = records.list("meal");
    expect(ledger).toMatchObject({ date: "2026-12-08", kind: "expense", amount: 12000, category: "식비", sourceLineId: r.line.id });
    expect(meal).toMatchObject({ date: "2026-12-08", slot: "lunch", food: "김치찌개", ledgerId: ledger!.id, sourceLineId: r.line.id });
    expect(count("rec_ledger")).toBe(1);
    expect(count("rec_meal")).toBe(1);
    expect(r.notice).toBe("가계부(지출 12,000원 식비 김치찌개) · 식사(점심 김치찌개)에 넣었어요");
    expect(records.getLine(r.line.id)!.parsed).toMatchObject({ source: "rule", made: [{ app: "ledger" }, { app: "meal" }] });
  });

  it("'5km 32분 뛰었어' → rec_workout(run, 5000m, 1920s) 한 줄", async () => {
    const r = await service().submit("5km 32분 뛰었어");
    expect(count("rec_workout")).toBe(1);
    expect(records.list("workout")[0]).toMatchObject({ kind: "run", distanceM: 5000, durationS: 1920, source: "manual", sourceLineId: r.line.id });
    expect(r.notice).toContain("운동(러닝 5km 32분 6'24\"/km)");
  });

  it("'스쿼트 60kg 5회 3세트' → 웨이트 운동 하나에 세트 3개", async () => {
    const r = await service().submit("스쿼트 60kg 5회 3세트");
    const [w] = records.list("workout");
    expect(w).toMatchObject({ kind: "weight", title: "스쿼트", sourceLineId: r.line.id });
    expect(workout.sets(w!.id)).toEqual([1, 2, 3].map((seq) => ({ seq, exercise: "스쿼트", weightKg: 60, reps: 5, note: "" })));
  });

  it("되돌리기는 그 줄로 만든 기록(직접 만드는 앱 줄 포함)만 지우고 다른 기록은 그대로, status=undone, 두 번은 conflict", async () => {
    const s = service();
    const other = records.create("ledger", { date: "2026-12-08", amount: 3000, memo: "가짜 손으로 넣은 것" });
    const keep = await s.submit("커피 4,500원");
    const r = await s.submit("점심 김치찌개 12,000원");
    const app = custom.createApp({ name: "가짜 물", spec: { cols: [{ key: "date", header: "날짜", kind: "date", required: true }], date: "date" } });
    custom.createRow(app.id, { date: "2026-12-08" }, { sourceLineId: r.line.id });
    const u = s.undo(r.line.id);
    expect(u).toMatchObject({ deleted: 3, line: { status: "undone" } });
    expect(records.list("ledger").map((x) => x.id).sort()).toEqual([other.id, keep.made[0]!.id].sort());
    expect(count("rec_meal")).toBe(0);
    expect(custom.rowsByLine(r.line.id)).toEqual([]);
    expect(records.getLine(keep.line.id)!.status).toBe("applied");
    expect(() => s.undo(r.line.id)).toThrow(LineError);
    expect(() => s.undo(9999)).toThrow(/없어요/);
  });

  it("모든 쓰기가 감사 로그에 남는다(값 없이)", async () => {
    const s = service();
    const r = await s.submit("점심 김치찌개 12,000원");
    s.undo(r.line.id);
    const acts = repo
      .listAudit()
      .map((a) => a.action)
      .reverse();
    expect(acts).toEqual([
      "records.line.added",
      "records.created",
      "records.created",
      "records.line.status",
      "records.line.applied",
      "records.deleted",
      "records.deleted",
      "records.line.status",
      "records.line.undone",
    ]);
    expect(JSON.stringify(repo.listAudit())).not.toContain("김치찌개");
  });
});

describe("규칙이 못 읽는 줄 → 모델(가짜)", () => {
  it("모델에 레지스트리 칸 정의를 주고, 모델 답의 모르는 앱 이름은 버린다", async () => {
    const seen: LineModelInput[] = [];
    const model: LineModel = {
      parse: async (input) => {
        seen.push(input);
        return {
          records: [
            { app: "diary", fields: { title: "가짜 피곤한 날", mood: "😴", bogus: 1 } },
            { app: "nanalog_todo", fields: { title: "모르는 앱" } },
            { app: "meal", fields: { food: "가짜 죽", ledgerId: 999 } },
          ],
        };
      },
    };
    const r = await service(model).submit("오늘 회의가 길어서 피곤했다");
    expect(seen).toHaveLength(1);
    expect(seen[0]!.today).toBe("2026-12-08");
    expect(seen[0]!.apps.map((a) => a.app)).toEqual(["ledger", "diary", "calendar", "meal", "reading", "travel", "memo", "workout"]);
    expect(seen[0]!.apps.find((a) => a.app === "meal")!.fields.some((f) => f.key === "ledgerId")).toBe(false);
    expect(r.line.status).toBe("applied");
    expect(r.made.map((m) => m.app)).toEqual(["diary", "meal"]);
    expect(records.list("diary")[0]).toMatchObject({ date: "2026-12-08", title: "가짜 피곤한 날", mood: "😴", sourceLineId: r.line.id });
    expect(records.list("meal")[0]).toMatchObject({ food: "가짜 죽", ledgerId: null });
    expect(records.getLine(r.line.id)!.parsed).toMatchObject({ source: "model", droppedApps: ["nanalog_todo"] });
  });

  it("규칙이 읽으면 모델을 부르지 않는다", async () => {
    let called = 0;
    await service({ parse: async () => (called++, null) }).submit("커피 4,500원");
    expect(called).toBe(0);
  });

  it("모델이 없거나·모르거나·실패하거나·값이 틀리면 failed(기록 없음)", async () => {
    expect((await service().submit("오늘 회의가 길었다")).line.status).toBe("failed");
    expect((await service({ parse: async () => ({ records: [] }) }).submit("오늘 회의가 길었다")).line.status).toBe("failed");
    const boom = await service({ parse: async () => Promise.reject(new Error("가짜 실패")) }).submit("오늘 회의가 길었다");
    expect(boom.line).toMatchObject({ status: "failed", parsed: { modelError: "가짜 실패" } });
    const bad = await service({ parse: async () => ({ records: [{ app: "ledger", fields: { amount: "많이" } }] }) }).submit("오늘 회의가 길었다");
    expect(bad.line.status).toBe("failed");
    expect(bad.notice).toMatch(/못 알아들었어요/);
    expect(count("rec_ledger") + count("rec_diary")).toBe(0);
    expect(() => service().undo(bad.line.id)).toThrow(/넣은 기록이 없는/);
  });
});

describe("넣는 곳 말·이체·목표 문장(H4-2)", () => {
  it("'일기에 오늘 산책했다고 적어' → 일기 한 줄(본문에 산책), 운동 줄 없음·주 운동 횟수 그대로", async () => {
    const r = await service().submit("일기에 오늘 산책했다고 적어");
    expect(r.made.map((m) => m.app)).toEqual(["diary"]);
    expect(records.list("diary")[0]).toMatchObject({ date: "2026-12-08", sourceLineId: r.line.id });
    expect(records.list("diary")[0]!.bodyMd).toContain("산책");
    expect(count("rec_workout")).toBe(0);
    expect(r.notice).toBe("일기(산책했다)에 넣었어요");
    expect(records.getLine(r.line.id)!.parsed).toMatchObject({ source: "rule", place: "diary" });
  });

  it("'메모에 …' → 메모, '가계부에 커피 4500원' → 가계부", async () => {
    const s = service();
    expect((await s.submit("메모에 와이파이 비번 바꾸기")).made.map((m) => m.app)).toEqual(["memo"]);
    expect(records.list("memo")[0]).toMatchObject({ bodyMd: "와이파이 비번 바꾸기" });
    expect((await s.submit("가계부에 커피 4500원")).made.map((m) => m.app)).toEqual(["ledger"]);
    expect(records.list("ledger")[0]).toMatchObject({ kind: "expense", amount: 4500 });
  });

  it("넣는 곳 앱 규칙이 못 읽고 모델이 없으면 failed(다른 앱에 넣지 않음)", async () => {
    const r = await service().submit("가계부에 산책했어");
    expect(r.line).toMatchObject({ status: "failed", parsed: { place: "ledger" } });
    expect(count("rec_workout") + count("rec_ledger")).toBe(0);
  });

  it("넣는 곳 앱 규칙이 못 읽으면 모델에 그 앱만 주고, 답의 다른 앱 항목은 버린다", async () => {
    const seen: LineModelInput[] = [];
    const model: LineModel = {
      parse: async (input) => {
        seen.push(input);
        return { records: [{ app: "workout", fields: { kind: "other", title: "걷기" } }, { app: "reading", fields: { title: "가짜 책", status: "done" } }] };
      },
    };
    const r = await service(model).submit("독서 기록에 가짜 책 다 읽고 산책했어");
    expect(seen[0]!.apps.map((a) => a.app)).toEqual(["reading"]);
    expect(seen[0]!.place).toBe("reading");
    expect(r.made.map((m) => m.app)).toEqual(["reading"]);
    expect(count("rec_workout")).toBe(0);
    expect(records.getLine(r.line.id)!.parsed).toMatchObject({ source: "model", droppedApps: ["workout"], place: "reading" });
  });

  it("이체(적금·카드값)는 transfer 라 달 지출 합·지출 목표 진척에 안 섞이고, 사람에게 보낸 이체는 지출", async () => {
    const s = service();
    const a = await s.submit("적금 50만원 이체");
    const b = await s.submit("카드값 80만원 냈어");
    const c = await s.submit("엄마한테 10만원 이체");
    await s.submit("커피 4,500원");
    expect(records.list("ledger").find((x) => x.id === a.made[0]!.id)).toMatchObject({ kind: "transfer", amount: 500_000, category: "적금" });
    expect(records.list("ledger").find((x) => x.id === b.made[0]!.id)).toMatchObject({ kind: "transfer", amount: 800_000, category: "신용카드" });
    expect(records.list("ledger").find((x) => x.id === c.made[0]!.id)).toMatchObject({ kind: "expense", amount: 100_000 });
    expect(records.ledgerMonth("2026-12", "KRW")).toMatchObject({ expense: 104_500, income: 0, count: 4 });
    const goal: CountMeasure = { source: "expense", agg: "sum", period: "month", target: 300_000, direction: "atMost" };
    expect(SOURCES.expense.count({ db: repo.db, records }, { start: "2026-12-01", end: "2026-12-31" }, goal)).toBe(104_500);
    expect(a.notice).toContain("이체 500,000원 적금");
  });

  it("'이번 달 목표 러닝 60km' → 운동 줄이 생기지 않는다", async () => {
    const r = await service().submit("이번 달 목표 러닝 60km");
    expect(r.line.status).toBe("failed");
    expect(count("rec_workout")).toBe(0);
  });
});

describe("모델 도움 함수", () => {
  it("sanitizeModelAnswer: 모양이 틀린 답·빈 칸은 버린다", () => {
    expect(sanitizeModelAnswer(null, registry).plan).toBeNull();
    expect(sanitizeModelAnswer({ records: "x" }, registry).plan).toBeNull();
    const r = sanitizeModelAnswer({ records: [{ app: "workout", fields: { kind: "weight" }, sets: [{ exercise: "가짜 데드", weightKg: 80, reps: 5 }, { reps: 1 }] }, { app: "", fields: {} }] }, registry);
    expect(r.plan!.items).toEqual([{ app: "workout", fields: { kind: "weight" }, sets: [{ exercise: "가짜 데드", weightKg: 80, reps: 5 }] }]);
    expect(r.dropped).toEqual(["(이름 없음)"]);
  });

  it("modelAppSpecs: select 값은 코드(화면 글), 운동은 sets", () => {
    const meal = modelAppSpecs(registry).find((a) => a.app === "meal")!;
    expect(meal.fields.find((f) => f.key === "slot")!.options).toContain("lunch(점심)");
    expect(modelAppSpecs(registry).find((a) => a.app === "workout")!.sets).toBe(true);
  });

  it("jsonFromText", () => {
    expect(jsonFromText('```json\n{"records":[]}\n```')).toEqual({ records: [] });
    expect(jsonFromText("모르겠어요")).toBeNull();
  });

  it("sdkLineModel: 구조화 출력(json_schema)으로 묻고 structured_output 을 돌려준다(가짜 query)", async () => {
    const calls: { options: Record<string, unknown> }[] = [];
    const queryFn = ((a: { options: Record<string, unknown> }) => {
      calls.push(a);
      return (async function* () {
        yield { type: "result", subtype: "success", is_error: false, result: "", structured_output: { records: [{ app: "memo", fields: { title: "가짜" } }] } };
      })();
    }) as never;
    const m = sdkLineModel({ model: "fake-light", cwd: "/tmp/otto-fake", env: () => ({}), queryFn });
    expect(await m.parse({ text: "가짜", today: "2026-12-08", apps: [] })).toEqual({ records: [{ app: "memo", fields: { title: "가짜" } }] });
    expect(calls[0]!.options).toMatchObject({ model: "fake-light", tools: [], outputFormat: { type: "json_schema" } });
  });
});
