// 힉스필드 크레딧 모듈(O-52): GET /api/higgsfield — 잔액·이번 주기 충전·다음 초기화(예상).
// CLI(OTTO_HIGGSFIELD_BIN)가 없거나 꺼져 있으면 {available:false} 이고 화면은 아무것도 보이지 않는다.
// 시험·미리 보기(OTTO_SECRETS=memory)와 OTTO_BACKGROUND=off 에서는 실제 계정을 부르지 않는다.
import { existsSync } from "node:fs";
import { Hono } from "hono";
import type { OttoModule } from "../core.ts";
import { HIGGS_KEY, higgsCli, HiggsfieldService, type HiggsRun } from "../higgsfield.ts";

/** 켜진 뒤 첫 읽기(처음엔 거래 기록을 여러 쪽 읽어 몇 초 걸린다 — 화면이 기다리지 않게 미리) */
const FIRST_MS = 15_000;

export function createHiggsfieldModule(o: { run?: HiggsRun } = {}): OttoModule {
  let svc: HiggsfieldService | null = null;
  return {
    name: "higgsfield",
    setup(ctx) {
      const { cfg, repo } = ctx;
      const bin = cfg.higgsfield.bin;
      const real = cfg.background && cfg.secrets !== "memory" && bin && existsSync(bin) ? higgsCli(bin) : null;
      svc = new HiggsfieldService({
        run: o.run ?? real,
        load: () => repo.getKv(HIGGS_KEY),
        save: (v) => repo.setKv(HIGGS_KEY, v),
        now: ctx.now,
        log: ctx.log,
      });
    },
    routes: {
      web() {
        const r = new Hono();
        r.get("/higgsfield", async (c) => {
          await svc!.refreshIfStale();
          return c.json(svc!.view());
        });
        return r;
      },
    },
    background() {
      const t = setTimeout(() => void svc?.refreshIfStale(), FIRST_MS);
      t.unref?.();
      return () => clearTimeout(t);
    },
  };
}

export const higgsfieldModule = createHiggsfieldModule();
