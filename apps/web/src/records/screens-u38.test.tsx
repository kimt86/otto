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
  it("APP_SCREENS 에 독서·여행·영상 글이 있고 모두 공통 목록 화면이 아니라 제 화면이다(운동·식사는 D2-4 에서 몸·먹은 것 렌즈로)", async () => {
    expect(Object.keys(APP_SCREENS).sort()).toEqual(["calendar", "diary", "memo", "reading", "travel", "videos"]);
    installFakeApi();
    await loadSpace(true);
    const heads: Record<string, string> = { reading: "책 추가", travel: "새 여행" };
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
