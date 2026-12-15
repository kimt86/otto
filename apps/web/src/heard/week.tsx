// 지난 날 — 일주일 막대 #/heard/week?end=&q=(O-59 — 시안 ② 「주간」을 ① 지면 문법으로).
//   날마다 세로 막대 하나(0~24시), 대화는 그 시각·길이만큼 띠. 출처는 먹 무늬로 가른다(색 아님 — design.md §1-3): 안경 먹 면 · Omi 빗금 · 브라우저 점 · 바깥 마이크 빈 틀.
//   찾기 칸에 넣으면 일치한 자리가 막대 위 인주 눈금으로 찍히고, 아래에 날마다 결과 줄. 날(막대·날짜)을 누르면 그날 지면(#/heard/talks/day/<날>).
//   자료: GET /api/heard/week?end=&q=(core — 요약을 새로 부르지 않는 가벼운 길).
import { localDay, localHm, wallClock } from "@otto/shared/tz";
import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { Icon, Page, WordLinks } from "../design/index.ts";
import { HEARD_WEEK_HASH, talkDayHash, talkHash, TALKS_HASH } from "../nav.ts";
import { t as tr, useT } from "../i18n.ts";
import { heardApi2, type TalkSource, type WeekData } from "./heard-api.ts";
import { marked } from "./ask.tsx";
import { sourceWord } from "./paper.tsx";

const DAY_MS = 86_400_000;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
/** 그 시각이 그날(주인 시간대) 몇 분째인가 */
const minuteOfDay = (iso: string) => {
  const d = wallClock(Date.parse(iso));
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};
const weekHash = (end: string, q: string) => `${HEARD_WEEK_HASH}?end=${end}${q ? `&q=${encodeURIComponent(q)}` : ""}`;
const SOURCES: TalkSource[] = ["glasses", "omi", "phone", "external"];

/** 띠 하나의 위치(막대 높이에 대한 %): 짧은 대화도 보이게 최소 0.8% */
export function bandBox(startedAt: string, endedAt: string): { top: number; height: number } {
  const a = minuteOfDay(startedAt);
  const sameDay = localDay(Date.parse(startedAt)) === localDay(Date.parse(endedAt));
  const b = sameDay ? Math.max(a, minuteOfDay(endedAt)) : 1440;
  return { top: (a / 1440) * 100, height: Math.max(0.8, ((b - a) / 1440) * 100) };
}

export function WeekBody({ data, end, q, today, onSearch }: { data: WeekData | null; end: string; q: string; today: string; onSearch: (q: string) => void }) {
  useT();
  const [text, setText] = useState(q);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSearch(text.trim());
  };
  const days = data?.days ?? [];
  const hitsBy = new Map<string, WeekData["hits"]>();
  for (const h of data?.hits ?? []) hitsBy.set(h.date, [...(hitsBy.get(h.date) ?? []), h]);
  const titleOf = new Map(days.flatMap((d) => d.talks.map((t) => [t.id, t] as const)));
  const label = (date: string) => {
    const d = wallClock(Date.parse(`${date}T03:00:00Z`));
    return { n: d.getUTCDate(), w: tr("heard.weekdaysShort").split(" ")[d.getUTCDay()] ?? "", mon: tr("heard.months").split(" ")[d.getUTCMonth()] ?? "" };
  };
  const first = days[0] ? label(days[0].date) : null;
  const last = days.at(-1) ? label(days.at(-1)!.date) : null;
  return (
    <Page
      className="hp hp-week"
      eyebrow={first && last ? tr("heard.weekRange", { a: `${first.mon} ${first.n}`, b: `${last.mon} ${last.n}` }) : tr("heard.pastDays")}
      title={tr("heard.weekTitle")}
      label={tr("heard.weekTitle")}
    >
      <form className="hp-ask hp-week__find" role="search" onSubmit={submit}>
        <Icon name="search" size={16} />
        <input className="hp-ask__input" type="search" value={text} placeholder={tr("heard.weekFind")} aria-label={tr("heard.weekFind")} onChange={(e) => setText(e.target.value)} maxLength={50} />
        {q && data && <span className="t-caption">{tr("heard.hitsN", { n: data.hits.length })}</span>}
      </form>

      <div className="hp-bars" data-block="week-bars" role="list">
        <div className="hp-bars__axis" aria-hidden="true">
          {[0, 6, 12, 18, 24].map((h) => (
            <span key={h} style={{ top: `${(h / 24) * 100}%` } as CSSProperties}>
              {h}
            </span>
          ))}
        </div>
        {days.map((d) => {
          const l = label(d.date);
          const empty = d.talks.length === 0;
          return (
            <a key={d.date} className={`hp-bar${d.date === today ? " is-today" : ""}${empty ? " is-empty" : ""}`} href={talkDayHash(d.date)} role="listitem" data-day={d.date} aria-label={tr("heard.weekDayLabel", { mon: l.mon, d: l.n, w: l.w, n: d.talks.length })}>
              <span className="hp-bar__col">
                {d.talks.map((t) => {
                  const b = bandBox(t.startedAt, t.endedAt);
                  return <i key={t.id} className={`hp-band hp-band--${t.source}`} style={{ top: `${b.top}%`, height: `${b.height}%` } as CSSProperties} />;
                })}
                {(hitsBy.get(d.date) ?? []).map((h, i) => (
                  <b key={i} className="hp-tick" style={{ top: `${(minuteOfDay(h.at) / 1440) * 100}%` } as CSSProperties} />
                ))}
              </span>
              <span className="hp-bar__n">{l.n}</span>
              <span className="hp-bar__w">{l.w}</span>
            </a>
          );
        })}
      </div>
      <p className="hp-legend" aria-label={tr("heard.legend")}>
        {SOURCES.map((s) => (
          <span key={s}>
            <i className={`hp-band hp-band--${s}`} aria-hidden="true" />
            {sourceWord(s)}
          </span>
        ))}
        {q && (
          <span>
            <b className="hp-tick hp-tick--legend" aria-hidden="true" />「{q}」
          </span>
        )}
      </p>

      <div className="hp-week__list" data-block="week-list">
        {[...days].reverse().map((d) => {
          const hits = hitsBy.get(d.date) ?? [];
          if (q ? !hits.length : !d.talks.length) return null;
          const l = label(d.date);
          return (
            <section key={d.date} className="hp-sect hp-week__day" data-day={d.date}>
              <div className="hp-sect__head">
                <a className="t-label" href={talkDayHash(d.date)}>
                  {tr("heard.dayTitle", { mon: l.mon, d: l.n, w: l.w })}
                  {d.date === today ? ` · ${tr("heard.today")}` : ""}
                </a>
                <span className="t-caption">{q ? tr("heard.hitsN", { n: hits.length }) : tr("heard.talksN", { n: d.talks.length })}</span>
              </div>
              <ol className="hp-hits">
                {q
                  ? hits.map((h, i) => {
                      const t = titleOf.get(h.talkId);
                      return (
                        <li key={i} className="hp-hit">
                          <span className="hp-hit__d">{localHm(Date.parse(h.at))}</span>
                          <a className="hp-hit__main" href={talkHash(h.talkId)}>
                            <span className="hp-hit__t">
                              {t && <i className={`hp-band hp-band--${t.source} hp-band--mark`} aria-hidden="true" />}
                              {t?.title ?? tr("heard.talk")}
                            </span>
                            <span className="hp-hit__s">「{marked(h.text, [q])}」</span>
                          </a>
                        </li>
                      );
                    })
                  : [...d.talks].reverse().map((t) => (
                      <li key={t.id} className="hp-hit">
                        <span className="hp-hit__d">{localHm(Date.parse(t.startedAt))}</span>
                        <a className="hp-hit__main" href={talkHash(t.id)}>
                          <span className="hp-hit__t">
                            <i className={`hp-band hp-band--${t.source} hp-band--mark`} aria-hidden="true" />
                            {t.title ?? tr("heard.talk")}
                          </span>
                        </a>
                      </li>
                    ))}
              </ol>
            </section>
          );
        })}
        {data && q && !data.hits.length && <p className="t-caption hp-quiet">{tr("heard.weekNoHits", { q })}</p>}
      </div>

      <WordLinks
        className="hp-end"
        items={[
          ...(data && days[0] && days[0].date > data.minDate ? [{ label: tr("heard.weekPrev"), href: weekHash(addDays(end, -7), q) }] : []),
          ...(end < today ? [{ label: tr("heard.weekNext"), href: weekHash(addDays(end, 7) > today ? today : addDays(end, 7), q) }] : []),
          { label: tr("heard.allDays"), href: TALKS_HASH },
        ]}
      />
    </Page>
  );
}

export function WeekPage({ hash, onError }: { hash: string; onError: (e: unknown) => void }) {
  const qs = new URLSearchParams(hash.includes("?") ? hash.slice(hash.indexOf("?") + 1) : "");
  const today = localDay(Date.now());
  const endQ = qs.get("end");
  const end = endQ && /^\d{4}-\d{2}-\d{2}$/.test(endQ) && endQ <= today ? endQ : today;
  const q = (qs.get("q") ?? "").trim();
  const [data, setData] = useState<WeekData | null>(null);
  const err = useRef(onError);
  err.current = onError;
  useEffect(() => {
    let live = true;
    heardApi2
      .week(end, q || undefined)
      .then((r) => live && setData(r && Array.isArray(r.days) ? r : null))
      .catch((e: unknown) => live && err.current(e));
    return () => {
      live = false;
    };
  }, [end, q]);
  return <WeekBody key={`${end}:${q}`} data={data} end={end} q={q} today={today} onSearch={(x) => void (location.hash = weekHash(end, x))} />;
}
