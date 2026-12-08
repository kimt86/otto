// 계획 모듈(U26): 목표·인생 계획 저장소를 서비스 "plan" 으로 내주고 /api/plan 을 붙인다.
// - 세는 법 source 는 기록(records — 운동·가계부·일기·독서), 영상 글(videos.countPosts), 할 일(todos 표)에서 센다 — 그 모듈들 뒤에 등록한다.
// - 할 일 권하기(U21)의 목표 출처를 이 저장소의 진행 중 목표로 바꿔 끼운다.
// - 버스 projects.updated(create·session·rename)를 구독해 새 프로젝트에 목표 태그를 권한다(버스 구독은 타이머·바깥 호출이 아니라
//   OTTO_BACKGROUND=off 에서도 돈다 — projects 모듈과 같은 규칙).
// 돌아보기(U32)·인터뷰(U33)·브리핑(U31)·계획 탭(U36)은 "plan" 서비스를 쓴다.
import { planRoutes } from "../api/plan.ts";
import type { OttoModule } from "../core.ts";
import { PlanStore } from "../plan/store.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** 계획(U26) — 목표·세는 법·진척·상한·인생 층·프로젝트 목표 태그 권함 */
    plan: PlanStore;
  }
}

export function createPlanModule(): OttoModule {
  let unsubscribe: (() => void) | null = null;
  return {
    name: "plan",
    setup(ctx) {
      const { services } = ctx;
      if (!services.get("records")) throw new Error("plan 모듈은 records 모듈 뒤에 와야 한다");
      const store = new PlanStore({
        repo: ctx.repo,
        bus: ctx.bus,
        records: () => services.get("records"),
        countPosts: () => {
          const v = services.get("videos");
          return v ? (from: string, to: string) => v.countPosts(from, to) : undefined;
        },
        projects: () => services.get("projects"),
      });
      services.get("todos")?.setGoalSource(() => store.activeGoals());
      unsubscribe = store.attachBus(ctx.bus, ctx.log);
      services.provide("plan", store);
    },
    routes: {
      web(ctx) {
        return planRoutes(ctx.services.get("plan")!);
      },
    },
    close() {
      unsubscribe?.();
      unsubscribe = null;
    },
  };
}

export const planModule = createPlanModule();
