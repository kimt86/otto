// 기록 앱 화면 다섯(U38 — 운동·식사·독서·여행·영상 글) 시험. 가짜 API(test-fake-api.ts)로: 웨이트 종목 하나에 세트 3개를 넣어 저장하면 sets 배열 3개를 보낸다 ·
// 러닝 거리·시간 입력에서 페이스가 보인다 · 식사·독서·여행이 목록·만들기를 한다 · 기록 홈에 「영상 글」 앱이 있고 열면 새 영상 목록·만든 글 목록이 보인다.
// apps/web 시험에는 DOM 이 없어 단추 일은 화면이 쓰는 흐름 함수(app-flow.ts·saveWeight)를 바로 부르고, 몸은 정적 그림으로 본다(NOTES 함정).
// 모모 시험 중 구글 시트 찾기·드라이브 사진·몸 가져오기(body-flow) 시험은 그 기능이 OTTO 에 없어 뺐다(open-items U38). 그래프 시험은 charts.test.tsx(G1-4).
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadRows, saveForm } from "./app-flow.ts";
import { colsOf, rowOf, type Row } from "./model.ts";
import { APP_SCREENS, RecordsSpace } from "./space.tsx";
import { loadSpace, resetSpace, spaceState } from "./space-store.ts";
import { installFakeApi, REGISTRY, type FakeApi } from "./test-fake-api.ts";
import { renderSettled } from "./render-settled.ts";
import { PaceReadout, saveWeight, SetsEditor, WorkoutList, weightTitle } from "./workout/workout-app.tsx";
import { addSet, blankSet, bodyLine, draftsOf, dropSet, fmtDur, fmtKm, fmtPace, kindTabOf, ofKind, paceOf, parseDurationText, patchSet, runPace, setsPayload, setsSummary, volumeKg, weekCount, weekRange, weightDelta, weightErrors } from "./workout/workout-model.ts";
import { MealBody } from "./meal/meal-app.tsx";
import { defaultMonth, groupByDay as mealDays, guessSlot, monthStats, shiftMonth as mealShift } from "./meal/meal-model.ts";
import { BookList } from "./reading/reading-app.tsx";
import { filterBooks, finishedIn, period, pickStatus, sortBooks, statusCounts } from "./reading/reading-model.ts";
import { TripList } from "./travel/travel-app.tsx";
import { durationLabel, filterTrips, groupByYear, nights, rangeLabel, tagsOf, validateTrip } from "./travel/travel-model.ts";

beforeEach(() => resetSpace());
afterEach(() => vi.unstubAllGlobals());

const info = (app: string) => REGISTRY.find((a) => a.app === app)!;
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");
const rec = (app: string, id: number, f: Record<string, unknown>) => rowOf(info(app), { id, sourceLineId: null, extId: null, createdAt: "", updatedAt: "", ...f } as never);
const seed = (api: FakeApi, app: string, list: Record<string, unknown>[]) => api.records.set(app, list.map((f, i) => ({ id: i + 1, sourceLineId: null, extId: null, createdAt: "", updatedAt: "", ...f }) as never));
const writes = (api: FakeApi) => api.calls.filter((c) => c.method !== "GET");

describe("운동 — 웨이트 종목·세트", () => {
  it("세트 더하기는 앞 세트를 이어 받고, 고치기·빼기가 된다", () => {
    let s = [patchSet([blankSet()], 0, { exercise: "벤치프레스", weightKg: 60, reps: 10 })[0]!];
    s = addSet(s);
    expect(s).toHaveLength(2);
    expect(s[1]).toEqual({ exercise: "벤치프레스", weightKg: 60, reps: 10, note: "" });
    s = patchSet(s, 1, { weightKg: 62.5, reps: 8 });
    expect(s[1]!.weightKg).toBe(62.5);
    expect(dropSet(s, 0)).toHaveLength(1);
    expect(addSet([])).toEqual([blankSet()]);
  });
  it("웨이트 종목 하나에 세트 3개를 넣어 저장하면 POST /api/workouts 가 sets 배열 3개를 보낸다", async () => {
    const api = installFakeApi();
    let sets = [patchSet([blankSet()], 0, { exercise: "벤치프레스", weightKg: 60, reps: 10 })[0]!];
    sets = addSet(addSet(sets));
    sets = patchSet(sets, 1, { weightKg: 62.5, reps: 8 });
    sets = patchSet(sets, 2, { weightKg: 65, reps: 6 });
    const why = await saveWeight(info("workout"), { row: null, date: "2026-12-08", title: "", note: "", sets });
    expect(why).toBeNull();
    const [post] = writes(api);
    expect(post!.method).toBe("POST");
    expect(post!.path).toBe("/api/workouts");
    const body = post!.body as { fields: Record<string, unknown>; sets: { exercise: string; weightKg: number; reps: number }[] };
    expect(body.sets).toHaveLength(3);
    expect(body.sets.map((s) => [s.exercise, s.weightKg, s.reps])).toEqual([["벤치프레스", 60, 10], ["벤치프레스", 62.5, 8], ["벤치프레스", 65, 6]]);
    // 제목을 안 적으면 종목 이름으로, 종류는 웨이트
    expect(body.fields).toEqual({ date: "2026-12-08", kind: "weight", title: "벤치프레스" });
  });
  it("세트가 없거나 종목이 비면 서버에 가지 않고 까닭을 돌려준다", async () => {
    const api = installFakeApi();
    expect(await saveWeight(info("workout"), { row: null, date: "2026-12-08", title: "", note: "", sets: [] })).toContain("세트를 하나 이상");
    expect(await saveWeight(info("workout"), { row: null, date: "2026-12-08", title: "", note: "", sets: [blankSet()] })).toContain("세트를 하나 이상");
    expect(await saveWeight(info("workout"), { row: null, date: "", title: "x", note: "", sets: [blankSet("스쿼트")] })).toBe("날짜를 골라 주세요");
    expect(weightErrors("2026-12-08", [{ ...blankSet(), weightKg: 5 }, blankSet("스쿼트")])).toEqual(["무게·횟수만 적은 세트에 종목을 적어 주세요"]);
    expect(writes(api)).toEqual([]);
  });
  it("있던 웨이트: 바뀐 칸만 PATCH, 세트가 그대로면 PUT 안 함, 바뀌면 PUT …/sets 에 통째로", async () => {
    const api = installFakeApi();
    seed(api, "workout", [{ date: "2026-12-01", kind: "weight", title: "가슴", sets: [{ exercise: "벤치프레스", weightKg: 60, reps: 10, note: "" }] }]);
    const [row] = await loadRows(info("workout"));
    const original = [{ exercise: "벤치프레스", weightKg: 60, reps: 10, note: "" }];
    await saveWeight(info("workout"), { row: row!, original, date: "2026-12-01", title: "가슴·삼두", note: "", sets: draftsOf(original) });
    expect(writes(api)).toEqual([{ method: "PATCH", path: "/api/records/workout/1", body: { fields: { title: "가슴·삼두" } } }]);
    await saveWeight(info("workout"), { row: row!, original, date: "2026-12-01", title: "가슴·삼두", note: "", sets: addSet(draftsOf(original)) });
    const put = writes(api).at(-1)!;
    expect([put.method, put.path]).toEqual(["PUT", "/api/workouts/1/sets"]);
    expect((put.body as { sets: unknown[] }).sets).toHaveLength(2);
  });
  it("세트 입력 그림: 세트마다 종목·무게·횟수 칸과 「세트 추가」", () => {
    const sets = [blankSet("스쿼트"), blankSet("스쿼트"), blankSet("스쿼트")];
    const h = renderToStaticMarkup(<SetsEditor sets={sets} onChange={() => {}} hints={["스쿼트"]} />);
    expect((h.match(/class="nlw-set"/g) ?? []).length).toBe(3);
    expect(text(h)).toContain("세트 추가");
    expect(h).toContain('aria-label="세트 3 종목"');
    expect(text(renderToStaticMarkup(<SetsEditor sets={[]} onChange={() => {}} />))).toContain("아직 세트가 없어요");
  });
  it("제목·세트 요약·볼륨", () => {
    expect(weightTitle("", [blankSet("스쿼트"), blankSet("스쿼트"), blankSet("데드리프트"), blankSet("")])).toBe("스쿼트·데드리프트");
    expect(weightTitle(" 하체 ", [blankSet("스쿼트")])).toBe("하체");
    const ss = [
      { exercise: "스쿼트", weightKg: 80, reps: 5, note: "" },
      { exercise: "스쿼트", weightKg: 80, reps: 5, note: "" },
      { exercise: "스쿼트", weightKg: 90, reps: 3, note: "" },
      { exercise: "플랭크", weightKg: null, reps: null, note: "" },
    ];
    expect(setsSummary(ss)).toEqual(["스쿼트 3세트 80kg×5, 90kg×3", "플랭크 1세트"]);
    expect(volumeKg(ss)).toBe(80 * 5 * 2 + 270);
    expect(setsPayload([blankSet(""), { ...blankSet(" 스쿼트 "), reps: 5 }])).toEqual([{ exercise: "스쿼트", weightKg: null, reps: 5, note: "" }]);
  });
});

describe("운동 — 러닝 페이스", () => {
  it("거리·시간 입력에서 페이스가 보인다(5km 30:00 → 6'00\"/km)", () => {
    const h = text(renderToStaticMarkup(<PaceReadout km={5} durationText="30:00" />));
    expect(h).toContain("페이스");
    expect(h).toContain(`6'00"/km`);
    expect(text(renderToStaticMarkup(<PaceReadout km={10.5} durationText="1:03:00" />))).toContain(`6'00"/km`);
    // 분만 적어도 읽는다
    expect(text(renderToStaticMarkup(<PaceReadout km={5} durationText="31" />))).toContain(`6'12"/km`);
    // 거리나 시간이 비면 안내
    expect(text(renderToStaticMarkup(<PaceReadout km={null} durationText="30:00" />))).toContain("거리와 시간을 적으면 보여요");
    expect(text(renderToStaticMarkup(<PaceReadout km={5} durationText="" />))).toContain("–");
  });
  it("시간 글 읽기·보이기·페이스 셈", () => {
    expect(parseDurationText("1:02:05")).toEqual([3725, null]);
    expect(parseDurationText("45:30")).toEqual([2730, null]);
    expect(parseDurationText("45")).toEqual([2700, null]);
    expect(parseDurationText("")).toEqual([null, null]);
    expect(parseDurationText("abc")[1]).toContain("시간은");
    expect(parseDurationText("5:75")[1]).toContain("시간은");
    expect(fmtDur(3725)).toBe("1:02:05");
    expect(fmtDur(1800)).toBe("30:00");
    expect(paceOf(5, 1800)).toBe(360);
    expect(paceOf(0, 1800)).toBeNull();
    expect(paceOf(5, null)).toBeNull();
    expect(fmtPace(365)).toBe(`6'05"/km`);
    expect(fmtPace(null)).toBe("");
    expect(fmtKm(5250)).toBe("5.25km");
    expect(fmtKm(5000)).toBe("5km");
  });
  it("러닝 목록 줄에 거리·시간·페이스(적힌 글 우선, 없으면 서버 계산, 없으면 셈)", () => {
    const rows = [
      rec("workout", 1, { date: "2026-12-07", kind: "run", distanceM: 5000, durationS: 1800 }),
      rec("workout", 2, { date: "2026-12-05", kind: "run", distanceM: 10000, durationS: 3000, pace: "5'00\"/km(적은 글)" }),
    ];
    expect(runPace(rows[0]!)).toBe(`6'00"/km`);
    expect(runPace(rows[1]!)).toBe(`5'00"/km(적은 글)`);
    const h = text(renderToStaticMarkup(<WorkoutList rows={rows} kind="run" onOpen={() => {}} />));
    expect(h).toContain(`5km, 30:00, 페이스 6'00"/km`);
    expect(h).toContain("10km, 50:00");
  });
  it("러닝을 저장하면 거리는 m, 시간은 초로 POST", async () => {
    const api = installFakeApi();
    const cols = colsOf(info("workout"));
    const { createRecord } = await import("./col-form.tsx");
    await createRecord("workout", { date: "2026-12-08", kind: "run", distanceM: 5000, durationS: 1800, place: "outdoor", note: null }, cols);
    expect(writes(api)[0]).toEqual({ method: "POST", path: "/api/records/workout", body: { fields: { date: "2026-12-08", kind: "run", distanceM: 5000, durationS: 1800, place: "outdoor" } } });
  });
});

describe("운동 — 몸·그 밖·탭·이번 주", () => {
  it("몸 줄은 체중·골격근·체지방률 한 줄 + 지난번 대비", () => {
    const rows = [rec("workout", 3, { date: "2026-12-08", kind: "body", weightKg: 71.2, muscleKg: 33, fatPct: 18 }), rec("workout", 2, { date: "2026-12-01", kind: "body", weightKg: 72 })];
    expect(bodyLine(rows[0]!)).toBe("체중 71.2kg, 골격근 33kg, 체지방률 18%");
    expect(weightDelta(rows, 0)).toBe(-0.8);
    expect(weightDelta(rows, 1)).toBeNull();
    const h = text(renderToStaticMarkup(<WorkoutList rows={rows} kind="body" onOpen={() => {}} />));
    expect(h).toContain("체중 71.2kg");
    expect(h).toContain("지난번보다 -0.8kg");
  });
  it("그 밖 운동 줄: 시간·거리·칼로리", () => {
    const rows = [rec("workout", 4, { date: "2026-12-06", kind: "other", title: "수영", durationS: 2700, energyKcal: 400 })];
    const h = text(renderToStaticMarkup(<WorkoutList rows={rows} kind="other" onOpen={() => {}} />));
    expect(h).toContain("수영");
    expect(h).toContain("45:00, 400kcal");
    expect(text(renderToStaticMarkup(<WorkoutList rows={[]} kind="other" onOpen={() => {}} />))).toContain("아직 다른 운동 기록이 없어요");
  });
  it("종류로 거르고, 탭 주소 조각을 읽고, 이번 주 횟수는 몸을 뺀다(월~일)", () => {
    const rows = [
      rec("workout", 1, { date: "2026-12-07", kind: "run" }),
      rec("workout", 2, { date: "2026-12-08", kind: "weight" }),
      rec("workout", 3, { date: "2026-12-08", kind: "body" }),
      rec("workout", 4, { date: "2026-11-30", kind: "weight" }),
    ];
    expect(ofKind(rows, "weight").map((r) => r.id)).toEqual(["2", "4"]);
    expect(kindTabOf("run")).toBe("run");
    expect(kindTabOf(undefined)).toBe("weight");
    expect(kindTabOf("zzz")).toBe("weight");
    expect(weekRange("2026-12-08")).toEqual({ from: "2026-12-07", to: "2026-12-13" });
    expect(weekCount(rows, "2026-12-08")).toBe(2);
  });
  it("운동 화면은 탭 넷과 이번 주 횟수를 보인다(#/records/workout)", async () => {
    installFakeApi();
    await loadSpace(true);
    const h = await renderSettled(<RecordsSpace path={["workout"]} />);
    for (const t of ["웨이트", "러닝", "몸", "그 밖"]) expect([t, text(h).includes(t)]).toEqual([t, true]);
    expect(text(h)).toContain("새 웨이트");
    const run = await renderSettled(<RecordsSpace path={["workout", "run"]} />);
    expect(text(run)).toContain("새 러닝");
  });
});

describe("식사", () => {
  const M = (id: number, date: string, slot: string, o: Record<string, unknown> = {}) => rec("meal", id, { date, slot, food: "김치찌개", ...o });
  const rows = [M(1, "2026-12-08", "dinner", { kcal: 600, proteinG: 30 }), M(2, "2026-12-08", "breakfast", { food: "토스트", kcal: 300 }), M(3, "2026-12-05", "lunch", { kcal: 700, proteinG: 25, rating: 4, place: "회사" }), M(4, "2026-11-20", "lunch")];
  it("셈: 하루로 묶기(최신 날 먼저, 끼니 순서)·하루 합·달 통계·기본 달·끼니 짐작", () => {
    const days = mealDays(rows, "2026-12");
    expect(days.map((d) => [d.date, d.meals.map((r) => r.id)])).toEqual([["2026-12-08", ["2", "1"]], ["2026-12-05", ["3"]]]);
    expect(days[0]).toMatchObject({ kcal: 900, protein: 30 });
    expect(monthStats(rows, "2026-12")).toEqual({ meals: 3, days: 2, avgKcal: 800, avgProtein: 27.5 });
    expect(defaultMonth(rows, "2026-12-20")).toBe("2026-12");
    expect(defaultMonth(rows, "2027-03-01")).toBe("2026-12");
    expect(defaultMonth([], "2027-03-01")).toBe("2027-03");
    expect(mealShift("2026-12", 1)).toBe("2027-01");
    expect([6, 12, 18, 23].map(guessSlot)).toEqual(["breakfast", "lunch", "dinner", "snack"]);
  });
  it("목록 그림: 달 요약·날짜 묶음·끼니 이름·만족도", () => {
    const days = mealDays(rows, "2026-12");
    const h = text(renderToStaticMarkup(<MealBody days={days} stats={monthStats(rows, "2026-12")} month="2026-12" onOpen={() => {}} />));
    expect(h).toContain("기록한 끼니");
    expect(h).toContain("3끼");
    expect(h).toContain("하루 900 kcal");
    expect(h).toContain("토스트");
    expect(h).toContain("점심");
    expect(h).toContain("@ 회사");
    expect(text(renderToStaticMarkup(<MealBody days={[]} stats={monthStats([], "2026-12")} month="2026-12" onOpen={() => {}} />))).toContain("이 달엔 식사 기록이 없어요");
  });
  it("목록을 읽고(GET) 만든다(POST 칸 그대로) · 고치면 바뀐 칸만 PATCH", async () => {
    const api = installFakeApi();
    seed(api, "meal", [{ date: "2026-12-08", slot: "lunch", food: "비빔밥" }]);
    const [row] = await loadRows(info("meal"));
    expect(row!.values.food).toBe("비빔밥");
    expect(await saveForm(info("meal"), null, { date: "2026-12-08", slot: "dinner", food: "국수", kcal: 500 })).toBeNull();
    expect(writes(api)[0]).toEqual({ method: "POST", path: "/api/records/meal", body: { fields: { date: "2026-12-08", slot: "dinner", food: "국수", kcal: 500 } } });
    await saveForm(info("meal"), row!, { ...row!.values, kcal: 650 });
    expect(writes(api)[1]).toEqual({ method: "PATCH", path: "/api/records/meal/1", body: { fields: { kcal: 650 } } });
    // 날짜(꼭 채울 칸)가 비면 보내지 않는다
    expect(await saveForm(info("meal"), null, { food: "x" })).toContain("날짜");
    expect(writes(api)).toHaveLength(2);
  });
});

describe("독서", () => {
  const B = (id: number, title: string, status: string, o: Record<string, unknown> = {}) => rec("reading", id, { title, status, ...o });
  const rows = [B(1, "가 책", "done", { author: "김", finished: "2026-11-02", started: "2026-10-01", rating: 5 }), B(2, "나 책", "reading", { started: "2026-12-01" }), B(3, "다 책", "want"), B(4, "라 책", "done", { finished: "2025-03-01" })];
  it("셈: 읽는 중 먼저·완독일 최근 순, 상태별 개수, 올해 완독, 찾기, 기간", () => {
    expect(sortBooks(rows).map((r) => r.id)).toEqual(["2", "1", "4", "3"]);
    expect(statusCounts(rows)).toEqual({ reading: 1, want: 1, done: 2, paused: 0, dropped: 0 });
    expect(finishedIn(rows, "2026")).toBe(1);
    expect(filterBooks(rows, "done", "").map((r) => r.id)).toEqual(["1", "4"]);
    expect(filterBooks(rows, "", "김").map((r) => r.id)).toEqual(["1"]);
    expect(period("2026-10-01", "2026-11-02")).toBe("2026.10.1 ~ 2026.11.2");
    expect(period("", "")).toBe("");
    expect(pickStatus("done", { started: "", finished: "" }, "2026-12-08")).toEqual({ started: "", finished: "2026-12-08" });
    expect(pickStatus("reading", { started: "", finished: "" }, "2026-12-08")).toEqual({ started: "2026-12-08", finished: "" });
    expect(pickStatus("done", { started: "", finished: "2026-01-01" }, "2026-12-08").finished).toBe("2026-01-01");
  });
  it("목록 그림: 제목·저자·상태 이름·기간·별점", () => {
    const h = text(renderToStaticMarkup(<BookList rows={sortBooks(rows)} onOpen={() => {}} emptyText="없음" />));
    expect(h).toContain("가 책");
    expect(h).toContain("김");
    expect(h).toContain("읽는 중");
    expect(h).toContain("완독");
    expect(h).toContain("2026.10.1 ~ 2026.11.2");
    expect(text(renderToStaticMarkup(<BookList rows={[]} onOpen={() => {}} emptyText="아직 적은 책이 없어요." />))).toContain("아직 적은 책이 없어요.");
  });
  it("만들기(POST)·고치기(바뀐 칸만 PATCH)", async () => {
    const api = installFakeApi();
    seed(api, "reading", [{ title: "책", status: "reading" }]);
    const [row] = await loadRows(info("reading"));
    expect(await saveForm(info("reading"), null, { title: "새 책", started: "2026-12-08" })).toBeNull();
    expect(writes(api)[0]).toEqual({ method: "POST", path: "/api/records/reading", body: { fields: { title: "새 책", started: "2026-12-08" } } });
    await saveForm(info("reading"), row!, { ...row!.values, status: "done" });
    expect(writes(api)[1]).toEqual({ method: "PATCH", path: "/api/records/reading/1", body: { fields: { status: "done" } } });
    expect(await saveForm(info("reading"), null, { author: "x" })).toContain("제목");
  });
});

describe("여행", () => {
  const T = (id: number, title: string, start: string | null, end: string | null, o: Record<string, unknown> = {}) => rec("travel", id, { title, startDate: start, endDate: end, ...o });
  const rows = [T(1, "제주", "2026-05-01", "2026-05-04", { tags: ["가족", "바다"], place: "제주도" }), T(2, "도쿄", "2025-11-20", "2025-11-23", { tags: ["혼자"] }), T(3, "당일치기", "2026-08-15", null), T(4, "해 넘김", "2025-12-30", "2026-01-02")];
  it("셈: 박·일·기간 글·연도 묶기·찾기·태그·검사", () => {
    expect(nights("2026-05-01", "2026-05-04")).toBe(3);
    expect(nights("2026-05-04", "2026-05-01")).toBeNull();
    expect(durationLabel("2026-05-01", "2026-05-04")).toBe("3박 4일");
    expect(durationLabel("2026-05-01", null)).toBe("당일");
    expect(rangeLabel("2026-05-01", "2026-05-04")).toBe("2026.5.1 – 5.4 · 3박 4일");
    expect(rangeLabel("2025-12-30", "2026-01-02")).toBe("2025.12.30 – 2026.1.2 · 3박 4일");
    expect(rangeLabel("2026-08-15", null)).toBe("2026.8.15 · 당일");
    expect(rangeLabel(null, null)).toBe("날짜 없음");
    expect(groupByYear(rows).map(([y, rs]) => [y, rs.map((r) => r.id)])).toEqual([["2026", ["3", "1"]], ["2025", ["4", "2"]]]);
    expect(filterTrips(rows, "제주", null).map((r) => r.id)).toEqual(["1"]);
    expect(filterTrips(rows, "", "혼자").map((r) => r.id)).toEqual(["2"]);
    expect(tagsOf(rows)).toEqual(["가족", "바다", "혼자"]);
    expect(validateTrip({ title: "", startDate: "2026-05-01" })).toEqual(["어디로 다녀왔는지 적어 주세요"]);
    expect(validateTrip({ title: "x", startDate: "2026-05-04", endDate: "2026-05-01" })).toEqual(["종료일이 시작일보다 앞이에요"]);
    expect(validateTrip({ title: "x", startDate: "2026-05-01", endDate: "2026-05-04" })).toEqual([]);
  });
  it("목록 그림: 연도 묶음·기간·태그, 줄은 그 여행 주소(#/records/travel/e/<번호>)", () => {
    const h = renderToStaticMarkup(<TripList rows={rows} tags={tagsOf(rows)} />);
    expect(text(h)).toContain("2026년");
    expect(text(h)).toContain("제주");
    expect(text(h)).toContain("2026.5.1 – 5.4 · 3박 4일, 제주도");
    expect(text(h)).toContain("#가족");
    expect(h).toContain('href="#/records/travel/e/1"');
    expect(text(renderToStaticMarkup(<TripList rows={[]} tags={[]} />))).toContain("아직 여행이 없어요");
    expect(text(renderToStaticMarkup(<TripList rows={rows} tags={[]} q="없는말" />))).toContain("찾는 여행이 없어요");
  });
  it("만들기(POST)·고치기(바뀐 칸만 PATCH)", async () => {
    const api = installFakeApi();
    seed(api, "travel", [{ title: "제주", startDate: "2026-05-01" }]);
    const [row] = await loadRows(info("travel"));
    expect(await saveForm(info("travel"), null, { title: "부산", startDate: "2026-09-01" })).toBeNull();
    expect(writes(api)[0]).toEqual({ method: "POST", path: "/api/records/travel", body: { fields: { title: "부산", startDate: "2026-09-01" } } });
    await saveForm(info("travel"), row!, { ...row!.values, endDate: "2026-05-04" });
    expect(writes(api)[1]).toEqual({ method: "PATCH", path: "/api/records/travel/1", body: { fields: { endDate: "2026-05-04" } } });
  });
});

describe("앱 화면 자리 — 다섯이 더 열린다", () => {
  it("APP_SCREENS 에 운동·식사·독서·여행·영상 글이 있고 모두 공통 목록 화면이 아니라 제 화면이다", async () => {
    expect(Object.keys(APP_SCREENS).sort()).toEqual(["calendar", "diary", "ledger", "meal", "memo", "reading", "travel", "videos", "workout"]);
    installFakeApi();
    await loadSpace(true);
    const heads: Record<string, string> = { workout: "새 웨이트", meal: "새 끼니", reading: "책 추가", travel: "새 여행" };
    for (const [key, add] of Object.entries(heads)) {
      const h = await renderSettled(<RecordsSpace path={[key]} />);
      expect([key, h.includes(`data-app="${key}"`), text(h).includes(add), text(h).includes("새 기록")]).toEqual([key, true, true, false]);
    }
    const v = text(await renderSettled(<RecordsSpace path={["videos"]} />));
    expect(v).toContain("새 영상");
    expect(v).not.toContain("준비 중");
  });
  it("기록 홈 앱 목록에 「영상 글」이 있다", async () => {
    installFakeApi();
    await loadSpace(true);
    expect(spaceState().apps.map((a) => a.name)).toContain("영상 글");
    expect(text(renderToStaticMarkup(<RecordsSpace path={[]} />))).toContain("영상 글");
  });
});

// 쓰지 않은 가져온 이름 방지(시험 파일이 모델 함수를 모두 쓰는지 한눈에)
void (null as unknown as Row);
