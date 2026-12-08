// 오늘 탭 할 일 줄 동작(U35b, O-07·O-09). 오늘 화면(today-view.tsx) 사다리의 「오늘 할 일」 칸을 그린다.
//   - 넣기: 한 줄 입력 → POST /api/todos(날짜 없음 = 오늘 목록). 넣은 뒤 OTTO 권함을 받아 그 줄 아래 권함 줄로.
//   - 완료 체크 → POST /api/todos/:id/done, 줄은 오늘 목록에서 빠져 「지난 할 일」로 간다(반복이면 다음 것이 오늘이면 목록에).
//   - 제목을 누르면 편집 시트(제목·메모·날짜·시각·반복 규칙·알림 시각·목표·프로젝트) → 바뀐 칸만 PATCH.
//   - 권함 줄: OTTO 가 권한 목표·프로젝트 하나씩 — 「묶기」는 POST /api/todos/:id/link, 「아니요」는 줄만 접음. 편집 시트에도 같은 줄.
//   - 「지난 할 일」 줄을 누르면 끝난 할 일 목록(GET /api/todos?view=done) — 되살리기.
//   - 「후보 N」 줄을 누르면 후보함 펼침(공용 CandidateBox — 넣기·버리기·어느 대화에서 나왔나).
// 부품은 상태 없다(목록·펼침·시트 열린 것을 prop 으로). 단추 일은 todoActions — 시험은 이것을 가짜 API 로 부른다.
import { useState, type FormEvent } from "react";
import { CandidateBox, candidateActions, type CandidateActions } from "../candidates/candidate-box.tsx";
import { candidatesApi, type Candidate, type CandidatesApi } from "../candidates/candidates-api.ts";
import { Button } from "../ui/button.tsx";
import { Icon } from "../ui/icon.tsx";
import { Sheet } from "../ui/sheet.tsx";
import type { TodayLadder, TodayView } from "./today-api.ts";
import { candidateLine, withoutCandidates, type OpenKeys } from "./today-model.ts";
import {
  doneMeta,
  draftOf,
  lineTitle,
  patchOf,
  prependDone,
  REPEAT_KINDS,
  repeatText,
  suggestionText,
  toggleDay,
  topSuggestions,
  WEEKDAY_KO,
  WEEKDAY_ORDER,
  withCreated,
  withDone,
  upcomingMeta,
  upcomingOf,
  withUpcoming,
  withUpdated,
  type RepeatKind,
  type TodoDraft,
} from "./todo-model.ts";
import { todosApi, type Todo, type TodoOptions, type TodosApi, type TodoSuggestion } from "./todos-api.ts";
import "./todos.css";

/** 펼침 열쇠: 후보함 · 다가오는 할 일 · 지난 할 일 */
export const CAND_KEY = "todo:candidates";
export const UPCOMING_KEY = "todo:upcoming";
export const DONE_KEY = "todo:done";

export interface TodoEditing {
  todo: Todo;
  /** 목표·프로젝트 고르기 목록(받는 중 null) */
  options: TodoOptions | null;
  /** 시트 안 권함 줄 */
  suggest: TodoSuggestion[];
}

/** 오늘 화면이 가진 할 일 칸 상태 */
export interface TodoPane {
  /** 후보함(펼치기 전·받는 중 null) */
  cands: Candidate[] | null;
  candBusy: number | null;
  /** 다가오는 할 일: 마감이 오늘 다음인 열린 것, 날짜 오름차순(펼치기 전·받는 중 null) */
  upcoming: Todo[] | null;
  /** 지난 할 일(펼치기 전·받는 중 null) */
  done: Todo[] | null;
  /** 줄 아래 권함 줄: 할 일 번호 → 보일 권함 */
  suggests: Record<number, TodoSuggestion[]>;
  editing: TodoEditing | null;
  /** 체크·넣기 누르는 중(두 번 누름 막기) */
  busy: number | "add" | null;
}

export const emptyPane = (): TodoPane => ({ cands: null, candBusy: null, upcoming: null, done: null, suggests: {}, editing: null, busy: null });

// ── 단추 일 ─────────────────────────────

export interface TodoActions {
  add(title: string): Promise<boolean>;
  check(id: number): Promise<void>;
  reopen(id: number): Promise<void>;
  edit(id: number): Promise<void>;
  save(t: Todo, d: TodoDraft): Promise<void>;
  close(): void;
  /** 묶었으면 true */
  link(todoId: number, s: TodoSuggestion): Promise<boolean>;
  dismiss(todoId: number): void;
  loadCandidates(): Promise<void>;
  loadDone(): Promise<void>;
  loadUpcoming(): Promise<void>;
  cand: CandidateActions;
}

type PaneFn = (f: (p: TodoPane) => TodoPane) => void;
type ViewFn = (f: (v: TodayView) => TodayView) => void;

const withoutSuggestion = (xs: TodoSuggestion[] | undefined, s: TodoSuggestion) => (xs ?? []).filter((x) => !(x.kind === s.kind && x.id === s.id));

export function todoActions(
  a: Pick<TodosApi, "create" | "get" | "update" | "done" | "reopen" | "link" | "suggest" | "finished" | "open" | "options">,
  c: Pick<CandidatesApi, "pending" | "accept" | "drop">,
  o: { view: ViewFn; pane: PaneFn; reload: () => void; onError: (e: unknown) => void; date: () => string },
): TodoActions {
  const fail = (e: unknown) => o.onError(e);
  const self: TodoActions = {
    async add(raw) {
      const title = lineTitle(raw);
      if (!title) return false;
      o.pane((p) => ({ ...p, busy: "add" }));
      try {
        const r = await a.create(title);
        o.view((v) => withCreated(v, r.todo));
        o.reload();
        // 권함은 넣은 뒤 따로(늦거나 실패해도 넣기는 끝남)
        a.suggest(r.todo.id)
          .then((s) => {
            const top = topSuggestions(s);
            if (top.length) o.pane((p) => ({ ...p, suggests: { ...p.suggests, [r.todo.id]: top } }));
          })
          .catch(() => {});
        return true;
      } catch (e) {
        fail(e);
        return false;
      } finally {
        o.pane((p) => ({ ...p, busy: null }));
      }
    },
    async check(id) {
      o.pane((p) => ({ ...p, busy: id }));
      try {
        const r = await a.done(id);
        o.view((v) => withDone(v, id, r.next));
        o.pane((p) => {
          const { [id]: _gone, ...suggests } = p.suggests;
          const upcoming = withUpcoming(p.upcoming, r.todo, o.date());
          return { ...p, upcoming: r.next ? withUpcoming(upcoming, r.next, o.date()) : upcoming, done: prependDone(p.done, r.todo), suggests };
        });
        o.reload();
      } catch (e) {
        fail(e);
      } finally {
        o.pane((p) => ({ ...p, busy: null }));
      }
    },
    async reopen(id) {
      try {
        const r = await a.reopen(id);
        o.view((v) => withUpdated(v, r.todo));
        o.pane((p) => ({ ...p, upcoming: withUpcoming(p.upcoming, r.todo, o.date()), done: (p.done ?? []).filter((x) => x.id !== id) }));
        o.reload();
      } catch (e) {
        fail(e);
      }
    },
    async edit(id) {
      try {
        const r = await a.get(id);
        o.pane((p) => ({ ...p, editing: { todo: r.todo, options: null, suggest: [] } }));
        const [opts, sug] = await Promise.all([a.options(o.date()).catch(() => ({ goals: [], projects: [] })), a.suggest(id).catch(() => null)]);
        o.pane((p) => (p.editing?.todo.id === id ? { ...p, editing: { ...p.editing, options: opts, suggest: topSuggestions(sug) } } : p));
      } catch (e) {
        fail(e);
      }
    },
    async save(t, d) {
      const patch = patchOf(t, d, o.date());
      if (!Object.keys(patch).length) return self.close();
      try {
        const r = await a.update(t.id, patch);
        o.view((v) => withUpdated(v, r.todo));
        o.pane((p) => ({ ...p, upcoming: withUpcoming(p.upcoming, r.todo, o.date()), editing: null }));
        o.reload();
      } catch (e) {
        fail(e);
      }
    },
    close() {
      o.pane((p) => ({ ...p, editing: null }));
    },
    async link(todoId, s) {
      try {
        const r = await a.link(todoId, s.kind === "goal" ? { goalId: s.id } : { projectId: s.id });
        o.view((v) => withUpdated(v, r.todo));
        o.pane((p) => {
          const left = withoutSuggestion(p.suggests[todoId], s);
          const { [todoId]: _old, ...rest } = p.suggests;
          return {
            ...p,
            upcoming: withUpcoming(p.upcoming, r.todo, o.date()),
            suggests: left.length ? { ...rest, [todoId]: left } : rest,
            editing: p.editing?.todo.id === todoId ? { ...p.editing, todo: r.todo, suggest: withoutSuggestion(p.editing.suggest, s) } : p.editing,
          };
        });
        o.reload();
        return true;
      } catch (e) {
        fail(e);
        return false;
      }
    },
    dismiss(todoId) {
      o.pane((p) => {
        const { [todoId]: _gone, ...suggests } = p.suggests;
        return { ...p, suggests, editing: p.editing?.todo.id === todoId ? { ...p.editing, suggest: [] } : p.editing };
      });
    },
    async loadCandidates() {
      try {
        const r = await c.pending();
        o.pane((p) => ({ ...p, cands: r.candidates }));
        o.view((v) => (v.ladder ? { ...v, ladder: { ...v.ladder, candidates: r.pending } } : v));
      } catch (e) {
        fail(e);
      }
    },
    async loadDone() {
      try {
        const r = await a.finished();
        o.pane((p) => ({ ...p, done: r.todos }));
      } catch (e) {
        fail(e);
      }
    },
    async loadUpcoming() {
      try {
        const r = await a.open();
        const today = o.date();
        o.pane((p) => ({ ...p, upcoming: upcomingOf(r.todos, today) }));
      } catch (e) {
        fail(e);
      }
    },
    cand: candidateActions(c, {
      onDecided: (cand, todo) => {
        o.pane((p) => ({ ...p, cands: (p.cands ?? []).filter((x) => x.id !== cand.id) }));
        o.view((v) => withoutCandidates(v, [cand.id], Math.max(0, (v.ladder?.candidates ?? 1) - 1)));
        if (todo) o.reload();
      },
      onError: fail,
      busy: (id) => o.pane((p) => ({ ...p, candBusy: id })),
    }),
  };
  return self;
}

export const defaultTodoApis = { todos: todosApi, candidates: candidatesApi };

// ── 그리기 ─────────────────────────────

function SuggestLine({ todoId, items, act, onLinked }: { todoId: number; items: TodoSuggestion[]; act: TodoActions; onLinked?: (s: TodoSuggestion) => void }) {
  if (!items.length) return null;
  return (
    <div className="todo-suggest" data-suggest-for={todoId}>
      <Icon name="sparkle" size={14} className="todo-suggest__mark" />
      <span className="todo-suggest__lead">OTTO 권함</span>
      {items.map((s) => (
        <span key={`${s.kind}:${s.id}`} className="todo-suggest__item">
          <span>{suggestionText(s)}</span>
          <Button size="sm" variant="ghost" icon="link" data-link={`${s.kind}:${s.id}`} onClick={() => void act.link(todoId, s).then((ok) => ok && onLinked?.(s))}>
            묶기
          </Button>
        </span>
      ))}
      <Button size="sm" variant="ghost" data-dismiss={todoId} onClick={() => act.dismiss(todoId)}>
        아니요
      </Button>
    </div>
  );
}

function AddLine({ act, busy }: { act: TodoActions; busy: boolean }) {
  const [text, setText] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void act.add(text).then((ok) => ok && setText(""));
  };
  return (
    <form className="todo-add" data-block="todo-add" onSubmit={submit}>
      <Icon name="plus" size={16} className="todo-add__mark" />
      <input className="todo-add__input" name="title" value={text} placeholder="할 일 넣기" aria-label="할 일 넣기" maxLength={300} autoComplete="off" onChange={(e) => setText(e.target.value)} />
      {text.trim() && (
        <Button size="sm" variant="secondary" type="submit" busy={busy} disabled={busy}>
          넣기
        </Button>
      )}
    </form>
  );
}

/** 사다리의 「오늘 할 일」 칸: 목록 · 넣기 · 후보 N(펼침) · 지난 할 일(펼침) · 편집 시트 */
export function TodoBlock({ v, date, open, pane, act, toggle }: { v: TodayLadder; date: string; open: OpenKeys; pane: TodoPane; act: TodoActions; toggle: (k: string) => void }) {
  const cand = candidateLine(v.candidates);
  const candOpen = open.has(CAND_KEY);
  const doneOpen = open.has(DONE_KEY);
  const upOpen = open.has(UPCOMING_KEY);
  return (
    <div className="today-todos" data-block="todos">
      <h2 className="today-sub">오늘 할 일</h2>
      {v.todos.length ? (
        <ul className="today-todos__list">
          {v.todos.map((t) => (
            <li key={t.id} className={`today-todo${t.overdue ? " today-todo--overdue" : ""}`} data-todo={t.id}>
              <div className="today-todo__row">
                <button type="button" className="todo-check" aria-label={`${t.title} 끝냄`} title="끝냄" disabled={pane.busy === t.id} data-done={t.id} onClick={() => void act.check(t.id)}>
                  <span className="todo-check__box" aria-hidden="true" />
                </button>
                <button type="button" className="today-todo__open" data-edit={t.id} onClick={() => void act.edit(t.id)}>
                  <span className="today-todo__title">{t.title}</span>
                  {t.dueTime && <small className="today-small">{t.dueTime}</small>}
                  {t.projectName && <small className="today-small today-todo__proj">{t.projectName}</small>}
                </button>
              </div>
              <SuggestLine todoId={t.id} items={pane.suggests[t.id] ?? []} act={act} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="today-muted">오늘 할 일이 없어요</p>
      )}
      {/* 후보 N: 오늘 할 일 바로 아래 한 줄, 0 이면 줄 없음(docs/frame.md). 누르면 후보함 펼침 */}
      {cand && (
        <button type="button" className="today-line today-cand" data-block="candidates" aria-expanded={candOpen} data-toggle={CAND_KEY} onClick={() => toggle(CAND_KEY)}>
          <span>{cand}</span>
          <Icon name={candOpen ? "chevronUp" : "chevronDown"} size={16} className="today-line__go" />
        </button>
      )}
      {cand && candOpen && (
        <div className="todo-cands" data-block="candidate-pane">
          <CandidateBox items={pane.cands} act={act.cand} busy={pane.candBusy} />
        </div>
      )}
      <AddLine act={act} busy={pane.busy === "add"} />
      {/* 다가오는 할 일: 마감이 내일 이후인 열린 것(G4-1). 개수 배지 없음 — 누르면 view=open 을 받아 보인다 */}
      <button type="button" className="today-line todo-done-line" data-block="upcoming" aria-expanded={upOpen} data-toggle={UPCOMING_KEY} onClick={() => toggle(UPCOMING_KEY)}>
        <span>다가오는 할 일</span>
        <Icon name={upOpen ? "chevronUp" : "chevronDown"} size={16} className="today-line__go" />
      </button>
      {upOpen && <UpcomingList items={pane.upcoming} busy={pane.busy} act={act} />}
      <button type="button" className="today-line todo-done-line" data-block="done" aria-expanded={doneOpen} data-toggle={DONE_KEY} onClick={() => toggle(DONE_KEY)}>
        <span>지난 할 일</span>
        <Icon name={doneOpen ? "chevronUp" : "chevronDown"} size={16} className="today-line__go" />
      </button>
      {doneOpen && <DoneList items={pane.done} act={act} />}
      {pane.editing && <TodoEditSheet key={pane.editing.todo.id} editing={pane.editing} date={date} act={act} />}
    </div>
  );
}

function UpcomingList({ items, busy, act }: { items: Todo[] | null; busy: TodoPane["busy"]; act: TodoActions }) {
  if (!items) return <p className="today-muted todo-done__pad">다가오는 할 일을 불러오는 중…</p>;
  if (!items.length) return <p className="today-muted todo-done__pad">다가오는 할 일이 없어요</p>;
  return (
    <ul className="today-todos__list todo-upcoming" data-block="upcoming-list">
      {items.map((t) => (
        <li key={t.id} className="today-todo" data-upcoming-todo={t.id}>
          <div className="today-todo__row">
            <button type="button" className="todo-check" aria-label={`${t.title} 끝냄`} title="끝냄" disabled={busy === t.id} data-done={t.id} onClick={() => void act.check(t.id)}>
              <span className="todo-check__box" aria-hidden="true" />
            </button>
            <button type="button" className="today-todo__open" data-edit={t.id} onClick={() => void act.edit(t.id)}>
              <span className="today-todo__title">{t.title}</span>
              <small className="today-small">{upcomingMeta(t)}</small>
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}

function DoneList({ items, act }: { items: Todo[] | null; act: TodoActions }) {
  if (!items) return <p className="today-muted todo-done__pad">지난 할 일을 불러오는 중…</p>;
  if (!items.length) return <p className="today-muted todo-done__pad">끝낸 할 일이 없어요</p>;
  return (
    <ul className="todo-done" data-block="done-list">
      {items.map((t) => {
        const meta = doneMeta(t);
        return (
          <li key={t.id} className="todo-done__row" data-done-todo={t.id}>
            <Icon name="checkCircle" size={16} className="todo-done__mark" />
            <span className="todo-done__title">{t.title}</span>
            {meta && <small className="today-small">{meta}</small>}
            <Button size="sm" variant="ghost" icon="undo" title="되살리기" data-reopen={t.id} onClick={() => void act.reopen(t.id)} />
          </li>
        );
      })}
    </ul>
  );
}

// ── 편집 시트 ─────────────────────────────

const LEVEL_KO = { year: "올해", month: "이번 달", week: "이번 주" } as const;

export function TodoEditSheet({ editing, date, act }: { editing: TodoEditing; date: string; act: TodoActions }) {
  const { todo, options } = editing;
  const [d, setD] = useState<TodoDraft>(() => draftOf(todo, date));
  const set = <K extends keyof TodoDraft>(k: K, val: TodoDraft[K]) => setD((x) => ({ ...x, [k]: val }));
  // 고르기 목록에 없는 지금 값(지난 기간 목표·보관한 프로젝트)도 보이게
  const goals = options?.goals ?? [];
  const projects = options?.projects ?? [];
  const goalMissing = d.goalId && !goals.some((g) => g.id === d.goalId);
  const projMissing = d.projectId && !projects.some((p) => p.id === d.projectId);
  const save = (e?: FormEvent) => {
    e?.preventDefault();
    void act.save(todo, d);
  };
  return (
    <Sheet
      open
      onClose={act.close}
      title="할 일 고치기"
      footer={
        <>
          <Button variant="ghost" onClick={act.close}>
            그만두기
          </Button>
          <Button variant="primary" icon="check" data-save={todo.id} disabled={!d.title.trim()} onClick={() => save()}>
            저장
          </Button>
        </>
      }
    >
      <form className="todo-form" data-form="todo-edit" onSubmit={save}>
        <label className="todo-field">
          <span className="todo-field__label">제목</span>
          <input name="title" value={d.title} maxLength={300} onChange={(e) => set("title", e.target.value)} />
        </label>
        <label className="todo-field">
          <span className="todo-field__label">메모</span>
          <textarea name="notes" rows={3} value={d.notes} onChange={(e) => set("notes", e.target.value)} />
        </label>
        <div className="todo-form__pair">
          <label className="todo-field">
            <span className="todo-field__label">날짜</span>
            <input type="date" name="dueDate" value={d.dueDate} onChange={(e) => set("dueDate", e.target.value)} />
          </label>
          <label className="todo-field">
            <span className="todo-field__label">시각</span>
            <input type="time" name="dueTime" value={d.dueTime} disabled={!d.dueDate} onChange={(e) => set("dueTime", e.target.value)} />
          </label>
        </div>
        <div className="todo-field" data-field="repeat">
          <span className="todo-field__label">반복</span>
          <select name="repeat" value={d.repeat.kind} onChange={(e) => set("repeat", { ...d.repeat, kind: e.target.value as RepeatKind })}>
            {REPEAT_KINDS.map((k) => (
              <option key={k.kind} value={k.kind}>
                {k.label}
              </option>
            ))}
          </select>
          {d.repeat.kind === "weekly" && (
            <div className="todo-days" role="group" aria-label="요일">
              {WEEKDAY_ORDER.map((w) => (
                <button key={w} type="button" className={`todo-day${d.repeat.days.includes(w) ? " is-on" : ""}`} aria-pressed={d.repeat.days.includes(w)} data-day={w} onClick={() => set("repeat", toggleDay(d.repeat, w))}>
                  {WEEKDAY_KO[w]}
                </button>
              ))}
            </div>
          )}
          {d.repeat.kind === "monthly" && (
            <label className="todo-inline">
              <input type="number" name="monthDay" min={1} max={31} value={d.repeat.monthDay} onChange={(e) => set("repeat", { ...d.repeat, monthDay: Number(e.target.value) || 1 })} />
              <span>일</span>
            </label>
          )}
          {d.repeat.kind !== "none" && <small className="today-small" data-repeat-text>{repeatText(d.repeat)}</small>}
        </div>
        <div className="todo-form__pair">
          <label className="todo-field">
            <span className="todo-field__label">알림 날짜</span>
            <input type="date" name="remindDate" value={d.remindDate} onChange={(e) => set("remindDate", e.target.value)} />
          </label>
          <label className="todo-field">
            <span className="todo-field__label">알림 시각</span>
            <input type="time" name="remindTime" value={d.remindTime} onChange={(e) => set("remindTime", e.target.value)} />
          </label>
        </div>
        <label className="todo-field">
          <span className="todo-field__label">목표</span>
          <select name="goalId" value={d.goalId} onChange={(e) => set("goalId", e.target.value)}>
            <option value="">묶지 않음</option>
            {goalMissing && <option value={d.goalId}>지금 묶인 목표</option>}
            {goals.map((g) => (
              <option key={g.id} value={g.id}>
                {LEVEL_KO[g.level] ?? g.level} · {g.text}
              </option>
            ))}
          </select>
        </label>
        <label className="todo-field">
          <span className="todo-field__label">프로젝트</span>
          <select name="projectId" value={d.projectId} onChange={(e) => set("projectId", e.target.value)}>
            <option value="">묶지 않음</option>
            {projMissing && <option value={d.projectId}>{todo.projectId === d.projectId && todo.projectName ? todo.projectName : "지금 묶인 프로젝트"}</option>}
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        {/* 시트 안 「묶기」는 바로 link 하고 초안에도 넣는다(저장이 묶은 것을 되돌리지 않게) */}
        <SuggestLine todoId={todo.id} items={editing.suggest} act={act} onLinked={(s) => set(s.kind === "goal" ? "goalId" : "projectId", s.id)} />
        {/* 엔터로 저장 */}
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}
