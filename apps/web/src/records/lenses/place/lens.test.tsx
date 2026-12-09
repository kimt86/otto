// 다닌 곳 렌즈(D2-5): 구간과 겹치는 여행 · 여행 묶음 · 줄 조판.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { RecordData } from "../../records-api.ts";
import place, { daysUntil, placeEntries, tripGroups } from "./lens.tsx";

const T = (id: number, title: string, startDate: string, endDate: string | null, o: Record<string, unknown> = {}): RecordData => ({ id, sourceLineId: null, extId: null, createdAt: "", updatedAt: "", title, startDate, endDate, ...o }) as RecordData;
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

describe("다닌 곳 렌즈", () => {
  const rows = [T(1, "강릉 겨울 바다", "2026-10-08", "2026-10-10", { place: "강릉" }), T(2, "부산 당일치기", "2026-12-04", null, { place: "부산" }), T(3, "제주 연말 여행", "2026-12-31", "2027-01-03"), T(4, "가족 나들이", "2026-11-28", "2026-12-01")];
  it("구간과 겹치는 여행만, 구간 앞에서 떠났으면 구간 첫날 줄", () => {
    expect(placeEntries(rows, { from: "2026-11-30", to: "2026-12-09" }).map((e) => [e.title, e.date])).toEqual([
      ["부산 당일치기", "2026-12-04"],
      ["가족 나들이", "2026-11-30"],
    ]);
  });
  it("묶음: 다가오는 것(가까운 것 먼저) · 지금 · 지난 것은 해마다", () => {
    const g = tripGroups(rows, "2026-12-09");
    expect(g.upcoming.map((r) => r.title)).toEqual(["제주 연말 여행"]);
    expect(g.now).toEqual([]);
    expect(g.years.map(([y, l]) => [y, l.map((r) => r.title)])).toEqual([["2026", ["부산 당일치기", "가족 나들이", "강릉 겨울 바다"]]]);
    expect(daysUntil("2026-12-31", "2026-12-09")).toBe(22);
  });
  it("줄: 여행 이름 + 곳 + 날짜 범위", () => {
    const [e] = placeEntries([rows[0]!], { from: "2026-10-01", to: "2026-10-31" });
    const Line = place.Line;
    expect(text(renderToStaticMarkup(<Line entry={e!} />))).toBe("강릉 겨울 바다 2026.10.8 – 10.10 · 2박 3일");
    const [b] = placeEntries([rows[1]!], { from: "2026-12-01", to: "2026-12-09" });
    expect(text(renderToStaticMarkup(<Line entry={b!} />))).toBe("부산 당일치기 2026.12.4 · 당일");
  });
  it("약속: id place · 낱말 「다닌 곳」", () => {
    expect(place).toMatchObject({ id: "place", label: "다닌 곳", grain: "--grain-place" });
  });
});
