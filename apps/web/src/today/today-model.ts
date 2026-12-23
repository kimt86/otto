// 오늘 「오늘호」(#/today — docs/design.md §5.1)의 계산(순수 함수). 화면은 today.tsx·day-line.tsx·ladder-line.tsx·workshop-news.tsx.
// 화면 차례: 제호 → 리드 → 사다리 줄 → 하루 줄(일정 + 할 일 한 시간축) → 후보 → 작업실 소식(design.md §9).
import { localDay, localHm, wallClock } from "@otto/shared/tz";
import { t } from "../i18n.ts";
import { sessionHash } from "../nav.ts";
import { monthParam, weekdayLong } from "./dates.ts";
import { projectHash } from "../projects/room-model.ts";
import type { BoardOthers, BoardProject, BriefingKind, LadderGoal, LadderLevel, TodayEvent, TodayStrip, TodayTodo, TodayView } from "./today-api.ts";

/** 화면 덩어리 차례(위에서부터) */
export const TODAY_PARTS = ["masthead", "lead", "ladder", "day", "candidates", "workshop"] as const;
export type TodayPartKey = (typeof TODAY_PARTS)[number];

/** 머리 날짜: "12월 8일 화요일" */
export function todayTitle(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  return t("today.dateLong", { m: monthParam(d.getUTCMonth() + 1), d: d.getUTCDate(), wd: weekdayLong(d.getUTCDay()) });
}

// ── 주소 ─────────────────────────────

/** 돌아보기 화면(U36b — 계획 탭 안). 주소 꼴은 U32 저녁 정리 review.draft 와 같은 #/plan/review/<level>/<기간 시작일>, 시작일을 모르면 지금 기간 */
export const reviewHash = (level: "week" | "month", start?: string | null) => `#/plan/review/${level}${start ? `/${start}` : ""}`;
/** 기록 앱 화면 */
export const recordsAppHash = (app: string) => `#/records/${encodeURIComponent(app)}`;
/** 세션 화면 */
export const boardSessionHash = (s: { host: string; sessionId: string }) => sessionHash(s.host, s.sessionId);
export { projectHash };
/** 「그 밖」 줄이 여는 곳: 확인 카드가 있으면 세션 목록, 아니면 맡긴 일 */
export const othersHash = (o: BoardOthers) => (o.approvals.count ? "#/workshop/sessions" : "#/errands");

/** 후보 줄 글 — 0 이면 줄 없음(null) */
export const candidateLine = (n: number) => (n > 0 ? t("today.candidateLine", { count: n }) : null);

// ── 띠 ─────────────────────────────

/** 띠가 여는 돌아보기(일요일 week · 말일 month) */
export function reviewLinks(
  s: Pick<TodayStrip, "review">,
  levels: Pick<LadderLevel, "level" | "period">[] = [],
): { level: "week" | "month"; label: string; href: string }[] {
  if (!s.review) return [];
  const start = (l: "week" | "month") => levels.find((x) => x.level === l)?.period.start ?? null;
  const out: { level: "week" | "month"; label: string; href: string }[] = [];
  if (s.review.week) out.push({ level: "week", label: t("today.reviewWeek"), href: reviewHash("week", start("week")) });
  if (s.review.month) out.push({ level: "month", label: t("today.reviewMonth"), href: reviewHash("month", start("month")) });
  return out;
}

/** 띠 글을 문단으로(빈 줄로 나눔, 「## 제안」 칸은 단추가 따로 있으니 뺌) */
export function stripParagraphs(body: string): string[] {
  // i18n-ignore — core 띠 글의 「## 제안」 칸 머리(언어와 상관없이 core 가 쓰는 표지)
  const cut = body.split(/\n##\s*제안[\s\S]*$/)[0] ?? body;
  return cut
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

// ── 보고판 ─────────────────────────────

/** 보고판 차례: core 가 준 차례 그대로(최근 활동 — O-30 「내 차례」 차례 없음) */
export function boardOrder(ps: BoardProject[]): BoardProject[] {
  return [...ps];
}

/** 세션 줄 차례: core 가 준 차례 그대로(최근 활동) */
export const sessionOrder = (p: BoardProject) => [...p.sessions];

/** 프로젝트 줄 메타(쉼표): "회의록 2, 맡긴 일 1" */
export function projectMeta(p: BoardProject): string {
  const parts: string[] = [];
  if (p.notes) parts.push(p.notes.live ? t("today.notesLive", { count: p.notes.count }) : t("today.notes", { count: p.notes.count }));
  if (p.asideRunning) parts.push(t("today.errandsCount", { count: p.asideRunning }));
  return parts.join(", ");
}

const STATE_KO: Record<string, string> = {
  get working() {
    return t("today.stWorking");
  },
  get waiting_input() {
    return t("today.stIdle");
  },
  get needs_attention() {
    return t("today.stNeedsApproval");
  },
  get done() {
    return t("today.stDone");
  },
  get error() {
    return t("today.stError");
  },
  get ended() {
    return t("today.stEnded");
  },
  unknown: "",
};
export const stateText = (s: string) => STATE_KO[s] ?? s;

/** 「그 밖」 한 줄: "맡긴 일 2, 하는 중 1, 확인 카드 1" */
export function othersText(o: BoardOthers): string {
  const parts: string[] = [];
  if (o.aside.total) parts.push(t("today.errandsCount", { count: o.aside.total }));
  if (o.aside.running) parts.push(t("today.runningCount", { count: o.aside.running }));
  if (o.aside.failed) parts.push(t("today.failedCount", { count: o.aside.failed }));
  if (o.approvals.count) parts.push(t("today.approvalCards", { count: o.approvals.count }));
  return parts.join(", ");
}

// ── 일정 ─────────────────────────────

const hm = (iso: string) => localHm(Date.parse(iso));

/** 일정 시각 글: 종일 · "14:00~15:00" · 끝 없으면 "14:00" */
export function eventTime(e: Pick<TodayEvent, "allDay" | "start" | "end">): string {
  if (e.allDay) return t("today.allDay");
  return e.end ? `${hm(e.start)}~${hm(e.end)}` : hm(e.start);
}

// ── 받은 값 고치기(누른 뒤 바로 보이게) ─────────────────────────────

/** 제안을 누른 뒤: 띠 제안 목록을 core 답으로 바꿈 */
export function withSuggestions(v: TodayView, suggestions: TodayStrip["suggestions"]): TodayView {
  return v.strip ? { ...v, strip: { ...v.strip, suggestions } } : v;
}

/** 후보 일괄 뒤: 처리한 후보를 띠에서 빼고 남은 수를 사다리·띠에 */
export function withoutCandidates(v: TodayView, ids: number[], pending: number): TodayView {
  const gone = new Set(ids);
  return {
    ...v,
    strip: v.strip ? { ...v.strip, candidates: { count: pending, items: v.strip.candidates.items.filter((c) => !gone.has(c.id)) } } : v.strip,
    ladder: v.ladder ? { ...v.ladder, candidates: pending } : v.ladder,
  };
}

/**
 * 띠 바꾸기 단추(F2-5)가 고를 띠. 목표는 지금 보이는 종류의 반대이고, 그것이 저절로 고른 띠(auto)면 null(고른 것 지움).
 * null 이어야 주기 받기가 다시 저절로 고르는 기준(정리 시각)을 따른다 — 「morning」을 남기면 21:30 을 넘겨도 저녁으로 안 바뀐다.
 */
export function stripSwapTarget(s: Pick<TodayStrip, "kind" | "auto">): BriefingKind | null {
  const target: BriefingKind = s.kind === "morning" ? "evening" : "morning";
  return target === s.auto ? null : target;
}

// ── 제호 ─────────────────────────────

export interface Masthead {
  year: number;
  month: number;
  day: number;
  weekday: string;
  /** 그해 몇 번째 날(1월 1일 = 1) */
  dayOfYear: number;
  daysInYear: number;
  /** 눈썹 글 「2026 · 수요일 · 343번째 날」 */
  eyebrow: string;
  /** 큰 숫자 「12.9」 */
  numeral: string;
  /** 화면 읽기 「12월 9일 수요일」 */
  label: string;
}

/** 날짜(YYYY-MM-DD) → 제호. 화면에서 계산한다(§5.1-1) */
export function mastheadOf(date: string): Masthead {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const ms = Date.UTC(y, m - 1, d);
  const dayOfYear = Math.round((ms - Date.UTC(y, 0, 1)) / 86_400_000) + 1;
  const daysInYear = Math.round((Date.UTC(y + 1, 0, 1) - Date.UTC(y, 0, 1)) / 86_400_000);
  const weekday = weekdayLong(new Date(ms).getUTCDay());
  return {
    year: y,
    month: m,
    day: d,
    weekday,
    dayOfYear,
    daysInYear,
    eyebrow: t("today.mastEyebrow", { y, wd: weekday, n: dayOfYear }),
    numeral: `${m}.${d}`,
    label: t("today.dateLong", { m: monthParam(m), d, wd: weekday }),
  };
}

/** 그해 달마다 첫날의 순번(0부터) — 365 눈금의 달 마디 */
export function monthStarts(year: number): number[] {
  const y0 = Date.UTC(year, 0, 1);
  return Array.from({ length: 12 }, (_, i) => Math.round((Date.UTC(year, i, 1) - y0) / 86_400_000));
}

/** 지금 한국 날짜(YYYY-MM-DD) */
export const kstDate = (ms: number = Date.now()) => localDay(ms);

// ── 시각 ─────────────────────────────

/** ISO(또는 ms) → 한국 시각 분(0~1439) */
export function kstMinute(at: string | number): number {
  const ms = typeof at === "number" ? at : Date.parse(at);
  const s = wallClock(ms).toISOString();
  return Number(s.slice(11, 13)) * 60 + Number(s.slice(14, 16));
}
/** 분 → 「10:42」 */
export const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
/** 「09:30」 → 분(아니면 null) */
export function minuteOf(hm: string | null | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(hm ?? "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
/** 남은 시간 글: 「38분 뒤」 「1시간 20분 뒤」 「5시간 뒤」 */
export function untilText(min: number): string {
  if (min < 60) return t("today.inMin", { min });
  const h = Math.floor(min / 60);
  const r = min % 60;
  return r && h < 3 ? t("today.inHourMin", { h, r }) : t("today.inHour", { h });
}

// ── 리드 ─────────────────────────────

/** 마크다운 꾸밈을 걷은 글 */
export function plainText(md: string): string {
  return md
    .replace(/^#+\s.*$/gm, "")
    .replace(/^\s*[-*]\s+/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** 리드 글: 띠 글에서 두세 문장(§5.1-2). 첫 문장은 ink, 나머지 ink-2 로 그린다 */
export function leadSentences(body: string, max = 3): string[] {
  // 첫 문단(목록이 아닌 글)만 — 목록 줄은 제안·하루 줄이 따로 보인다
  const paras = stripParagraphs(body).filter((p) => !/^\s*[-*]\s/.test(p));
  const text = plainText(paras[0] ?? "");
  const parts = text.match(/[^.?!。…]+[.?!。…]+["'」』)]*|[^.?!。…]+$/g) ?? [];
  return parts
    .map((p) => p.trim())
    .filter(Boolean)
    .slice(0, max);
}

/** 판 이름과 시각: 「아침 · 07:30」 / 「저녁판 · 21:30」 */
export function editionLabel(kind: BriefingKind, time: string | null): string {
  const name = kind === "morning" ? t("today.edMorning") : t("today.edEvening");
  return time ? `${name} · ${time}` : name;
}

// ── 사다리 줄 ─────────────────────────────

export interface LadderWord {
  level: LadderLevel["level"];
  /** 「올해」 「12월」 「이번 주」 */
  word: string;
  reached: number;
  count: number;
}

/** 사다리 한 줄의 낱말(목표가 없는 층은 뺀다 — 「목표 없음」 줄은 그리지 않는다) */
export function ladderWords(levels: LadderLevel[], date: string): LadderWord[] {
  const month = Number(date.slice(5, 7));
  return levels
    .filter((l) => l.count > 0)
    .map((l) => ({ level: l.level, word: l.level === "month" ? t("today.monthWord", { m: monthParam(month) }) : l.level === "year" ? t("today.thisYear") : t("today.thisWeek"), reached: l.reached, count: l.count }));
}

/** 계획이 하나도 없나(연·월·주 모두 목표 0) — 그러면 리드가 인터뷰를 권한다 */
export const planEmpty = (v: Pick<TodayView, "ladder">) => !!v.ladder && v.ladder.levels.every((l) => l.count === 0);

/** 목표 진척 글 → 숫자 쌍(「3/4」 「74.2/70km」). 셀 수 없으면(체크) null */
export function progressPair(p: string): { value: number; max: number; unit: string } | null {
  const m = /^\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*(\S*)\s*$/.exec(p);
  return m ? { value: Number(m[1]), max: Number(m[2]), unit: m[3] ?? "" } : null;
}

/** 목표 번호 → 그 목표와 층 */
export function goalOf(levels: LadderLevel[], goalId: string | null): { level: LadderLevel; goal: LadderGoal } | null {
  if (!goalId) return null;
  for (const level of levels) {
    const goal = level.goals.find((g) => g.id === goalId);
    if (goal) return { level, goal };
  }
  return null;
}

// ── 하루 줄 ─────────────────────────────

export type DayItem =
  | { kind: "event"; key: string; minute: number; event: TodayEvent; past: boolean; live: boolean }
  | { kind: "todo"; key: string; minute: number | null; todo: TodayTodo };

export interface DayPlan {
  /** 종일 일정(맨 위 「종일」) */
  allDay: TodayEvent[];
  /** 지금 선 위(시작이 지난 것·하는 중인 일정) */
  before: DayItem[];
  /** 지금 선 바로 아래 「언제든」 — 시각 없는 할 일(밀린 것 먼저) */
  anytime: DayItem[];
  /** 지금 선 아래(다가오는 것) */
  after: DayItem[];
  /** 다음 일정(지금 뒤 첫 일정)의 열쇠 */
  next: string | null;
}

/** 일정과 오늘 할 일을 한 시간축에 섞는다(§5.1-4). nowMin 은 한국 시각 분 */
export function dayPlan(events: TodayEvent[], todos: TodayTodo[], nowMin: number): DayPlan {
  const timed: (DayItem & { minute: number })[] = [];
  const allDay: TodayEvent[] = [];
  events.forEach((e, i) => {
    if (e.allDay) return void allDay.push(e);
    const minute = kstMinute(e.start);
    const end = e.end ? kstMinute(e.end) : minute;
    const live = e.now || (minute <= nowMin && end > nowMin);
    timed.push({ kind: "event", key: `e${i}:${e.start}`, minute, event: e, past: !live && (e.ended || minute < nowMin), live });
  });
  const anytime: DayItem[] = [];
  for (const t of todos) {
    const minute = t.overdue ? null : minuteOf(t.dueTime);
    if (minute === null) anytime.push({ kind: "todo", key: `t${t.id}`, minute: null, todo: t });
    else timed.push({ kind: "todo", key: `t${t.id}`, minute, todo: t });
  }
  // 같은 시각이면 일정 먼저
  timed.sort((a, b) => a.minute - b.minute || (a.kind === b.kind ? 0 : a.kind === "event" ? -1 : 1));
  anytime.sort((a, b) => Number(b.kind === "todo" && b.todo.overdue) - Number(a.kind === "todo" && a.todo.overdue));
  const before = timed.filter((x) => x.minute < nowMin || (x.kind === "event" && x.live));
  const after = timed.filter((x) => !before.includes(x));
  const next = after.find((x) => x.kind === "event")?.key ?? null;
  return { allDay, before, anytime, after, next };
}

/** 할 일 줄 caption: 「otto · ↑ 주 3회 운동」 (밀린 것은 「밀림 12.7」 먼저) */
export function todoMeta(x: TodayTodo, levels: LadderLevel[]): string {
  const parts: string[] = [];
  if (x.overdue && x.dueDate) parts.push(t("today.overdueOn", { m: Number(x.dueDate.slice(5, 7)), d: Number(x.dueDate.slice(8, 10)) }));
  if (x.projectName) parts.push(x.projectName);
  const g = goalOf(levels, x.goalId);
  if (g) parts.push(`↑ ${g.goal.text}`);
  return parts.join(" · ");
}

/** YYYY-MM-DD 다음 날 */
export function nextDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

/** 걸리는 시간 글: 「50분」 「1시간 30분」 「2시간」 */
export function durationText(min: number): string {
  if (min < 60) return t("today.durMin", { min });
  const h = Math.floor(min / 60);
  const r = min % 60;
  return r ? t("today.durHourMin", { h, r }) : t("today.durHour", { h });
}

// ── 막 끝낸 할 일 제자리 ─────────────────────────────

/**
 * 이 화면에서 막 끝낸 할 일을 받은 목록에 다시 끼워 넣는다 — 그어진 채 원래 자리에 남게(§2.4 줄 긋기).
 * core 는 끝낸 일을 오늘 목록에서 빼므로, 끝낼 때 기억한 「바로 앞 할 일」(after) 뒤에 넣는다(null 이면 맨 앞).
 * 앞 할 일도 끝낸 것이면 그것이 먼저 들어간 뒤에 넣는다. 앞 할 일이 아예 사라졌으면 맨 뒤.
 */
export function keepDoneInPlace(todos: TodayTodo[], done: Record<number, TodayTodo>, after: Record<number, number | null>): TodayTodo[] {
  const out = [...todos];
  let wait = Object.values(done).filter((d) => !out.some((t) => t.id === d.id));
  while (wait.length) {
    const left: TodayTodo[] = [];
    for (const d of wait) {
      const a = after[d.id] ?? null;
      const i = a === null ? -1 : out.findIndex((t) => t.id === a);
      if (a !== null && i < 0) left.push(d);
      else out.splice(i + 1, 0, d);
    }
    if (left.length === wait.length) {
      // 앞 할 일을 더는 찾을 수 없음 — 맨 뒤에
      out.push(...left);
      break;
    }
    wait = left;
  }
  return out;
}

/**
 * 사다리 한 층을 펼친 뒤 스크롤 상자를 얼마나 내릴까(px, 0 이면 그대로). 폰에서 펼친 목표 문장·진척 선·숫자가 떠 있는 데스크 뒤에 숨지 않게
 * 펼친 덩어리 아랫선을 데스크 윗선보다 pad 위로 올린다. 다만 사다리 줄(덩어리 윗선)이 보이는 칸 위로 넘어가지 않을 만큼만.
 */
export function revealDelta(part: { top: number; bottom: number }, viewTop: number, deskTop: number, pad = 16): number {
  const need = part.bottom - (deskTop - pad);
  const room = part.top - (viewTop + pad);
  return Math.max(0, Math.round(Math.min(need, room)));
}

/** 할 일 하나의 바로 앞 할 일 번호(맨 앞이면 null) */
export function todoBefore(todos: TodayTodo[], id: number): number | null {
  const i = todos.findIndex((t) => t.id === id);
  return i <= 0 ? null : todos[i - 1]!.id;
}
