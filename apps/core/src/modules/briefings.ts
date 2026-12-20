// 아침 브리핑·저녁 정리 모듈(U31): 브리핑 서비스를 만들어
//  - rhythm 스케줄러의 초안 제공자로 끼운다(오늘 띠 /api/today/strip 과 정한 시각 알림이 이것을 따른다),
//  - /api/otto/briefing(「바로 한 번」, U04 BriefingPort)에 잇고,
//  - /api/briefings(제안 누르기)를 붙인다.
// 재료 출처(todos·plan·google·projects·cc·candidates·records·알림 엔진)는 부를 때 찾는다 — 없으면 그 칸만 빈다.
// 일정은 Google + 기록 캘린더(rec_calendar) 오늘 번을 시작 순으로 합친다(G2-1 dayEventLines).
// 글쓴이는 agent 서비스가 있으면 코치 턴(CoachTurnWriter), 없으면 규칙 글. 런타임은 처음 쓸 때 만든다(setup 에서 agent.core() 금지 — NOTES).
// rhythm 모듈 뒤에 등록한다(setup 에서 rhythm 서비스에 제공자를 넣음).
import { localHm, zonedMs } from "@otto/shared/tz";
import { sessionDisplayName } from "@otto/shared";
import { briefingRoutes } from "../api/briefings.ts";
import type { OttoModule } from "../core.ts";
import type { CalItem } from "../calendar-pick.ts";
import { byStart, recordCalItems, recordEventRows, type RecordCalItem } from "../records/calendar-items.ts";
import { BriefingService, type EventLine } from "../rhythm/briefing.ts";
import { addDays, readRhythm, rhythmAt } from "../notify/policy.ts";
import { CoachTurnWriter } from "../rhythm/coach-writer.ts";
import { hasBrain } from "../brain/router.ts";
import { t as tr } from "../i18n.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** 아침 브리핑·저녁 정리(U31) — 오늘 탭(U35a)·돌아보기(U32)가 쓴다 */
    briefings: BriefingService;
  }
}

/** Google 일정 시각 → 한국 HH:MM(종일이면 null) */
export function kstHhmm(t: { date?: string | null | undefined; dateTime?: string | null | undefined } | undefined): string | null {
  if (!t?.dateTime) return null;
  const ms = Date.parse(t.dateTime);
  if (Number.isNaN(ms)) return null;
  return localHm(ms);
}

export function eventLines(items: CalItem[]): EventLine[] {
  return items
    .filter((e) => e.status !== "cancelled")
    .map((e) => ({ start: kstHhmm(e.start), end: kstHhmm(e.end), title: (e.summary ?? "").trim() || tr("coreApi.untitled") }));
}

/** 그날(한국) 0시~다음 날 0시 */
const dayRange = (day: string) => {
  const from = zonedMs(day);
  return { from: new Date(from).toISOString(), to: new Date(from + 86_400_000).toISOString() };
};

/**
 * 아침 브리핑 일정(G2-1): Google 그날 일정 + 기록 캘린더 그날 번(records/calendar-items — 오늘 탭과 같은 펼침)을 시작 순으로.
 * Google 이 없거나 못 읽어도 기록 일정이 있으면 그 목록. 둘 다 없을 때만 Google 오류를 그대로 던진다(→ 「일정을 못 읽었어요」),
 * Google 을 읽었는데 둘 다 비면 빈 목록(→ 「오늘 일정이 없어요」).
 */
export async function dayEventLines(
  day: string,
  src: { google: ((timeMin: string, timeMax: string, max: number) => Promise<CalItem[]>) | null; records: (day: string) => RecordCalItem[] },
): Promise<EventLine[]> {
  let records: RecordCalItem[] = [];
  try {
    records = src.records(day);
  } catch {
    records = [];
  }
  let google: CalItem[];
  try {
    // i18n-ignore — 내부 오류 — 브리핑 재료 쪽 로그
    if (!src.google) throw new Error("Google 연결 없음");
    const { from, to } = dayRange(day);
    google = await src.google(from, to, 20);
  } catch (e) {
    if (!records.length) throw e;
    google = [];
  }
  return eventLines(byStart<CalItem>([...google, ...records]));
}

export function createBriefingsModule(): OttoModule {
  let svc: BriefingService | null = null;
  return {
    name: "briefings",
    setup(ctx) {
      const { services, repo } = ctx;
      const rhythm = services.get("rhythm");
      // i18n-ignore — 모듈 차례 불변식(로그)
      if (!rhythm) throw new Error("briefings 모듈은 rhythm 모듈 뒤에 와야 한다");
      const googleEvents = () => {
        const g = services.get("google");
        return g ? (a: string, b: string, max: number) => g.events(a, b, max) : null;
      };
      svc = new BriefingService({
        repo,
        now: ctx.now,
        todos: () => services.get("todos"),
        goals: () => services.get("plan"),
        events: (day) => dayEventLines(day, { google: googleEvents(), records: (d) => recordCalItems(recordEventRows(services, d), d) }),
        approvals: () => {
          const p = services.get("projects");
          if (!p) return [];
          const cc = services.get("cc");
          return [...p.approvalsByProject()].map(([id, ss]) => ({
            projectId: id,
            name: p.get(id)?.name ?? id,
            sessions: ss.map((s) => {
              const full = cc?.session(s.host, s.sessionId);
              return full ? cc!.displayName(full) : sessionDisplayName(s);
            }),
          }));
        },
        candidates: () => services.get("candidates"),
        gaps: (day) => services.get("records")?.gaps(day) ?? [],
        // 오늘 iPhone 알림으로 넣은 지출(O-57 N8) — notify-ledger 모듈이 있으면
        notifySpend: (day) => services.get("notify_ledger")?.spentOn(day) ?? null,
        // 놓친 iPhone 알림(O-65 D) — 아침은 어제 정리 시각 뒤, 저녁은 오늘 브리핑 시각 뒤부터 지금까지(notify-reads 모듈이 있으면)
        missed: (kind, day) => {
          const reads = services.get("notify_reads");
          if (!reads) return null;
          const s = readRhythm(repo);
          const from = kind === "morning" ? (rhythmAt("wrap", addDays(day, -1), s) ?? zonedMs(day)) : (rhythmAt("briefing", day, s) ?? zonedMs(day));
          const to = Math.min(ctx.now(), zonedMs(addDays(day, 1)));
          return to > from ? reads.missed(new Date(from).toISOString(), new Date(to).toISOString()) : null;
        },
        // 주제 쪽 물어볼 제안·기록 셈(O-74) — pages 모듈이 뒤에 붙으므로 부를 때 찾는다
        pages: (day) => services.get("pages")?.brief(day) ?? null,
        deferred: (day) => ctx.notify.deferredFor(day),
        // 돌아보기 자리(U32) — reviews 모듈이 뒤에 붙으므로 부를 때 찾는다
        review: (day, which) => services.get("reviews")?.slotFor(day, which) ?? null,
        // 열쇠가 없으면 코치 턴을 열지 않는다(규칙 글) — 시험·열쇠 없는 core 가 SDK 프로세스를 띄우지 않게
        writer: services.get("agent") && hasBrain(ctx.cfg, "chat")
          ? new CoachTurnWriter({
              repo,
              line: () => {
                const a = services.get("agent");
                if (!a) return null;
                const { runtime, line } = a.core();
                return { runtime, threadId: line.threadId };
              },
            })
          : null,
        log: ctx.log,
      });
      rhythm.setDraftProvider(svc);
      services.provide("briefings", svc);
      services.provide("otto.briefing", { request: () => svc!.request() });
    },
    routes: {
      web() {
        return briefingRoutes(svc!);
      },
    },
  };
}

export const briefingsModule = createBriefingsModule();
