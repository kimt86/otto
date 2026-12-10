// 세는 법 시험(H2-2): 돈 목표 방향(저축·수입은 지출 합이 아님, 지출 금액은 기본 이하) + 세는 법 light 모델(가짜만 — 실제 모델을 부르지 않음).
import { describe, expect, it } from "vitest";
import { draftByRules, draftMeasure, explain, savingLike, SOURCE_IDS, SOURCES, type MeasureModel } from "./measure.ts";
import { MEASURE_SYSTEM, measurePrompt, modelSourceSpecs, sdkMeasureModel, toMeasure } from "./measure-model.ts";

describe("돈 목표 방향(H2-2)", () => {
  it("저축·비상금 모으기는 지출 source 가 아니다 — 규칙이 check 로 정한다", async () => {
    for (const text of ["저축 500만원", "비상금 300만원 모으기", "이번 달 적금 50만원", "돈 100만원 모으기", "대출 200만원 갚기"]) {
      expect(draftByRules(text), text).toBeNull();
      expect(await draftMeasure(text), text).toMatchObject({ measure: { source: "check" }, by: "rule" });
    }
  });

  it("저축 꼴은 모델이 있어도 묻지 않는다(지출·수입 합으로 세면 방향이 틀린다)", async () => {
    let asked = 0;
    const model: MeasureModel = { name: "fake", draft: async () => (asked++, { source: "expense", agg: "sum", period: "week", target: 1 }) };
    expect(await draftMeasure("저축 500만원", { model })).toMatchObject({ measure: { source: "check" }, by: "rule" });
    expect(asked).toBe(0);
  });

  it("「책 모으기」처럼 돈 말이 없는 모으기는 저축이 아니다", () => {
    expect(savingLike("책 10권 모으기")).toBe(false);
    expect(draftByRules("책 10권 모으기")?.measure).toMatchObject({ source: "reading", target: 10 });
  });

  it("부수입 50만원 벌기 → 지출 합이 아니라 가계부 수입 합(이상)", () => {
    const r = draftByRules("부수입 50만원 벌기")!;
    // O-28: 부수입은 월급을 뺀 수입
    expect(r.measure).toEqual({ source: "income", filter: { except: "월급" }, agg: "sum", period: "week", target: 500_000 });
    expect(r.measure.source).not.toBe("expense");
    expect(explain(r.measure)).toBe("가계부 수입 합(월급 밖), 월~일, 50만원이면 달성");
    expect(draftByRules("이번 달 월급 300만원")?.measure).toEqual({ source: "income", filter: { category: "월급" }, agg: "sum", period: "month", target: 3_000_000 });
  });

  it("방향 말 없는 지출 금액 목표는 atMost(예산) — 설명 「…20만원 이하면 달성」", () => {
    const r = draftByRules("이번 주 지출 20만원")!;
    expect(r.measure).toEqual({ source: "expense", agg: "sum", period: "week", target: 200_000, direction: "atMost" });
    expect(explain(r.measure)).toBe("가계부 지출 합, 월~일, 20만원 이하면 달성");
    expect(draftByRules("커피 5만원")?.measure).toMatchObject({ source: "expense", direction: "atMost" });
    expect(draftByRules("식비 30만원 넘게 쓰지 않기")?.measure).toMatchObject({ direction: "atMost" });
  });

  it("F1-2 쪽 지출·쓰기 시험은 그대로", () => {
    expect(draftByRules("이번 달 지출 100만원 이하")?.measure).toEqual({ source: "expense", agg: "sum", period: "month", target: 1_000_000, direction: "atMost" });
    expect(draftByRules("식비 30만원 이하")?.measure).toEqual({ source: "expense", filter: { category: "식비" }, agg: "sum", period: "week", target: 300_000, direction: "atMost" });
    expect(draftByRules("식비 40만원 이하로 쓰기")?.measure).toMatchObject({ source: "expense", agg: "sum", target: 400_000, direction: "atMost" });
    expect(draftByRules("글 24편 쓰기")?.measure).toMatchObject({ source: "videos", agg: "count", target: 24 });
    expect(draftByRules("일기 매일 쓰기", "week")?.measure).toMatchObject({ source: "diary", target: 7 });
    expect(draftByRules("일기 3번 쓰기")?.measure).toEqual({ source: "diary", agg: "count", period: "week", target: 3 });
  });

  it("「이상·넘게·채우」 같은 말이 있으면 atLeast 유지, 지출 건수는 방향 말이 없으면 atLeast", () => {
    expect(draftByRules("지출 기록 10건 이상")?.measure).toEqual({ source: "expense", agg: "count", period: "week", target: 10 });
    expect(draftByRules("지출 기록 10건")?.measure.direction).toBeUndefined();
    expect(draftByRules("이번 달 지출 50만원 이상 채우기")?.measure).toEqual({ source: "expense", agg: "sum", period: "month", target: 500_000 });
    expect(explain(draftByRules("이번 달 지출 50만원 이상 채우기")!.measure)).toBe("가계부 지출 합, 1일~말일, 50만원이면 달성");
  });

  it("운동·일기 같은 다른 source 는 「않기」가 있어도 방향이 바뀌지 않는다", () => {
    expect(draftByRules("운동 거르지 않기 4번")?.measure).toEqual({ source: "workout", agg: "count", period: "week", target: 4 });
  });
});

describe("H2-2 고침(advisor)", () => {
  it("운동 말이 함께 있으면 여행·식사보다 운동", () => {
    expect(draftByRules("식사 후 운동 4번")?.measure).toEqual({ source: "workout", agg: "count", period: "week", target: 4 });
    expect(draftByRules("저녁 식사 전 러닝 3번")?.measure).toEqual({ source: "workout", filter: { kind: "run" }, agg: "count", period: "week", target: 3 });
    expect(draftByRules("여행 가서 러닝 3번")?.measure).toEqual({ source: "workout", filter: { kind: "run" }, agg: "count", period: "week", target: 3 });
    expect(draftByRules("여행 전 운동 10번")?.measure).toEqual({ source: "workout", agg: "count", period: "week", target: 10 });
    expect(explain(draftByRules("식사 후 운동 4번")!.measure)).toBe("운동 기록 횟수, 월~일, 4번이면 달성");
  });

  it("「N번 돈」·「이번 돈」은 수입이 아니다, 「내가 번 돈」은 수입", () => {
    expect(draftByRules("운동 3번 돈 아끼기")?.measure.source).not.toBe("income");
    expect(draftByRules("이번 돈 관리 지출 5건")?.measure).toEqual({ source: "expense", agg: "count", period: "week", target: 5 });
    expect(draftByRules("세 번 돈 아끼기")?.measure.source ?? null).not.toBe("income");
    expect(draftByRules("이번 달 내가 번 돈 200만원")?.measure).toEqual({ source: "income", agg: "sum", period: "month", target: 2_000_000 });
  });

  it("「최소화」는 줄이는 말(atMost), 「N원 이상 아끼기」는 check", async () => {
    const r = draftByRules("이번 달 지출 최소화 50만원")!;
    expect(r.measure).toEqual({ source: "expense", agg: "sum", period: "month", target: 500_000, direction: "atMost" });
    expect(explain(r.measure)).toBe("가계부 지출 합, 1일~말일, 50만원 이하면 달성");
    expect(draftByRules("지출 최소 10건 기록")?.measure).toEqual({ source: "expense", agg: "count", period: "week", target: 10 });
    for (const text of ["식비 30만원 이상 아끼기", "이번 달 지출 10만원 이상 줄이기", "생활비 5만원 넘게 절약"]) {
      expect(draftByRules(text), text).toBeNull();
      expect(await draftMeasure(text), text).toMatchObject({ measure: { source: "check" }, by: "rule" });
    }
  });

  it("수입 말과 지출 말이 함께면(버는 동사 없음) 지출", () => {
    const r = draftByRules("수입보다 지출 적게 지출 100만원 이하")!;
    expect(r.measure).toEqual({ source: "expense", agg: "sum", period: "week", target: 1_000_000, direction: "atMost" });
    expect(draftByRules("부수입으로 지출 메우게 50만원 벌기")?.measure).toMatchObject({ source: "income", agg: "sum", target: 500_000 });
  });

  it("「원」 없는 「30만」은 지출·수입 낱말이 있을 때만 돈으로 읽는다", () => {
    expect(draftByRules("이번 달 식비 30만")?.measure).toEqual({ source: "expense", filter: { category: "식비" }, agg: "sum", period: "month", target: 300_000, direction: "atMost" });
    expect(draftByRules("이번 달 월급 300만")?.measure).toMatchObject({ source: "income", agg: "sum", target: 3_000_000 });
    expect(draftByRules("이번 달 지출 1만 건")).toBeNull();
    expect(draftByRules("하루 1만보 걷기")).toBeNull();
  });

  it("모델이 지출 합에 direction 을 안 주면 atMost, 주면 그대로", async () => {
    const noDir: MeasureModel = { name: "fake", draft: async (_t, level) => ({ source: "expense", filter: { category: "식비" }, agg: "sum", period: level, target: 300_000 }) };
    const d = await draftMeasure("밥값 삼십만 안쪽으로", { model: noDir, level: "month" });
    expect(d).toMatchObject({ by: "model", measure: { source: "expense", agg: "sum", direction: "atMost" } });
    expect(d.explain).toBe("가계부 지출 합(식비), 1일~말일, 30만원 이하면 달성");
    const up: MeasureModel = { name: "fake", draft: async (_t, level) => ({ source: "expense", agg: "sum", period: level, target: 300_000, direction: "atLeast" }) };
    expect((await draftMeasure("밥값 삼십만 채우기", { model: up })).measure).not.toHaveProperty("direction", "atMost");
    const count: MeasureModel = { name: "fake", draft: async (_t, level) => ({ source: "expense", agg: "count", period: level, target: 3 }) };
    expect((await draftMeasure("밥값 세 건", { model: count })).measure).not.toHaveProperty("direction");
  });

  it("모델 안내 글: 지출 합은 방향 말이 없으면 atMost", () => {
    expect(MEASURE_SYSTEM).toContain("방향 말이 없어도 atMost");
    expect(MEASURE_SYSTEM).not.toContain("아니면 atLeast. 기간");
  });
});

describe("여행·식사 source(H2-2)", () => {
  it("올해 여행 3번 → travel 횟수, 점심 식사 기록 5번 → meal(slot lunch)", () => {
    expect(draftByRules("올해 여행 3번")?.measure).toEqual({ source: "travel", agg: "count", period: "year", target: 3 });
    expect(draftByRules("이번 주 점심 식사 5번")?.measure).toEqual({ source: "meal", filter: { slot: "lunch" }, agg: "count", period: "week", target: 5 });
    expect(explain(draftByRules("이번 주 점심 식사 5번")!.measure)).toBe("식사 기록 횟수(점심), 월~일, 5번이면 달성");
  });

  it("외식은 식사 기록에 가를 칸이 없어 규칙이 읽지 않는다", () => {
    expect(draftByRules("이번 달 외식 5번 이하")).toBeNull();
  });

  it("레지스트리에 칸 정의가 모두 있다", () => {
    for (const id of SOURCE_IDS) expect(SOURCES[id].about.length, id).toBeGreaterThan(0);
  });
});

describe("세는 법 모델(가짜)", () => {
  it("규칙이 못 읽은 문장에 모델 답이 쓰인다(by model, period 는 층)", async () => {
    const seen: string[] = [];
    const model: MeasureModel = { name: "fake", draft: async (text, level) => (seen.push(`${text}|${level}`), { source: "meal", agg: "count", period: level, target: 5, direction: "atMost" }) };
    const d = await draftMeasure("이번 달 외식 5번 이하", { model });
    expect(d).toMatchObject({ by: "model", level: "month", measure: { source: "meal", target: 5, period: "month", direction: "atMost" } });
    expect(d.explain).toBe("식사 기록 횟수, 1일~말일, 5번 이하면 달성");
    expect(seen).toEqual(["이번 달 외식 5번 이하|month"]);
  });

  it("규칙이 읽는 문장에는 모델을 부르지 않는다", async () => {
    let asked = 0;
    const model: MeasureModel = { name: "fake", draft: async () => (asked++, null) };
    expect(await draftMeasure("이번 주 운동 4번", { model })).toMatchObject({ by: "rule" });
    expect(asked).toBe(0);
  });

  it("틀린 모양·없는 source·없는 거르기·예외·시간 초과는 check", async () => {
    const cases: MeasureModel[] = [
      { name: "shape", draft: async () => ({ source: "diary", agg: "sum", period: "week", target: 2 }) as never },
      { name: "unknown", draft: async () => ({ source: "sleep", agg: "count", period: "week", target: 2 }) as never },
      { name: "filter", draft: async () => ({ source: "meal", agg: "count", period: "week", target: 2, filter: { slot: "brunch" } }) },
      { name: "zero", draft: async () => ({ source: "travel", agg: "count", period: "week", target: 0 }) },
      { name: "throw", draft: async () => Promise.reject(new Error("모델 오류")) },
      { name: "hang", draft: () => new Promise(() => {}) },
    ];
    for (const model of cases) expect(await draftMeasure("마음 정리하는 글 남기기", { model, timeoutMs: 20 }), model.name).toMatchObject({ by: "none", measure: { source: "check" } });
  });

  it("모델이 check 를 주면 check(by model)", async () => {
    const model: MeasureModel = { name: "fake", draft: async () => ({ source: "check" }) };
    expect(await draftMeasure("마음 편히 지내기", { model })).toMatchObject({ by: "model", measure: { source: "check" } });
  });
});

describe("sdkMeasureModel(가짜 queryFn)", () => {
  type Q = Parameters<typeof sdkMeasureModel>[0]["queryFn"];
  const fakeQuery = (msgs: unknown[], calls: { prompt: string; options: Record<string, unknown> }[] = []) =>
    ((a: { prompt: string; options: Record<string, unknown> }) => {
      calls.push(a);
      return (async function* () {
        for (const m of msgs) yield m;
      })();
    }) as unknown as NonNullable<Q>;

  it("source 목록은 SOURCES 레지스트리에서 만들고, 구조화 출력은 period=층으로 바꾼다", async () => {
    const calls: { prompt: string; options: Record<string, unknown> }[] = [];
    const model = sdkMeasureModel({
      model: "fake-light",
      cwd: "/nonexistent",
      env: () => ({}),
      queryFn: fakeQuery([{ type: "result", subtype: "success", structured_output: { source: "travel", agg: "count", target: 2, extra: "x" } }], calls),
    });
    expect(model.name).toBe("fake-light");
    expect(await model.draft("올해 바다 보러 두 번 가기", "year")).toEqual({ source: "travel", agg: "count", period: "year", target: 2 });
    expect(calls[0]!.options).toMatchObject({ model: "fake-light", tools: [], systemPrompt: MEASURE_SYSTEM });
    const specs = modelSourceSpecs();
    expect(specs.map((s) => s.id)).toEqual(SOURCE_IDS);
    expect(specs.find((s) => s.id === "expense")).toMatchObject({ aggs: ["sum", "count"], units: { sum: "원", count: "건" }, sumFields: ["amount"] });
    expect(calls[0]!.prompt).toBe(measurePrompt("올해 바다 보러 두 번 가기", "year"));
  });

  it("구조화 출력이 없으면 글에서 JSON, 모양이 아니면 null", async () => {
    const fromText = sdkMeasureModel({ model: "m", cwd: "/x", env: () => ({}), queryFn: fakeQuery([{ type: "result", subtype: "success", result: '답: {"source":"check"}' }]) });
    expect(await fromText.draft("아무 말", "week")).toEqual({ source: "check" });
    const none = sdkMeasureModel({ model: "m", cwd: "/x", env: () => ({}), queryFn: fakeQuery([{ type: "result", subtype: "success", result: "모르겠어요" }]) });
    expect(await none.draft("아무 말", "week")).toBeNull();
    expect(toMeasure([1, 2], "week")).toBeNull();
  });
});

describe("세는 법 — 계획 인터뷰 페르소나 평가에서 틀린 문장(O-28)", () => {
  it("「테니스 30번 치기」는 운동 기록 제목 「테니스」 횟수", () => {
    expect(draftByRules("2027년에 토요일 오전 테니스 30번 치기")?.measure).toMatchObject({ source: "workout", filter: { title: "테니스" }, agg: "count", target: 30 });
  });

  it("「블로그 광고 수입 12번 받기」·「중고 판매 수입」은 월급을 빼고 센다(월급 12번만으로 달성되지 않게)", () => {
    expect(draftByRules("2027년에 블로그 광고 수입 12번 받기")).toMatchObject({ measure: { source: "income", filter: { except: "월급" }, agg: "count", target: 12 } });
    expect(draftByRules("2027년에 중고 판매 수입 6번")).toMatchObject({ measure: { source: "income", filter: { except: "월급" } } });
  });

  it("체중 84kg 되기 → 몸 기록 체중(마지막 값) 이하, 10kg 빼기는 기준이 없어 check", async () => {
    expect(draftByRules("2027년 말까지 체중 84kg 되기", "year")?.measure).toEqual({ source: "body", agg: "last", period: "year", target: 84, direction: "atMost" });
    expect(draftByRules("몸무게 84kg 까지", "year")?.measure).toMatchObject({ source: "body", target: 84 });
    expect(explain({ source: "body", agg: "last", period: "year", target: 84, direction: "atMost" })).toBe("몸 기록 체중(마지막 잰 값), 1월~12월, 84kg 이하면 달성");
    for (const t of ["10kg 빼기", "2027년 체중 5kg 감량"]) expect(await draftMeasure(t, { level: "year" }), t).toMatchObject({ measure: { source: "check" }, by: "rule" });
  });

  it("월급 밖 수입·부수입 → 월급을 뺀 수입, 「석 달마다 30만 원」은 한 해 120만 원", () => {
    expect(draftByRules("2027년에 월급 밖 수입 6번 만들기", "year")?.measure).toEqual({ source: "income", filter: { except: "월급" }, agg: "count", period: "year", target: 6 });
    expect(draftByRules("2027년에 월급 밖 수입을 석 달마다 30만 원 만들기", "year")?.measure).toEqual({ source: "income", filter: { except: "월급" }, agg: "sum", period: "year", target: 1_200_000 });
    expect(draftByRules("부수입 분기마다 50만원", "year")?.measure).toMatchObject({ filter: { except: "월급" }, period: "year", target: 2_000_000 });
    expect(draftByRules("이번 달 월급 300만원")?.measure).toEqual({ source: "income", filter: { category: "월급" }, agg: "sum", period: "month", target: 3_000_000 });
    expect(explain(draftByRules("2027년에 월급 밖 수입 6번 만들기", "year")!.measure)).toBe("가계부 수입 건수(월급 밖), 1월~12월, 6건이면 달성");
  });

  it("10km 한 번 끝까지 뛰기 → 한 번에 10km 이상 뛴 기록 1번(러닝 아무거나 1번이 아니다), 주 2회 30분 운동 → 주 2번", () => {
    expect(draftByRules("2027년 상반기에 10km를 한 번 끝까지 뛰기", "year")?.measure).toEqual({ source: "workout", filter: { kind: "run", minKm: "10" }, agg: "count", period: "year", target: 1 });
    expect(explain(draftByRules("10km 한 번 끝까지 뛰기", "year")!.measure)).toBe("10km 이상 러닝 횟수, 1월~12월, 1번이면 달성");
    expect(draftByRules("주 2회 30분 운동")?.measure).toEqual({ source: "workout", agg: "count", period: "week", target: 2 });
  });

  it("셈: 체중은 기간 끝까지 마지막 값, 월급 밖 수입은 월급을 뺀 합, minKm 은 그 거리 이상만", async () => {
    const { DatabaseSync } = await import("node:sqlite");
    const { migrate } = await import("../db/db.ts");
    const { Repo } = await import("../db/repo.ts");
    const { RecordRegistry } = await import("../records/registry.ts");
    const { RecordStore } = await import("../records/store.ts");
    const { WORKOUT_APP } = await import("../records/workout.ts");
    const db = new DatabaseSync(":memory:");
    migrate(db);
    const reg = new RecordRegistry();
    reg.register(WORKOUT_APP);
    const records = new RecordStore(new Repo(db), reg);
    const at = "2026-12-01T00:00:00Z";
    const w = db.prepare("INSERT INTO rec_workout (date, kind, title, distance_m, metrics_json, created_at, updated_at) VALUES (?, ?, '', ?, ?, ?, ?)");
    w.run("2026-11-01", "body", null, JSON.stringify({ weightKg: 88.4 }), at, at);
    w.run("2027-03-01", "body", null, JSON.stringify({ weightKg: 86.1 }), at, at);
    w.run("2027-02-01", "run", 10200, "{}", at, at);
    w.run("2027-02-08", "run", 5000, "{}", at, at);
    const l = db.prepare("INSERT INTO rec_ledger (date, amount, kind, category, memo, created_at, updated_at) VALUES (?, ?, 'income', ?, '', ?, ?)");
    l.run("2027-01-25", 5_000_000, "월급", at, at);
    l.run("2027-02-03", 120_000, "기타 수입", at, at);
    l.run("2027-03-03", 90_000, "부수입", at, at);
    const d = { db, records };
    const year = { start: "2027-01-01", end: "2027-12-31" };
    expect(SOURCES.body.count(d, year, { source: "body", agg: "last", period: "year", target: 84 })).toBe(86.1);
    expect(SOURCES.body.count(d, { start: "2027-01-01", end: "2027-01-31" }, { source: "body", agg: "last", period: "month", target: 84 })).toBe(88.4);
    expect(SOURCES.income.count(d, year, { source: "income", filter: { except: "월급" }, agg: "sum", period: "year", target: 1 })).toBe(210_000);
    expect(SOURCES.income.count(d, year, { source: "income", filter: { except: "월급" }, agg: "count", period: "year", target: 1 })).toBe(2);
    expect(SOURCES.workout.count(d, year, { source: "workout", filter: { kind: "run", minKm: "10" }, agg: "count", period: "year", target: 1 })).toBe(1);
    // 종목은 제목으로(테니스 2번 · 수영 1번 중 테니스만)
    const t = db.prepare("INSERT INTO rec_workout (date, kind, title, distance_m, metrics_json, created_at, updated_at) VALUES (?, 'other', ?, NULL, '{}', ?, ?)");
    t.run("2027-04-05", "테니스", at, at);
    t.run("2027-04-12", "주말 테니스 복식", at, at);
    t.run("2027-04-13", "수영", at, at);
    expect(SOURCES.workout.count(d, year, { source: "workout", filter: { title: "테니스" }, agg: "count", period: "year", target: 30 })).toBe(2);
  });
});
