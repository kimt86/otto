// 하루 줄 — docs/design.md §5.1-4·§6-2. 일정과 오늘 할 일을 한 시간축에 섞는다. 왼쪽 44px 칸에 시각.
//   - 일정: 시각 + 제목(body-strong) + caption 한 줄(「10:00–11:00 · 38분 뒤」). 지난 것은 ink-3, 하는 중은 시각이 인주.
//   - 할 일: 빈 고리 ◦ + 제목 + caption 「otto · ↑ 주 3회 운동」. 줄을 누르면 줄 긋기(끝냄) — 영수증에 되돌리기.
//     막 끝낸 줄은 core 가 목록에서 빼도 화면을 떠날 때까지 원래 자리에 그어진 채 남는다(keepDoneInPlace — 아래 줄이 튀지 않게).
//     오른쪽 밀기 = 끝냄, 왼쪽 밀기 = 내일로. 같은 일이 ⋯ 로 펼친 줄의 낱말에도 있다(§1-7).
//   - 지금 선: 지금 시각 자리에 인주 1px 가로선 + 「지금 10:42」. 열면 화면 위 1/3 에 오게 스크롤(today.tsx). 분마다 옮긴다.
//   - 지금 선 바로 아래: 밀린 것은 「밀린 것 3」 한 줄로 묶고(누르면 펼침), 시각 없는 할 일은 「언제든」 3줄 + 「N개 더」.
//     다음 시각 줄 하나가 첫 화면에 들어오게 하려는 것. 맨 끝 줄 「+ 할 일」(누르면 그 줄이 Field).
import { useState, type CSSProperties } from "react";
import { useKeyAction, useRovingList } from "../shell/key-layer.tsx";
import { Field, Icon, SwipeRow, WordLinks } from "../design/index.ts";
import { useT } from "../i18n.ts";
import type { LadderLevel, TodayEvent, TodayTodo } from "./today-api.ts";
import { clock, dayPlan, durationText, goalOf, keepDoneInPlace, kstMinute, todoMeta, untilText, type DayItem } from "./today-model.ts";
import type { TodoSuggestion } from "./todos-api.ts";

export interface DayUi {
  /** 이 화면에서 끝낸 줄(그어진 채 제자리에 남는다) */
  done: Record<number, TodayTodo>;
  /** 끝낸 줄의 바로 앞 할 일(그 뒤에 다시 끼워 넣는다 — null 이면 맨 앞). today-model keepDoneInPlace */
  after: Record<number, number | null>;
  /** 방금 넣은 줄(인주 물 4초) */
  fresh: number[];
  /** 펼친 할 일 */
  open: number | null;
  /** 날짜 고르기를 연 할 일 */
  dating: number | null;
  /** 「어디에 닿나」: 할 일 번호 → 권함(받는 중 null) */
  reach: { id: number; items: TodoSuggestion[] | null } | null;
  adding: boolean;
  /** 「언제든」을 다 펼쳤나(처음엔 ANYTIME_SHOWN 개까지) */
  allAnytime: boolean;
  /** 「밀린 것 N」 묶음을 펼쳤나 */
  lateOpen: boolean;
  /** 누르는 중(두 번 누름 막기) */
  busy: number | "add" | null;
}

export const emptyDayUi = (): DayUi => ({ done: {}, after: {}, fresh: [], open: null, dating: null, reach: null, adding: false, allAnytime: false, lateOpen: false, busy: null });

/** 「언제든」 묶음에 처음 보이는 줄 수(넘으면 「N개 더」) — 다가오는 일정이 너무 밀려 내려가지 않게 */
export const ANYTIME_SHOWN = 3;

export interface DayActions {
  done(t: TodayTodo): void;
  undo(id: number): void;
  tomorrow(t: TodayTodo): void;
  setDate(t: TodayTodo, date: string): void;
  open(id: number | null): void;
  dating(id: number | null): void;
  reach(t: TodayTodo): void;
  link(t: TodayTodo, s: TodoSuggestion): void;
  adding(on: boolean): void;
  add(title: string): Promise<boolean>;
  allAnytime(): void;
  /** 「밀린 것 N」 묶음 펼침·접힘 */
  lateOpen(): void;
}

function EventLine({ item, nowMin, next }: { item: Extract<DayItem, { kind: "event" }>; nowMin: number; next: boolean }) {
  const t = useT();
  const e = item.event;
  const until = next ? untilText(Math.max(0, item.minute - nowMin)) : null;
  const end = e.end ? kstMinute(e.end) : null;
  const span = end !== null && end > item.minute ? durationText(end - item.minute) : null;
  const meta = item.live ? [t("today.evLive"), end !== null ? t("today.evUntil", { time: clock(end) }) : null].filter(Boolean).join(" · ") : item.past ? null : [span, until].filter(Boolean).join(" · ");
  return (
    <li className={`today-ev${item.past ? " is-past" : ""}${item.live ? " is-live" : ""}${next ? " is-next" : ""}`} data-event={e.title}>
      <span className="today-time">{clock(item.minute)}</span>
      <span className="today-ev__main">
        <span className="t-body-strong today-ev__title">{e.title}</span>
        {meta && <span className="t-caption today-ev__meta">{meta}</span>}
      </span>
    </li>
  );
}

function TodoLine({ t, levels, ui, act, done, fresh }: { t: TodayTodo; levels: LadderLevel[]; ui: DayUi; act: DayActions; done: boolean; fresh: boolean }) {
  const tr = useT();
  const meta = todoMeta(t, levels);
  const time = !t.overdue && t.dueTime ? t.dueTime.slice(0, 5) : "";
  const open = ui.open === t.id && !done;
  const goal = goalOf(levels, t.goalId);
  const reach = ui.reach?.id === t.id ? ui.reach : null;
  const busy = ui.busy === t.id;
  return (
    <li
      className={`today-todo${done ? " is-done" : ""}${fresh ? " d-fresh" : ""}${open ? " is-open" : ""}${t.overdue ? " is-late" : ""}`}
      data-todo={t.id}
      data-goal={t.goalId ?? undefined}
    >
      <SwipeRow {...(done ? {} : { right: { label: tr("today.todoDone"), seal: true, onAct: () => act.done(t) }, left: { label: tr("today.toTomorrow"), onAct: () => act.tomorrow(t) } })}>
        <div className="today-todo__line">
          <span className="today-time">{time}</span>
          <button
            type="button"
            className="today-ring"
            aria-label={done ? tr("today.restoreLabel", { title: t.title }) : tr("today.doneLabel", { title: t.title })}
            aria-pressed={done}
            disabled={busy}
            onClick={() => (done ? act.undo(t.id) : act.done(t))}
          >
            <i aria-hidden="true" />
          </button>
          <button type="button" className="today-todo__body" disabled={busy || done} onClick={() => act.done(t)} aria-label={tr("today.tapDoneLabel", { title: t.title })}>
            <span className="t-body today-todo__title">
              <span className="today-todo__strike">{t.title}</span>
            </span>
            {meta && <span className="t-caption today-todo__meta">{meta}</span>}
          </button>
          {!done && (
            <button type="button" className="today-todo__more" aria-label={tr("today.moreLabel", { title: t.title })} aria-expanded={open} onClick={() => act.open(open ? null : t.id)}>
              <Icon name="more" size={18} />
            </button>
          )}
        </div>
      </SwipeRow>
      {open && (
        <div className="today-todo__detail">
          <WordLinks
            items={[
              { label: tr("today.todoDone"), onClick: () => act.done(t), seal: true },
              { label: tr("today.toTomorrow"), onClick: () => act.tomorrow(t) },
              { label: tr("today.date"), onClick: () => act.dating(ui.dating === t.id ? null : t.id), current: ui.dating === t.id },
              { label: tr("today.whereReach"), onClick: () => act.reach(t), current: !!reach },
            ]}
          />
          {ui.dating === t.id && (
            <div className="today-todo__date">
              <Field label={tr("today.date")} type="date" value={t.dueDate ?? ""} onChange={(d) => d && act.setDate(t, d)} />
            </div>
          )}
          {reach && (
            <div className="today-todo__reach">
              {goal ? (
                <p className="today-todo__stem">
                  <span className="today-todo__stem-line" aria-hidden="true" />
                  <span className="t-label">{goal.level.label}</span>
                  <span className="today-todo__stem-goal">{goal.goal.text}</span>
                  <span className="t-caption">{goal.goal.progress}</span>
                </p>
              ) : reach.items === null ? null : reach.items.length ? (
                reach.items.map((s) => (
                  <p className="today-todo__ask" key={`${s.kind}:${s.id}`}>
                    <span className="today-todo__ask-text">{tr("today.linkAsk", { text: s.text })}</span>
                    <WordLinks items={[{ label: tr("today.linkBtn"), seal: true, onClick: () => act.link(t, s) }]} />
                  </p>
                ))
              ) : (
                <p className="t-caption">{tr("today.noGoal")}</p>
              )}
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function Item({ item, nowMin, next, levels, ui, act }: { item: DayItem; nowMin: number; next: string | null; levels: LadderLevel[]; ui: DayUi; act: DayActions }) {
  if (item.kind === "event") return <EventLine item={item} nowMin={nowMin} next={item.key === next} />;
  const t = item.todo;
  return <TodoLine t={t} levels={levels} ui={ui} act={act} done={!!ui.done[t.id]} fresh={ui.fresh.includes(t.id)} />;
}

function AddLine({ ui, act }: { ui: DayUi; act: DayActions }) {
  const t = useT();
  const [text, setText] = useState("");
  if (!ui.adding)
    return (
      <button type="button" className="today-add" onClick={() => act.adding(true)}>
        <span className="today-time" aria-hidden="true" />
        <Icon name="plus" size={16} />
        <span className="t-ui">{t("today.kindTodo")}</span>
      </button>
    );
  return (
    <div className="today-add today-add--field">
      <span className="today-time" aria-hidden="true" />
      <div className="today-add__field">
        <Field
          label={t("today.kindTodo")}
          hideLabel
          placeholder={t("today.addPlaceholder")}
          value={text}
          autoFocus
          onChange={setText}
          onSubmit={(v) =>
            void act.add(v).then((ok) => {
              if (ok) setText("");
            })
          }
        />
      </div>
      <button
        type="button"
        className="today-add__close"
        aria-label={t("today.cancel")}
        onClick={() => {
          setText("");
          act.adding(false);
        }}
      >
        <Icon name="close" size={16} />
      </button>
    </div>
  );
}

export function DayLine({
  events,
  todos,
  levels,
  nowMs,
  ui,
  act,
  error,
  onRetry,
}: {
  events: TodayEvent[];
  todos: TodayTodo[];
  levels: LadderLevel[];
  nowMs: number;
  ui: DayUi;
  act: DayActions;
  /** 일정을 못 읽은 까닭(있으면 caption 한 줄) */
  error?: string | undefined;
  onRetry?: () => void;
}) {
  const t = useT();
  const nowMin = kstMinute(nowMs);
  // J/K 하루 줄(할 일·일정) — Enter 는 할 일 더보기(누르면 끝내는 몸통이 아니라). N 은 「+ 할 일」(O-38)
  useRovingList(".today-day", { items: ".today-todo, .today-ev", open: ".today-todo__more" });
  useKeyAction("new", () => act.adding(true));
  // 끝낸 줄은 받은 목록에서 빠져도 그어진 채 원래 자리(끝낼 때 바로 앞 할 일 뒤)에 남긴다 — 아래 줄이 튀지 않게
  const shown = keepDoneInPlace(todos, ui.done, ui.after);
  const plan = dayPlan(events, shown, nowMin);
  const empty = !events.length && !shown.length;
  // 밀린 것은 한 줄로 묶는다. 이 화면에서 막 끝낸 밀린 것은 펼친 묶음 안 제자리에 그어진 채 남고, 수·제목에서는 빠진다
  const isDone = (x: DayItem) => x.kind === "todo" && !!ui.done[x.todo.id];
  const isLate = (x: DayItem) => x.kind === "todo" && x.todo.overdue;
  const late = plan.anytime.filter(isLate);
  const lateLeft = late.filter((x) => !isDone(x));
  const anytime = plan.anytime.filter((x) => !isLate(x));
  // 「N개 더」는 아직 남은 일만 센다(끝낸 일은 수에도 제목에도 넣지 않는다)
  const hidden = anytime.slice(ANYTIME_SHOWN).filter((x) => !isDone(x));
  const items = (xs: DayItem[]) => xs.map((x) => <Item key={x.key} item={x} nowMin={nowMin} next={plan.next} levels={levels} ui={ui} act={act} />);
  // 지금 선 위치: 하루 안에서의 몫(밤 시각은 흐리게 — 눈금 대신 caption 만)
  const style = { "--now": `${(nowMin / 1440) * 100}%` } as CSSProperties;
  return (
    <section className="today-day" data-part="day" aria-label={t("today.dayLabel")} style={style}>
      {plan.allDay.length > 0 && (
        <p className="today-day__allday">
          <span className="t-label">{t("today.allDay")}</span>
          <span className="t-ui">{plan.allDay.map((e) => e.title).join(" · ")}</span>
        </p>
      )}
      <ol className="today-day__list d-plate">
        {items(plan.before)}
        <li className="today-now" data-now={clock(nowMin)} aria-label={t("today.nowAt", { time: clock(nowMin) })}>
          <span className="t-label today-now__label">{t("today.nowAt", { time: clock(nowMin) })}</span>
          <span className="today-now__rule" aria-hidden="true" />
        </li>
        {empty && <li className="today-day__empty t-caption">{t("today.dayEmpty")}</li>}
        {late.length > 0 && (
          <li className={`today-day__late${ui.lateOpen ? " is-open" : ""}`} data-group="late">
            <button type="button" className="today-day__late-btn" aria-expanded={ui.lateOpen} onClick={act.lateOpen}>
              <span className="t-label">{t("today.late")}</span>
              <span className="today-day__late-n">{lateLeft.length}</span>
              {!ui.lateOpen && <span className="t-caption today-day__late-titles">{lateLeft.map((x) => (x.kind === "todo" ? x.todo.title : "")).join(" · ")}</span>}
            </button>
          </li>
        )}
        {ui.lateOpen && items(late)}
        {anytime.length > 0 && (
          <li className="today-day__group" aria-hidden="true">
            <span className="t-label">{t("today.anytime")}</span>
          </li>
        )}
        {items(ui.allAnytime ? anytime : anytime.slice(0, ANYTIME_SHOWN))}
        {!ui.allAnytime && hidden.length > 0 && (
          <li className="today-day__more">
            <button type="button" className="today-day__more-btn" onClick={act.allAnytime}>
              <span className="t-ui">{t("today.nMore", { count: hidden.length })}</span>
              <span className="t-caption">{hidden.map((x) => (x.kind === "todo" ? x.todo.title : "")).join(" · ")}</span>
            </button>
          </li>
        )}
        {plan.after.length > 0 && (anytime.length > 0 || late.length > 0) && (
          <li className="today-day__group" aria-hidden="true">
            <span className="t-label">{t("today.later")}</span>
          </li>
        )}
        {items(plan.after)}
      </ol>
      <AddLine ui={ui} act={act} />
      {error && (
        <p className="t-caption today-day__error">
          {t("today.calUnread")}
          {onRetry && (
            <>
              {" · "}
              <button type="button" className="today-inline" onClick={onRetry}>
                {t("today.retry")}
              </button>
            </>
          )}
        </p>
      )}
    </section>
  );
}
