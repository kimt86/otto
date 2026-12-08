// G2-2 시험: 직접 만드는 앱의 나머지 보기(통계·잔디·체크리스트·칸반·카드·목록) — custom/views.ts·summary.tsx·bodies.tsx·custom-flow.ts.
// 모모 시험 중 옮긴 것: lib custom/custom.test 「목록 묶음」·「기록 이름(measureText)」·「잔디」, custom-app.test 「통계」·「잔디」·「체크리스트」·「칸반」·「카드」·
// 「예시 정의서의 모든 보기가 그려진다」. apps/web 시험에는 DOM 이 없어 정적 그림(renderToStaticMarkup)으로 보고, 단추 일은 흐름 함수를 가짜 fetch 로 부른다(NOTES 함정).
// 자료는 가짜 이름.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CustomBody, SEARCH_PICK } from "./custom/bodies.tsx";
import { CustomViews } from "./custom/chart.tsx";
import { moveToLane, rowSub, toggleCheck } from "./custom/custom-flow.ts";
import { boardLanes, cardsOrder, checklistOrder, customViewsOf, groupLabel, groupRows, habit, isBodyView, measureText, measureValue, type BodyView } from "./custom/views.ts";
import type { CustomColDef, CustomSpecInfo } from "./extra-api.ts";
import type { Row, Values } from "./model.ts";

let n = 0;
const row = (values: Values, id = ++n): Row => ({ id: String(id), values, problems: [], sourceLineId: null, createdAt: null, updatedAt: null });
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");
const count = (h: string, s: string) => h.split(s).length - 1;
const today = "2026-12-08"; // 화요일 — 이번 주는 12-07(월)부터

// 물 마시기(모모 예시 WATER 꼴)
const WATER_COLS: CustomColDef[] = [
  { key: "day", header: "날짜", kind: "date" },
  { key: "drink", header: "마신 것", kind: "select", options: ["물", "커피", "차"] },
  { key: "ml", header: "양", kind: "number", unit: "ml" },
  { key: "hot", header: "따뜻함", kind: "check" },
  { key: "took", header: "걸린 시간", kind: "duration" },
  { key: "tags", header: "태그", kind: "list" },
];
const water = (views?: unknown, date = "day"): CustomSpecInfo => ({ format: 1, cols: WATER_COLS, record: { title: "{drink} {ml}", sub: "{tags}" }, ...(date ? { date } : {}), ...(views === undefined ? {} : { views }) });
const waterRows = () => [
  row({ day: "2026-12-08", drink: "물", ml: 300, hot: false }, 11),
  row({ day: "2026-12-08", drink: "커피", ml: 250, hot: true, tags: ["회사"] }, 12),
  row({ day: "2026-12-07", drink: "물", ml: 500, hot: false }, 10),
  row({ day: "2026-12-03", drink: "물", ml: 200, hot: false }, 9),
  row({ day: "2026-11-20", drink: "차", ml: 150, hot: true }, 8),
];

// 집안일(모모 예시 CHORES 꼴)
const CHORE_COLS: CustomColDef[] = [
  { key: "task", header: "할 일", kind: "text" },
  { key: "due", header: "언제까지", kind: "date" },
  { key: "done", header: "끝냄", kind: "check" },
  { key: "state", header: "상태", kind: "select", options: ["할 것", "하는 중", "끝"] },
];
const chores = (views: unknown[]): CustomSpecInfo => ({ format: 1, cols: CHORE_COLS, date: "due", record: { title: "{task}" }, views });
const choreRows = () => [
  row({ task: "빨래", done: true, due: "2026-11-01", state: "끝" }, 1),
  row({ task: "청소", done: false, due: "2026-12-10", state: "할 것" }, 2),
  row({ task: "설거지", done: null, due: "2026-12-08", state: "하는 중" }, 3),
  row({ task: "분리수거", done: true, due: "2026-11-05", state: "끝" }, 4),
  row({ task: "화분", done: false, due: null, state: "나중에" }, 5),
];

const noop = () => {};
const body = (spec: CustomSpecInfo, rows: Row[], initial?: string) =>
  renderToStaticMarkup(
    <CustomBody spec={spec} views={customViewsOf(spec).filter(isBodyView)} rows={rows} today={today} onOpen={noop} onToggle={noop} onMove={noop} {...(initial ? { initial } : {})}>
      <p>찾기 목록</p>
    </CustomBody>,
  );

describe("보기 읽기 — 일곱 종류(너그럽게, 6개까지)", () => {
  it("모모 보기 모양 그대로 읽는다: 통계·잔디·목록·체크리스트·칸반·카드", () => {
    const got = customViewsOf(
      water([
        { type: "stats", tab: 0, per: "week", items: [{ label: "마신 양", col: "ml", op: "sum" }, { label: "커피", op: "count", where: { col: "drink", is: "커피" } }], title: "이번 주 물" },
        { type: "habit", weeks: 8, where: { col: "hot", is: true } },
        { type: "list", total: { col: "ml", op: "sum" } },
        { type: "checklist", check: "hot" },
        { type: "board", by: "drink" },
        { type: "cards", photo: "pics" },
      ]),
    );
    expect(got).toEqual([
      { kind: "stats", per: "week", items: [{ label: "마신 양", col: "ml", op: "sum" }, { label: "커피", op: "count", where: { col: "drink", is: "커피" } }], title: "이번 주 물" },
      { kind: "habit", weeks: 8, where: { col: "hot", is: true } },
      { kind: "list", group: "day", total: { col: "ml", op: "sum" } },
      { kind: "checklist", check: "hot" },
      { kind: "board", by: "drink" },
      { kind: "cards", photo: "pics" },
    ]);
  });

  it("모르는 보기·없는 칸·맞지 않는 칸 종류를 가리키는 보기는 조용히 빠진다", () => {
    const got = customViewsOf(
      water([
        { type: "kanban3d", by: "drink" },
        { type: "stats", per: "week", items: [{ label: "합", col: "nope", op: "sum" }] },
        { type: "stats", per: "year", items: [{ label: "합", col: "ml", op: "sum" }] },
        { type: "stats", per: "week", items: [{ col: "ml", op: "sum" }] },
        { type: "stats", per: "week", items: [] },
        { type: "habit", where: { col: "nope", is: true } },
        { type: "habit", where: { col: "ml", is: "1" } },
        { type: "checklist", check: "drink" },
        { type: "checklist" },
        { type: "board", by: "tags" },
        { type: "board", by: "nope" },
        { type: "list", total: { col: "nope", op: "sum" } },
        { type: "list", group: "year" },
        { type: "cards", tab: 1 },
        { type: "habit", weeks: 52 },
        { type: "habit", weeks: "x" },
      ]),
    );
    expect(got).toEqual([
      { kind: "habit", weeks: 26 },
      { kind: "habit", weeks: 12 },
    ]);
  });

  it("날짜 칸이 없으면 통계·잔디는 빠지고 목록은 묶지 않는다, 그 밖은 그대로", () => {
    const got = customViewsOf(water([{ type: "stats", per: "day", items: [{ label: "합", col: "ml", op: "sum" }] }, { type: "habit" }, { type: "list", group: "week" }, { type: "board", by: "drink" }], ""));
    expect(got).toEqual([
      { kind: "list", group: "none" },
      { kind: "board", by: "drink" },
    ]);
  });

  it("보기는 모든 종류를 합쳐 앞에서 6개까지(모모 LIMITS.views)", () => {
    expect(customViewsOf(water(Array.from({ length: 9 }, () => ({ type: "cards" }))))).toHaveLength(6);
  });
});

describe("셈 — 모모 aggregate·custom-app 시험 옮김", () => {
  it("목록 묶음 — 늦은 날부터, 같은 날은 나중에 넣은 것 먼저, 날짜 없는 줄은 맨 뒤", () => {
    const rows = [row({ day: "2026-10-27", ml: 300 }, 2), row({ day: "2026-10-27", ml: 200 }, 3), row({ day: "2026-10-29", ml: 500 }, 4), row({ day: null, ml: 100 }, 5)];
    expect(groupRows(rows, "day", "day").map((g) => [g.key, g.rows.map((r) => r.id)])).toEqual([
      ["2026-10-29", ["4"]],
      ["2026-10-27", ["3", "2"]],
      ["날짜 없음", ["5"]],
    ]);
    expect(groupRows(rows, "day", "none").map((g) => g.rows.map((r) => r.id))).toEqual([["5", "4", "3", "2"]]);
    expect(groupLabel("2026-12-08", "day", today)).toBe("오늘 · 12월 8일 화요일");
    expect(groupLabel("2026-12-07", "day", today)).toBe("어제 · 12월 7일 월요일");
    expect(groupLabel("2026-12-07", "week", today)).toBe("12월 7일 주");
    expect(groupLabel("2026-12", "month", today)).toBe("2026년 12월");
  });

  it("모은 값 글 — 개·단위·시간은 시:분:초, 마지막 값은 글도(고르기·체크)", () => {
    expect(measureText(5400, { col: "took", op: "sum" }, WATER_COLS)).toBe("1:30:00");
    expect(measureText(3, { op: "count" }, WATER_COLS)).toBe("3개");
    expect(measureText(1050, { col: "ml", op: "sum" }, WATER_COLS)).toBe("1,050ml");
    expect(measureText(null, { col: "ml", op: "max" }, WATER_COLS)).toBe("–");
    expect(measureValue(waterRows(), { col: "drink", op: "last" }, "day")).toBe("커피");
    expect(measureValue(waterRows(), { col: "hot", op: "last" }, "day")).toBe("예");
    expect(measureValue(waterRows(), { col: "ml", op: "sum" }, "day")).toBe(1400);
  });

  it("잔디 — 월요일 시작 주, 오늘 안 했으면 어제까지의 연속, 이번 달 날 수, 거르기", () => {
    const rows = [
      row({ day: "2026-10-27", drink: "물" }),
      row({ day: "2026-10-28", drink: "커피" }),
      row({ day: "2026-10-29", drink: "물" }),
      row({ day: "2026-10-30", drink: "차" }),
      row({ day: "2026-10-30", drink: "" }),
    ];
    const h = habit(rows, "day", undefined, "2026-10-30", 4);
    expect(h.weeks).toHaveLength(4);
    expect(h.weeks[3]![0]!.day).toBe("2026-10-26");
    expect(h.weeks[3]!.map((c) => c.hit)).toEqual([false, true, true, true, true, false, false]);
    expect(h.weeks[3]![5]!.future).toBe(true);
    expect(h.streak).toBe(4);
    expect(h.month).toBe(4);
    expect(habit(rows.slice(0, 3), "day", undefined, "2026-10-30", 4).streak).toBe(3); // 오늘 아직이면 어제부터
    expect(habit(rows.slice(0, 2), "day", undefined, "2026-10-30", 4).streak).toBe(0);
    expect(habit(rows, "day", { col: "drink", is: "물" }, "2026-10-30", 4).month).toBe(2);
  });

  it("체크리스트: 안 한 것 먼저(날짜 순, 날짜 없는 것은 뒤), 한 것은 아래(늦은 것부터)", () => {
    const o = checklistOrder(choreRows(), "done", "due");
    expect(o.open.map((r) => r.values.task)).toEqual(["설거지", "청소", "화분"]);
    expect(o.done.map((r) => r.values.task)).toEqual(["분리수거", "빨래"]);
  });

  it("칸반: 고를 값마다 열(빈 열도), 목록 밖 값·빈 값은 뒤에", () => {
    const lanes = boardLanes([row({ task: "a", state: "끝" }), row({ task: "b", state: "나중에" }), row({ task: "c", state: null })], CHORE_COLS[3]!);
    expect(lanes.map((l) => `${l.label}:${l.rows.length}`)).toEqual(["할 것:0", "하는 중:0", "끝:1", "나중에:1", "(비어 있음):1"]);
  });

  it("카드: 날짜 늦은 것부터(같으면 나중에 넣은 것), 날짜 칸이 없으면 최근에 넣은 것부터", () => {
    const rs = [row({ day: "2026-10-01", drink: "물" }, 1), row({ day: "2026-11-01", drink: "차" }, 2), row({ day: "2026-11-01", drink: "커피" }, 3)];
    expect(cardsOrder(rs, "day").map((r) => r.values.drink)).toEqual(["커피", "차", "물"]);
    expect(cardsOrder(rs).map((r) => r.values.drink)).toEqual(["커피", "차", "물"]);
  });

  it("줄 덧글 — record.sub 틀, 빈 칸은 지우고 구분점 정리", () => {
    const s: CustomSpecInfo = { format: 1, cols: WATER_COLS, record: { title: "{drink}", sub: "{ml} · {tags} · {took}" } };
    expect(rowSub(s, row({ ml: 300, tags: null, took: null }))).toBe("300ml");
    expect(rowSub(s, row({ ml: null, tags: ["회사", "아침"], took: 60 }))).toBe("회사, 아침 · 60");
    expect(rowSub({ format: 1, cols: WATER_COLS }, row({ ml: 1 }))).toBe("");
  });
});

describe("그림 — 통계·잔디 카드(목록 위)", () => {
  it("통계: 이번 주·지난주·전체 값, 거르기(커피만 1개)", () => {
    const spec = water([{ type: "stats", per: "week", items: [{ label: "마신 양", col: "ml", op: "sum" }, { label: "커피", op: "count", where: { col: "drink", is: "커피" } }] }]);
    const h = renderToStaticMarkup(<CustomViews spec={spec} rows={waterRows()} today={today} />);
    const t = text(h);
    expect(h).toContain("nlcu-card--wide");
    expect(t).toContain("통계 이번 주, 전체 5줄");
    // 이번 주(12-07~): 300+250+500 = 1,050ml, 지난주(11-30~): 200ml, 전체 1,400ml
    expect(t).toContain("마신 양 1,050ml 지난주 200ml");
    expect(t).toContain("커피 1개 지난주 0개");
    expect(t).toMatch(/전체 마신 양 1,400ml 커피 1개/);
  });

  it("통계 나눠 보기(by): 칸 값마다 표 둘(이번 주·전체)", () => {
    const spec = water([{ type: "stats", per: "week", by: "drink", items: [{ label: "양", col: "ml", op: "sum" }] }]);
    const h = renderToStaticMarkup(<CustomViews spec={spec} rows={waterRows()} today={today} />);
    expect(count(h, "<table")).toBe(2);
    const t = text(h);
    expect(t).toContain("이번 주 마신 것별 마신 것 양 물 800ml 커피 250ml");
    expect(t).toContain("전체 마신 것별 마신 것 양 물 1,000ml 커피 250ml 차 150ml");
  });

  it("잔디: 이어 한 날·이번 달, 최근 n주 칸, 이번 주 칸(월·화 한 날, 수~일은 앞날)", () => {
    const spec = water([{ type: "habit", weeks: 4, title: "물 마신 날" }]);
    const h = renderToStaticMarkup(<CustomViews spec={spec} rows={waterRows()} today={today} />);
    const t = text(h);
    expect(t).toContain("물 마신 날 최근 4주");
    expect(t).toMatch(/이어 한 날 2일 ?, 이번 달 3일/);
    const cells = [...h.matchAll(/<i title="([^"]+)" data-day="([^"]+)" class="([^"]+)"/g)].map((m) => ({ day: m[2]!, cls: m[3]! }));
    expect(cells).toHaveLength(28);
    const week = cells.slice(-7);
    expect(week.map((c) => c.day)).toEqual(["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"]);
    expect(week.map((c) => (c.cls.includes("--hit") ? "hit" : c.cls.includes("--future") ? "future" : "none"))).toEqual(["hit", "hit", "future", "future", "future", "future", "future"]);
    expect(week[1]!.cls).toContain("nlcu-habit__cell--today");
    expect(cells.find((c) => c.day === "2026-12-03")!.cls).toContain("--hit");
    expect(cells.find((c) => c.day === "2026-12-04")!.cls).toBe("nlcu-habit__cell");
    expect(h).toContain('aria-label="최근 4주 중 한 날 4일"');
  });

  it("그림 보기·통계·잔디는 한 격자에 정의서 차례로, 몸 보기는 카드 칸에 안 나온다", () => {
    const spec = water([{ type: "habit" }, { type: "checklist", check: "hot" }, { type: "chart", chart: "donut", by: "drink" }, { type: "stats", per: "day", items: [{ label: "양", col: "ml", op: "sum" }] }]);
    const h = renderToStaticMarkup(<CustomViews spec={spec} rows={waterRows()} today={today} />);
    expect([...h.matchAll(/<section class="nlcu-card[^"]*" aria-label="([^"]+)"/g)].map((m) => m[1])).toEqual(["날마다", "마신 것별 줄 수", "통계"]);
    expect(h).not.toContain("nlcu-check");
  });
});

describe("그림 — 몸 보기(목록 자리)", () => {
  it("체크리스트: 남은 것(날짜 순) 다음 끝낸 것(늦은 것부터), 체크 상태가 aria-checked 로", () => {
    const h = body(chores([{ type: "checklist", check: "done" }]), choreRows());
    const t = text(h);
    expect(t).toContain("남은 것 3개");
    expect(t).toContain("끝냄 2개");
    const order = [...h.matchAll(/aria-label="([^"]+) — 끝냄"/g)].map((m) => m[1]);
    expect(order).toEqual(["설거지", "청소", "화분", "분리수거", "빨래"]);
    expect(count(h, 'role="checkbox" aria-checked="false"')).toBe(3);
    expect(count(h, 'role="checkbox" aria-checked="true"')).toBe(2);
    expect(t).toContain("설거지 12월 8일");
    // 보기 고르기: 정의서 보기 + 찾기, 처음은 첫 보기
    expect(h).toMatch(/role="radio" aria-checked="true" class="nlk-seg__opt nlk-seg__opt--on">체크리스트</);
    expect(t).toContain("찾기");
    expect(t).not.toContain("찾기 목록");
  });

  it("칸반: 고를 값마다 열과 그 열의 줄, 카드마다 상태 바꾸기 고르기(지금 값 골라짐)", () => {
    const h = body(chores([{ type: "board", by: "state" }]), choreRows());
    const lanes = [...h.matchAll(/<section class="nlcu-lane" aria-label="([^"]+)">([\s\S]*?)<\/section>/g)].map((m) => [m[1], [...m[2]!.matchAll(/nlr-row__title">([^<]+)</g)].map((x) => x[1])]);
    expect(lanes).toEqual([
      ["할 것", ["청소"]],
      ["하는 중", ["설거지"]],
      ["끝", ["빨래", "분리수거"]],
      ["나중에", ["화분"]],
    ]);
    expect(count(h, 'aria-label="상태 바꾸기"')).toBe(5);
    expect(h).toContain('<option value="나중에" selected="">나중에</option>');
  });

  it("카드: 날짜 늦은 것부터 격자, 날짜 글", () => {
    const h = body(chores([{ type: "cards" }]), choreRows());
    expect([...h.matchAll(/nlcu-ccard"[^>]*><span class="nlr-row__title">([^<]+)</g)].map((m) => m[1])).toEqual(["청소", "설거지", "분리수거", "빨래", "화분"]);
    expect(text(h)).toContain("청소 12월 10일");
  });

  it("목록: 날마다 묶고 묶음 합계, 줄 이름 틀 {drink} {ml}·덧글 {tags}", () => {
    const h = body(water([{ type: "list", total: { col: "ml", op: "sum" } }]), waterRows());
    const t = text(h);
    expect(t).toContain("오늘 · 12월 8일 화요일 550ml");
    expect(t).toContain("어제 · 12월 7일 월요일 500ml");
    expect(t).toContain("커피 250ml 회사");
  });

  it("「찾기」를 고르면 지금 찾기 목록(children), 몸 보기가 없거나 줄이 없으면 찾기 목록만(고르기 없음)", () => {
    expect(text(body(chores([{ type: "cards" }]), choreRows(), SEARCH_PICK))).toContain("찾기 목록");
    expect(body(chores([]), choreRows())).toBe("<p>찾기 목록</p>");
    expect(body(chores([{ type: "board", by: "nope" }, { type: "mystery" }]), choreRows())).toBe("<p>찾기 목록</p>");
    expect(body(chores([{ type: "cards" }]), [])).toBe("<p>찾기 목록</p>");
    expect(body({ format: 1, cols: CHORE_COLS }, choreRows())).toBe("<p>찾기 목록</p>");
  });

  it("views 가 없는 앱 · 모르는 보기만 있는 앱은 카드 칸도 비어 지금 화면 그대로", () => {
    expect(renderToStaticMarkup(<CustomViews spec={water()} rows={waterRows()} today={today} />)).toBe("");
    expect(renderToStaticMarkup(<CustomViews spec={water([{ type: "mystery" }, { type: "habit", where: { col: "nope", is: true } }])} rows={waterRows()} today={today} />)).toBe("");
  });

  it("모든 보기가 빈 줄·날짜만 있는 줄·이상한 값 줄에서 깨지지 않는다(모모 「예시 정의서의 모든 보기」)", () => {
    const all = [
      { type: "list", total: { col: "ml", op: "avg" } },
      { type: "stats", per: "month", by: "drink", items: [{ label: "마지막", col: "drink", op: "last" }] },
      { type: "habit", where: { col: "hot", is: true } },
      { type: "checklist", check: "hot" },
      { type: "board", by: "drink" },
      { type: "cards" },
    ];
    const spec = water(all);
    const views = customViewsOf(spec);
    expect(views).toHaveLength(6);
    for (const rows of [[], [row({ day: today })], [row({ day: "어제쯤", drink: "주스", ml: "많이" as unknown as number, hot: "예" as unknown as boolean })]]) {
      expect(() => renderToStaticMarkup(<CustomViews spec={spec} rows={rows} today={today} />)).not.toThrow();
      for (let i = 0; i < 4; i++)
        expect(() =>
          renderToStaticMarkup(
            <CustomBody spec={spec} views={views.filter(isBodyView) as BodyView[]} rows={rows} today={today} onOpen={noop} onToggle={noop} onMove={noop} initial={String(i)}>
              <p />
            </CustomBody>,
          ),
        ).not.toThrow();
    }
  });
});

describe("체크·옮기기 — 그 칸 하나만 PATCH", () => {
  interface Call {
    method: string;
    path: string;
    body: unknown;
  }
  afterEach(() => vi.unstubAllGlobals());
  const fake = () => {
    const calls: Call[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input), "http://otto.test");
        const body = typeof init?.body === "string" ? (JSON.parse(init.body) as { data: Record<string, unknown> }) : null;
        calls.push({ method: (init?.method ?? "GET").toUpperCase(), path: url.pathname, body });
        return new Response(JSON.stringify({ row: { id: Number(url.pathname.split("/").at(-1)), appId: 7, date: null, data: body?.data ?? {}, createdAt: "", updatedAt: "" } }), { status: 200, headers: { "content-type": "application/json" } });
      }),
    );
    return calls;
  };

  it("체크리스트 동그라미: 안 한 줄은 true, 한 줄은 false 를 PATCH /api/custom-apps/:id/rows/:row 로", async () => {
    const calls = fake();
    const [done, open, blank] = [row({ task: "빨래", done: true }, 21), row({ task: "청소", done: false }, 22), row({ task: "설거지", done: null }, 23)];
    const got = await toggleCheck(7, done, "done");
    await toggleCheck(7, open, "done");
    await toggleCheck(7, blank, "done");
    expect(calls).toEqual([
      { method: "PATCH", path: "/api/custom-apps/7/rows/21", body: { data: { done: false } } },
      { method: "PATCH", path: "/api/custom-apps/7/rows/22", body: { data: { done: true } } },
      { method: "PATCH", path: "/api/custom-apps/7/rows/23", body: { data: { done: true } } },
    ]);
    expect(got).toMatchObject({ id: 21, data: { done: false } });
  });

  it("칸반 옮기기: 다른 열이면 select 칸만 PATCH, 빈 열은 null(칸 지움), 같은 열이면 안 부름", async () => {
    const calls = fake();
    const r = row({ task: "청소", state: "할 것", done: false }, 31);
    expect(await moveToLane(7, r, "state", "할 것")).toBeNull();
    await moveToLane(7, r, "state", "하는 중");
    await moveToLane(7, r, "state", "");
    await moveToLane(7, row({ task: "화분", state: null }, 32), "state", "끝");
    expect(calls).toEqual([
      { method: "PATCH", path: "/api/custom-apps/7/rows/31", body: { data: { state: "하는 중" } } },
      { method: "PATCH", path: "/api/custom-apps/7/rows/31", body: { data: { state: null } } },
      { method: "PATCH", path: "/api/custom-apps/7/rows/32", body: { data: { state: "끝" } } },
    ]);
  });
});
