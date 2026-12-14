// 이번 달 한눈 — 전부 렌즈 날 줌의 대표 자리 아래(두 단일 때만 보인다, book.css .book-glance).
// 달 한 장을 작게: 월요일 시작 7열, 날마다 숫자와 점 하나(짙기 = 그날 줄 수). 오늘은 인주, 앞날은 비운 고리.
// 머리 「12월 · 기록한 날 9일 · 23줄」을 누르면 달 줌, 지난 날을 누르면 그날부터 흐름.
import type { Entry } from "../lens-types.ts";
import { dayValues, shade } from "./book-data.ts";
import { dayNumText, monthGrid, monthName, weekHeads } from "./dates.ts";
import { useT } from "../../i18n.ts";

export function glanceSum(month: string, entries: Entry[]): { days: number; lines: number } {
  const mine = entries.filter((e) => e.date.startsWith(month));
  return { days: new Set(mine.map((e) => e.date)).size, lines: mine.length };
}

export function MonthGlance({ month, entries, today, onPickMonth, onPickDay }: { month: string; entries: Entry[]; today: string; onPickMonth: () => void; onPickDay: (date: string) => void }) {
  const values = dayValues(
    entries.filter((e) => e.date.startsWith(month)),
    null,
  );
  const max = Math.max(0, ...values.values());
  const { days, lines } = glanceSum(month, entries);
  const t = useT();
  const m = monthName(Number(month.slice(5)));
  return (
    <section className="book-glance" aria-label={t("records.glanceLabel", { month: m })}>
      <button type="button" className="book-glance__head" onClick={onPickMonth}>
        <span className="t-label">{m}</span>
        <span className="t-caption book-glance__sum">{days ? t("records.glanceSum", { days, lines }) : t("records.glanceEmpty")}</span>
      </button>
      <ol className="book-glance__grid">
        {weekHeads().map((w) => (
          <li key={w} className="t-caption book-glance__wd" aria-hidden="true">
            {w}
          </li>
        ))}
        {monthGrid(month).map((d, i) => {
          if (!d) return <li key={`x${i}`} aria-hidden="true" />;
          const v = values.get(d) ?? 0;
          const lvl = shade(v, max);
          const future = d > today;
          const dot = d === today ? " book-year__d--today" : future ? " book-year__d--future" : lvl ? ` book-year__d--${lvl}` : "";
          return (
            <li key={d}>
              <button type="button" className={`book-glance__day${v ? " book-glance__day--has" : ""}${d === today ? " book-glance__day--today" : ""}`} disabled={future} onClick={() => onPickDay(d)} aria-label={`${dayNumText(d)}${v ? ` · ${t("records.lines", { count: v })}` : ""}`}>
                <span className="book-glance__n">{Number(d.slice(8))}</span>
                <i className={`book-year__d${dot}`} aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
