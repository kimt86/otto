// 오늘 탭 모듈(U35a): /api/today 한 장 — 띠(브리핑·정리)·사다리(계획·할 일·후보 수)·보고판(프로젝트·회의록·맡긴 일·「그 밖」)·오늘 일정(Google + 기록 캘린더 — G1-2).
// 재료 서비스(briefings·plan·todos·candidates·records·projects·meetings·aside·google)는 부를 때 찾는다 — 없으면 그 칸만 빈다.
// 읽기만 한다(쓰기는 각 모듈 API). 뒤 작업 없음. 그 모듈들 뒤에 등록한다.
import { todayRoutes } from "../api/today.ts";
import type { OttoModule } from "../core.ts";
import { kstDay } from "../notify/policy.ts";
import { recordEventRows } from "../records/calendar-items.ts";
import { TodayService } from "../today/service.ts";
import { t } from "../i18n.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** 오늘 탭 한 장(U35a) */
    today: TodayService;
  }
}

export function createTodayModule(o: { timeoutMs?: number } = {}): OttoModule {
  let svc: TodayService | null = null;
  return {
    name: "today",
    setup(ctx) {
      const { services, repo } = ctx;
      svc = new TodayService({
        now: ctx.now,
        repo,
        briefings: () => services.get("briefings"),
        plan: () => services.get("plan"),
        todos: () => services.get("todos"),
        candidates: () => services.get("candidates"),
        gaps: (day) => services.get("records")?.gaps(day) ?? [],
        questions: () => services.get("notify_reads")?.openQuestions() ?? [],
        projects: () => services.get("projects"),
        notes: (id) => services.get("meetings")?.projectNotes(id) ?? [],
        asideRunning: () => services.get("aside")?.runningByProject() ?? new Map<string, number>(),
        asideOthers: (since) => services.get("aside")?.othersLine(since) ?? { total: 0, running: 0, failed: 0, latest: null },
        approvals: () => repo.listApprovals({ status: "pending", limit: 50 }),
        events: async (from, to, max) => {
          const g = services.get("google");
          if (!g) throw new Error(t("coreApi.noGoogle"));
          return g.events(from, to, max);
        },
        // 기록 캘린더(rec_calendar): 시작일이 오늘 이하인 줄(최근 5000) — 펼침은 records/calendar-items.ts(G1-2·G2-1 한 곳)
        recordEvents: (day) => recordEventRows(services, day),
        g2: () => {
          const g = services.get("g2");
          if (!g) throw new Error(t("coreApi.noGlasses"));
          return { live: g.status().live[0], talksToday: g.listConversations(kstDay(ctx.now())).length };
        },
        ...(o.timeoutMs !== undefined ? { timeoutMs: o.timeoutMs } : {}),
      });
      services.provide("today", svc);
    },
    routes: {
      web() {
        return todayRoutes(svc!);
      },
    },
  };
}

export const todayModule = createTodayModule();
