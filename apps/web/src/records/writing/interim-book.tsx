// 임시 기록장 틀(D2-5) — records/book/(D2-3)이 들어오기 전까지 렌즈 B 를 띄워 보는 최소 틀. book 이 들어오면 이 파일과 space.tsx 의 연결을 지운다.
// 렌즈 약속(lens-types.ts)대로만 쓴다: glob 으로 렌즈를 모으고(more() 포함), 렌즈 줄 · 대표 자리(Head) · 날짜로 꿰인 줄(Line) · 펼침(Editor).
// hidden 렌즈(보관함·「+」)는 「전부」에 섞지 않는다. 렌즈가 LENS_OPEN 을 보내면 그 렌즈로, LENS_CHANGED 를 보내면 다시 읽는다.
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { EmptyLine, Lead } from "../../design/words.tsx";
import { GrainDot } from "../../design/marks.tsx";
import { LensRail } from "../../design/rails.tsx";
import { Row } from "../../design/row.tsx";
import { RECORDS_LIVE, useLiveRefresh } from "../../live-data.ts";
import { lensList, mergeEntries, moreLenses, type DateRange, type Entry, type LensDef, type LensModule } from "../lens-types.ts";
import { addDays, dayLabel, forget, LENS_CHANGED, LENS_OPEN, todayIso } from "./lens-kit.ts";
import "./interim-book.css";

const MODS = import.meta.glob<LensModule>("../lenses/*/lens.tsx", { eager: true });

/** 옛 기록 주소(#/records/diary 등) → 렌즈 */
export const LENS_ALIAS: Record<string, string> = { diary: "words", memo: "words", reading: "read", photos: "photo", travel: "place", videos: "seen", vault: "vault", "custom-new": "new" };
export const lensOfPath = (key: string | undefined) => (!key ? "all" : (LENS_ALIAS[key] ?? key));

/** 렌즈 줄 낱말 차례: 전부 · 보이는 렌즈(order) · 내가 만든 렌즈 · + · 보관함 */
export function railOf(lenses: LensDef[]): { id: string; label: string }[] {
  return [{ id: "all", label: "전부" }, ...[...lenses].sort((a, b) => a.order - b.order).map((l) => ({ id: l.id, label: l.label }))];
}

/** 날짜마다 묶기(새 날 먼저) */
export function byDay(entries: Entry[]): [string, Entry[]][] {
  const m = new Map<string, Entry[]>();
  for (const e of entries) m.set(e.date, [...(m.get(e.date) ?? []), e]);
  return [...m];
}

function AllHead({ entries, lenses }: { entries: Entry[]; lenses: LensDef[] }) {
  const today = todayIso();
  const todays = entries.filter((e) => e.date === today);
  const missing = lenses.filter((l) => !l.hidden && (l.id === "words" || l.id === "photo") && !todays.some((e) => e.lens === l.id)).map((l) => l.label);
  return (
    <section className="ibook-all">
      <p className="t-display ibook-all__n">오늘 {todays.length}줄</p>
      <Lead>{missing.length ? `${missing.join("과 ")}이 아직이에요.` : "오늘 기록이 고르게 찼어요."}</Lead>
    </section>
  );
}

export function InterimBook({ path }: { path: string[] }) {
  const [lensId, setLensId] = useState(lensOfPath(path[0]));
  useEffect(() => setLensId(lensOfPath(path[0])), [path]);
  const [extra, setExtra] = useState<LensDef[]>([]);
  const [tick, setTick] = useState(0);
  const [byLens, setByLens] = useState<{ lens: LensDef; entries: Entry[] }[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const base = useMemo(() => lensList(MODS), []);
  const lenses = useMemo(() => [...base, ...extra], [base, extra]);
  const today = todayIso();
  const range: DateRange = useMemo(() => ({ from: addDays(today, -29), to: today }), [today]);

  useEffect(() => {
    let alive = true;
    moreLenses(MODS).then((l) => alive && setExtra(l));
    return () => {
      alive = false;
    };
  }, [tick]);
  const lens = lenses.find((l) => l.id === lensId) ?? null;
  useEffect(() => {
    let alive = true;
    const pick = lensId === "all" ? lenses.filter((l) => !l.hidden) : lens ? [lens] : [];
    Promise.all(pick.map(async (l) => ({ lens: l, entries: await l.load(range).catch(() => []) }))).then((r) => alive && setByLens(r));
    return () => {
      alive = false;
    };
  }, [lensId, lens, lenses, range, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    const onOpen = (e: Event) => {
      const id = (e as CustomEvent<{ id: string }>).detail?.id;
      if (id) {
        setLensId(id);
        history.replaceState(null, "", `#/records/${id}`);
      }
      reload();
    };
    window.addEventListener(LENS_OPEN, onOpen);
    window.addEventListener(LENS_CHANGED, reload);
    return () => {
      window.removeEventListener(LENS_OPEN, onOpen);
      window.removeEventListener(LENS_CHANGED, reload);
    };
  }, [reload]);
  useLiveRefresh(RECORDS_LIVE, () => {
    forget();
    reload();
  });

  const entries = byLens ? mergeEntries(byLens) : [];
  const lensOf = (id: string) => lenses.find((l) => l.id === id);
  const choose = (id: string) => {
    setLensId(id);
    setOpen(null);
    history.replaceState(null, "", id === "all" ? "#/records" : `#/records/${id}`);
  };
  const Head = lens?.Head;
  return (
    <main className="ibook" aria-label="기록">
      <header className="ibook-top">
        <p className="t-label ibook-top__eyebrow">기록장 · {dayLabel(today)}</p>
        <h1 className="t-display ibook-top__title">기록</h1>
      </header>
      <div className="ibook-rail">
        <LensRail items={railOf(lenses)} value={lensId} onChange={choose} label="렌즈" />
      </div>
      <div className="ibook-head" key={lensId}>
        {lensId === "all" ? <AllHead entries={entries} lenses={lenses} /> : Head ? <Head range={range} entries={entries} /> : null}
      </div>
      {byLens && !(lens?.hidden) && (
        <div className="ibook-flow">
          {entries.length === 0 && lensId === "all" && <EmptyLine big sentence="첫 줄을 적어 보세요." examples={["점심 김치찌개 12,000원", "5km 32분 뛰었어", "오늘 일기: 바람이 좋았다"]} />}
          {byDay(entries).map(([date, list]) => (
            <section className="ibook-day" key={date} aria-label={dayLabel(date)}>
              <header className="ibook-day__head">
                <h2 className="ibook-day__date">{date === today ? `오늘 · ${dayLabel(date)}` : dayLabel(date)}</h2>
                <span className="t-caption ibook-day__sum">{list.length}줄</span>
              </header>
              <ul className="ibook-day__rows">
                {list.map((e) => {
                  const l = lensOf(e.lens);
                  if (!l) return null;
                  const Line = l.Line;
                  const Editor = l.Editor;
                  const isOpen = open === e.id;
                  return (
                    <Fragment key={e.id}>
                      <Row
                        as="li"
                        lead={
                          <span className="ibook-lead">
                            <span className="t-caption ibook-lead__time">{e.time ?? ""}</span>
                            <GrainDot grain={l.grain.replace(/^--grain-/, "")} label={l.label} />
                          </span>
                        }
                        expanded={isOpen}
                        {...(Editor ? { detail: <Editor entry={e} onDone={() => setOpen(null)} />, onClick: () => setOpen(isOpen ? null : e.id) } : {})}
                      >
                        <Line entry={e} />
                      </Row>
                    </Fragment>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </main>
  );
}
