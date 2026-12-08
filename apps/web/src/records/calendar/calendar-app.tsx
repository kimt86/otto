// 캘린더 화면(U37b — 모모 nanalog/calendar/calendar-app.tsx 를 OTTO API 로 다시 짬). #/records/calendar.
// 한 달 달력(일정 있는 날 점) + 고른 날 일정 목록 + 일정 만들기·고치기(바뀐 칸만 PATCH)·밀어 지우기(6초 되돌리기). 일정은 /api/records/calendar 한 곳.
// 모모와 다른 점: 다른 앱 기록·구글 캘린더 일정을 얹지 않는다(일정 기록만 — calendar-model.ts).
import { useMemo, useState } from "react";
import { AuthError } from "../../api.ts";
import { Button } from "../../ui/button.tsx";
import { Banner } from "../../ui/notice.tsx";
import { toast } from "../../ui/toast.tsx";
import { saveForm, useAppDelete, useAppRows } from "../app-flow.ts";
import { Busy, errText, Fab, fullDay, PageHead, SheetActions, useReloadOnReturn } from "../kit.tsx";
import { colsOf, initialValues, localToday, type Row, type Values } from "../model.ts";
import { DeleteScope, Deletable, SelectButton } from "../record-delete.tsx";
import { ViewFirst } from "../record-list.tsx";
import type { AppScreenProps } from "../space.tsx";
import { countsByDay, eventsOn, monthCells, monthLabel, shiftMonth, str, timeText } from "./calendar-model.ts";
import "./calendar.css";

const WEEK = ["일", "월", "화", "수", "목", "금", "토"];

/** 달력 + 고른 날 일정(상태 없음 — 시험이 그대로 그린다) */
export function CalendarBody({ rows, month, day, today, onDay, onOpen }: { rows: Row[]; month: string; day: string; today: string; onDay: (d: string) => void; onOpen: (r: Row) => void }) {
  const counts = useMemo(() => countsByDay(rows, month), [rows, month]);
  const cells = useMemo(() => monthCells(month), [month]);
  const events = useMemo(() => eventsOn(rows, day), [rows, day]);
  return (
    <div className="nlc">
      <div className="nlc-grid" role="grid" aria-label={monthLabel(month)}>
        {WEEK.map((w, i) => (
          <span key={w} className={`nlc-wd${i === 0 ? " nlc-wd--sun" : ""}`} role="columnheader">
            {w}
          </span>
        ))}
        {cells.map((c) => (
          <button key={c.date} type="button" role="gridcell" aria-label={fullDay(c.date) ?? c.date} aria-pressed={c.date === day} className={`nlc-day${c.inMonth ? "" : " nlc-day--out"}${c.date === today ? " nlc-day--today" : ""}${c.date === day ? " nlc-day--sel" : ""}`} onClick={() => onDay(c.date)}>
            <span className="nlc-day__n">{Number(c.date.slice(8, 10))}</span>
            {counts.has(c.date) && <span className="nlc-day__mark" aria-label={`일정 ${counts.get(c.date)}개`} />}
          </button>
        ))}
      </div>
      <section className="nlc-list" aria-label="고른 날 일정">
        <h3 className="nlc-list__title">
          {fullDay(day) ?? day} <span className="nlc-muted">{events.length ? `${events.length}개` : ""}</span>
        </h3>
        {events.length === 0 ? (
          <p className="nlr-empty">이 날은 일정이 없어요. + 로 적어 보세요.</p>
        ) : (
          <ul className="nlc-events">
            {events.map((r) => (
              <li key={r.id}>
                <Deletable item={r}>
                  <button type="button" className="nlc-event" onClick={() => onOpen(r)}>
                    <span className="nlc-event__time nlc-muted">{timeText(r) || "종일"}</span>
                    <span className="nlc-event__main">
                      <span className="nlc-event__title">{str(r, "title") || "제목 없는 일정"}</span>
                      {str(r, "place") && <small className="nlc-muted">{str(r, "place")}</small>}
                    </span>
                    {str(r, "repeat") && <small className="nlc-muted">{{ weekly: "매주", monthly: "매달", yearly: "매년" }[str(r, "repeat")] ?? ""}</small>}
                  </button>
                </Deletable>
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
  useReloadOnReturn(reload);
  const today = localToday();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [day, setDay] = useState(today);
  const [open, setOpen] = useState<{ row: Row | null } | null>(null);
  const [saving, setSaving] = useState(false);
  const shown = del.shown(rows ?? []);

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
        sub={rows ? `${shown.length}개` : undefined}
        actions={
          <>
            <SelectButton del={del} />
            <Button variant="primary" icon="plus" className="nlk-wide" onClick={() => setOpen({ row: null })}>
              새 일정
            </Button>
            <SheetActions onReload={reload} busy={reading} />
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
        {rows === null && !error ? <Busy label="일정을 읽는 중" /> : rows && <CalendarBody rows={shown} month={month} day={day} today={today} onDay={pickDay} onOpen={(r) => setOpen({ row: r })} />}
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
