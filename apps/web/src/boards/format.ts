// 대시보드의 값·기간·갈래 글(O-81, 순수). 숫자는 늘 여기로만 글이 된다.
import type { BoardQuery, BoardUnit, Series, ValueUnit } from "@otto/shared/board";
import { language, t } from "../i18n.ts";

const num = (n: number, digits = 1) => n.toLocaleString("en-US", { maximumFractionDigits: digits });

export function valueText(v: number | null, unit: ValueUnit): string {
  if (v === null) return "–";
  switch (unit) {
    case "won":
      return t("boards.won", { n: num(Math.round(v), 0) });
    case "count":
      return t("boards.count", { n: num(v) });
    case "min":
      return t("boards.min", { n: num(v, 0) });
    case "reps":
      return t("boards.reps", { n: num(v, 0) });
    case "pct":
      return `${num(v)}%`;
    case "":
      return num(v);
    default:
      return `${num(v)}${unit}`;
  }
}
/** 막대 위 짧은 값: 돈은 만 단위(「60.8만」), 나머지는 단위 없이 */
export function shortText(v: number | null, unit: ValueUnit): string {
  if (v === null) return "";
  if (unit !== "won") return num(v);
  if (language() === "en") return v >= 1000 ? t("boards.wonShort", { n: num(v / 1000, 0) }) : num(v, 0);
  return v >= 10_000 ? t("boards.wonShort", { n: num(v / 10_000, v < 1_000_000 ? 1 : 0) }) : num(v, 0);
}

const UNIT = { day: "Day", week: "Week", month: "Month", year: "Year" } as const;
export const unitKey = (u: BoardUnit) => UNIT[u];
export const spanText = (u: BoardUnit, n: number): string => t(`boards.span${UNIT[u]}`, { n });
export const dayText = (d: string): string => t("boards.dayAt", { m: Number(d.slice(5, 7)), d: Number(d.slice(8)) });
/** 마지막 날: 올해가 아니면 해까지 */
export const lastText = (d: string, today: string): string => (d.slice(0, 4) === today.slice(0, 4) ? dayText(d) : `${t("boards.yearAt", { y: d.slice(0, 4) })} ${dayText(d)}`);
/** 기간 이름: 지금이면 「이번 달」, 아니면 「11월」 */
export function bucketText(start: string, u: BoardUnit, now: string): string {
  if (start === now) return t(`boards.now${UNIT[u]}`);
  if (u === "day") return dayText(start);
  if (u === "week") return t("boards.weekAt", { m: Number(start.slice(5, 7)), d: Number(start.slice(8)) });
  if (u === "year") return t("boards.yearAt", { y: start.slice(0, 4) });
  return start.slice(0, 4) === now.slice(0, 4) ? t("boards.monthAt", { m: Number(start.slice(5, 7)) }) : t("boards.monthYearAt", { y: start.slice(0, 4), m: Number(start.slice(5, 7)) });
}
/** 막대 아래 짧은 이름 */
export function tickText(start: string, u: BoardUnit): string {
  if (u === "month") return language() === "en" ? start.slice(2, 7) : t("boards.monthAt", { m: Number(start.slice(5, 7)) });
  if (u === "year") return start.slice(0, 4);
  return `${Number(start.slice(5, 7))}.${Number(start.slice(8))}`;
}

const CODE: Record<string, () => string> = {
  expense: () => t("boards.kExpense"),
  income: () => t("boards.kIncome"),
  transfer: () => t("boards.kTransfer"),
  run: () => t("boards.kRun"),
  weight: () => t("boards.kWeight"),
  body: () => t("boards.kBody"),
  other: () => t("boards.kOther"),
  breakfast: () => t("boards.kBreakfast"),
  lunch: () => t("boards.kLunch"),
  dinner: () => t("boards.kDinner"),
  snack: () => t("boards.kSnack"),
};
export const REST = "__rest";
export const keyText = (k: string): string => (k === REST ? t("boards.rest") : Object.hasOwn(CODE, k) ? CODE[k]!() : k);
const OP: Partial<Record<Series["op"], () => string>> = { avg: () => t("boards.avgOf"), max: () => t("boards.maxOf"), min: () => t("boards.minOf") };
/** 물음의 이름: 정한 이름 → 갈래·종류 → 기록 이름 */
export function queryName(q: BoardQuery, s: Pick<Series, "app" | "op">): string {
  const base = q.label ?? q.category ?? (q.slot ? keyText(q.slot) : q.kind && !q.kind.includes(",") && q.kind !== "expense" ? keyText(q.kind) : s.app);
  const op = q.label ? undefined : OP[s.op]?.();
  return op ? `${base} ${op}` : base;
}
