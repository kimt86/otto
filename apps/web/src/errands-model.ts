// 심부름(O-31) 순수 함수 — 묶음(확인 필요 → 하는 중 → 끝남), 줄 아래 한 줄, #프로젝트 꼬리표 읽기, 빈 자리 예시.
// 묶음 사실은 core 가 낸다(tasks/errand.ts — state·why·ask·result). 옛 core(state 없음)면 status 로만 가른다.
import { ownerTimeZone } from "@otto/shared/tz";
import { language, t } from "./i18n.ts";
import type { AsideRoutine, ErrandState, TaskChat } from "./api.ts";
import { projectIdOf, splitDispatch } from "./projects/dispatch-model.ts";

/** 묶음 이름 */
export const GROUP_WORD = {
  get check() {
    return t("errands.groupCheck");
  },
  get running() {
    return t("errands.groupRunning");
  },
  get done() {
    return t("errands.groupDone");
  },
};
export type ErrandGroup = keyof typeof GROUP_WORD;

/** 대화 → 심부름 상태(core state 가 없으면 status: 실패는 확인 필요) */
export const errandState = (c: Pick<TaskChat, "status" | "state">): ErrandState => c.state ?? (c.status === "failed" ? "check" : c.status);

/** 열어 보면 확인한 것이 되는가: 실패만. 물음·승인 필요는 Aside 가 답을 기다리므로 답하거나 「확인함」을 눌러야 내려간다 */
export const seenByOpening = (c: Pick<TaskChat, "status" | "state" | "why">): boolean => errandState(c) === "check" && (c.why ?? "failed") === "failed";

/** 대화 → 묶음(멈춤은 끝남 묶음) */
export const groupOf = (c: Pick<TaskChat, "status" | "state">): ErrandGroup => {
  const s = errandState(c);
  return s === "stopped" ? "done" : s;
};

/** 묶음마다 최근 것 먼저(updatedAt — 하는 중은 이번 차례 시작 turnAt) */
export function errandGroups<T extends Pick<TaskChat, "status" | "state" | "updatedAt" | "turnAt">>(chats: T[]): Record<ErrandGroup, T[]> {
  const out: Record<ErrandGroup, T[]> = { check: [], running: [], done: [] };
  for (const c of chats) out[groupOf(c)].push(c);
  const at = (c: T) => c.updatedAt;
  const by = (a: T, b: T) => at(b).localeCompare(at(a));
  out.check.sort(by);
  out.running.sort((a, b) => (b.turnAt ?? b.updatedAt).localeCompare(a.turnAt ?? a.updatedAt));
  out.done.sort(by);
  return out;
}

/** 고정한 것(O-45)을 떼어 낸다: 고정은 상태와 상관없이 맨 위 한 장에(먼저 고정한 것 먼저 — 자리가 흔들리지 않게), 나머지는 세 묶음으로 */
export function splitPinned<T extends Pick<TaskChat, "pinnedAt">>(chats: T[]): { pinned: T[]; rest: T[] } {
  return {
    pinned: chats.filter((c) => c.pinnedAt).sort((a, b) => a.pinnedAt!.localeCompare(b.pinnedAt!)),
    rest: chats.filter((c) => !c.pinnedAt),
  };
}

// 주인 시간대(기본 Asia/Seoul) — 이름은 옛 그대로
const seoul = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(language() === "en" ? "en-US" : "ko-KR", { timeZone: ownerTimeZone(), ...o }).format(new Date(iso));
/** 루틴 시각: 오늘·내일이면 그 낱말, 아니면 「12월 18일 (금)」 + 08:54 */
export function routineTime(iso: string, now: number): string {
  const day = (t: string) => seoul(t, { year: "numeric", month: "2-digit", day: "2-digit" });
  const d = day(iso);
  const name =
    d === day(new Date(now).toISOString())
      ? t("errands.dayToday")
      : d === day(new Date(now + 86_400_000).toISOString())
        ? t("errands.dayTomorrow")
        : d === day(new Date(now - 86_400_000).toISOString())
          ? t("errands.dayYesterday")
          : seoul(iso, { month: "long", day: "numeric", weekday: "short" });
  return `${name} ${seoul(iso, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}`;
}

/** 루틴 줄의 때 한 줄: 「매주 화요일 08:54 · 다음 내일 08:54」. 쉬는 중이면 다음 없음 */
export function routineWhen(r: Pick<AsideRoutine, "when" | "paused" | "nextAt">, now: number): string {
  return [r.when, !r.paused && r.nextAt ? t("errands.nextAt", { when: routineTime(r.nextAt, now) }) : ""].filter(Boolean).join(" · ");
}

/** 확인 필요 까닭 낱말(줄 오른쪽 상태 낱말) */
export const CHECK_WORD: Record<"failed" | "asks" | "consent", string> = {
  get failed() {
    return t("errands.whyFailed");
  },
  get asks() {
    return t("errands.whyAsks");
  },
  get consent() {
    return t("errands.whyConsent");
  },
};

/** 줄 아래 한 줄(사실만): 확인 필요 = 물음·실패 까닭, 하는 중 = Aside 의 지금 한 줄, 끝남 = 결과 한 줄(없으면 멈춤·끝남) */
export function errandLine(c: Pick<TaskChat, "status" | "state" | "ask" | "error" | "progress" | "result" | "settled">): string {
  const s = errandState(c);
  if (s === "check") return c.ask ?? c.error ?? t("errands.lineFailed");
  if (s === "running") return c.progress?.trim() || t("errands.lineStarted");
  if (s === "stopped") return t("errands.lineStopped");
  if (c.settled) return c.ask ?? c.error ?? c.result ?? t("errands.lineSeen");
  return c.result ?? t("errands.lineDone");
}

/**
 * 입력 글의 맨 앞 「#프로젝트 …」 꼬리표: 프로젝트 이름과 맞으면 그 id 와 나머지 글. 맞는 프로젝트가 없거나 꼬리표가 없으면 null(글 그대로 보냄).
 * 규칙은 OTTO 줄 「#프로젝트 에 시키기」(dispatch-model.ts splitDispatch — 이름을 길게 맞춤)와 같다.
 */
export function errandTag(text: string, projects: { id: string; name: string; archivedAt: string | null }[]): { projectId: string; name: string; body: string } | null {
  const sp = splitDispatch(
    text,
    projects.map((p) => p.name),
  );
  if (!sp) return null;
  const id = projectIdOf(sp.name, projects);
  if (!id) return null;
  return { projectId: id, name: projects.find((p) => p.id === id)!.name, body: sp.body };
}

/** 빈 자리 예시 세 개(누르면 입력칸에 채움 — 보내지는 않는다) */
export const errandExamples = (): string[] => [t("errands.example1"), t("errands.example2"), t("errands.example3")];

/** 자리 줄 알림 낱말 · 목차 단 한 줄 */
export function errandSummary(n: { check: number; running: number } | null): string {
  if (!n) return "";
  if (n.check) return t("errands.summaryCheck", { count: n.check });
  if (n.running) return t("errands.summaryRunning", { count: n.running });
  return t("errands.summaryQuiet");
}
