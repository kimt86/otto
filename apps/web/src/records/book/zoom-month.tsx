// 달 줌 — docs/design.md §5.3 「줌 · 달」. 예전 「캘린더」가 이것이다.
// 달 한 장: 7열 격자(월요일 시작)에 날짜 숫자(명조)와 그날의 농담. 전부 렌즈 = 종류의 결 점(많아야 넷), 다른 렌즈 = 그 값 크기의 점 하나.
// 렌즈의 점 크기는 값의 제곱근 눈금(가장 큰 날 = 14px) — 한 날이 아주 커도 다른 날의 크기 차이가 읽힌다. 돈은 점 아래 만 원 단위 숫자(「71」「2.1」).
// 일정(캘린더 기록)은 날 칸 아래 글자 한 줄(말줄임 없이 칸 폭만큼, 오른쪽 페이드). 날을 누르면 그날 줄로(날 줌).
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

/** 값 → 점 지름(px): 제곱근 눈금, 4~14 */
export const magSize = (v: number, max: number) => (v > 0 && max > 0 ? Math.round((4 + 10 * Math.sqrt(Math.min(v, max) / max)) * 2) / 2 : 0);

/** 원 → 만 원 단위 글(「71」「2.1」「0.3」) */
export function manWon(v: number): string {
  const m = v / 10_000;
  if (m >= 10) return String(Math.round(m));
  const t = Math.round(m * 10) / 10;
  return t > 0 ? String(t) : "0.1";
}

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
                  ? lvl > 0 && <span className="book-month__mag" style={{ "--g": grainVar(grain), width: magSize(values.get(d) ?? 0, max), height: magSize(values.get(d) ?? 0, max) } as CSSProperties} />
                  : grainsOfDay(es, lenses).map((g) => <span key={g} className="book-month__dot" style={{ "--g": grainVar(grainName(g)) } as CSSProperties} />)}
              </span>
              {lens?.id === "money" && lvl > 0 && <span className="book-month__val">{manWon(values.get(d) ?? 0)}</span>}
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
