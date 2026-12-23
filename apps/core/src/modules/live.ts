// LIVE 「흐름」 모듈(O-92): GET /api/live?date=YYYY-MM-DD(없으면 오늘). 문장을 새로 쓰면 버스 「live.updated」 {date}.
// talks·candidates·notify-reads 뒤(modules/index.ts) — 부를 때 찾으므로 없어도 뜬다.
import { Hono } from "hono";
import { askOnce } from "../agent/ask.ts";
import { modelFor } from "../agent/models.ts";
import { agentDirs, childEnv } from "../agent/runtime.ts";
import { hasBrain } from "../brain/router.ts";
import type { OttoModule } from "../core.ts";
import { LiveHours } from "../live/hours.ts";
import { LiveService } from "../live/service.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** LIVE 하루(O-92) */
    live: LiveService;
  }
}

export const liveModule: OttoModule = {
  name: "live",
  setup(ctx) {
    const { cfg } = ctx;
    const dirs = agentDirs(cfg);
    const hours = new LiveHours({
      repo: ctx.repo,
      ask: hasBrain(cfg, "light") ? (system, prompt) => askOnce({ model: modelFor(cfg, "chat"), cwd: dirs.workDir, env: childEnv(cfg, dirs.configDir), effort: "low", timeoutMs: 90_000 }, system, prompt) : null,
      onSaved: (date) => ctx.bus.publish("live.updated", { date }),
      now: ctx.now,
      log: ctx.log,
    });
    ctx.services.provide(
      "live",
      new LiveService({
        repo: ctx.repo,
        insights: () => ctx.services.get("talks")?.insights,
        reads: () => ctx.services.get("notify_reads"),
        candidates: () => ctx.services.get("candidates"),
        hours,
        now: ctx.now,
      }),
    );
  },
  routes: {
    web(ctx) {
      const app = new Hono();
      app.get("/live", (c) => {
        const r = ctx.services.get("live")!.day(c.req.query("date") || undefined);
        return r ? c.json(r) : c.json({ error: "invalid" }, 400);
      });
      return app;
    },
  },
};
