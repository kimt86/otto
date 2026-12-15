// 기록을 날짜로 보기 모듈(O-64) — 하루·주·달·해 구간 보기와 주·달·해 요약(records/period.ts), /api/records/period.
// 재료: 기록 앱(records)·직접 만드는 앱(custom-apps)·들은 대화 정리·끝낸 할 일·사진(DB 를 읽기만). 그래서 그 모듈들 뒤에 둔다.
// 모델: chat 등급 한 번(models.ts period). 두뇌가 없으면(hasBrain light 아님) 규칙 목록만. 읽기 요청이 올 때만 부른다(뒤 작업 없음).
import { askOnce } from "../agent/ask.ts";
import { modelFor } from "../agent/models.ts";
import { agentDirs, childEnv } from "../agent/runtime.ts";
import { periodRoutes } from "../api/records-period.ts";
import { hasBrain } from "../brain/router.ts";
import type { OttoModule } from "../core.ts";
import { dbPeriodSource, PeriodService } from "../records/period.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** 기록을 날짜로 보기(구간·요약) */
    "records.period": PeriodService;
  }
}

export const recordsPeriodModule: OttoModule = {
  name: "records-period",
  setup(ctx) {
    const { cfg, repo, bus, log } = ctx;
    const dirs = agentDirs(cfg);
    const ask = hasBrain(cfg, "light")
      ? (system: string, prompt: string) => askOnce({ model: modelFor(cfg, "period"), cwd: dirs.workDir, env: childEnv(cfg, dirs.configDir), timeoutMs: 120_000 }, system, prompt)
      : null;
    const svc = new PeriodService({
      source: {
        // 서비스는 부를 때 찾는다(custom-apps 가 이 모듈 뒤에 setup 되어도 되게)
        items: (from, to) =>
          dbPeriodSource({ db: repo.db, records: ctx.services.get("records")!, registry: ctx.services.get("records.registry")!, custom: ctx.services.get("custom-apps") ?? null }).items(from, to),
      },
      getKv: (k) => repo.getKv(k),
      setKv: (k, v) => repo.setKv(k, v),
      ask,
      onWritten: (kind, key) => bus.publish("records.summary", { kind, key }),
      log,
    });
    ctx.services.provide("records.period", svc);
  },
  routes: {
    web(ctx) {
      return periodRoutes(ctx.services.get("records.period")!);
    },
  },
};
