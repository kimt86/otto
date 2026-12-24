// 다닌 곳 렌즈(D2-5, docs/design.md §5.3) — 여행 기록.
// 대표 자리: 다가오는 여행이 있으면 「D-13」 큰 숫자 + 이름, 아래 올해 요약 한 줄. 여행별 묶음은 흐름(줄)에서만.
// 줄: 곳 이름 + 날짜 범위(「12.4 – 12.6 · 2박 3일」). 펼침: 여행 본문(사진·동영상)을 읽고, 이름·곳·날짜·메모를 그 자리에서 고친다.
import { useState } from "react";
import { Field } from "../../../design/field.tsx";
import { WordLinks } from "../../../design/words.tsx";
import type { DateRange, Entry, LensDef } from "../../lens-types.ts";
import { recordsApi, type RecordData } from "../../records-api.ts";
import { rangeLabel } from "../../travel/travel-model.ts";
import { cached, dateOf, lensChanged, todayIso } from "../../writing/lens-kit.ts";
import { useLoad } from "../../writing/use-load.ts";
import { DocBody } from "../../writing/writing.tsx";
import { t as tr, useT } from "../../../i18n.ts";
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
  const t = useT();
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
      setErr(e instanceof Error ? e.message : t("records.placeSaveFailed"));
    }
  };
  return (
    <div className="place-edit">
      {str(r.bodyMd).trim() && <DocBody md={str(r.bodyMd)} />}
      <Field label={t("records.placeTrip")} value={v.title} onChange={set("title")} />
      <Field label={t("records.placePlace")} value={v.place} onChange={set("place")} />
      <div className="place-edit__dates">
        <Field label={t("records.placeLeft")} type="date" value={v.startDate} onChange={set("startDate")} />
        <Field label={t("records.placeBack")} type="date" value={v.endDate} onChange={set("endDate")} />
      </div>
      <Field label={t("records.placeNote")} value={v.note} onChange={set("note")} />
      {err && <p className="t-caption t-seal">{t("records.placeCheck", { err })}</p>}
      <WordLinks
        items={[
          { label: t("records.placeSave"), seal: true, onClick: () => void save() },
          {
            label: t("records.photoDelete"),
            onClick: async () => {
              if (onDelete) return onDelete();
              await recordsApi.remove("travel", r.id);
              lensChanged("place");
              onDone();
            },
          },
          { label: t("records.placeCancel"), onClick: onDone },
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

function Head() {
  const t = useT();
  const today = todayIso();
  const trips = useLoad(() => all(), []);
  if (!trips.data) return <section className="place-head" aria-busy="true" />;
  const g = tripGroups(trips.data.records, today);
  const next = g.upcoming[0];
  const yearCount = trips.data.records.filter((r) => str(r.startDate).startsWith(today.slice(0, 4)) && str(r.startDate) <= today).length;
  // 대표 자리는 다가오는(지금 가 있는) 여행과 올해 요약 한 줄만 — 여행별 묶음은 흐름에만(D2-5 고칠 점 7)
  const lastTrip = g.years[0]?.[1][0];
  if (!trips.data.records.length)
    return (
      <section className="place-head">
        <p className="t-lead place-head__empty">{t("records.placeEmpty")}</p>
      </section>
    );
  return (
    <section className="place-head" aria-label={t("records.placeLens")}>
      {g.now[0] ? (
        <div className="place-next">
          <p className="t-label t-seal lens-eyebrow place-next__eyebrow">{t("records.placeNow")}</p>
          <p className="t-display place-next__name">{str(g.now[0].title)}</p>
          <p className="t-caption place-next__when">{rangeLabel(str(g.now[0].startDate), str(g.now[0].endDate) || null)}</p>
        </div>
      ) : next ? (
        <div className="place-next">
          <p className="t-label lens-eyebrow place-next__eyebrow">{t("records.placeUpcoming")}</p>
          <p className="place-next__d" aria-label={t("records.placeDaysLeft", { count: daysUntil(str(next.startDate), today) })}>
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
        {t("records.placeYear", { y: today.slice(0, 4), count: yearCount })}
        {lastTrip ? t("records.placeLastTrip", { title: str(lastTrip.title) }) : ""}
        {g.upcoming.length > 1 ? t("records.placeAhead", { count: g.upcoming.length }) : ""}
      </p>
    </section>
  );
}

const place: LensDef = {
  id: "place",
  get label() {
    return tr("records.placeLens");
  },
  grain: "--grain-place",
  order: 70,
  load,
  Head,
  Line,
  Editor,
  dayValue: (entries) => entries.length,
};

export default place;
