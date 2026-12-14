// 계획 모듈(U26): 목표·인생 계획 저장소를 서비스 "plan" 으로 내주고 /api/plan 을 붙인다.
// - 세는 법 source 는 기록(records — 운동·가계부·일기·독서), 영상 글(videos.countPosts), 할 일(todos 표)에서 센다 — 그 모듈들 뒤에 등록한다.
// - 할 일 권하기(U21)의 목표 출처를 이 저장소의 진행 중 목표로 바꿔 끼운다.
// - 버스 projects.updated(create·session·rename)를 구독해 새 프로젝트에 목표 태그를 권한다(버스 구독은 타이머·바깥 호출이 아니라
//   OTTO_BACKGROUND=off 에서도 돈다 — projects 모듈과 같은 규칙).
// - 계획 인터뷰(U33 → O-26): 서비스 "plan.interview" + /api/plan/interview. 인터뷰어 한 턴은 heavy 등급(opus, 45초 상한) — 열쇠
//   (CLAUDE_CODE_OAUTH_TOKEN)가 있고 시험 모드가 아닐 때만 붙인다. 없으면 대본 길(질문은 늘 나오고 답이 아닌 말은 쓰지 않음).
//   시험은 가짜 InterviewerModel 을 setModel 로 직접 붙인다.
// - 세는 법 light 모델(H2-2, plan/measure-model.ts): 규칙 초안이 못 읽은 목표 문장만 묻는다. 열쇠가 있고 시험 모드가 아닐 때만 붙인다
//   (measureModelFor) — 없으면 규칙 → check. setup 에서는 만들기만 하고 바깥을 부르지 않는다(초안을 청할 때만 호출).
// - 비서 도구 묶음 "plan"(F1-3, plan/tools.ts): 목표 읽기·만들기·고치기·내려놓기. 돌아보기 읽기(review_read)는 reviews 모듈이 이 묶음에 더한다.
// - 계획 처음부터 다시 · 지난 계획(O-41, plan/archive.ts): 서비스 "plan.archive" + /api/plan/reset·/api/plan/archives.
// 돌아보기(U32)·인터뷰 화면(U36)·브리핑(U31)·계획 탭(U36)은 "plan" 서비스를 쓴다.
import { modelFor } from "../agent/models.ts";
import { agentDirs, childEnv } from "../agent/runtime.ts";
import { planRoutes } from "../api/plan.ts";
import { planInterviewRoutes } from "../api/plan-interview.ts";
import { planArchiveRoutes } from "../api/plan-archive.ts";
import type { Config } from "../config.ts";
import type { OttoModule } from "../core.ts";
import type { MeasureModel } from "../plan/measure.ts";
import { sdkMeasureModel } from "../plan/measure-model.ts";
import { PlanInterview } from "../plan/interview.ts";
import { sdkInterviewerModel } from "../plan/interview-model.ts";
import { PlanStore } from "../plan/store.ts";
import { PlanArchive } from "../plan/archive.ts";
import { PLAN_GROUP, PLAN_GUIDE, planTools } from "../plan/tools.ts";
import { hasBrain } from "../brain/router.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** 계획(U26) — 목표·세는 법·진척·상한·인생 층·프로젝트 목표 태그 권함 */
    plan: PlanStore;
    /** 계획 인터뷰(U33) — 묻고 답하기 → 초안 → 확정 */
    "plan.interview": PlanInterview;
    /** 계획 처음부터 다시 · 지난 계획 되살리기(O-41) */
    "plan.archive": PlanArchive;
  }
}

/** 세는 법 모델: 구독 열쇠가 있고 시험 모드가 아닐 때만(classify = light 등급, 20초 상한). 아니면 null */
export function measureModelFor(cfg: Config): MeasureModel | null {
  if (!hasBrain(cfg, "light") || cfg.testMode) return null;
  const dirs = agentDirs(cfg);
  return sdkMeasureModel({ model: modelFor(cfg, "classify"), cwd: dirs.workDir, env: () => childEnv(cfg, dirs.configDir), timeoutMs: 20_000 });
}

export function createPlanModule(): OttoModule {
  let unsubscribe: (() => void) | null = null;
  return {
    name: "plan",
    setup(ctx) {
      const { services } = ctx;
      // i18n-ignore — 모듈 차례 불변식(로그)
      if (!services.get("records")) throw new Error("plan 모듈은 records 모듈 뒤에 와야 한다");
      const store = new PlanStore({
        repo: ctx.repo,
        bus: ctx.bus,
        now: ctx.now,
        records: () => services.get("records"),
        countPosts: () => {
          const v = services.get("videos");
          return v ? (from: string, to: string) => v.countPosts(from, to) : undefined;
        },
        projects: () => services.get("projects"),
        model: measureModelFor(ctx.cfg),
      });
      services.get("todos")?.setGoalSource(() => store.activeGoals());
      unsubscribe = store.attachBus(ctx.bus, ctx.log);
      services.provide("plan", store);
      // 비서 도구 묶음 plan(F1-3) — goal_list·goal_add·goal_update·goal_drop(쓰기는 direct, 감사 actor agent). setup 에서는 등록만
      services.get("agent")?.tools.registerTools(PLAN_GROUP, planTools(store), { guide: PLAN_GUIDE });
      const { cfg } = ctx;
      const dirs = agentDirs(cfg);
      const model =
        hasBrain(cfg, "light") && !cfg.testMode ? sdkInterviewerModel({ model: modelFor(cfg, "interview"), cwd: dirs.workDir, env: () => childEnv(cfg, dirs.configDir), timeoutMs: 45_000 }) : null;
      services.provide("plan.interview", new PlanInterview({ repo: ctx.repo, plan: store, model, log: ctx.log }));
      services.provide("plan.archive", new PlanArchive({ repo: ctx.repo, bus: ctx.bus, now: ctx.now }));
    },
    routes: {
      web(ctx) {
        const app = planRoutes(ctx.services.get("plan")!);
        app.route("/", planInterviewRoutes(ctx.services.get("plan.interview")!));
        app.route("/", planArchiveRoutes(ctx.services.get("plan.archive")!));
        return app;
      },
    },
    close() {
      unsubscribe?.();
      unsubscribe = null;
    },
  };
}

export const planModule = createPlanModule();
