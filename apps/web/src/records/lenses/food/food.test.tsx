// 먹은 것 렌즈 시험(D2-4). U38 식사 셈 시험을 옮기고, 새 대표 자리(세 끼 칸 — 빈 끼니는 점선 줄)·줄·고치기를 본다. 자료는 모두 지어낸 것.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Row } from "../../model.ts";
import { installFakeApi } from "../../test-fake-api.ts";
import { listRows, patchChanged } from "../kit/data.ts";
import lens, { FoodEditor, foodEntry, FoodHeadBody, FoodLine, loadFood } from "./lens.tsx";
import { daySlots, dayTotals, defaultMonth, groupByDay, guessSlot, mealSub, monthStats, weekMeals } from "./model.ts";

afterEach(() => vi.unstubAllGlobals());

let n = 0;
const M = (date: string, slot: string, o: Record<string, unknown> = {}): Row => ({ id: String(++n), values: { date, slot, food: "김치찌개", ...o }, problems: [], sourceLineId: null, createdAt: null, updatedAt: null });
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("먹은 것 셈(U38 에서 옮김)", () => {
  const rows = [M("2026-12-08", "dinner", { kcal: 600, proteinG: 30 }), M("2026-12-08", "breakfast", { food: "토스트", kcal: 300 }), M("2026-12-05", "lunch", { kcal: 700, proteinG: 25, place: "회사" }), M("2026-11-20", "lunch")];
  it("하루로 묶기·하루 합·달 통계·기본 달·끼니 짐작", () => {
    expect(groupByDay(rows, "2026-12").map((d) => d.date)).toEqual(["2026-12-08", "2026-12-05"]);
    expect(dayTotals(rows, "2026-12-08")).toEqual({ kcal: 900, protein: 30 });
    expect(monthStats(rows, "2026-12")).toEqual({ meals: 3, days: 2, avgKcal: 800, avgProtein: 27.5 });
    expect(defaultMonth(rows, "2027-03-01")).toBe("2026-12");
    expect([6, 12, 18, 23].map(guessSlot)).toEqual(["breakfast", "lunch", "dinner", "snack"]);
    expect(mealSub(rows[2]!)).toBe("700kcal · 단백질 25g · 회사");
  });
  it("끼니 칸: 세 끼는 비어도 자리를 지키고 간식은 있을 때만, 주 격자는 [날][아침·점심·저녁]", () => {
    expect(daySlots(rows, "2026-12-08").map((s) => [s.label, s.meals.length])).toEqual([["아침", 1], ["점심", 0], ["저녁", 1]]);
    expect(daySlots([...rows, M("2026-12-08", "snack")], "2026-12-08").map((s) => s.label)).toEqual(["아침", "점심", "저녁", "간식"]);
    const wk = weekMeals(rows, "2026-12-07");
    expect(wk[1]).toEqual([true, false, true]);
    expect(wk[0]).toEqual([false, false, false]);
  });
});

describe("먹은 것 렌즈 — 대표 자리", () => {
  const rows = [M("2026-12-09", "breakfast", { food: "그릭요거트", kcal: 320, proteinG: 18 }), M("2026-12-09", "lunch", { food: "닭가슴살 도시락", kcal: 520 }), M("2026-12-08", "dinner")];
  it("세 끼 칸: 먹은 끼니는 끼니 낱말 + 명조 메뉴, 빈 끼니는 점선 SlotLine 「저녁 — 아직」", () => {
    const h = renderToStaticMarkup(<FoodHeadBody rows={rows} date="2026-12-09" today="2026-12-09" onFill={() => {}} />);
    expect(h.match(/class="food-slot"/g)).toHaveLength(2);
    expect(h.match(/food-slot--empty/g)).toHaveLength(1);
    expect(h.match(/class="d-slot"/g)).toHaveLength(1);
    expect(text(h)).toContain("저녁 아직");
    expect(text(h)).toContain("오늘 · 12월 9일 수");
    expect(text(h)).toContain("840kcal · 단백질 18g");
    expect(h).toContain("t-title food-slot__food");
  });
  it("이번 주 점 격자: 7일 × 세 끼, 오늘 이름 인주, 이번 달 한 줄", () => {
    const h = renderToStaticMarkup(<FoodHeadBody rows={rows} date="2026-12-09" today="2026-12-09" onFill={() => {}} />);
    expect(h.match(/food-week__dot"|food-week__dot /g)).toHaveLength(21);
    expect(h.match(/food-week__dot--on/g)).toHaveLength(3);
    expect(h.match(/food-week__day--today/g)).toHaveLength(1);
    expect(text(h)).toContain("12월에 2일 적음");
  });
  it("지난날은 빈 끼니 글이 「안 적음」", () => {
    expect(text(renderToStaticMarkup(<FoodHeadBody rows={rows} date="2026-12-08" today="2026-12-09" onFill={() => {}} />))).toContain("아침 안 적음");
  });
});

describe("먹은 것 렌즈 — 줄·고치기", () => {
  it("LensDef·줄: label 끼니 + 음식 + caption", () => {
    expect([lens.id, lens.label, lens.grain]).toEqual(["food", "먹은 것", "--grain-food"]);
    const h = renderToStaticMarkup(<FoodLine entry={foodEntry(M("2026-12-08", "lunch", { food: "비빔밥", kcal: 650, place: "회사" }))} />);
    expect(h).toContain('t-label lens-line__kicker">점심');
    expect(text(h)).toContain("점심 비빔밥 650kcal · 회사");
  });
  it("펼친 칸: 끼니 낱말 고르기 + 메뉴·칼로리·단백질·곳·메모 + 지우기 · 날짜 옮기기", () => {
    const e = renderToStaticMarkup(<FoodEditor entry={foodEntry(M("2026-12-08", "lunch"))} onDone={() => {}} />);
    expect(e).toContain('aria-pressed="true">점심');
    for (const w of ["메뉴", "칼로리 · kcal", "단백질 · g", "곳", "메모", "지우기", "날짜 옮기기"]) expect([w, text(e).includes(w)]).toEqual([w, true]);
  });
  it("읽기 → 흐름 줄, 고치면 바뀐 칸만 PATCH", async () => {
    const api = installFakeApi();
    api.records.set("meal", [{ id: 1, sourceLineId: null, extId: null, createdAt: "", updatedAt: "", date: "2026-12-08", slot: "lunch", food: "비빔밥", kcal: null } as never]);
    const [e] = await loadFood({ from: "2026-12-01", to: "2026-12-09" });
    expect(e).toMatchObject({ id: "food:1", lens: "food", date: "2026-12-08", title: "점심 비빔밥" });
    const [row] = await listRows("meal");
    await patchChanged("meal", row!, { slot: "lunch", food: "비빔밥", kcal: 650 });
    expect(api.calls.filter((c) => c.method !== "GET")).toEqual([{ method: "PATCH", path: "/api/records/meal/1", body: { fields: { kcal: 650 } } }]);
  });
});
