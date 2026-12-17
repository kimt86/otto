// 오늘 탭 한 장(U35a — 모모 today.ts·glance.ts 를 OTTO 오늘 화면으로 다시 짬, docs/frame.md 「오늘 — 정함」).
// GET /api/today 가 이것 하나를 돌려준다. 위에서부터 화면 차례 그대로:
//   1 띠(strip)   — 정리 시각 전이면 아침 브리핑, 뒤면 저녁 정리(U31 BriefingService.preview — 모델 안 부름).
//                  아침 제안의 누른 표시(todoId)와 저녁 정리의 남은 후보·기록 빈 곳은 띠를 받아 둔 사이에도 바뀌므로
//                  부를 때마다 새로 읽어 덮는다(제안을 누른 직후 받아 둔 옛 띠가 「안 누름」으로 덮지 않게).
//   2 사다리(ladder) — 연·월·주 한 줄씩(목표 수·닿은 수 + 펼치면 목표), 오늘 할 일 펼친 목록(프로젝트 이름), 후보 수.
//   3 보고판(board) — 프로젝트(최근 활동 순, 24시간 조용하면 folded — 「내 차례」 판단 없음 O-30), 프로젝트마다 회의록 수·하는 중 맡긴 일 수,
//                    세션 안 묶인 맡긴 일·확인 카드(프로젝트 없는 세션의 카드 포함)는 「그 밖」 한 줄(others).
//   4 오늘 일정(events) — Google 캘린더 오늘 것(취소·거절 빼고) + 기록 캘린더(rec_calendar)에 적은 오늘 일정(반복·기간 펼침 — G1-2),
//                  한데 시작 순, 끝남·하는 중·출처(source google·record) 표시. Google 을 못 읽어도 기록 일정은 나온다(그때 errors.events 에 까닭).
// 느린 칸(띠 — 캘린더를 부를 수 있음, 보고판 — 상태 문서를 읽음, 일정 — Google)은 Slot(받아 둔 값 먼저)으로 감싼다.
// 칸마다 따로: 하나가 실패하거나 늦어도 나머지는 바로 준다(그 칸은 null + errors 에 까닭).
import type { Approval, Repo } from "../db/repo.ts";
import { addDays, calEvents, byTime, EVENTS_FETCH_MAX, type CalItem } from "../calendar-pick.ts";
import { kstDay, readRhythm, rhythmAt } from "../notify/policy.ts";
import type { Goal } from "../plan/store.ts";
import { LEVEL_LABEL, LEVELS, type Level, type Period } from "../plan/period.ts";
import type { ProjectBoard } from "../projects/service.ts";
import type { Briefing, BriefingKind, DoneLine, EveningMaterial, Suggestion } from "../rhythm/briefing.ts";
import { recordCalItems, type RecordCalItem, type RecordEventRow } from "../records/calendar-items.ts";
import type { Todo } from "../todos/store.ts";
import { Slot } from "./slot.ts";
import type { MissedQuestion, MissedRoom } from "../phone-notify/reads.ts";
import { missedRules } from "../rhythm/briefing.ts";

/** 글에서 그 줄들을 뺀다 */
const withoutLines = (body: string, lines: string[]) => {
  const drop = new Set(lines);
  return body
    .split("\n")
    .filter((l) => !drop.has(l))
    .join("\n");
};
import { t as tr } from "../i18n.ts";
import { zonedMs } from "@otto/shared/tz";

// ── 돌려주는 모양 ─────────────────────────────

export interface TodayStrip {
  kind: BriefingKind;
  /** 저절로 고른 띠(정리 시각 기준). kind 가 다르면 사용자가 바꾼 미리 보기 — 웹이 되돌리기 단추를 보인다(F2-5) */
  auto: BriefingKind;
  date: string;
  /** briefings 줄 번호(제안 누르기 /api/briefings/:id/suggestions/:key/accept) */
  id: number;
  title: string;
  body: string;
  by: "model" | "rules";
  /** 정한 시각에 낸 것(아니면 시각 전 미리 보기) */
  final: boolean;
  /** 아침 제안 1~3개(저녁이면 빈 목록) */
  suggestions: Suggestion[];
  /** 저녁: 오늘 끝낸 일 중 목표에 닿은 것 / 안 닿은 것(O-09) */
  reached: DoneLine[];
  notReached: DoneLine[];
  /** 저녁: 남은 후보(부를 때마다 새로) — 띠에서 일괄 넣기·버리기 */
  candidates: { count: number; items: { id: number; kind: string; text: string }[] };
  /** 저녁: 오늘 기록 빈 곳(부를 때마다 새로) — 누르면 #/records/<app> */
  gaps: { app: string; label: string }[];
  /** 저녁: 돌아보기 자리(일요일 week · 말일 month). 아니면 null */
  review: { week: boolean; month: boolean } | null;
  /** 놓친 iPhone 알림(O-65 D): 방 줄은 브리핑 재료 그대로, 물음은 부를 때마다 새로(「확인」으로 닫은 것은 빠짐). 없으면 null */
  missed: { total: number; rooms: MissedRoom[]; more: number; questions: MissedQuestion[] } | null;
}

export interface LadderGoal {
  id: string;
  text: string;
  /** 「1/4」 · 「끝냄」 · 「체크 전」 */
  progress: string;
  done: boolean;
}

export interface LadderLevel {
  level: Level;
  /** 올해 · 이번 달 · 이번 주 */
  label: string;
  period: Period;
  /** 그 기간 목표 수(active·done) */
  count: number;
  /** 그중 닿은 것(셀 수 있으면 achieved, 체크면 done, 상태 done) */
  reached: number;
  goals: LadderGoal[];
}

export interface TodayTodo {
  id: number;
  title: string;
  overdue: boolean;
  dueDate: string | null;
  dueTime: string | null;
  goalId: string | null;
  projectId: string | null;
  projectName: string | null;
}

export interface TodayLadder {
  /** 연 → 월 → 주(사다리 위에서부터) */
  levels: LadderLevel[];
  /** 오늘 할 일(열린 것 — 마감 오늘·지남·없음) */
  todos: TodayTodo[];
  /** 후보함 기다리는 수 — 0 이면 웹에 후보 줄이 없다 */
  candidates: number;
}

export interface BoardSession {
  host: string;
  sessionId: string;
  name: string;
  state: string;
}

export interface BoardProject {
  id: string;
  name: string;
  /** 승인·질문 카드를 기다리는 세션 수(needs_attention) */
  approvals: number;
  /** 승인 기다림 없이 24시간 조용(머리 한 줄로 접음) */
  folded: boolean;
  /** 진행 한 줄(CURRENT.md 진행 중 첫 항목 또는 최근 요청) */
  doing: string | null;
  /** 요약 첫 줄 */
  summary: string | null;
  /** 회의록(들은 것 묶음) — 없으면 null */
  notes: { count: number; live: boolean; pending: number } | null;
  /** 하는 중인 맡긴 일 수 */
  asideRunning: number;
  /** 세션 줄(최근 활동 순) */
  sessions: BoardSession[];
}

export interface BoardOthers {
  /** 프로젝트에 안 묶인 맡긴 일(24시간 안에 바뀐 것 + 하는 중) */
  aside: { total: number; running: number; failed: number; latest: string | null };
  /** 보고판 세션 줄로 안 보이는 기다리는 확인 카드(OTTO 쓰기·신뢰 질문, 프로젝트 없는 세션의 카드) */
  approvals: { count: number; latest: string | null };
}

export interface TodayBoard {
  projects: BoardProject[];
  /** 「그 밖」 한 줄. 둘 다 0 이면 null */
  others: BoardOthers | null;
}

/** 일정 출처 — Google 캘린더 / 기록 캘린더(#/records/calendar) */
export type TodayEventSource = "google" | "record";

export interface TodayEvent {
  title: string;
  source: TodayEventSource;
  /** 기록 일정이면 rec_calendar 번호(웹이 기록 캘린더로 잇는다) */
  recordId?: number;
  /** 시작(ISO). 종일이면 날짜 */
  start: string;
  end: string | null;
  allDay: boolean;
  /** 지금 하는 중 */
  now: boolean;
  /** 이미 끝남 */
  ended: boolean;
}

export type TodayPart = "strip" | "ladder" | "board" | "events";

export interface TodayView {
  now: string;
  /** 한국 날짜 */
  date: string;
  /** 0 일요일 */
  weekday: number;
  strip: TodayStrip | null;
  ladder: TodayLadder | null;
  board: TodayBoard | null;
  events: TodayEvent[] | null;
  /** 안경 상태 한 줄(들은 것 탭 「지금 듣는 중」 링크가 읽는다 — 모모 계약 그대로). 안경 서비스가 없으면 null */
  g2: G2Brief | null;
  /** null 인 칸의 까닭 */
  errors: Partial<Record<TodayPart, string>>;
}

// ── 바깥 입구(좁게, 부를 때 찾음) ─────────────────────────────

export interface TodayDeps {
  now: () => number;
  /** 리듬 시각(kv) — 띠가 아침인지 저녁인지 */
  repo: Pick<Repo, "getKv">;
  /** get(id) 는 아침 제안의 누른 표시(todoId)를 부를 때마다 새로 읽는 데 쓴다(DB 한 줄) */
  briefings: () => { preview(kind: BriefingKind, day: string): Promise<Briefing>; get?(id: number): Briefing | null } | undefined;
  plan: () => { overview(date?: string): { levels: Record<Level, { period: Period; goals: Goal[] }> } } | undefined;
  todos: () => { listToday(o?: { date?: string }): Todo[] } | undefined;
  candidates: () => { pendingCount(): number; list(o?: { status?: "pending"; limit?: number }): { id: number; kind: string; text: string }[] } | undefined;
  gaps?: ((day: string) => { app: string; label: string }[]) | undefined;
  /** 답하지 않은 물음(O-65 D) — 띠를 부를 때마다 새로 */
  questions?: (() => MissedQuestion[]) | undefined;
  projects: () => { list(): Promise<ProjectBoard> } | undefined;
  /** 프로젝트 회의록(MeetingWatcher.projectNotes) */
  notes?: ((projectId: string) => { live: boolean; pending: number }[]) | undefined;
  /** 프로젝트별 하는 중 맡긴 일 수(TaskService.runningByProject) */
  asideRunning?: (() => Map<string, number>) | undefined;
  /** 「그 밖」 맡긴 일(TaskService.othersLine) */
  asideOthers?: ((since: string) => { total: number; running: number; failed: number; latest: { title: string } | null }) | undefined;
  /** 기다리는 승인 카드 */
  approvals?: (() => Approval[]) | undefined;
  /** 캘린더(읽기만). 못 읽으면 throw */
  events?: ((timeMin: string, timeMax: string, max: number) => Promise<CalItem[]>) | undefined;
  /** 기록 캘린더(rec_calendar) 중 그날(한국)에 걸칠 수 있는 줄 — 시작일이 그날 이하인 것(반복·기간 펼침은 여기서). DB 라 받아 두지 않고 부를 때마다 */
  recordEvents?: ((day: string) => RecordEventRow[]) | undefined;
  /** 느린 칸을 기다리는 최대 시간(기본 3초) */
  timeoutMs?: number;
  /** 안경: 지금 붙은 기기와 오늘 대화 수 */
  g2?: (() => { live: G2Live | undefined; talksToday: number }) | undefined;
}

export interface G2Brief {
  /** 듣는 중 / 잠시 멈춤 / 연결됨·소리 없음 / 연결 안 됨 */
  state: "listening" | "paused" | "quiet" | "off";
  battery: number | null;
  /** 오늘 대화 수 */
  talksToday: number;
}

type G2Live = { lastFrameAt: string | null; stat: { micOn?: boolean; battery?: number } | null };

/** 안경 상태 한 줄(모모 today.ts g2Brief 그대로: 마이크 꺼짐 = 멈춤, 30초 안에 소리 = 듣는 중) */
export function g2Brief(live: G2Live | undefined, talksToday: number, now: number): G2Brief {
  const battery = typeof live?.stat?.battery === "number" ? live.stat.battery : null;
  if (!live) return { state: "off", battery: null, talksToday };
  if (live.stat?.micOn === false) return { state: "paused", battery, talksToday };
  const recent = !!live.lastFrameAt && now - Date.parse(live.lastFrameAt) < 30_000;
  return { state: recent ? "listening" : "quiet", battery, talksToday };
}

/** 기록 캘린더 줄·펼침은 records/calendar-items.ts 한 곳(G2-1 — 브리핑·일정 전 준비와 같은 셈) */
export { recordCalItems, type RecordEventRow } from "../records/calendar-items.ts";

/** Google 일정 모양 + 출처(기록 일정만 붙음) — calEvents 거르기·차례를 Google 과 함께 쓴다 */
export type TodayCalItem = RecordCalItem;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** 띠 받아 둔 값 ttl — 미리 보기 자체는 2분(PREVIEW_TTL_MS)마다 다시 만든다 */
export const STRIP_TTL_MS = 30_000;
/** 보고판 받아 둔 값 ttl — 세션 상태는 자주 바뀌므로 짧게(그 사이엔 받아 둔 값을 먼저 주고 뒤에서 받음) */
export const BOARD_TTL_MS = 10_000;
/** 일정 ttl(모모와 같은 5분, 실패는 1분 뒤 다시) */
export const EVENTS_TTL_MS = 5 * 60_000;
export const EVENTS_RETRY_MS = 60_000;
/** 「그 밖」 맡긴 일은 이만큼 안에 바뀐 것(+ 하는 중) */
export const OTHERS_WINDOW_MS = 24 * 3600_000;
/** 저녁 띠에 보일 후보 수 상한 */
export const STRIP_CANDIDATES_MAX = 20;

/** 그날(한국)의 요일(0 일요일) */
export const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

/** 띠 차례: 정리 시각 전이면 아침 브리핑, 그 뒤면 저녁 정리(U30 /api/today/strip 과 같은 기준) */
export function stripKind(now: number, repo: TodayDeps["repo"]): BriefingKind {
  const day = kstDay(now);
  const wrapAt = rhythmAt("wrap", day, readRhythm(repo));
  return wrapAt !== null && now >= wrapAt ? "evening" : "morning";
}

/** 목표가 닿았나(셀 수 있으면 achieved, 체크면 done, 상태 done) */
const reachedGoal = (g: Goal) => g.status === "done" || (g.progress.kind === "count" ? g.progress.achieved : g.progress.done);
const progressText = (g: Goal) => (g.progress.kind === "count" ? g.progress.text : g.progress.done ? tr("coreNotify.goalDone") : tr("coreNotify.goalUnchecked"));

/** 사다리 층(연 → 월 → 주) */
export function ladderLevels(levels: Record<Level, { period: Period; goals: Goal[] }>): LadderLevel[] {
  return LEVELS.map((l) => {
    const { period, goals } = levels[l];
    return {
      level: l,
      label: LEVEL_LABEL[l],
      period,
      count: goals.length,
      reached: goals.filter(reachedGoal).length,
      goals: goals.map((g) => ({ id: g.id, text: g.text, progress: progressText(g), done: reachedGoal(g) })),
    };
  });
}

/** 오늘(한국) 일정: 오늘에 걸친 것 모두(지난 것 포함), 시작 순 — 거르기는 안경·모모와 같은 calendar-pick */
export function todayEvents(items: TodayCalItem[], now: number): TodayEvent[] {
  const today = kstDay(now);
  const from = zonedMs(today);
  const to = zonedMs(addDays(today, 1));
  return calEvents(items, now)
    .filter((x) => x.s < to && x.e > from)
    .sort(byTime)
    .map((x) => ({
      title: x.title,
      source: x.item.source ?? "google",
      ...(x.item.recordId !== undefined ? { recordId: x.item.recordId } : {}),
      start: x.start,
      end: x.end,
      allDay: x.allDay,
      now: x.now,
      ended: x.ended,
    }));
}

/** 세션에 묶인 카드인가(Claude Code 권한·질문 카드는 host·sessionId 를 싣는다 — 그 세션 줄이 승인 기다림으로 보인다) */
const sessionBound = (a: Approval) => {
  if (a.source !== "cc") return false;
  const p = a.payload as { host?: unknown; sessionId?: unknown } | null;
  return typeof p?.host === "string" && typeof p.sessionId === "string";
};

export function boardOf(b: ProjectBoard, d: Pick<TodayDeps, "notes" | "asideRunning">): BoardProject[] {
  const running = (() => {
    try {
      return d.asideRunning?.() ?? new Map<string, number>();
    } catch {
      return new Map<string, number>();
    }
  })();
  return b.projects.map((p) => {
    let notes: BoardProject["notes"] = null;
    try {
      const ns = d.notes?.(p.id) ?? [];
      if (ns.length) notes = { count: ns.length, live: ns.some((n) => n.live), pending: ns.reduce((s, n) => s + n.pending, 0) };
    } catch {
      notes = null;
    }
    return {
      id: p.id,
      name: p.name,
      approvals: p.approvals,
      folded: p.folded,
      doing: p.doing,
      summary: p.summary?.lines[0] ?? null,
      notes,
      asideRunning: running.get(p.id) ?? 0,
      sessions: p.sessions.map((s) => ({ host: s.host, sessionId: s.sessionId, name: s.name, state: s.state })),
    };
  });
}

export class TodayService {
  private readonly d: TodayDeps;
  private readonly timeoutMs: number;
  /** 띠 칸: 종류·날짜마다 하나(바꾸기 단추로 오가도 받아 둔 값을 버리지 않게). 날이 바뀌면 비운다 */
  private readonly strips = new Map<string, Slot<Briefing>>();
  private readonly board: Slot<ProjectBoard>;
  private readonly events: Slot<CalItem[]>;
  private eventsFn: TodayDeps["events"];

  constructor(d: TodayDeps) {
    this.d = d;
    this.eventsFn = d.events;
    const now = d.now;
    this.timeoutMs = d.timeoutMs ?? 3000;
    this.board = new Slot({ ttlMs: BOARD_TTL_MS, retryMs: BOARD_TTL_MS, timeoutMs: this.timeoutMs, now, get slow() { return tr("coreNotify.todayBoardSlow"); } }, async () => {
      const p = d.projects();
      if (!p) throw new Error(tr("coreNotify.todayNoProjects"));
      return p.list();
    });
    // 받는 범위는 부를 때의 오늘(한국 0시 ~ 다음 날 0시). 받은 목록으로 부를 때마다 다시 고르므로 끝남 표시는 5분 받기를 기다리지 않는다
    this.events = new Slot({ ttlMs: EVENTS_TTL_MS, retryMs: EVENTS_RETRY_MS, timeoutMs: this.timeoutMs, now, get slow() { return tr("coreNotify.todayGoogleSlow"); } }, async () => {
      if (!this.eventsFn) throw new Error(tr("coreNotify.todayNoGoogle"));
      const day = kstDay(now());
      const from = new Date(zonedMs(day)).toISOString();
      const to = new Date(zonedMs(addDays(day, 1))).toISOString();
      return this.eventsFn(from, to, EVENTS_FETCH_MAX);
    });
  }

  /** 캘린더 바꾸기(시험·Google 모듈이 늦게 붙을 때) */
  setEvents(f: TodayDeps["events"]): void {
    this.eventsFn = f;
    this.events.expire();
  }

  private stripSlot(kind: BriefingKind, day: string): Slot<Briefing> {
    const key = `${kind}:${day}`;
    let slot = this.strips.get(key);
    if (!slot) {
      for (const k of this.strips.keys()) if (!k.endsWith(`:${day}`)) this.strips.delete(k);
      slot = new Slot({ ttlMs: STRIP_TTL_MS, retryMs: STRIP_TTL_MS, timeoutMs: this.timeoutMs, now: this.d.now, get slow() { return tr("coreNotify.todayStripSlow"); } }, async () => {
        const b = this.d.briefings();
        if (!b) throw new Error(tr("coreNotify.todayNoBriefing"));
        return b.preview(kind, day);
      });
      this.strips.set(key, slot);
    }
    return slot;
  }

  /** 띠: 받아 둔 브리핑 + 저녁이면 남은 후보·기록 빈 곳을 지금 값으로 */
  private stripOf(b: Briefing, day: string, auto: BriefingKind): TodayStrip {
    const out: TodayStrip = {
      kind: b.kind,
      auto,
      date: b.date,
      id: b.id,
      title: b.title,
      // 규칙 글의 놓친 알림 줄은 띠의 「놓친 알림」 묶음이 따로 그린다(같은 말 두 번 없음)
      body: b.by === "rules" && b.material.missed ? withoutLines(b.body, missedRules(b.material.missed)) : b.body,
      by: b.by,
      final: b.final,
      suggestions: b.kind === "morning" ? this.freshSuggestions(b) : [],
      reached: [],
      notReached: [],
      candidates: { count: 0, items: [] },
      gaps: [],
      review: null,
      missed: null,
    };
    const missed = b.material.missed;
    let questions = missed?.questions ?? [];
    try {
      if (this.d.questions) questions = this.d.questions();
    } catch {
      /* 받아 둔 값 */
    }
    if (missed || questions.length) out.missed = { total: missed?.total ?? 0, rooms: missed?.rooms ?? [], more: missed?.more ?? 0, questions };
    if (b.material.kind !== "evening") return out;
    const m: EveningMaterial = b.material;
    out.reached = m.reached;
    out.notReached = m.notReached;
    out.review = m.review.slot ? { week: m.review.week, month: m.review.month } : null;
    try {
      const c = this.d.candidates();
      out.candidates = c ? { count: c.pendingCount(), items: c.list({ status: "pending", limit: STRIP_CANDIDATES_MAX }) } : { count: m.candidates.count, items: m.candidates.items };
    } catch {
      out.candidates = { count: m.candidates.count, items: m.candidates.items };
    }
    try {
      out.gaps = this.d.gaps ? this.d.gaps(day).map((g) => ({ app: g.app, label: g.label })) : m.gaps;
    } catch {
      out.gaps = m.gaps;
    }
    return out;
  }

  /** 아침 제안을 DB 에서 새로(누른 제안의 todoId). 못 읽으면 받아 둔 값 */
  private freshSuggestions(b: Briefing): Suggestion[] {
    try {
      const svc = this.d.briefings();
      const now = svc?.get?.(b.id);
      return now && now.kind === b.kind && now.date === b.date ? now.suggestions : b.suggestions;
    } catch {
      return b.suggestions;
    }
  }

  private ladder(day: string): TodayLadder {
    const plan = this.d.plan();
    const todos = this.d.todos();
    const levels = plan ? ladderLevels(plan.overview(day).levels) : [];
    return {
      levels,
      todos: (todos?.listToday({ date: day }) ?? []).map((t) => ({
        id: t.id,
        title: t.title,
        overdue: t.overdue,
        dueDate: t.dueDate,
        dueTime: t.dueTime,
        goalId: t.goalId,
        projectId: t.projectId,
        projectName: t.projectName,
      })),
      candidates: this.d.candidates()?.pendingCount() ?? 0,
    };
  }

  /** 「그 밖」: 프로젝트 없는 맡긴 일 + 보고판 세션 줄로 안 보이는 기다리는 확인 카드.
   *  세션 카드라도 그 세션이 어느 프로젝트에도 없으면(프로젝트 없는 폴더) 보고판에 안 보이므로 여기서 센다. */
  private others(now: number, projects: BoardProject[]): BoardOthers | null {
    const shown = new Set(projects.flatMap((p) => p.sessions.map((s) => `${s.host}\u0000${s.sessionId}`)));
    const onBoard = (a: Approval) => {
      if (!sessionBound(a)) return false;
      const p = a.payload as { host: string; sessionId: string };
      return shown.has(`${p.host}\u0000${p.sessionId}`);
    };
    let aside: BoardOthers["aside"] = { total: 0, running: 0, failed: 0, latest: null };
    try {
      const a = this.d.asideOthers?.(new Date(now - OTHERS_WINDOW_MS).toISOString());
      if (a) aside = { total: a.total, running: a.running, failed: a.failed, latest: a.latest?.title ?? null };
    } catch {
      /* 그 칸만 비움 */
    }
    let approvals: BoardOthers["approvals"] = { count: 0, latest: null };
    try {
      const loose = (this.d.approvals?.() ?? []).filter((a) => a.status === "pending" && !onBoard(a));
      approvals = { count: loose.length, latest: loose[0]?.summary ?? null };
    } catch {
      /* 그 칸만 비움 */
    }
    return aside.total || approvals.count ? { aside, approvals } : null;
  }

  /** o.strip: 바꾸기 단추로 고른 띠(저녁 정리 미리 보기 · 아침 브리핑). 없으면 정리 시각 기준 — 미리 보기는 확정본을 만들거나 덮지 않는다(U31 preview) */
  async get(o: { strip?: BriefingKind } = {}): Promise<TodayView> {
    const t = this.d.now();
    const day = kstDay(t);
    const errors: TodayView["errors"] = {};
    const auto = stripKind(t, this.d.repo);
    const kind = o.strip ?? auto;
    const [strip, board, events] = await Promise.all([this.stripSlot(kind, day).get(), this.board.get(), this.events.get()]);

    let stripView: TodayStrip | null = null;
    if (strip.value) stripView = this.stripOf(strip.value, day, auto);
    else errors.strip = strip.error ?? tr("coreNotify.todayStripPending");

    let ladder: TodayLadder | null = null;
    try {
      ladder = this.ladder(day);
    } catch (e) {
      errors.ladder = message(e);
    }

    let boardView: TodayBoard | null = null;
    if (board.value) {
      const projects = boardOf(board.value, this.d);
      boardView = { projects, others: this.others(t, projects) };
    }
    else errors.board = board.error ?? tr("coreNotify.todayBoardPending");

    // 기록 일정은 Google 과 따로: Google 을 못 읽어도(미연결·늦음) 기록에 적은 일정은 보인다. 둘 다 없으면 null(못 읽음) 그대로
    let records: TodayCalItem[] = [];
    try {
      records = this.d.recordEvents ? recordCalItems(this.d.recordEvents(day), day) : [];
    } catch {
      records = [];
    }
    let eventsView: TodayEvent[] | null = null;
    if (events.value) eventsView = todayEvents([...events.value, ...records], t);
    else {
      errors.events = events.error ?? tr("coreNotify.todayEventsPending");
      if (records.length) eventsView = todayEvents(records, t);
    }

    let g2: G2Brief | null = null;
    try {
      if (this.d.g2) {
        const x = this.d.g2();
        g2 = g2Brief(x.live, x.talksToday, t);
      }
    } catch {
      g2 = null;
    }

    return { now: new Date(t).toISOString(), date: day, weekday: weekdayOf(day), strip: stripView, ladder, board: boardView, events: eventsView, g2, errors };
  }
}
