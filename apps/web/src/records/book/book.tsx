// 기록장 — docs/design.md §5.3. 기록은 날짜로 꿰인 장부 한 권이고 세 축(줄·렌즈·줌)으로만 본다. 앱 격자·종류마다 다른 화면은 없다.
//   머리: 눈썹 「기록장」 + 오른쪽 줌 낱말 「날 · 달 · 해」 → 표제(대표 자리) → 낱말 렌즈 줄(LensRail).
//   날 줌: 오늘이 위, 아래로 과거가 끝없이(14일씩 더 읽음). 날 머리(명조 「12월 8일 화」 + 요약) 아래 줄(시각 · 결 점 · 내용 · 오른쪽 숫자).
//          오늘 장에는 아직 없는 종류가 빈 자리 줄(SlotLine). 오른쪽 가장자리 달 눈금(MonthScale)을 문지르면 그 달로 뛴다.
//   달 줌: 달 한 장(예전 「캘린더」). 해 줌: 12달 × 날 점 격자.
//   적기는 OTTO 줄 하나(데스크). 보낸 줄이 갈라져 들어오면(core records.line 이벤트 made) 오늘 맨 위에 seal-wash 로 앉는다(split-land.ts).
//   고치기는 줄을 눌러 그 자리에서 펼침(row-expand.tsx). 왼쪽 밀기 = 지우기(영수증 되돌리기 4초).
// 첫 화면 #/records 는 모아 보기(boards/shelf.tsx, O-81)이고 이 장부는 #/records/all/day 부터다.
// 주소: #/records(/<렌즈>(/day|month|year(/<날|달|해>))) — 렌즈는 all 또는 렌즈 id. 예) #/records/money/month/2026-12
// 날짜로 보기(O-64): 「전부」는 날·주·달·해 지면이다 — #/records/all/day = 오늘 하루, #/records/all/day/<날>(그날 있었던 일 모두: 기록·들은 대화·끝낸 할 일),
//   #/records/all/week/<월요일>(큰 일 요약 + 이레 줄), #/records/all/month/<달>(요약 + 달 한 장), #/records/all/year/<해>(요약 + 해 격자 + 열두 달 줄).
//   예전 「전부」 끝없는 흐름은 #/records/all/flow(/<날>) 로 남는다(하루 지면 끝 「흐름으로 보기」). 렌즈를 고르면 예전처럼 렌즈 흐름·달·해.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { EmptyLine, GrainDot, Lead, LensRail, Receipt, SwipeRow, WordLink, type RailItem } from "../../design/index.ts";
import { onData } from "../../live-data.ts";
import { DAY_BOOK_HASH, LENS_ALIAS, PAGES_HASH, RECORDS_HASH, tabPathHash } from "../../nav.ts";
import { fillLine, showDeskReceipt } from "../../shell/line-events.ts";
import { DeleteQueue, josa } from "../delete-queue.ts";
import { LENS_CHANGED, LENS_OPEN } from "../writing/lens-kit.ts";
import { customApi, photosApi } from "../extra-api.ts";
import type { DateRange, Entry, LensDef } from "../lens-types.ts";
import { errText } from "../model.ts";
import { recordsApi } from "../records-api.ts";
import { daySummary, dayThings, foldDay, freshIds, groupByDay, leadSentence, loadEntries, pairEdges, sourceOf, todaySlots } from "./book-data.ts";
import { addDays, dayHeadText, mondayIndex, monthEnd, monthOf, monthStart, shiftMonth, todayIso } from "./dates.ts";
import { DayHead } from "./day-head.tsx";
import { JUST_CLOSED_MS, readClosedDay } from "../../today/day-fold.tsx";
import { FallbackHead, hasFallbackBody, LensEmpty } from "./lens-head.tsx";
import { grainName, useLenses } from "./lens-registry.ts";
import { lineRaw } from "./line.tsx";
import { MonthGlance } from "./month-glance.tsx";
import { MonthScale } from "./month-scale.tsx";
import { RowExpand } from "./row-expand.tsx";
import { SlotLines, useGaps } from "./slot-lines.tsx";
import { landPieces } from "./split-land.ts";
import { ZoomMonth, type CalEvent } from "./zoom-month.tsx";
import { ZoomYear } from "./zoom-year.tsx";
import "./book.css";
import { ExtraRow, PeriodSummary, PeriodTitle, SituationDay, WeekDays, YearMonths } from "../period/period-view.tsx";
import { daySituation, isDayExtra, usePeriod, type PeriodKind } from "../period/period-api.ts";
import { language, t as tr, useT } from "../../i18n.ts";
import { monthName } from "./dates.ts";

export type Zoom = "day" | "week" | "month" | "year";
export interface BookPlace {
  lens: string;
  zoom: Zoom;
  /** 날 줌: 그날(전부) 또는 흐름 맨 위 날(렌즈·흐름) · 주: 그 주 월요일 · 달 줌: 「2026-12」 · 해 줌: 「2026」 */
  at?: string;
  /** 「전부」의 예전 끝없는 흐름(#/records/all/flow) */
  flow?: boolean;
}

/** 그 주 월요일 */
export const weekStartOf = (iso: string) => addDays(iso, -mondayIndex(iso));

/** 주소 조각 → 자리(순수) */
export { LENS_ALIAS };

export function parseBookPath(path: string[]): BookPlace {
  const lens = path[0] && /^[a-z0-9-]+$/.test(path[0]) ? (LENS_ALIAS[path[0]] ?? path[0]) : "all";
  const flow = lens === "all" && path[1] === "flow";
  // 주는 「전부」에만 — 렌즈 주소에 week 가 오면 그 렌즈의 날
  const zoom: Zoom = path[1] === "month" || path[1] === "year" ? path[1] : path[1] === "week" && lens === "all" ? "week" : "day";
  const at = path[2];
  const ok = at && (zoom === "day" || zoom === "week" ? /^\d{4}-\d\d-\d\d$/ : zoom === "month" ? /^\d{4}-\d\d$/ : /^\d{4}$/).test(at);
  return { lens, zoom, ...(ok ? { at: zoom === "week" ? weekStartOf(at) : at } : {}), ...(flow ? { flow } : {}) };
}

/** 자리 → 주소(순수) */
export function bookHash(p: BookPlace): string {
  if (p.flow && p.lens === "all") return tabPathHash("records", "all", "flow", ...(p.at ? [p.at] : []));
  if (p.zoom === "day" && !p.at) return p.lens === "all" ? DAY_BOOK_HASH : tabPathHash("records", p.lens);
  return tabPathHash("records", p.lens, p.zoom, ...(p.at ? [p.at] : []));
}

const go = (p: BookPlace) => {
  location.hash = bookHash(p);
};

const CHUNK = 14;
const MAX_CHUNKS = 52;

/** 날 줌 흐름의 자료: 14일씩 읽어 쌓는다. rev 가 바뀌면 읽은 구간을 다시 읽는다 */
function useFlow(lenses: LensDef[], lens: string, until: string, rev: number, onError: (e: unknown) => void, enabled = true) {
  const [chunks, setChunks] = useState<{ range: DateRange; entries: Entry[] }[]>([]);
  const [failed, setFailed] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [ms, setMs] = useState<number | null>(null);
  const only = lens === "all" ? undefined : lens;
  const key = `${lens}|${until}|${lenses.map((l) => l.id).join(",")}|${enabled}`;
  const keyRef = useRef(key);
  const chunksRef = useRef(chunks);
  chunksRef.current = chunks;

  const rangeAt = (i: number): DateRange => ({ from: addDays(until, -(i + 1) * CHUNK + 1), to: addDays(until, -i * CHUNK) });

  // 처음·자리 바뀜: 첫 14일
  useEffect(() => {
    keyRef.current = key;
    let live = true;
    setChunks([]);
    if (!enabled) return;
    setBusy(true);
    const r = rangeAt(0);
    loadEntries(lenses, r, only)
      .then((l) => {
        if (!live) return;
        setChunks([{ range: r, entries: l.entries }]);
        setFailed(l.failed);
        setMs(l.ms);
      })
      .catch((e: unknown) => live && onError(e))
      .finally(() => live && setBusy(false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // 바뀜(이벤트): 읽은 구간을 그대로 다시
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const k = keyRef.current;
    const ranges = chunksRef.current.map((c) => c.range);
    if (!ranges.length) return;
    void Promise.all(ranges.map((r) => loadEntries(lenses, r, only))).then((ls) => {
      if (keyRef.current !== k) return;
      setChunks(ranges.map((range, i) => ({ range, entries: ls[i]!.entries })));
      setFailed([...new Set(ls.flatMap((l) => l.failed))]);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rev]);

  const more = useCallback(() => {
    if (busy || chunksRef.current.length >= MAX_CHUNKS || !chunksRef.current.length) return;
    const k = keyRef.current;
    const r = rangeAt(chunksRef.current.length);
    setBusy(true);
    loadEntries(lenses, r, only)
      .then((l) => {
        if (keyRef.current !== k) return;
        setChunks((cs) => (cs.some((c) => c.range.from === r.from) ? cs : [...cs, { range: r, entries: l.entries }]));
      })
      .catch(() => {})
      .finally(() => setBusy(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, key]);

  const entries = useMemo(() => chunks.flatMap((c) => c.entries), [chunks]);
  const oldest = chunks.at(-1)?.range.from ?? until;
  return { entries, loaded: chunks.length > 0, busy, failed, ms, more, oldest, done: chunks.length >= MAX_CHUNKS };
}

/** 한 구간(달·해·대표 자리)의 자료 */
/** 기록장이 두 단으로 설 수 있는 가장 좁은 화면(book.css — 여백 단을 접은 넓은 화면 1365) */
const SPLIT_MEDIA = "(min-width: 1365px)";

function useMedia(q: string): boolean {
  const has = typeof window !== "undefined" && typeof window.matchMedia === "function";
  const [on, setOn] = useState(() => has && window.matchMedia(q).matches);
  useEffect(() => {
    if (!has) return;
    const mq = window.matchMedia(q);
    const f = () => setOn(mq.matches);
    f();
    mq.addEventListener("change", f);
    return () => mq.removeEventListener("change", f);
  }, [q, has]);
  return on;
}

function useRange(lenses: LensDef[], lens: string, range: DateRange | null, rev: number) {
  const [state, setState] = useState<{ key: string; entries: Entry[]; ms: number } | null>(null);
  const key = range ? `${lens}|${range.from}|${range.to}|${lenses.map((l) => l.id).join(",")}|${rev}` : "";
  useEffect(() => {
    if (!range) return;
    let live = true;
    loadEntries(lenses, range, lens === "all" ? undefined : lens)
      .then((l) => live && setState({ key, entries: l.entries, ms: l.ms }))
      .catch(() => live && setState({ key, entries: [], ms: 0 }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return rangeView(state, key);
}

/**
 * before(포함)까지 이 렌즈의 마지막 줄 날짜. before 가 null 이면 읽지 않는다(null).
 * 읽는 중 undefined · 없으면 null. 렌즈가 latest 를 주면 그것(한 줄만), 아니면 한 해를 읽어 가장 늦은 날.
 */
function useLastDate(lenses: LensDef[], lens: LensDef | null | undefined, before: string | null, rev: number): string | null | undefined {
  const key = lens && before ? `${lens.id}|${before}|${rev}` : "";
  const [state, setState] = useState<{ key: string; last: string | null } | null>(null);
  useEffect(() => {
    if (!lens || !before) return;
    let live = true;
    const find = lens.latest
      ? lens.latest(before)
      : loadEntries(lenses, { from: addDays(before, -365), to: before }, lens.id).then((l) => l.entries.reduce<string | null>((m, e) => (!m || e.date > m ? e.date : m), null));
    find.then((d) => live && setState({ key, last: d })).catch(() => live && setState({ key, last: null }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!key) return null;
  return state?.key === key ? state.last : undefined;
}

/**
 * 구간 자료 보기: 열쇠가 같으면 그것, rev(다시 읽기)만 바뀌었으면 새 자료가 올 때까지 앞 자료를 그대로(대표 자리가 내려갔다 다시 붙지 않게 —
 * 글쓰기 지면을 연 대표 자리가 자동 저장 → 다시 읽기 때 닫히던 일, D2-5 고칠 점 1). 렌즈·구간이 바뀌면 null(기다림).
 */
export function rangeView<T extends { key: string }>(state: T | null, key: string): T | null {
  if (!state || !key) return null;
  if (state.key === key) return state;
  const base = (k: string) => k.slice(0, k.lastIndexOf("|"));
  return base(state.key) === base(key) ? state : null;
}

/** 일정(캘린더 기록) — 달 줌의 날 칸 글자 한 줄 */
function useEvents(month: string | null, rev: number): CalEvent[] {
  const [ev, setEv] = useState<CalEvent[]>([]);
  useEffect(() => {
    if (!month) return;
    let live = true;
    recordsApi
      .list("calendar", { from: monthStart(month), to: monthEnd(month), limit: 500 })
      .then(({ records }) => live && setEv(records.map((r) => ({ date: String(r.date ?? ""), title: String(r.title ?? ""), ...(r.startTime ? { time: String(r.startTime) } : {}) })).filter((x) => x.date && x.title)))
      .catch(() => live && setEv([]));
    return () => {
      live = false;
    };
  }, [month, rev]);
  return ev;
}

/** 줄 지우기(앱마다 맞는 API) */
/** 내가 만든 렌즈(lenses/custom)의 줄: raw = { appId, row } */
const customRow = (e: Entry): { appId: number; rowId: number } | null => {
  const r = e.raw as { appId?: unknown; row?: { id?: unknown } } | null;
  return r && typeof r === "object" && typeof r.appId === "number" && typeof r.row?.id === "number" ? { appId: r.appId, rowId: r.row.id } : null;
};

async function removeEntry(e: Entry): Promise<void> {
  const c = customRow(e);
  if (c) return void (await customApi.removeRow(c.appId, c.rowId));
  const src = sourceOf(e);
  if (!src) throw new Error(tr("records.cantDeleteHere"));
  if (src.app.startsWith("custom-")) return void (await customApi.removeRow(Number(src.app.slice(7)), Number(src.id)));
  if (src.app === "photos") return void (await photosApi.remove(Number(src.id)));
  await recordsApi.remove(src.app, src.id);
}
const deletable = (e: Entry) => !!customRow(e) || (sourceOf(e)?.app ?? "videos") !== "videos";

/** 줄 하나: 시각 · 결 점 · [렌즈 Line]. 누르면 펼침, 왼쪽 밀기 = 지우기 */
/** 방금 넣은 줄 표시(fresh)를 FRESH_MS 뒤 푼다(J3-1 다듬기).
 *  타이머는 fresh 에만 매인다 — 전에는 made 를 비우는 effect 안에 있어 의존값이 바뀌자 cleanup 이 타이머를 바로 지웠고, fresh 가 풀리지 않았다. */
export const FRESH_MS = 6000;
export function useFreshFade(fresh: ReadonlySet<string>, setFresh: (s: ReadonlySet<string>) => void, ms = FRESH_MS) {
  useEffect(() => {
    if (!fresh.size) return;
    const t = setTimeout(() => setFresh(new Set()), ms);
    return () => clearTimeout(t);
  }, [fresh, setFresh, ms]);
}

function BookRow({ entry, lens, up, down, fresh, open, index, onToggle, onDelete, onSaved }: { entry: Entry; lens: LensDef | undefined; up: boolean; down: boolean; fresh: boolean; open: boolean; index: number; onToggle: () => void; onDelete: () => void; onSaved: () => void }) {
  const t = useT();
  const Line = lens?.Line;
  const li = useRef<HTMLLIElement>(null);
  // 펼친 줄이 데스크 뒤로 잘리지 않게 — 데스크 높이만큼 아래 여백을 두고 보이는 데로(CSS scroll-margin-bottom)
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => li.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" }), 60);
    return () => clearTimeout(timer);
  }, [open]);
  const line = (
    <button type="button" className="book-row__line" aria-expanded={open} onClick={onToggle}>
      <span className="book-row__time">{entry.time ?? ""}</span>
      <span className="book-row__dot">
        <GrainDot grain={grainName(lens?.grain ?? "--ink-3")} label={lens?.label ?? t("records.bookRecord")} />
      </span>
      <span className="book-row__body">{Line ? <Line entry={entry} /> : entry.title}</span>
    </button>
  );
  return (
    <li ref={li} className={`book-row${fresh ? " d-fresh book-row--fresh" : ""}${open ? " book-row--open" : ""}${up ? " book-row--tie-up" : ""}${down ? " book-row--tie-down" : ""}`} data-entry={entry.id} style={{ "--i": index } as CSSProperties}>
      {deletable(entry) ? <SwipeRow left={{ label: t("records.writingDelete"), onAct: onDelete }}>{line}</SwipeRow> : line}
      {open && <RowExpand entry={entry} lens={lens} onClose={onToggle} onDelete={onDelete} onSaved={onSaved} />}
    </li>
  );
}

/** 렌즈 줄 「+」가 여는 만들기 지면(lenses/custom 의 기본 렌즈 id) */
const NEW_LENS = "new";

const examples = () => [tr("records.exMoney"), tr("records.exBody"), tr("records.exWords")];

export function RecordsBook({ path, now = Date.now(), onError = () => {} }: { path: string[]; now?: number; onError?: (e: unknown) => void }) {
  const t = useT();
  const lenses = useLenses();
  const place = parseBookPath(path);
  const today = todayIso(now);
  const lens = place.lens === "all" ? null : (lenses.find((l) => l.id === place.lens) ?? null);
  const lensId = lens ? lens.id : "all";
  const [rev, setRev] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const [made, setMade] = useState<{ app: string; id: number }[] | null>(null);
  const [, force] = useState(0);
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  // 오늘 화면에서 닫은 하루(§6-4) — 그 날 머리에 요약 줄. 방금 닫고 들어왔으면 인주 씻김 4초
  const [closedDay] = useState(readClosedDay);
  const [justClosed, setJustClosed] = useState(() => !!closedDay && Date.now() - closedDay.at < JUST_CLOSED_MS);
  useEffect(() => {
    if (!justClosed) return;
    const timer = setTimeout(() => setJustClosed(false), 4000);
    return () => clearTimeout(timer);
  }, [justClosed]);
  const toggleFold = (key: string) =>
    setUnfolded((u) => {
      const n = new Set(u);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });
  const [receipt, setReceipt] = useState<{ key: number; what: string; fail?: boolean } | null>(null);
  const until = place.zoom === "day" && place.at && place.at < today ? place.at : today;
  // 날짜로 보기(O-64): 「전부」는 날·주·달·해 지면(흐름 주소가 아니면)
  const byDate = lensId === "all" && !place.flow;
  const dayMode = byDate && place.zoom === "day";
  const dayAt = dayMode ? (place.at && place.at <= today ? place.at : today) : today;

  // 바뀜 이벤트: 기록이 바뀌면 다시 읽고, 한 줄이 갈라져 들어왔으면 그 줄들을 방금 넣은 줄로
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const bump = () => {
      clearTimeout(t);
      t = setTimeout(() => setRev((r) => r + 1), 250);
    };
    const off = onData((e) => {
      if (e.type === "records.line") {
        const m = Array.isArray(e.data.made) ? (e.data.made as { app: string; id: number }[]) : [];
        if (e.data.status === "applied" && m.length) setMade(m);
        bump();
      } else if (e.type === "records.changed") bump();
    });
    return () => {
      clearTimeout(t);
      off();
    };
  }, []);

  // 렌즈가 보내는 사건: 다시 읽기(otto:lens-changed) · 다른 렌즈로 옮기기(otto:lens-open — 내가 만든 렌즈를 막 만든 뒤)
  useEffect(() => {
    const changed = () => setRev((r) => r + 1);
    const opened = (e: Event) => {
      const id = (e as CustomEvent<{ id?: string }>).detail?.id;
      if (id) go({ lens: id, zoom: "day" });
    };
    window.addEventListener(LENS_CHANGED, changed);
    window.addEventListener(LENS_OPEN, opened);
    return () => {
      window.removeEventListener(LENS_CHANGED, changed);
      window.removeEventListener(LENS_OPEN, opened);
    };
  }, []);

  // 영수증은 데스크 위 한 자리에(갈라 넣기 영수증과 겹치지 않게 한 번에 하나). 데스크가 없으면(시험) 제자리에
  const queueRef = useRef<DeleteQueue<Entry> | null>(null);
  const say = (what: string, fail = false) => {
    const undo = !fail ? () => queueRef.current?.undo() : undefined;
    if (showDeskReceipt({ what, ttl: fail ? 9000 : 4000, ...(fail ? { fail } : {}), ...(undo ? { onUndo: undo } : {}) })) return;
    setReceipt({ key: Date.now(), what, ...(fail ? { fail } : {}) });
  };
  const sayRef = useRef(say);
  sayRef.current = say;

  // 지우기 대기열(4초 되돌리기)
  const queue = useMemo(
    () =>
      new DeleteQueue<Entry>({
        delayMs: 4000,
        keyOf: (e) => e.id,
        commit: async (items) => {
          for (const e of items) await removeEntry(e);
        },
        reload: async () => setRev((r) => r + 1),
        onChange: () => force((n) => n + 1),
        onError: (e) => sayRef.current(errText(e), true),
      }),
    [],
  );
  queueRef.current = queue;
  useEffect(() => () => void queue.flush(), [queue]);
  const del = (e: Entry) => {
    const l = lenses.find((x) => x.id === e.lens);
    queue.remove([e]);
    setOpen(null);
    const w = l?.label ?? t("records.bookRecord");
    say(t("records.deletedLine", { what: w }));
  };

  const flow = useFlow(lenses, lensId, until, rev, onError, place.zoom === "day" && !dayMode);
  const dayRange: DateRange | null = dayMode ? { from: dayAt, to: dayAt } : null;
  const dayData = useRange(lenses, "all", dayRange, rev);
  const shown = dayMode ? { entries: dayData?.entries ?? [], loaded: !!dayData } : { entries: flow.entries, loaded: flow.loaded };
  const gaps = useGaps(today, rev);
  const todayEntries = shown.entries.filter((e) => e.date === today && !queue.isHidden(e.id));
  const slots = lensId === "all" && (dayMode ? dayAt === today : until === today) ? todaySlots(todayEntries, gaps, new Date(now).getHours()) : [];
  // 구간 보기(core /api/records/period) — 하루는 들은 대화·끝낸 할 일, 주·달·해는 요약·날 줄
  const periodKind: PeriodKind | null = byDate ? place.zoom : null;
  const periodAt = !byDate ? "" : place.zoom === "day" ? dayAt : place.zoom === "week" ? weekStartOf(place.at ?? today) : place.zoom === "month" ? (place.at ?? monthOf(today)) : (place.at ?? today.slice(0, 4));
  const period = usePeriod(periodKind, periodAt, rev);

  // 방금 넣은 줄 찾기 → seal-wash + 날아와 앉기
  useEffect(() => {
    if (!made || !shown.loaded) return;
    const ids = freshIds(made, shown.entries);
    if (!ids.size) return;
    setMade(null);
    setFresh(ids);
  }, [made, shown.entries, shown.loaded]);
  useFreshFade(fresh, setFresh);
  useLayoutEffect(() => {
    if (!fresh.size) return;
    const pieces = [...fresh]
      .map((id) => {
        const el = document.querySelector<HTMLElement>(`[data-entry="${CSS.escape(id)}"]`);
        const e = shown.entries.find((x) => x.id === id);
        const l = lenses.find((x) => x.id === e?.lens);
        if (!el || !e) return null;
        const r = el.getBoundingClientRect();
        return { text: e.title, grain: l?.grain ?? "--ink-3", to: { left: r.left, top: r.top, width: r.width, height: r.height } };
      })
      .filter((p): p is NonNullable<typeof p> => !!p);
    void landPieces(pieces);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fresh]);

  // 빈 장부: 첫 14일이 비었으면 한 해를 더 보고 정한다
  const [emptyBook, setEmptyBook] = useState<boolean | null>(null);
  useEffect(() => {
    if (!shown.loaded || lensId !== "all" || (dayMode && dayAt !== today)) return;
    if (shown.entries.length) return setEmptyBook(false);
    let live = true;
    loadEntries(lenses, { from: addDays(today, -365), to: today })
      .then((l) => live && setEmptyBook(l.entries.length === 0))
      .catch(() => live && setEmptyBook(false));
    return () => {
      live = false;
    };
  }, [shown.loaded, shown.entries.length, lensId, lenses, today, dayMode, dayAt]);

  // 더 읽기: 흐름 끝이 보이면
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((xs) => xs.some((x) => x.isIntersecting) && flow.more(), { rootMargin: "600px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [flow.more, place.zoom]);

  // 달 눈금: 지금 보는 날의 달
  const [seenMonth, setSeenMonth] = useState(monthOf(until));
  useEffect(() => setSeenMonth(monthOf(until)), [until]);
  useEffect(() => {
    if (place.zoom !== "day") return;
    let raf = 0;
    const on = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const heads = document.querySelectorAll<HTMLElement>(".book-day[data-date]");
        let cur: string | null = null;
        for (const h of heads) if (h.getBoundingClientRect().top < 160) cur = h.dataset.date!;
        if (cur) setSeenMonth(monthOf(cur));
      });
    };
    addEventListener("scroll", on, { passive: true, capture: true });
    return () => {
      cancelAnimationFrame(raf);
      removeEventListener("scroll", on, { capture: true });
    };
  }, [place.zoom]);

  // 달·해 줌·대표 자리 자료
  const monthKey = place.zoom === "month" ? (place.at ?? monthOf(today)) : null;
  const yearKey = place.zoom === "year" ? (place.at ?? today.slice(0, 4)) : null;
  const zoomRange: DateRange | null = monthKey ? { from: monthStart(monthKey), to: monthEnd(monthKey) } : yearKey ? { from: `${yearKey}-01-01`, to: `${yearKey}-12-31` } : null;
  const zoomData = useRange(lenses, lensId, zoomRange, rev);
  const headRange: DateRange | null = lens && place.zoom === "day" ? { from: monthStart(shiftMonth(monthOf(today), -1)), to: today } : null;
  const headData = useRange(lenses, lensId, headRange, rev);
  // 대표 자리 구간이 비었으면 그 앞 마지막 줄 날짜(「아직 없어요」 대신 「마지막 10월 26일」)
  const headEmpty = !!lens && !lens.hidden && (!lens.Head || !!lens.quietWhenEmpty) && !!headData && !!headRange && headData.entries.length === 0;
  const last = useLastDate(lenses, lens, headEmpty && headRange ? addDays(headRange.from, -1) : null, rev);
  // 전부 렌즈의 이번 달 한눈 — 두 단이 설 수 있는 폭(≥1365)에서만 읽는다(좁은 화면은 CSS 로도 숨는다)
  const wide = useMedia(SPLIT_MEDIA);
  const glanceRange: DateRange | null = wide && !lens && place.zoom === "day" && until === today ? { from: monthStart(monthOf(today)), to: today } : null;
  const glanceData = useRange(lenses, "all", glanceRange, rev);
  const events = useEvents(monthKey, rev);

  const rail: RailItem<string>[] = [
    { id: "all", label: t("records.all") },
    ...lenses.filter((l) => !l.hidden).map((l) => ({ id: l.id, label: l.label })),
    { id: "+", label: "+" },
    ...lenses.filter((l) => l.hidden && l.id !== NEW_LENS).map((l) => ({ id: l.id, label: l.label })),
  ];
  const hasNew = lenses.some((l) => l.id === NEW_LENS);
  const pickLens = (id: string) => {
    if (id === "+" && hasNew) id = NEW_LENS;
    else if (id === "+") return fillLine(t("records.newLensFill"));
    setOpen(null);
    // 주는 「전부」에만 — 렌즈로 옮기면 그 렌즈의 날(흐름)
    const zoom: Zoom = id !== "all" && place.zoom === "week" ? "day" : place.zoom;
    go({ lens: id, zoom, ...((zoom === "month" || zoom === "year") && place.at ? { at: place.at } : {}) });
  };
  /** 날짜로 보기에서 지금 보는 구간의 한 날(줌을 바꿀 때 그 날을 품은 구간으로) — 지금 구간이면 오늘 */
  const anchor = (): string => {
    if (!byDate) return today;
    if (place.zoom === "day") return dayAt;
    const start = periodAt.length === 4 ? `${periodAt}-01-01` : periodAt.length === 7 ? `${periodAt}-01` : periodAt;
    const end = period.view?.end ?? start;
    return today >= start && today <= end ? today : start;
  };
  const zoomTo = (z: Zoom) => {
    if (lensId === "all") {
      const d = place.flow ? until : anchor();
      const at = z === "day" ? d : z === "week" ? weekStartOf(d) : z === "month" ? monthOf(d) : d.slice(0, 4);
      const isNow = z === "day" ? at === today : z === "week" ? at === weekStartOf(today) : z === "month" ? at === monthOf(today) : at === today.slice(0, 4);
      return go({ lens: "all", zoom: z, ...(isNow ? {} : { at }) });
    }
    go({ lens: lensId, zoom: z, ...(z === "month" ? { at: monthOf(place.zoom === "day" ? seenMonth + "-01" : today) } : {}) });
  };
  /** 흐름(렌즈 흐름 · 「전부」 예전 흐름)의 그날 자리 */
  const flowPlace = (at?: string): BookPlace => ({ lens: lensId, zoom: "day", ...(at ? { at } : {}), ...(lensId === "all" ? { flow: true } : {}) });
  /** 구간 지면으로(kind, 열쇠 — 없으면 지금 구간) */
  const goPeriod = (k: PeriodKind, key?: string) => {
    const at = key === undefined ? undefined : k === "week" ? weekStartOf(key) : k === "month" ? key.slice(0, 7) : k === "year" ? key.slice(0, 4) : key;
    go({ lens: "all", zoom: k, ...(at ? { at } : {}) });
  };

  const days = groupByDay(
    flow.entries.filter((e) => !queue.isHidden(e.id)),
    fresh,
  );
  if (lensId === "all" && until === today && !days.some((d) => d.date === today)) days.unshift({ date: today, entries: [] });
  // 하루 접기(§6-4)로 닫은 날: 흐름에 그 날이 없으면 머리만이라도 맨 위 제자리에(날짜 순)
  if (lensId === "all" && closedDay && closedDay.date <= until && !days.some((d) => d.date === closedDay.date) && (!days.length || closedDay.date > days[days.length - 1]!.date)) {
    days.push({ date: closedDay.date, entries: [] });
    days.sort((a, b) => (a.date < b.date ? 1 : -1));
  }

  // ── 머리 ─────────────────────────────
  const zoomWords = (
    <p className="d-words book-zoom" role="group" aria-label={t("records.zoom")}>
      {(lensId === "all" ? (["day", "week", "month", "year"] as const) : (["day", "month", "year"] as const)).map((z, i) => (
        <span key={z}>
          {i > 0 && <span className="d-words__sep" aria-hidden="true"> · </span>}
          <button type="button" className="d-word" aria-pressed={place.zoom === z} onClick={() => zoomTo(z)}>
            <span className="d-word__text">{z === "day" ? t("records.zoomDay") : z === "week" ? t("records.zoomWeek") : z === "month" ? t("records.zoomMonth") : t("records.zoomYear")}</span>
          </button>
        </span>
      ))}
    </p>
  );

  let title: React.ReactNode;
  if (byDate) {
    const r = place.zoom === "day" ? { start: dayAt, end: dayAt } : { start: period.view?.start ?? (place.zoom === "week" ? periodAt : place.zoom === "month" ? monthStart(periodAt) : `${periodAt}-01-01`), end: period.view?.end ?? (place.zoom === "week" ? addDays(periodAt, 6) : place.zoom === "month" ? monthEnd(periodAt) : `${periodAt}-12-31`) };
    title = <PeriodTitle kind={place.zoom} at={periodAt} start={r.start} end={r.end} today={today} view={period.view} go={goPeriod} en={language() === "en"} />;
  } else if (place.zoom === "month" && monthKey) {
    const prev = shiftMonth(monthKey, -1);
    const next = shiftMonth(monthKey, 1);
    const days = zoomData ? new Set(zoomData.entries.filter((e) => e.date.startsWith(monthKey)).map((e) => e.date)).size : 0;
    title = (
      <div className="book-title book-title--row">
        <div>
          <p className="t-label book-title__eyebrow">
            {monthKey.slice(0, 4)}
            {lens ? ` · ${lens.label}` : ""}
          </p>
          <h1 className="t-display book-title__big">
            {language() === "en" ? (
              <span className="book-title__num">{monthName(Number(monthKey.slice(5)))}</span>
            ) : (
              <>
                <span className="book-title__num">{Number(monthKey.slice(5))}</span>월{/* i18n-ignore — 한국어 「12월」 큰 숫자 + 월 */}
              </>
            )}
          </h1>
        </div>
        <p className="d-words book-title__nav">
          <WordLink label={`← ${monthName(Number(prev.slice(5)), true)}`} onClick={() => go({ lens: lensId, zoom: "month", at: prev })} />
          {next <= monthOf(today) && (
            <>
              <span className="d-words__sep" aria-hidden="true"> · </span>
              <WordLink label={`${monthName(Number(next.slice(5)), true)} →`} onClick={() => go({ lens: lensId, zoom: "month", at: next })} />
            </>
          )}
        </p>
        <span className="d-sr">{t("records.daysLogged", { count: days })}</span>
      </div>
    );
  } else if (place.zoom === "year" && yearKey) {
    const n = new Set(zoomData?.entries.map((e) => e.date)).size;
    title = (
      <div className="book-title book-title--row">
        <div>
          <p className="t-label book-title__eyebrow">
            {lens ? `${lens.label} · ` : ""}
            {zoomData ? t("records.daysLogged", { count: n }) : t("records.wholeYear")}
          </p>
          <h1 className="t-display book-title__big">
            <span className="book-title__num">{yearKey}</span>
          </h1>
        </div>
        <p className="d-words book-title__nav">
          <WordLink label={`← ${Number(yearKey) - 1}`} onClick={() => go({ lens: lensId, zoom: "year", at: String(Number(yearKey) - 1) })} />
          {Number(yearKey) < Number(today.slice(0, 4)) && (
            <>
              <span className="d-words__sep" aria-hidden="true"> · </span>
              <WordLink label={`${Number(yearKey) + 1} →`} onClick={() => go({ lens: lensId, zoom: "year", at: String(Number(yearKey) + 1) })} />
            </>
          )}
        </p>
      </div>
    );
  } else if (until !== today) {
    // 지난 날을 골라 들어옴: 대표 자리는 한 줄로 접고 그날 날 머리가 바로 아래에 붙는다
    title = (
      <div className="book-title book-title--past">
        <p className="t-label book-title__eyebrow">
          {lens ? `${lens.label} · ` : ""}
          {t("records.fromDay", { day: dayHeadText(until) })}
        </p>
        <WordLink label={t("records.backToToday")} onClick={() => go(flowPlace())} />
      </div>
    );
  } else if (lens?.hidden && !lens.Head) {
    title = null;
  } else if (lens) {
    title = lens.Head ? (
      headData && headRange ? lens.quietWhenEmpty && !headData.entries.length ? last === undefined ? <div className="book-lenshead book-lenshead--wait" /> : <LensEmpty lens={lens} last={last} range={headRange} /> : <lens.Head range={headRange} entries={headData.entries} /> : <div className="book-lenshead book-lenshead--wait" />
    ) : headData && headRange ? (
      hasFallbackBody(lens, headData.entries) ? <FallbackHead lens={lens} range={headRange} entries={headData.entries} today={today} /> : last === undefined && !lens.hidden ? <div className="book-lenshead book-lenshead--wait" /> : <LensEmpty lens={lens} last={last} range={headRange} />
    ) : (
      <div className="book-lenshead book-lenshead--wait" />
    );
  } else {
    const n = todayEntries.length;
    title = (
      <div className="book-title">
        <h1 className="t-display book-title__big">{n ? t("records.todayLines", { count: n }) : t("records.todayEmpty")}</h1>
        {flow.loaded && <Lead>{leadSentence(slots, n)}</Lead>}
        {glanceData && <MonthGlance month={monthOf(today)} entries={glanceData.entries} today={today} onPickMonth={() => go({ lens: "all", zoom: "month", at: monthOf(today) })} onPickDay={(d) => go({ lens: "all", zoom: "day", ...(d === today ? {} : { at: d }) })} />}
      </div>
    );
  }

  const thisYear = today.slice(0, 4);
  const scaleMonths = Array.from({ length: 12 }, (_, i) => shiftMonth(monthOf(today), -i));

  if (emptyBook && lensId === "all" && place.zoom === "day") {
    return (
      <main className="d-page book book--empty" aria-label={t("records.pageLabel")}>
        <header className="book-head">
          <div className="book-head__top">
            <p className="t-label">{t("records.bookName")}</p>
          </div>
        </header>
        <EmptyLine big sentence={t("records.firstLine")} sub={t("records.firstLineSub")} />
        <ul className="book-examples" aria-label={t("records.examples")}>
          {examples().map((x) => (
            <li key={x}>
              <button type="button" className="book-example" onClick={() => fillLine(x)}>
                <span className="book-row__time" aria-hidden="true" />
                <span className="book-row__dot" aria-hidden="true">
                  <GrainDot grain="ink-3" />
                </span>
                <span className="book-example__text t-body">{x}</span>
              </button>
            </li>
          ))}
        </ul>
      </main>
    );
  }

  return (
    <main className={`d-page book book--${place.zoom}`} aria-label={t("records.pageLabel")} data-load-ms={flow.ms ?? undefined} data-zoom-ms={zoomData?.ms ?? undefined}>
      <header className="book-head">
        <div className="book-head__top">
          {/* 첫 화면은 모아 보기(O-81) — 이 장부는 그 아래 한 장 */}
          <a className="book-head__home t-caption" href={RECORDS_HASH}>
            ← {t("shell.tabRecords")}
          </a>
          {/* 주제로 보기(#/pages): 왼쪽 메뉴의 「기록」 하나로 모았으니 들어가는 길이 여기 있다(O-79) */}
          <a className="book-head__topics t-caption" href={PAGES_HASH}>
            {t("shell.recByTopic")}
          </a>
          {zoomWords}
        </div>
      </header>
      <div className="book-lenses">
        <LensRail items={rail} value={lensId === NEW_LENS ? "+" : lensId} onChange={pickLens} label={t("records.lenses")} />
      </div>
      {title && <div className={`book-top book-top--${place.zoom}${place.zoom === "day" && until !== today ? " book-top--past" : ""}`}>{title}</div>}

      {byDate ? (
        place.zoom === "day" ? (
          <div className="book-flow period-body period-body--day">
            {dayAt === today && shown.loaded && (
              <div className="period-lead">
                <Lead>{leadSentence(slots, todayEntries.length)}</Lead>
              </div>
            )}
            {closedDay?.date === dayAt && (
              <p className={`book-day__closed${justClosed ? " book-day__closed--fresh" : ""}`} data-part="closed-day">
                <span className="t-label">{t("records.closedDay")}</span>
                <span className="t-ui">{closedDay.line.replace(/\.$/, "")}</span>
              </p>
            )}
            {(() => {
              const sit = daySituation(period.view, dayAt);
              return sit ? <SituationDay item={sit} /> : null;
            })()}
            <ol className="book-rows d-plate period-dayrows d-enter" aria-label={dayHeadText(dayAt)}>
              {dayThings(
                shown.entries.filter((e) => !queue.isHidden(e.id)),
                (period.view?.kind === "day" && period.view.key === dayAt ? period.view.items : []).filter(isDayExtra),
                fresh,
              ).map((th, i) =>
                th.kind === "extra" ? (
                  <ExtraRow key={th.item.ref} item={th.item} index={i} />
                ) : (
                  <BookRow
                    key={th.entry.id}
                    entry={th.entry}
                    lens={lenses.find((l) => l.id === th.entry.lens)}
                    up={false}
                    down={false}
                    fresh={fresh.has(th.entry.id)}
                    open={open === th.entry.id}
                    index={i}
                    onToggle={() => setOpen((o) => (o === th.entry.id ? null : th.entry.id))}
                    onDelete={() => del(th.entry)}
                    onSaved={() => setRev((r) => r + 1)}
                  />
                ),
              )}
            </ol>
            {dayAt === today && <SlotLines slots={slots} />}
            {shown.loaded && period.loaded && !shown.entries.length && !(period.view?.items ?? []).some(isDayExtra) && !daySituation(period.view, dayAt) && dayAt !== today && (
              <p className="t-caption period-empty">{t("records.periodQuietDayLong")}</p>
            )}
            <p className="d-words period-more">
              <WordLink label={t("records.periodSeeWeek")} onClick={() => goPeriod("week", dayAt)} />
              <span className="d-words__sep" aria-hidden="true"> · </span>
              <WordLink label={t("records.periodSeeMonth")} onClick={() => goPeriod("month", dayAt)} />
              <span className="d-words__sep" aria-hidden="true"> · </span>
              <WordLink label={t("records.periodSeeFlow")} onClick={() => go({ lens: "all", zoom: "day", flow: true, ...(dayAt === today ? {} : { at: dayAt }) })} />
            </p>
          </div>
        ) : (
          <div className="period-body">
            <PeriodSummary view={period.view} onPickDay={(d) => goPeriod("day", d)} onRefresh={() => void period.refresh()} busy={period.busy} />
            {place.zoom === "week" ? (
              <WeekDays start={periodAt} days={period.view?.days ?? []} today={today} onPickDay={(d) => goPeriod("day", d)} />
            ) : place.zoom === "month" && monthKey ? (
              <div className="period-grid">{zoomData ? <ZoomMonth month={monthKey} entries={zoomData.entries} events={events} lens={null} lenses={lenses} today={today} onPickDay={(d) => goPeriod("day", d)} /> : <div className="book-month book-month--wait" />}</div>
            ) : yearKey ? (
              <>
                <div className="period-grid">{zoomData ? <ZoomYear year={yearKey} entries={zoomData.entries} lens={null} today={today} onPickMonth={(m) => goPeriod("month", m)} /> : <div className="book-year book-year--wait" />}</div>
                <YearMonths year={yearKey} days={period.view?.days ?? []} today={today} onPickMonth={(m) => goPeriod("month", m)} />
              </>
            ) : null}
          </div>
        )
      ) : lens?.hidden && lens.Head && place.zoom === "day" ? null : lens?.hidden && !lens.Head && place.zoom === "day" ? (
        <EmptyLine sentence={t("records.bookVaultLocked")} sub={t("records.lockedSub")} />
      ) : place.zoom === "month" && monthKey ? (
        zoomData ? (
          <ZoomMonth month={monthKey} entries={zoomData.entries} events={events} lens={lens} lenses={lenses} today={today} onPickDay={(d) => go({ lens: lensId, zoom: "day", at: d })} />
        ) : (
          <div className="book-month book-month--wait" />
        )
      ) : place.zoom === "year" && yearKey ? (
        zoomData ? <ZoomYear year={yearKey} entries={zoomData.entries} lens={lens} today={today} onPickMonth={(m) => go({ lens: lensId, zoom: "month", at: m })} /> : <div className="book-year book-year--wait" />
      ) : (
        <div className="book-flow">
          {(lensId === "all" || flow.entries.length > 0) && (
          <div className="book-flow__scale">
            <MonthScale months={scaleMonths} current={seenMonth} thisYear={thisYear} onPick={(m) => go(flowPlace(m === monthOf(today) ? undefined : monthEnd(m)))} />
          </div>
          )}
          {flow.failed.length > 0 && (
            <p className="t-caption book-flow__fail">
              {/* i18n-ignore — josa 는 한국어 조사(영어는 빈 글) */}
              {t("records.failedRead", { what: `${flow.failed.join("·")}${josa(flow.failed.at(-1)!, "을", "를")}` })} · <WordLink label={t("records.retry")} onClick={() => setRev((r) => r + 1)} />
            </p>
          )}
          {days.map((d) => (
            <section key={d.date} className="book-day" data-date={d.date} aria-label={d.date}>
              <DayHead date={d.date} today={d.date === today} summary={daySummary(d.entries, lenses)} />
              {lensId === "all" && closedDay?.date === d.date && (
                <p className={`book-day__closed${justClosed ? " book-day__closed--fresh" : ""}`} data-part="closed-day">
                  <span className="t-label">{t("records.closedDay")}</span>
                  <span className="t-ui">{closedDay.line.replace(/\.$/, "")}</span>
                </p>
              )}
              <ol className="book-rows d-plate d-enter">
                {foldDay(d.date, d.entries, lenses, unfolded, fresh).map((p, i, ps) => {
                  if (p.kind === "fold") {
                    const l = lenses.find((x) => x.id === p.lens);
                    return (
                      <li key={`fold-${p.key}`} className={`book-row book-row--fold${p.open ? " book-row--fold-open" : ""}`}>
                        <button type="button" className="book-row__line" aria-expanded={p.open} onClick={() => toggleFold(p.key)}>
                          <span className="book-row__time">{p.entries[0]?.time ?? ""}</span>
                          <span className="book-row__dot">
                            <GrainDot grain={grainName(l?.grain ?? "--ink-3")} label={l?.label ?? t("records.bookRecord")} />
                          </span>
                          <span className="book-row__body book-fold">
                            <span className="book-fold__text t-body">{p.text}</span>
                            <span className="book-fold__hint t-caption">{p.open ? t("records.collapse") : t("records.expand")}</span>
                          </span>
                        </button>
                      </li>
                    );
                  }
                  const e = p.entry;
                  const nb = (j: number) => {
                    const q = ps[j];
                    return q?.kind === "row" ? q.entry : undefined;
                  };
                  const edge = pairEdges([nb(i - 1), e, nb(i + 1)].filter((x): x is Entry => !!x), nb(i - 1) ? 1 : 0);
                  return (
                    <BookRow
                      key={e.id}
                      entry={e}
                      lens={lenses.find((l) => l.id === e.lens)}
                      up={edge.up}
                      down={edge.down}
                      fresh={fresh.has(e.id)}
                      open={open === e.id}
                      index={i}
                      onToggle={() => setOpen((o) => (o === e.id ? null : e.id))}
                      onDelete={() => del(e)}
                      onSaved={() => setRev((r) => r + 1)}
                    />
                  );
                })}
              </ol>
              {d.date === today && <SlotLines slots={slots} />}
            </section>
          ))}
          {flow.loaded && !flow.entries.length && lens && !lens.hidden && headData && (lens.Head ? !(lens.quietWhenEmpty && !headData.entries.length) : hasFallbackBody(lens, headData.entries)) && <p className="t-caption book-flow__quiet">{t("records.quiet2w", { label: lens?.label ?? t("records.thisLens") })}</p>}
          <div ref={sentinel} className="book-flow__end" aria-hidden="true">
            {flow.done ? "" : flow.loaded ? <span className="book-flow__more" /> : null}
          </div>
        </div>
      )}
      {receipt && (
        <div className="book-receipt">
          <Receipt key={receipt.key} floating what={receipt.what} fail={!!receipt.fail} ttlMs={4000} {...(!receipt.fail && queue.pending ? { onUndo: () => (queue.undo(), setReceipt(null)) } : {})} onExpire={() => setReceipt(null)} />
        </div>
      )}
    </main>
  );
}
