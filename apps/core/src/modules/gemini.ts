// 제미나이 사용량 모듈(O-53): GET /api/gemini — Google 구독(Antigravity)의 5시간·주간 한도.
// CLI(OTTO_AGY_BIN)가 없거나 꺼져 있으면 {available:false} 이고 화면은 아무것도 보이지 않는다.
// 시험·미리 보기(OTTO_SECRETS=memory)와 OTTO_BACKGROUND=off 에서는 실제 계정을 부르지 않는다.
import { existsSync } from "node:fs";
import { Hono } from "hono";
import type { OttoModule } from "../core.ts";
import { agyUsage, GEMINI_KEY, GeminiUsageService } from "../gemini.ts";

/** 켜진 뒤 첫 읽기 — 처음 여는 화면이 「읽는 중」으로 시작하지 않게 */
const FIRST_MS = 20_000;

export function createGeminiModule(o: { run?: () => Promise<unknown> } = {}): OttoModule {
  let svc: GeminiUsageService | null = null;
  return {
    name: "gemini",
    setup(ctx) {
      const { cfg, repo } = ctx;
      const bin = cfg.gemini.bin;
      const real = cfg.background && cfg.secrets !== "memory" && bin && existsSync(bin) ? agyUsage(bin) : null;
      svc = new GeminiUsageService({ run: o.run ?? real, load: () => repo.getKv(GEMINI_KEY), save: (v) => repo.setKv(GEMINI_KEY, v), now: ctx.now, log: ctx.log });
    },
    routes: {
      web() {
        const r = new Hono();
        r.get("/gemini", (c) => c.json(svc!.view()));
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

export const geminiModule = createGeminiModule();
