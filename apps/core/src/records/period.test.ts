// 기록을 날짜로 보기(O-64) 시험 — 구간 셈, DB 출처(기록·직접 만드는 앱·들은 대화·끝낸 할 일·사진), 요약 받아 두기·다시 쓰기·가드. 자료는 모두 가짜.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildCore, type Core } from "../core.ts";
import { MODULES } from "../modules/index.ts";
import { checklistCount, cleanSummary, material, periodOf, PeriodService, pickBig, shiftPeriod, summaryKey, type PeriodItem, type PeriodSource } from "./period.ts";

describe("구간", () => {
  it("주는 월~일(월요일이 열쇠), 달은 말일까지, 해는 한 해, 못 읽으면 null", () => {
    expect(periodOf("week", "2026-12-15")).toEqual({ kind: "week", key: "2026-12-14", start: "2026-12-14", end: "2026-12-20" });
    expect(periodOf("week", "2026-12-20")!.start).toBe("2026-12-14");
    expect(periodOf("week", "2026-12-21")!.start).toBe("2026-12-21");
    expect(periodOf("month", "2028-02")).toEqual({ kind: "month", key: "2028-02", start: "2028-02-01", end: "2028-02-29" });
    expect(periodOf("month", "2026-12-15")!.key).toBe("2026-12");
    expect(periodOf("year", "2026")).toEqual({ kind: "year", key: "2026", start: "2026-01-01", end: "2026-12-31" });
    expect(periodOf("day", "2026-02-30")).toBeNull();
    expect(periodOf("day", "x")).toBeNull();
    expect(periodOf("week", "2026-12")).toBeNull();
  });
  it("앞뒤 구간", () => {
    expect(shiftPeriod(periodOf("week", "2026-12-15")!, -1).key).toBe("2026-12-07");
    expect(shiftPeriod(periodOf("month", "2026-12")!, 1).key).toBe("2027-01");
    expect(shiftPeriod(periodOf("month", "2026-01")!, -1).key).toBe("2025-12");
    expect(shiftPeriod(periodOf("year", "2026")!, -1).key).toBe("2025");
    expect(shiftPeriod(periodOf("day", "2026-12-31")!, 1).key).toBe("2027-01-01");
  });
  it("할 일 줄 셈", () => {
    expect(checklistCount("- [ ] 가\n- [x] 나\n- [X] 다\n그냥 줄")).toEqual({ open: 1, done: 2 });
  });
});

const item = (date: string, title: string, weight: number, o: Partial<PeriodItem> = {}): PeriodItem => ({ date, time: null, source: "record", app: "diary", kind: "일기", title, detail: null, weight, ref: `diary:${title}`, ...o });

describe("큰 일 고르기·재료", () => {
  it("무게 3 이상만, 같은 종류·제목은 한 번, 날짜 순으로 놓는다", () => {
    const r = periodOf("week", "2026-12-14")!;
    const xs = [item("2026-12-16", "가짜 회의", 7), item("2026-12-14", "점심", 1), item("2026-12-15", "가짜 일기", 6), item("2026-12-17", "가짜 회의", 7)];
    expect(pickBig(r, xs).map((x) => x.title)).toEqual(["가짜 일기", "가짜 회의"]);
  });
  it("해는 달마다 하나씩 먼저 — 한 달에 큰 일이 몰려도 다른 달이 빠지지 않는다", () => {
    const r = periodOf("year", "2026")!;
    const xs = [
      ...Array.from({ length: 14 }, (_, i) => item(`2026-03-${String(i + 1).padStart(2, "0")}`, `가짜 여행 ${i}`, 9)),
      item("2026-07-01", "가짜 칠월 일기", 6),
      item("2026-11-02", "가짜 십일월 메모", 3),
    ];
    const got = pickBig(r, xs).map((x) => x.title);
    expect(got).toHaveLength(12);
    expect(got).toContain("가짜 칠월 일기");
    expect(got).toContain("가짜 십일월 메모");
  });
  it("재료: 무게 1 줄은 날·종류마다 한 줄로 묶고, 줄 끝에 {ref}", () => {
    const r = periodOf("week", "2026-12-14")!;
    const m = material(r, [item("2026-12-14", "김밥", 1, { kind: "식사", ref: "meal:1" }), item("2026-12-14", "라면", 1, { kind: "식사", ref: "meal:2" }), item("2026-12-14", "가짜 일기", 6)]);
    expect(m).toContain("## 2026-12-14");
    expect(m).toContain("[식사] 2건: 김밥, 라면");
    expect(m).toContain("[일기] 가짜 일기 {diary:가짜 일기}");
  });
});

describe("요약 가드", () => {
  const r = periodOf("week", "2026-12-14")!;
  const mat = "## 2026-12-15\n- [일기] 가짜 하루 {diary:3}\n- [가계부] 지출 120,000 · 식비 {ledger:9}";
  it("구간 밖 날짜·재료에 없는 숫자·없는 ref·거절 말은 버리고 남은 것만", () => {
    const got = cleanSummary(
      "```json\n" +
        JSON.stringify({
          headline: "가짜 하루를 적고 120,000원을 썼다.",
          highlights: [
            { date: "2026-12-15", text: "가짜 하루를 적었다", ref: "diary:3" },
            { date: "2026-12-15", text: "식비로 120,000원", ref: "ledger:9" },
            { date: "2026-12-30", text: "구간 밖", ref: "diary:3" },
            { date: "2026-12-15", text: "지어낸 숫자 77", ref: "diary:3" },
            { date: "2026-12-15", text: "알 수 없는 일입니다", ref: "x:1" },
            { date: "2026-12-16", text: "ref 가 틀린 줄", ref: "nope:1" },
          ],
        }) +
        "\n```",
      r,
      mat,
    );
    expect(got).toEqual({
      headline: "가짜 하루를 적고 120,000원을 썼다.",
      highlights: [
        { date: "2026-12-15", text: "가짜 하루를 적었다", ref: "diary:3" },
        { date: "2026-12-15", text: "식비로 120,000원", ref: "ledger:9" },
        { date: "2026-12-16", text: "ref 가 틀린 줄" },
      ],
    });
  });
  it("JSON 이 아니거나 큰 일이 하나도 안 남으면 null", () => {
    expect(cleanSummary("요약할 수 없어요", r, mat)).toBeNull();
    expect(cleanSummary(JSON.stringify({ headline: "x", highlights: [{ date: "2027-01-01", text: "구간 밖 일" }] }), r, mat)).toBeNull();
  });
});

describe("요약 받아 두기", () => {
  const NOW = Date.parse("2026-12-15T12:00:00Z");
  function make(items: PeriodItem[], answer: () => Promise<string | null>) {
    const kv = new Map<string, string>();
    const asks: string[] = [];
    const written: string[] = [];
    let now = NOW;
    const src: PeriodSource = { items: (from, to) => items.filter((x) => x.date >= from && x.date <= to) };
    const svc = new PeriodService({
      source: src,
      getKv: (k) => kv.get(k),
      setKv: (k, v) => kv.set(k, v),
      ask: async (_s, p) => (asks.push(p), answer()),
      onWritten: (k, key) => written.push(`${k}.${key}`),
      today: () => "2026-12-15",
      now: () => now,
    });
    return { kv, asks, written, svc, tick: (ms: number) => (now += ms) };
  }
  const answer = (date: string) => async () => JSON.stringify({ headline: "가짜 주를 돌아본 문장", highlights: [{ date, text: "가짜 회의를 했다", ref: "custom:1:1" }] });
  const last = [item("2026-12-08", "가짜 회의", 7, { ref: "custom:1:1", kind: "회의록" }), item("2026-12-09", "점심", 1)];

  it("처음엔 규칙 목록을 바로 주고 뒤에서 쓴다 → 다음엔 받아 둔 OTTO 요약, 같은 재료면 다시 묻지 않는다", async () => {
    const f = make(last, answer("2026-12-08"));
    const a = await f.svc.view("week", "2026-12-08");
    expect(a!.refreshing).toBe(true);
    expect(a!.summary!.from).toBe("rule");
    expect(a!.summary!.highlights.map((h) => h.ref)).toEqual(["custom:1:1"]);
    expect(a!.days.map((d) => [d.date, d.count])).toEqual([["2026-12-08", 1], ["2026-12-09", 1]]);
    await new Promise((r) => setTimeout(r, 0));
    expect(f.written).toEqual(["week.2026-12-07"]);
    const b = await f.svc.view("week", "2026-12-08");
    expect(b!.summary).toMatchObject({ from: "otto", headline: "가짜 주를 돌아본 문장", highlights: [{ date: "2026-12-08", text: "가짜 회의를 했다", ref: "custom:1:1" }] });
    expect(b!.refreshing).toBe(false);
    await f.svc.view("week", "2026-12-08");
    expect(f.asks).toHaveLength(1);
    expect(f.asks[0]).toContain("[회의록] 가짜 회의 {custom:1:1}");
  });

  it("끝난 구간은 재료가 바뀌면 바로 다시, 지금 구간은 1시간 안에는 다시 쓰지 않는다", async () => {
    const items = [...last, item("2026-12-15", "가짜 오늘 일기", 6, { ref: "diary:9" })];
    const f = make(items, answer("2026-12-15"));
    await f.svc.view("week", "2026-12-15");
    await new Promise((r) => setTimeout(r, 0));
    expect(f.asks).toHaveLength(1);
    items.push(item("2026-12-15", "가짜 새 메모", 3, { ref: "memo:1" }));
    expect((await f.svc.view("week", "2026-12-15"))!.refreshing).toBe(false);
    expect(f.asks).toHaveLength(1);
    f.tick(61 * 60_000);
    expect((await f.svc.view("week", "2026-12-15"))!.refreshing).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(f.asks).toHaveLength(2);
    // 끝난 주는 바뀌면 곧바로
    await f.svc.view("week", "2026-12-08");
    await new Promise((r) => setTimeout(r, 0));
    items.push(item("2026-12-10", "가짜 지난 일", 5, { ref: "calendar:4" }));
    expect((await f.svc.view("week", "2026-12-08"))!.refreshing).toBe(true);
  });

  it("모델이 실패하거나 가드에 걸리면 규칙 목록을 받아 둔다(지난 OTTO 글이 있으면 그것)", async () => {
    const f = make(last, async () => {
      throw new Error("가짜 실패");
    });
    await f.svc.view("week", "2026-12-08");
    await new Promise((r) => setTimeout(r, 0));
    expect(JSON.parse(f.kv.get(summaryKey("week", "2026-12-07"))!).from).toBe("rule");
    const g = make(last, async () => "모르겠어요");
    await g.svc.view("month", "2026-12");
    await new Promise((r) => setTimeout(r, 0));
    expect(JSON.parse(g.kv.get(summaryKey("month", "2026-12"))!).from).toBe("rule");
  });

  it("하루는 요약 없이 그날 모든 일, 빈 구간은 모델을 부르지 않는다, force 는 기다린다", async () => {
    const f = make(last, answer("2026-12-08"));
    const d = await f.svc.view("day", "2026-12-08");
    expect(d!.items.map((x) => x.title)).toEqual(["가짜 회의"]);
    expect(d!.summary).toBeNull();
    expect(d!.prev).toBe("2026-12-07");
    const empty = await f.svc.view("month", "2026-10");
    expect(empty!.summary!.highlights).toEqual([]);
    expect(f.asks).toHaveLength(0);
    const forced = await f.svc.view("week", "2026-12-08", { force: true });
    expect(forced!.summary!.from).toBe("otto");
    expect(forced!.refreshing).toBe(false);
    expect(await f.svc.view("week", "bogus")).toBeNull();
  });

  it("두뇌가 없으면 늘 규칙 목록(받아 두지 않음)", async () => {
    const svc = new PeriodService({ source: { items: () => last }, getKv: () => undefined, setKv: () => {}, ask: null, today: () => "2026-12-15" });
    const v = await svc.view("week", "2026-12-08");
    expect(v!.summary!.from).toBe("rule");
    expect(v!.refreshing).toBe(false);
    expect(v!.summary!.headline).toContain("2일 동안");
  });
});

describe("API — 실제 모듈로(가짜 자료)", () => {
  let core: Core;
  beforeEach(async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "otto-period-"));
    core = await buildCore({ env: { OTTO_DATA_DIR: dir, OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off" }, modules: MODULES, log: () => {} });
  });
  afterEach(() => core.ctx.repo.db.close());
  const call = async (method: string, url: string, body?: unknown) => {
    const r = await core.web.request(`/api${url}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: r.status, body: (await r.json()) as Record<string, any> };
  };

  it("하루: 기록·회의록(액션 아이템 수)·들은 회의·끝낸 할 일·사진이 한 목록에, 주: 날 줄 + 규칙 요약(두뇌 없음)", async () => {
    const db = core.ctx.repo.db;
    await call("POST", "/records/ledger", { date: "2026-12-08", kind: "expense", amount: 150_000, memo: "가짜 노트북 수리", category: "생활" });
    await call("POST", "/records/meal", { date: "2026-12-08", slot: "lunch", food: "가짜 김밥" });
    await call("POST", "/records/diary", { date: "2026-12-08", title: "가짜 긴 하루", bodyMd: "가짜 본문" });
    await call("POST", "/records/travel", { title: "가짜 바닷가", startDate: "2026-12-06", endDate: "2026-12-09", place: "가짜 해변" });
    const custom = core.ctx.services.get("custom-apps")!;
    const app = custom.createApp({
      name: "회의록",
      spec: {
        format: 1,
        date: "date",
        meeting: true,
        record: { title: "{title}" },
        cols: [
          { key: "date", header: "날짜", kind: "date", required: true },
          { key: "title", header: "제목", kind: "text", required: true },
          { key: "actions", header: "액션 아이템", kind: "longtext" },
        ],
      },
    });
    custom.createRow(app.id, { date: "2026-12-08", title: "가짜 주간 회의", actions: "- [ ] 가짜 자료 보내기\n- [x] 가짜 표 고치기" });
    db.prepare("INSERT INTO listen_talk_summaries (first_conversation_id, last_conversation_id, started_at, ended_at, summary, model, created_at, updated_at, insights) VALUES (41, 41, ?, ?, '가짜 요약', 'fake', 'now', 'now', ?)").run(
      "2026-12-08T01:00:00.000Z",
      "2026-12-08T01:40:00.000Z",
      JSON.stringify({ v: 2, kind: "meeting", title: "가짜 기획 회의", points: [], decisions: [{ text: "가짜 일정 확정", refs: [] }], todos: [], questions: [], truncated: false }),
    );
    db.prepare("INSERT INTO todos (title, status, done_at, created_at, updated_at) VALUES ('가짜 서류 내기', 'done', '2026-12-08T05:00:00.000Z', 'now', 'now')").run();
    const ph = db.prepare("INSERT INTO rec_photos (path, sha256, ext, bytes, taken_at, created_at, updated_at) VALUES (?, ?, 'jpg', 1, '2026-12-08T03:00:00.000Z', 'now', 'now')");
    for (let i = 0; i < 6; i++) ph.run(`2026/12/p${i}.jpg`, `h${i}`);

    const day = await call("GET", "/records/period/day/2026-12-08");
    expect(day.status).toBe(200);
    const by = (s: string) => day.body.items.filter((x: PeriodItem) => x.source === s).map((x: PeriodItem) => [x.title, x.detail, x.time]);
    expect(by("heard")).toEqual([["가짜 기획 회의", "40분 · 가짜 일정 확정", "10:00"]]);
    expect(by("todo")).toEqual([["가짜 서류 내기", null, "14:00"]]);
    expect(by("photo")).toEqual([["사진 6장", null, null]]);
    expect(by("custom")).toEqual([["가짜 주간 회의", "액션 아이템 1개 남음 · 1개 끝남", null]]);
    expect(day.body.items.filter((x: PeriodItem) => x.source === "record").map((x: PeriodItem) => x.app).sort()).toEqual(["diary", "ledger", "meal", "travel"]);
    expect(day.body.counts).toEqual({ records: 5, heard: 1, todos: 1, photos: 6, days: 1 });

    const week = await call("GET", "/records/period/week/2026-12-09");
    expect(week.body.start).toBe("2026-12-07");
    expect(week.body.prev).toBe("2026-11-30");
    expect(week.body.summary.from).toBe("rule");
    const texts = week.body.summary.highlights.map((h: { text: string }) => h.text);
    expect(texts[0]).toContain("가짜 바닷가");
    expect(texts.some((x: string) => x.includes("가짜 주간 회의"))).toBe(true);
    expect(texts.some((x: string) => x.includes("가짜 기획 회의"))).toBe(true);
    expect(texts.some((x: string) => x.includes("가짜 김밥"))).toBe(false);

    const year = await call("GET", "/records/period/year/2026");
    expect(year.body.days.map((d: { date: string }) => d.date)).toEqual(["2026-12"]);
    expect((await call("GET", "/records/period/week/nope")).status).toBe(400);
    expect((await call("GET", "/records/period/decade/2026")).status).toBe(400);
    expect((await call("POST", "/records/period/month/2026-12/refresh")).body.summary.from).toBe("rule");
  });
});
