// iPhone 알림 읽기 바탕 모듈(O-65 P0): 서비스 "notify_reads"(NotifyReadService).
//  - 가계부 읽기가 결과를 적으면(버스 notify_ledger.handled) 그 알림을 읽는다. 가계부 모듈이 없으면 phone_notify.received 에 바로.
//  - 후보를 넣거나 버리면(candidates.changed) 그 알림의 방 학습(넣음·버림 수).
//  - 읽기가 끝나면(notify_read.done) 후보함에 할 일 후보(B)를 넣는다(phone-notify/notify-candidates.ts).
//  - web POST /api/phone-notify/reads/:id/close — 답하지 않은 물음 「확인」(D).
//  - 켤 때 따라잡기: 가계부 따라잡기(30초) 뒤 45초에 — 결과가 있고 읽은 것이 없는 알림 + 모델을 기다리던 것.
// phone-notify·notify-ledger·candidates 뒤(modules/index.ts). light 모델은 두뇌가 있을 때만(hasBrain) — 없으면 규칙 읽기만.
import { Hono } from "hono";
import { modelFor } from "../agent/models.ts";
import { agentDirs, childEnv } from "../agent/runtime.ts";
import { hasBrain } from "../brain/router.ts";
import type { OttoModule } from "../core.ts";
import { NotifyCandidates } from "../phone-notify/notify-candidates.ts";
import { askReadModel } from "../phone-notify/read-model.ts";
import { NotifyReadService } from "../phone-notify/reads.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** iPhone 알림 읽은 것·대화 상대(O-65 P0) */
    notify_reads: NotifyReadService;
    /** iPhone 알림 → 후보함(O-65 B·C) */
    notify_candidates: NotifyCandidates;
  }
}

/** 켤 때 따라잡기를 미루는 때(가계부 따라잡기 30초 뒤) */
export const NOTIFY_READS_BACKFILL_MS = 45_000;

export const notifyReadsModule: OttoModule = {
  name: "notify-reads",
  setup(ctx) {
    const phone = ctx.services.get("phone_notify");
    // i18n-ignore — 모듈 차례 불변식(로그)
    if (!phone) throw new Error("notify-reads 모듈은 phone-notify 모듈 뒤에 와야 한다");
    const { cfg } = ctx;
    const dirs = agentDirs(cfg);
    const ledger = !!ctx.services.get("notify_ledger");
    const svc = new NotifyReadService({
      repo: ctx.repo,
      phone,
      model: hasBrain(cfg, "light") ? askReadModel({ model: modelFor(cfg, "classify"), cwd: dirs.workDir, env: () => childEnv(cfg, dirs.configDir) }) : null,
      ownerName: () => cfg.ownerName,
      waitLedger: ledger,
      bus: ctx.bus,
      now: ctx.now,
      log: ctx.log,
    });
    ctx.services.provide("notify_reads", svc);
    const cands = new NotifyCandidates({ reads: svc, candidates: () => ctx.services.get("candidates"), now: ctx.now, log: ctx.log });
    ctx.services.provide("notify_candidates", cands);
    ctx.bus.subscribe((e) => {
      const data = e.data as { id?: unknown; op?: unknown } | null;
      if (e.type === (ledger ? "notify_ledger.handled" : "phone_notify.received")) {
        if (typeof data?.id === "number") svc.handle(data.id);
      } else if (e.type === "notify_read.done") {
        const d = e.data as { id?: unknown; quiet?: unknown } | null;
        if (typeof d?.id === "number") cands.handle(d.id, { quiet: d.quiet === true });
      } else if (e.type === "candidates.changed" && typeof data?.id === "number" && (data.op === "accepted" || data.op === "dropped")) svc.learn(data.id, data.op);
    });
  },
  routes: {
    web(ctx) {
      const svc = ctx.services.get("notify_reads")!;
      const app = new Hono();
      // 「확인」 — 답하지 않은 물음 닫기(O-65 D). 이미 닫혔으면 409, 없으면 404
      app.post("/phone-notify/reads/:id/close", (c) => {
        const id = Number(c.req.param("id"));
        if (!Number.isInteger(id) || id <= 0 || !svc.get(id)) return c.json({ error: "not_found" }, 404);
        if (!svc.close(id, "me")) return c.json({ error: "conflict" }, 409);
        return c.json({ ok: true, questions: svc.openQuestions() });
      });
      return app;
    },
  },
  background(ctx) {
    const svc = ctx.services.get("notify_reads")!;
    const timer = setTimeout(() => {
      svc
        .backfill()
        .then((r) => {
          if (r.processed) ctx.log(`[otto-core] 알림 읽기 따라잡기 ${r.processed}건 ${JSON.stringify(r.kinds)}`);
        })
        .catch((e: unknown) => ctx.log(`[otto-core] 알림 읽기 따라잡기 실패: ${e instanceof Error ? e.message : String(e)}`));
    }, NOTIFY_READS_BACKFILL_MS);
    timer.unref();
    return () => {
      clearTimeout(timer);
      svc.stop();
    };
  },
};
