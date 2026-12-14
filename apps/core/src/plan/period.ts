// 계획 층 기간 계산(U26): 연·월·주. 날짜는 모두 주인 시간대 날짜(YYYY-MM-DD) — 여기 셈은 날짜 글만 다룬다.
// 주는 월요일~일요일(운동 weekCount·영상 글 편수와 같은 규칙 — records/workout.ts weekRange).
import { t } from "../i18n.ts";
import { kstDate, weekRange } from "../records/workout.ts";

export type Level = "year" | "month" | "week";
export const LEVELS: Level[] = ["year", "month", "week"];

/** 위 층(주 → 월 → 연, 연은 없음) */
export const PARENT_LEVEL: Record<Level, Level | null> = { week: "month", month: "year", year: null };

// 언어는 실행 중에 정해지므로 읽을 때마다 t() — 표 꼴은 그대로(LEVEL_LABEL[l])
export const LEVEL_LABEL: Record<Level, string> = {
  get year() {
    return t("coreWork.planChatLevelYear");
  },
  get month() {
    return t("coreWork.planChatLevelMonth");
  },
  get week() {
    return t("coreWork.planChatLevelWeek");
  },
};

/** 세는 기간 한 줄 설명(「운동 기록 횟수, 월~일, 4번이면 달성」의 가운데) */
export const PERIOD_SPAN: Record<Level, string> = {
  get week() {
    return t("coreWork.planChatSpanWeek");
  },
  get month() {
    return t("coreWork.planChatSpanMonth");
  },
  get year() {
    return t("coreWork.planChatSpanYear");
  },
};

export interface Period {
  start: string;
  end: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function isDay(s: unknown): s is string {
  if (typeof s !== "string" || !DAY.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** 지금의 한국 날짜 */
export function today(now: number = Date.now()): string {
  return kstDate(new Date(now));
}

/** 그 날이 든 층 기간(양 끝 포함) */
export function periodOf(level: Level, date: string): Period {
  if (!isDay(date)) throw new Error(t("coreWork.planChatBadDay"));
  if (level === "week") {
    const w = weekRange(date);
    return { start: w.from, end: w.to };
  }
  const y = Number(date.slice(0, 4));
  if (level === "year") return { start: `${y}-01-01`, end: `${y}-12-31` };
  const m = Number(date.slice(5, 7));
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, "0");
  return { start: `${y}-${mm}-01`, end: `${y}-${mm}-${String(last).padStart(2, "0")}` };
}

/** 두 기간이 하루라도 겹치나 */
export function overlaps(a: Period, b: Period): boolean {
  return a.start <= b.end && b.start <= a.end;
}
