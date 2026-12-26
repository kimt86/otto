// 자동화 모듈(O-116): 테니스 모임 등록·인원 확인과 취소·코치 요청(automations/service.ts). web /api/automations*.
// 방 이름·코치 이름은 저장소에 두지 않는다 — 처음 값은 data/automations.json({"room","coach"}, 깃 밖), 그 뒤는 kv(화면에서 고침).
// 30초 타이머는 background(OTTO_BACKGROUND=off 면 안 돎). kakaotalk·phone-notify·aside·agent 뒤.
import { readFileSync } from "node:fs";
import path from "node:path";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { askOnce } from "../agent/ask.ts";
import { modelFor } from "../agent/models.ts";
import { agentDirs, childEnv } from "../agent/runtime.ts";
import { AutomationError, AutomationService } from "../automations/service.ts";
import type { Settings } from "../automations/types.ts";
import { hasBrain } from "../brain/router.ts";
import type { OttoModule } from "../core.ts";
import { TaskError } from "../tasks/service.ts";

declare module "../core.ts" {
  interface ServiceMap {
    automations: AutomationService;
  }
}

const TICK_MS = 30_000;
const settingsBody = z.object({
  room: z.string().max(200).optional(),
  coach: z.string().max(200).optional(),
  on: z.object({ meetup: z.boolean(), cancel: z.boolean(), coach: z.boolean() }).partial().optional(),
  mode: z.object({ meetup: z.enum(["ask", "auto"]), cancel: z.enum(["ask", "auto"]) }).partial().optional(),
});
const sendBody = z.object({ to: z.enum(["coach", "room"]), text: z.string().trim().min(1).max(5000) });

function seedOf(file: string): Partial<Settings> | null {
  try {
    const v = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    return { ...(typeof v.room === "string" ? { room: v.room } : {}), ...(typeof v.coach === "string" ? { coach: v.coach } : {}) };
  } catch {
    return null;
  }
}

export const automationsModule: OttoModule = {
  name: "automations",
  setup(ctx) {
    const { cfg } = ctx;
    const dirs = agentDirs(cfg);
    ctx.services.provide(
      "automations",
      new AutomationService({
        repo: ctx.repo,
        bus: ctx.bus,
        approvals: ctx.approvals,
        kakao: () => (cfg.background ? ctx.services.get("kakaotalk") : undefined),
        aside: () => ctx.services.get("aside"),
        ask: hasBrain(cfg, "light") ? (system, prompt) => askOnce({ model: modelFor(cfg, "classify"), cwd: dirs.workDir, env: childEnv(cfg, dirs.configDir), timeoutMs: 90_000, effort: "low" }, system, prompt) : null,
        notify: (n) => ctx.notify.notify(n),
        seed: seedOf(path.join(cfg.dataDir, "automations.json")),
        now: ctx.now,
        log: ctx.log,
      }),
    );
  },
  routes: {
    web(ctx) {
      const s = ctx.services.get("automations")!;
      const app = new Hono();
      const run = async (c: Context, f: () => unknown) => {
        try {
          await f();
          return c.json(s.view());
        } catch (e) {
          if (e instanceof AutomationError || e instanceof TaskError) return c.json({ error: "automation", message: e.message }, e.status);
          throw e;
        }
      };
      const id = (c: Context) => c.req.param("id") ?? "";
      app.get("/automations", (c) => c.json(s.view()));
      app.patch("/automations/settings", async (c) => {
        const b = settingsBody.safeParse(await c.req.json().catch(() => null));
        if (!b.success) return c.json({ error: "bad_request" }, 400);
        return run(c, () => s.setSettings(b.data));
      });
      app.post("/automations/meetups/:id/retry", (c) => run(c, () => s.retry(id(c))));
      app.post("/automations/coach/:id/book", (c) => run(c, () => s.coachBook(id(c))));
      app.post("/automations/coach/:id/meetup", (c) => run(c, () => s.coachMeetup(id(c))));
      app.post("/automations/coach/:id/done", (c) => run(c, () => s.coachDone(id(c))));
      app.post("/automations/coach/:id/send", async (c) => {
        const b = sendBody.safeParse(await c.req.json().catch(() => null));
        if (!b.success) return c.json({ error: "bad_request" }, 400);
        return run(c, () => s.coachSend(id(c), b.data.to, b.data.text));
      });
      // 톡캘린더 QR 로그인: POST 로 그림을 받고, 폰에서 찍는 동안 GET 으로 묻는다
      for (const start of [true, false])
        app.on(start ? "POST" : "GET", "/automations/login", async (c) => {
          try {
            return c.json(await s.login(start));
          } catch (e) {
            if (e instanceof AutomationError) return c.json({ error: "automation", message: e.message }, e.status);
            throw e;
          }
        });
      return app;
    },
  },
  background(ctx) {
    const s = ctx.services.get("automations")!;
    const timer = setInterval(() => void s.tick(), TICK_MS);
    timer.unref();
    return () => clearInterval(timer);
  },
};
