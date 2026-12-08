// 기록 앱 화면 넷(U37b — 가계부·일기·캘린더·메모) 시험. 가짜 API(test-fake-api.ts)로: 줄을 고치면 바뀐 칸만 PATCH · 일기 저장이 마크다운 본문을 보냄 ·
// 캘린더·메모가 목록·만들기를 한다. apps/web 시험에는 DOM 이 없어 단추 일은 화면이 쓰는 흐름 함수(app-flow.ts)를 바로 부르고, 몸은 정적 그림으로 본다(NOTES 함정).
// 모모 시험 중 구글 가짜 대리(FakeGoogle)·시트 찾기·계정·잔액 시험은 그 기능이 OTTO 에 없어 뺐다(open-items U37b). 캘린더 얹기(다른 기록·Google)는 calendar/calendar.test.tsx(G1-2).
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadRows, saveForm } from "./app-flow.ts";
import { colsOf, rowOf, type Row } from "./model.ts";
import { fromMarkdown, textBlock } from "./doc-blocks.ts";
import { saveDocEntry } from "./doc-save.ts";
import { APP_SCREENS, RecordsSpace } from "./space.tsx";
import { loadSpace, resetSpace } from "./space-store.ts";
import { installFakeApi, REGISTRY, type FakeApi } from "./test-fake-api.ts";
import { renderSettled } from "./render-settled.ts";
import { CalendarBody } from "./calendar/calendar-app.tsx";
import { buildItems, eventsOn, itemsByDay, monthCells, occursOn, shiftMonth as calShift, timeText } from "./calendar/calendar-model.ts";
import { DiaryFeed, EmojiPick } from "./diary/diary-app.tsx";
import { byMonth, filterEntries, matchEntry, monthCounts, topTags } from "./diary/diary-model.ts";
import { LedgerBody } from "./ledger/ledger-app.tsx";
import { dayTotal, groupByDay, inMonth, openMonth, shiftMonth, signed, spendByCategory, totals, won } from "./ledger/ledger-model.ts";
import { MemoBoard } from "./memo/memo-app.tsx";
import { cardColor, filterMemos, labelsOf, splitPinned } from "./memo/memo-model.ts";
import { previewLines } from "./preview.ts";

beforeEach(() => resetSpace());
afterEach(() => vi.unstubAllGlobals());

const info = (app: string) => REGISTRY.find((a) => a.app === app)!;
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const rec = (app: string, id: number, f: Record<string, unknown>) => rowOf(info(app), { id, sourceLineId: null, extId: null, createdAt: "", updatedAt: "", ...f } as never);
const seed = (api: FakeApi, app: string, list: Record<string, unknown>[]) => api.records.set(app, list.map((f, i) => ({ id: i + 1, sourceLineId: null, extId: null, createdAt: "", updatedAt: "", ...f }) as never));
const writes = (api: FakeApi) => api.calls.filter((c) => c.method !== "GET");

describe("가계부", () => {
  const L = (id: number, date: string, kind: string, amount: number, o: Record<string, unknown> = {}) => rec("ledger", id, { date, kind, amount, ...o });
  const rows = [
    L(1, "2026-12-08", "expense", 12000, { category: "식비", memo: "김치찌개" }),
    L(2, "2026-12-08", "expense", 3000, { category: "교통", memo: "버스" }),
    L(3, "2026-12-05", "income", 50000, { category: "기타 수입", memo: "용돈" }),
    L(4, "2026-12-03", "transfer", 100000, { memo: "저축" }),
    L(5, "2026-11-20", "expense", 8000, { category: "식비" }),
  ];
  it("셈: 달 거르기·합(이체는 합에 안 넣음)·범주별 지출·날짜 묶기·날 머리 합", () => {
    const dec = inMonth(rows, "2026-12");
    expect(dec).toHaveLength(4);
    expect(totals(dec)).toEqual({ out: 15000, in: 50000, net: 35000 });
    expect(spendByCategory(dec)).toEqual([["식비", 12000], ["교통", 3000]]);
    expect(groupByDay(dec).map(([d, rs]) => [d, rs.map((r) => r.id)])).toEqual([["2026-12-08", ["2", "1"]], ["2026-12-05", ["3"]], ["2026-12-03", ["4"]]]);
    expect(dayTotal(dec.slice(0, 2))).toEqual({ kind: "out", sum: 15000 });
    expect(dayTotal([dec[2]!])).toEqual({ kind: "in", sum: 50000 });
    expect(dayTotal([dec[3]!])).toBeNull();
    expect(won(-3000)).toBe("−3,000원");
    expect(signed(rows[0]!)).toBe("−12,000원");
    expect(signed(rows[2]!)).toBe("+50,000원");
  });
  it("달: 이번 달에 거래가 없으면 마지막 거래가 있는 달, 달 넘기기는 해를 넘는다", () => {
    expect(openMonth(rows, "2026-12-20")).toBe("2026-12");
    expect(openMonth(rows, "2027-02-01")).toBe("2026-12");
    expect(openMonth([], "2027-02-01")).toBe("2027-02");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
  });
  it("화면 몸: 요약·범주·날짜별 거래가 보인다, 거래가 없으면 안내", () => {
    const h = renderToStaticMarkup(<LedgerBody rows={rows} month="2026-12" onOpen={() => {}} />);
    const t = text(h);
    expect(t).toContain("지출 15,000원");
    expect(t).toContain("수입 50,000원");
    expect(t).toContain("차이 35,000원");
    expect(t).toContain("김치찌개");
    expect(t).toContain("−12,000원");
    expect(t).toContain("+50,000원");
    expect(t).toContain("범주별 지출");
    expect(text(renderToStaticMarkup(<LedgerBody rows={rows} month="2026-10" onOpen={() => {}} />))).toContain("이 달에 거래가 없어요");
  });
  it("줄을 고치면 바뀐 칸만 PATCH 로 보낸다(같은 값·빈 값끼리는 안 보냄, 바뀐 게 없으면 서버에 가지 않음)", async () => {
    const api = installFakeApi();
    seed(api, "ledger", [{ date: "2026-12-08", kind: "expense", amount: 12000, category: "식비", memo: "김치찌개", note: null }]);
    const [row] = await loadRows(info("ledger"));
    expect(api.calls[0]).toMatchObject({ method: "GET", path: "/api/records/ledger?limit=5000" });
    expect(row!.values.amount).toBe(12000);
    expect(await saveForm(info("ledger"), row!, { ...row!.values, amount: 13000, note: "" })).toBeNull();
    expect(writes(api)).toEqual([{ method: "PATCH", path: "/api/records/ledger/1", body: { fields: { amount: 13000 } } }]);
    // 바뀐 게 없으면 보내지 않는다
    await saveForm(info("ledger"), row!, { ...row!.values });
    expect(writes(api)).toHaveLength(1);
  });
  it("새 거래는 POST(빈 칸은 뺀다), 꼭 채울 칸이 비면 서버에 가지 않고 까닭을 돌려준다", async () => {
    const api = installFakeApi();
    expect(await saveForm(info("ledger"), null, { date: "2026-12-09", kind: "expense", amount: 4500, memo: "커피", note: "" })).toBeNull();
    expect(writes(api)).toEqual([{ method: "POST", path: "/api/records/ledger", body: { fields: { date: "2026-12-09", kind: "expense", amount: 4500, memo: "커피" } } }]);
    const why = await saveForm(info("ledger"), null, { date: "2026-12-09", kind: "expense", amount: null });
    expect(why).toContain("금액");
    expect(writes(api)).toHaveLength(1);
  });
});

describe("일기", () => {
  const D = (id: number, date: string, o: Record<string, unknown> = {}) => rec("diary", id, { date, ...o });
  const rows = [
    D(1, "2026-12-08", { title: "첫눈", tags: ["날씨"], bodyMd: "오늘 첫눈이 왔다.\n\n- 우산\n- 장갑" }),
    D(2, "2026-12-01", { title: "러닝", tags: ["운동", "날씨"], place: "공원", bodyMd: "5km 달림" }),
    D(3, "2026-11-20", { title: "독서", tags: ["책"], people: ["가짜친구"], bodyMd: "별 이야기" }),
    D(4, "2026-11-20", { bodyMd: "" }),
  ];
  it("셈: 최신순·달마다 묶기·찾기(칸/본문/#태그)·태그 순위", () => {
    expect(filterEntries(rows, null, "").map((r) => r.id)).toEqual(["1", "2", "4", "3"]);
    expect(byMonth(filterEntries(rows, null, "")).map(([k, rs]) => [k, rs.length])).toEqual([["2026-12", 2], ["2026-11", 2]]);
    expect(monthCounts(rows)).toEqual([["2026-12", 2], ["2026-11", 2]]);
    expect(filterEntries(rows, "2026-11", "").map((r) => r.id)).toEqual(["4", "3"]);
    expect(filterEntries(rows, null, "공원").map((r) => r.id)).toEqual(["2"]);
    expect(filterEntries(rows, null, "첫눈 우산").map((r) => r.id)).toEqual(["1"]); // 제목 + 본문
    expect(matchEntry(rows[0]!, "우산")).toBe("body");
    expect(matchEntry(rows[0]!, "첫눈")).toBe("fields");
    expect(filterEntries(rows, null, "#날씨").map((r) => r.id)).toEqual(["1", "2"]);
    expect(filterEntries(rows, null, "#우산")).toEqual([]); // #는 태그 칸만
    expect(filterEntries(rows, null, "가짜친구").map((r) => r.id)).toEqual(["3"]);
    expect(topTags(rows, 2)).toEqual([["날씨", 2], ["운동", 1]]);
  });
  it("피드 그림: 달 머리·카드(제목·본문 미리보기·태그)·더 보기 없음, 일기 주소는 #/records/diary/e/<번호>", () => {
    const h = renderToStaticMarkup(<DiaryFeed rows={rows} />);
    expect(h).toContain('href="#/records/diary/e/1"');
    expect(text(h)).toContain("2026년 12월 2편");
    expect(text(h)).toContain("첫눈");
    expect(text(h)).toContain("오늘 첫눈이 왔다.");
    expect(text(h)).toContain("• 우산");
    expect(h).toContain("빈 일기");
    expect(text(renderToStaticMarkup(<DiaryFeed rows={rows} q="우산" />))).toContain("본문에서 찾았어요");
    expect(text(renderToStaticMarkup(<DiaryFeed rows={rows} q="없는말" />))).toContain("찾는 일기가 없어요");
    expect(text(renderToStaticMarkup(<DiaryFeed rows={[]} />))).toContain("아직 일기가 없어요");
    expect(renderToStaticMarkup(<EmojiPick label="기분" options={["🙂", "😐"]} value="🤔" onChange={() => {}} />)).toContain('aria-label="🤔"'); // 목록 밖 값도 보인다
  });
  it("저장이 마크다운 본문을 보낸다 — 새 일기는 POST {본문 bodyMd}, 있던 일기는 바뀐 칸(본문)만 PATCH", async () => {
    const api = installFakeApi();
    const cols = colsOf(info("diary"));
    const created = await saveDocEntry({ app: "diary", cols, docKey: "bodyMd", rowId: null, base: "", mine: [textBlock("첫눈", "HEADING_2"), textBlock("오늘 눈이 왔다"), textBlock("우산", "NORMAL_TEXT", true)], meta: { date: "2026-12-08", title: "첫눈", tags: ["날씨"], place: "" }, savedMeta: null });
    expect(created).toMatchObject({ isNew: true, md: "## 첫눈\n\n오늘 눈이 왔다\n\n- 우산" });
    expect(writes(api)).toEqual([{ method: "POST", path: "/api/records/diary", body: { fields: { date: "2026-12-08", title: "첫눈", tags: ["날씨"], bodyMd: "## 첫눈\n\n오늘 눈이 왔다\n\n- 우산" } } }]);
    expect(typeof (writes(api)[0]!.body as { fields: { bodyMd: unknown } }).fields.bodyMd).toBe("string");
    // 고치기: 본문만 바뀌면 bodyMd 하나만
    const id = String(created.rowId);
    const meta = { date: "2026-12-08", title: "첫눈", tags: ["날씨"], place: "" };
    const again = await saveDocEntry({ app: "diary", cols, docKey: "bodyMd", rowId: id, base: created.md, mine: [...fromMarkdown(created.md), textBlock("장갑")], meta, savedMeta: { ...meta } });
    expect(again.wrote).toEqual(["bodyMd"]);
    expect(writes(api)[1]).toEqual({ method: "PATCH", path: `/api/records/diary/${id}`, body: { fields: { bodyMd: "## 첫눈\n\n오늘 눈이 왔다\n\n- 우산\n\n장갑" } } });
  });
});

describe("캘린더", () => {
  const E = (id: number, o: Record<string, unknown>) => rec("calendar", id, o);
  const rows = [
    E(1, { title: "치과", date: "2026-12-08", startTime: "15:00", endTime: "16:00", place: "동네 치과" }),
    E(2, { title: "여행", date: "2026-12-10", endDate: "2026-12-12" }),
    E(3, { title: "운동 모임", date: "2026-11-30", repeat: "weekly" }), // 월요일
    E(4, { title: "생일", date: "2020-12-08", repeat: "yearly" }),
    E(5, { title: "월급날", date: "2026-10-25", repeat: "monthly" }),
    E(6, { title: "종일 일정", date: "2026-12-08" }),
  ];
  it("달력 칸: 일요일 시작·앞뒤 달 날짜 포함·7의 배수", () => {
    const cells = monthCells("2026-12"); // 12/1 은 화요일
    expect(cells).toHaveLength(35);
    expect(cells[0]).toEqual({ date: "2026-11-29", inMonth: false });
    expect(cells[2]).toEqual({ date: "2026-12-01", inMonth: true });
    expect(cells.at(-1)).toEqual({ date: "2027-01-02", inMonth: false });
    expect(calShift("2026-12", 1)).toBe("2027-01");
  });
  it("그날 일정: 하루·기간·매주·매달·매년, 시작일 앞에는 없다, 종일이 먼저 시각순", () => {
    expect(eventsOn(rows, "2026-12-08").map((r) => r.values.title)).toEqual(["생일", "종일 일정", "치과"]);
    expect(occursOn(rows[1]!, "2026-12-11")).toBe(true);
    expect(occursOn(rows[1]!, "2026-12-13")).toBe(false);
    expect(occursOn(rows[2]!, "2026-12-07")).toBe(true); // 같은 월요일
    expect(occursOn(rows[2]!, "2026-12-08")).toBe(false);
    expect(occursOn(rows[2]!, "2026-11-23")).toBe(false); // 시작일 앞
    expect(occursOn(rows[4]!, "2026-12-25")).toBe(true);
    expect(occursOn(rows[3]!, "2027-12-08")).toBe(true);
    expect(timeText(rows[0]!)).toBe("15:00~16:00");
    expect(timeText(rows[5]!)).toBe("");
    expect(itemsByDay(buildItems({ events: rows, src: {}, custom: [], google: [], from: "2026-11-29", to: "2027-01-02", hidden: [] }), "2026-12").get("2026-12-08")).toHaveLength(3);
  });
  it("화면 몸: 달력 + 고른 날 일정 목록(점·시각·장소), 일정 없는 날은 안내", () => {
    const items = buildItems({ events: rows, src: {}, custom: [], google: [], from: "2026-11-29", to: "2027-01-02", hidden: [] });
    const h = renderToStaticMarkup(<CalendarBody items={items} month="2026-12" day="2026-12-08" today="2026-12-08" onDay={() => {}} onOpen={() => {}} />);
    expect(text(h)).toContain("2026년 12월 8일 화요일");
    expect(text(h)).toContain("치과");
    expect(text(h)).toContain("15:00~16:00");
    expect(text(h)).toContain("동네 치과");
    expect(text(h)).toContain("종일");
    expect(h).toContain("nlc-day--sel");
    expect(h).toContain("2026년 12월 8일 화요일 — 3개");
    expect(text(renderToStaticMarkup(<CalendarBody items={items} month="2026-12" day="2026-12-20" today="2026-12-08" onDay={() => {}} onOpen={() => {}} />))).toContain("이 날은 일정·기록이 없어요");
  });
  it("목록을 읽고(GET) 새 일정을 만든다(POST)", async () => {
    const api = installFakeApi();
    seed(api, "calendar", [{ title: "치과", date: "2026-12-08" }]);
    const list = await loadRows(info("calendar"));
    expect(list.map((r) => r.values.title)).toEqual(["치과"]);
    expect(await saveForm(info("calendar"), null, { title: "회의", date: "2026-12-09" })).toBeNull();
    expect(writes(api)).toEqual([{ method: "POST", path: "/api/records/calendar", body: { fields: { title: "회의", date: "2026-12-09" } } }]);
    expect(await saveForm(info("calendar"), null, { title: "", date: "2026-12-09" })).toContain("일정");
  });
});

describe("메모", () => {
  const M = (id: number, o: Record<string, unknown>) => rec("memo", id, o);
  const rows = [
    M(1, { title: "장보기", tags: ["집"], pinned: false, date: "2026-12-01", bodyMd: "우유\n계란" }),
    M(2, { title: "아이디어", tags: ["일", "집"], pinned: true, color: "yellow", date: "2026-11-01", bodyMd: "- 가\n- 나" }),
    M(3, { title: "", pinned: false, date: "2026-12-05", bodyMd: "" }),
  ];
  it("셈: 고정 먼저·최신순, 제목·라벨·본문 찾기, 라벨 순위, 카드 색(모르는 색은 표면색)", () => {
    const s = splitPinned(rows);
    expect(s.pinned.map((r) => r.id)).toEqual(["2"]);
    expect(s.others.map((r) => r.id)).toEqual(["3", "1"]);
    expect(filterMemos(rows, "우유", null).map((r) => r.id)).toEqual(["1"]);
    expect(filterMemos(rows, "", "집").map((r) => r.id)).toEqual(["1", "2"]);
    expect(labelsOf(rows)).toEqual(["집", "일"]);
    expect(cardColor("yellow")).toBe("var(--memo-yellow)");
    expect(cardColor(null)).toBe("var(--surface)");
    expect(cardColor("javascript:")).toBe("var(--surface)");
    expect(previewLines(fromMarkdown("- 가\n- 나\n\n끝"))).toEqual(["• 가", "• 나", "끝"]);
  });
  it("판 그림: 고정됨 · 다른 메모 묶음, 카드(제목·미리보기·라벨·색), 빈 메모, 안내", () => {
    const h = renderToStaticMarkup(<MemoBoard rows={rows} labels={labelsOf(rows)} />);
    expect(text(h)).toContain("고정됨 1개");
    expect(text(h)).toContain("다른 메모 2개");
    expect(h).toContain('href="#/records/memo/e/2"');
    expect(h).toContain("background:var(--memo-yellow)");
    expect(text(h)).toContain("우유 계란");
    expect(text(h)).toContain("• 가");
    expect(text(h)).toContain("빈 메모");
    expect(text(renderToStaticMarkup(<MemoBoard rows={rows} labels={[]} q="없는말" />))).toContain("찾는 메모가 없어요");
    expect(text(renderToStaticMarkup(<MemoBoard rows={[]} labels={[]} />))).toContain("아직 메모가 없어요");
  });
  it("목록을 읽고(GET) 새 메모를 만든다(POST — 본문 bodyMd 마크다운), 고치면 바뀐 칸만 PATCH", async () => {
    const api = installFakeApi();
    seed(api, "memo", [{ title: "장보기", pinned: false, bodyMd: "우유" }]);
    const [row] = await loadRows(info("memo"));
    expect(row!.values.bodyMd).toBe("우유");
    const made = await saveDocEntry({ app: "memo", cols: colsOf(info("memo")), docKey: "bodyMd", rowId: null, base: "", mine: [textBlock("새 글")], meta: { title: "새", pinned: false, tags: [] }, savedMeta: null });
    expect(made.md).toBe("새 글");
    expect(writes(api)[0]).toEqual({ method: "POST", path: "/api/records/memo", body: { fields: { title: "새", pinned: false, bodyMd: "새 글" } } });
    await saveForm(info("memo"), row!, { ...row!.values, pinned: true });
    expect(writes(api)[1]).toEqual({ method: "PATCH", path: "/api/records/memo/1", body: { fields: { pinned: true } } });
  });
});

describe("앱 화면 자리 — #/records/:app 이 이 화면들을 연다", () => {
  it("APP_SCREENS 에 가계부·일기·캘린더·메모가 있고, 각 앱 화면이 받은 뒤 그려진다(공통 목록 화면 아님)", async () => {
    // U38 이 운동·식사·독서·여행·영상 글을 더했다(screens-u38.test.tsx)
    expect(Object.keys(APP_SCREENS).sort()).toEqual(["calendar", "diary", "ledger", "meal", "memo", "reading", "travel", "videos", "workout"]);
    installFakeApi();
    await loadSpace(true);
    const heads: Record<string, string> = { ledger: "새 거래", diary: "새 일기", calendar: "새 일정", memo: "새 메모" };
    for (const [key, add] of Object.entries(heads)) {
      const h = await renderSettled(<RecordsSpace path={[key]} />);
      expect([key, h.includes(`data-app="${key}"`), text(h).includes(add), text(h).includes("새 기록")]).toEqual([key, true, true, false]);
    }
  });
  it("일기·메모 주소 /new 는 본문 편집 화면(DocEntry), 없는 번호는 안내", async () => {
    installFakeApi();
    await loadSpace(true);
    // 읽기 전(첫 그림)은 읽는 중
    expect(text(await renderSettled(<RecordsSpace path={["memo", "new"]} />))).toContain("메모를 읽는 중");
    expect(text(await renderSettled(<RecordsSpace path={["diary", "e", "99"]} />))).toContain("일기를 읽는 중");
  });
});
