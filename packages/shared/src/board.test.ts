// 대시보드 셈(O-81). 자료는 모두 지어낸 것
import { describe, expect, it } from "vitest";
import { bucketEnd, bucketOf, buckets, byKey, cleanState, commonBuckets, fold, keyOrder, niceStep, prevRange, shiftBucket, splitPair, thresholdOf, type Series, type SeriesRow } from "./board.ts";

const s = (rows: SeriesRow[], op: Series["op"] = "sum"): Series => ({ op, unit: "", app: "가짜", rows, last: rows.at(-1)?.[0] ?? null });

describe("기간", () => {
  it("주는 월요일, 달·해는 첫날. 해를 넘어 옮긴다", () => {
    expect(bucketOf("2030-03-03", "week")).toBe("2030-02-25"); // 일요일
    expect(bucketOf("2030-03-04", "week")).toBe("2030-03-04");
    expect(shiftBucket("2030-01-01", "month", -1)).toBe("2029-12-01");
    expect(shiftBucket("2030-01-01", "month", 13)).toBe("2031-02-01");
    expect(bucketEnd("2028-02-01", "month")).toBe("2028-02-29");
    expect(buckets("2030-03-05", "month", 3)).toEqual(["2030-01-01", "2030-02-01", "2030-03-01"]);
  });
  it("지금 기간은 앞 기간의 같은 날수와, 지난 기간은 앞 기간 전체와 견준다", () => {
    expect(prevRange("2030-03-01", "month", "2030-03-10")).toEqual({ from: "2030-02-01", to: "2030-02-10" });
    expect(prevRange("2030-03-01", "month", "2030-03-30")).toEqual({ from: "2030-02-01", to: "2030-02-28" });
    expect(prevRange("2030-02-01", "month", "2030-03-10")).toEqual({ from: "2030-01-01", to: "2030-01-31" });
  });
});

describe("셈", () => {
  it("평균은 줄 수로 무게를 준다. 줄이 없으면 합 0 · 평균 null", () => {
    expect(fold([["2030-01-01", "", 10, 1], ["2030-01-02", "", 20, 3]], "avg")).toBe(17.5);
    expect(fold([], "sum")).toBe(0);
    expect(fold([], "avg")).toBeNull();
    expect(fold([["2030-01-01", "", 10, 1], ["2030-01-02", "", 20, 3]], "max")).toBe(20);
  });
  it("갈래 순서와 순위", () => {
    const rows: SeriesRow[] = [["2030-01-01", "가", 1, 1], ["2030-01-02", "나", 5, 1], ["2030-01-03", "가", 2, 1]];
    expect(keyOrder(rows)).toEqual(["나", "가"]);
    expect(byKey(rows, "sum")).toEqual([{ key: "나", value: 5 }, { key: "가", value: 3 }]);
  });
  it("둘을 견줄 때 한쪽을 적지 않은 기간은 빼고, 그 안의 빈 기간은 0 으로 센다", () => {
    const run = s([["2030-01-07", "", 12, 1], ["2030-01-21", "", 4, 1], ["2030-01-28", "", 15, 1]]);
    const late = s([["2030-01-08", "", 1, 1], ["2030-01-22", "", 3, 3], ["2030-02-05", "", 2, 2]], "count");
    const bs = buckets("2030-02-05", "week", 8);
    expect(commonBuckets(bs, "week", run, late)).toEqual(["2030-01-07", "2030-01-14", "2030-01-21", "2030-01-28"]);
    expect(splitPair(bs, "week", run, late, 10)).toEqual({ over: { n: 2, avg: 0.5 }, under: { n: 2, avg: 1.5 } });
    expect(commonBuckets(bs, "week", run, s([]))).toEqual([]);
  });
  it("기준과 걸음", () => {
    expect([niceStep(3.1), niceStep(70), niceStep(0)]).toEqual([2, 50, 1]);
    expect(thresholdOf({}, [4, 12, 24])).toEqual({ at: 12, step: 2 });
    expect(thresholdOf({ at: 10, step: 5 }, [4])).toEqual({ at: 10, step: 5 });
  });
  it("고른 것 다듬기", () => {
    expect(cleanState({ span: 8, off: ["가", 3], at: { "0": 5, x: 1, "1": "a" }, checks: ["우산"], evil: 1 })).toEqual({ span: 8, off: ["가"], at: { "0": 5 }, checks: ["우산"] });
    expect(cleanState("x")).toEqual({});
  });
});
