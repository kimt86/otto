// 캘린더 화면(U37b — 모모 nanalog/calendar/calendar-app.tsx 를 OTTO API 로 다시 짬, G1-2 — 다른 기록·Google 일정 얹기 되살림). #/records/calendar.
// 한 달 달력(종류 색 점) + 고른 날 목록 + 종류 켜고 끄기(이 기기에만) + 일정 만들기·고치기(바뀐 칸만 PATCH)·밀어 지우기(6초 되돌리기).
// 달력에 놓이는 것: 일정 기록(/api/records/calendar — 고치기·지우기는 이것만) · 날짜 있는 다른 기록(일기·운동·식사·여행·완독·직접 만든 앱 — 누르면 그 앱) ·
//   Google 캘린더 기본 캘린더 일정(읽기만 — 누르면 Google 캘린더). 읽기는 calendar-data.ts, 셈은 calendar-model.ts.
// Google 이 연결 안 됐으면 기록만 보이고 한 줄 안내(오류 아님). 새 일정은 기록 캘린더에만 적는다(Google 에 넣기는 「오토야 … 넣어」 — 승인 카드).
import { useMemo, useState, type CSSProperties } from "react";
import { AuthError } from "../../api.ts";
import { SETTINGS_HASH } from "../../nav.ts";
import { Button } from "../../ui/button.tsx";
import { Banner } from "../../ui/notice.tsx";
import { toast } from "../../ui/toast.tsx";
import { saveForm, useAppDelete, useAppRows } from "../app-flow.ts";
import { Busy, errText, Fab, fullDay, PageHead, SheetActions, useReloadOnReturn } from "../kit.tsx";
import { colsOf, initialValues, localToday, type Row, type Values } from "../model.ts";
import { DeleteScope, Deletable, SelectButton } from "../record-delete.tsx";
import { ViewFirst } from "../record-list.tsx";
import type { AppScreenProps } from "../space.tsx";
import { useRecordsSpace } from "../space-store.ts";
import { outsideNote, useOverlays } from "./calendar-data.ts";
import {
  buildItems,
  dotsOf,
  FILTERS,
  itemsByDay,
  itemsOn,
  monthCells,
  monthLabel,
  monthRange,
  readHidden,
  shiftMonth,
  SOURCE_HUE,
  SOURCE_LABEL,
  str,
  timeLabel,
  toggleHidden,
  writeHidden,
  type CalItem,
  type Source,
} from "./calendar-model.ts";
import "./calendar.css";

const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
const REPEAT_LABEL: Record<string, string> = { weekly: "매주", monthly: "매달", yearly: "매년" };
const hueVar = (c: string) => ({ "--c": c }) as CSSProperties;
const colorOf = (it: CalItem) => it.color ?? SOURCE_HUE[it.source];

/** 종류 켜고 끄기 단추 줄 — 일정 기록은 늘 보여서 없다 */
export function SourceFilters({ hidden, onToggle, outsideOn }: { hidden: Source[]; onToggle: (s: Source) => void; outsideOn: boolean }) {
  return (
    <div className="nlc-filters" role="group" aria-label="달력에 보일 것">
      {FILTERS.filter((s) => s !== "gcal" || outsideOn).map((s) => (
        <button key={s} type="button" className="nlc-filter" style={hueVar(SOURCE_HUE[s])} aria-pressed={!hidden.includes(s)} data-source={s} onClick={() => onToggle(s)}>
          <i aria-hidden="true" /> {SOURCE_LABEL[s]}
        </button>
      ))}
    </div>
  );
}

/** 고른 날 한 줄 — 일정 기록은 보기 판(고치기·지우기), 다른 기록은 그 앱, Google 은 새 창 */
function ItemLine({ it, onOpen }: { it: CalItem; onOpen: (r: Row) => void }) {
  const inner = (
    <>
      <span className="nlc-event__time nlc-muted">{timeLabel(it)}</span>
      <span className="nlc-event__main">
        <span className="nlc-event__title">{it.title}</span>
        {it.place && <small className="nlc-muted">{it.place}</small>}
      </span>
      {it.row && str(it.row, "repeat") ? <small className="nlc-muted">{REPEAT_LABEL[str(it.row, "repeat")] ?? ""}</small> : null}
      {it.source !== "event" && <small className="nlc-src">{SOURCE_LABEL[it.source]}</small>}
    </>
  );
  if (it.row) {
    const row = it.row;
    return (
      <Deletable item={row}>
        <button type="button" className="nlc-event" style={hueVar(colorOf(it))} data-source={it.source} onClick={() => onOpen(row)}>
          {inner}
        </button>
      </Deletable>
    );
  }
  const outside = it.href?.startsWith("https://");
  return it.href ? (
    <a className="nlc-event" style={hueVar(colorOf(it))} data-source={it.source} href={it.href} {...(outside ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
      {inner}
    </a>
  ) : (
    <div className="nlc-event" style={hueVar(colorOf(it))} data-source={it.source}>
      {inner}
    </div>
  );
}

/** 달력 + 고른 날 목록(상태 없음 — 시험이 그대로 그린다). items 는 buildItems 로 얹고 끈 종류를 뺀 것 */
export function CalendarBody({ items, month, day, today, onDay, onOpen }: { items: CalItem[]; month: string; day: string; today: string; onDay: (d: string) => void; onOpen: (r: Row) => void }) {
  const byDay = useMemo(() => itemsByDay(items, month), [items, month]);
  const cells = useMemo(() => monthCells(month), [month]);
  const list = useMemo(() => byDay.get(day) ?? itemsOn(items, day), [byDay, items, day]);
  return (
    <div className="nlc">
      <div className="nlc-grid" role="grid" aria-label={monthLabel(month)}>
        {WEEK.map((w, i) => (
          <span key={w} className={`nlc-wd${i === 0 ? " nlc-wd--sun" : ""}`} role="columnheader">
            {w}
          </span>
        ))}
        {cells.map((c) => {
          const its = byDay.get(c.date) ?? [];
          return (
            <button key={c.date} type="button" role="gridcell" aria-label={`${fullDay(c.date) ?? c.date}${its.length ? ` — ${its.length}개` : ""}`} aria-pressed={c.date === day} className={`nlc-day${c.inMonth ? "" : " nlc-day--out"}${c.date === today ? " nlc-day--today" : ""}${c.date === day ? " nlc-day--sel" : ""}`} onClick={() => onDay(c.date)}>
              <span className="nlc-day__n">{Number(c.date.slice(8, 10))}</span>
              {its.length > 0 && (
                <span className="nlc-day__dots" aria-hidden="true">
                  {dotsOf(its).map((d) => (
                    <i key={`${d.source}-${d.color}`} className="nlc-day__mark" data-source={d.source} style={hueVar(d.color)} />
                  ))}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <section className="nlc-list" aria-label="고른 날">
        <h3 className="nlc-list__title">
          {fullDay(day) ?? day} <span className="nlc-muted">{list.length ? `${list.length}개` : ""}</span>
        </h3>
        {list.length === 0 ? (
          <p className="nlr-empty">이 날은 일정·기록이 없어요. + 로 일정을 적어 보세요.</p>
        ) : (
          <ul className="nlc-events">
            {list.map((it) => (
              <li key={it.key}>
                <ItemLine it={it} onOpen={onOpen} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export default function CalendarApp({ app, info, onError }: AppScreenProps) {
  const cols = useMemo(() => colsOf(info), [info]);
  const { rows, error, reading, reload } = useAppRows(info, onError);
  const del = useAppDelete(info, "일정", "개", reload);
  const today = localToday();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [day, setDay] = useState(today);
  const [open, setOpen] = useState<{ row: Row | null } | null>(null);
  const [saving, setSaving] = useState(false);
  const [hidden, setHidden] = useState<Source[]>(() => readHidden());
  const [nonce, setNonce] = useState(0);
  const space = useRecordsSpace();
  const customs = useMemo(() => space.apps.flatMap((a) => (a.custom ? [a.custom] : [])), [space.apps]);
  const { from, to } = useMemo(() => monthRange(month), [month]);
  const ov = useOverlays(space.registry, customs, from, to, nonce, onError);
  const reloadAll = async () => {
    setNonce((n) => n + 1);
    await reload();
  };
  useReloadOnReturn(reloadAll);
  const shown = del.shown(rows ?? []);
  const items = useMemo(() => buildItems({ events: shown, src: ov.src, custom: ov.custom, google: ov.google, from, to, hidden }), [shown, ov.src, ov.custom, ov.google, from, to, hidden]);
  const note = outsideNote(ov.outside);

  const toggle = (s: Source) => {
    const next = toggleHidden(hidden, s);
    setHidden(next);
    writeHidden(next);
  };
  const pickDay = (d: string) => {
    setDay(d);
    if (!d.startsWith(month)) setMonth(d.slice(0, 7));
  };
  const goMonth = (m: string) => {
    setMonth(m);
    setDay(m === today.slice(0, 7) ? today : `${m}-01`);
  };
  const save = async (v: Values) => {
    if (!open) return;
    setSaving(true);
    try {
      const why = await saveForm(info, open.row, v, cols);
      if (why) return void toast("저장하지 못했어요", { body: why, tone: "error" });
      setOpen(null);
      await reload();
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      toast("저장하지 못했어요", { body: errText(e), tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <DeleteScope del={del}>
      <PageHead
        title={app.name}
        icon={app.icon}
        sub={rows ? `일정 ${shown.length}개` : undefined}
        actions={
          <>
            <SelectButton del={del} />
            <Button variant="primary" icon="plus" className="nlk-wide" onClick={() => setOpen({ row: null })}>
              새 일정
            </Button>
            <SheetActions onReload={reloadAll} busy={reading || ov.loading} />
          </>
        }
      />
      <div className="nls__pad">
        <nav className="nlc-month" aria-label="달 넘기기">
          <Button variant="ghost" aria-label="이전 달" onClick={() => goMonth(shiftMonth(month, -1))}>
            ‹
          </Button>
          <strong className="nlc-month__label">{monthLabel(month)}</strong>
          <Button variant="ghost" aria-label="다음 달" onClick={() => goMonth(shiftMonth(month, 1))}>
            ›
          </Button>
          {(month !== today.slice(0, 7) || day !== today) && (
            <Button size="sm" onClick={() => goMonth(today.slice(0, 7))}>
              오늘
            </Button>
          )}
        </nav>
        {error && <Banner tone="red">{error}</Banner>}
        <SourceFilters hidden={hidden} onToggle={toggle} outsideOn={ov.outside.state === "on"} />
        {note && (
          <p className="nlc-note nlc-muted" data-outside={ov.outside.state}>
            {note}
            {ov.outside.state === "off" && (
              <>
                {" "}
                <a href={SETTINGS_HASH}>설정 열기</a>
              </>
            )}
          </p>
        )}
        {ov.notes.map((n) => (
          <p key={n} className="nlc-note nlc-muted">
            {n}
          </p>
        ))}
        {rows === null && !error ? <Busy label="일정을 읽는 중" /> : rows && <CalendarBody items={items} month={month} day={day} today={today} onDay={pickDay} onOpen={(r) => setOpen({ row: r })} />}
      </div>
      <Fab label="새 일정" onClick={() => setOpen({ row: null })} />
      {open && (
        <ViewFirst
          noun="일정"
          cols={cols}
          row={open.row}
          initial={initialValues(info, day)}
          busy={saving}
          onClose={() => setOpen(null)}
          onSave={(v) => void save(v)}
          {...(open.row
            ? {
                onDelete: () => {
                  del.remove([open.row!]);
                  setOpen(null);
                },
              }
            : {})}
        />
      )}
    </DeleteScope>
  );
}
