// 매일 질문 모듈(O-29): 아침 1개·저녁 2–3개 질문, follow-up·반영, 밤 일기 초안, 주마다 알게 된 것 후보.
//  - 서비스 "daily"(DailyService) + /api/daily/*. 오늘 카드는 GET /api/daily/today 가 자리 시각이 지났으면 질문을 만든다(바탕 일이 꺼져도 카드는 뜬다).
//  - 질문 시각은 아침 브리핑·저녁 정리 시각이고, 질문은 그 푸시 맨 앞에 실린다(addRider — 하루 푸시 둘을 넘지 않음, O-29 알림 묶기).
//  - 초안·후보·만료(그리고 리듬이 자리를 못 연 날의 혼자 알림)는 rhythm 스케줄러 한 차례(addTask — OTTO_BACKGROUND=off 면 안 돎).
//  - 모델: 고르기·follow-up 은 chat 등급, 일기 초안은 heavy 등급. 열쇠가 있고 시험 모드가 아닐 때만(아니면 규칙만).
//  - 기록(일기 확정)·계획(목표·장애물)·기억(알게 된 것)은 부를 때 찾는다.
// rhythm·plan·records·reviews 뒤에 등록한다.
import { modelFor } from "../agent/models.ts";
import { agentDirs, childEnv } from "../agent/runtime.ts";
import { dailyRoutes } from "../api/daily.ts";
import type { OttoModule } from "../core.ts";
import { sdkDailyModel } from "../daily/model.ts";
import { DailyService } from "../daily/service.ts";
import { FactMemory } from "../memory/facts.ts";
import { isWeekend, readRhythm } from "../notify/policy.ts";
import { hasBrain } from "../brain/router.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** 매일 질문(O-29) */
    daily: DailyService;
  }
}

export function createDailyModule(): OttoModule {
  let svc: DailyService | null = null;
  return {
    name: "daily",
    setup(ctx) {
      const { services, cfg } = ctx;
      const rhythm = services.get("rhythm");
      // i18n-ignore — 모듈 차례 불변식(로그)
      if (!rhythm) throw new Error("daily 모듈은 rhythm 모듈 뒤에 와야 한다");
      const dirs = agentDirs(cfg);
      const model =
        hasBrain(cfg, "light") && !cfg.testMode
          ? sdkDailyModel({ model: modelFor(cfg, "daily"), writeModel: modelFor(cfg, "diary"), cwd: dirs.workDir, env: () => childEnv(cfg, dirs.configDir) })
          : null;
      let ownFacts: FactMemory | null = null;
      svc = new DailyService({
        repo: ctx.repo,
        now: ctx.now,
        plan: () => services.get("plan"),
        records: () => services.get("records"),
        facts: () => services.get("agent")?.facts ?? (ownFacts ??= new FactMemory(ctx.repo, ctx.bus, ctx.now)),
        notify: (n) => ctx.notify.notify(n),
        model,
        log: ctx.log,
        // 질문 시각 = 아침 브리핑·저녁 정리 시각(O-29 알림 묶기 — 질문은 그 푸시에 실린다)
        slotTimes: (day) => {
          const s = readRhythm(ctx.repo);
          const set = isWeekend(day) ? s.weekend : s.weekday;
          return { morning: set.briefing, evening: set.wrap };
        },
      });
      services.provide("daily", svc);
      // i18n-ignore — 일정 작업 이름(로그)
      rhythm.scheduler.addRider("매일 질문", (kind, day) => svc!.rideRhythm(kind, day));
      // i18n-ignore — 일정 작업 이름(로그)
      rhythm.scheduler.addTask("매일 질문", () => svc!.tick());
    },
    routes: {
      web() {
        return dailyRoutes(svc!);
      },
    },
  };
}

export const dailyModule = createDailyModule();
