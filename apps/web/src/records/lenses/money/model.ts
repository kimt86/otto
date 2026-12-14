// 돈 렌즈의 셈(U37b 가계부 셈을 D2-4 에서 렌즈 폴더로 옮김 — 화면부는 버리고 셈만). 화면에서 떼어 시험한다.
// 모모 가계부는 복식 시트(거래·계정·잔액 수식)였다. OTTO 가계부(U22)는 한 줄 = 지출·수입·이체 하나(rec_ledger: 날짜·종류·금액·범주·결제 수단·내용·메모)라
// 계정 표가 없다. 계정 잔액(G1-3)은 거래에서 센다 — 결제 수단·이체 범주에 나온 이름 = 계정(가져오기 convert.ts ledgerOf 가 복식 거래를 그렇게 바꿔 넣음).
// 셈은 모두 이 파일의 순수 함수.
import type { Row } from "../../model.ts";
import { language, t } from "../../../i18n.ts";

export type LedgerKind = "expense" | "income" | "transfer";

/** 12,345원 · −3,000원 */
export const won = (n: number) => t("records.moneyWon", { sign: n < 0 ? "−" : "", n: Math.abs(Math.round(n)).toLocaleString("ko-KR") });

export const str = (r: Row, k: string) => String(r.values[k] ?? "");
export const num = (r: Row) => (typeof r.values.amount === "number" ? r.values.amount : 0);
export const kindOf = (r: Row): LedgerKind => (r.values.kind === "income" || r.values.kind === "transfer" ? r.values.kind : "expense");

/** 2026-12 → 2026년 12월 */
export const monthLabel = (m: string) => t("records.moneyMonthLabel", { y: m.slice(0, 4), m: monthName(m) });
/** 달 이름 — 한국어는 숫자(12), 영어는 짧은 이름(Dec) */
export function monthName(m: string): string | number {
  const n = Number(m.slice(5, 7));
  return language() === "en" ? new Date(Date.UTC(2000, n - 1, 1)).toLocaleString("en-US", { month: "short", timeZone: "UTC" }) : n;
}

/** 달 넘기기 — 2026-12 + 1 → 2027-01 */
export function shiftMonth(m: string, delta: number): string {
  const [y, mo] = [Number(m.slice(0, 4)), Number(m.slice(5, 7))];
  const t = y * 12 + (mo - 1) + delta;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

/** 처음 열 달 — 이번 달에 거래가 있으면 이번 달, 없으면 마지막 거래가 있는 달, 아무것도 없으면 이번 달 */
export function openMonth(rows: Row[], today: string): string {
  const now = today.slice(0, 7);
  if (rows.some((r) => str(r, "date").startsWith(now))) return now;
  const last = rows.reduce((m, r) => (str(r, "date") > m ? str(r, "date") : m), "");
  return last ? last.slice(0, 7) : now;
}

export const inMonth = (rows: Row[], m: string) => rows.filter((r) => str(r, "date").startsWith(m));

/** 그 달 합 — 지출·수입(이체는 합에 넣지 않는다) */
export function totals(rows: Row[]): { out: number; in: number; net: number } {
  let o = 0;
  let i = 0;
  for (const r of rows) {
    if (kindOf(r) === "expense") o += num(r);
    else if (kindOf(r) === "income") i += num(r);
  }
  return { out: o, in: i, net: i - o };
}

/** 지출을 범주별로 — 큰 것부터. 범주 없으면 「범주 없음」 */
export function spendByCategory(rows: Row[]): [string, number][] {
  const m = new Map<string, number>();
  for (const r of rows) if (kindOf(r) === "expense") m.set(str(r, "category") || t("records.moneyNoCategory"), (m.get(str(r, "category") || t("records.moneyNoCategory")) ?? 0) + num(r));
  return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ko"));
}

/** 날짜별로 묶기 — 최신 날 먼저, 같은 날은 나중에 만든 것 먼저(번호 큰 것). 날짜 없는 줄은 맨 앞 「날짜 없음」 */
export function groupByDay(rows: Row[]): [string, Row[]][] {
  const sorted = [...rows].sort((a, b) => (str(b, "date") === str(a, "date") ? Number(b.id) - Number(a.id) : str(b, "date") < str(a, "date") ? -1 : 1));
  const m = new Map<string, Row[]>();
  for (const r of sorted) m.set(str(r, "date"), [...(m.get(str(r, "date")) ?? []), r]);
  return [...m].sort((a, b) => (a[0] === "" ? -1 : b[0] === "" ? 1 : a[0] < b[0] ? 1 : -1));
}

/** 날 머리의 합 — 쓴 돈이 있으면 지출, 없고 들어온 돈만 있으면 수입, 이체만이면 null */
export function dayTotal(rows: Row[]): { kind: "out" | "in"; sum: number } | null {
  const t = totals(rows);
  if (t.out) return { kind: "out", sum: t.out };
  if (t.in) return { kind: "in", sum: t.in };
  return null;
}

/** 줄의 제목 — 내용, 없으면 범주, 없으면 종류 */
export const lineTitle = (r: Row) => str(r, "memo") || str(r, "category") || kindWord(kindOf(r));
/** 종류 낱말 — 지출·수입·이체 */
export const kindWord = (k: LedgerKind): string => t(k === "income" ? "records.moneyIncome" : k === "transfer" ? "records.moneyTransfer" : "records.moneyExpense");

/** 줄의 금액 글 — 지출 −, 수입 +, 이체는 부호 없이 */
export const signed = (r: Row) => (kindOf(r) === "expense" ? won(-num(r)) : kindOf(r) === "income" ? `+${won(num(r))}` : won(num(r)));

/** 줄 아래 글 — 범주 · 결제 수단 */
export const lineSub = (r: Row) => [str(r, "category"), str(r, "method")].filter(Boolean).join(" · ");

// ── 계정 잔액·자산(G1-3 — 모모 lib ledger monthlyBalances·worthSeries·shortWon, ledger-model netWorth·changeOver·deltaText 를 한 줄 가계부로) ──
// 계정 표가 없으므로 이름이 곧 계정: 수입은 결제 수단(들어온 곳)에 더하고, 지출은 결제 수단(나간 곳)에서 빼고, 이체는 범주(받는 쪽)에 더하고 결제 수단(보내는 쪽)에서 뺀다.
// 이름이 빈 쪽은 셈에서 빠진다(결제 수단 없는 지출은 어느 계정에서도 안 빠짐). 자산·부채 구분이 데이터에 없어 잔액 부호로 나눈다(+ = 자산, − = 부채 — open-items G1-3).
// 계정이 아닌 이름은 뺀다: 지출·수입의 범주로 쓰인 이름(비용 환불 이체 「현금 ← 식비」의 식비), 자본 이름(기초 잔액·자본·이월·개시 — 나날로그 기본 계정
// 「기초 잔액」은 자본이라 잔액 계정에 넣으면 처음 잔액만큼 부채처럼 보이고 순자산이 0 으로 깎인다).
// 통화 칸은 보지 않는다(다른 셈과 같음 — 모두 원으로 봄).

const acct = (r: Row, k: "category" | "method") => str(r, k).trim();

/** 한 줄이 계정 잔액에 주는 변화 — [계정 이름, 더할 값] 목록 */
export function balanceEffects(r: Row): [string, number][] {
  const a = num(r);
  const out: [string, number][] = [];
  const add = (n: string, d: number) => n && out.push([n, d]);
  const k = kindOf(r);
  if (k === "income") add(acct(r, "method"), a);
  else if (k === "expense") add(acct(r, "method"), -a);
  else {
    add(acct(r, "category"), a);
    add(acct(r, "method"), -a);
  }
  return out;
}

/** 자본으로 보는 이름(잔액 계정에서 뺌) */
export const isEquityName = (n: string) => /기초\s*잔액|자본|이월|개시/.test(n);

/** 잔액을 세지 않는 이름 — 지출·수입 범주로 쓰인 이름 + 자본 이름(이체에 나왔을 때만 의미 있음) */
export function nonAccountNames(rows: Row[]): Set<string> {
  const out = new Set<string>();
  for (const r of rows) {
    if (kindOf(r) !== "transfer" && acct(r, "category")) out.add(acct(r, "category"));
    for (const [n] of balanceEffects(r)) if (isEquityName(n)) out.add(n);
  }
  return out;
}

/** 계정 이름별 지금 잔액(날짜와 상관없이 모든 줄, 계정 아닌 이름 뺌) — 잔액 크기(절댓값) 큰 것부터, 같으면 이름순 */
export function accountBalances(rows: Row[]): [string, number][] {
  const skip = nonAccountNames(rows);
  const m = new Map<string, number>();
  for (const r of rows) for (const [n, d] of balanceEffects(r)) if (!skip.has(n)) m.set(n, (m.get(n) ?? 0) + d);
  return [...m].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]) || a[0].localeCompare(b[0], "ko"));
}

export interface AssetSplit {
  /** 잔액 + 계정(자산으로 봄) */
  assets: [string, number][];
  /** 잔액 − 계정(부채로 봄) — 값은 음수 그대로 */
  debts: [string, number][];
  /** 잔액 0 계정 */
  zero: [string, number][];
  /** 자산 합(+) */
  assetSum: number;
  /** 부채 합 — 갚을 돈이라 양수로 */
  debtSum: number;
  /** 순자산 = 자산 합 − 부채 합 = 모든 잔액의 합 */
  net: number;
}

/** 잔액 부호로 자산·부채 나누기(모모 netWorth 는 계정 유형으로 나눴다 — OTTO 는 유형이 없다) */
export function splitBySign(balances: [string, number][]): AssetSplit {
  const near0 = (v: number) => Math.round(v) === 0;
  const assets = balances.filter(([, v]) => !near0(v) && v > 0);
  const debts = balances.filter(([, v]) => !near0(v) && v < 0);
  const zero = balances.filter(([, v]) => near0(v));
  const assetSum = assets.reduce((s, [, v]) => s + v, 0);
  const debtSum = -debts.reduce((s, [, v]) => s + v, 0);
  return { assets, debts, zero, assetSum, debtSum, net: assetSum - debtSum };
}

export interface MonthlyBalances {
  /** YYYY-MM, 첫 거래 달부터 끝 달까지 빠짐없이 */
  months: string[];
  /** 계정마다 months 와 같은 길이의 달 끝 잔액 */
  byAccount: Map<string, number[]>;
}

/** 계정별 달 끝 잔액(모모 monthlyBalances) — 날짜 없는 줄은 어느 달에도 못 넣어 뺀다. 마지막 거래가 끝 달보다 뒤면 거기까지 */
export function monthlyBalances(rows: Row[], lastMonth: string): MonthlyBalances {
  const dated = rows.filter((r) => /^\d{4}-\d{2}/.test(str(r, "date"))).sort((a, b) => (str(a, "date") < str(b, "date") ? -1 : str(a, "date") > str(b, "date") ? 1 : 0));
  const byAccount = new Map<string, number[]>();
  if (!dated.length) return { months: [], byAccount };
  const skip = nonAccountNames(rows);
  const lastTx = str(dated[dated.length - 1]!, "date").slice(0, 7);
  const end = lastMonth > lastTx ? lastMonth : lastTx;
  const months: string[] = [];
  for (let m = str(dated[0]!, "date").slice(0, 7); m <= end; m = shiftMonth(m, 1)) months.push(m);
  const bal = new Map<string, number>();
  let i = 0;
  months.forEach((m, mi) => {
    for (; i < dated.length && str(dated[i]!, "date").slice(0, 7) <= m; i++)
      for (const [n, d] of balanceEffects(dated[i]!)) {
        if (skip.has(n)) continue;
        if (!bal.has(n)) {
          bal.set(n, 0);
          byAccount.set(n, Array<number>(mi).fill(0));
        }
        bal.set(n, bal.get(n)! + d);
      }
    for (const [n, v] of bal) byAccount.get(n)!.push(v);
  });
  return { months, byAccount };
}

/** 달마다 순자산(모든 계정 달 끝 잔액의 합 — 부호로 나누므로 자산 − 부채와 같다) */
export function netSeries(mb: MonthlyBalances): number[] {
  return mb.months.map((_, i) => [...mb.byAccount.values()].reduce((s, vs) => s + (vs[i] ?? 0), 0));
}

/** 끝 값 − 기준 값(기준이 범위 밖이면 0 에서부터) */
export function changeOver(vs: number[] | undefined, lastIdx: number, baseIdx: number): number {
  return vs && lastIdx >= 0 ? (vs[lastIdx] ?? 0) - (baseIdx >= 0 ? (vs[baseIdx] ?? 0) : 0) : 0;
}

/** +508만 · −9,000원 · 변동 없음 */
export const deltaText = (d: number, short: (n: number) => string = shortWon) => (Math.round(d) === 0 ? t("records.moneyNoChange") : `${d > 0 ? "+" : "−"}${short(Math.abs(d))}`);

/** 큰 돈을 짧게 — 7.19억 · 508만 · 9,000원. 그래프 눈금·작은 칸에 쓴다 */
export function shortWon(n: number): string {
  const a = Math.abs(n);
  const sign = n < 0 ? "−" : "";
  const trim = (s: string) => (s.includes(".") ? s.replace(/\.?0+$/, "") : s);
  if (language() === "en") {
    // 영어: ₩7.19B · ₩5.08M · ₩12K · ₩9,000
    if (a >= 1e9) return `${sign}₩${trim((a / 1e9).toFixed(2))}B`;
    if (a >= 1e6) return `${sign}₩${trim((a / 1e6).toFixed(2))}M`;
    if (a >= 1e4) return `${sign}₩${Math.round(a / 1e3).toLocaleString("en-US")}K`;
    return `${sign}₩${Math.round(a).toLocaleString("en-US")}`;
  }
  if (a >= 1e8) return `${sign}${trim((a / 1e8).toFixed(a >= 1e10 ? 0 : a >= 1e9 ? 1 : 2))}억`; // i18n-ignore — 한국어 돈 단위(영어는 위 갈래)
  if (a >= 1e4) return `${sign}${Math.round(a / 1e4).toLocaleString("ko-KR")}만`; // i18n-ignore — 한국어 돈 단위
  return `${sign}${Math.round(a).toLocaleString("ko-KR")}원`; // i18n-ignore — 한국어 돈 단위
}

// ── 달별 지출·수입 추이(G1-3 그래프) ──

export interface MonthFlow {
  month: string;
  out: number;
  in: number;
}

/** 끝 달까지 최근 count 달의 지출·수입(이체는 넣지 않음 — totals 와 같은 규칙). 첫 거래 달 앞은 자른다, 거래가 하나도 없으면 빈 목록 */
export function monthlyFlows(rows: Row[], lastMonth: string, count = 12): MonthFlow[] {
  const first = rows.reduce((m, r) => (/^\d{4}-\d{2}/.test(str(r, "date")) && (!m || str(r, "date") < m) ? str(r, "date") : m), "").slice(0, 7);
  if (!first || first > lastMonth) return [];
  const from = shiftMonth(lastMonth, -(count - 1));
  const out: MonthFlow[] = [];
  for (let m = first > from ? first : from; m <= lastMonth; m = shiftMonth(m, 1)) {
    const t = totals(inMonth(rows, m));
    out.push({ month: m, out: t.out, in: t.in });
  }
  return out;
}

/** 보기 좋은 그래프 눈금(1·2·2.5·5·10 배 — 모모 line-chart niceTicks) */
export function niceTicks(lo: number, hi: number, n = 4): number[] {
  if (lo === hi) return [lo];
  const step0 = (hi - lo) / n;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) ?? step0;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6));
  return out;
}

/** 26.3(여러 해) · 3월(한 해) */
export const monthTick = (m: string, years: boolean) => (years ? `${m.slice(2, 4)}.${Number(m.slice(5, 7))}` : t("records.moneyMonth", { m: monthName(m) }));

// ── 돈 렌즈 대표 자리(D2-4) ──

/** 그 달 날짜별 지출(1일부터 끝 날까지, 이체·수입은 넣지 않음) */
export function spendByDay(rows: Row[], month: string): number[] {
  const n = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  const out = Array<number>(n).fill(0);
  for (const r of rows) {
    const d = str(r, "date");
    if (!d.startsWith(month) || kindOf(r) !== "expense") continue;
    const i = Number(d.slice(8, 10)) - 1;
    if (i >= 0 && i < n) out[i]! += num(r);
  }
  return out;
}

/** 그 달 지출을 day 일까지(포함) */
export function spendThrough(rows: Row[], month: string, day: number): number {
  return spendByDay(rows, month)
    .slice(0, Math.max(0, day))
    .reduce((s, v) => s + v, 0);
}

/**
 * 지난달 대비 한 줄 — 이번 달이면 「지난달 이맘때보다 8만 적음」(오늘 날짜까지끼리), 지난 달이면 「11월보다 8만 많음」(달 전체끼리).
 * 앞 달에 지출이 하나도 없으면 null(견줄 것이 없음). 차이가 만 원 안쪽이면 「지난달 이맘때와 비슷함」
 */
export function compareLine(rows: Row[], month: string, today: string): { text: string; diff: number } | null {
  const prev = shiftMonth(month, -1);
  const current = today.slice(0, 7) === month;
  const prevDays = new Date(Date.UTC(Number(prev.slice(0, 4)), Number(prev.slice(5, 7)), 0)).getUTCDate();
  const upTo = current ? Number(today.slice(8, 10)) : 31;
  const a = spendThrough(rows, month, upTo);
  const b = spendThrough(rows, prev, Math.min(upTo, prevDays));
  if (!b && !totals(inMonth(rows, prev)).out) return null;
  const diff = a - b;
  const who = current ? t("records.moneyLastMonthSoFar") : t("records.moneyMonth", { m: monthName(prev) });
  if (Math.abs(diff) < 10_000) return { text: t("records.moneySimilar", { who }), diff };
  return { text: t(diff < 0 ? "records.moneyLessThan" : "records.moneyMoreThan", { who, amount: shortWon(Math.abs(diff)) }), diff };
}

/** 분류별 지출 위 count 개 + 나머지는 「그 밖」 하나로 */
export function topCategories(rows: Row[], count = 6): [string, number][] {
  const all = spendByCategory(rows);
  if (all.length <= count) return all;
  const rest = all.slice(count - 1).reduce((s, [, v]) => s + v, 0);
  return [...all.slice(0, count - 1), [t("records.moneyOther"), rest]];
}

/** 줄 오른쪽 금액 글(원 없이) — 지출 12,000 · 수입 +50,000 · 이체 100,000 */
export const amountText = (r: Row) => `${kindOf(r) === "income" ? "+" : ""}${Math.abs(Math.round(num(r))).toLocaleString("ko-KR")}`;

/** 줄 아래 글 — 지출·수입은 분류 · 결제 수단, 이체는 「이체 · 보내는 곳 → 받는 곳」 */
export function moneySub(r: Row): string {
  if (kindOf(r) === "transfer") {
    const from = str(r, "method").trim();
    const to = str(r, "category").trim();
    return [t("records.moneyTransfer"), from || to ? `${from || "?"} → ${to || "?"}` : ""].filter(Boolean).join(" · ");
  }
  return lineSub(r);
}
