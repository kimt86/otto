// 가계부 자산·잔액 화면과 추이 그래프(G1-3) 시험. 모모 lib ledger.test 「자산 추이」·「짧은 돈」, ledger-flow.test netWorth·changeOver·deltaText 중
// 시트에 묶이지 않은 것을 한 줄 가계부(계정 = 결제 수단·이체 범주 이름) 셈으로 옮김. 몸은 정적 그림으로 본다(DOM 없음 — NOTES 함정). 자료는 모두 가짜.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { loadRows, PAGE_LIMIT } from "../app-flow.ts";
import { rowOf } from "../model.ts";
import { REGISTRY } from "../test-fake-api.ts";
import { AssetsBody } from "./assets-view.tsx";
import { LedgerBody } from "./ledger-app.tsx";
import { accountBalances, changeOver, deltaText, monthlyBalances, monthlyFlows, monthTick, netSeries, niceTicks, shortWon, splitBySign, totals } from "./ledger-model.ts";
import { LineChart } from "./line-chart.tsx";

const info = REGISTRY.find((a) => a.app === "ledger")!;
const L = (id: number, date: string, kind: string, amount: number, o: Record<string, unknown> = {}) => rowOf(info, { id, sourceLineId: null, extId: null, createdAt: "", updatedAt: "", date, kind, amount, ...o } as never);
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("계정 잔액", () => {
  // 완료 기준: 수입(A, 100) · 지출(A, 30) · 이체(B ← A, 50) → A = 20, B = 50
  const rows = [L(1, "2026-10-01", "income", 100, { category: "월급", method: "A" }), L(2, "2026-10-02", "expense", 30, { category: "식비", method: "A" }), L(3, "2026-10-03", "transfer", 50, { category: "B", method: "A" })];

  it("수입은 결제 수단에 더하고, 지출은 빼고, 이체는 받는 쪽(범주) 더하고 보내는 쪽(결제 수단) 뺀다", () => {
    expect(Object.fromEntries(accountBalances(rows))).toEqual({ A: 20, B: 50 });
  });
  it("이체는 지출·수입 합에 안 들어간다(지금 규칙 유지)", () => {
    expect(totals(rows)).toEqual({ out: 30, in: 100, net: 70 });
  });
  it("이름 빈 쪽은 빠지고, 범주(지출·수입)는 계정이 아니다, 큰 잔액 먼저", () => {
    const r = accountBalances([...rows, L(4, "2026-10-04", "expense", 7, { category: "커피" }), L(5, "2026-10-05", "transfer", 9, { memo: "저축" }), L(6, "2026-10-06", "transfer", 500, { category: "카드", method: " " })]);
    expect(r).toEqual([["카드", 500], ["B", 50], ["A", 20]]);
  });
  it("계정 아닌 이름은 뺀다 — 지출·수입 범주(비용 환불 이체), 자본(기초 잔액)", () => {
    const r = accountBalances([
      L(1, "2026-10-01", "transfer", 5000, { category: "통장", method: "기초 잔액" }),
      L(2, "2026-10-02", "expense", 300, { category: "식비", method: "통장" }),
      L(3, "2026-10-03", "transfer", 100, { category: "통장", method: "식비" }),
      L(4, "2026-10-04", "transfer", 50, { category: "적금", method: "통장" }),
    ]);
    expect(r).toEqual([["통장", 4750], ["적금", 50]]);
    const t = text(renderToStaticMarkup(<AssetsBody rows={[L(1, "2026-10-01", "transfer", 5000, { category: "통장", method: "기초 잔액" })]} today="2026-10-05" />));
    expect(t).toContain("순자산 5,000원");
    expect(t).toContain("자본(「기초 잔액」)");
  });
  it("잔액 부호로 자산·부채 나누기 — 순자산 = 자산 − 부채", () => {
    const s = splitBySign([["통장", 1000], ["카드", -300], ["지갑", 0], ["적금", 500]]);
    expect(s.assets).toEqual([["통장", 1000], ["적금", 500]]);
    expect(s.debts).toEqual([["카드", -300]]);
    expect(s.zero).toEqual([["지갑", 0]]);
    expect([s.assetSum, s.debtSum, s.net]).toEqual([1500, 300, 1200]);
  });
});

describe("달 끝 잔액·순자산 추이(모모 monthlyBalances·worthSeries)", () => {
  const rows = [
    L(1, "2026-01-05", "income", 1_000_000, { category: "월급", method: "통장" }),
    L(2, "2026-01-10", "expense", 10_000, { category: "식비", method: "카드" }),
    L(3, "2026-03-25", "transfer", 10_000, { category: "카드", method: "통장" }),
    L(4, "2026-03-26", "expense", 500, { category: "식비", method: "지갑" }),
    L(5, "", "income", 999, { method: "통장" }),
  ];
  const mb = monthlyBalances(rows, "2026-04");
  it("첫 거래 달부터 끝 달까지 빈 달 없이, 계정마다 달 끝 잔액 — 날짜 없는 줄은 못 넣음, 늦게 나온 계정은 앞 달 0", () => {
    expect(mb.months).toEqual(["2026-01", "2026-02", "2026-03", "2026-04"]);
    expect(mb.byAccount.get("통장")).toEqual([1_000_000, 1_000_000, 990_000, 990_000]);
    expect(mb.byAccount.get("카드")).toEqual([-10_000, -10_000, 0, 0]);
    expect(mb.byAccount.get("지갑")).toEqual([0, 0, -500, -500]);
    expect(mb.byAccount.has("식비")).toBe(false);
    expect(netSeries(mb)).toEqual([990_000, 990_000, 989_500, 989_500]);
  });
  it("마지막 거래가 끝 달보다 뒤면 거기까지, 거래가 없으면 빈 목록", () => {
    expect(monthlyBalances(rows, "2026-02").months.at(-1)).toBe("2026-03");
    expect(monthlyBalances([], "2026-02").months).toEqual([]);
  });
  it("기간 변화·짧은 돈", () => {
    expect(changeOver([1, 2, 5], 2, 0)).toBe(4);
    expect(changeOver([1, 2, 5], 2, -1)).toBe(5);
    expect(changeOver(undefined, 2, 0)).toBe(0);
    expect(deltaText(0.2)).toBe("변동 없음");
    expect(deltaText(-5_080_000)).toBe("−508만");
    expect(shortWon(719373556)).toBe("7.19억");
    expect(shortWon(1_500_000_000)).toBe("15억");
    expect(shortWon(100_000_000)).toBe("1억");
    expect(shortWon(5087884)).toBe("509만");
    expect(shortWon(-1676)).toBe("−1,676원");
    expect(shortWon(0)).toBe("0원");
  });
  it("자산 화면: 순자산·자산·부채 합과 계정 줄, 부호로 나눈 묶음", () => {
    const t = text(renderToStaticMarkup(<AssetsBody rows={rows.slice(0, 4)} today="2026-04-10" />));
    expect(t).toContain("순자산 989,500원");
    expect(t).toContain("자산 990,000원");
    expect(t).toContain("부채 500원");
    expect(t).toContain("통장 100% 990,000원 +99만");
    expect(t).toContain("지갑 −500원");
    expect(t).toContain("잔액 − −500원");
    expect(t).toContain("0원 계정 1개");
    expect(t).toContain("순자산 추이");
    expect(text(renderToStaticMarkup(<AssetsBody rows={[]} today="2026-04-10" />))).toContain("아직 셀 계정이 없어요");
  });
});

describe("달별 지출·수입 추이 그래프", () => {
  const rows = [
    L(1, "2026-10-03", "expense", 30_000, { method: "카드" }),
    L(2, "2026-10-25", "income", 100_000, { method: "통장" }),
    L(3, "2026-11-11", "expense", 45_000, { method: "카드" }),
    L(4, "2026-11-12", "transfer", 70_000, { category: "카드", method: "통장" }),
    L(5, "2026-12-01", "expense", 12_000, { method: "카드" }),
    L(6, "2026-12-20", "income", 80_000, { method: "통장" }),
  ];
  it("셈: 끝 달까지 최근 n 달(첫 거래 앞은 자름), 이체는 빠짐", () => {
    expect(monthlyFlows(rows, "2026-12")).toEqual([
      { month: "2026-10", out: 30_000, in: 100_000 },
      { month: "2026-11", out: 45_000, in: 0 },
      { month: "2026-12", out: 12_000, in: 80_000 },
    ]);
    expect(monthlyFlows(rows, "2026-12", 2).map((f) => f.month)).toEqual(["2026-11", "2026-12"]);
    expect(monthlyFlows(rows, "2026-09")).toEqual([]);
    expect(monthlyFlows([], "2026-12")).toEqual([]);
    expect(niceTicks(0, 100)).toEqual([0, 25, 50, 75, 100]);
    expect(monthTick("2026-03", true)).toBe("26.3");
    expect(monthTick("2026-03", false)).toBe("3월");
  });
  it("석 달 치 → 지출·수입 선이 달마다 점 셋, 점마다 그 달 값", () => {
    const h = renderToStaticMarkup(<LedgerBody rows={rows} month="2026-12" onOpen={() => {}} />);
    expect(h).toContain("달별 지출·수입");
    for (const name of ["지출", "수입"]) {
      const g = h.match(new RegExp(`data-series="${name}">(.*?)</g>`))?.[1] ?? "";
      expect(g.match(/<polyline[^>]*points="([^"]+)"/)?.[1]?.split(" ")).toHaveLength(3);
      expect(g.match(/<circle/g)).toHaveLength(3);
    }
    for (const t of ["2026년 10월 지출 30,000원", "2026년 11월 지출 45,000원", "2026년 12월 지출 12,000원", "2026년 10월 수입 100,000원", "2026년 11월 수입 0원", "2026년 12월 수입 80,000원"]) expect(h).toContain(`<title>${t}</title>`);
  });
  it("값이 클수록 위(y 가 작음) — 지출 선의 높낮이가 값 순서와 맞다", () => {
    const h = renderToStaticMarkup(<LineChart label="시험" months={["2026-10", "2026-11", "2026-12"]} series={[{ name: "지출", tone: "out", values: [30, 45, 12] }]} format={String} />);
    const ys = (h.match(/points="([^"]+)"/)?.[1] ?? "").split(" ").map((p) => Number(p.split(",")[1]));
    expect(ys[1]! < ys[0]! && ys[0]! < ys[2]!).toBe(true);
    expect(text(renderToStaticMarkup(<LineChart label="빈" months={[]} series={[]} format={String} />))).toContain("기록이 없어요");
  });
  it("거래가 하나도 없는 범위면 그래프를 그리지 않는다", () => {
    expect(renderToStaticMarkup(<LedgerBody rows={rows} month="2026-08" onOpen={() => {}} />)).not.toContain("달별 지출·수입");
  });
});

describe("한도(5000줄)를 넘는 가계부 읽기(G1-3 advisor)", () => {
  // core list 는 날짜 내림차순 · 한 번 최대 5000줄. 가장 오래된 줄이 「기초 잔액 → 통장」 이체라 빠지면 잔액이 조용히 틀린다.
  const n = PAGE_LIMIT + 2;
  const day = (i: number) => `20${String(10 + Math.floor(i / 365)).padStart(2, "0")}-01-01`;
  const all = Array.from({ length: n }, (_, k) => {
    const i = n - 1 - k; // 내림차순: 맨 끝(k = n-1)이 가장 오래된 줄
    const base = { id: i + 1, sourceLineId: null, extId: null, createdAt: "", updatedAt: "", date: day(i) };
    return i === 0 ? { ...base, kind: "transfer", amount: 1_000_000, category: "통장", method: "기초 잔액" } : { ...base, kind: "expense", amount: 1, category: "식비", method: "통장" };
  });
  const calls: { limit?: number; offset?: number }[] = [];
  const api = {
    list: async (_app: string, o: { limit?: number; offset?: number } = {}) => {
      calls.push(o);
      const lim = Math.min(o.limit ?? 500, PAGE_LIMIT);
      return { records: all.slice(o.offset ?? 0, (o.offset ?? 0) + lim) as never[] };
    },
  };

  it("한 쪽이 꽉 차면 offset 으로 끝까지 읽어, 가장 오래된 기초 잔액까지 잔액에 들어간다", async () => {
    const rows = await loadRows(info, api);
    expect(rows).toHaveLength(n);
    expect(calls).toEqual([{ limit: PAGE_LIMIT }, { limit: PAGE_LIMIT, offset: PAGE_LIMIT }]);
    expect(Object.fromEntries(accountBalances(rows))).toEqual({ 통장: 1_000_000 - (n - 1) });
    // 첫 쪽만 읽었다면 기초 잔액이 빠져 통장이 음수(부채)로 보였을 것
    expect(Object.fromEntries(accountBalances(rows.slice(0, PAGE_LIMIT)))).toEqual({ 통장: -PAGE_LIMIT });
  });
  it("딱 한도만큼이면 빈 쪽을 한 번 더 보고 끝낸다", async () => {
    calls.length = 0;
    const exact = { list: async (_a: string, o: { offset?: number } = {}) => (calls.push(o), { records: all.slice(o.offset ?? 0, (o.offset ?? 0) + PAGE_LIMIT).slice(0, Math.max(0, PAGE_LIMIT - (o.offset ?? 0))) as never[] }) };
    expect(await loadRows(info, exact)).toHaveLength(PAGE_LIMIT);
    expect(calls.map((c) => c.offset)).toEqual([undefined, PAGE_LIMIT]);
  });
});
