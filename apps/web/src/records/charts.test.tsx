// G1-4 시험: 직접 만드는 앱 보기(custom/views.ts·chart.tsx — 막대·선·도넛). 운동 추이 그래프 시험은 D2-4 에서 몸 렌즈 시험(lenses/body/body.test.tsx)으로 바뀌었다.
// 모모 시험 중 옮긴 것: lib custom/custom.test 「기간 열쇠」·「기간마다 — 빈 기간도 자리를 지킨다」·「나누기」, custom-app.test 「차트(막대·목표선)·선 차트」.
// apps/web 시험에는 DOM 이 없어 정적 그림(renderToStaticMarkup)으로 본다(NOTES 함정). 자료는 가짜 이름.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { bucketLabel, bucketOf, chartViewsOf, lastBuckets, measure, pctText, series, sharesOf, splitRows } from "./custom/views.ts";
import type { CustomColDef, CustomSpecInfo } from "./extra-api.ts";
import type { Row, Values } from "./model.ts";

let n = 0;
const row = (values: Values, id = ++n): Row => ({ id: String(id), values, problems: [], sourceLineId: null, createdAt: null, updatedAt: null });
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");
/** 숨긴 표(화면 읽기용)의 [날짜, 값] 줄 — 그린 점과 같은 차례 */
const tableRows = (h: string) => [...h.matchAll(/<tr><th scope="row">([^<]+)<\/th><td>([^<]*)(?:<!-- -->)?([^<]*)<\/td><\/tr>/g)].map((m) => [m[1], text(`${m[2]}${m[3]}`).trim()]);
const count = (h: string, s: string) => h.split(s).length - 1;


// ── 직접 만드는 앱 보기 ──

const COLS: CustomColDef[] = [
  { key: "day", header: "날짜", kind: "date" },
  { key: "drink", header: "마신 것", kind: "select", options: ["물", "커피", "차"] },
  { key: "ml", header: "양", kind: "number", unit: "ml" },
  { key: "hot", header: "따뜻함", kind: "check" },
  { key: "tags", header: "태그", kind: "list" },
  { key: "took", header: "걸린 시간", kind: "duration" },
];
const spec = (views?: unknown, date = "day"): CustomSpecInfo => ({ format: 1, cols: COLS, ...(date ? { date } : {}), ...(views === undefined ? {} : { views }) });
const today = "2026-12-08";
const five = () => [
  row({ day: "2026-12-08", drink: "물", ml: 300, hot: false, tags: ["아침"] }),
  row({ day: "2026-12-08", drink: "커피", ml: 250, hot: true, tags: ["아침", "회사"] }),
  row({ day: "2026-12-07", drink: "물", ml: 500, hot: false, tags: [] }),
  row({ day: "2026-12-01", drink: "물", ml: 200, hot: false, tags: null }),
  row({ day: "2026-11-20", drink: "커피", ml: 150, hot: true, tags: ["회사"] }),
];

describe("만든 앱 보기 — 정의서 views 읽기", () => {
  it("그릴 수 있는 보기만 고른다: 막대(기본)·선·도넛(type donut 도 같은 뜻), 모르는 종류·없는 칸·탭 1 은 뺀다", () => {
    const got = chartViewsOf(
      spec([
        { type: "list", tab: 0 },
        { type: "chart", tab: 0, per: "day", value: { col: "ml", op: "sum" }, goal: 2000 },
        { type: "chart", chart: "line", per: "week", value: { op: "count" }, by: "drink" },
        { type: "chart", chart: "donut", by: "drink" },
        { type: "donut", by: "hot", value: { col: "ml", op: "sum" }, title: "따뜻한 것" },
        { type: "chart", per: "day", value: { col: "nope", op: "sum" } },
        { type: "chart", per: "year", value: { op: "count" } },
        { type: "chart", chart: "pie3d", per: "day", value: { op: "count" } },
        { type: "chart", per: "day", value: { col: "drink", op: "sum" } },
        { type: "chart", tab: 1, per: "day", value: { op: "count" } },
        { type: "donut", by: "ml" },
        { type: "bar" },
        "글",
      ]),
    );
    expect(got).toEqual([
      { kind: "bar", per: "day", value: { col: "ml", op: "sum" }, goal: 2000 },
      { kind: "line", per: "week", value: { op: "count" }, by: "drink" },
      { kind: "donut", by: "drink", value: { op: "count" } },
      { kind: "donut", by: "hot", value: { col: "ml", op: "sum" }, title: "따뜻한 것" },
    ]);
  });
  it("views 가 없거나 배열이 아니면 빈 목록, 날짜 칸이 없으면 막대·선은 빼고 도넛만", () => {
    expect(chartViewsOf(spec())).toEqual([]);
    expect(chartViewsOf(spec({ type: "chart" }))).toEqual([]);
    const v = [
      { type: "chart", per: "day", value: { op: "count" } },
      { type: "donut", by: "drink" },
    ];
    expect(chartViewsOf(spec(v, "")).map((x) => x.kind)).toEqual(["donut"]);
  });
  it("보기는 6개까지(모모 LIMITS.views)", () => {
    expect(chartViewsOf(spec(Array.from({ length: 9 }, () => ({ type: "donut", by: "drink" }))))).toHaveLength(6);
  });
});

describe("만든 앱 보기 — 셈(모모 aggregate 시험 옮김)", () => {
  it("기간 열쇠 — 주는 월요일, 달은 YYYY-MM, 해를 넘긴다", () => {
    expect(bucketOf("2026-10-29", "week")).toBe("2026-10-26");
    expect(bucketOf("2026-11-01", "week")).toBe("2026-10-26");
    expect(bucketOf("2026-10-29", "month")).toBe("2026-10");
    expect(lastBuckets("2026-02-10", "month", 3)).toEqual(["2025-12", "2026-01", "2026-02"]);
    expect(lastBuckets("2026-10-29", "day", 2)).toEqual(["2026-10-28", "2026-10-29"]);
    expect(bucketLabel("2026-12-08", "day")).toBe("12.8(화)");
    expect(bucketLabel("2026-12-07", "week")).toBe("12.7~");
    expect(bucketLabel("2026-12", "month")).toBe("12월");
  });
  it("sum·avg·count·where·last, 기간마다 — 빈 기간도 자리를 지킨다", () => {
    const rows = five();
    expect(measure(rows, { col: "ml", op: "sum" })).toBe(1400);
    expect(measure(rows, { col: "ml", op: "avg" })).toBe(280);
    expect(measure(rows, { op: "count", where: { col: "drink", is: "커피" } })).toBe(2);
    expect(measure(rows, { col: "ml", op: "last" }, "day")).toBe(250);
    expect(measure([], { col: "ml", op: "max" })).toBeNull();
    expect(series(rows, { col: "ml", op: "sum" }, "day", "day", ["2026-12-06", "2026-12-07", "2026-12-08"])).toEqual([
      { key: "2026-12-06", value: 0 },
      { key: "2026-12-07", value: 500 },
      { key: "2026-12-08", value: 550 },
    ]);
  });
  it("나누기 — 고를 값 순서, 줄 없는 값은 뺀다, 체크는 예·아니요, 여러 값은 값마다, 빈 값은 맨 뒤", () => {
    const rows = five();
    expect(splitRows(rows, COLS[1]!).map((g) => [g.label, g.rows.length])).toEqual([
      ["물", 3],
      ["커피", 2],
    ]);
    expect(splitRows(rows, COLS[3]!).map((g) => [g.label, g.rows.length])).toEqual([
      ["예", 2],
      ["아니요", 3],
    ]);
    expect(splitRows(rows, COLS[4]!).map((g) => [g.label, g.rows.length])).toEqual([
      ["아침", 2],
      ["회사", 2],
      ["(비어 있음)", 2],
    ]);
    expect(splitRows([...rows, row({ drink: "주스" }), row({ drink: "" })], COLS[1]!).map((g) => g.label)).toEqual(["물", "커피", "주스", "(비어 있음)"]);
  });
  it("몫 — 값마다 모은 것과 전체 대비, 0 은 뺀다", () => {
    expect(sharesOf(five(), COLS[1]!, { op: "count" })).toEqual([
      { label: "물", value: 3, share: 0.6 },
      { label: "커피", value: 2, share: 0.4 },
    ]);
    expect(sharesOf(five(), COLS[1]!, { col: "ml", op: "sum" }).map((s) => pctText(s.share))).toEqual(["71%", "29%"]);
    expect(sharesOf([row({ drink: "물", ml: 0 })], COLS[1]!, { col: "ml", op: "sum" })).toEqual([]);
  });
});
