// iPhone 알림 다시 알림 모듈(O-65 F·E): 「곧 끝나는 것」(notify_expiries v49 — 사흘 전 알림)을 리듬 스케줄러 한 차례 일로 돈다.
//  - 알림 읽기가 끝나면(notify_read.done, kind expiry) 줄을 넣는다(phone-notify/expiries.ts).
//  - 리듬 한 차례(30초 — OTTO_BACKGROUND=off 면 안 돎)마다 사흘 전 알림(알림 엔진 kind my_turn — 조용 시간엔 모아 둠).
//  - 읽기가 끝난 알림이 놓치면 안 되는 것이면 다시 알림(E — phone-notify/remind.ts, 하루 5건).
//  - web GET /api/phone-notify/expiries · POST /api/phone-notify/expiries/:id/done|dismiss.
// notify-reads·rhythm 뒤(modules/index.ts).
import { Hono } from "hono";
import type { OttoModule } from "../core.ts";
import { NotifyExpiries } from "../phone-notify/expiries.ts";
import { NotifyReminder } from "../phone-notify/remind.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** 곧 끝나는 것(O-65 F) */
    notify_expiries: NotifyExpiries;
    /** iPhone 알림 다시 알림(O-65 E) */
    notify_reminder: NotifyReminder;
  }
}

export const notifyRemindModule: OttoModule = {
  name: "notify-remind",
  setup(ctx) {
    const reads = ctx.services.get("notify_reads");
    const rhythm = ctx.services.get("rhythm");
    // i18n-ignore — 모듈 차례 불변식(로그)
    if (!reads || !rhythm) throw new Error("notify-remind 모듈은 notify-reads·rhythm 모듈 뒤에 와야 한다");
    const expiries = new NotifyExpiries({ repo: ctx.repo, reads, notify: (i) => ctx.notify.notify(i), now: ctx.now, log: ctx.log });
    ctx.services.provide("notify_expiries", expiries);
    // 다시 알림(E): 푸시(알림 엔진) + 붙어 있는 안경 한 줄
    const reminder = new NotifyReminder({ repo: ctx.repo, reads, notify: (i) => ctx.notify.notify(i), glasses: (text) => void ctx.services.get("g2")?.notice(text), now: ctx.now, log: ctx.log });
    ctx.services.provide("notify_reminder", reminder);
    ctx.bus.subscribe((e) => {
      if (e.type !== "notify_read.done") return;
      const d = e.data as { id?: unknown; kind?: unknown; quiet?: unknown } | null;
      if (typeof d?.id !== "number") return;
      if (d.kind === "expiry") expiries.add(d.id);
      void reminder.handle(d.id, { quiet: d.quiet === true }).catch((err: unknown) => ctx.log(`다시 알림 실패: ${err instanceof Error ? err.message : String(err)}`));
    });
    rhythm.scheduler.addTask("곧 끝나는 것", () => void expiries.tick().catch((e: unknown) => ctx.log(`곧 끝나는 것 실패: ${e instanceof Error ? e.message : String(e)}`)));
  },
  routes: {
    web(ctx) {
      const expiries = ctx.services.get("notify_expiries")!;
      const app = new Hono();
      app.get("/phone-notify/expiries", (c) => c.json({ items: expiries.list() }));
      app.post("/phone-notify/expiries/:id/:op{done|dismiss}", (c) => {
        const id = Number(c.req.param("id"));
        const op = c.req.param("op") === "done" ? "done" : "dismissed";
        if (!Number.isInteger(id) || id <= 0 || !expiries.get(id)) return c.json({ error: "not_found" }, 404);
        const r = expiries.close(id, op, "me");
        return r ? c.json({ item: r, items: expiries.list() }) : c.json({ error: "conflict" }, 409);
      });
      return app;
    },
  },
};
