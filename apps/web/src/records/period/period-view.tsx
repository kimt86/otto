// 기록을 날짜로 보기(O-64) — 기록장 「전부」의 날·주·달·해 지면 조각. 장부(book/book.tsx)가 머리·렌즈 줄 아래에 놓는다.
//   표제(PeriodTitle): 눈썹(해 · 오늘) + display 표제(「12월 15일 화」「12월 14일 – 20일」「12월」「2026」) + 사실 한 줄 + 앞뒤 낱말·날짜 고르기.
//   요약(PeriodSummary): 주·달·해 — OTTO 가 쓴 것이면 Lead(인주 점) 머리 문장 + 큰 일 줄(여백 날짜 · 한 줄), 규칙 목록이면 점 없이 같은 꼴.
//     줄을 누르면 그날(해는 그날) 지면으로. 뒤에서 쓰는 중이면 OTTO 점이 생각 중 + caption.
//   주의 날 줄(WeekDays) · 해의 달 줄(YearMonths): 여백 날짜 · 큰 일 둘 · 오른쪽 수. 누르면 그날·그 달.
//   하루 흐름(SituationDay, O-66): 하루 지면 맨 위 — 눈썹 「하루 흐름」 + 머리 문장 + 시간 순 줄(안경 「지금 상황」을 밤 12시에 정리한 것).
//   하루의 들은 대화·끝낸 할 일 줄(ExtraRow): 장부 줄과 같은 틀(시각 · 점 · 눈썹 낱말 + 내용 + caption). 들은 대화는 그 대화 지면으로.
import { useRef, type CSSProperties, type ReactNode } from "react";
import { GrainDot, Lead, WordLink } from "../../design/index.ts";
import { useT } from "../../i18n.ts";
import { addDays, dayHeadText, dayNumText, monthName, weekdayKo } from "../book/dates.ts";
import { talkHref, type DayLine, type PeriodItem, type PeriodKind, type PeriodView } from "./period-api.ts";
import "./period.css";

const num = (s: string) => Number(s);

/** 주 표제 「12월 14일 – 20일」(달이 바뀌면 「11월 30일 – 12월 6일」) */
export function weekTitle(start: string, end: string, en = false): string {
  if (en) {
    const f = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(num(iso.slice(0, 4)), num(iso.slice(5, 7)) - 1, num(iso.slice(8, 10))).toLocaleDateString("en-US", o);
    return start.slice(5, 7) === end.slice(5, 7) ? `${f(start, { month: "short", day: "numeric" })} – ${num(end.slice(8, 10))}` : `${f(start, { month: "short", day: "numeric" })} – ${f(end, { month: "short", day: "numeric" })}`;
  }
  const a = `${num(start.slice(5, 7))}월 ${num(start.slice(8, 10))}일`; // i18n-ignore — 한국어 날짜 글
  const b = start.slice(5, 7) === end.slice(5, 7) ? `${num(end.slice(8, 10))}일` : `${num(end.slice(5, 7))}월 ${num(end.slice(8, 10))}일`; // i18n-ignore — 한국어 날짜 글
  return `${a} – ${b}`;
}

/** 사실 한 줄: 「기록 7 · 대화 2 · 끝낸 일 3 · 사진 6장」 */
export function factLine(c: PeriodView["counts"] | undefined, t: ReturnType<typeof useT>): string {
  if (!c) return "";
  return [
    c.records ? t("records.periodFactRecords", { n: c.records }) : "",
    c.heard ? t("records.periodFactHeard", { n: c.heard }) : "",
    c.todos ? t("records.periodFactTodos", { n: c.todos }) : "",
    c.photos ? t("records.periodFactPhotos", { n: c.photos }) : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** 날짜 고르기: 낱말 + 숨은 date 입력(누르면 기기 날짜 고르기를 연다) */
function PickDate({ value, max, onPick }: { value: string; max: string; onPick: (d: string) => void }) {
  const t = useT();
  const ref = useRef<HTMLInputElement>(null);
  return (
    <span className="period-pick">
      <WordLink
        label={t("records.periodPick")}
        onClick={() => {
          const el = ref.current;
          if (!el) return;
          try {
            if (typeof el.showPicker === "function") return el.showPicker();
          } catch {
            /* 아래로 */
          }
          el.focus();
          el.click();
        }}
      />
      <input ref={ref} className="period-pick__input" type="date" value={value} max={max} aria-label={t("records.periodPick")} tabIndex={-1} onChange={(e) => e.target.value && onPick(e.target.value)} />
    </span>
  );
}

export interface PeriodGo {
  (kind: PeriodKind, key?: string): void;
}

/** 표제 — 눈썹 · 큰 글 · 사실 한 줄 · 앞뒤 · 날짜 고르기 · 지금으로 */
export function PeriodTitle({ kind, at, start, end, today, view, go, en }: { kind: PeriodKind; at: string; start: string; end: string; today: string; view: PeriodView | null; go: PeriodGo; en: boolean }) {
  const t = useT();
  const isNow = today >= start && today <= end;
  const year = start.slice(0, 4);
  let big: ReactNode;
  let eyebrow: string;
  let prev: [string, string];
  let next: [string, string] | null;
  let nowWord: string;
  if (kind === "day") {
    big = dayHeadText(at);
    eyebrow = isNow ? `${year} · ${t("records.today")}` : year;
    prev = [addDays(at, -1), `← ${dayNumText(addDays(at, -1))} ${weekdayKo(addDays(at, -1))}`];
    next = addDays(at, 1) <= today ? [addDays(at, 1), `${dayNumText(addDays(at, 1))} ${weekdayKo(addDays(at, 1))} →`] : null;
    nowWord = t("records.backToToday");
  } else if (kind === "week") {
    big = weekTitle(start, end, en);
    eyebrow = `${year} · ${isNow ? t("records.periodThisWeek") : t("records.zoomWeek")}`;
    prev = [addDays(start, -7), t("records.periodPrevWeek")];
    next = addDays(start, 7) <= today ? [addDays(start, 7), t("records.periodNextWeek")] : null;
    nowWord = t("records.periodToThisWeek");
  } else if (kind === "month") {
    const m = num(start.slice(5, 7));
    big = en ? (
      <span className="book-title__num">{monthName(m)}</span>
    ) : (
      <>
        <span className="book-title__num">{m}</span>월{/* i18n-ignore — 한국어 「12월」 큰 숫자 + 월 */}
      </>
    );
    eyebrow = year;
    const p = new Date(num(year), m - 2, 1);
    const n = new Date(num(year), m, 1);
    const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    prev = [key(p), `← ${monthName(p.getMonth() + 1, true)}`];
    next = key(n) <= today.slice(0, 7) ? [key(n), `${monthName(n.getMonth() + 1, true)} →`] : null;
    nowWord = t("records.periodToThisMonth");
  } else {
    big = <span className="book-title__num">{year}</span>;
    eyebrow = isNow ? t("records.periodThisYear") : t("records.zoomYear");
    prev = [String(num(year) - 1), `← ${num(year) - 1}`];
    next = num(year) + 1 <= num(today.slice(0, 4)) ? [String(num(year) + 1), `${num(year) + 1} →`] : null;
    nowWord = t("records.periodToThisYear");
  }
  const facts = factLine(view?.counts, t);
  return (
    <div className="book-title period-title" data-period={kind}>
      <p className="t-label book-title__eyebrow">{eyebrow}</p>
      <h1 className="t-display book-title__big period-title__big">{big}</h1>
      <p className="t-caption period-title__facts">{view ? facts || t("records.periodNothing") : " "}</p>
      <p className="d-words period-title__nav">
        <WordLink label={prev[1]} onClick={() => go(kind, prev[0])} />
        {next && (
          <>
            <span className="d-words__sep" aria-hidden="true"> · </span>
            <WordLink label={next[1]} onClick={() => go(kind, next[0])} />
          </>
        )}
        <span className="d-words__sep" aria-hidden="true"> · </span>
        <PickDate value={kind === "day" ? at : start} max={today} onPick={(d) => go(kind, d)} />
        {!isNow && (
          <>
            <span className="d-words__sep" aria-hidden="true"> · </span>
            <WordLink label={nowWord} onClick={() => go(kind)} />
          </>
        )}
      </p>
    </div>
  );
}

/** 큰 일 줄의 여백 날짜 — 주·달은 「15 화」, 해는 「3.14」 */
const hlDate = (kind: PeriodKind, date: string) => (kind === "year" ? `${num(date.slice(5, 7))}.${num(date.slice(8, 10))}` : `${num(date.slice(8, 10))} ${weekdayKo(date)}`);

/** 주·달·해 요약 */
export function PeriodSummary({ view, onPickDay, onRefresh, busy }: { view: PeriodView | null; onPickDay: (date: string) => void; onRefresh: () => void; busy: boolean }) {
  const t = useT();
  if (!view?.summary) return <section className="period-sum period-sum--wait" aria-hidden="true" />;
  const s = view.summary;
  const thinking = view.refreshing || busy;
  const otto = s.from === "otto";
  return (
    <section className="period-sum" aria-label={t("records.periodSummary")} data-from={s.from}>
      {otto || thinking ? (
        <Lead state={thinking ? "thinking" : "idle"} eyebrow={t("records.periodBig")}>
          {s.headline}
        </Lead>
      ) : (
        <div className="period-sum__rule">
          <p className="t-label period-sum__eyebrow">{t("records.periodBig")}</p>
          <p className="t-lead period-sum__head">{s.headline}</p>
        </div>
      )}
      {thinking && <p className="t-caption period-sum__note">{t("records.periodWriting")}</p>}
      {s.highlights.length > 0 && (
        <ol className="period-hl">
          {s.highlights.map((h, i) => (
            <li key={`${h.date}-${i}`} className="period-hl__row">
              <button type="button" className="period-hl__line" onClick={() => onPickDay(h.date)}>
                <span className="period-hl__date t-caption">{hlDate(view.kind, h.date)}</span>
                <span className="period-hl__text t-body">{h.text}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
      {view.items.length === 0 && view.counts.records + view.counts.heard + view.counts.todos > 0 && (
        <p className="d-words period-sum__acts">
          <WordLink label={busy ? t("records.periodWritingShort") : t("records.periodRewrite")} disabled={thinking} onClick={onRefresh} />
        </p>
      )}
    </section>
  );
}

/** 주의 날 줄 — 이레 모두(빈 날은 조용히), 앞날은 누르지 않는다 */
export function WeekDays({ start, days, today, onPickDay }: { start: string; days: DayLine[]; today: string; onPickDay: (date: string) => void }) {
  const t = useT();
  const by = new Map(days.map((d) => [d.date, d]));
  return (
    <section className="period-days" aria-label={t("records.periodDays")}>
      <p className="t-label period-days__head">{t("records.periodDays")}</p>
      <ol className="period-days__list">
        {Array.from({ length: 7 }, (_, i) => {
          const date = addDays(start, i);
          const d = by.get(date);
          const future = date > today;
          return (
            <li key={date} className={`period-day${d ? "" : " period-day--quiet"}${date === today ? " period-day--today" : ""}`}>
              <button type="button" className="period-day__line" disabled={future} onClick={() => onPickDay(date)}>
                <span className="period-day__date">
                  <span className="period-day__num">{num(date.slice(8, 10))}</span>
                  <span className="t-caption period-day__wd">{weekdayKo(date)}</span>
                </span>
                <span className="period-day__top t-body">{d ? d.top.join(" · ") : future ? "" : t("records.periodQuietDay")}</span>
                <span className="period-day__n t-caption">{d ? d.count : ""}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** 해의 달 줄 — 열두 달, 앞 달은 누르지 않는다 */
export function YearMonths({ year, days, today, onPickMonth }: { year: string; days: DayLine[]; today: string; onPickMonth: (month: string) => void }) {
  const t = useT();
  const by = new Map(days.map((d) => [d.date, d]));
  return (
    <section className="period-days period-days--year" aria-label={t("records.periodMonths")}>
      <p className="t-label period-days__head">{t("records.periodMonths")}</p>
      <ol className="period-days__list">
        {Array.from({ length: 12 }, (_, i) => {
          const month = `${year}-${String(i + 1).padStart(2, "0")}`;
          const d = by.get(month);
          const future = month > today.slice(0, 7);
          return (
            <li key={month} className={`period-day${d ? "" : " period-day--quiet"}${today.startsWith(month) ? " period-day--today" : ""}`}>
              <button type="button" className="period-day__line" disabled={future} onClick={() => onPickMonth(month)}>
                <span className="period-day__date">
                  <span className="period-day__num">{monthName(i + 1, true)}</span>
                </span>
                <span className="period-day__top t-body">{d ? d.top.join(" · ") : ""}</span>
                <span className="period-day__n t-caption">{d ? d.count : ""}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** 하루 흐름(O-66) — 그날 「지금 상황」 줄을 밤에 정리한 한 장 */
export function SituationDay({ item }: { item: PeriodItem }) {
  const t = useT();
  const lines = (item.detail ?? "")
    .split("\n")
    .map((l) => l.replace(/^\s*[-*]\s*/, "").trim())
    .filter(Boolean);
  return (
    <section className="period-sit" aria-label={t("records.periodSituation")} data-part="situation-day">
      <p className="t-label period-sit__eyebrow">{t("records.periodSituation")}</p>
      <p className="t-lead period-sit__head">{item.title}</p>
      {lines.length > 0 && (
        <ul className="period-sit__lines">
          {lines.map((l, i) => (
            <li key={i} className="t-body period-sit__line">
              {l}
            </li>
          ))}
        </ul>
      )}
      <p className="t-caption period-sit__note">{t("records.periodSituationNote")}</p>
    </section>
  );
}

/** 하루 지면의 들은 대화·끝낸 할 일 한 줄(장부 줄과 같은 틀) */
export function ExtraRow({ item, index }: { item: PeriodItem; index: number }) {
  const t = useT();
  const href = talkHref(item.ref);
  const kicker = item.app === "calendar" ? t("records.periodEvent") : item.kind;
  const body = (
    <>
      <span className="book-row__time">{item.time ?? ""}</span>
      <span className="book-row__dot">
        <GrainDot grain="ink-3" label={kicker} />
      </span>
      <span className="book-row__body">
        <span className="book-line">
          <span className="book-line__main">
            <span className={`book-line__text t-body${item.source === "todo" ? " period-extra--done" : ""}`}>
              <span className="book-line__kicker t-label">{kicker}</span>
              {item.title}
            </span>
            {item.detail && <span className="book-line__sub t-caption">{item.detail}</span>}
          </span>
        </span>
      </span>
    </>
  );
  return (
    <li className={`book-row period-extra period-extra--${item.source}`} data-extra={item.ref} style={{ "--i": index } as CSSProperties}>
      {href ? (
        <a className="book-row__line" href={href}>
          {body}
        </a>
      ) : (
        <div className="book-row__line book-row__line--static">{body}</div>
      )}
    </li>
  );
}
