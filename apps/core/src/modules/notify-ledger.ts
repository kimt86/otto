// iPhone 알림 → 가계부 모듈(O-57 N6·N7·N8): 서비스 "notify_ledger"(NotifyLedgerService), 버스 「phone_notify.received」 듣기,
// 켤 때 따라잡기(result 가 빈 옛 알림 — background, 푸시 없음), web POST /api/notify-ledger/:id/undo(푸시 「되돌리기」).
// records·phone-notify·candidates 뒤(modules/index.ts). light 모델은 두뇌가 있을 때만(hasBrain) — 규칙이 확신 못 한 결제 알림만 묻는다.
import { Hono } from "hono";
import { modelFor } from "../agent/models.ts";
import { agentDirs, childEnv } from "../agent/runtime.ts";
import { hasBrain } from "../brain/router.ts";
import type { OttoModule } from "../core.ts";
import { askMoneyModel } from "../records/notify-ledger-model.ts";
import { NotifyLedgerError, NotifyLedgerService } from "../records/notify-ledger-service.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** iPhone 알림 → 가계부(O-57 N6~N8) */
    notify_ledger: NotifyLedgerService;
  }
}

/** 켤 때 따라잡기를 미루는 때(켜기 일이 몰리지 않게) */
export const NOTIFY_LEDGER_BACKFILL_MS = 30_000;

export const notifyLedgerModule: OttoModule = {
  name: "notify-ledger",
  setup(ctx) {
    const records = ctx.services.get("records");
    const phone = ctx.services.get("phone_notify");
    // i18n-ignore — 모듈 차례 불변식(로그)
    if (!records || !phone) throw new Error("notify-ledger 모듈은 records·phone-notify 모듈 뒤에 와야 한다");
    const { cfg } = ctx;
    const dirs = agentDirs(cfg);
    const svc = new NotifyLedgerService({
      repo: ctx.repo,
      records,
      phone,
      candidates: () => ctx.services.get("candidates"),
      model: hasBrain(cfg, "light") ? askMoneyModel({ model: modelFor(cfg, "classify"), cwd: dirs.workDir, env: () => childEnv(cfg, dirs.configDir) }) : null,
      notify: (i) => ctx.notify.notify(i),
      bus: ctx.bus,
      now: ctx.now,
      log: ctx.log,
    });
    ctx.services.provide("notify_ledger", svc);
    ctx.bus.subscribe((e) => {
      if (e.type !== "phone_notify.received") return;
      const id = (e.data as { id?: unknown } | null)?.id;
      if (typeof id === "number") void svc.handle(id);
    });
  },
  routes: {
    web(ctx) {
      const svc = ctx.services.get("notify_ledger")!;
      const app = new Hono();
      app.post("/notify-ledger/:id/undo", async (c) => {
        const id = Number(c.req.param("id"));
        if (!Number.isInteger(id) || id <= 0) return c.json({ error: "not_found" }, 404);
        try {
          return c.json(await svc.undo(id, "me"));
        } catch (e) {
          if (e instanceof NotifyLedgerError) return c.json({ error: e.code, message: e.message }, e.code === "not_found" ? 404 : 409);
          throw e;
        }
      });
      return app;
    },
  },
  background(ctx) {
    const svc = ctx.services.get("notify_ledger")!;
    const timer = setTimeout(() => {
      svc
        .backfill()
        .then((r) => {
          if (r.processed) ctx.log(`[otto-core] 알림 가계부 따라잡기 ${r.processed}건 ${JSON.stringify(r.results)}`);
        })
        .catch((e: unknown) => ctx.log(`[otto-core] 알림 가계부 따라잡기 실패: ${e instanceof Error ? e.message : String(e)}`));
    }, NOTIFY_LEDGER_BACKFILL_MS);
    timer.unref();
    return () => clearTimeout(timer);
  },
};
