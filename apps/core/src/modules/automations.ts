// 자동화 모듈(O-116 · O-118 말로 등록): 테니스 모임 등록·인원 확인과 취소·코치 요청(automations/service.ts). web /api/automations*.
// 방 이름·코치 이름은 저장소에 두지 않는다 — 처음 값은 data/automations.json({"room","coach"}, 깃 밖), 그 뒤는 kv(화면에서 고침).
// 30초 타이머는 background(OTTO_BACKGROUND=off 면 안 돎). kakaotalk·phone-notify·aside·agent 뒤.
import { readFileSync } from "node:fs";
import path from "node:path";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { askOnce } from "../agent/ask.ts";
import { modelFor } from "../agent/models.ts";
import { agentDirs, childEnv, SILENT } from "../agent/runtime.ts";
import { turnFailure, type TurnEvent } from "../agent/session.ts";
import { RoutineService, type RunResult } from "../automations/routines.ts";
import { AUTO_GROUP, AUTO_GUIDE, autoModeAction, autoTools } from "../automations/routine-tools.ts";
import { AutomationError, AutomationService } from "../automations/service.ts";
import type { Settings } from "../automations/types.ts";
import { hasBrain } from "../brain/router.ts";
import type { OttoModule } from "../core.ts";
import { t } from "../i18n.ts";
import { TaskError } from "../tasks/service.ts";

declare module "../core.ts" {
  interface ServiceMap {
    automations: AutomationService;
    /** 말로 등록한 자동화(O-118) */
    routines: RoutineService;
  }
}

const TICK_MS = 30_000;
/** 자동화 한 차례의 상한 */
const RUN_MS = 10 * 60_000;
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
    const agent = ctx.services.get("agent");
    // i18n-ignore — 모듈 차례 불변식(로그)
    if (!agent) throw new Error("automations 모듈은 agent 모듈 뒤에 와야 한다");
    const builtin = new AutomationService({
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
      });
    ctx.services.provide("automations", builtin);
    const routines = new RoutineService({
      repo: ctx.repo,
      bus: ctx.bus,
      enabled: cfg.background && hasBrain(cfg, "chat"),
      notify: (n) => ctx.notify.notify(n),
      now: ctx.now,
      log: ctx.log,
      run: async (automation, prompt): Promise<RunResult> => {
        const { runtime, line } = agent.core();
        const thread = ctx.repo.getThread(line.threadId);
        if (!thread || runtime.isBusy(thread.id)) return "busy";
        const turn = runtime.send(thread, prompt, { kind: "report", automation });
        const e = await new Promise<TurnEvent | null>((resolve) => {
          const timer = setTimeout(() => (void runtime.interrupt(thread.id), resolve(null)), RUN_MS);
          timer.unref();
          turn.subscribe((ev) => {
            if (ev.type !== "done" && ev.type !== "error") return;
            clearTimeout(timer);
            resolve(ev);
          });
        });
        const failure = e ? turnFailure(e) : t("coreNotify.routineTimeout");
        if (failure !== null || e?.type !== "done") return { ok: false, error: failure ?? "" };
        return { ok: true, text: e.content, silent: e.content.trim().replace(/[.。]$/, "") === SILENT };
      },
    });
    ctx.services.provide("routines", routines);
    ctx.approvals.register(autoModeAction(builtin));
    const lastUser = ctx.repo.db.prepare("SELECT created_at AS at FROM messages WHERE thread_id = ? AND role = 'user' ORDER BY created_at DESC LIMIT 1");
    agent.tools.registerTools(AUTO_GROUP, autoTools({ routines, builtin, now: ctx.now, lastUserAt: (id) => (lastUser.get(id) as { at: string } | undefined)?.at ?? null }), { guide: AUTO_GUIDE });
  },
  routes: {
    web(ctx) {
      const s = ctx.services.get("automations")!;
      const view = () => ({ ...s.view(), routines: ctx.services.get("routines")!.view() });
      const app = new Hono();
      const run = async (c: Context, f: () => unknown) => {
        try {
          await f();
          return c.json(view());
        } catch (e) {
          if (e instanceof AutomationError || e instanceof TaskError) return c.json({ error: "automation", message: e.message }, e.status);
          throw e;
        }
      };
      const id = (c: Context) => c.req.param("id") ?? "";
      app.get("/automations", (c) => c.json(view()));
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
    const routines = ctx.services.get("routines")!;
    const timer = setInterval(() => {
      void s.tick();
      void routines.tick();
    }, TICK_MS);
    timer.unref();
    return () => clearInterval(timer);
  },
};
