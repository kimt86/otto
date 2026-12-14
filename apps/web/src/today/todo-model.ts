// 오늘 탭 할 일 줄 동작의 계산(U35b, 순수 함수). 화면은 today.tsx, 자료는 todos-api.ts.
// - 편집 시트 초안(Draft) ↔ 할 일, 바뀐 칸만 PATCH 몸으로(patchOf).
// - 반복 규칙: core todos/repeat.ts 와 같은 RRULE 부분집합(매일·평일·매주 요일·매월 날짜). 화면 고르기 ↔ RRULE 글자.
// - 알림 시각: 화면은 주인 시간대 날짜·시각 두 칸, core 에는 시간대 붙은 ISO(서울이면 2026-12-08T09:00:00+09:00).
// - 완료 뒤 오늘 목록·지난 할 일 고치기(withDone·withReopened·withCreated).
import { wallClock, zonedIso } from "@otto/shared/tz";
import { t as tr } from "../i18n.ts";
import { monthDay } from "./dates.ts";
import type { TodayTodo, TodayView } from "./today-api.ts";
import type { Todo, TodoPatch, TodoSuggestion } from "./todos-api.ts";

export type Weekday = "MO" | "TU" | "WE" | "TH" | "FR" | "SA" | "SU";
/** 화면 차례(월~일) */
export const WEEKDAY_ORDER: Weekday[] = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
export const WEEKDAY_KO: Record<Weekday, string> = {
  get MO() {
    return tr("today.wdMon");
  },
  get TU() {
    return tr("today.wdTue");
  },
  get WE() {
    return tr("today.wdWed");
  },
  get TH() {
    return tr("today.wdThu");
  },
  get FR() {
    return tr("today.wdFri");
  },
  get SA() {
    return tr("today.wdSat");
  },
  get SU() {
    return tr("today.wdSun");
  },
};
const WEEKDAYS_ONLY: Weekday[] = ["MO", "TU", "WE", "TH", "FR"];

export type RepeatKind = "none" | "daily" | "weekdays" | "weekly" | "monthly";
export interface RepeatForm {
  kind: RepeatKind;
  /** weekly 일 때 고른 요일 */
  days: Weekday[];
  /** monthly 일 때 날짜(1~31) */
  monthDay: number;
}

export const REPEAT_KINDS: { kind: RepeatKind; label: string }[] = [
  { kind: "none", get label() { return tr("today.repNone"); } },
  { kind: "daily", get label() { return tr("today.repDaily"); } },
  { kind: "weekdays", get label() { return tr("today.repWeekdays"); } },
  { kind: "weekly", get label() { return tr("today.repWeekly"); } },
  { kind: "monthly", get label() { return tr("today.repMonthly"); } },
];

/** RRULE 글자 → 화면 고르기. 모르는 꼴이면 반복 없음(core 가 정규화해 두므로 거의 없다) */
export function repeatForm(rule: string | null, fallbackDay = 1): RepeatForm {
  const none: RepeatForm = { kind: "none", days: [], monthDay: fallbackDay };
  if (!rule) return none;
  const parts = new Map(
    rule
      .replace(/^RRULE:/i, "")
      .split(";")
      .map((p) => p.split("=") as [string, string?])
      .filter(([k, v]) => k && v !== undefined)
      .map(([k, v]) => [k.trim().toUpperCase(), (v ?? "").trim().toUpperCase()]),
  );
  const freq = parts.get("FREQ");
  if (rule.trim().toLowerCase() === "daily" || freq === "DAILY") return { ...none, kind: "daily" };
  if (rule.trim().toLowerCase() === "weekdays") return { ...none, kind: "weekdays", days: [...WEEKDAYS_ONLY] };
  if (freq === "WEEKLY") {
    const set = new Set((parts.get("BYDAY") ?? "").split(",").map((d) => d.trim()));
    const days = WEEKDAY_ORDER.filter((d) => set.has(d));
    if (!days.length) return none;
    if (days.length === 5 && WEEKDAYS_ONLY.every((d) => set.has(d))) return { ...none, kind: "weekdays", days };
    return { ...none, kind: "weekly", days };
  }
  if (freq === "MONTHLY") {
    const d = Number(parts.get("BYMONTHDAY"));
    if (Number.isInteger(d) && d >= 1 && d <= 31) return { ...none, kind: "monthly", monthDay: d };
  }
  return none;
}

/** 화면 고르기 → RRULE 글자(core 정규화와 같은 꼴). 매주인데 요일이 없으면 null(반복 없음) */
export function repeatRule(f: RepeatForm): string | null {
  switch (f.kind) {
    case "none":
      return null;
    case "daily":
      return "FREQ=DAILY";
    case "weekdays":
      return "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR";
    case "weekly": {
      const days = WEEKDAY_ORDER.filter((d) => f.days.includes(d));
      return days.length ? `FREQ=WEEKLY;BYDAY=${days.join(",")}` : null;
    }
    case "monthly":
      return `FREQ=MONTHLY;BYMONTHDAY=${Math.min(31, Math.max(1, Math.round(f.monthDay) || 1))}`;
  }
}

/** 사람이 읽는 말: "매주 월·수" */
export function repeatText(f: RepeatForm): string {
  switch (f.kind) {
    case "none":
      return tr("today.repNone");
    case "daily":
      return tr("today.repDaily");
    case "weekdays":
      return tr("today.repWeekdays");
    case "weekly":
      return f.days.length ? tr("today.repWeeklyOn", { days: WEEKDAY_ORDER.filter((d) => f.days.includes(d)).map((d) => WEEKDAY_KO[d]).join("·") }) : tr("today.repNone");
    case "monthly":
      return tr("today.repMonthlyOn", { d: f.monthDay });
  }
}

/** 매주 요일 하나 켜고 끄기 */
export function toggleDay(f: RepeatForm, d: Weekday): RepeatForm {
  const days = f.days.includes(d) ? f.days.filter((x) => x !== d) : [...f.days, d];
  return { ...f, kind: "weekly", days: WEEKDAY_ORDER.filter((x) => days.includes(x)) };
}

// ── 알림 시각 ─────────────────────────────


/** ISO → 주인 시간대 날짜·시각 두 칸 */
export function remindParts(iso: string | null): { date: string; time: string } {
  if (!iso) return { date: "", time: "" };
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return { date: "", time: "" };
  const s = wallClock(t).toISOString();
  return { date: s.slice(0, 10), time: s.slice(11, 16) };
}

/** 두 칸 → core 에 보낼 ISO(주인 시간대 오프셋, 서울 +09:00). 시각이 없으면 알림 없음(null), 날짜가 없으면 fallback(마감일 → 오늘) */
export function remindIso(date: string, time: string, fallbackDate: string): string | null {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const d = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : fallbackDate;
  return zonedIso(d, time);
}

// ── 편집 시트 초안 ─────────────────────────────

export interface TodoDraft {
  title: string;
  notes: string;
  /** "" = 날짜 없음 */
  dueDate: string;
  dueTime: string;
  repeat: RepeatForm;
  remindDate: string;
  remindTime: string;
  /** "" = 묶지 않음 */
  goalId: string;
  projectId: string;
}

export function draftOf(t: Todo, today: string): TodoDraft {
  const r = remindParts(t.remindAt);
  const day = Number((t.dueDate ?? today).slice(8, 10)) || 1;
  return {
    title: t.title,
    notes: t.notes,
    dueDate: t.dueDate ?? "",
    dueTime: t.dueTime ?? "",
    repeat: repeatForm(t.repeat, day),
    remindDate: r.date,
    remindTime: r.time,
    goalId: t.goalId ?? "",
    projectId: t.projectId ?? "",
  };
}

const orNull = (s: string) => (s.trim() ? s.trim() : null);
const sameInstant = (a: string | null, b: string | null) => (a === null || b === null ? a === b : Date.parse(a) === Date.parse(b));

/**
 * 초안 → PATCH 몸(바뀐 칸만). 반복 규칙은 RRULE 로(core 칸 repeat → 표 repeat_rule), 알림 시각은 주인 시간대 오프셋 ISO(core 칸 remindAt → 표 remind_at).
 * 날짜 없이 시각만 있으면 시각은 비운다(core 는 받지만 오늘 목록 차례가 흐려진다 — 화면에서 막음).
 */
export function patchOf(t: Todo, d: TodoDraft, today: string): TodoPatch {
  const p: TodoPatch = {};
  const title = d.title.trim();
  if (title && title !== t.title) p.title = title;
  if (d.notes !== t.notes) p.notes = d.notes;
  const dueDate = orNull(d.dueDate);
  if (dueDate !== t.dueDate) p.dueDate = dueDate;
  const dueTime = dueDate ? orNull(d.dueTime) : null;
  if (dueTime !== t.dueTime) p.dueTime = dueTime;
  const rule = repeatRule(d.repeat);
  if (rule !== t.repeat) p.repeat = rule;
  const remind = remindIso(d.remindDate, d.remindTime, dueDate ?? today);
  if (!sameInstant(remind, t.remindAt)) p.remindAt = remind;
  const goal = orNull(d.goalId);
  if (goal !== t.goalId) p.goalId = goal;
  const proj = orNull(d.projectId);
  if (proj !== t.projectId) p.projectId = proj;
  return p;
}

// ── 오늘 목록 고치기(누른 뒤 바로 보이게) ─────────────────────────────

export function todayTodoOf(t: Todo, today: string): TodayTodo {
  return {
    id: t.id,
    title: t.title,
    overdue: !!t.dueDate && t.dueDate < today,
    dueDate: t.dueDate,
    dueTime: t.dueTime,
    goalId: t.goalId,
    projectId: t.projectId,
    projectName: t.projectName,
  };
}

/** 오늘 목록에 들어가나(core listToday 와 같은 규칙: 열린 것 중 날짜 없음 + 오늘·지난 마감) */
export const belongsToday = (t: Pick<Todo, "status" | "dueDate">, today: string) => t.status === "open" && (!t.dueDate || t.dueDate <= today);

function withTodos(v: TodayView, f: (ts: TodayTodo[]) => TodayTodo[]): TodayView {
  return v.ladder ? { ...v, ladder: { ...v.ladder, todos: f(v.ladder.todos) } } : v;
}

/** 넣은 뒤: 오늘 목록 끝에(오늘 것일 때만) */
export function withCreated(v: TodayView, t: Todo): TodayView {
  if (!belongsToday(t, v.date)) return v;
  return withTodos(v, (ts) => (ts.some((x) => x.id === t.id) ? ts : [...ts, todayTodoOf(t, v.date)]));
}

/** 완료 뒤: 오늘 목록에서 빼고, 반복이 만든 다음 것이 오늘 것이면 넣는다 */
export function withDone(v: TodayView, id: number, next: Todo | null): TodayView {
  return withTodos(v, (ts) => {
    const rest = ts.filter((x) => x.id !== id);
    return next && belongsToday(next, v.date) && !rest.some((x) => x.id === next.id) ? [...rest, todayTodoOf(next, v.date)] : rest;
  });
}

/** 고친 뒤: 오늘 목록 줄을 바꾸거나(날짜를 미래로 옮기면) 뺀다 */
export function withUpdated(v: TodayView, t: Todo): TodayView {
  return withTodos(v, (ts) => {
    if (!belongsToday(t, v.date)) return ts.filter((x) => x.id !== t.id);
    return ts.some((x) => x.id === t.id) ? ts.map((x) => (x.id === t.id ? todayTodoOf(t, v.date) : x)) : [...ts, todayTodoOf(t, v.date)];
  });
}

/** 다가오는 할 일에 드나(열린 것 중 마감이 오늘 다음) */
export const belongsUpcoming = (t: Pick<Todo, "status" | "dueDate">, today: string) => t.status === "open" && !!t.dueDate && t.dueDate > today;

/** 다가오는 할 일 차례: 날짜 오름차순 → 시각(없으면 먼저) → 번호 */
export const upcomingOrder = (a: Todo, b: Todo): number =>
  (a.dueDate ?? "").localeCompare(b.dueDate ?? "") || (a.dueTime ?? "").localeCompare(b.dueTime ?? "") || a.id - b.id;

/** 열린 할 일 목록(view=open)에서 다가오는 것만 차례대로 */
export const upcomingOf = (todos: Todo[], today: string): Todo[] => todos.filter((t) => belongsUpcoming(t, today)).sort(upcomingOrder);

/** 고친·넣은·끝낸 뒤 다가오는 목록 맞추기: 안 받았으면(null) 그대로, 드는 것이면 바꿔 넣고 아니면 뺀다 */
export function withUpcoming(list: Todo[] | null, t: Todo, today: string): Todo[] | null {
  if (!list) return list;
  const rest = list.filter((x) => x.id !== t.id);
  return belongsUpcoming(t, today) ? [...rest, t].sort(upcomingOrder) : rest;
}

/** 다가오는 줄 메타: "12월 12일 14:00, 가짜앱" */
export function upcomingMeta(t: Pick<Todo, "dueDate" | "dueTime" | "projectName">): string {
  const parts: string[] = [];
  if (t.dueDate) parts.push(`${monthDay(Number(t.dueDate.slice(5, 7)), Number(t.dueDate.slice(8, 10)))}${t.dueTime ? ` ${t.dueTime}` : ""}`);
  if (t.projectName) parts.push(t.projectName);
  return parts.join(", ");
}

/** 지난 할 일 목록: 맨 앞에 넣기(같은 번호는 하나) */
export const prependDone = (done: Todo[] | null, t: Todo): Todo[] => [t, ...(done ?? []).filter((x) => x.id !== t.id)];

/** 지난 할 일 한 줄 메타: "12월 8일 끝냄, 가짜앱" */
export function doneMeta(t: Pick<Todo, "doneAt" | "projectName">): string {
  const parts: string[] = [];
  const at = t.doneAt ? remindParts(t.doneAt).date : "";
  if (at) parts.push(tr("today.doneOn", { date: monthDay(Number(at.slice(5, 7)), Number(at.slice(8, 10))) }));
  if (t.projectName) parts.push(t.projectName);
  return parts.join(", ");
}

// ── 권함 줄 ─────────────────────────────

/** 권함 줄 글: 목표 「운동 4번」 · 프로젝트 「가짜앱」 */
export const suggestionText = (s: Pick<TodoSuggestion, "kind" | "text">) => (s.kind === "goal" ? tr("today.sugGoal", { text: s.text }) : tr("today.sugProject", { text: s.text }));

/** 권함 줄에 보일 것: 목표 하나·프로젝트 하나씩(점수 높은 것) — 줄이 길어지지 않게 */
export function topSuggestions(r: { goals: TodoSuggestion[]; projects: TodoSuggestion[] } | null | undefined): TodoSuggestion[] {
  if (!r) return [];
  const best = (xs: TodoSuggestion[]) => [...xs].sort((a, b) => b.score - a.score)[0];
  return [best(r.goals), best(r.projects)].filter((x): x is TodoSuggestion => !!x);
}

/** 넣는 한 줄 글 다듬기(빈 글이면 null — core 제목 상한 300자) */
export function lineTitle(s: string): string | null {
  const t = s.replace(/\s+/g, " ").trim();
  return t ? t.slice(0, 300) : null;
}
