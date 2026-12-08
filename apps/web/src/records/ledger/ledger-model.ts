// 가계부 화면의 작은 셈(U37b — 모모 nanalog/ledger/ledger-model.ts 를 줄여 다시 씀). 화면에서 떼어 시험한다.
// 모모 가계부는 복식 시트(거래·계정·잔액 수식)였다. OTTO 가계부(U22)는 한 줄 = 지출·수입·이체 하나(rec_ledger: 날짜·종류·금액·범주·결제 수단·내용·메모)라
// 계정·잔액·자산 화면은 없다(§2.1 — 한 줄 가계부로 단순화, open-items U37b). 셈은 모두 이 파일의 순수 함수.
import type { Row } from "../model.ts";

export type LedgerKind = "expense" | "income" | "transfer";

/** 12,345원 · −3,000원 */
export const won = (n: number) => `${n < 0 ? "−" : ""}${Math.abs(Math.round(n)).toLocaleString("ko-KR")}원`;

export const str = (r: Row, k: string) => String(r.values[k] ?? "");
export const num = (r: Row) => (typeof r.values.amount === "number" ? r.values.amount : 0);
export const kindOf = (r: Row): LedgerKind => (r.values.kind === "income" || r.values.kind === "transfer" ? r.values.kind : "expense");

/** 2026-12 → 2026년 12월 */
export const monthLabel = (m: string) => `${m.slice(0, 4)}년 ${Number(m.slice(5, 7))}월`;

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
  for (const r of rows) if (kindOf(r) === "expense") m.set(str(r, "category") || "범주 없음", (m.get(str(r, "category") || "범주 없음") ?? 0) + num(r));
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
export const lineTitle = (r: Row) => str(r, "memo") || str(r, "category") || { expense: "지출", income: "수입", transfer: "이체" }[kindOf(r)];

/** 줄의 금액 글 — 지출 −, 수입 +, 이체는 부호 없이 */
export const signed = (r: Row) => (kindOf(r) === "expense" ? won(-num(r)) : kindOf(r) === "income" ? `+${won(num(r))}` : won(num(r)));

/** 줄 아래 글 — 범주 · 결제 수단 */
export const lineSub = (r: Row) => [str(r, "category"), str(r, "method")].filter(Boolean).join(" · ");
