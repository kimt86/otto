// 글 렌즈(D2-5, docs/design.md §5.3) — 일기·메모.
// 줄: 일기 = 명조 lead 두 줄 미리 보기 + caption 제목·기분. 메모 = 글 그대로. 누르면 전체 화면 읽기 지면(records/writing).
// 대표 자리: 이번 달 쓴 날이 찍힌 달 칸 띠 + 「지난해 오늘」(없으면 반년·석 달·한 달 전 오늘) 한 줄 + 「오늘 일기 쓰기 · 메모 쓰기」.
import { useSyncExternalStore, type CSSProperties } from "react";
import { Numeral } from "../../../design/marks.tsx";
import { WordLinks } from "../../../design/words.tsx";
import { dailyApi, dayKo } from "../../../today/daily-api.ts";
import type { DateRange, Entry, LensDef } from "../../lens-types.ts";
import { recordsApi, type RecordData } from "../../records-api.ts";
import { addMonths, cached, dayLabel, forget, lensChanged, localStamp, monthDays, todayIso } from "../../writing/lens-kit.ts";
import { useLoad } from "../../writing/use-load.ts";
import { WritingSurface } from "../../writing/writing.tsx";
import { blankDoc, docOf, previewText, type WritingApp, type WritingDoc } from "../../writing/writing-model.ts";
import "./lens.css";

export interface WordsRaw {
  app: WritingApp;
  record: RecordData;
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

/** 기록 한 줄 → 흐름 줄(날짜 없는 메모는 만든 날) */
export function wordsEntry(app: WritingApp, r: RecordData): Entry | null {
  const stamp = localStamp(r.createdAt);
  const date = str(r.date) || stamp?.date;
  if (!date) return null;
  const title = str(r.title) || previewText({ title: "", body: str(r.bodyMd) }, 40) || (app === "diary" ? "일기" : "메모");
  return { id: `${app}-${r.id}`, lens: "words", date, ...(stamp && stamp.date === date ? { time: stamp.time } : {}), title, raw: { app, record: r } satisfies WordsRaw };
}

const list = (app: WritingApp, range: DateRange) => cached(`words:${app}:${range.from}:${range.to}`, 15_000, () => recordsApi.list(app, { from: range.from, to: range.to, limit: 500 }));

async function load(range: DateRange): Promise<Entry[]> {
  const [d, m] = await Promise.all([list("diary", range), list("memo", range)]);
  return [...d.records.map((r) => wordsEntry("diary", r)), ...m.records.map((r) => wordsEntry("memo", r))].filter((e): e is Entry => e !== null);
}

/** 일기 줄: 명조 두 줄 미리 보기 + 제목·기분. 메모 줄: 제목 + 첫 줄 */
function Line({ entry }: { entry: Entry }) {
  const { app, record } = entry.raw as WordsRaw;
  const doc = docOf(app, record);
  const preview = previewText(doc);
  if (app === "diary")
    return (
      <span className="words-line">
        <span className="t-lead words-line__preview">{preview || doc.title || "제목 없는 일기"}</span>
        <span className="t-caption words-line__meta">{["일기", doc.title, str(record.mood)].filter(Boolean).join(" · ")}</span>
      </span>
    );
  return (
    <span className="words-line words-line--memo">
      <span className="words-line__memo">
        {doc.title && <span className="t-body-strong">{doc.title} </span>}
        <span className="words-line__memo-body">{doc.title ? previewText({ title: "", body: doc.body }, 90) : preview}</span>
      </span>
      <span className="t-caption words-line__meta">{["메모", doc.meta, record.pinned === true ? "고정" : ""].filter(Boolean).join(" · ")}</span>
    </span>
  );
}

async function remove(d: WritingDoc) {
  if (d.id === null) return;
  await recordsApi.remove(d.app, d.id);
  lensChanged("words");
}

/** 펼침 = 전체 화면 읽기 지면 */
function Editor({ entry, onDone }: { entry: Entry; onDone(): void }) {
  const { app, record } = entry.raw as WordsRaw;
  return <WritingSurface doc={docOf(app, record, entry.time)} onClose={onDone} onSaved={() => lensChanged("words")} onDelete={remove} />;
}

export interface MonthMarks {
  month: string;
  days: { date: string; on: boolean; today: boolean; future: boolean }[];
  written: number;
  passed: number;
}

/** 이번 달 날 칸 — 일기를 쓴 날(on), 오늘, 아직 안 온 날 */
export function monthMarks(today: string, dates: string[]): MonthMarks {
  const on = new Set(dates);
  const days = monthDays(today).map((date) => ({ date, on: on.has(date), today: date === today, future: date > today }));
  return { month: today.slice(0, 7), days, written: days.filter((d) => d.on).length, passed: days.filter((d) => !d.future).length };
}

/** 「지난해 오늘」 — 한 해·반년·석 달·한 달 전 같은 날 일기 중 가장 먼 것 */
export function agoPick(today: string, diaries: RecordData[]): { label: string; record: RecordData } | null {
  const steps: [number, string][] = [
    [12, "지난해 오늘"],
    [6, "반년 전 오늘"],
    [3, "석 달 전 오늘"],
    [1, "한 달 전 오늘"],
  ];
  for (const [m, label] of steps) {
    const day = addMonths(today, -m);
    const hit = diaries.find((r) => str(r.date) === day);
    if (hit) return { label, record: hit };
  }
  return null;
}

/**
 * 대표 자리에서 연 글쓰기 지면 — 대표 자리(Head) 밖, 모듈에 둔다. 자동 저장 → 흐름 다시 읽기로 Head 가 다시 그려져도 지면이 닫히지 않게(D2-5 고칠 점 1).
 * 저장될 때마다 doc 을 저장된 것(번호 붙은 것)으로 바꿔 두되 알리지는 않는다(열린 지면은 제 초안을 그대로 쓴다).
 */
export type OpenWriting = { doc: WritingDoc; start: "read" | "write" } | null;
let openNow: OpenWriting = null;
const subs = new Set<() => void>();
export const wordsSurface = {
  get: (): OpenWriting => openNow,
  set(v: OpenWriting) {
    openNow = v;
    for (const f of subs) f();
  },
  /** 저장된 글로 바꿔 두기(다시 그리지 않음) */
  saved(d: WritingDoc) {
    if (openNow) openNow = { doc: d, start: "write" };
  },
  subscribe(f: () => void) {
    subs.add(f);
    return () => void subs.delete(f);
  },
};

function Head() {
  const today = todayIso();
  const open = useSyncExternalStore(wordsSurface.subscribe, wordsSurface.get, wordsSurface.get);
  const setOpen = wordsSurface.set;
  const month = useLoad(() => recordsApi.list("diary", { from: `${today.slice(0, 7)}-01`, to: `${today.slice(0, 7)}-31`, limit: 100 }), [today]);
  const ago = useLoad(() => cached(`words:ago:${today}`, 60_000, () => recordsApi.list("diary", { from: addMonths(today, -12), to: addMonths(today, -1), limit: 500 })), [today]);
  const rows = month.data?.records ?? [];
  const marks = monthMarks(today, rows.map((r) => str(r.date)));
  const mine = rows.find((r) => str(r.date) === today);
  const past = ago.data ? agoPick(today, ago.data.records) : null;
  // 매일 질문 밤 일기 초안(O-29) — 확정 전 초안이 있으면 가장 최근 것 한 줄(못 읽으면 조용히 없음)
  const drafts = useLoad(() => dailyApi.drafts().catch(() => []), [today]);
  const draft = drafts.data?.[0] ?? null;
  const m = Number(today.slice(5, 7));
  return (
    <section className="words-head" aria-label="글">
      <p className="t-label lens-eyebrow words-head__eyebrow">{m}월 · 일기 쓴 날</p>
      <div className="words-head__count">
        <Numeral value={month.data ? marks.written : "–"} unit="일" label={`${m}월에 일기를 ${marks.written}일 썼어요`} />
        <span className="t-caption words-head__of">지난 {marks.passed}일 가운데</span>
      </div>
      <div className="words-strip" role="img" aria-label={`${m}월 ${marks.days.length}일 가운데 쓴 날 ${marks.written}일`} style={{ "--n": marks.days.length } as CSSProperties}>
        {marks.days.map((d) => (
          <span key={d.date} className={`words-strip__day${d.on ? " is-on" : ""}${d.today ? " is-today" : ""}${d.future ? " is-future" : ""}`} title={dayLabel(d.date)} />
        ))}
      </div>
      <div className="words-strip__ticks t-caption" aria-hidden="true" style={{ "--n": marks.days.length } as CSSProperties}>
        {[1, 8, 15, 22, 29].map((n) => (
          <span key={n} style={{ "--d": n } as CSSProperties}>
            {n}
          </span>
        ))}
      </div>

      {past && (
        <button type="button" className="words-ago" onClick={() => setOpen({ doc: docOf("diary", past.record), start: "read" })}>
          <span className="t-label words-ago__label">{past.label}</span>
          <span className="t-lead words-ago__text">{previewText(docOf("diary", past.record), 90)}</span>
          <span className="t-caption words-ago__date">
            {str(past.record.date).slice(0, 4)}년 {dayLabel(str(past.record.date))}
            {str(past.record.title) ? ` · ${str(past.record.title)}` : ""}
          </span>
        </button>
      )}

      <WordLinks
        className="words-head__acts"
        items={[
          mine
            ? { label: "오늘 일기 이어 쓰기", onClick: () => setOpen({ doc: docOf("diary", mine), start: "write" }) }
            : { label: "오늘 일기 쓰기", seal: true, onClick: () => setOpen({ doc: blankDoc("diary", today), start: "write" }) },
          { label: "메모 쓰기", onClick: () => setOpen({ doc: blankDoc("memo", today), start: "write" }) },
          ...(draft ? [{ label: `${dayKo(draft.day)} 일기 초안 고치기`, href: `#/today/diary/${draft.day}`, dot: true }] : []),
        ]}
      />
      {open && (
        <WritingSurface
          doc={open.doc}
          start={open.start}
          onClose={() => setOpen(null)}
          onSaved={(d) => {
            wordsSurface.saved(d);
            forget("words:");
            lensChanged("words");
          }}
          onDelete={remove}
        />
      )}
    </section>
  );
}

/** 날 머리 요약 — 「일기」「메모 2」 */
export function wordsSummary(entries: Entry[]): string {
  const memo = entries.filter((e) => (e.raw as WordsRaw).app === "memo").length;
  return [entries.some((e) => (e.raw as WordsRaw).app === "diary") ? "일기" : "", memo ? (memo > 1 ? `메모 ${memo}` : "메모") : ""].filter(Boolean).join(" · ");
}

const words: LensDef = {
  id: "words",
  label: "글",
  grain: "--grain-words",
  order: 40,
  load,
  Head,
  Line,
  Editor,
  dayValue: (entries) => entries.filter((e) => (e.raw as WordsRaw).app === "diary").length,
  summary: wordsSummary,
};

export default words;
