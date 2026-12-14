// 주 중반 점검(U32, docs/migration.md §3.8 「수요일(기본 12:00)에 늦어지는 주 목표가 있으면 한 번」, O-18).
//  - U30 스케줄러가 수요일 kv rhythm.midweek 시각에 초안 제공자 draft/compose("midweek") 를 부른다. 이 판단이 그 초안이다.
//  - 늦음 = 셀 수 있는 이상(atLeast) 주 목표의 기대 진척(목표 × 지난 주 비율 — 월요일 0시부터 지금까지 / 7일)보다 1 이상 모자람.
//    이하(atMost) 목표는 이미 넘었으면 늦음. 셀 수 없는(체크) 목표는 기대 진척이 없어 보지 않는다.
//  - 한 주에 한 번: 그 주에 midweek 알림이 이미 있으면(상한에 걸려 미뤄진 것 포함) null. 하루 상한(suggest·midweek)은 엔진이 센다.
//  - 글은 규칙 글(모델 없음) — 늦어지는 목표 3개까지.
import { zonedMs } from "@otto/shared/tz";
import type { Repo } from "../db/repo.ts";
import { t } from "../i18n.ts";
import type { RhythmDraft } from "../notify/drafts.ts";
import type { Goal } from "../plan/store.ts";
import { periodOf } from "../plan/period.ts";

export const WEEK_MS = 7 * 86_400_000;

export interface MidweekGoalPort {
  list(o?: { level?: "week" | "month" | "year"; date?: string }): Goal[];
}

export interface LateGoal {
  id: string;
  text: string;
  progress: string;
  current: number;
  target: number;
  /** 지금쯤 기대 값(소수) */
  expected: number;
  /** atMost 목표가 이미 넘음 */
  over: boolean;
}

/** 그 날이 든 주(월 0시, 주인 시간대)부터 now 까지 지난 비율(0~1) */
export function weekFraction(day: string, now: number): number {
  const start = zonedMs(periodOf("week", day).start);
  return Math.min(1, Math.max(0, (now - start) / WEEK_MS));
}

/** 늦어지는 주 목표(진행 중 active 만) */
export function lateGoals(goals: Goal[], fraction: number): LateGoal[] {
  const out: LateGoal[] = [];
  for (const g of goals) {
    if (g.status !== "active" || g.progress.kind !== "count") continue;
    const p = g.progress;
    if (p.current === null) continue;
    const expected = p.target * fraction;
    if (p.direction === "atMost") {
      if (p.over) out.push({ id: g.id, text: g.text, progress: p.text, current: p.current, target: p.target, expected, over: true });
      continue;
    }
    if (p.achieved) continue;
    if (expected - p.current >= 1) out.push({ id: g.id, text: g.text, progress: p.text, current: p.current, target: p.target, expected, over: false });
  }
  return out;
}

export class MidweekCheck {
  private readonly d: { repo: Repo; now: () => number; goals: () => MidweekGoalPort | undefined };

  constructor(d: MidweekCheck["d"]) {
    this.d = d;
  }

  /** 그 주에 이미 midweek 알림이 있나(낸 것·미뤄진 것 모두) */
  sentThisWeek(day: string): boolean {
    const w = periodOf("week", day);
    return !!this.d.repo.db.prepare("SELECT 1 FROM notifications WHERE kind = 'midweek' AND day >= ? AND day <= ? LIMIT 1").get(w.start, w.end);
  }

  late(day: string): LateGoal[] {
    const goals = this.d.goals();
    if (!goals) return [];
    return lateGoals(goals.list({ level: "week", date: day }), weekFraction(day, this.d.now()));
  }

  /** 초안: 늦은 목표가 없거나 이번 주에 이미 냈으면 null */
  draft(day: string): RhythmDraft | null {
    if (this.sentThisWeek(day)) return null;
    const late = this.late(day);
    if (!late.length) return null;
    const lines = late.slice(0, 3).map((g) =>
      g.over ? t("coreNotify.midweekOver", { goal: g.text, progress: g.progress }) : t("coreNotify.midweekLate", { goal: g.text, progress: g.progress, expected: Math.floor(g.expected) }),
    );
    const more = late.length > 3 ? t("coreNotify.midweekMore", { count: late.length - 3 }) : "";
    return {
      title: t("coreNotify.rhythmMidweek"),
      body: t("coreNotify.midweekBody", { lines: lines.join(" "), more }),
      items: late.map((g) => g.text),
      briefing: { kind: "midweek", late },
    };
  }
}
