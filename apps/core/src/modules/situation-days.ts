// 하루 흐름 모듈(O-66) — 안경 「지금 상황」 줄(g2 서비스가 situation_lines 에 쌓음)을 밤 12시 지나 하루 한 장(situation_days)으로.
//  - rhythm 스케줄러 한 차례(30초)마다 tick(addTask — OTTO_BACKGROUND=off 면 안 돎). 차례를 막지 않게 기다리지 않고 띄운다(SituationDays 가 겹침을 막는다).
//  - 모델: light 등급(models.ts situationDay) 한 번 — 줄이 있는 날만. 두뇌가 없으면 규칙 정리.
//  - 다 쓰면 버스 records.summary {kind: day, key: 날} — 기록 하루 지면이 다시 읽는다(보는 곳은 records/period.ts 의 source situation).
// rhythm 뒤에 등록한다.
import { askOnce } from "../agent/ask.ts";
import { modelFor } from "../agent/models.ts";
import { agentDirs, childEnv } from "../agent/runtime.ts";
import { hasBrain } from "../brain/router.ts";
import type { OttoModule } from "../core.ts";
import { SituationDays, SituationLog } from "../g2/situation-log.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** 하루 흐름(O-66) */
    "situation.days": SituationDays;
  }
}

export const situationDaysModule: OttoModule = {
  name: "situation-days",
  setup(ctx) {
    const { cfg, repo, bus, services } = ctx;
    const rhythm = services.get("rhythm");
    // i18n-ignore — 모듈 차례 불변식(로그)
    if (!rhythm) throw new Error("situation-days 모듈은 rhythm 모듈 뒤에 와야 한다");
    const dirs = agentDirs(cfg);
    const ask = hasBrain(cfg, "light")
      ? (system: string, prompt: string) => askOnce({ model: modelFor(cfg, "situationDay"), cwd: dirs.workDir, env: childEnv(cfg, dirs.configDir), timeoutMs: 120_000 }, system, prompt)
      : null;
    const svc = new SituationDays({
      log: new SituationLog(repo.db),
      ask,
      onWritten: (day) => bus.publish("records.summary", { kind: "day", key: day }),
      now: ctx.now,
      logLine: ctx.log,
    });
    services.provide("situation.days", svc);
    // i18n-ignore — 일정 작업 이름(로그)
    rhythm.scheduler.addTask("하루 흐름", () => void svc.tick().catch((e: unknown) => ctx.log(`하루 흐름 실패: ${e instanceof Error ? e.message : String(e)}`)));
  },
};
