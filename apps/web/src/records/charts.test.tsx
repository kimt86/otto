// G1-4 시험: 운동 추이 그래프(workout/chart.tsx)와 직접 만드는 앱 보기(custom/views.ts·chart.tsx — 막대·선·도넛).
// 모모 시험 중 옮긴 것: lib custom/custom.test 「기간 열쇠」·「기간마다 — 빈 기간도 자리를 지킨다」·「나누기」, custom-app.test 「차트(막대·목표선)·선 차트」.
// apps/web 시험에는 DOM 이 없어 정적 그림(renderToStaticMarkup)으로 본다(NOTES 함정). 자료는 가짜 이름.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BarChart, CustomViews, donutArcs, topOf, unitOf, viewTitle } from "./custom/chart.tsx";
import { bucketLabel, bucketOf, chartViewsOf, lastBuckets, measure, pctText, series, sharesOf, splitRows } from "./custom/views.ts";
import type { CustomColDef, CustomSpecInfo } from "./extra-api.ts";
import type { Row, Values } from "./model.ts";
import { bodyTrends, niceTicks, paceText, runTrends, TOO_FEW, trendOf, WorkoutTrends } from "./workout/chart.tsx";

let n = 0;
const row = (values: Values, id = ++n): Row => ({ id: String(id), values, problems: [], sourceLineId: null, createdAt: null, updatedAt: null });
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");
/** 숨긴 표(화면 읽기용)의 [날짜, 값] 줄 — 그린 점과 같은 차례 */
const tableRows = (h: string) => [...h.matchAll(/<tr><th scope="row">([^<]+)<\/th><td>([^<]*)(?:<!-- -->)?([^<]*)<\/td><\/tr>/g)].map((m) => [m[1], text(`${m[2]}${m[3]}`).trim()]);
const count = (h: string, s: string) => h.split(s).length - 1;

describe("운동 추이 — 셈", () => {
  it("눈금: 1·2·2.5·5·10 걸음, cover 면 맨 위가 끝값을 덮는다(모모 niceTicks)", () => {
    expect(niceTicks(0, 10, 4)).toEqual([0, 2.5, 5, 7.5, 10]);
    expect(niceTicks(0, 11, 3, true)).toEqual([0, 5, 10, 15]);
    expect(niceTicks(70.2, 72.9, 3)).toEqual([71, 72]);
    expect(niceTicks(3, 3)).toEqual([3]);
  });
  it("줄 → 날짜순 점, 날짜·값 없는 줄은 뺀다, 같은 날은 만든 순서", () => {
    const rows = [row({ date: "2026-12-07", v: 3 }, 5), row({ date: "2026-12-01", v: 1 }, 9), row({ date: "", v: 9 }, 10), row({ date: "2026-12-07", v: 2 }, 4), row({ date: "2026-12-03", v: null }, 6)];
    expect(trendOf(rows, (r) => (typeof r.values.v === "number" ? r.values.v : null))).toEqual([
      { x: "2026-12-01", y: 1 },
      { x: "2026-12-07", y: 2 },
      { x: "2026-12-07", y: 3 },
    ]);
  });
  it("러닝: 거리 km·페이스(1km 당 초), 거리·시간이 없으면 페이스 점 없음", () => {
    const rows = [row({ date: "2026-12-05", kind: "run", distanceM: 10000, durationS: 3000 }), row({ date: "2026-12-01", kind: "run", distanceM: 5000, durationS: 1800 }), row({ date: "2026-12-07", kind: "run", distanceM: 3000, durationS: null })];
    const [dist, pace] = runTrends(rows);
    expect(dist!.points).toEqual([
      { x: "2026-12-01", y: 5 },
      { x: "2026-12-05", y: 10 },
      { x: "2026-12-07", y: 3 },
    ]);
    expect(pace!.points).toEqual([
      { x: "2026-12-01", y: 360 },
      { x: "2026-12-05", y: 300 },
    ]);
    expect(paceText(365)).toBe(`6'05"`);
  });
  it("몸: 체중은 늘, 골격근·체지방률은 값이 있을 때만", () => {
    const rows = [row({ date: "2026-12-08", kind: "body", weightKg: 71.2 }), row({ date: "2026-12-01", kind: "body", weightKg: 72, fatPct: 18 })];
    expect(bodyTrends(rows).map((s) => [s.key, s.points.length])).toEqual([
      ["weight", 2],
      ["fatpct", 1],
    ]);
  });
});

describe("운동 추이 — 그림", () => {
  it("러닝 줄 여러 개를 주면 날짜순 거리·페이스 점이 그려진다", () => {
    const rows = [row({ date: "2026-12-07", kind: "run", distanceM: 5000, durationS: 1800 }), row({ date: "2026-12-01", kind: "run", distanceM: 10000, durationS: 3000 }), row({ date: "2026-12-04", kind: "run", distanceM: 7500, durationS: 2700 })];
    const h = renderToStaticMarkup(<WorkoutTrends rows={rows} kind="run" />);
    expect(count(h, "<svg")).toBe(2);
    expect(count(h, "<polyline")).toBe(2);
    expect(count(h, "<circle")).toBe(6);
    expect(h).toContain('aria-label="거리 추이"');
    expect(h).toContain('aria-label="페이스 추이"');
    // 숨긴 표 = 날짜순 점: 거리 셋 다음 페이스 셋
    expect(tableRows(h)).toEqual([
      ["2026-12-01", "10km"],
      ["2026-12-04", "7.5km"],
      ["2026-12-07", "5km"],
      ["2026-12-01", `5'00"/km`],
      ["2026-12-04", `6'00"/km`],
      ["2026-12-07", `6'00"/km`],
    ]);
    // 페이스는 빠를수록 위: 5'00"(첫 점)이 6'00"보다 y 가 작다
    const pacePts = /class="nlw-chart__line" fill="none" points="([^"]+)"/g;
    const lines = [...h.matchAll(pacePts)].map((m) => m[1]!.split(" ").map((p) => Number(p.split(",")[1])));
    expect(lines[1]![0]!).toBeLessThan(lines[1]![1]!);
    // 거리는 큰 값이 위: 10km(첫 점) y 가 5km(끝 점) 보다 작다
    expect(lines[0]![0]!).toBeLessThan(lines[0]![2]!);
    expect(text(h)).toContain(`최근 26.12.7 6'00" /km`);
  });
  it("몸 줄을 주면 체중 추이가 그려진다", () => {
    const rows = [row({ date: "2026-12-08", kind: "body", weightKg: 71.2, muscleKg: 33, fatPct: 18 }), row({ date: "2026-11-20", kind: "body", weightKg: 72.4, muscleKg: 32.6, fatPct: 19.1 }), row({ date: "2026-12-01", kind: "body", weightKg: 72 })];
    const h = renderToStaticMarkup(<WorkoutTrends rows={rows} kind="body" />);
    expect(h).toContain('aria-label="체중 추이"');
    expect(h).toMatch(/aria-label="체중 추이, 마지막 26\.12\.8 71\.2kg"/);
    expect(tableRows(h).slice(0, 3)).toEqual([
      ["2026-11-20", "72.4kg"],
      ["2026-12-01", "72kg"],
      ["2026-12-08", "71.2kg"],
    ]);
    // 골격근·체지방률은 점이 둘이라 그려지고, 세 그래프 모두 선
    expect(count(h, "<polyline")).toBe(3);
  });
  it("줄이 1개 이하이면 그래프 대신 빈 안내(0개면 아무것도 없음), 계열 하나만 모자라면 그 칸만 안내", () => {
    const one = renderToStaticMarkup(<WorkoutTrends rows={[row({ date: "2026-12-08", kind: "run", distanceM: 5000, durationS: 1800 })]} kind="run" />);
    expect(one).not.toContain("<svg");
    expect(text(one)).toContain(TOO_FEW);
    expect(renderToStaticMarkup(<WorkoutTrends rows={[]} kind="body" />)).toBe("");
    const h = renderToStaticMarkup(<WorkoutTrends rows={[row({ date: "2026-12-08", kind: "body", weightKg: 71 }), row({ date: "2026-12-01", kind: "body", weightKg: 72, fatPct: 18 })]} kind="body" />);
    expect(count(h, "<svg")).toBe(1);
    expect(h).toContain("nlw-chart--empty");
  });
});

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
  it("도넛 조각 자리는 12시부터 이어 붙고, 위 끝은 큰 값·목표의 1.15배", () => {
    expect(donutArcs([0.6, 0.4], 100)).toEqual([
      { len: 60, start: 0 },
      { len: 40, start: 60 },
    ]);
    expect(topOf([100, 200], 2000)).toBeCloseTo(2300);
    expect(topOf([])).toBeCloseTo(1.15);
  });
  it("단위·제목 — 줄 수는 개, 시간 칸은 분, 제목이 없으면 모양에서", () => {
    const s = spec();
    expect(unitOf(s, { op: "count" })).toEqual({ unit: "개", scale: 1 });
    expect(unitOf(s, { col: "ml", op: "sum" })).toEqual({ unit: "ml", scale: 1 });
    expect(unitOf(s, { col: "took", op: "sum" })).toEqual({ unit: "분", scale: 1 / 60 });
    expect(viewTitle(s, { kind: "donut", by: "drink", value: { op: "count" } })).toBe("마신 것별 줄 수");
    expect(viewTitle(s, { kind: "bar", per: "week", value: { col: "ml", op: "sum" } })).toBe("주마다 양");
  });
});

describe("만든 앱 보기 — 그림", () => {
  it("도넛 보기 하나와 줄 5개를 주면 값별 몫이 그려진다", () => {
    const h = renderToStaticMarkup(<CustomViews spec={spec([{ type: "chart", chart: "donut", by: "drink" }])} rows={five()} today={today} />);
    expect(count(h, "nlcu-donut__seg")).toBe(2);
    expect(h).toContain('stroke-dasharray="165.88 276.46"'); // 둘레 2π·44 의 60%
    expect(h).toContain('stroke-dashoffset="-165.88"'); // 둘째 조각은 첫째 끝에서
    const t = text(h);
    expect(t).toContain("마신 것별 줄 수 전체 5줄");
    expect(t).toContain("물 3개 60%");
    expect(t).toContain("커피 2개 40%");
    expect(h).toContain('aria-label="마신 것별 줄 수: 물 3개 60%, 커피 2개 40%"');
  });
  it("views 가 없으면 아무것도 그리지 않는다(지금 화면 그대로), 그릴 수 없는 보기만 있어도 같다", () => {
    expect(renderToStaticMarkup(<CustomViews spec={spec()} rows={five()} today={today} />)).toBe("");
    expect(renderToStaticMarkup(<CustomViews spec={spec([{ type: "list", tab: 0 }, { type: "bar" }])} rows={five()} today={today} />)).toBe("");
  });
  it("막대(목표선)·나눈 선(범례) — 모모 custom-app.test 「차트」", () => {
    const h = renderToStaticMarkup(
      <CustomViews
        spec={spec([
          { type: "chart", per: "day", value: { col: "ml", op: "sum" }, goal: 500 },
          { type: "chart", chart: "line", per: "week", value: { op: "count" }, by: "drink" },
        ])}
        rows={five()}
        today={today}
      />,
    );
    expect(h).toContain("nlcu-chart__goal");
    expect(text(h)).toContain("날마다 양 14일, 목표 500ml 넘긴 때 2번");
    expect(count(h, "nlcu-chart__bar")).toBe(14);
    expect(h).toContain('aria-label="11.25(수) 0ml');
    expect(count(h, "<polyline")).toBe(2);
    expect(text(h)).toContain("주마다 개수 12주");
    expect(h).toContain("nlcu-legend__sw nlcu-c1");
  });
  it("도넛에 그릴 값이 없으면 안내 글", () => {
    expect(text(renderToStaticMarkup(<CustomViews spec={spec([{ type: "donut", by: "drink" }])} rows={[]} today={today} />))).toContain("아직 그릴 값이 없어요");
  });
  it("막대 값이 0 이면 숫자 글을 안 적는다", () => {
    const h = renderToStaticMarkup(<BarChart bars={[{ label: "a", value: 0 }, { label: "b", value: 3 }]} unit="개" />);
    expect(count(h, "nlcu-chart__num")).toBe(1);
  });
});
