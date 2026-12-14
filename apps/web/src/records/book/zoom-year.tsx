// 해 줌 — docs/design.md §5.3 「줌 · 해」: 12달 × 날 점 격자(한 해가 한 화면). 달을 누르면 달 한 장.
// 점의 짙기 = 그날 값(전부 렌즈는 줄 수, 다른 렌즈는 dayValue). 오늘은 인주, 앞날은 비운 고리.
import type { CSSProperties } from "react";
import type { Entry, LensDef } from "../lens-types.ts";
import { dayValues, shade } from "./book-data.ts";
import { daysInMonth, monthName, yearText } from "./dates.ts";
import { useT } from "../../i18n.ts";
import { grainName } from "./lens-registry.ts";
import { grainVar } from "../../design/index.ts";

const pad = (n: number) => String(n).padStart(2, "0");

export function ZoomYear({ year, entries, lens, today, onPickMonth }: { year: string; entries: Entry[]; lens: LensDef | null; today: string; onPickMonth: (month: string) => void }) {
  const t = useT();
  const values = dayValues(entries, lens);
  const max = Math.max(0, ...values.values());
  const style = (lens ? { "--g": grainVar(grainName(lens.grain)) } : undefined) as CSSProperties | undefined;
  return (
    <section className={`book-year${lens ? " book-year--lens" : ""}`} aria-label={yearText(year)} style={style}>
      <div className="book-year__ruler" aria-hidden="true">
        {[1, 5, 10, 15, 20, 25, 30].map((d) => (
          <span key={d} style={{ gridColumn: d }}>
            {d}
          </span>
        ))}
      </div>
      {Array.from({ length: 12 }, (_, i) => {
        const month = `${year}-${pad(i + 1)}`;
        const n = daysInMonth(month);
        const count = [...values.keys()].filter((d) => d.startsWith(month)).length;
        const isNow = today.startsWith(month);
        return (
          <button key={month} type="button" className={`book-year__row${isNow ? " book-year__row--now" : ""}`} onClick={() => onPickMonth(month)} aria-label={`${monthName(i + 1)} · ${t("records.daysLogged", { count })}`}>
            <span className="book-year__m">{i + 1}</span>
            <span className="book-year__dots" aria-hidden="true">
              {Array.from({ length: 31 }, (_, k) => {
                if (k >= n) return <i key={k} className="book-year__d book-year__d--none" />;
                const d = `${month}-${pad(k + 1)}`;
                const lvl = shade(values.get(d) ?? 0, max);
                const cls = d === today ? " book-year__d--today" : d > today ? " book-year__d--future" : lvl ? ` book-year__d--${lvl}` : "";
                return <i key={k} className={`book-year__d${cls}`} />;
              })}
            </span>
            <span className="book-year__n t-caption">{count || ""}</span>
          </button>
        );
      })}
    </section>
  );
}
