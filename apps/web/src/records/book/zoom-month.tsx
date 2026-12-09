// 달 줌 — docs/design.md §5.3 「줌 · 달」. 예전 「캘린더」가 이것이다.
// 달 한 장: 7열 격자(월요일 시작)에 날짜 숫자(명조)와 그날의 농담. 전부 렌즈 = 종류의 결 점(많아야 넷), 다른 렌즈 = 그 값 크기의 점 하나.
// 일정(캘린더 기록)은 날 칸 아래 글자 한 줄. 날을 누르면 그날 줄로(날 줌).
import type { CSSProperties } from "react";
import type { Entry, LensDef } from "../lens-types.ts";
import { dayValues, grainsOfDay, shade } from "./book-data.ts";
import { monthGrid } from "./dates.ts";
import { grainName } from "./lens-registry.ts";
import { grainVar } from "../../design/index.ts";

export interface CalEvent {
  date: string;
  title: string;
  time?: string;
}

const WEEK = ["월", "화", "수", "목", "금", "토", "일"];

export function ZoomMonth({ month, entries, events, lens, lenses, today, onPickDay }: { month: string; entries: Entry[]; events: CalEvent[]; lens: LensDef | null; lenses: LensDef[]; today: string; onPickDay: (date: string) => void }) {
  const cells = monthGrid(month);
  const byDay = new Map<string, Entry[]>();
  for (const e of entries) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e]);
  const values = dayValues(entries, lens);
  const max = Math.max(0, ...values.values());
  const days = [...byDay.keys()].filter((d) => d.startsWith(month)).length;
  const grain = lens ? grainName(lens.grain) : "";
  return (
    <section className="book-month" aria-label={`${Number(month.slice(5, 7))}월`}>
      <div className="book-month__week" aria-hidden="true">
        {WEEK.map((w, i) => (
          <span key={w} className={`t-label${i >= 5 ? " book-month__weekend" : ""}`}>
            {w}
          </span>
        ))}
      </div>
      <div className="book-month__grid" role="grid">
        {cells.map((d, i) => {
          if (!d) return <span key={`x${i}`} className="book-month__cell book-month__cell--blank" aria-hidden="true" />;
          const es = byDay.get(d) ?? [];
          const ev = events.filter((x) => x.date === d);
          const future = d > today;
          const lvl = shade(values.get(d) ?? 0, max);
          return (
            <button
              key={d}
              type="button"
              role="gridcell"
              className={`book-month__cell${d === today ? " book-month__cell--today" : ""}${future ? " book-month__cell--future" : ""}${es.length ? " book-month__cell--on" : ""}`}
              aria-label={`${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일${es.length ? ` · ${es.length}줄` : ""}${ev.length ? ` · 일정 ${ev[0]!.title}` : ""}`}
              onClick={() => onPickDay(d)}
            >
              <span className="book-month__num">{Number(d.slice(8))}</span>
              <span className="book-month__marks" aria-hidden="true">
                {lens
                  ? lvl > 0 && <span className={`book-month__mag book-month__mag--${lvl}`} style={{ "--g": grainVar(grain) } as CSSProperties} />
                  : grainsOfDay(es, lenses).map((g) => <span key={g} className="book-month__dot" style={{ "--g": grainVar(grainName(g)) } as CSSProperties} />)}
              </span>
              {ev[0] && <span className="book-month__ev">{ev[0].title}</span>}
            </button>
          );
        })}
      </div>
      <p className="book-month__foot t-caption">
        {days ? `기록한 날 ${days}일 · ${entries.filter((e) => e.date.startsWith(month)).length}줄` : "이 달은 아직 비어 있어요."}
        {events.length > 0 && ` · 일정 ${events.length}`}
      </p>
    </section>
  );
}
