// 두뇌 모듈(O-51 ①): 역할별 모델 제공자 고름(BrainService)을 만들어 전역 길잡이(brain/router.ts)에 넣고 /api/brain 을 연다.
// agent 바로 뒤(도구를 등록하지 않음) — agent 모듈은 런타임을 처음 쓸 때(모든 setup 뒤) services "brain" 을 찾는다.
// setup 은 바깥을 건드리지 않는다(kv 읽기는 처음 부를 때). close 에서 길잡이를 비운다(같은 프로세스에서 core 를 다시 만드는 시험).
import { brainRoutes } from "../api/brain.ts";
import { setBrainRouter } from "../brain/router.ts";
import { BrainService, type BrainServiceDeps } from "../brain/service.ts";
import type { OttoModule } from "../core.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** 두뇌(모델 제공자 고름 — O-51 ①) */
    brain: BrainService;
  }
}

/** fetch·spawn·findBin: 시험이 가짜로(바깥 서비스·진짜 CLI 를 부르지 않게) */
export function createBrainModule(o: Pick<BrainServiceDeps, "fetch" | "spawn" | "findBin"> = {}): OttoModule {
  let svc: BrainService | null = null;
  return {
    name: "brain",
    setup(ctx) {
      svc = new BrainService({
        cfg: ctx.cfg,
        repo: ctx.repo,
        secrets: ctx.secrets,
        mcpTokens: () => ctx.services.get("mcp.tokens"),
        log: ctx.log,
        ...o,
      });
      ctx.services.provide("brain", svc);
      setBrainRouter(svc);
    },
    routes: {
      web: () => brainRoutes(svc!),
    },
    close() {
      setBrainRouter(null);
    },
  };
}

export const brainModule = createBrainModule();
