// 주·월 돌아보기(U32, docs/migration.md §3.3·§3.8, docs/frame.md 「계획 탭 회의」, O-17·O-18).
//  - OTTO 초안(규칙 글 — 모델 없음): 한 것(이룬 목표·끝낸 할 일·기록 수)·못 한 것(못 이룬 목표마다 권하는 선택 이어가기·줄이기·내려놓기)·
//    다음 목표 제안·「알게 된 것」 1~2개·어느 위 목표에도 안 닿은 주/달 짚기·30일 조용한 프로젝트 보관 권함(월만).
//  - 사용자: 한두 마디(finish note) + 못 이룬 목표마다 고르기(decide) → goals 상태(carried·shrunk·dropped)와 다음 기간 목표
//    (이어가기 = 같은 문장·세는 법, 줄이기 = 줄인 목표값 — 출처 goals.source carried·shrunk, from_goal_id). 끝내면 이룬 목표는 done.
//  - 「알게 된 것」 누르기 → memory_facts 한 줄(source_type plan_review, source_id <리뷰 id>:<열쇠>) — 두 번 눌러도 하나.
//  - 저장: plan_reviews (level, period_start) 한 줄. 초안은 draft 인 동안 열 때마다 다시 만든다(고른 것·저장한 것은 decisions_json 에 남음).
//  - 중간 보기(G3-1): 기간 마지막 날(한국 날짜) 전에는 초안이 early — 못 한 것은 「아직 N일 남았어요」, 권하는 선택·다음 목표 제안·
//    알게 된 것을 내지 않고, 고르기·알게 된 것 저장·끝내기는 conflict(409). 마지막 날부터는 그대로.
//  - 놓친 지난 기간(G3-1): pending() — 주·월 각각 바로 앞 기간이 끝났는데 안 끝냈으면(돌아보기 줄이 있거나 그 기간 목표가 있으면) 알린다.
import { localDay, wallClock } from "@otto/shared/tz";
import { amountKind, sentenceTopic, topicParticle, toParticle, withUnit } from "./amount.ts";
import { language, t } from "../i18n.ts";
import { createHash } from "node:crypto";
import type { Repo } from "../db/repo.ts";
import { addDays } from "../notify/policy.ts";
import type { CountMeasure, Measure, SourceId } from "../plan/measure.ts";
import { LEVEL_LABEL, periodOf, type Level, type Period } from "../plan/period.ts";
import type { Goal, GoalSource, GoalStatus, PlanStore } from "../plan/store.ts";

export type ReviewLevel = "week" | "month";
export const REVIEW_LEVELS: ReviewLevel[] = ["week", "month"];
export type Choice = "carry" | "shrink" | "drop";
export const CHOICES: Choice[] = ["carry", "shrink", "drop"];
export const CHOICE_LABEL: Record<Choice, string> = {
  get carry() {
    return t("coreNotify.choiceCarry");
  },
  get shrink() {
    return t("coreNotify.choiceShrink");
  },
  get drop() {
    return t("coreNotify.choiceDrop");
  },
};
const CHOICE_STATUS: Record<Choice, GoalStatus> = { carry: "carried", shrink: "shrunk", drop: "dropped" };

/** 보관을 권하는 조용한 날 수(월 돌아보기) */
export const QUIET_ARCHIVE_DAYS = 30;
/** 알게 된 것 상한 */
export const MAX_LEARNINGS = 2;
/** 사용자 한두 마디 길이 상한 */
export const NOTE_MAX = 1000;

/** 돌아보기에서 세는 기록(「한 것」·위 목표에 닿았나) */
const RECORD_SOURCES: { source: SourceId; label: string }[] = [
  { source: "workout", get label() { return t("coreNotify.recWorkout"); } },
  { source: "diary", get label() { return t("coreNotify.recDiary"); } },
  { source: "reading", get label() { return t("coreNotify.recReading"); } },
  { source: "expense", get label() { return t("coreNotify.recExpense"); } },
  { source: "videos", get label() { return t("coreNotify.recVideos"); } },
];

const UPPER: Record<ReviewLevel, Level[]> = { week: ["month", "year"], month: ["year"] };
const PERIOD_WORD: Record<ReviewLevel, string> = {
  get week() {
    return t("coreNotify.reviewThisWeek");
  },
  get month() {
    return t("coreNotify.reviewThisMonth");
  },
};
const PAST_WORD: Record<ReviewLevel, string> = {
  get week() {
    return t("coreNotify.pastWeek");
  },
  get month() {
    return t("coreNotify.pastMonth");
  },
};
const NEXT_WORD: Record<ReviewLevel, string> = {
  get week() {
    return t("coreNotify.nextWeek");
  },
  get month() {
    return t("coreNotify.nextMonth");
  },
};
/** 요일 이름(0 = 일요일) — 「월요일」·「Monday」 */
const weekdayLong = (dow: number): string => t("coreNotify.weekdaysLong").split(",")[dow] ?? "";
/** 한국어 조사(은/는·으로/로) — 영어에서는 붙이지 않는다 */
const ko = (particle: string): string => (language() === "ko" ? particle : "");

export interface MissedGoal {
  id: string;
  text: string;
  /** 「1/4」 또는 「체크 전」 */
  progress: string;
  measurable: boolean;
  /** 합(sum) 목표의 단위(km·시간·원) — 횟수 목표는 "" */
  unit: string;
  current: number | null;
  target: number | null;
  /** 초안이 권하는 선택 */
  recommend: Choice;
  /** 권하는 까닭 한 줄 */
  why: string;
  /** 줄이기 기본값(셀 수 있는 이상 목표, 목표 2 이상일 때) */
  shrinkTo: number | null;
  /** 고를 수 있는 것(셀 수 없거나 이하 목표면 줄이기 없음) */
  choices: Choice[];
  /** 이미 고른 것 */
  decided: Decision | null;
}

export interface Learning {
  /** 바뀌지 않는 열쇠(글 해시 — l + 16진 8자) */
  key: string;
  text: string;
  /** 기억에 저장했으면 그 사실 번호 */
  factId: number | null;
}

export interface ReviewDraft {
  level: ReviewLevel;
  period: Period;
  /** 한 것 */
  done: { goals: { id: string; text: string; progress: string }[]; todos: number; todoTitles: string[]; records: { source: SourceId; label: string; count: number }[] };
  /** 못 한 것 — 못 이룬 목표마다 권하는 선택 */
  missed: MissedGoal[];
  /** 다음 목표 제안(권하는 선택이 이어가기·줄이기인 것) */
  next: { fromId: string; text: string; choice: Choice; target: number | null }[];
  learnings: Learning[];
  /** 그 기간 끝낸 할 일·기록이 어느 위 목표에도 안 닿았나 */
  untouched: { flagged: boolean; todos: number; records: number; touched: number; upperGoals: number; line: string | null };
  /** 보관 권함(월만) — 30일 넘게 조용한 프로젝트 */
  archive: { projectId: string; name: string; quietDays: number; lastActiveAt: string | null }[];
  /** 규칙 글 */
  body: string;
  /** 중간 보기(기간 마지막 날 전) — G3-1. 옛 초안에는 없을 수 있다 */
  early?: boolean;
  /** 기간 끝까지 남은 날(마지막 날·지난 기간은 0) */
  daysLeft?: number;
}

export interface Decision {
  choice: Choice;
  target?: number;
  /** 만든 다음 기간 목표 */
  nextId: string | null;
  at: string;
}

export interface Review {
  id: number;
  level: ReviewLevel;
  periodStart: string;
  periodEnd: string;
  title: string;
  status: "draft" | "done";
  draft: ReviewDraft;
  note: string;
  decisions: { goals: Record<string, Decision>; learnings: Record<string, { factId: number; text: string }> };
  createdAt: string;
  updatedAt: string;
  doneAt: string | null;
  /** 지금(한국 날짜) 기준 중간 보기인가 — 고르기·끝내기는 막힘(G3-1) */
  early: boolean;
  /** 기간 끝까지 남은 날 */
  daysLeft: number;
}

/** 끝났는데 안 끝낸 바로 앞 기간(G3-1) */
export interface PendingReview {
  level: ReviewLevel;
  periodStart: string;
  periodEnd: string;
  url: string;
}

export class ReviewError extends Error {
  readonly code: "not_found" | "invalid" | "conflict" | "unavailable";
  constructor(code: ReviewError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

export interface FactPort {
  remember(r: { kind: string; subject: string; text: string; sourceType?: string | null; sourceId?: string | null }, actor: "me"): { id: number };
}

export interface ReviewDeps {
  repo: Repo;
  now: () => number;
  plan: () => PlanStore | undefined;
  facts: () => FactPort | undefined;
  log?: (m: string) => void;
}

interface Row {
  id: number;
  level: ReviewLevel;
  period_start: string;
  period_end: string;
  draft_json: string;
  user_note: string;
  decisions_json: string;
  status: "draft" | "done";
  created_at: string;
  updated_at: string;
  done_at: string | null;
}

const parseJson = <T>(s: string, d: T): T => {
  try {
    return JSON.parse(s) as T;
  } catch {
    return d;
  }
};

export const learningKey = (text: string) => `l${createHash("sha1").update(text).digest("hex").slice(0, 8)}`;
const kstDayOf = (iso: string) => localDay(Date.parse(iso));
const weekdayOfIso = (iso: string) => wallClock(Date.parse(iso)).getUTCDay();
/** today 에서 기간 마지막 날까지 남은 날(마지막 날·지난 기간은 0) */
export const daysLeftOf = (today: string, end: string) => Math.max(0, Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000));
const LAST_DAY: Record<ReviewLevel, string> = {
  get week() {
    return t("coreNotify.lastDayWeek");
  },
  get month() {
    return t("coreNotify.lastDayMonth");
  },
};
/** 「이번 주는」·「이번 달은」 */
const PERIOD_TOPIC: Record<ReviewLevel, string> = {
  get week() {
    return t("coreNotify.topicWeek");
  },
  get month() {
    return t("coreNotify.topicMonth");
  },
};

/** 중간 보기의 못 이룬 목표: 권하는 선택 없이 남은 날만 */
function earlyMissed(progress: string, daysLeft: number): Pick<MissedGoal, "recommend" | "why" | "shrinkTo" | "choices"> {
  return { recommend: "carry", why: t("coreNotify.whyEarly", { progress, count: daysLeft }), shrinkTo: null, choices: [] };
}

/** 못 이룬 목표의 권하는 선택 */
export function recommendFor(g: Goal): Pick<MissedGoal, "recommend" | "why" | "shrinkTo" | "choices"> {
  if (g.progress.kind === "check") return { recommend: "carry", why: t("coreNotify.whyCheck"), shrinkTo: null, choices: ["carry", "drop"] };
  const p = g.progress;
  if (p.direction === "atMost") return { recommend: "carry", why: t("coreNotify.whyAtMost"), shrinkTo: null, choices: ["carry", "drop"] };
  const target = p.target;
  const current = p.current ?? 0;
  const shrinkTo = target >= 2 ? Math.max(1, Math.min(target - 1, Math.max(current, Math.ceil(target * 0.75)))) : null;
  const choices: Choice[] = shrinkTo !== null ? ["carry", "shrink", "drop"] : ["carry", "drop"];
  const { word: unit } = amountKind(g.measure);
  const ratio = p.current === null ? null : current / target;
  if (ratio === null) return { recommend: "carry", why: t("coreNotify.whyUncounted"), shrinkTo, choices };
  if (ratio >= 0.75) return { recommend: "carry", why: t("coreNotify.whyAlmost", { text: p.text }), shrinkTo, choices };
  if (ratio < 0.25 && g.source) return { recommend: "drop", why: t("coreNotify.whyDrop", { text: p.text }), shrinkTo, choices };
  if (shrinkTo !== null) return { recommend: "shrink", why: t("coreNotify.whyShrink", { text: p.text, target: withUnit(target, unit), topic: ko(topicParticle(unit)), to: withUnit(shrinkTo, unit), toP: ko(toParticle(unit)) }), shrinkTo, choices };
  return { recommend: ratio < 0.25 ? "drop" : "carry", why: `${p.text}.`, shrinkTo, choices };
}

/** 줄인 목표의 문장: 문장 안에 목표 숫자가 한 번만 나오면 바꾼다(「운동 4번」 → 「운동 3번」), 아니면 그대로 */
export function shrinkText(text: string, from: number, to: number): string {
  const re = new RegExp(`(?<![\\d.])${from}(?![\\d.])`, "g");
  const hits = text.match(re);
  return hits && hits.length === 1 ? text.replace(re, String(to)) : text;
}

export class ReviewService {
  private readonly d: ReviewDeps;

  constructor(d: ReviewDeps) {
    this.d = d;
  }

  private get db() {
    return this.d.repo.db;
  }

  private iso(): string {
    return new Date(this.d.now()).toISOString();
  }

  today(): string {
    return kstDayOf(this.iso());
  }

  private plan(): PlanStore {
    const p = this.d.plan();
    if (!p) throw new ReviewError("unavailable", t("coreNotify.planUnavailable"));
    return p;
  }

  // ── 초안 ─────────────────────────────

  /** 그 기간 초안(저장 안 함). decisions 는 이미 고른 것·저장한 알게 된 것 */
  build(level: ReviewLevel, period: Period, decisions: Review["decisions"] = { goals: {}, learnings: {} }): ReviewDraft {
    const plan = this.plan();
    const daysLeft = daysLeftOf(this.today(), period.end);
    const early = daysLeft > 0;
    const goals = plan.list({ level, date: period.start, status: "all" }).filter((g) => g.periodStart === period.start);
    const achieved = (g: Goal) => g.status === "done" || (g.progress.kind === "count" ? g.progress.achieved : false);
    const doneGoals = goals.filter((g) => achieved(g) && g.status !== "dropped" && !decisions.goals[g.id]);
    const missedGoals = goals.filter((g) => decisions.goals[g.id] || (g.status === "active" && !achieved(g)));
    const missed: MissedGoal[] = missedGoals.map((g) => {
      const p = g.progress;
      const progress = p.kind === "check" ? (p.done ? t("coreNotify.goalDone") : t("coreNotify.goalUnchecked")) : p.text;
      return {
        id: g.id,
        text: g.text,
        progress,
        measurable: p.kind === "count",
        unit: amountKind(g.measure).word,
        current: p.kind === "count" ? p.current : null,
        target: p.kind === "count" ? p.target : null,
        ...(early && !decisions.goals[g.id] ? earlyMissed(progress, daysLeft) : recommendFor(g)),
        decided: decisions.goals[g.id] ?? null,
      };
    });

    // 끝낸 할 일(한국 날짜로 기간 안)
    const todos = this.db
      .prepare("SELECT id, title, goal_id, project_id, done_at FROM todos WHERE status = 'done' AND date(done_at, '+9 hours') >= ? AND date(done_at, '+9 hours') <= ? ORDER BY done_at")
      .all(period.start, period.end) as { id: number; title: string; goal_id: string | null; project_id: string | null; done_at: string }[];
    const records = RECORD_SOURCES.map((r) => ({ ...r, count: plan.countSource(r.source, period) ?? 0 })).filter((r) => r.count > 0);

    const untouched = this.untouched(level, period, goals, todos, records);
    const next = (early ? [] : missed)
      .filter((m) => (m.decided ? m.decided.choice : m.recommend) !== "drop")
      .map((m) => {
        const choice = m.decided?.choice ?? m.recommend;
        const target = choice === "shrink" ? (m.decided?.target ?? m.shrinkTo) : m.target;
        return { fromId: m.id, text: choice === "shrink" && m.target !== null && target !== null ? shrinkText(m.text, m.target, target) : m.text, choice, target };
      });
    // 중간 보기에서는 알게 된 것을 내지 않는다(「…에 그쳤어요」·「…를 이뤘어요」는 끝난 기간의 말)
    // 지난 기간을 늦게 열면 「이번 주」가 아니라 「그 주」로 말한다
    const word = this.today() > period.end ? PAST_WORD[level] : PERIOD_WORD[level];
    const learnings = (early ? [] : this.learnings(word, goals, doneGoals.length, todos, missed)).map((text) => {
      const key = learningKey(text);
      return { key, text, factId: decisions.learnings[key]?.factId ?? null };
    });
    // 저장한 알게 된 것은 글이 바뀌어도 남긴다
    for (const [key, v] of Object.entries(decisions.learnings)) if (!learnings.some((l) => l.key === key)) learnings.unshift({ key, text: v.text, factId: v.factId });
    const archive = level === "month" ? this.quietProjects() : [];

    const draft: ReviewDraft = {
      level,
      period,
      done: { goals: doneGoals.map((g) => ({ id: g.id, text: g.text, progress: g.progress.kind === "check" ? t("coreNotify.goalDone") : g.progress.text })), todos: todos.length, todoTitles: todos.slice(-5).map((x) => x.title), records },
      missed,
      next,
      learnings,
      untouched,
      archive,
      body: "",
      early,
      daysLeft,
    };
    draft.body = rulesBody(draft);
    return draft;
  }

  /** 끝낸 할 일·기록이 위 목표(주 → 이번 달·올해, 달 → 올해)에 닿았나 */
  private untouched(
    level: ReviewLevel,
    period: Period,
    goals: Goal[],
    todos: { goal_id: string | null; project_id: string | null }[],
    records: { source: SourceId; count: number }[],
  ): ReviewDraft["untouched"] {
    const plan = this.plan();
    const upper = UPPER[level].flatMap((l) => plan.list({ level: l, status: "all" }).filter((g) => g.periodStart <= period.end && g.periodEnd >= period.start && g.status !== "dropped"));
    const upperIds = new Set(upper.map((g) => g.id));
    const byId = new Map<string, Goal>([...goals, ...upper].map((g) => [g.id, g]));
    // 목표 하나가 위 목표에 닿나(자기 자신 또는 위 묶음 사슬)
    const reaches = (id: string | null): boolean => {
      for (let cur = id, i = 0; cur && i < 4; i++) {
        if (upperIds.has(cur)) return true;
        const g = byId.get(cur) ?? plan.get(cur);
        if (!g) return false;
        byId.set(g.id, g);
        cur = g.parentId;
      }
      return false;
    };
    const counting = [...upper, ...goals.filter((g) => reaches(g.id))].map((g) => g.measure).filter((m): m is CountMeasure => m.source !== "check");
    let touched = 0;
    for (const t of todos) {
      const byMeasure = counting.some((m) => m.source === "todos" && (!m.filter?.goalId || m.filter.goalId === t.goal_id) && (!m.filter?.projectId || m.filter.projectId === t.project_id));
      if (reaches(t.goal_id) || byMeasure) touched++;
    }
    let recordCount = 0;
    for (const r of records) {
      recordCount += r.count;
      if (counting.some((m) => m.source === r.source)) touched += r.count;
    }
    const total = todos.length + recordCount;
    const flagged = total > 0 && touched === 0;
    const where = UPPER[level].map((l) => LEVEL_LABEL[l]).join("·");
    const what = [todos.length && t("coreNotify.untouchedTodos", { count: todos.length }), recordCount && t("coreNotify.untouchedRecords", { count: recordCount })].filter(Boolean).join(t("coreNotify.listJoin"));
    const line = flagged
      ? upper.length
        ? t("coreNotify.untouchedUpper", { period: PERIOD_WORD[level], what, where })
        : t("coreNotify.untouchedNoUpper", { period: PERIOD_WORD[level], what, where })
      : null;
    return { flagged, todos: todos.length, records: recordCount, touched, upperGoals: upper.length, line };
  }

  /** 알게 된 것 1~2개(규칙): 가장 많이 끝낸 요일, 못 이룬 목표의 실제 속도, 목표 이룬 수 */
  private learnings(word: string, goals: Goal[], doneCount: number, todos: { done_at: string }[], missed: MissedGoal[]): string[] {
    const out: string[] = [];
    if (todos.length >= 3) {
      const by = new Array<number>(7).fill(0);
      for (const x of todos) by[weekdayOfIso(x.done_at)]!++;
      const max = Math.max(...by);
      const top = by.flatMap((n, i) => (n === max ? [i] : []));
      if (top.length === 1) out.push(t("coreNotify.learnTopDay", { day: weekdayLong(top[0]!), word, max }));
    }
    const slow = missed.find((m) => m.measurable && m.current !== null && m.target !== null && m.current > 0 && m.current < m.target);
    if (slow) out.push(t("coreNotify.learnSlow", { goal: slow.text, topic: ko(sentenceTopic(slow.text, slow.unit)), word, cur: withUnit(slow.current!, slow.unit) }));
    if (out.length < MAX_LEARNINGS && goals.length) out.push(t("coreNotify.learnGoals", { word, total: goals.length, done: doneCount }));
    return out.slice(0, MAX_LEARNINGS);
  }

  /** 30일 넘게 조용한(보관 안 한) 프로젝트 — 마지막 활동(없으면 만든 때) 기준 */
  quietProjects(): ReviewDraft["archive"] {
    const now = this.d.now();
    const cut = new Date(now - QUIET_ARCHIVE_DAYS * 86_400_000).toISOString();
    const rows = this.db
      .prepare("SELECT id, name, last_active_at, created_at FROM projects WHERE archived_at IS NULL AND COALESCE(last_active_at, created_at) < ? ORDER BY COALESCE(last_active_at, created_at)")
      .all(cut) as { id: string; name: string; last_active_at: string | null; created_at: string }[];
    return rows.map((r) => ({ projectId: r.id, name: r.name, quietDays: Math.floor((now - Date.parse(r.last_active_at ?? r.created_at)) / 86_400_000), lastActiveAt: r.last_active_at }));
  }

  // ── 저장 ─────────────────────────────

  private rowBy(level: ReviewLevel, start: string): Row | undefined {
    return this.db.prepare("SELECT * FROM plan_reviews WHERE level = ? AND period_start = ?").get(level, start) as Row | undefined;
  }

  private rowId(id: number): Row | undefined {
    return this.db.prepare("SELECT * FROM plan_reviews WHERE id = ?").get(id) as Row | undefined;
  }

  private view(r: Row): Review {
    return view(r, this.today());
  }

  /** 중간 보기면 conflict — 마지막 날부터 할 수 있는 일(고르기·저장·끝내기) */
  private mustBeOver(r: Review, what: string): void {
    if (!r.early || r.status === "done") return;
    throw new ReviewError("conflict", t("coreNotify.reviewNotOver", { topic: PERIOD_TOPIC[r.level], count: r.daysLeft, last: LAST_DAY[r.level], what }));
  }

  /** 끝났는데 안 끝낸 바로 앞 기간(주·월 각각 하나) — 그 기간 돌아보기 줄이 있거나 목표가 있었을 때만 */
  pending(): PendingReview[] {
    const today = this.today();
    const plan = this.d.plan();
    const out: PendingReview[] = [];
    for (const level of REVIEW_LEVELS) {
      const cur = periodOf(level, today);
      const prev = periodOf(level, addDays(cur.start, -1));
      const row = this.rowBy(level, prev.start);
      if (row?.status === "done") continue;
      const hadGoals = plan ? plan.list({ level, date: prev.start, status: "all" }).some((g) => g.periodStart === prev.start) : false;
      if (!row && !hadGoals) continue;
      out.push({ level, periodStart: prev.start, periodEnd: prev.end, url: `/#/plan/review/${level}/${prev.start}` });
    }
    return out;
  }

  get(id: number): Review | null {
    const r = this.rowId(id);
    return r ? this.view(r) : null;
  }

  find(level: ReviewLevel, date: string): Review | null {
    const r = this.rowBy(level, periodOf(level, date).start);
    return r ? this.view(r) : null;
  }

  /** 그 날이 든 기간의 돌아보기를 연다 — 없으면 만들고, draft 면 초안을 다시 만든다(끝낸 것은 그대로) */
  open(level: ReviewLevel, date?: string): Review {
    const period = periodOf(level, date ?? this.today());
    const prev = this.rowBy(level, period.start);
    if (prev?.status === "done") return this.view(prev);
    const decisions = prev ? this.view(prev).decisions : { goals: {}, learnings: {} };
    const draft = this.build(level, period, decisions);
    const at = this.iso();
    this.db
      .prepare(
        `INSERT INTO plan_reviews (level, period_start, period_end, draft_json, decisions_json, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'draft', ?, ?)
         ON CONFLICT(level, period_start) DO UPDATE SET draft_json = excluded.draft_json, updated_at = excluded.updated_at WHERE plan_reviews.status = 'draft'`,
      )
      .run(level, period.start, period.end, JSON.stringify(draft), JSON.stringify(decisions), at, at);
    return this.view(this.rowBy(level, period.start)!);
  }

  private must(id: number): Review {
    const r = this.get(id);
    if (!r) throw new ReviewError("not_found", t("coreNotify.reviewNotFound"));
    return r;
  }

  private saveDecisions(id: number, decisions: Review["decisions"]): void {
    this.db.prepare("UPDATE plan_reviews SET decisions_json = ?, updated_at = ? WHERE id = ?").run(JSON.stringify(decisions), this.iso(), id);
  }

  private refresh(id: number): Review {
    const r = this.must(id);
    if (r.status === "done") return r;
    return this.open(r.level, r.periodStart);
  }

  /**
   * 못 이룬 목표 하나 고르기: 이어가기(carried + 다음 기간 같은 목표) · 줄이기(shrunk + 다음 기간 줄인 목표값) · 내려놓기(dropped).
   * 같은 것을 다시 고르면 그대로, 다른 것으로 바꾸려 하면 conflict(이미 만든 다음 목표를 지키려고).
   */
  async decide(id: number, goalId: string, input: { choice: unknown; target?: unknown }, actor = "me"): Promise<{ review: Review; goal: Goal; next: Goal | null }> {
    const review = this.must(id);
    const plan = this.plan();
    this.mustBeOver(review, t("coreNotify.whatChoose"));
    const choice = input.choice as Choice;
    if (!CHOICES.includes(choice)) throw new ReviewError("invalid", t("coreNotify.reviewBadChoice"));
    const goal = plan.get(goalId);
    if (!goal || goal.level !== review.level || goal.periodStart !== review.periodStart) throw new ReviewError("not_found", t("coreNotify.reviewNotGoal"));
    const had = review.decisions.goals[goalId];
    if (had) {
      if (had.choice !== choice) throw new ReviewError("conflict", t("coreNotify.reviewAlreadyChose", { choice: CHOICE_LABEL[had.choice] }));
      return { review, goal, next: had.nextId ? plan.get(had.nextId) : null };
    }
    if (goal.status !== "active") throw new ReviewError("conflict", t("coreNotify.reviewGoalEnded"));
    const rec = recommendFor(goal);
    if (!rec.choices.includes(choice)) throw new ReviewError("invalid", t("coreNotify.reviewCantChoose", { choice: CHOICE_LABEL[choice] }));

    let target: number | undefined;
    let next: Goal | null = null;
    if (choice !== "drop") {
      let measure: Measure = goal.measure;
      let text = goal.text;
      if (choice === "shrink") {
        const m = goal.measure as CountMeasure;
        const to = input.target === undefined ? rec.shrinkTo : Number(input.target);
        if (to === null || !Number.isInteger(to) || to < 1 || to >= m.target) throw new ReviewError("invalid", t("coreNotify.reviewShrinkRange", { target: m.target }));
        target = to;
        measure = { ...m, target: to };
        text = shrinkText(goal.text, m.target, to);
      }
      const date = addDays(goal.periodEnd, 1);
      const source: GoalSource = choice === "carry" ? "carried" : "shrunk";
      const base = { text, level: goal.level, date, measure };
      try {
        next = (await plan.create(goal.parentId ? { ...base, parentId: goal.parentId } : base, actor, { source, fromId: goal.id })).goal;
      } catch {
        // 위 목표가 다음 기간과 겹치지 않으면(월 경계의 주 등) 묶지 않고 만든다
        next = (await plan.create(base, actor, { source, fromId: goal.id })).goal;
      }
    }
    const updated = plan.update(goal.id, { status: CHOICE_STATUS[choice] }, actor);
    // 그 사이 다른 요청이 같은 목표를 골랐을 수 있다 — 다시 읽어 합친다
    const fresh = this.must(id).decisions;
    fresh.goals[goal.id] = { choice, ...(target !== undefined ? { target } : {}), nextId: next?.id ?? null, at: this.iso() };
    this.saveDecisions(id, fresh);
    this.d.repo.audit(actor, "plan.review.decide", `review:${id}`, { goal: goal.id, choice, ...(target !== undefined ? { target } : {}) });
    return { review: this.refresh(id), goal: updated, next };
  }

  /** 「알게 된 것」 하나를 기억(memory_facts)에 저장 — 두 번 눌러도 하나 */
  saveLearning(id: number, key: string): { review: Review; factId: number; created: boolean } {
    const review = this.must(id);
    const had = review.decisions.learnings[key];
    if (!had) this.mustBeOver(review, t("coreNotify.whatSave"));
    if (had) return { review, factId: had.factId, created: false };
    const l = review.draft.learnings.find((x) => x.key === key);
    if (!l) throw new ReviewError("not_found", t("coreNotify.reviewLearnNotFound"));
    const facts = this.d.facts();
    if (!facts) throw new ReviewError("unavailable", t("coreNotify.memoryUnavailable"));
    const f = facts.remember({ kind: "other", subject: t("coreNotify.reviewSubject", { level: LEVEL_LABEL[review.level] }), text: l.text, sourceType: "plan_review", sourceId: `${id}:${key}` }, "me");
    const fresh = this.must(id).decisions;
    fresh.learnings[key] = { factId: f.id, text: l.text };
    this.saveDecisions(id, fresh);
    return { review: this.refresh(id), factId: f.id, created: true };
  }

  /** 끝내기: 한두 마디를 남기고, 이룬 목표는 done 으로. 고르지 않은 못 이룬 목표는 그대로(active) */
  finish(id: number, note: unknown, actor = "me"): Review {
    const review = this.must(id);
    if (review.status === "done") return review;
    this.mustBeOver(review, t("coreNotify.whatFinish"));
    const text = typeof note === "string" ? note.trim() : "";
    if (text.length > NOTE_MAX) throw new ReviewError("invalid", t("coreNotify.reviewNoteMax", { max: NOTE_MAX }));
    const fresh = this.open(review.level, review.periodStart);
    const plan = this.plan();
    for (const g of fresh.draft.done.goals) {
      const cur = plan.get(g.id);
      if (cur?.status === "active") plan.update(g.id, { status: "done" }, actor);
    }
    const at = this.iso();
    this.db.prepare("UPDATE plan_reviews SET user_note = ?, status = 'done', done_at = ?, updated_at = ? WHERE id = ?").run(text, at, at, id);
    this.d.repo.audit(actor, "plan.review.finish", `review:${id}`, { level: review.level, note: text.length > 0 });
    return this.must(id);
  }

  /** 저녁 정리 돌아보기 자리(U31 review.draft) — 일요일이면 주, 말일이면 달 */
  slotFor(day: string, which: { week: boolean; month: boolean }): { week?: SlotSummary; month?: SlotSummary } | null {
    if (!which.week && !which.month) return null;
    const out: { week?: SlotSummary; month?: SlotSummary } = {};
    for (const level of REVIEW_LEVELS) {
      if (!which[level]) continue;
      const r = this.open(level, day);
      out[level] = {
        id: r.id,
        level,
        periodStart: r.periodStart,
        status: r.status,
        missed: r.draft.missed.length,
        untouched: r.draft.untouched.line,
        archive: r.draft.archive.length,
        url: `/#/plan/review/${level}/${r.periodStart}`,
      };
    }
    return out;
  }
}

export interface SlotSummary {
  id: number;
  level: ReviewLevel;
  periodStart: string;
  status: "draft" | "done";
  missed: number;
  untouched: string | null;
  archive: number;
  url: string;
}

/** 규칙 글(모델 없음) */
export function rulesBody(d: ReviewDraft): string {
  const w = PERIOD_WORD[d.level];
  const out: string[] = [];
  if (d.early) out.push(t("coreNotify.rbEarly", { topic: PERIOD_TOPIC[d.level], count: d.daysLeft ?? 0 }));
  const recs = d.done.records.map((r) => `${r.label} ${r.count}`).join("·");
  out.push(t("coreNotify.rbDone", { period: w, goals: d.done.goals.length, todos: d.done.todos, recs: recs ? t("coreNotify.rbRecs", { recs }) : "" }));
  if (d.missed.length && d.early) out.push(t("coreNotify.rbMissedEarly", { list: d.missed.map((m) => `${t("coreNotify.quote", { text: m.text })} ${m.progress}`).join(", ") }));
  else if (d.missed.length) out.push(t("coreNotify.rbMissed", { list: d.missed.map((m) => `${t("coreNotify.quote", { text: m.text })} ${m.progress} → ${CHOICE_LABEL[m.decided?.choice ?? m.recommend]}`).join(", ") }));
  if (d.next.length) out.push(t("coreNotify.rbNext", { next: NEXT_WORD[d.level], list: d.next.map((n) => t("coreNotify.quote", { text: n.text })).join(", ") }));
  if (d.untouched.line) out.push(d.untouched.line);
  if (d.archive.length) out.push(t("coreNotify.rbArchive", { list: d.archive.map((p) => t("coreNotify.rbQuiet", { name: p.name, count: p.quietDays })).join(", ") }));
  for (const l of d.learnings) out.push(t("coreNotify.rbLearning", { text: l.text }));
  return out.join("\n");
}

const TITLE: Record<ReviewLevel, string> = {
  get week() {
    return t("coreNotify.reviewTitleWeek");
  },
  get month() {
    return t("coreNotify.reviewTitleMonth");
  },
};

function view(r: Row, today: string): Review {
  const daysLeft = daysLeftOf(today, r.period_end);
  const dec = parseJson<Partial<Review["decisions"]>>(r.decisions_json, {});
  return {
    id: r.id,
    level: r.level,
    periodStart: r.period_start,
    periodEnd: r.period_end,
    title: TITLE[r.level],
    status: r.status,
    draft: parseJson<ReviewDraft>(r.draft_json, {} as ReviewDraft),
    note: r.user_note,
    decisions: { goals: dec.goals ?? {}, learnings: dec.learnings ?? {} },
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    doneAt: r.done_at,
    early: daysLeft > 0,
    daysLeft,
  };
}
