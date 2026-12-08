// 리듬·알림 모듈(U30): 알림 엔진(core 바탕 ctx.notify) 위에 리듬 스케줄러·소식(Reporter)·오늘 띠/리듬 설정 API 를 붙인다.
//  - 서비스 "rhythm": 스케줄러(초안 제공자 바꾸기 — U31 이 setDraftProvider)·소식(Reporter).
//  - background(OTTO_BACKGROUND=off 면 안 돎): 스케줄러 30초, 소식 15초.
//  - 맡은 세션 표(cc.managed)는 setup 에서 버스를 받아 둔다(버스 구독은 바깥을 건드리지 않음) — 보고 턴은 background tick 에서만.
// 할 일(todos)·cc·agent 서비스를 쓰므로 그 뒤에. 서비스는 부를 때 찾는다.
import { Hono } from "hono";
import { rhythmRoutes } from "../api/rhythm.ts";
import type { OttoModule } from "../core.ts";
import { defaultDraftProvider, type DraftProvider } from "../notify/drafts.ts";
import { Reporter } from "../notify/reporter.ts";
import { RhythmScheduler } from "../notify/scheduler.ts";

export class RhythmService {
  readonly scheduler: RhythmScheduler;
  readonly reporter: Reporter;
  constructor(scheduler: RhythmScheduler, reporter: Reporter) {
    this.scheduler = scheduler;
    this.reporter = reporter;
  }
  /** 브리핑·정리 초안 제공자 바꾸기(U31) — 오늘 띠와 리듬 알림이 같이 따른다 */
  setDraftProvider(p: DraftProvider): void {
    this.scheduler.setProvider(p);
  }
}

declare module "../core.ts" {
  interface ServiceMap {
    /** 리듬 스케줄러·소식(U30) */
    rhythm: RhythmService;
  }
}

export const SCHEDULER_TICK_MS = 30_000;
export const REPORTER_TICK_MS = 15_000;

export function createRhythmModule(o: { provider?: DraftProvider } = {}): OttoModule {
  let svc: RhythmService | null = null;
  let unsub: (() => void) | null = null;
  return {
    name: "rhythm",
    setup(ctx) {
      const { repo, bus, services, log } = ctx;
      const scheduler = new RhythmScheduler({
        repo,
        engine: ctx.notify,
        provider: o.provider ?? defaultDraftProvider(() => services.get("todos")),
        todos: () => services.get("todos"),
        log,
      });
      const reporter = new Reporter({
        repo,
        bus,
        runtime: () => services.get("agent")!.core().runtime,
        threadId: () => services.get("agent")!.core().line.threadId,
        now: ctx.now,
        log,
        workspaceOf: (h, id) => services.get("cc")?.workspaceOf(h, id) ?? null,
      });
      unsub = reporter.attach(bus);
      svc = new RhythmService(scheduler, reporter);
      services.provide("rhythm", svc);
    },
    routes: {
      web(ctx) {
        const app = new Hono();
        app.route("/", rhythmRoutes({ repo: ctx.repo, engine: ctx.notify, scheduler: svc!.scheduler }));
        return app;
      },
    },
    background(ctx) {
      const { scheduler, reporter } = svc!;
      const tick = () => void scheduler.tick().catch((e: unknown) => ctx.log(`리듬 스케줄러 실패: ${e instanceof Error ? e.message : String(e)}`));
      const hasAgent = !!ctx.services.get("agent");
      const a = setInterval(tick, SCHEDULER_TICK_MS);
      const b = hasAgent
        ? setInterval(() => {
            try {
              reporter.tick();
            } catch (e) {
              ctx.log(`소식 보고 실패: ${e instanceof Error ? e.message : String(e)}`);
            }
          }, REPORTER_TICK_MS)
        : null;
      a.unref();
      b?.unref();
      tick();
      return () => {
        clearInterval(a);
        if (b) clearInterval(b);
      };
    },
    close() {
      unsub?.();
      unsub = null;
    },
  };
}

export const rhythmModule = createRhythmModule();
