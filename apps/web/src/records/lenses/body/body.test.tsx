// 몸 렌즈 시험(D2-4). U38 운동 셈 시험(세트·페이스·이번 주)을 옮기고, 새 대표 자리(3/4 · 점 줄 · 가는 선 · 웨이트 표)·줄·고치기를 본다.
// DOM 이 없어 몸은 정적 그림으로, 쓰기는 가짜 API 로 본다. 자료는 모두 지어낸 것.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Goal } from "../../../plan/plan-api.ts";
import type { Row } from "../../model.ts";
import { installFakeApi } from "../../test-fake-api.ts";
import { listRows } from "../kit/data.ts";
import lens, { BodyEditor, bodyEntry, BodyHeadBody, BodyLine, bodySub, saveWeightEdit, SetsTable, weekGoalOf } from "./lens.tsx";
import {
  addSet,
  blankSet,
  bodyLine,
  bodyTitle,
  draftsOf,
  dropSet,
  fmtDur,
  fmtPace,
  latestLifts,
  paceOf,
  parseDurationText,
  patchSet,
  primePace,
  runSeries,
  setsPayload,
  setsSummary,
  weekCount,
  weekDots,
  weekIndex,
  weekRange,
  weightErrors,
  weightSeries,
} from "./model.ts";

afterEach(() => vi.unstubAllGlobals());

let n = 0;
const W = (date: string, kind: string, o: Record<string, unknown> = {}): Row => ({ id: String(++n), values: { date, kind, title: null, ...o }, problems: [], sourceLineId: null, createdAt: null, updatedAt: null });
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
const writes = (api: ReturnType<typeof installFakeApi>) => api.calls.filter((c) => c.method !== "GET");

describe("몸 셈(U38 에서 옮김)", () => {
  it("세트 더하기는 앞 세트를 이어 받고, 고치기·빼기, 빈 종목은 보내지 않는다", () => {
    let s = [patchSet([blankSet()], 0, { exercise: "벤치프레스", weightKg: 60, reps: 10 })[0]!];
    s = addSet(s);
    expect(s[1]).toEqual({ exercise: "벤치프레스", weightKg: 60, reps: 10, note: "" });
    expect(dropSet(s, 0)).toHaveLength(1);
    expect(setsPayload([blankSet(""), { ...blankSet(" 스쿼트 "), reps: 5 }])).toEqual([{ exercise: "스쿼트", weightKg: null, reps: 5, note: "" }]);
    expect(weightErrors("2026-12-08", [{ ...blankSet(), weightKg: 5 }, blankSet("스쿼트")])).toEqual(["무게·횟수만 적은 세트에 종목을 적어 주세요"]);
    expect(setsSummary([{ exercise: "스쿼트", weightKg: 80, reps: 5, note: "" }])).toEqual(["스쿼트 1세트 80kg×5"]);
  });
  it("시간 글·페이스", () => {
    expect(parseDurationText("1:02:05")).toEqual([3725, null]);
    expect(parseDurationText("45")).toEqual([2700, null]);
    expect(parseDurationText("5:75")[1]).toContain("시간은");
    expect(fmtDur(1930)).toBe("32:10");
    expect(paceOf(5, 1800)).toBe(360);
    expect(fmtPace(365)).toBe(`6'05"/km`);
    expect(primePace(386)).toBe("6′26″/km");
  });
  it("줄 글: 「달리기 5.0km · 32:10 · 6′26″/km」, 몸 재기, 웨이트", () => {
    expect(bodyTitle(W("2026-12-08", "run", { distanceM: 5000, durationS: 1930 }))).toBe("달리기 5.0km · 32:10 · 6′26″/km");
    expect(bodyTitle(W("2026-12-08", "body", { weightKg: 71.2, fatPct: 18 }))).toBe("체중 71.2kg · 체지방률 18%");
    expect(bodyLine(W("2026-12-08", "body", { weightKg: 71.2, muscleKg: 33 }))).toBe("체중 71.2kg, 골격근 33kg");
    expect(bodyTitle(W("2026-12-08", "weight", { title: "상체" }))).toBe("웨이트 · 상체");
  });
  it("이번 주: 월~일, 몸 재기는 세지 않는다, 오늘 칸", () => {
    const rows = [W("2026-12-07", "run"), W("2026-12-08", "weight"), W("2026-12-08", "body"), W("2026-12-10", "body"), W("2026-11-30", "weight")];
    expect(weekRange("2026-12-08")).toEqual({ from: "2026-12-07", to: "2026-12-13" });
    expect(weekCount(rows, "2026-12-08")).toBe(2);
    expect(weekDots(rows, "2026-12-09")).toEqual([true, true, false, false, false, false, false]);
    expect(weekIndex("2026-12-09")).toBe(2);
    expect(weekIndex("2026-12-13")).toBe(6);
  });
  it("추이: 최근 달린 거리·체중은 옛것 → 새것, 종목별 최근 무게와 앞 번 대비", () => {
    const rows = [W("2026-12-05", "run", { distanceM: 6000 }), W("2026-12-01", "run", { distanceM: 5000 }), W("2026-12-03", "body", { weightKg: 72 }), W("2026-11-20", "body", { weightKg: 73 })];
    expect(runSeries(rows).map((r) => r.km)).toEqual([5, 6]);
    expect(weightSeries(rows).map((r) => r.kg)).toEqual([73, 72]);
    const lifts = latestLifts([
      { date: "2026-12-01", sets: [{ exercise: "스쿼트", weightKg: 80, reps: 5, note: "" }] },
      { date: "2026-12-08", sets: [{ exercise: "스쿼트", weightKg: 85, reps: 5, note: "" }, { exercise: "스쿼트", weightKg: 90, reps: 3, note: "" }, { exercise: "런지", weightKg: 12, reps: 12, note: "" }] },
    ]);
    expect(lifts).toEqual([
      { exercise: "스쿼트", date: "2026-12-08", weightKg: 90, reps: 3, delta: 10 },
      { exercise: "런지", date: "2026-12-08", weightKg: 12, reps: 12, delta: null },
    ]);
  });
});

const goal = (current: number, target: number): Goal =>
  ({ id: "g1", level: "week", text: "러닝 3번", status: "active", measure: { source: "workout", agg: "count", period: "week", target }, progress: { kind: "count", current, target, direction: "atLeast", achieved: current >= target, over: false, text: "" } }) as unknown as Goal;

describe("몸 렌즈 — 대표 자리", () => {
  const rows = [
    W("2026-12-07", "weight", { title: "상체" }),
    W("2026-12-08", "run", { distanceM: 6200, durationS: 2000, source: "health" }),
    W("2026-12-05", "run", { distanceM: 5000, durationS: 1800 }),
    W("2026-12-03", "body", { weightKg: 72.4 }),
    W("2026-11-26", "body", { weightKg: 73.1 }),
  ];
  const lifts = [{ exercise: "벤치 프레스", date: "2026-12-07", weightKg: 60, reps: 8, delta: 2.5 }];
  const h = renderToStaticMarkup(<BodyHeadBody rows={rows} today="2026-12-09" goal={goal(1, 3)} lifts={lifts} />);
  it("주 목표에 묶이면 큰 숫자 「1/3」 + 목표 문장, 요일 7칸 점 줄(오늘 수요일 인주)", () => {
    expect(h).toContain("t-numeral-xl");
    expect(text(h)).toContain("1 / 3");
    expect(text(h)).toContain("러닝 3번");
    expect(h.match(/d-dots__cell"|d-dots__cell /g)?.length ?? 0).toBeGreaterThan(0);
    expect(h.match(/d-dots__dot--on/g)).toHaveLength(2);
    expect(h.match(/d-dots__cell--today/g)).toHaveLength(1);
    expect(text(h)).toContain("이번 주 · 12.7 – 12.13");
  });
  it("목표가 러닝만 세면 러닝 날만 채운 점, 다른 운동 날(월 웨이트)은 작은 점 + 「움직인 날 2 · 러닝 1번」", () => {
    const run = { ...goal(1, 3), measure: { source: "workout", filter: { kind: "run" }, agg: "count", period: "week", target: 3 } } as unknown as Goal;
    const r = renderToStaticMarkup(<BodyHeadBody rows={rows} today="2026-12-09" goal={run} lifts={null} />);
    expect(r.match(/d-dots__dot--on/g)).toHaveLength(1);
    expect(r.match(/d-dots__dot--soft/g)).toHaveLength(1);
    expect(text(r)).toContain("움직인 날 2 · 러닝 1번");
    expect(r).toContain("이번 주 7일 중 2일 운동, 그중 러닝 1일");
    // 종류를 가리지 않는 목표면 작은 점·caption 없음
    expect(h).not.toContain("d-dots__dot--soft");
    expect(text(h)).not.toContain("움직인 날");
  });
  it("목표가 없으면 이번 주 횟수", () => {
    const g = renderToStaticMarkup(<BodyHeadBody rows={rows} today="2026-12-09" goal={null} lifts={null} />);
    expect(g).toContain('aria-label="이번 주 운동 2번"');
  });
  it("달린 거리·체중 가는 선(결 색, 마지막만 인주) + 웨이트 종목별 표(괘선만)", () => {
    expect(h.match(/d-spark--line/g)).toHaveLength(2);
    expect(h.match(/d-spark__dot/g)).toHaveLength(2);
    expect(text(h)).toContain("달린 거리 6.2 km");
    expect(text(h)).toContain("체중 72.4 kg");
    expect(text(h)).toContain("벤치 프레스 12.7 60 kg ×8 +2.5");
    expect(h).toContain("lens-table");
  });
  it("주 목표 고르기: 운동을 세는 count 목표만, 내려놓은 것은 빼고", () => {
    const o = { levels: { week: { goals: [{ ...goal(1, 3), measure: { source: "diary" } }, { ...goal(1, 3), status: "dropped" }, goal(2, 4)] } } };
    expect(weekGoalOf(o as never)?.progress).toMatchObject({ current: 2, target: 4 });
    expect(weekGoalOf(null)).toBeNull();
  });
});

describe("몸 렌즈 — 줄·고치기", () => {
  it("LensDef", () => {
    expect([lens.id, lens.label, lens.grain]).toEqual(["body", "몸", "--grain-body"]);
    expect(lens.dayValue!([bodyEntry(W("2026-12-08", "run")), bodyEntry(W("2026-12-08", "body"))])).toBe(1);
  });
  it("가져온 것은 caption 「워치에서」, 시각은 시작 시각(가져온 것의 넣은 시각은 쓰지 않음)", () => {
    const r = W("2026-12-08", "run", { distanceM: 5000, durationS: 1930, title: "아침 러닝", source: "health" });
    expect(bodySub(r)).toBe("아침 러닝 · 워치에서");
    expect(text(renderToStaticMarkup(<BodyLine entry={bodyEntry(r)} />))).toContain("달리기 5.0km · 32:10 · 6′26″/km 아침 러닝 · 워치에서");
    expect(bodyEntry({ ...r, createdAt: "2026-12-08T00:00:00.000Z" }).time).toBeUndefined();
    expect(bodyEntry(W("2026-12-08", "weight", { startTime: "19:00" })).time).toBe("19:00");
  });
  it("웨이트 세트 표: 괘선만, 세트마다 종목·kg·회 칸, 빼기", () => {
    const t = renderToStaticMarkup(<SetsTable sets={[blankSet("스쿼트"), blankSet("스쿼트")]} onChange={() => {}} />);
    expect(t.match(/<tr>/g)).toHaveLength(3);
    expect(t).toContain('aria-label="2세트 무게"');
    expect(t).toContain("2세트 빼기");
    expect(renderToStaticMarkup(<SetsTable sets={[{ exercise: "런지", weightKg: 12, reps: 12, note: "" }]} />)).not.toContain("<input");
  });
  it("러닝 펼친 칸: 거리·시간·제목·메모 + 지우기 · 날짜 옮기기", () => {
    const e = text(renderToStaticMarkup(<BodyEditor entry={bodyEntry(W("2026-12-08", "run", { distanceM: 5000, durationS: 1800 }))} onDone={() => {}} />));
    for (const w of ["거리 · km", "시간", "제목", "메모", "지우기", "날짜 옮기기"]) expect([w, e.includes(w)]).toEqual([w, true]);
  });
  it("웨이트 저장: 바뀐 칸만 PATCH, 세트가 그대로면 PUT 안 함, 바뀌면 PUT …/sets 통째로", async () => {
    const api = installFakeApi();
    api.records.set("workout", [{ id: 1, sourceLineId: null, extId: null, createdAt: "", updatedAt: "", date: "2026-12-01", kind: "weight", title: "가슴", note: null, sets: [{ exercise: "벤치프레스", weightKg: 60, reps: 10, note: "" }] } as never]);
    const [row] = await listRows("workout");
    const original = [{ exercise: "벤치프레스", weightKg: 60, reps: 10, note: "" }];
    expect(await saveWeightEdit(row!, { title: "가슴·삼두", note: "", sets: draftsOf(original), original })).toBeNull();
    expect(writes(api)).toEqual([{ method: "PATCH", path: "/api/records/workout/1", body: { fields: { title: "가슴·삼두" } } }]);
    await saveWeightEdit({ ...row!, values: { ...row!.values, title: "가슴·삼두" } }, { title: "가슴·삼두", note: "", sets: addSet(draftsOf(original)), original });
    const put = writes(api).at(-1)!;
    expect([put.method, put.path, (put.body as { sets: unknown[] }).sets.length]).toEqual(["PUT", "/api/workouts/1/sets", 2]);
    expect(await saveWeightEdit(row!, { title: "", note: "", sets: [], original })).toContain("세트를 하나 이상");
  });
});
