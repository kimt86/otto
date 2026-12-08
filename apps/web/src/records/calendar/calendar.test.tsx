// 캘린더 얹기 시험(G1-2 — 모모 calendar/calendar-flow.test.ts 「달력에 얹기」·「다른 앱 기록 읽기」·「구글 캘린더 일정 읽기」와 lib calendar.test.ts 「다른 앱 기록」·「하루 안 순서」를 OTTO API 로 옮김).
// 가짜 API(test-fake-api.ts)로: 일정 기록 + 일기 + 운동 + Google 일정이 그날에 종류별로 보이고, 종류를 끄면 빠진다. Google 미연결·404·오류면 기록만 + 안내 한 줄.
// apps/web 시험에는 DOM 이 없어 화면이 쓰는 읽기 함수(loadOverlays)·셈(buildItems)을 부르고 몸(CalendarBody)은 정적 그림으로 본다(NOTES 함정). 시험 자료는 모두 가짜.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadRows } from "../app-flow.ts";
import { rowOf, type Row } from "../model.ts";
import type { CustomAppInfo } from "../records-api.ts";
import { installFakeApi, REGISTRY, type FakeApi } from "../test-fake-api.ts";
import { CalendarBody, SourceFilters } from "./calendar-app.tsx";
import { loadOverlays, outsideNote } from "./calendar-data.ts";
import { buildItems, fromEvents, fromRecords, itemsOn, monthRange, readHidden, timeLabel, toggleHidden, writeHidden, type CalItem, type Source } from "./calendar-model.ts";

afterEach(() => vi.unstubAllGlobals());

const info = (app: string) => REGISTRY.find((a) => a.app === app)!;
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const rec = (app: string, id: number, f: Record<string, unknown>): Row => rowOf(info(app), { id, sourceLineId: null, extId: null, createdAt: "", updatedAt: "", ...f } as never);
const seed = (api: FakeApi, app: string, list: Record<string, unknown>[]) => api.records.set(app, list.map((f, i) => ({ id: i + 1, sourceLineId: null, extId: null, createdAt: "", updatedAt: "", ...f }) as never));
const DAY = "2026-12-08";
const { from, to } = monthRange("2026-12");
const GOOGLE = { id: "g1", title: "가짜 팀 회의", start: DAY, end: DAY, time: "10:00", endTime: "11:00", href: "https://calendar.example/g1" };

/** 화면과 같은 길: 일정 기록 읽기 + 얹을 것 읽기 → 끈 종류 빼고 얹기 */
async function screen(hidden: Source[] = [], customs: CustomAppInfo[] = []) {
  const events = await loadRows(info("calendar"));
  const ov = await loadOverlays(REGISTRY, customs, from, to);
  const items = buildItems({ events, src: ov.src, custom: ov.custom, google: ov.google, from, to, hidden });
  const html = renderToStaticMarkup(<CalendarBody items={items} month="2026-12" day={DAY} today={DAY} onDay={() => {}} onOpen={() => {}} />);
  return { ov, items, html, day: itemsOn(items, DAY) };
}

function seedFour(api: FakeApi) {
  seed(api, "calendar", [{ title: "가짜 치과", date: DAY, startTime: "15:00", endTime: "16:00" }]);
  seed(api, "diary", [{ date: DAY, title: "첫눈 온 날" }]);
  seed(api, "workout", [{ date: DAY, kind: "run", distanceM: 5234, title: null }]);
}

describe("한 달력에 얹기 — 가짜 API", () => {
  it("일정 기록 1 + 일기 1 + 운동 1 + Google 일정 1 이 그날에 종류별로 보인다", async () => {
    const api = installFakeApi({ outside: { connected: true, events: [GOOGLE], truncated: false } });
    seedFour(api);
    const s = await screen();
    expect(s.day.map((i) => [i.source, i.title])).toEqual([
      ["diary", "첫눈 온 날"],
      ["workout", "러닝 5.23km"],
      ["gcal", "가짜 팀 회의"],
      ["event", "가짜 치과"],
    ]);
    const t = text(s.html);
    for (const w of ["가짜 치과", "첫눈 온 날", "러닝 5.23km", "가짜 팀 회의", "10:00~11:00", "15:00~16:00"]) expect(t).toContain(w);
    for (const src of ["event", "diary", "workout", "gcal"]) expect(s.html).toContain(`data-source="${src}"`);
    expect(s.html).toContain("2026년 12월 8일 화요일 — 4개");
    // 다른 기록은 그 앱으로, Google 은 새 창으로
    expect(s.html).toContain('href="#/records/diary/e/1"');
    expect(s.html).toContain('href="https://calendar.example/g1"');
    expect(s.html).toContain('target="_blank"');
    expect(outsideNote(s.ov.outside)).toBeNull();
    // 읽기만: 보이는 범위로 읽고 쓰기는 없다
    expect(api.calls.filter((c) => c.method !== "GET")).toEqual([]);
    expect(api.calls.map((c) => c.path)).toEqual(
      expect.arrayContaining([`/api/records/diary?from=${from}&to=${to}&limit=5000`, `/api/records/workout?from=${from}&to=${to}&limit=5000`, "/api/records/reading?limit=5000", `/api/calendar/events?from=${from}&to=${to}`]),
    );
  });

  it("종류를 끄면 빠진다(일정 기록은 늘 보임), 다시 켜면 돌아온다", async () => {
    const api = installFakeApi({ outside: { connected: true, events: [GOOGLE] } });
    seedFour(api);
    const off = await screen(["diary", "gcal"]);
    expect(off.day.map((i) => i.source)).toEqual(["workout", "event"]);
    expect(text(off.html)).not.toContain("첫눈 온 날");
    expect(text(off.html)).not.toContain("가짜 팀 회의");
    expect((await screen(["workout", "event" as Source])).day.map((i) => i.source)).toEqual(["diary", "gcal", "event"]);
    expect(toggleHidden(toggleHidden([], "diary"), "diary")).toEqual([]);
  });

  it("종류 단추: 켠 것은 aria-pressed=true, Google 단추는 연결됐을 때만", () => {
    const h = renderToStaticMarkup(<SourceFilters hidden={["diary"]} onToggle={() => {}} outsideOn={false} />);
    expect(h).toContain('data-source="diary"');
    expect(h).toMatch(/aria-pressed="false"[^>]*data-source="diary"/);
    expect(h).toMatch(/aria-pressed="true"[^>]*data-source="workout"/);
    expect(h).not.toContain('data-source="gcal"');
    expect(renderToStaticMarkup(<SourceFilters hidden={[]} onToggle={() => {}} outsideOn />)).toContain("Google 캘린더");
  });

  it("Google 이 연결 안 됐으면 기록만 보이고 안내 한 줄 — 오류가 아니다", async () => {
    const api = installFakeApi(); // 기본: connected:false
    seedFour(api);
    const s = await screen();
    expect(s.day.map((i) => i.source)).toEqual(["diary", "workout", "event"]);
    expect(s.ov.outside).toEqual({ state: "off" });
    expect(s.ov.notes).toEqual([]);
    expect(outsideNote(s.ov.outside)).toContain("Google 캘린더가 연결되지 않아 기록만 보여요");
  });

  it("옛 core(404)도 미연결로, Google 오류는 기록만 + 까닭 한 줄, 넘친 받기는 알림", async () => {
    const api = installFakeApi({ outside: null });
    seedFour(api);
    expect((await screen()).ov.outside).toEqual({ state: "off" });
    installFakeApi({ outside: { connected: true, events: [], error: "Google 다시 연결 필요: 가짜" } }).records.set("calendar", api.records.get("calendar")!);
    const e = await screen();
    expect(e.ov.outside).toEqual({ state: "error", message: "Google 다시 연결 필요: 가짜" });
    expect(e.day.map((i) => i.source)).toEqual(["event"]);
    expect(outsideNote(e.ov.outside)).toContain("Google 일정을 못 읽어 기록만 보여요");
    expect(outsideNote({ state: "on", truncated: true })).toContain("빠졌을 수 있어요");
  });

  it("날짜 칸이 있는 직접 만든 앱은 날마다 하나(색은 앱 색), 날짜 칸이 없거나 보관한 앱은 읽지 않는다", async () => {
    const api = installFakeApi({ customRows: { 8: [{ id: 1, date: DAY }, { id: 2, date: DAY }, { id: 3, date: null }] } });
    const customs: CustomAppInfo[] = [
      { id: 8, name: "물 마시기", spec: { hue: "sky", date: "day" }, archivedAt: null },
      { id: 9, name: "날짜 없는 앱", spec: {}, archivedAt: null },
      { id: 10, name: "보관한 앱", spec: { date: "day" }, archivedAt: "2026-11-01T00:00:00.000Z" },
    ];
    const s = await screen([], customs);
    expect(s.day.filter((i) => i.source === "custom")).toEqual([
      { key: `custom-8-${DAY}`, source: "custom", title: "물 마시기 2개", start: DAY, end: DAY, href: "#/records/u-8", color: "var(--hue-c-sky, var(--accent))" },
    ]);
    expect(api.calls.filter((c) => c.path.startsWith("/api/custom-apps/")).map((c) => c.path)).toEqual([`/api/custom-apps/8/rows?from=${from}&to=${to}&limit=500`]);
  });

  it("한 기록 앱을 못 읽어도 나머지는 보이고 그 까닭 한 줄", async () => {
    const api = installFakeApi({ outside: { connected: true, events: [GOOGLE] } });
    seedFour(api);
    const real = api.fetch.getMockImplementation() as (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
    api.fetch.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).startsWith("/api/records/diary") ? new Response(JSON.stringify({ error: "boom", message: "가짜 실패" }), { status: 400 }) : real(input, init),
    );
    const s = await screen();
    expect(s.day.map((i) => i.source)).toEqual(["workout", "gcal", "event"]);
    expect(s.ov.notes).toHaveLength(1);
    expect(s.ov.notes[0]).toContain("일기 기록을 못 읽었어요");
  });
});

describe("다른 기록 → 달력 것(모모 fromRecords 시험을 OTTO 칸으로)", () => {
  it("일기·러닝·웨이트·체성분·식사(하루 하나로)·여행·완독", () => {
    const items = fromRecords(
      {
        diary: [rec("diary", 1, { date: "2026-10-19", title: "좋은 날" })],
        workout: [
          rec("workout", 2, { date: "2026-10-19", kind: "run", distanceM: 5234 }),
          rec("workout", 3, { date: "2026-10-18", kind: "weight", title: null }),
          rec("workout", 4, { date: "2026-10-17", kind: "body", weightKg: 70.5 }),
        ],
        meal: [rec("meal", 5, { date: "2026-10-19", kcal: 600 }), rec("meal", 6, { date: "2026-10-19", kcal: 700 }), rec("meal", 7, { date: "2026-09-01", kcal: 1 })],
        travel: [rec("travel", 8, { title: "가짜 여행", startDate: "2026-10-30", endDate: "2026-11-02" })],
        reading: [rec("reading", 9, { title: "가짜 책", started: "2026-09-01", finished: "2026-10-03" }), rec("reading", 10, { title: "읽는 중", started: "2026-10-01" })],
      },
      "2026-10-01",
      "2026-10-31",
    );
    expect(itemsOn(items, "2026-10-19").map((i) => i.title)).toEqual(["좋은 날", "러닝 5.23km", "식사 2번 · 1,300kcal"]);
    expect(itemsOn(items, "2026-10-18")[0]!.title).toBe("웨이트");
    expect(itemsOn(items, "2026-10-17")[0]!.title).toBe("체중 70.5kg");
    expect(itemsOn(items, "2026-10-31")[0]).toMatchObject({ title: "가짜 여행", href: "#/records/travel/e/8" });
    expect(itemsOn(items, "2026-10-03")[0]!.title).toBe("완독 · 가짜 책");
    expect(items.filter((i) => i.source === "reading")).toHaveLength(1);
    expect(items.some((i) => i.start === "2026-09-01")).toBe(false);
  });
  it("여러 날 일정은 앞 달에서 시작해도 이 달에 걸치면 보이고, 반복은 펼친다", () => {
    const items = fromEvents([rec("calendar", 1, { title: "출장", date: "2026-09-29", endDate: "2026-10-02" }), rec("calendar", 2, { title: "주간", date: "2026-10-05", repeat: "weekly" })], "2026-10-01", "2026-10-31");
    expect(itemsOn(items, "2026-10-02").map((i) => i.title)).toEqual(["출장"]);
    expect(timeLabel(items[0]!)).toBe("9.29 ~ 10.2");
    expect(items.filter((i) => i.title === "주간").map((i) => i.start)).toEqual(["2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26"]);
  });
  it("하루 안 순서 — 여러 날·종일 먼저, 시각 순, 같으면 종류 차례", () => {
    const items: CalItem[] = [
      { key: "a", source: "event", title: "회의", start: "d", end: "d", time: "15:00" },
      { key: "c", source: "gcal", title: "아침", start: "d", end: "d", time: "09:00" },
      { key: "d", source: "diary", title: "일기", start: "d", end: "d" },
      { key: "f", source: "event", title: "종일", start: "d", end: "d" },
      { key: "e", source: "travel", title: "여행", start: "c", end: "e" },
    ];
    expect(itemsOn(items, "d").map((i) => i.key)).toEqual(["e", "f", "d", "c", "a"]);
    expect(timeLabel(items[0]!)).toBe("15:00");
    expect(timeLabel({ ...items[0]!, endTime: "16:30" })).toBe("15:00~16:30");
    expect(timeLabel(items[2]!)).toBe("종일");
  });
  it("종류 끄기는 이 기기 저장소(otto-cal-hidden) — 없거나 깨지거나 모르는 종류는 뺀다", () => {
    const mem = new Map<string, string>();
    const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    expect(readHidden(store)).toEqual([]);
    writeHidden(["diary", "gcal"], store);
    expect(mem.get("otto-cal-hidden")).toBe('["diary","gcal"]');
    expect(readHidden(store)).toEqual(["diary", "gcal"]);
    mem.set("otto-cal-hidden", '["event","nope","meal"]');
    expect(readHidden(store)).toEqual(["meal"]);
    mem.set("otto-cal-hidden", "{깨짐");
    expect(readHidden(store)).toEqual([]);
  });
});
