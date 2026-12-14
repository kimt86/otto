// 달 줌 — docs/design.md §5.3 「줌 · 달」. 예전 「캘린더」가 이것이다.
// 달 한 장: 7열 격자(월요일 시작)에 날짜 숫자(명조)와 그날의 농담. 전부 렌즈 = 종류의 결 점(많아야 넷), 다른 렌즈 = 그 값 크기의 점 하나.
// 렌즈의 점 크기는 값의 제곱근 눈금(가장 큰 날 = 14px) — 한 날이 아주 커도 다른 날의 크기 차이가 읽힌다. 돈은 점 아래 만 원 단위 숫자(「71」「2.1」).
// 일정(캘린더 기록)은 날 칸 아래 글자 한 줄 — 칸 폭에 드는 글자까지만 온전히 보이고(글자 단위로 줄을 끊어 둘째 줄부터 숨김),
// 잘렸을 때만 끝 글자가 페이드된다. 일정이 여럿인 날은 그 줄 오른쪽 끝에 「+2」. 일정도 기록도 없는 주는 줄 높이가 낮다(J3-4).
// 폰(칸 폭이 좁은 <1100px, J4-5): 칸 안의 일정 글은 낱말 중간에서 잘려 깨진 글처럼 보이므로 숨기고, 칸에는 ink-3 짧은 가로선(일정 있음)과
// 여럿이면 선 옆 숫자만 둔다. 제목은 달 한 장 아래 「이 달 일정」 줄 목록(날짜 명조 + 제목 온전히)에서 읽는다. 넓은 화면은 목록 없이 칸 안 글 그대로.
// 날(또는 목록의 줄)을 누르면 그날 줄로(날 줌).
import type { CSSProperties } from "react";
import type { Entry, LensDef } from "../lens-types.ts";
import { dayValues, grainsOfDay, shade } from "./book-data.ts";
import { monthDayText, monthGrid, monthName, weekdayKo, weekHeads } from "./dates.ts";
import { useT } from "../../i18n.ts";
import { grainName } from "./lens-registry.ts";
import { grainVar } from "../../design/index.ts";
import "./zoom-month.css";

export interface CalEvent {
  date: string;
  title: string;
  time?: string;
}

/** 값 → 점 지름(px): 제곱근 눈금, 4~14 */
export const magSize = (v: number, max: number) => (v > 0 && max > 0 ? Math.round((4 + 10 * Math.sqrt(Math.min(v, max) / max)) * 2) / 2 : 0);

/** 원 → 만 원 단위 글(「71」「2.1」「0.3」) */
export function manWon(v: number): string {
  const m = v / 10_000;
  if (m >= 10) return String(Math.round(m));
  const t = Math.round(m * 10) / 10;
  return t > 0 ? String(t) : "0.1";
}

/** 일정 글의 대략 폭(em) — 시험 모드 390px 에서 잰 값(본문 sans, 자간 −0.02em): 한글·한자 0.85, 영문 대문자 0.68, 숫자 0.58, 소문자 0.52, 빈칸 0.24.
 *  이 폭이 칸 폭보다 클 때만 CSS 가 끝을 페이드한다(zoom-month.css). 어림이 틀려도 글자 조각은 생기지 않는다 — 페이드 여부만 갈린다. */
export function textEm(s: string): number {
  let w = 0;
  for (const ch of s) {
    if (/\s/.test(ch)) w += 0.24;
    else if (/[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af\u3000-\u9fff\uff00-\uffef]/.test(ch)) w += 0.85;
    else if (/[A-Z]/.test(ch)) w += 0.68;
    else if (/[0-9]/.test(ch)) w += 0.58;
    else if (/[a-z]/.test(ch)) w += 0.52;
    else w += 0.4;
  }
  return Math.round(w * 100) / 100;
}

/** 하루 일정 순서: 종일(시각 없음) 먼저, 그다음 시각 순 */
export const sortEvents = (es: CalEvent[]) => [...es].sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""));

/** 7칸씩 끊은 주마다 일정도 기록도 없으면 true(빈 칸은 셈에서 뺀다) */
export function quietWeeks(cells: (string | null)[], busy: (d: string) => boolean): boolean[] {
  const out: boolean[] = [];
  for (let i = 0; i < cells.length; i += 7) out.push(!cells.slice(i, i + 7).some((d) => d && busy(d)));
  return out;
}

export function ZoomMonth({ month, entries, events, lens, lenses, today, onPickDay }: { month: string; entries: Entry[]; events: CalEvent[]; lens: LensDef | null; lenses: LensDef[]; today: string; onPickDay: (date: string) => void }) {
  const t = useT();
  const cells = monthGrid(month);
  const byDay = new Map<string, Entry[]>();
  for (const e of entries) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e]);
  const values = dayValues(entries, lens);
  const max = Math.max(0, ...values.values());
  const days = [...byDay.keys()].filter((d) => d.startsWith(month)).length;
  const grain = lens ? grainName(lens.grain) : "";
  const evByDay = new Map<string, CalEvent[]>();
  for (const x of events) evByDay.set(x.date, [...(evByDay.get(x.date) ?? []), x]);
  const quiet = quietWeeks(cells, (d) => byDay.has(d) || evByDay.has(d));
  return (
    <section className="book-month" aria-label={monthName(Number(month.slice(5, 7)))}>
      <div className="book-month__week" aria-hidden="true">
        {weekHeads().map((w, i) => (
          <span key={w} className={`t-label${i >= 5 ? " book-month__weekend" : ""}`}>
            {w}
          </span>
        ))}
      </div>
      <div className="book-month__grid" role="grid">
        {cells.map((d, i) => {
          const q = quiet[Math.floor(i / 7)] ? " book-month__cell--quiet" : "";
          if (!d) return <span key={`x${i}`} className={`book-month__cell book-month__cell--blank${q}`} aria-hidden="true" />;
          const es = byDay.get(d) ?? [];
          const ev = sortEvents(evByDay.get(d) ?? []);
          const future = d > today;
          const lvl = shade(values.get(d) ?? 0, max);
          return (
            <button
              key={d}
              type="button"
              role="gridcell"
              className={`book-month__cell${q}${d === today ? " book-month__cell--today" : ""}${future ? " book-month__cell--future" : ""}${es.length ? " book-month__cell--on" : ""}`}
              aria-label={`${monthDayText(d)}${es.length ? ` · ${t("records.lines", { count: es.length })}` : ""}${ev.length ? ` · ${t("records.eventsList", { list: ev.map((x) => x.title).join(", ") })}` : ""}`}
              onClick={() => onPickDay(d)}
            >
              <span className="book-month__num">{Number(d.slice(8))}</span>
              <span className="book-month__marks" aria-hidden="true">
                {lens
                  ? lvl > 0 && <span className="book-month__mag" style={{ "--g": grainVar(grain), width: magSize(values.get(d) ?? 0, max), height: magSize(values.get(d) ?? 0, max) } as CSSProperties} />
                  : grainsOfDay(es, lenses).map((g) => <span key={g} className="book-month__dot" style={{ "--g": grainVar(grainName(g)) } as CSSProperties} />)}
              </span>
              {lens?.id === "money" && lvl > 0 && <span className="book-month__val">{manWon(values.get(d) ?? 0)}</span>}
              {ev[0] && (
                <span className="book-month__tick" aria-hidden="true">
                  <span className="book-month__tick-line" />
                  {ev.length > 1 && <span className="book-month__tick-n">{ev.length}</span>}
                </span>
              )}
              {ev[0] && (
                <span className="book-month__evs" aria-hidden="true">
                  <span className="book-month__ev" style={{ "--ev-w": `${textEm(ev[0].title)}em` } as CSSProperties}>
                    {ev[0].title}
                  </span>
                  {ev.length > 1 && <span className="book-month__more">+{ev.length - 1}</span>}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {events.some((x) => x.date.startsWith(month)) && <MonthAgenda month={month} events={events} today={today} onPickDay={onPickDay} />}
      <p className="book-month__foot t-caption">
        {days ? t("records.glanceSum", { days, lines: entries.filter((e) => e.date.startsWith(month)).length }) : t("records.monthEmpty")}
        {events.length > 0 && ` · ${t("records.eventsN", { count: events.length })}`}
      </p>
    </section>
  );
}

/** 「이 달 일정」 줄 목록(폰에서만 보인다 — zoom-month.css). 날짜 순, 한 날 안은 종일 먼저·시각 순. 날짜는 그날 첫 줄에만. */
export function MonthAgenda({ month, events, today, onPickDay }: { month: string; events: CalEvent[]; today: string; onPickDay: (date: string) => void }) {
  const t = useT();
  const byDay = new Map<string, CalEvent[]>();
  for (const x of [...events].filter((x) => x.date.startsWith(month)).sort((a, b) => a.date.localeCompare(b.date))) byDay.set(x.date, [...(byDay.get(x.date) ?? []), x]);
  return (
    <section className="book-month__agenda" aria-label={t("records.monthAgenda")}>
      <h3 className="book-month__agenda-head t-label">{t("records.monthAgenda")}</h3>
      <ul className="book-month__agenda-list">
        {[...byDay].map(([d, es]) => (
          <li key={d} className={`book-month__aday${d === today ? " book-month__aday--today" : ""}${d < today ? " book-month__aday--past" : ""}`}>
            <button type="button" className="book-month__aday-btn" aria-label={`${monthDayText(d)} ${weekdayKo(d)} · ${t("records.eventsN", { count: es.length })}`} onClick={() => onPickDay(d)}>
              <span className="book-month__adate" aria-hidden="true">
                <span className="book-month__adate-n">{Number(d.slice(8))}</span>
                <span className="book-month__adate-w">{weekdayKo(d)}</span>
              </span>
              <span className="book-month__aevs">
                {sortEvents(es).map((x, i) => (
                  <span key={i} className="book-month__aev">
                    <span className="book-month__aev-t">{x.title}</span>
                    <span className="book-month__aev-time">{x.time ?? t("records.calAllDay")}</span>
                  </span>
                ))}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
