// 렌즈 견본 지면(#/design/lens/<id>) — 시험 모드(127.0.0.1)에서만 열린다(root.tsx, design/gallery-gate.ts).
// 기록장 틀(records/book — D2-3)이 서기 전에 렌즈 A(돈·몸·먹은 것 — D2-4)를 가짜 데이터로 보고 다듬으려는 지면이다.
// 기록장의 약속(docs/design.md §5.3)을 작게 흉내 낸다: 렌즈 줄 → 대표 자리 → 날 머리 + 줄(시각 · 삶의 결 점 · 렌즈 조판), 누르면 그 자리에서 펼침.
// 주소 끝에 /open/<낱말> 을 붙이면 제목에 그 낱말이 든 첫 줄을 펼친 채로 연다, /day/<YYYY-MM-DD> 면 그날을 끝으로 본다(스크린샷용).
import { useEffect, useMemo, useState } from "react";
import { GrainDot, LensRail, Page, Row } from "../../design/index.ts";
import { lensList, type DateRange, type Entry, type LensModule } from "../lens-types.ts";
import { addDays, todayStr } from "./kit/data.ts";
import { language, t as tr, useT } from "../../i18n.ts";

const MODS = import.meta.glob<LensModule>("./*/lens.tsx", { eager: true });
const MINE = ["money", "body", "food"];

const parse = () => {
  const p = location.hash.replace(/^#\/design\/lens\/?/, "").split("/").map(decodeURIComponent);
  const at = (k: string) => (p.indexOf(k) > 0 ? (p[p.indexOf(k) + 1] ?? "") : null);
  return { id: p[0] || "money", open: at("open"), day: at("day") };
};

function dayHead(date: string, today: string) {
  const d = new Date(`${date}T00:00:00Z`);
  const day = tr("records.previewDay", { month: tr("records.customMonths").split(",")[d.getUTCMonth()] ?? "", d: d.getUTCDate(), w: tr("records.customWeekdays").split(",")[d.getUTCDay()] ?? "" });
  return date === today ? tr("records.previewToday", { day }) : day;
}

export function LensPreview() {
  const t = useT();
  const lenses = useMemo(() => lensList(MODS).filter((l) => MINE.includes(l.id)), []);
  const [{ id, open, day }, setRoute] = useState(parse);
  const lens = lenses.find((l) => l.id === id) ?? lenses[0]!;
  const today = todayStr();
  const end = day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : today;
  const range: DateRange = useMemo(() => ({ from: addDays(end, -13), to: end }), [end]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [tick, setTick] = useState(0);
  const [opened, setOpened] = useState<string | null>(null);
  useEffect(() => {
    const on = () => setRoute(parse());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  useEffect(() => {
    let live = true;
    lens.load(range).then((es) => {
      if (!live) return;
      const sorted = [...es].sort((a, b) => (a.date === b.date ? (b.time ?? "").localeCompare(a.time ?? "") : b.date.localeCompare(a.date)));
      setEntries(sorted);
      if (open !== null && tick === 0) setOpened(sorted.find((e) => e.title.includes(open))?.id ?? null);
    });
    return () => {
      live = false;
    };
  }, [lens, range, tick, open]);
  const days = useMemo(() => {
    const m = new Map<string, Entry[]>();
    for (const e of entries) m.set(e.date, [...(m.get(e.date) ?? []), e]);
    return [...m];
  }, [entries]);
  const { Head, Line, Editor } = lens;
  return (
    <Page className="lens-preview" label={t("records.previewPageLabel", { lens: lens.label })}>
      <header className="lens-preview__mast">
        <p className="t-label">{t("records.previewEyebrow")}</p>
        <h1 className="t-display">{t("records.previewTitle")}</h1>
      </header>
      <LensRail
        items={lenses.map((l) => ({ id: l.id, label: l.label }))}
        value={lens.id}
        onChange={(v) => {
          location.hash = `#/design/lens/${v}`;
          setOpened(null);
        }}
        label={t("records.previewLens")}
      />
      {Head && <Head range={range} entries={entries} />}
      {days.map(([date, es]) => (
        <section key={date} className="lens-preview__day" aria-label={dayHead(date, today)}>
          <div className="lens-preview__dayhead">
            <h2 className="lens-preview__date">{dayHead(date, today)}</h2>
            {lens.dayValue && <span className="t-caption">{lens.id === "money" ? t("records.previewSpent", { n: lens.dayValue(es).toLocaleString(language() === "en" ? "en-US" : "ko-KR") }) : t("records.previewLines", { count: es.length })}</span>}
          </div>
          <ul className="lens-preview__rows d-enter">
            {es.map((e, i) => (
              <Row
                key={e.id}
                as="li"
                index={i}
                lead={
                  <span className="lens-preview__lead">
                    <span>{e.time ?? ""}</span>
                    <GrainDot grain={lens.id} />
                  </span>
                }
                expanded={opened === e.id}
                onClick={() => setOpened(opened === e.id ? null : e.id)}
                detail={
                  Editor ? (
                    <Editor
                      entry={e}
                      onDone={() => {
                        setOpened(null);
                        setTick((n) => n + 1);
                      }}
                    />
                  ) : undefined
                }
              >
                <Line entry={e} />
              </Row>
            ))}
          </ul>
        </section>
      ))}
      <style>{CSS}</style>
    </Page>
  );
}

// 견본 지면만의 모양(기록장 틀이 서면 이 지면과 함께 지운다)
const CSS = `
.lens-preview__mast { margin-bottom: var(--s-5); }
.lens-preview__mast .t-label { color: var(--ink-3); margin-bottom: var(--s-2); }
.lens-preview__day { margin-top: var(--s-7); }
.lens-preview__dayhead { display: flex; align-items: baseline; justify-content: space-between; gap: var(--s-4); padding-bottom: var(--s-3); border-bottom: 2px solid var(--rule-strong); }
.lens-preview__date { margin: 0; font-family: var(--font-serif); font-size: 1.1875rem; line-height: 1.75rem; font-weight: 600; letter-spacing: -0.005em; }
.lens-preview__rows { margin: 0; padding: 0; }
.lens-preview__lead { display: inline-flex; align-items: center; gap: 6px; }
.lens-preview .d-row__lead { width: 56px; }
.lens-preview .d-row__detail { padding-left: 56px; }
` as string;

