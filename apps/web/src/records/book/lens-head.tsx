// 대표 자리 — docs/design.md §5.3 「렌즈」. 렌즈가 Head 를 주면 그것을, 아니면 이 기본 대표 자리:
// 눈썹 글 「돈 · 12월」 + 큰 숫자(돈 = 이번 달 지출, 그 밖 = 이번 달 줄 수) + caption 비교 한 줄 + 최근 14일 막대(Spark, 오늘만 인주).
import { Numeral, Spark } from "../../design/index.ts";
import type { DateRange, Entry, LensDef } from "../lens-types.ts";
import { dayValues } from "./book-data.ts";
import { addDays, monthOf } from "./dates.ts";
import { grainName } from "./lens-registry.ts";
import { won } from "./line.tsx";

/** 지난달 이맘때와 견주는 한 줄(「지난달 이맘때보다 8만 적음」) */
export function compareText(now: number, before: number, unit: "won" | "count"): string {
  const d = now - before;
  if (!before && !now) return "";
  if (Math.abs(d) < (unit === "won" ? 1000 : 1)) return "지난달 이맘때와 비슷해요";
  const mag = unit === "won" ? (Math.abs(d) >= 10_000 ? `${Math.round(Math.abs(d) / 10_000)}만` : `${won(Math.abs(d))}원`) : `${Math.abs(d)}줄`;
  return `지난달 이맘때보다 ${mag} ${d > 0 ? "많음" : "적음"}`;
}

export function FallbackHead({ lens, entries, today }: { lens: LensDef; range: DateRange; entries: Entry[]; today: string }) {
  const month = monthOf(today);
  const day = Number(today.slice(8));
  const prevMonth = monthOf(addDays(`${month}-01`, -1));
  const value = (es: Entry[]) => (lens.dayValue && lens.id === "money" ? lens.dayValue(es) : es.length);
  const thisMonth = entries.filter((e) => e.date.startsWith(month));
  const lastSame = entries.filter((e) => e.date.startsWith(prevMonth) && Number(e.date.slice(8)) <= day);
  const big = value(thisMonth);
  const money = lens.id === "money";
  const vals = dayValues(entries, lens.dayValue ? lens : null);
  const days = Array.from({ length: 14 }, (_, i) => addDays(today, i - 13));
  return (
    <div className="book-lenshead">
      <p className="t-label book-lenshead__eyebrow">
        {lens.label} · {Number(month.slice(5))}월{money ? " 지출" : ""}
      </p>
      <p className="book-lenshead__num">
        <Numeral value={money ? won(big) : String(big)} unit={money ? "원" : "줄"} />
      </p>
      <p className="t-caption book-lenshead__cmp">{compareText(big, value(lastSame), money ? "won" : "count")}</p>
      <div className="book-lenshead__spark">
        <Spark data={days.map((d) => vals.get(d) ?? 0)} highlight={13} grain={grainName(lens.grain)} label={`최근 14일 ${lens.label}`} height={48} />
        <span className="book-lenshead__axis t-caption" aria-hidden="true">
          <span>{Number(days[0]!.slice(5, 7))}.{Number(days[0]!.slice(8))}</span>
          <span>오늘</span>
        </span>
      </div>
    </div>
  );
}
