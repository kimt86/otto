// 돈 렌즈 시험(D2-4). U37b·G1-3 가계부 셈 시험을 옮기고(이체는 지출·수입 합에 넣지 않는다 — 지킴), 새 대표 자리·줄·고치기를 본다.
// apps/web 시험에는 DOM 이 없어 몸은 정적 그림(renderToStaticMarkup)으로, 쓰기는 가짜 API(test-fake-api.ts)로 본다. 자료는 모두 지어낸 것.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Row } from "../../model.ts";
import { installFakeApi } from "../../test-fake-api.ts";
import { changedFields, latestDate, listRows, PAGE_LIMIT, patchChanged, sameDayTime } from "../kit/data.ts";
import { RowExpand } from "../../book/row-expand.tsx";
import { LineEditor, moveDate, scheduleDelete } from "../kit/editor.tsx";
import lens, { barCeiling, cutNote, figureEm, loadMoney, monthSwipe, MoneyBars, MoneyEditor, MoneyHeadBody, MoneyLine, moneyDayValue, moneyEntry } from "./lens.tsx";
import {
  accountBalances,
  amountText,
  changeOver,
  compareLine,
  dayTotal,
  deltaText,
  groupByDay,
  inMonth,
  monthlyBalances,
  monthlyFlows,
  moneySub,
  netSeries,
  openMonth,
  shiftMonth,
  shortWon,
  signed,
  spendByCategory,
  spendByDay,
  splitBySign,
  topCategories,
  totals,
  won,
} from "./model.ts";

afterEach(() => vi.unstubAllGlobals());

let n = 0;
const L = (date: string, kind: string, amount: number, o: Record<string, unknown> = {}): Row => ({
  id: String(++n),
  values: { date, kind, amount, category: null, method: null, memo: null, note: null, ...o },
  problems: [],
  sourceLineId: null,
  createdAt: null,
  updatedAt: null,
});
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
const writes = (api: ReturnType<typeof installFakeApi>) => api.calls.filter((c) => c.method !== "GET");

describe("돈 셈(U37b·G1-3 에서 옮김)", () => {
  const rows = [
    L("2026-12-08", "expense", 12000, { category: "식비", memo: "김치찌개" }),
    L("2026-12-08", "expense", 3000, { category: "교통", memo: "버스" }),
    L("2026-12-05", "income", 50000, { category: "기타 수입", memo: "용돈" }),
    L("2026-12-03", "transfer", 100000, { category: "적금 통장", method: "은행 통장", memo: "적금" }),
    L("2026-11-20", "expense", 8000, { category: "식비" }),
  ];
  it("이체·적금은 지출·수입 합에 섞이지 않는다(지금 규칙 유지) — 달 합·날짜별 막대·분류별·그날 농담 모두", () => {
    const dec = inMonth(rows, "2026-12");
    expect(totals(dec)).toEqual({ out: 15000, in: 50000, net: 35000 });
    expect(spendByCategory(dec)).toEqual([["식비", 12000], ["교통", 3000]]);
    const byDay = spendByDay(rows, "2026-12");
    expect(byDay).toHaveLength(31);
    expect(byDay[2]).toBe(0); // 12.3 적금 이체
    expect(byDay[7]).toBe(15000);
    expect(moneyDayValue(rows.filter((r) => r.values.date === "2026-12-03").map(moneyEntry))).toBe(0);
    expect(dayTotal([dec[3]!])).toBeNull();
  });
  it("날짜 묶기·부호·금액 글·줄 아래 글(이체는 보낸 곳 → 받은 곳)", () => {
    expect(groupByDay(inMonth(rows, "2026-12")).map(([d]) => d)).toEqual(["2026-12-08", "2026-12-05", "2026-12-03"]);
    expect(won(-3000)).toBe("−3,000원");
    expect(signed(rows[0]!)).toBe("−12,000원");
    expect(amountText(rows[0]!)).toBe("12,000");
    expect(amountText(rows[2]!)).toBe("+50,000");
    expect(moneySub(rows[3]!)).toBe("이체 · 은행 통장 → 적금 통장");
    expect(moneySub(L("2026-12-01", "expense", 1, { category: "식비", method: "현금" }))).toBe("식비 · 현금");
  });
  it("달: 이번 달에 거래가 없으면 마지막 거래 달, 달 넘기기는 해를 넘는다", () => {
    expect(openMonth(rows, "2026-12-20")).toBe("2026-12");
    expect(openMonth(rows, "2027-02-01")).toBe("2026-12");
    expect(openMonth([], "2027-02-01")).toBe("2027-02");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
  });
  it("지난달 대비: 이번 달은 같은 날까지끼리, 지난 달은 달 전체끼리, 만 원 안쪽은 비슷함, 앞 달이 비면 없음", () => {
    const r = [L("2026-11-03", "expense", 100000), L("2026-11-25", "expense", 500000), L("2026-12-02", "expense", 20000)];
    expect(compareLine(r, "2026-12", "2026-12-09")).toEqual({ text: "지난달 이맘때보다 8만 적음", diff: -80000 });
    expect(compareLine(r, "2026-11", "2026-12-09")).toBeNull();
    expect(compareLine([...r, L("2026-10-01", "expense", 590000)], "2026-11", "2026-12-09")?.text).toBe("10월보다 1만 많음");
    expect(compareLine([L("2026-11-01", "expense", 5000), L("2026-12-01", "expense", 9000)], "2026-12", "2026-12-09")?.text).toBe("지난달 이맘때와 비슷함");
  });
  it("분류는 큰 것부터 여섯, 넘으면 다섯 + 「그 밖」", () => {
    const many = ["가", "나", "다", "라", "마", "바", "사"].map((c, i) => L("2026-12-01", "expense", 70 - i * 10, { category: c }));
    expect(topCategories(many).map(([c]) => c)).toEqual(["가", "나", "다", "라", "마", "그 밖"]);
    expect(topCategories(many).at(-1)![1]).toBe(20 + 10 + 0);
  });
  it("계정 잔액: 수입 + · 지출 − · 이체는 받는 쪽 + 보내는 쪽 −, 자본·범주는 계정 아님, 부호로 자산·부채", () => {
    const r = [L("2026-10-01", "income", 100, { category: "월급", method: "A" }), L("2026-10-02", "expense", 30, { category: "식비", method: "A" }), L("2026-10-03", "transfer", 50, { category: "B", method: "A" })];
    expect(Object.fromEntries(accountBalances(r))).toEqual({ A: 20, B: 50 });
    expect(totals(r)).toEqual({ out: 30, in: 100, net: 70 });
    expect(accountBalances([L("2026-10-01", "transfer", 5000, { category: "통장", method: "기초 잔액" }), L("2026-10-03", "transfer", 100, { category: "통장", method: "식비" }), L("2026-10-02", "expense", 300, { category: "식비", method: "통장" })])).toEqual([["통장", 4800]]);
    const s = splitBySign([["통장", 1000], ["카드", -300], ["지갑", 0], ["적금", 500]]);
    expect([s.assetSum, s.debtSum, s.net]).toEqual([1500, 300, 1200]);
  });
  it("달 끝 잔액·순자산 추이·짧은 돈·달별 흐름(이체 빠짐)", () => {
    const r = [L("2026-01-05", "income", 1_000_000, { category: "월급", method: "통장" }), L("2026-01-10", "expense", 10_000, { category: "식비", method: "카드" }), L("2026-03-25", "transfer", 10_000, { category: "카드", method: "통장" })];
    const mb = monthlyBalances(r, "2026-04");
    expect(mb.months).toEqual(["2026-01", "2026-02", "2026-03", "2026-04"]);
    expect(netSeries(mb)).toEqual([990_000, 990_000, 990_000, 990_000]);
    expect(changeOver([1, 2, 5], 2, 0)).toBe(4);
    expect(deltaText(-5_080_000)).toBe("−508만");
    expect(shortWon(719373556)).toBe("7.19억");
    expect(monthlyFlows(r, "2026-03").map((f) => [f.month, f.out, f.in])).toEqual([["2026-01", 10_000, 1_000_000], ["2026-02", 0, 0], ["2026-03", 0, 0]]);
  });
});

describe("돈 렌즈 — 대표 자리", () => {
  const rows = [
    L("2026-12-01", "expense", 650000, { category: "주거·통신", memo: "월세" }),
    L("2026-12-02", "expense", 12000, { category: "식비", memo: "점심" }),
    L("2026-12-08", "expense", 9000, { category: "교통", memo: "택시" }),
    L("2026-12-09", "expense", 4500, { category: "식비", memo: "커피" }),
    L("2026-12-05", "income", 3_200_000, { category: "월급", method: "은행 통장" }),
    L("2026-12-03", "transfer", 500000, { category: "적금 통장", method: "은행 통장" }),
    L("2026-11-04", "expense", 80000, { category: "식비" }),
  ];
  const h = renderToStaticMarkup(<MoneyHeadBody rows={rows} month="2026-12" today="2026-12-09" view="flow" />);
  it("72px 지출 숫자(numeral-xl) 하나 — 이체·수입을 뺀 이번 달 지출", () => {
    expect(h.match(/t-numeral-xl/g)).toHaveLength(1);
    expect(h).toContain('aria-label="12월 지출 675,500원"');
    expect(text(h)).toContain("지난달 이맘때보다 60만 많음");
    expect(text(h)).toContain("이체 1건은 셈에서 뺐어요");
  });
  it("날짜별 막대: 오늘(9일)만 인주, 지나지 않은 날은 바닥 점, 월세처럼 튀는 날은 잘라 caption 으로", () => {
    expect(h.match(/money-bars__bar--today/g)).toHaveLength(1);
    expect(h.match(/money-bars__nil--ahead/g)).toHaveLength(22);
    expect(text(h)).toContain("1일 650,000원은 줄여 그렸어요");
    expect(text(h)).not.toContain("잘린 막대");
    expect(cutNote([0, 14], [710550, ...Array(13).fill(0), 900000])).toBe("1일 710,550원 · 15일 900,000원은 줄여 그렸어요");
    expect(text(h)).toContain("오늘");
    expect(barCeiling([0, 10, 12, 9, 11, 500]).cut).toEqual([5]);
    expect(barCeiling([10, 20, 30]).cut).toEqual([]);
  });
  it("분류별 낱말 + 숫자 + 진척 선, 달 넘기기 낱말(다음 달은 미래라 꺼짐), 흐름 · 자산 낱말 전환", () => {
    expect(h.match(/money-cats__row/g)).toHaveLength(3);
    expect(h.match(/role="progressbar"/g)).toHaveLength(3);
    expect(text(h)).toContain("← 11월");
    expect(h).toMatch(/<button[^>]*disabled=""[^>]*aria-label="1월 보기"/);
    expect(h).toContain('aria-pressed="true"><span class="d-word__text">흐름');
  });
  it("버린 꼴이 없다: 지출·수입·차이 상자 셋, 알약 탭, 떠 있는 둥근 + 단추, 「거래 · 자산」 탭", () => {
    expect(text(h)).not.toContain("차이");
    expect(h).not.toMatch(/kpi|segment|pill|fab|role="tab"/i);
    expect(text(h)).not.toMatch(/\+\s*$/);
  });
  it("자산 보기: 순자산 큰 숫자 + 계정 표(괘선만) — 가진 것·갚을 것", () => {
    const a = renderToStaticMarkup(<MoneyHeadBody rows={[...rows, L("2026-12-04", "expense", 1000, { method: "신용카드" })]} month="2026-12" today="2026-12-09" view="assets" />);
    expect(a).toContain("t-numeral-xl");
    expect(text(a)).toContain("가진 것");
    expect(text(a)).toContain("적금 통장 500,000");
    expect(text(a)).toContain("갚을 것");
    expect(text(a)).toContain("신용카드 1,000");
    expect(text(a)).toContain("거래에서 센 잔액이에요.");
    expect(text(a)).not.toContain("곧 계정");
  });
  it("큰 숫자는 읽는 폭에 맞춰 줄인다 — 숫자 폭(--fig-em)을 흐름·자산 모두에 싣는다(8~10자리)", () => {
    expect([figureEm("853,900"), figureEm("1,767,150"), figureEm("13,176,878"), figureEm("−22,517,450")]).toEqual([4.01, 4.39, 5.02, 5.82]);
    // 390px 폰 읽는 폭 282px − 단위 24px = 258px: 다섯 자리는 72px 그대로, 여섯 자리 64px, 여덟 자리 51px, 열 자리 40px
    const px = (t: string) => Math.min(72, 258 / figureEm(t));
    expect(px("85,390")).toBe(72);
    expect(Math.round(px("853,900"))).toBe(64);
    expect(Math.round(px("13,176,878"))).toBe(51);
    expect(Math.round(px("1,317,687,800"))).toBe(40);
    const big = (amount: number) => renderToStaticMarkup(<MoneyHeadBody rows={[L("2026-12-02", "expense", amount, { category: "주거·통신" })]} month="2026-12" today="2026-12-09" view="flow" />);
    expect(big(13_176_878)).toContain("--fig-em:5.02");
    expect(big(131_768_780)).toContain("--fig-em:5.65");
    expect(big(1_317_687_800)).toContain("--fig-em:6.51");
    const assets = (amount: number) => renderToStaticMarkup(<MoneyHeadBody rows={[L("2026-10-01", "transfer", amount, { category: "은행 통장", method: "기초 잔액" })]} month="2026-12" today="2026-12-09" view="assets" />);
    expect(assets(22_517_450)).toContain("--fig-em:5.26");
    expect(assets(222_517_450)).toContain("--fig-em:5.89");
    expect(assets(2_225_174_500)).toContain("--fig-em:6.75");
  });
  it("좌우 밀기: 한 번 만든 밀기로 누름 → 여러 번 움직임 → 놓기면 달이 바뀌고 밀린 거리는 0 으로 돌아온다", () => {
    const xs: number[] = [];
    const went: string[] = [];
    let month = "2026-12";
    const read = () => ({ view: "flow" as const, month, width: 390, go: (m: string) => (went.push(m), (month = m)) });
    const d = monthSwipe(read, (x) => xs.push(x));
    const p = (x: number) => ({ clientX: x, clientY: 400, pointerId: 1 });
    d.onPointerDown({ ...p(60), button: 0 });
    for (const x of [80, 120, 180, 240, 320]) d.onPointerMove(p(x));
    d.onPointerUp(p(320));
    expect(went).toEqual(["2026-11"]);
    expect(xs.length).toBeGreaterThan(2);
    expect(xs.at(-1)).toBe(0);
    // 같은 밀기로 다시(왼쪽 → 다음 달), 짧게 밀면 안 넘기고 0 으로
    d.onPointerDown({ ...p(320), button: 0 });
    for (const x of [300, 200, 100, 40]) d.onPointerMove(p(x));
    d.onPointerUp(p(40));
    expect(went).toEqual(["2026-11", "2026-12"]);
    d.onPointerDown({ ...p(200), button: 0 });
    d.onPointerMove(p(215));
    d.onPointerUp(p(216));
    expect(xs.at(-1)).toBe(0);
    expect(went).toHaveLength(2);
    // 자산 보기에서는 달을 넘기지 않는다
    const a = monthSwipe(() => ({ ...read(), view: "assets" as const }), (x) => xs.push(x));
    a.onPointerDown({ ...p(60), button: 0 });
    for (const x of [100, 200, 320]) a.onPointerMove(p(x));
    a.onPointerUp(p(320));
    expect(went).toHaveLength(2);
    expect(xs.at(-1)).toBe(0);
  });
  it("막대는 SVG 하나에 날마다 하나", () => {
    const b = renderToStaticMarkup(<MoneyBars data={[1, 2, 3]} label="시험" />);
    expect(b.match(/<rect class="money-bars__bar/g)).toHaveLength(3);
  });
});

describe("돈 렌즈 — 줄의 시각(C1-3)", () => {
  const at = (y: number, m: number, d: number, h: number, mi: number) => new Date(y, m - 1, d, h, mi).toISOString();
  it("오늘 적은 줄은 만든 시각이 그대로, 가져온 줄(만든 날 ≠ 기록 날)은 시각이 없다", () => {
    expect(moneyEntry({ ...L("2026-12-10", "expense", 9000), createdAt: at(2026, 12, 10, 12, 34) }).time).toBe("12:34");
    expect(moneyEntry({ ...L("2026-10-26", "expense", 9000), createdAt: at(2026, 12, 10, 0, 53) }).time).toBeUndefined();
    expect(moneyEntry(L("2026-10-26", "expense", 9000)).time).toBeUndefined();
    expect(sameDayTime("2026-12-10", "엉터리")).toBeUndefined();
  });
  it("마지막 줄 날짜는 to 까지 한 줄만 읽는다", async () => {
    const calls: unknown[] = [];
    const api = { list: async (app: string, q: unknown) => (calls.push([app, q]), { records: [{ id: 1, date: "2026-10-26" } as never] }) };
    expect(await latestDate("ledger", "2026-10-31", api as never)).toBe("2026-10-26");
    expect(calls).toEqual([["ledger", { to: "2026-10-31", limit: 1 }]]);
    expect(await latestDate("ledger", "2026-10-31", { list: async () => ({ records: [] }) } as never)).toBeNull();
    expect(typeof lens.latest).toBe("function");
  });
});

describe("돈 렌즈 — 줄·고치기·읽기", () => {
  it("LensDef: id·삶의 결·대표 자리·줄·고치기·농담", () => {
    expect([lens.id, lens.label, lens.grain, typeof lens.Head, typeof lens.Editor]).toEqual(["money", "돈", "--grain-money", "function", "function"]);
  });
  it("줄: 내용 + 오른쪽 금액(serif) — 지출 ink, 수입 pine, 이체 ink-3 + 분류 · 결제 수단", () => {
    const ex = renderToStaticMarkup(<MoneyLine entry={moneyEntry(L("2026-12-08", "expense", 12000, { category: "식비", method: "신용카드", memo: "김치찌개" }))} />);
    expect(text(ex)).toContain("김치찌개 식비 · 신용카드 12,000");
    expect(ex).not.toContain("lens-line__num--");
    expect(renderToStaticMarkup(<MoneyLine entry={moneyEntry(L("2026-12-05", "income", 50000))} />)).toContain("lens-line__num--pine");
    expect(renderToStaticMarkup(<MoneyLine entry={moneyEntry(L("2026-12-05", "transfer", 50000))} />)).toContain("lens-line__num--quiet");
  });
  it("펼친 칸: 밑줄형 칸(금액·종류 낱말·분류·결제 수단·내용·메모) + 「지우기 · 날짜 옮기기」, 바뀐 것이 없으면 저장 낱말 없음", () => {
    const e = renderToStaticMarkup(<MoneyEditor entry={moneyEntry(L("2026-12-08", "expense", 12000, { category: "식비", memo: "김치찌개" }))} onDone={() => {}} />);
    for (const w of ["금액", "종류", "분류", "결제 수단", "내용", "메모", "지우기", "날짜 옮기기", "접기"]) expect([w, text(e).includes(w)]).toEqual([w, true]);
    expect(e.match(/class="d-field"/g)?.length).toBe(5);
    expect(text(e)).not.toContain("저장");
    expect(e).toContain('aria-pressed="true">지출');
  });
  it("장부에서 펼치면 낱말 줄은 하나 — 펼침 틀이 「지우기 · 접기」를 또 붙이지 않는다", () => {
    expect(lens.editorOwnsActs).toBe(true);
    const x = renderToStaticMarkup(<RowExpand entry={moneyEntry(L("2026-12-08", "expense", 12000, { memo: "택시" }))} lens={lens} onClose={() => {}} onDelete={() => {}} onSaved={() => {}} />);
    expect(text(x).match(/지우기/g)).toHaveLength(1);
    expect(text(x).match(/접기/g)).toHaveLength(1);
  });
  it("고친 칸이 있으면 오른쪽 낱말이 「그만 · 저장」(저장 = 저장하고 접기), 없으면 「접기」 하나", () => {
    const row = L("2026-12-08", "expense", 12000);
    const clean = renderToStaticMarkup(<LineEditor app="ledger" row={row} title="t" dirty={false} onSave={async () => null} onDone={() => {}}><span /></LineEditor>);
    expect(text(clean)).toContain("접기");
    expect(text(clean)).not.toMatch(/그만|저장/);
    const dirty = renderToStaticMarkup(<LineEditor app="ledger" row={row} title="t" dirty onSave={async () => null} onDone={() => {}}><span /></LineEditor>);
    expect(text(dirty)).toContain("지우기 · 날짜 옮기기");
    expect(dirty).toContain('aria-label="저장하고 접기"');
    expect(dirty).toContain('aria-label="고친 것 버리고 접기"');
    expect(text(dirty)).not.toContain("접기 ");
  });
  it("저장은 바뀐 칸만 PATCH(같은 값·빈 값끼리는 안 보냄), 날짜 옮기기는 date 하나", async () => {
    const api = installFakeApi();
    api.records.set("ledger", [{ id: 1, sourceLineId: null, extId: null, createdAt: "2026-12-08T03:40:00.000Z", updatedAt: "", date: "2026-12-08", kind: "expense", amount: 12000, category: "식비", memo: "김치찌개", note: null } as never]);
    const [row] = await listRows("ledger");
    expect(api.calls[0]).toMatchObject({ method: "GET", path: "/api/records/ledger?limit=5000" });
    expect(changedFields(row!.values, { amount: 12000, note: "" })).toEqual({});
    await patchChanged("ledger", row!, { amount: 13000, note: "", memo: "김치찌개" });
    expect(writes(api)).toEqual([{ method: "PATCH", path: "/api/records/ledger/1", body: { fields: { amount: 13000 } } }]);
    expect(await moveDate("ledger", row!, "2026-12-08")).toBeNull();
    expect(writes(api)).toHaveLength(1);
    expect(await moveDate("ledger", row!, "")).toBe("날짜를 골라 주세요");
    await moveDate("ledger", row!, "2026-12-07");
    expect(writes(api).at(-1)).toEqual({ method: "PATCH", path: "/api/records/ledger/1", body: { fields: { date: "2026-12-07" } } });
  });
  it("지우기는 4초 뒤에 — 되돌리기면 안 지우고, 펼친 줄이 닫히면 바로", () => {
    const fired: number[] = [];
    let run: (() => void) | null = null;
    const timers = { set: ((f: () => void) => ((run = f), 1)) as unknown as typeof setTimeout, clear: (() => (run = null)) as unknown as typeof clearTimeout };
    const a = scheduleDelete(() => fired.push(1), 4000, timers);
    a.cancel();
    expect(run).toBeNull();
    const b = scheduleDelete(() => fired.push(2), 4000, timers);
    b.flush();
    b.flush();
    expect(fired).toEqual([2]);
  });
  it("구간 읽기: 기록 → 흐름 줄(id·날짜·시각·금액·원본), 한 줄 입력에서 나온 것은 pairId", async () => {
    const api = installFakeApi();
    api.records.set("ledger", [{ id: 3, sourceLineId: 7, extId: null, createdAt: "2026-12-08T03:40:00.000Z", updatedAt: "", date: "2026-12-08", kind: "expense", amount: 12000, memo: "점심" } as never]);
    const [e] = await loadMoney({ from: "2026-12-01", to: "2026-12-09" });
    expect(api.calls[0]!.path).toBe("/api/records/ledger?from=2026-12-01&to=2026-12-09&limit=5000");
    expect(e).toMatchObject({ id: "money:3", lens: "money", date: "2026-12-08", title: "점심", amount: 12000, pairId: "line:7" });
    expect(e!.time).toMatch(/^\d\d:\d\d$/);
  });
  it("한도(5000줄)를 넘으면 offset 으로 끝까지 읽는다(가장 오래된 기초 잔액까지)", async () => {
    const all = Array.from({ length: PAGE_LIMIT + 2 }, (_, i) => ({ id: i + 1, sourceLineId: null, extId: null, createdAt: "", updatedAt: "", date: "2026-01-01", kind: "expense", amount: 1 }));
    const calls: { limit?: number; offset?: number }[] = [];
    const api = { list: async (_a: string, o: { limit?: number; offset?: number } = {}) => (calls.push(o), { records: all.slice(o.offset ?? 0, (o.offset ?? 0) + PAGE_LIMIT) as never[] }) };
    expect(await listRows("ledger", {}, api)).toHaveLength(PAGE_LIMIT + 2);
    expect(calls).toEqual([{ limit: PAGE_LIMIT }, { limit: PAGE_LIMIT, offset: PAGE_LIMIT }]);
  });
});
