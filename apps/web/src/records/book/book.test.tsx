// 기록장(D2-3) 시험 — 장부 한 권: 주소·흐름 셈·날 머리·빈 자리·방금 넣은 줄·렌즈 모음·달·해 줌·갈래 미리보기.
// apps/web 시험에는 DOM 이 없어 정적 그림(renderToStaticMarkup)과 순수 셈으로 본다(NOTES 함정). 자료는 모두 지어낸 것.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { installMiniDom, type MiniElement } from "../../design/mini-dom.ts";
import type { Entry, LensDef, LensModule } from "../lens-types.ts";
import { BASE_LENSES, entryId, timeOf } from "./base-lenses.ts";
import { bookHash, FRESH_MS, parseBookPath, RecordsBook, useFreshFade } from "./book.tsx";
import { askWords, daySummary, foldDay, freshIds, groupByDay, joinKo, leadSentence, loadEntries, pairEdges, shade, sourceOf, todaySlots } from "./book-data.ts";
import type { RecordData } from "../records-api.ts";
import type { CustomRowData, CustomSpecInfo } from "../extra-api.ts";
import { rowFrom } from "../lenses/kit/data.ts";
import moneyLens, { moneyEntry } from "../lenses/money/lens.tsx";
import foodLens, { foodEntry } from "../lenses/food/lens.tsx";
import bodyLens, { bodyEntry } from "../lenses/body/lens.tsx";
import wordsLens, { wordsEntry } from "../lenses/words/lens.tsx";
import { customLens } from "../lenses/custom/lens.tsx";
import { emptySentence, LensEmpty } from "./lens-head.tsx";
import { magSize, manWon, quietWeeks, sortEvents, textEm } from "./zoom-month.tsx";
import { onDeskReceipt, showDeskReceipt } from "../../shell/line-events.ts";
import { summariesOf } from "../../shell/summaries.ts";
import type { TodayView } from "../../today/today-api.ts";
import { addDays, dayHeadText, monthGrid, shiftMonth } from "./dates.ts";
import { DayHead } from "./day-head.tsx";
import { mergeLenses } from "./lens-registry.ts";
import { DefaultLine } from "./line.tsx";
import { SplitPreview } from "./split-preview.tsx";
import { landPlan } from "./split-land.ts";
import { MonthAgenda, ZoomMonth } from "./zoom-month.tsx";
import { glanceSum, MonthGlance } from "./month-glance.tsx";
import { ZoomYear } from "./zoom-year.tsx";

const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const E = (id: string, lens: string, date: string, time?: string, o: Partial<Entry> = {}): Entry => ({ id, lens, date, ...(time ? { time } : {}), title: id, raw: {}, ...o });
const lens = (id: string, order: number, extra: Partial<LensDef> = {}): LensDef => ({ id, label: id, grain: `--grain-${id}`, order, load: async () => [], Line: DefaultLine, ...extra });

describe("주소 — 렌즈·줌은 같은 지면의 주소", () => {
  it("#/records → 전부·날, 렌즈·달·해·날 고정", () => {
    expect(parseBookPath([])).toEqual({ lens: "all", zoom: "day" });
    expect(parseBookPath(["money"])).toEqual({ lens: "money", zoom: "day" });
    expect(parseBookPath(["all", "month", "2026-12"])).toEqual({ lens: "all", zoom: "month", at: "2026-12" });
    expect(parseBookPath(["body", "year", "2026"])).toEqual({ lens: "body", zoom: "year", at: "2026" });
    expect(parseBookPath(["all", "day", "2026-12-03"])).toEqual({ lens: "all", zoom: "day", at: "2026-12-03" });
    expect(parseBookPath(["all", "month", "엉터리"])).toEqual({ lens: "all", zoom: "month" });
  });
  it("날짜로 보기(O-64): 주는 전부에만(월요일로 맞춤), 예전 전부 흐름은 all/flow", () => {
    expect(parseBookPath(["all", "week", "2026-12-17"])).toEqual({ lens: "all", zoom: "week", at: "2026-12-14" });
    expect(parseBookPath(["money", "week", "2026-12-17"])).toEqual({ lens: "money", zoom: "day", at: "2026-12-17" });
    expect(parseBookPath(["all", "flow"])).toEqual({ lens: "all", zoom: "day", flow: true });
    expect(parseBookPath(["all", "flow", "2026-12-03"])).toEqual({ lens: "all", zoom: "day", at: "2026-12-03", flow: true });
    for (const p of [{ lens: "all", zoom: "week", at: "2026-12-14" }, { lens: "all", zoom: "day", flow: true }, { lens: "all", zoom: "day", at: "2026-12-03", flow: true }] as const) {
      expect(parseBookPath(bookHash(p).replace("#/records", "").split("/").filter(Boolean))).toEqual(p);
    }
    expect(bookHash({ lens: "all", zoom: "day", flow: true })).toBe("#/records/all/flow");
  });
  it("자리 → 주소가 되돌아온다", () => {
    for (const p of [{ lens: "all", zoom: "day" }, { lens: "money", zoom: "day" }, { lens: "all", zoom: "month", at: "2026-12" }, { lens: "food", zoom: "year", at: "2026" }] as const) {
      const h = bookHash(p);
      expect(parseBookPath(h.replace("#/records", "").split("/").filter(Boolean))).toEqual(p);
    }
    expect(bookHash({ lens: "all", zoom: "day" })).toBe("#/records/all/day");
  });
});

describe("날짜", () => {
  it("날 머리 글 「12월 8일 화」, 날 더하기, 달 옮기기", () => {
    expect(dayHeadText("2026-12-08")).toBe("12월 8일 화");
    expect(addDays("2026-12-01", -1)).toBe("2026-11-30");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
  });
  it("달 한 장은 월요일 시작 7열(2026-12: 1일이 화요일 → 앞 빈 칸 하나)", () => {
    const g = monthGrid("2026-12");
    expect(g.length % 7).toBe(0);
    expect(g[0]).toBeNull();
    expect(g[1]).toBe("2026-12-01");
    expect(g.filter(Boolean)).toHaveLength(31);
  });
  it("시각: 시각 칸이 있으면 그것, 아니면 만든 때가 같은 날일 때만", () => {
    expect(timeOf("2026-12-08", "2026-12-08T03:40:00", "06:40")).toBe("06:40");
    expect(timeOf("2026-12-08", "2026-12-08T03:40:00")).toBe("03:40");
    expect(timeOf("2026-12-01", "2026-12-08T03:40:00")).toBeUndefined();
  });
});

describe("흐름 셈", () => {
  it("렌즈 load 를 합친다 — 하나가 실패해도 나머지는 그리고, 실패는 낱말로", async () => {
    const ok = lens("money", 1, { label: "돈", load: async () => [E("ledger:1", "money", "2026-12-08", "08:30")] });
    const bad = lens("body", 2, { label: "몸", load: async () => Promise.reject(new Error("x")) });
    const hidden = lens("vault", 9, { hidden: true, load: async () => [E("v:1", "vault", "2026-12-08")] });
    let t = 0;
    const r = await loadEntries([ok, bad, hidden], { from: "2026-12-01", to: "2026-12-09" }, undefined, () => (t += 5));
    expect(r.entries.map((e) => e.id)).toEqual(["ledger:1"]);
    expect(r.failed).toEqual(["몸"]);
    expect(r.ms).toBe(5);
    expect((await loadEntries([ok, hidden], { from: "2026-12-01", to: "2026-12-09" }, "vault")).entries.map((e) => e.id)).toEqual(["v:1"]);
  });
  it("날마다 묶기: 새 날 먼저, 방금 넣은 줄 → 늦은 시각, 짝(pairId)은 붙는다", () => {
    const es = [E("a", "money", "2026-12-08", "08:30"), E("b", "food", "2026-12-09", "12:00", { pairId: "line:1" }), E("c", "body", "2026-12-09", "13:00"), E("d", "money", "2026-12-09", "07:00", { pairId: "line:1" }), E("e", "words", "2026-12-09", "09:00")];
    const days = groupByDay(es, new Set(["e"]));
    expect(days.map((d) => d.date)).toEqual(["2026-12-09", "2026-12-08"]);
    expect(days[0]!.entries.map((e) => e.id)).toEqual(["e", "c", "b", "d"]);
    expect(pairEdges(days[0]!.entries, 2)).toEqual({ up: false, down: true });
    expect(pairEdges(days[0]!.entries, 3)).toEqual({ up: true, down: false });
  });
  it("날 머리 요약: 「지출 34,500 · 달리기 · 세 끼 · 일기」(수입·이체는 지출에 안 든다)", () => {
    const L = BASE_LENSES;
    const es = [
      E("ledger:1", "money", "d", undefined, { amount: 30000, raw: { record: { kind: "expense" } } }),
      E("ledger:2", "money", "d", undefined, { amount: 4500, raw: { record: { kind: "expense" } } }),
      E("ledger:3", "money", "d", undefined, { amount: 900000, raw: { record: { kind: "income" } } }),
      E("workout:1", "body", "d", undefined, { raw: { word: "달리기" } }),
      ...["아침", "점심", "저녁"].map((w, i) => E(`meal:${i}`, "food", "d", undefined, { raw: { word: w } })),
      E("diary:1", "words", "d", undefined, { raw: { word: "일기" } }),
    ];
    expect(daySummary(es, L)).toBe("지출 34,500 · 달리기 · 세 끼 · 일기");
  });
  it("오늘 빈 자리: 때가 지난 끼니 + core 빈 곳(일기·지출). 리드 문장은 「저녁과 일기가 아직이에요.」", () => {
    const today = [E("meal:1", "food", "d", undefined, { raw: { word: "아침" } }), E("meal:2", "food", "d", undefined, { raw: { word: "점심" } })];
    const slots = todaySlots(today, [{ app: "diary" }, { app: "ledger" }], 20);
    expect(slots.map((s) => s.label)).toEqual(["저녁", "일기", "지출"]);
    expect(slots.find((s) => s.label === "일기")!.fill).toBe("일기: ");
    expect(leadSentence(slots, 2)).toBe("저녁과 일기가 아직이에요.");
    expect(todaySlots([], [], 8)).toEqual([]);
    expect(leadSentence([], 0)).toBe("오늘 첫 줄을 기다리고 있어요.");
    expect(joinKo(["아침", "점심", "일기"])).toBe("아침, 점심과 일기");
  });
  it("농담 네 단", () => {
    expect([0, 1, 3, 6, 8].map((v) => shade(v, 8))).toEqual([0, 1, 2, 3, 4]);
  });
});

// 실제 렌즈(lenses/money·food·body·words)의 줄 — 렌즈 load 가 내는 꼴 그대로(rowFrom → moneyEntry 등). 지어낸 자료.
const rec = (id: number, o: Record<string, unknown>): RecordData => ({ id, sourceLineId: null, extId: null, createdAt: "2026-12-08T03:40:00.000Z", updatedAt: "", date: "2026-12-08", ...o }) as RecordData;
const money = (id: number, amount: number, kind = "expense", line?: number) => moneyEntry(rowFrom(rec(id, { kind, amount, memo: "점심", category: "식비", ...(line ? { sourceLineId: line } : {}) })));
const meal = (id: number, slot: string, line?: number) => foodEntry(rowFrom(rec(id, { slot, food: "김치찌개", ...(line ? { sourceLineId: line } : {}) })));
const REAL = [moneyLens, bodyLens, foodLens, wordsLens];

describe("실제 렌즈 줄로 — 장부가 렌즈 raw 꼴을 짐작하던 곳(freshIds·daySummary·todaySlots·지우기)", () => {
  it("방금 넣은 줄: made {ledger:245, meal:107} → 렌즈 줄 id 「money:245」「food:107」(D2-4 렌즈 load 꼴)", () => {
    const es = [money(245, 12000, "expense", 9), meal(107, "lunch", 9), money(246, 3000), wordsEntry("diary", rec(5, { title: "하루" }))!];
    expect(es.map((e) => e.id)).toEqual(["money:245", "food:107", "money:246", "diary-5"]);
    expect([...freshIds([{ app: "ledger", id: 245 }, { app: "meal", id: 107 }], es)].sort()).toEqual(["food:107", "money:245"]);
    expect([...freshIds([{ app: "diary", id: 5 }], es)]).toEqual(["diary-5"]);
    // 앱이 다르면 번호가 같아도 아니다
    expect([...freshIds([{ app: "workout", id: 245 }], es)]).toEqual([]);
  });
  it("기본 렌즈 꼴(「ledger:7」·raw.record.id)도 그대로 맞춘다", () => {
    const es = [E(entryId("ledger", 7), "money", "d"), E("food-12", "food", "d", undefined, { raw: { record: { id: 12 } } }), E("ledger:8", "money", "d")];
    expect([...freshIds([{ app: "ledger", id: 7 }, { app: "meal", id: 12 }], es)].sort()).toEqual(["food-12", "ledger:7"]);
  });
  it("날 머리 요약: 「지출 34,500 · 달리기 7.7km · 세 끼 · 일기」 — 수입은 지출에 안 들고, 끼니는 Row 의 slot 으로 센다", () => {
    const run = bodyEntry(rowFrom(rec(30, { kind: "run", distanceM: 7700, durationS: 2700 })));
    const es = [money(1, 30000), money(2, 4500), money(3, 900000, "income"), run, meal(11, "breakfast"), meal(12, "lunch"), meal(13, "dinner"), wordsEntry("diary", rec(4, { title: "하루" }))!];
    expect(daySummary(es, REAL)).toBe("지출 34,500 · 달리기 7.7km · 세 끼 · 일기");
    expect(daySummary([meal(11, "snack")], REAL)).toBe("간식");
    expect(daySummary([meal(11, "lunch"), meal(12, "dinner")], REAL)).toBe("두 끼");
    expect(daySummary([bodyEntry(rowFrom(rec(31, { kind: "weight", title: "하체" })))], REAL)).toBe("웨이트");
  });
  it("오늘 빈 자리·리드: 실제 먹은 것 줄(아침·점심)이 있으면 저녁만 묻는다", () => {
    const slots = todaySlots([meal(1, "breakfast"), meal(2, "lunch")], [{ app: "diary" }], 20);
    expect(slots.map((s) => s.label)).toEqual(["저녁", "일기"]);
    expect(leadSentence(slots, 2)).toBe("저녁과 일기가 아직이에요.");
    expect(askWords(todaySlots([], [{ app: "ledger" }], 8))).toEqual([]);
  });
  it("지우기: 렌즈 폴더 줄도 core 기록 {앱, 번호}를 안다(돈 = ledger, 글 = raw.app)", () => {
    expect(sourceOf(money(245, 1))).toEqual({ app: "ledger", id: "245" });
    expect(sourceOf(meal(9, "lunch"))).toEqual({ app: "meal", id: "9" });
    expect(sourceOf(wordsEntry("memo", rec(3, { title: "메모" }))!)).toEqual({ app: "memo", id: "3" });
    expect(sourceOf(E("x", "seen", "d"))).toBeNull();
  });
});

describe("접은 줄 — 같은 날 같은 렌즈의 한 줄짜리 셋 이상", () => {
  const water: CustomSpecInfo = { format: 1, cols: [{ key: "date", header: "날짜", kind: "date" }, { key: "amount", header: "양", kind: "number", unit: "ml" }], date: "date" };
  const lens = customLens({ id: 3, name: "물 마시기", spec: water });
  const row = (id: number, amount: number, time: string): Entry => {
    const r: CustomRowData = { id, appId: 3, date: "2026-12-08", data: { date: "2026-12-08", amount }, createdAt: "2026-12-08T00:00:00.000Z", updatedAt: "" };
    return { id: `c-3-${id}`, lens: lens.id, date: "2026-12-08", time, title: `${amount}ml`, raw: { appId: 3, spec: water, row: r } };
  };
  const es = [money(1, 9000), row(1, 250, "15:00"), row(2, 300, "12:00"), row(3, 350, "09:00"), row(4, 400, "08:00"), row(5, 300, "07:00")];
  it("「물 마시기 다섯 번 · 1,600ml」 한 줄로, 첫 자리에", () => {
    const ps = foldDay("2026-12-08", es, [...REAL, lens]);
    expect(ps.map((p) => (p.kind === "fold" ? `접음:${p.text}` : p.entry.id))).toEqual(["money:1", "접음:물 마시기 다섯 번 · 1,600ml"]);
    expect(daySummary(es, [...REAL, lens])).toBe("지출 9,000 · 물 마시기 1,600ml");
  });
  it("펼치면 접은 줄 아래 다섯 줄이 잇달아, 방금 넣은 줄이 들면 접지 않는다, 둘이면 접지 않는다", () => {
    const open = foldDay("2026-12-08", es, [...REAL, lens], new Set(["2026-12-08|c-3"]));
    expect(open.map((p) => p.kind)).toEqual(["row", "fold", "row", "row", "row", "row", "row"]);
    expect(foldDay("2026-12-08", es, [...REAL, lens], new Set(), new Set(["c-3-2"])).every((p) => p.kind === "row")).toBe(true);
    expect(foldDay("2026-12-08", es.slice(0, 3), [...REAL, lens]).every((p) => p.kind === "row")).toBe(true);
  });
});

describe("빈 렌즈·영수증·달 줌 크기", () => {
  it("줄 없는 렌즈는 「0 줄」 큰 숫자 대신 한 문장 + 예시 줄, 숨긴 렌즈는 잠겼다는 말만", () => {
    const t = text(renderToStaticMarkup(<LensEmpty lens={lens("read", 50, { label: "읽은 것" })} />));
    expect(t).toContain("읽은 것 줄이 아직 없어요.");
    expect(t).toContain("120쪽까지 읽었어");
    expect(t).not.toMatch(/0\s*줄/);
    const v = text(renderToStaticMarkup(<LensEmpty lens={lens("vault", 1000, { label: "보관함", hidden: true })} />));
    expect(v).toContain("보관함은 잠겨 있어요.");
    expect(v).not.toMatch(/\d\s*줄/);
    expect(moneyLens.quietWhenEmpty).toBe(true);
  });
  it("요즘 구간에 줄이 없어도 지난 줄이 있으면 「아직 없어요」 대신 마지막 날(C1-3)", () => {
    const range = { from: "2026-11-01", to: "2026-12-10" };
    const t = text(renderToStaticMarkup(<LensEmpty lens={lens("money", 10, { label: "돈" })} last="2026-10-26" range={range} />));
    expect(t).toContain("요즘 5주에는 돈 줄이 없어요 · 마지막 10월 26일");
    expect(t).not.toContain("아직 없어요");
    expect(t).not.toContain("김치찌개");
    expect(emptySentence("몸", "2025-08-24", range)).toBe("요즘 5주에는 몸 줄이 없어요 · 마지막 2025년 8월 24일");
    expect(emptySentence("몸", null, range)).toBe("몸 줄이 아직 없어요.");
  });
  it("지우기 영수증은 데스크 한 자리로 — 데스크가 받으면 true, 되돌리기 함수도 함께", () => {
    const target = new EventTarget();
    expect(showDeskReceipt({ what: "x" }, target)).toBe(false);
    const got: string[] = [];
    let undone = 0;
    const off = onDeskReceipt((d) => (got.push(d.what), d.onUndo?.()), target);
    expect(showDeskReceipt({ what: "컨디션 한 줄을 지웠어요", onUndo: () => undone++ }, target)).toBe(true);
    expect(got).toEqual(["컨디션 한 줄을 지웠어요"]);
    expect(undone).toBe(1);
    off();
  });
  it("달 줌 렌즈 점: 제곱근 눈금(4~14px), 돈은 만 원 단위 caption", () => {
    expect(magSize(0, 100)).toBe(0);
    expect(magSize(100, 100)).toBe(14);
    expect(magSize(25, 100)).toBe(9);
    expect(magSize(1, 100)).toBe(5);
    expect([710550, 21000, 2900, 300].map(manWon)).toEqual(["71", "2.1", "0.3", "0.1"]);
  });
  it("목차 단 기록 줄은 기록장 리드와 같은 셈(ask)을 쓴다 — 빈 곳이 있으면 「다 적었어요」라 하지 않는다", () => {
    const v = { strip: { gaps: [] } } as unknown as TodayView;
    expect(summariesOf(v, ["아침", "일기"]).lines.records).toBe("아직 아침 · 일기");
    expect(summariesOf(v, []).lines.records).toBe("오늘 다 적었어요");
  });
});

describe("렌즈 모음", () => {
  it("렌즈 폴더가 같은 id 의 기본 렌즈를 이기고, Line 이 없으면 기본 줄, 순서는 order", () => {
    const folder: Record<string, LensModule> = { "../lenses/money/lens.tsx": { default: { ...lens("money", 10), label: "돈(폴더)" } }, "../lenses/coffee/lens.tsx": { default: { ...lens("coffee", 5), Line: undefined as never } } };
    const out = mergeLenses(folder, [lens("money", 10), lens("body", 20)]);
    expect(out.map((l) => `${l.id}:${l.label}`)).toEqual(["coffee:coffee", "money:돈(폴더)", "body:body"]);
    expect(out[0]!.Line).toBe(DefaultLine);
  });
  it("렌즈 폴더에 custom 이 있으면 내가 만든 렌즈 기본꼴을 더하지 않는다", () => {
    const folder: Record<string, LensModule> = { "../lenses/custom/lens.tsx": { default: lens("custom", 100) } };
    expect(mergeLenses(folder, [], [lens("custom-1", 101)]).map((l) => l.id)).toEqual(["custom"]);
    expect(mergeLenses({}, [], [lens("custom-1", 101)]).map((l) => l.id)).toEqual(["custom-1"]);
  });
  it("기본 렌즈 줄: 렌즈 줄 낱말 차례 「돈 · 몸 · 먹은 것 · 글 · 읽은 것 · 사진 · 다닌 곳」(영상 글은 O-39 에 도구로), 보관함은 숨김", () => {
    expect(BASE_LENSES.filter((l) => !l.hidden).map((l) => l.label)).toEqual(["돈", "몸", "먹은 것", "글", "읽은 것", "사진", "다닌 곳"]);
    expect(BASE_LENSES.some((l) => l.id === "seen")).toBe(false);
    expect(BASE_LENSES.find((l) => l.id === "vault")!.hidden).toBe(true);
  });
});

describe("그림", () => {
  it("장부 첫 그림: 앱 격자 없이 「← 대시보드」 + 「날 · 주 · 달 · 해」(전부 — O-64) + 낱말 렌즈 줄(전부·돈·…·+·보관함), 첫 지면은 오늘 하루", () => {
    const h = renderToStaticMarkup(<RecordsBook path={[]} now={Date.parse("2026-12-09T10:00:00")} />);
    const t = text(h);
    expect(h).toContain('href="#/records">← 대시보드');
    expect(t).toMatch(/날 · 주 · 달 · 해/);
    expect(h).toContain('data-period="day"');
    expect(t).toContain("12월 9일 수");
    expect(t).toContain("2026 · 오늘");
    expect(t).toContain("← 8일 화");
    expect(t).toContain("날짜 고르기");
    expect(t).not.toContain("오늘로");
    expect(t).toContain("흐름으로 보기");
    const rail = [...h.matchAll(/role="tab"[^>]*>([^<]+)</g)].map((m) => m[1]);
    expect(rail.slice(0, 3)).toEqual(["전부", "돈", "몸"]);
    expect(rail.slice(-2)).toEqual(["+", "보관함"]);
    expect(t).not.toContain("앱");
    expect(h).not.toContain("d-card");
  });
  it("렌즈를 고르면 예전 그대로 「날 · 달 · 해」 + 렌즈 흐름, 전부 흐름 주소는 예전 「오늘 n줄」 표제", () => {
    const money = text(renderToStaticMarkup(<RecordsBook path={["money"]} now={Date.parse("2026-12-09T10:00:00")} />));
    expect(money).toMatch(/날 · 달 · 해/);
    expect(money).not.toMatch(/날 · 주/);
    const flow = renderToStaticMarkup(<RecordsBook path={["all", "flow"]} now={Date.parse("2026-12-09T10:00:00")} />);
    expect(flow).not.toContain('data-period="day"');
    expect(text(flow)).toMatch(/날 · 주 · 달 · 해/);
  });
  it("주·달·해 지면 표제: 「12월 7일 – 13일」·「12월」·「2026」 + 앞뒤 낱말, 앞날로는 가지 않는다", () => {
    const now = Date.parse("2026-12-09T10:00:00");
    const w = text(renderToStaticMarkup(<RecordsBook path={["all", "week"]} now={now} />));
    expect(w).toContain("12월 7일 – 13일");
    expect(w).toContain("2026 · 이번 주");
    expect(w).toContain("← 지난주");
    expect(w).not.toContain("다음 주 →");
    const past = text(renderToStaticMarkup(<RecordsBook path={["all", "week", "2026-11-25"]} now={now} />));
    expect(past).toContain("11월 23일 – 29일");
    expect(past).toContain("다음 주 →");
    expect(past).toContain("이번 주로");
    const m = text(renderToStaticMarkup(<RecordsBook path={["all", "month", "2026-11"]} now={now} />));
    expect(m).toContain("← 10월");
    expect(m).toContain("12월 →");
    const y = renderToStaticMarkup(<RecordsBook path={["all", "year"]} now={now} />);
    expect(y).toContain('data-period="year"');
    expect(text(y)).toContain("올해");
  });
  it("날 머리: 명조 「12월 8일 화」 + 오른쪽 요약, 오늘은 인주 점", () => {
    const h = renderToStaticMarkup(<DayHead date="2026-12-08" today summary="지출 34,500 · 달리기" />);
    expect(text(h)).toContain("12월 8일 화");
    expect(text(h)).toContain("지출 34,500 · 달리기");
    expect(h).toContain("book-day__now");
  });
  it("기본 줄: 눈썹 낱말 + 내용 + caption + 오른쪽 숫자(수입은 솔)", () => {
    const h = renderToStaticMarkup(<DefaultLine entry={E("ledger:1", "money", "d", "08:30", { title: "지하철", amount: 2900, raw: { sub: "교통 · 신용카드" } })} />);
    expect(text(h)).toBe("지하철 교통 · 신용카드 2,900");
    const inc = renderToStaticMarkup(<DefaultLine entry={E("ledger:2", "money", "d", undefined, { title: "월급", raw: { trail: "+3,000,000", tone: "in" } })} />);
    expect(inc).toContain("book-line__trail--in");
    expect(renderToStaticMarkup(<DefaultLine entry={E("meal:1", "food", "d", undefined, { title: "김치찌개", raw: { kicker: "점심" } })} />)).toContain("book-line__kicker");
  });
  it("달 줌: 7열 격자에 날짜 숫자와 결 점, 일정 한 줄, 오늘 표시", () => {
    const L = BASE_LENSES;
    const es = [E("ledger:1", "money", "2026-12-08"), E("meal:1", "food", "2026-12-08"), E("diary:1", "words", "2026-12-03")];
    const h = renderToStaticMarkup(<ZoomMonth month="2026-12" entries={es} events={[{ date: "2026-12-09", title: "치과 정기 검진" }]} lens={null} lenses={L} today="2026-12-09" onPickDay={() => {}} />);
    expect((h.match(/role="gridcell"/g) ?? []).length).toBe(31);
    expect(text(h)).toContain("월 화 수 목 금 토 일");
    expect((h.match(/book-month__dot/g) ?? []).length).toBe(3);
    expect(h).toContain("치과 정기 검진");
    expect(h).toContain("book-month__cell--today");
    expect(text(h)).toContain("기록한 날 2일 · 3줄");
  });
  it("달 줌 일정(J3-4): 일정이 여럿인 날은 첫 일정 + 「+2」, 종일 일정이 먼저, 글 폭 어림값을 칸에 넘긴다", () => {
    const evs = [
      { date: "2026-12-09", title: "크루 저녁", time: "19:00" },
      { date: "2026-12-09", title: "도윤 결혼식" },
      { date: "2026-12-09", title: "치과", time: "10:00" },
      { date: "2026-12-10", title: "영화" },
    ];
    const h = renderToStaticMarkup(<ZoomMonth month="2026-12" entries={[]} events={evs} lens={null} lenses={BASE_LENSES} today="2026-12-09" onPickDay={() => {}} />);
    expect((h.match(/class="book-month__more"/g) ?? []).length).toBe(1);
    expect(h).toContain(">+2</span>");
    expect(h.match(/class="book-month__ev"[^>]*>([^<]*)</g)?.map((x) => x.replace(/^.*>|<$/g, ""))).toEqual(["도윤 결혼식", "영화"]);
    expect(h).toContain(`--ev-w:${textEm("도윤 결혼식")}em`);
    expect(h).toContain("일정 도윤 결혼식, 치과, 크루 저녁");
    expect(sortEvents(evs.slice(0, 3)).map((x) => x.title)).toEqual(["도윤 결혼식", "치과", "크루 저녁"]);
  });
  it("달 줌 일정 글 폭 어림(J3-4): 한글 0.85em, 대문자 0.68em, 빈칸 0.24em", () => {
    expect(textEm("영화")).toBe(1.7);
    expect(textEm("OTTO 데모")).toBe(4.66);
    expect(textEm("")).toBe(0);
  });
  it("달 줌 조용한 주(J3-4): 일정도 기록도 없는 주만 --quiet, 빈 칸은 셈에서 뺀다", () => {
    const busy = new Set(["2027-01-01", "2027-01-06"]);
    const cells = monthGrid("2027-01");
    expect(quietWeeks(cells, (d) => busy.has(d))).toEqual([false, false, true, true, true]);
    const h = renderToStaticMarkup(<ZoomMonth month="2027-01" entries={[E("a", "money", "2027-01-01")]} events={[{ date: "2027-01-06", title: "건강 검진" }]} lens={null} lenses={BASE_LENSES} today="2026-12-09" onPickDay={() => {}} />);
    expect((h.match(/book-month__cell--quiet/g) ?? []).length).toBe(21);
  });
  it("달 줌 폰 일정(J4-5): 칸에는 가로선 + 여럿이면 숫자, 아래 「이 달 일정」 목록에 제목 온전히(날짜 순·종일 먼저), 날짜는 그날 첫 줄에만", () => {
    const evs = [
      { date: "2026-12-11", title: "도윤 결혼식", time: "13:00" },
      { date: "2026-12-09", title: "크루 저녁", time: "19:00" },
      { date: "2026-12-09", title: "디자인 리뷰" },
      { date: "2026-11-30", title: "지난달 일정" },
    ];
    const picked: string[] = [];
    const h = renderToStaticMarkup(<ZoomMonth month="2026-12" entries={[]} events={evs} lens={null} lenses={BASE_LENSES} today="2026-12-09" onPickDay={(d) => picked.push(d)} />);
    expect((h.match(/class="book-month__tick"/g) ?? []).length).toBe(2);
    expect(h.match(/class="book-month__tick-n">(\d+)</g)).toEqual([`class="book-month__tick-n">2<`]);
    expect(h.match(/class="book-month__aev-t">([^<]*)</g)?.map((x) => x.replace(/^.*>|<$/g, ""))).toEqual(["디자인 리뷰", "크루 저녁", "도윤 결혼식"]);
    expect(h.match(/class="book-month__aev-time">([^<]*)</g)?.map((x) => x.replace(/^.*>|<$/g, ""))).toEqual(["종일", "19:00", "13:00"]);
    expect((h.match(/class="book-month__adate-n"/g) ?? []).length).toBe(2);
    expect(h).toContain("book-month__aday book-month__aday--today");
    expect(h).toContain(`aria-label="12월 11일 금 · 일정 1"`);
    expect(h).not.toContain("지난달 일정");
    const none = renderToStaticMarkup(<ZoomMonth month="2026-12" entries={[]} events={[]} lens={null} lenses={BASE_LENSES} today="2026-12-09" onPickDay={() => {}} />);
    expect(none).not.toContain("book-month__agenda");
    const one = renderToStaticMarkup(<MonthAgenda month="2026-12" events={[evs[0]!]} today="2026-12-09" onPickDay={() => {}} />);
    expect(text(one)).toBe("이 달 일정 11 금 도윤 결혼식 13:00");
  });
  it("달 줌 CSS(J4-5): 폰은 칸 안 일정 글을 숨기고 가로선·목록, 넓은 화면은 칸 안 글(페이드)만 — 목록 없음", () => {
    const css = readFileSync(join(import.meta.dirname, "zoom-month.css"), "utf8");
    const book = readFileSync(join(import.meta.dirname, "book.css"), "utf8");
    expect(book).not.toMatch(/\.book-month/);
    const phone = css.match(/@media \(max-width: 1099px\) \{([\s\S]*?)\n\}/)?.[1] ?? "";
    expect(phone).toMatch(/\.book-month__evs \{\s*display: none;/);
    expect(phone).toMatch(/\.book-month__tick \{\s*display: flex;/);
    expect(phone).toMatch(/\.book-month__cell--quiet \{\s*min-height: 0;/);
    const wide = css.match(/@media \(min-width: 1100px\) \{([\s\S]*?)\n\}/)?.[1] ?? "";
    expect(wide).toMatch(/\.book-month__agenda \{\s*display: none;/);
    expect(css.match(/\.book-month__tick \{[^}]*\}/)?.[0]).toMatch(/display: none/);
    expect(css.match(/\.book-month__tick \{[^}]*\}/)?.[0]).toMatch(/margin-top: auto/);
    expect(css.match(/\.book-month__tick-line \{[^}]*\}/)?.[0]).toMatch(/background: var\(--ink-3\)/);
    expect(css.match(/\.book-month__aday-btn \{[^}]*\}/)?.[0]).toMatch(/min-height: 44px/);
    const ev = css.match(/\.book-month__ev \{[^}]*\}/)?.[0] ?? "";
    expect(ev).toMatch(/word-break: break-all/);
    expect(ev).toMatch(/--fade: clamp\(0px, \(var\(--ev-w, 0px\) - 100%\) \* 1000/);
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/font-weight:\s*(7|8|9)00/);
  });
  it("해 줌: 12달 줄 × 31칸 점(한 해가 한 화면), 앞날은 비운 고리", () => {
    const h = renderToStaticMarkup(<ZoomYear year="2026" entries={[E("a", "money", "2026-03-02")]} lens={null} today="2026-12-09" onPickMonth={() => {}} />);
    expect((h.match(/book-year__row/g) ?? []).length).toBeGreaterThanOrEqual(12);
    expect((h.match(/class="book-year__d[ "]/g) ?? []).length).toBe(12 * 31);
    expect(h).toContain("book-year__d--today");
    expect(h).toContain("book-year__d--future");
  });
  it("갈래 미리보기: 「점심 김치찌개 12,000원」 → 조각 둘(먹은 것 · 점심 김치찌개 / 돈 · 식비 12,000)", () => {
    const h = renderToStaticMarkup(<SplitPreview text="점심 김치찌개 12,000원" />);
    expect((h.match(/book-split__piece"/g) ?? []).length).toBe(2);
    expect(text(h)).toBe("먹은 것 점심 김치찌개 돈 식비 12,000");
    expect(renderToStaticMarkup(<SplitPreview text="오늘 기분 좋음" />)).toBe("");
  });
  it("갈라 넣기 길: 조각마다 OTTO 줄 위로 떠올라 갈라졌다가 제 줄의 내용 칸으로", () => {
    const plan = landPlan({ left: 12, top: 700, width: 366, height: 96 }, [
      { text: "김치찌개", grain: "--grain-money", to: { left: 24, top: 340, width: 342, height: 78 } },
      { text: "점심 김치찌개", grain: "--grain-food", to: { left: 24, top: 418, width: 342, height: 58 } },
    ]);
    expect(plan[0]!.y0).toBeLessThan(700);
    expect(plan[0]!.y0).not.toBe(plan[1]!.y0);
    expect(plan.map((p) => p.x1)).toEqual([82, 82]);
    expect(plan[1]!.delay).toBeGreaterThan(plan[0]!.delay);
  });
});

describe("지운 것·화면 글", () => {
  const dir = import.meta.dirname;
  const src = readdirSync(dir).filter((f) => /\.(tsx?|css)$/.test(f) && !f.includes(".test."));
  it("화면 글에 「앱」이 없다(주석 빼고)", () => {
    const bad = src.filter((f) => /\.tsx?$/.test(f)).flatMap((f) =>
      readFileSync(join(dir, f), "utf8")
        .split("\n")
        .filter((l) => !/^\s*(\/\/|\/\*|\*)/.test(l) && /["'`>][^"'`<]*앱/.test(l))
        .map((l) => `${f}: ${l.trim()}`),
    );
    expect(bad).toEqual([]);
  });
  it("book.css 는 색 값(hex)을 직접 쓰지 않고, 700 굵기가 없다", () => {
    const css = readFileSync(join(dir, "book.css"), "utf8");
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/font-weight:\s*(7|8|9)00/);
  });
  it("대표 자리 위 여백은 book.css 한 곳(--s-5)에서 정하고 첫 자식의 위 여백은 0, 렌즈 대표 자리 뿌리는 위 여백을 따로 두지 않는다(J2-6)", () => {
    const css = readFileSync(join(dir, "book.css"), "utf8");
    expect(css).toMatch(/\.book-top \{\s*padding-top: var\(--s-5\);/);
    expect(css).toMatch(/\.book-top > :first-child \{\s*margin-top: 0;\s*padding-top: 0;/);
    const lensDir = join(dir, "..", "lenses");
    for (const id of readdirSync(lensDir)) {
      const f = join(lensDir, id, "lens.css");
      let lc = "";
      try { lc = readFileSync(f, "utf8"); } catch { continue; }
      const root = lc.match(new RegExp(`\\.[a-z]+-head \\{[^}]*\\}`))?.[0] ?? "";
      expect(root, id).not.toMatch(/(margin|padding)-top|margin:|padding:/);
    }
  });
  it("렌즈 줄(J3-1): 넘친 낱말은 양 끝 여백에서 페이드, 괘선 1px 은 마스크 밖, snap 은 끔, 넓은 단은 틈 16", () => {
    const css = readFileSync(join(dir, "book.css"), "utf8");
    const rule = css.match(/\.book-lenses \.d-rail \{[^}]*\}/)?.[0] ?? "";
    expect(rule).toContain("scroll-snap-type: none");
    expect(rule).toMatch(/mask-image: linear-gradient\(black, black\), linear-gradient\(to right, transparent, black var\(--gutter\), black calc\(100% - var\(--gutter\)\), transparent\)/);
    expect(rule).toMatch(/mask-size: 100% 1px, 100% 100%/);
    expect(css).toMatch(/\.book-lenses \{[^}]*container-type: inline-size/);
    expect(css).toMatch(/@container \(min-width: 560px\) \{\s*\.book-lenses \.d-rail \{\s*gap: var\(--s-4\)/);
  });
  it("방금 넣은 줄이 맨 위면 날 머리 자락을 걷어 물든 바탕이 괘선 바로 아래부터 선다(J3-1)", () => {
    const css = readFileSync(join(dir, "book.css"), "utf8");
    expect(css).toMatch(/\.book-day__head:has\(\+ \.book-rows > \.book-row--fresh:first-child\)::after \{\s*display: none/);
  });
  it("방금 넣은 줄의 괘선은 본문 단 폭 그대로, 물든 바탕만 box-shadow 로 좌우 12px(J3-1 다듬기)", () => {
    const css = readFileSync(join(dir, "book.css"), "utf8");
    const rule = css.match(/\.book-row\.book-row--fresh \{[^}]*\}/)?.[0] ?? "";
    expect(rule).toContain("animation-name: book-row-wash");
    expect(rule).not.toMatch(/margin|padding/);
    expect(css).toMatch(/@keyframes book-row-wash \{[\s\S]*?box-shadow: calc\(-1 \* var\(--s-3\)\) 0 0 var\(--seal-wash\), var\(--s-3\) 0 0 var\(--seal-wash\)/);
  });
  it("방금 넣은 줄 표시(book-row--fresh)는 6초 뒤 풀린다 — 다른 상태가 바뀌어도 타이머가 지워지지 않는다(J3-1 다듬기)", async () => {
    vi.useFakeTimers();
    const dom = installMiniDom();
    try {
      let bump = () => {};
      function Host() {
        const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set(["money:1"]));
        const [, setN] = useState(0);
        bump = () => setN((n) => n + 1);
        useFreshFade(fresh, setFresh);
        return <li className={`book-row${fresh.has("money:1") ? " d-fresh book-row--fresh" : ""}`} />;
      }
      const root = createRoot(dom.doc.body as unknown as HTMLElement);
      await act(async () => root.render(<Host />));
      const li = () => (dom.doc.body as unknown as MiniElement).childNodes[0] as MiniElement;
      expect(li().className).toContain("book-row--fresh");
      await act(async () => bump());
      await act(async () => void vi.advanceTimersByTime(FRESH_MS - 1));
      expect(li().className).toContain("book-row--fresh");
      await act(async () => void vi.advanceTimersByTime(1));
      expect(li().className).toBe("book-row");
      await act(async () => root.unmount());
    } finally {
      dom.restore();
      vi.useRealTimers();
    }
  });
  it("붙은 날 머리 아래에 종이 자락이 있어 줄 괘선이 먹 괘선과 두 줄로 겹쳐 보이지 않는다(J2-6)", () => {
    const css = readFileSync(join(dir, "book.css"), "utf8");
    expect(css).toMatch(/\.book-day__head::after[\s\S]*?top: calc\(100% \+ 1px\)/);
    expect(css).toMatch(/@container scroll-state\(stuck: top\)/);
  });
  it("폰: 상태 점 자리(44)는 머리 줄에만 — 본문은 좌우 여백 24 로 같고 달 눈금은 오른쪽 여백 24 안(J5-3, 머리 줄 비움 44 는 O-49)", () => {
    const css = readFileSync(join(dir, "book.css"), "utf8");
    expect(css).toMatch(/\.shell\[data-tab\] \.shell-screen > \.tabscreen\.tabscreen--records:has\(> \.book\) \{\s*padding-right: 0;/);
    expect(css).toMatch(/\.shell:not\(\[data-layout="mid"\]\):not\(\[data-layout="wide"\]\) \.book-head__top \{\s*(\/\*[^*]*\*\/\s*)?padding-right: var\(--hit\);/);
    const scale = css.match(/\.book-scale \{[^}]*\}/)?.[0] ?? "";
    expect(scale).toMatch(/right: calc\(-1 \* var\(--gutter\)\)/);
    expect(scale).toMatch(/width: var\(--gutter\)/);
  });
  it("본문 단 1100 넘음: 대표 자리 왼 단 sticky · 흐름 오른 단, 최대 1180, 달·해 줌은 한 단 전폭(J5-3)", () => {
    const css = readFileSync(join(dir, "book.css"), "utf8");
    // 여백 단 있음 232+1100+360 → 1693, 없음 232+1100 → 1333
    expect(css).toMatch(/@media \(min-width: 1333px\) \{\s*\.shell\[data-layout="wide"\]:not\(\[data-margin\]\) \{\s*--book-split: grid;/);
    expect(css).toMatch(/@media \(min-width: 1693px\) \{\s*\.shell\[data-layout="wide"\]\[data-margin\] \{\s*--book-split: grid;/);
    expect(css.match(/--book-split-max: calc\(1180px \+ 2 \* var\(--s-8\)\);/g)?.length).toBe(2);
    const page = css.match(/\.d-page\.book:has\(> \.book-top\) \{[^}]*\}/)?.[0] ?? "";
    expect(page).toContain("display: var(--book-split, block)");
    expect(page).toContain("max-width: var(--book-split-max, calc(var(--measure) + 2 * var(--gutter)))");
    expect(css).toMatch(/\.d-page\.book:has\(> \.book-top\) > \.book-lenses \{\s*grid-column: 1 \/ -1;\s*grid-row: 2;/);
    const top = css.match(/\.d-page\.book:has\(> \.book-top\) > \.book-top \{[^}]*\}/)?.[0] ?? "";
    expect(top).toContain("grid-column: 1;");
    expect(top).toContain("position: var(--book-split-stick, static)");
    expect(top).toContain("top: 45px");
    expect(css).toMatch(/\.d-page\.book:is\(\.book--month, \.book--year\):has\(> \.book-top\) > \*,[^{]*\{\s*grid-column: 1 \/ -1;/);
    // container-type 을 지면에 두지 않는다(고정 위치 문지름 글자·영수증의 기준 상자)
    expect(css).not.toMatch(/\.d-page\.book[^{]*\{[^}]*container-type/);
  });
  it("여백 단을 접은 두 단: 왼 단 높이에서 떠 있는 데스크만큼 뺀다 — 여백 단이 있으면 그대로(J5-3 다듬기)", () => {
    const css = readFileSync(join(dir, "book.css"), "utf8");
    const closed = css.match(/\.shell\[data-layout="wide"\]:not\(\[data-margin\]\) \{[^}]*\}/)?.[0] ?? "";
    expect(closed).toContain("--book-split-maxh: calc(100dvh - 45px - var(--desk-h, 116px) - env(safe-area-inset-bottom) - var(--s-5));");
    const open = css.match(/\.shell\[data-layout="wide"\]\[data-margin\] \{[^}]*\}/)?.[0] ?? "";
    expect(open).toContain("--book-split-maxh: calc(100dvh - 45px);");
  });
  it("왼 단 아래 끝 24px 은 종이로 걷히고 같은 만큼 안쪽 여백 — 두 단일 때만(J5-3 다듬기)", () => {
    const css = readFileSync(join(dir, "book.css"), "utf8");
    expect(css.match(/--book-split-fade: linear-gradient\(black calc\(100% - var\(--s-5\)\), transparent\);/g)?.length).toBe(2);
    expect(css.match(/--book-split-fadepad: var\(--s-5\);/g)?.length).toBe(2);
    const top = css.match(/\.d-page\.book:has\(> \.book-top\) > \.book-top \{[^}]*\}/)?.[0] ?? "";
    expect(top).toContain("mask-image: var(--book-split-fade, none)");
    expect(top).toContain("padding-bottom: var(--book-split-fadepad, 0px)");
  });
  it("흐름이 없는 렌즈·지난 날은 가르지 않는다 — 가운데 한 단 640, 머리·렌즈 줄만 가로지름(J5-3 다듬기)", () => {
    const css = readFileSync(join(dir, "book.css"), "utf8");
    const span = /\.d-page\.book:is\(\.book--month, \.book--year\):has\(> \.book-top\) > \*,\s*\.d-page\.book:has\(> \.book-top--past\) > \*,\s*\.d-page\.book\.book--day:has\(> \.book-top\):not\(:has\(> \.book-flow\)\) > \* \{\s*grid-column: 1 \/ -1;/;
    expect(css).toMatch(span);
    expect(css).toMatch(/\.d-page\.book:has\(> \.book-top--past\) > \.book-top--past \{\s*grid-column: 1 \/ -1;\s*justify-self: center;\s*width: 100%;\s*max-width: var\(--measure\);/);
    expect(css).toMatch(/\.d-page\.book:has\(> \.book-top--past\) > \.book-flow,\s*\.d-page\.book\.book--day:has\(> \.book-top\):not\(:has\(> \.book-flow\)\) > :not\(\.book-head, \.book-lenses\) \{\s*justify-self: center;\s*width: 100%;\s*max-width: var\(--measure\);/);
    // 이번 달 한눈은 두 단일 때만 보인다
    expect(css).toMatch(/\.book-glance \{\s*display: var\(--book-split-on, none\);/);
  });
  it("전부 렌즈의 이번 달 한눈: 월요일 시작 7열, 기록한 날·줄 수, 오늘은 인주, 앞날은 누를 수 없다(J5-3 다듬기)", () => {
    const es = [E("a", "money", "2026-12-01", "09:00"), E("b", "food", "2026-12-01", "12:00"), E("c", "body", "2026-12-08", "07:00"), E("d", "money", "2026-11-30", "09:00")];
    expect(glanceSum("2026-12", es)).toEqual({ days: 2, lines: 3 });
    const h = renderToStaticMarkup(<MonthGlance month="2026-12" entries={es} today="2026-12-09" onPickMonth={() => {}} onPickDay={() => {}} />);
    expect(text(h)).toContain("12월 기록한 날 2일 · 3줄");
    expect((h.match(/book-glance__wd"/g) ?? []).length).toBe(7);
    expect((h.match(/class="book-glance__day/g) ?? []).length).toBe(31);
    expect((h.match(/book-year__d--today/g) ?? []).length).toBe(1);
    expect((h.match(/disabled=""/g) ?? []).length).toBe(22);
    expect(h).toContain('aria-label="1일 · 2줄"');
  });
  it("낡은 기록 화면(space·kit·record-list·app-flow·apps·line-input·records-space.css·캘린더 화면)은 지웠다", () => {
    const rec = readdirSync(join(dir, ".."));
    for (const f of ["space.tsx", "kit.tsx", "record-list.tsx", "app-flow.ts", "apps.ts", "line-input.tsx", "records-space.css"]) expect(rec).not.toContain(f);
    expect(readdirSync(join(dir, "..", "calendar"))).not.toContain("calendar-app.tsx");
  });
});

describe("달 눈금 — 폰(O-48)", () => {
  it("폰은 달 눈금을 숨긴다(24×36 칸은 누름 칸 44 를 못 지킨다 — 달로 뛰기는 「달」 줌)", () => {
    const css = readFileSync(join(import.meta.dirname, "book.css"), "utf8");
    expect(css).toMatch(/\.shell\[data-layout="phone"\] \.book-flow__scale \{\s*display: none;/);
  });
});

