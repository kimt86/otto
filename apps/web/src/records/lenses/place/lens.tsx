// 다닌 곳 렌즈(D2-5, docs/design.md §5.3) — 여행 기록.
// 대표 자리: 다가오는 여행이 있으면 「D-13」 큰 숫자 + 이름, 아래 여행별 묶음(해마다 label, 여행 이름 명조 + 날짜 범위).
// 줄: 곳 이름 + 날짜 범위(「12.4 – 12.6 · 2박 3일」). 펼침: 이름·곳·날짜·메모를 그 자리에서 고친다.
import { useState } from "react";
import { Field } from "../../../design/field.tsx";
import { WordLinks } from "../../../design/words.tsx";
import type { DateRange, Entry, LensDef } from "../../lens-types.ts";
import { recordsApi, type RecordData } from "../../records-api.ts";
import { rangeLabel } from "../../travel/travel-model.ts";
import { cached, dateOf, lensChanged, todayIso } from "../../writing/lens-kit.ts";
import { useLoad } from "../../writing/use-load.ts";
import "./lens.css";

const str = (v: unknown) => (typeof v === "string" ? v : "");
const all = () => cached("place:all", 15_000, () => recordsApi.list("travel", { limit: 500 }));

/** 구간과 겹치는 여행 → 시작한 날 줄(구간 앞에서 시작했으면 구간 첫날) */
export function placeEntries(rows: RecordData[], range: DateRange): Entry[] {
  return rows.flatMap((r) => {
    const start = str(r.startDate);
    const end = str(r.endDate) || start;
    if (!start || end < range.from || start > range.to) return [];
    const date = start < range.from ? range.from : start;
    return [{ id: `place-${r.id}`, lens: "place", date, title: str(r.title), raw: r }];
  });
}

async function load(range: DateRange): Promise<Entry[]> {
  return placeEntries((await all()).records, range);
}

function Line({ entry }: { entry: Entry }) {
  const r = entry.raw as RecordData;
  const place = str(r.place);
  return (
    <span className="place-line">
      <span className="place-line__name">
        {str(r.title)}
        {place && !str(r.title).includes(place) && <span className="place-line__at"> · {place}</span>}
      </span>
      <span className="t-caption place-line__when">{rangeLabel(str(r.startDate) || null, str(r.endDate) || null)}</span>
    </span>
  );
}

function Editor({ entry, onDone, onDelete }: { entry: Entry; onDone(): void; onDelete?(): void }) {
  const r = entry.raw as RecordData;
  const [v, setV] = useState({ title: str(r.title), place: str(r.place), startDate: str(r.startDate), endDate: str(r.endDate), note: str(r.note) });
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof v) => (x: string) => setV((o) => ({ ...o, [k]: x }));
  const save = async () => {
    const changed: Record<string, string | null> = {};
    for (const k of Object.keys(v) as (keyof typeof v)[]) if (v[k] !== str(r[k])) changed[k] = v[k] || null;
    try {
      if (Object.keys(changed).length) await recordsApi.patch("travel", r.id, changed);
      lensChanged("place");
      onDone();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "저장하지 못했어요");
    }
  };
  return (
    <div className="place-edit">
      <Field label="여행" value={v.title} onChange={set("title")} />
      <Field label="곳" value={v.place} onChange={set("place")} />
      <div className="place-edit__dates">
        <Field label="떠난 날" type="date" value={v.startDate} onChange={set("startDate")} />
        <Field label="돌아온 날" type="date" value={v.endDate} onChange={set("endDate")} />
      </div>
      <Field label="메모" value={v.note} onChange={set("note")} />
      {err && <p className="t-caption t-seal">확인 필요 · {err}</p>}
      <WordLinks
        items={[
          { label: "저장", seal: true, onClick: () => void save() },
          {
            label: "지우기",
            onClick: async () => {
              if (onDelete) return onDelete();
              await recordsApi.remove("travel", r.id);
              lensChanged("place");
              onDone();
            },
          },
          { label: "그만", onClick: onDone },
        ]}
      />
    </div>
  );
}

/** 오늘에서 그날까지 남은 날 */
export const daysUntil = (iso: string, today: string) => Math.round((dateOf(iso).getTime() - dateOf(today).getTime()) / 86_400_000);

/** 여행 묶음: 다가오는 것(가까운 것 먼저) · 지금 가 있는 것 · 지난 것(해마다, 최근 먼저) */
export function tripGroups(rows: RecordData[], today: string) {
  const sorted = [...rows].filter((r) => str(r.startDate)).sort((a, b) => str(b.startDate).localeCompare(str(a.startDate)));
  const upcoming = sorted.filter((r) => str(r.startDate) > today).reverse();
  const now = sorted.filter((r) => str(r.startDate) <= today && (str(r.endDate) || str(r.startDate)) >= today);
  const past = sorted.filter((r) => (str(r.endDate) || str(r.startDate)) < today);
  const years = new Map<string, RecordData[]>();
  for (const r of past) {
    const y = str(r.startDate).slice(0, 4);
    years.set(y, [...(years.get(y) ?? []), r]);
  }
  return { upcoming, now, years: [...years] };
}

function Trip({ r }: { r: RecordData }) {
  return (
    <li className="place-trip">
      <span className="place-trip__name">{str(r.title)}</span>
      <span className="t-caption place-trip__when">
        {rangeLabel(str(r.startDate) || null, str(r.endDate) || null)}
        {str(r.note) ? ` · ${str(r.note)}` : ""}
      </span>
    </li>
  );
}

function Head() {
  const today = todayIso();
  const trips = useLoad(() => all(), []);
  if (!trips.data) return <section className="place-head" aria-busy="true" />;
  const g = tripGroups(trips.data.records, today);
  const next = g.upcoming[0];
  const yearCount = trips.data.records.filter((r) => str(r.startDate).startsWith(today.slice(0, 4)) && str(r.startDate) <= today).length;
  if (!trips.data.records.length)
    return (
      <section className="place-head">
        <p className="t-lead place-head__empty">다녀온 곳을 적으면 여행마다 묶여요.</p>
      </section>
    );
  return (
    <section className="place-head" aria-label="다닌 곳">
      {g.now[0] ? (
        <div className="place-next">
          <p className="t-label t-seal place-next__eyebrow">지금 가 있는 곳</p>
          <p className="t-display place-next__name">{str(g.now[0].title)}</p>
          <p className="t-caption place-next__when">{rangeLabel(str(g.now[0].startDate), str(g.now[0].endDate) || null)}</p>
        </div>
      ) : next ? (
        <div className="place-next">
          <p className="t-label place-next__eyebrow">다가오는 여행</p>
          <p className="place-next__d" aria-label={`${daysUntil(str(next.startDate), today)}일 남음`}>
            <span className="place-next__dl">D</span>−{daysUntil(str(next.startDate), today)}
          </p>
          <p className="t-title place-next__name">{str(next.title)}</p>
          <p className="t-caption place-next__when">
            {rangeLabel(str(next.startDate), str(next.endDate) || null)}
            {str(next.note) ? ` · ${str(next.note)}` : ""}
          </p>
        </div>
      ) : null}
      <p className="t-caption place-head__year">
        {today.slice(0, 4)}년에 다녀온 곳 {yearCount}
        {g.upcoming.length > 1 ? ` · 앞으로 ${g.upcoming.length}` : ""}
      </p>
      {g.years.map(([y, rows]) => (
        <div className="place-year" key={y}>
          <p className="t-label place-year__label">{y}</p>
          <ul className="place-year__list">
            {rows.map((r) => (
              <Trip key={r.id} r={r} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

const place: LensDef = {
  id: "place",
  label: "다닌 곳",
  grain: "--grain-place",
  order: 70,
  load,
  Head,
  Line,
  Editor,
  dayValue: (entries) => entries.length,
};

export default place;
