// 아침 브리핑·저녁 정리 모듈(U31): 브리핑 서비스를 만들어
//  - rhythm 스케줄러의 초안 제공자로 끼운다(오늘 띠 /api/today/strip 과 정한 시각 알림이 이것을 따른다),
//  - /api/otto/briefing(「바로 한 번」, U04 BriefingPort)에 잇고,
//  - /api/briefings(제안 누르기)를 붙인다.
// 재료 출처(todos·plan·google·projects·cc·candidates·records·알림 엔진)는 부를 때 찾는다 — 없으면 그 칸만 빈다.
// 글쓴이는 agent 서비스가 있으면 코치 턴(CoachTurnWriter), 없으면 규칙 글. 런타임은 처음 쓸 때 만든다(setup 에서 agent.core() 금지 — NOTES).
// rhythm 모듈 뒤에 등록한다(setup 에서 rhythm 서비스에 제공자를 넣음).
import { sessionDisplayName } from "@otto/shared";
import type { CalendarEvent } from "@otto/connector-google";
import { briefingRoutes } from "../api/briefings.ts";
import type { OttoModule } from "../core.ts";
import { KST_MS } from "../notify/policy.ts";
import { BriefingService, type EventLine } from "../rhythm/briefing.ts";
import { CoachTurnWriter } from "../rhythm/coach-writer.ts";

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
  return new Date(ms + KST_MS).toISOString().slice(11, 16);
}

export function eventLines(items: CalendarEvent[]): EventLine[] {
  return items
    .filter((e) => e.status !== "cancelled")
    .map((e) => ({ start: kstHhmm(e.start), end: kstHhmm(e.end), title: (e.summary ?? "").trim() || "(제목 없음)" }));
}

export function createBriefingsModule(): OttoModule {
  let svc: BriefingService | null = null;
  return {
    name: "briefings",
    setup(ctx) {
      const { services, repo } = ctx;
      const rhythm = services.get("rhythm");
      if (!rhythm) throw new Error("briefings 모듈은 rhythm 모듈 뒤에 와야 한다");
      const google = () => services.get("google");
      svc = new BriefingService({
        repo,
        now: ctx.now,
        todos: () => services.get("todos"),
        goals: () => services.get("plan"),
        events: async (day) => {
          const g = google();
          if (!g) throw new Error("Google 연결 없음");
          const from = `${day}T00:00:00+09:00`;
          const to = new Date(Date.parse(from) + 86_400_000).toISOString();
          return eventLines(await g.events(new Date(Date.parse(from)).toISOString(), to, 20));
        },
        myTurn: () => {
          const p = services.get("projects");
          if (!p) return [];
          const cc = services.get("cc");
          return [...p.myTurnByProject()].map(([id, ss]) => ({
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
        deferred: (day) => ctx.notify.deferredFor(day),
        // 돌아보기 자리(U32) — reviews 모듈이 뒤에 붙으므로 부를 때 찾는다
        review: (day, which) => services.get("reviews")?.slotFor(day, which) ?? null,
        // 열쇠가 없으면 코치 턴을 열지 않는다(규칙 글) — 시험·열쇠 없는 core 가 SDK 프로세스를 띄우지 않게
        writer: services.get("agent") && ctx.cfg.claudeOauthToken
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
