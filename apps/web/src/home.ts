// 모모 화면에 쓰는 계산(순수 함수): 날짜 글, 다가오는 일정(한눈에), 안 읽은 보고, 브리핑 줄. (새 대화 첫 화면의 오늘 한 줄·카드 셋은 2026-11-12 홈과 합치며 없앰 — home-lines.ts)
// 시각은 모두 한국 시각으로 보인다.
import { wallClock } from "@otto/shared/tz";
import type { Message } from "./api.ts";
import { t } from "./i18n.ts";
import { monthParam, weekdayLong, weekdayShort } from "./today/dates.ts";

const kst = (ms: number) => wallClock(ms);
const kstDate = (ms: number) => kst(ms).toISOString().slice(0, 10);

/** "10월 20일 화요일" */
export function dateLabel(now: number): string {
  const d = kst(now);
  return t("today.dateLong", { m: monthParam(d.getUTCMonth() + 1), d: d.getUTCDate(), wd: weekdayLong(d.getUTCDay()) });
}

type EventSpan = { start: string; end: string | null; allDay: boolean };
const nextDay = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** 끝났나: 시간 일정은 끝 시각(없으면 시작), 종일은 끝 날짜(없으면 다음 날)가 오늘 이하 — core calendar-pick.ts 와 같은 기준 */
export function eventEnded(e: EventSpan, now: number): boolean {
  return e.allDay ? (e.end ?? nextDay(e.start)) <= kstDate(now) : Date.parse(e.end ?? e.start) <= now;
}

/**
 * 「다가오는 일정」 칸(홈 4, 한눈에 5): core 가 고른 차례(안경과 같음) 그대로 앞 n개 + 「외 N건」 수.
 * 열어 둔 채 끝난 일정은 다음 받기(1분)를 기다리지 않고 뺀다(now 는 30초마다). extra 는 core 가 목록에 못 담은 수(옛 core 는 없음).
 */
export function upcomingRows<T extends EventSpan>(events: T[], extra: number | undefined, now: number, n: number): { rows: T[]; more: number } {
  const live = events.filter((e) => !eventEnded(e, now));
  return { rows: live.slice(0, n), more: Math.max(0, live.length - n) + (extra ?? 0) };
}

/** 홈 미리보기용 한 줄 글: 코드 블록은 [코드], 마크다운 기호·링크 주소는 빼고 공백은 하나로 */
export function plain(md: string): string {
  return md
    .replace(/```[\s\S]*?(```|$)/g, ` ${t("today.codeTag")} `)
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/(\*\*|__|~~)/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** 안 읽은 모모 보고 수: seenAt(마지막으로 대화를 본 메시지 시각) 뒤의 보고. seenAt 이 없으면 0(처음 쓰는 기기) */
export function unreadReports(messages: Pick<Message, "role" | "meta" | "createdAt">[], seenAt: string | null): number {
  if (!seenAt) return 0;
  return messages.filter((m) => m.role === "assistant" && m.meta?.report && m.createdAt > seenAt).length;
}

// ── 모모 탭(2026-10-23): 머리 요약·할 일 전체·프로젝트 진행·브리핑 ──

/** 머리 요약의 짧은 날짜: "10월 20일 (화)" */
export function dateShort(now: number): string {
  const d = kst(now);
  return t("today.dateShort", { m: monthParam(d.getUTCMonth() + 1), d: d.getUTCDate(), wd: weekdayShort(d.getUTCDay()) });
}

/**
 * 브리핑 본문(계약: 줄마다 `**라벨** 한 줄`) → 줄 목록. 라벨 없는 줄은 label null.
 * 라벨 줄이 하나도 없으면 null(마크다운으로 그대로 그린다 — 모양이 다른 옛 보고·사람이 고친 글).
 */
export function briefingRows(content: string): { label: string | null; text: string }[] | null {
  const rows = content
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const m = l.match(/^(?:[-*•]\s+)?\*\*(.+?)\*\*\s*[:：·—-]?\s*(.*)$/);
      return m ? { label: m[1]!.trim(), text: plain(m[2]!) } : { label: null, text: plain(l) };
    });
  return rows.some((r) => r.label) ? rows : null;
}
