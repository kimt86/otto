// 운동 모듈(U23): 기록 레지스트리에 「운동」 앱을 더하고(줄 CRUD 는 /api/records/workout 공통 경로), 세트·주 횟수 API 와
// machine 리스너 건강 입구 POST /ingest/health(Apple 건강 단축어·Garmin — Bearer 토큰, 해시는 kv)를 붙인다.
// records 모듈 뒤에 등록한다(레지스트리·저장소 서비스를 씀). 계획 셈(U26)은 "workout" 서비스의 weekCount 를 쓴다.
import { healthIngestRoutes, workoutRoutes } from "../api/workout.ts";
import type { OttoModule } from "../core.ts";
import { HealthToken } from "../records/health.ts";
import { WORKOUT_APP, WorkoutStore } from "../records/workout.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** 운동 저장소(세트·주 횟수) */
    workout: WorkoutStore;
    /** 건강 입구 토큰 */
    "health.token": HealthToken;
  }
}

export const workoutModule: OttoModule = {
  name: "workout",
  setup(ctx) {
    const registry = ctx.services.get("records.registry");
    const records = ctx.services.get("records");
    // i18n-ignore — 모듈 차례 불변식(로그)
    if (!registry || !records) throw new Error("workout 모듈은 records 모듈 뒤에 와야 한다");
    registry.register(WORKOUT_APP);
    ctx.services.provide("workout", new WorkoutStore(ctx.repo, records, ctx.bus));
    ctx.services.provide("health.token", new HealthToken(ctx.repo));
  },
  routes: {
    web(ctx) {
      return workoutRoutes(ctx.services.get("workout")!, ctx.services.get("health.token")!);
    },
    machine(ctx) {
      return healthIngestRoutes(ctx.services.get("records")!, ctx.repo, ctx.services.get("health.token")!);
    },
  },
};
