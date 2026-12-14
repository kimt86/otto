// 첫 실행 마법사·앱 안 설정 API(O-51 ②-1) — web 리스너 /api/setup*(로그인 뒤 — 다른 /api 와 같은 문지기).
//   GET    /api/setup               주인 설정(이름·언어·시간대)·로그인 길·두뇌 역할별 준비·열쇠 있음/없음·다시 켜기 필요·relay 설치 명령
//   PUT    /api/setup/owner         { name?, language?, timeZone? } → 주인 설정
//   PUT    /api/setup/secrets/:id   { value } (soniox·claude) → { ok, set: true } — 값은 돌려주지 않는다. env 로 들어오는 것은 409
//   DELETE /api/setup/secrets/:id
//   POST   /api/setup/done          마법사를 마침(자체 로그인에서 다시 띄우지 않음)
// 마법사의 나머지 걸음(두뇌·Google·relay 호스트)은 있던 API(/api/brain·/api/google/*·/api/cc/hosts)를 그대로 쓴다.
import { Hono } from "hono";
import { hasBrain } from "../brain/router.ts";
import type { OttoModule } from "../core.ts";
import { EnvManagedError, isAppSecretId } from "../owner/app-secrets.ts";
import { t } from "../i18n.ts";
import { cleanOwnerPatch } from "../owner/settings.ts";

/** relay 설치 명령(apps/relay install.ts). 호스트 이름 자리는 화면이 채운다. 주인 언어로(ko 는 「<호스트 이름>」) */
export const relayInstallCommand = (): string => t("coreApi.relayInstallCommand");

export const setupModule: OttoModule = {
  name: "setup",
  routes: {
    web(ctx) {
      const app = new Hono();
      const { cfg, owner, appSecrets } = ctx;
      // 켤 때의 두뇌 준비 — 그때 꺼져 있던 역할을 나중에 고르면, 켤 때 한 번 읽는 기능(작업 기억·대화 정리 등)은 다시 켜야 켜진다
      const brainState = () => ({ chat: hasBrain(cfg, "chat"), light: hasBrain(cfg, "light") });
      const bootReady = brainState();
      let restartNeeded = false;
      const brain = ctx.services.get("brain");
      brain?.onChange(() => {
        const now = brainState();
        if (((!bootReady.chat && now.chat) || (!bootReady.light && now.light))) restartNeeded = true;
      });

      app.get("/setup", (c) => {
        return c.json(
          {
            auth: { mode: cfg.auth.mode },
            owner: owner.view(),
            brain: brainState(),
            secrets: appSecrets.status(),
            restartNeeded,
            relayCommand: relayInstallCommand(),
          },
          200,
          { "cache-control": "no-store" },
        );
      });
      app.put("/setup/owner", async (c) => {
        try {
          const patch = cleanOwnerPatch(await c.req.json().catch(() => null));
          const v = owner.update(patch);
          if (patch.name) ctx.auth?.setName(patch.name);
          ctx.repo.audit("user", "setup.owner", "owner.settings", { fields: Object.keys(patch) });
          return c.json(v);
        } catch (e) {
          return c.json({ error: "bad_request", message: e instanceof Error ? e.message : String(e) }, 400);
        }
      });
      app.put("/setup/secrets/:id", async (c) => {
        const id = c.req.param("id");
        if (!isAppSecretId(id)) return c.json({ error: "not_found" }, 404);
        const b = (await c.req.json().catch(() => null)) as { value?: unknown } | null;
        if (typeof b?.value !== "string") return c.json({ error: "bad_request", message: t("coreApi.needField", { field: "value" }) }, 400);
        try {
          await appSecrets.set(id, b.value);
          restartNeeded = true;
          ctx.repo.audit("user", "setup.secret_set", id, {});
          return c.json({ ok: true, set: true });
        } catch (e) {
          if (e instanceof EnvManagedError) return c.json({ error: "env_managed", message: e.message }, 409);
          return c.json({ error: "bad_request", message: e instanceof Error ? e.message : String(e) }, 400);
        }
      });
      app.delete("/setup/secrets/:id", async (c) => {
        const id = c.req.param("id");
        if (!isAppSecretId(id)) return c.json({ error: "not_found" }, 404);
        try {
          await appSecrets.delete(id);
          restartNeeded = true;
          ctx.repo.audit("user", "setup.secret_deleted", id, {});
          return c.json({ ok: true, set: false });
        } catch (e) {
          if (e instanceof EnvManagedError) return c.json({ error: "env_managed", message: e.message }, 409);
          return c.json({ error: "bad_request", message: e instanceof Error ? e.message : String(e) }, 400);
        }
      });
      app.post("/setup/done", (c) => {
        const v = owner.markSetupDone(new Date(ctx.now()).toISOString());
        ctx.repo.audit("user", "setup.done", "owner.settings", {});
        return c.json(v);
      });
      return app;
    },
  },
};
