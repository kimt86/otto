// 읽은 것 렌즈(D2-5, docs/design.md §5.3) — 독서 기록.
// 대표 자리: 읽는 책마다 책 이름(title 명조) + 쪽수 진척 선, 아래 「올해 다 읽은 책 11 / 24」(해 목표가 있으면) + 읽고 싶은 책.
// 줄: 책 이름(명조) + 「164 / 320쪽」·「읽기 시작」·「다 읽음 ★4」. 펼침: 읽은 쪽·전체 쪽·상태·한 줄 평을 그 자리에서 고친다.
// 쪽수는 지금 DB 칸이 없어 한 줄 평(note) 끝의 「164/320쪽」으로 적는다(docs/open-items/D2-5.md — core 칸이 생기면 옮긴다).
import { useState } from "react";
import { Progress } from "../../../design/marks.tsx";
import { Field } from "../../../design/field.tsx";
import { WordLink, WordLinks } from "../../../design/words.tsx";
import type { DateRange, Entry, LensDef } from "../../lens-types.ts";
import { recordsApi, type RecordData } from "../../records-api.ts";
import { loadYearGoal } from "../../writing/goal.ts";
import { cached, dateOf, inRange, lensChanged, localStamp, todayIso } from "../../writing/lens-kit.ts";
import { useLoad } from "../../writing/use-load.ts";
import { t as tr, useT } from "../../../i18n.ts";
import "./lens.css";

const str = (v: unknown) => (typeof v === "string" ? v : "");

const PAGES = /\s*(\d{1,5})\s*\/\s*(\d{1,5})\s*쪽\s*$/;

/** 한 줄 평 끝의 「164/320쪽」 → 읽은 쪽·전체 쪽 */
export function pagesOf(note: string): { page: number; total: number } | null {
  const m = PAGES.exec(note);
  if (!m) return null;
  const page = Number(m[1]);
  const total = Number(m[2]);
  return total > 0 ? { page: Math.min(page, total), total } : null;
}
/** 한 줄 평 글만(쪽수 꼬리 뺌) */
export const noteText = (note: string) => note.replace(PAGES, "").trim();
/** 한 줄 평에 쪽수 꼬리를 붙이거나 바꾼다(전체 쪽이 없으면 뗀다) */
export function withPages(note: string, page: number | null, total: number | null): string {
  const text = noteText(note);
  if (!total || total <= 0) return text;
  const tail = `${Math.max(0, Math.min(page ?? 0, total))}/${total}쪽`; // i18n-ignore — 한 줄 평에 적는 쪽수 꼴(PAGES 가 읽음)
  return text ? `${text} ${tail}` : tail;
}

export type ReadEvent = "start" | "progress" | "done";
export interface ReadRaw {
  record: RecordData;
  event: ReadEvent;
}

const all = () => cached("read:all", 15_000, () => recordsApi.list("reading", { limit: 500 }));

/** 책 하나 → 구간 안의 일(시작·진척·다 읽음). 같은 날 겹치면 큰 일 하나 */
export function readEntries(r: RecordData, range: DateRange): Entry[] {
  const out = new Map<string, Entry>();
  const add = (date: string, event: ReadEvent, time?: string) => {
    if (!inRange(date, range)) return;
    const rank = { start: 1, progress: 0, done: 2 };
    const was = out.get(date);
    if (was && rank[(was.raw as ReadRaw).event] >= rank[event]) return;
    out.set(date, { id: `read-${r.id}-${date}`, lens: "read", date, ...(time ? { time } : {}), title: str(r.title), raw: { record: r, event } satisfies ReadRaw });
  };
  const upd = localStamp(r.updatedAt);
  if (str(r.status) === "reading" && upd && pagesOf(str(r.note))) add(upd.date, "progress", upd.time);
  if (str(r.started)) add(str(r.started), "start");
  if (str(r.finished)) add(str(r.finished), "done");
  return [...out.values()];
}

async function load(range: DateRange): Promise<Entry[]> {
  const { records } = await all();
  return records.flatMap((r) => readEntries(r, range));
}

const stars = (n: unknown) => (typeof n === "number" && n > 0 ? "★".repeat(Math.min(5, n)) : "");

function Line({ entry }: { entry: Entry }) {
  const t = useT();
  const { record, event } = entry.raw as ReadRaw;
  const p = pagesOf(str(record.note));
  const sub =
    event === "done" ? [t("records.readDone"), stars(record.rating)].filter(Boolean).join(" · ") : event === "start" ? [t("records.readStarted"), str(record.author)].filter(Boolean).join(" · ") : p ? t("records.readUpTo", { page: p.page, pct: Math.round((p.page / p.total) * 100) }) : t("records.readReading");
  return (
    <span className="read-line">
      <span className="read-line__title">{str(record.title)}</span>
      <span className="t-caption read-line__sub">{sub}</span>
    </span>
  );
}

const statusChoices = (): [string, string][] => [
  ["reading", tr("records.readReading")],
  ["done", tr("records.readDone")],
  ["paused", tr("records.readPaused")],
  ["want", tr("records.readWant")],
];

/** 펼친 칸: 읽은 쪽 / 전체 쪽 · 상태 · 한 줄 평 */
export function BookEditor({ record, onDone, onDelete }: { record: RecordData; onDone(): void; onDelete?(): void }) {
  const t = useT();
  const p = pagesOf(str(record.note));
  const [page, setPage] = useState(p ? String(p.page) : "");
  const [total, setTotal] = useState(p ? String(p.total) : "");
  const [note, setNote] = useState(noteText(str(record.note)));
  const [status, setStatus] = useState(str(record.status) || "reading");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    try {
      const nextNote = withPages(note, page ? Number(page) : null, total ? Number(total) : null);
      const today = todayIso();
      const fields: Record<string, string> = {};
      if (nextNote !== str(record.note)) fields.note = nextNote;
      if (status !== str(record.status)) {
        fields.status = status;
        if (status === "done" && !str(record.finished)) fields.finished = today;
        if (status === "reading" && !str(record.started)) fields.started = today;
      }
      if (Object.keys(fields).length) await recordsApi.patch("reading", record.id, fields);
      lensChanged("read");
      onDone();
    } catch (e) {
      setErr(e instanceof Error ? e.message : t("records.readSaveFailed"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="read-edit">
      <div className="read-edit__pages">
        <Field label={t("records.readPage")} value={page} onChange={setPage} type="number" inputMode="numeric" />
        <span className="read-edit__slash" aria-hidden="true">
          /
        </span>
        <Field label={t("records.readTotal")} value={total} onChange={setTotal} type="number" inputMode="numeric" />
      </div>
      <div className="read-edit__status" role="radiogroup" aria-label={t("records.readStatus")}>
        {statusChoices().map(([v, label]) => (
          <WordLink key={v} label={label} current={status === v} seal={status === v} onClick={() => setStatus(v)} />
        ))}
      </div>
      <Field label={t("records.readNote")} value={note} onChange={setNote} serif />
      {err && <p className="t-caption t-seal">{t("records.readCheck", { err })}</p>}
      <WordLinks items={[{ label: busy ? t("records.readSavingShort") : t("records.readSave"), seal: true, disabled: busy, onClick: () => void save() }, ...(onDelete ? [{ label: t("records.readDelete"), onClick: onDelete }] : []), { label: t("records.readClose"), onClick: onDone }]} />
    </div>
  );
}

function Editor({ entry, onDone, onDelete }: { entry: Entry; onDone(): void; onDelete?(): void }) {
  return <BookEditor record={(entry.raw as ReadRaw).record} onDone={onDone} {...(onDelete ? { onDelete } : {})} />;
}

/** 며칠째 읽나(시작일부터, 오늘 포함) */
export const daysSince = (from: string, today: string) => Math.max(1, Math.round((dateOf(today).getTime() - dateOf(from).getTime()) / 86_400_000) + 1);

export function Book({ r, today }: { r: RecordData; today: string }) {
  const t = useT();
  const [edit, setEdit] = useState(false);
  const p = pagesOf(str(r.note));
  return (
    <div className="read-book">
      <h3 className="t-title read-book__title">{str(r.title)}</h3>
      <p className="t-caption read-book__by">{[str(r.author), str(r.started) ? t("records.readDays", { n: daysSince(str(r.started), today) }) : ""].filter(Boolean).join(" · ")}</p>
      {p ? (
        <button type="button" className="read-book__progress" onClick={() => setEdit((x) => !x)} aria-label={t("records.readProgressEdit", { title: str(r.title), total: p.total, page: p.page })}>
          <Progress value={p.page} max={p.total} label={t("records.readProgressLabel", { total: p.total, page: p.page })} />
        </button>
      ) : (
        !edit && <WordLinks className="read-book__none" items={[{ label: t("records.readLogPages"), onClick: () => setEdit(true) }]} />
      )}
      {edit && <BookEditor record={r} onDone={() => setEdit(false)} />}
    </div>
  );
}

/**
 * 대표 자리(폰 첫 화면의 반 안): 지금 읽는 책 한 권(최근에 시작한 것) + 「외 1권」 접기 + 올해 목표 한 줄 + 읽고 싶은 책 caption.
 * 읽는 책이 여럿이면 접힌 줄을 눌러 나머지를 편다.
 */
function Head() {
  const t = useT();
  const today = todayIso();
  const books = useLoad(() => all(), []);
  const goal = useLoad(() => loadYearGoal("reading"), []);
  const [more, setMore] = useState(false);
  const rows = books.data?.records ?? [];
  const reading = rows.filter((r) => str(r.status) === "reading").sort((a, b) => str(b.started).localeCompare(str(a.started)));
  const want = rows.filter((r) => str(r.status) === "want");
  const year = today.slice(0, 4);
  const doneYear = rows.filter((r) => str(r.finished).startsWith(`${year}-`)).length;
  const target = goal.data?.target;
  if (books.data && !rows.length)
    return (
      <section className="read-head">
        <p className="t-lead read-head__empty">{t("records.readEmpty")}</p>
      </section>
    );
  const [first, ...rest] = reading;
  return (
    <section className="read-head" aria-label={t("records.readLabel")}>
      {first && (
        <>
          <p className="t-label lens-eyebrow read-head__eyebrow">{t("records.readReading")}</p>
          <Book r={first} today={today} />
          {rest.length > 0 &&
            (more ? (
              rest.map((r) => <Book key={r.id} r={r} today={today} />)
            ) : (
              <button type="button" className="read-more" onClick={() => setMore(true)} aria-expanded={false}>
                <span className="t-ui read-more__n">{t("records.readMore", { count: rest.length })}</span>
                <span className="t-caption read-more__titles">{rest.map((r) => str(r.title)).join(", ")}</span>
              </button>
            ))}
        </>
      )}
      {books.data && (
        <div className="read-year">
          <p className="read-year__line">
            <span className="t-label read-year__label">{t("records.readYearDone", { year })}</span>
            <span className="read-year__num">
              <span className="read-year__n">{doneYear}</span>
              <span className="read-year__of">{target ? t("records.readOfTarget", { target }) : t("records.readBooksUnit")}</span>
            </span>
          </p>
          {target ? <Progress value={doneYear} max={target} count={false} label={t("records.readGoalLabel", { target, done: doneYear })} /> : null}
          {want.length > 0 && (
            <p className="t-caption read-year__want">
              {t("records.readWantLine", { count: want.length, titles: want.slice(0, 3).map((r) => str(r.title)).join(", ") })}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

const read: LensDef = {
  id: "read",
  get label() {
    return tr("records.readLabel");
  },
  grain: "--grain-read",
  order: 50,
  load,
  Head,
  Line,
  Editor,
  dayValue: (entries) => entries.length,
};

export default read;
