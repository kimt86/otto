// 원격 접속 모듈(O-115): GET /api/remote/machines · PUT /api/remote/machines/:id/user · POST /api/remote/machines/:id/ticket
// 셸은 세션 화면 터미널과 같은 길(relay 의 zsh → cc/shell-ws.ts)을 쓰고, 다른 맥이면 첫 줄로 ssh 를 친다.
// 테일스케일 CLI 가 없거나 OTTO_SECRETS=memory·OTTO_BACKGROUND=off 면 빈 목록이다.
import { existsSync } from "node:fs";
import { Hono } from "hono";
import { SHELL_WS_PATH } from "@otto/shared/shell-wire";
import { ShellId } from "@otto/shared";
import type { ShellService } from "../cc/shell.ts";
import type { OttoModule } from "../core.ts";
import { REMOTE_USERS_KEY, RemoteService, tailscaleCli, validTailnet, type ScreenProbe, type TailscaleRun } from "../remote/service.ts";

declare module "../core.ts" {
  interface ServiceMap {
    "cc.shells": ShellService;
  }
}

export function createRemoteModule(o: { run?: TailscaleRun; probe?: ScreenProbe } = {}): OttoModule {
  let svc: RemoteService | null = null;
  return {
    name: "remote",
    setup(ctx) {
      const { cfg, repo } = ctx;
      const bin = cfg.remote.tailscaleBin;
      const real = cfg.background && cfg.secrets !== "memory" && bin && existsSync(bin) ? tailscaleCli(bin) : null;
      svc = new RemoteService({
        run: o.run ?? real,
        ...(o.probe ? { probe: o.probe } : {}),
        tailnet: validTailnet(cfg.remote.tailnet ?? undefined),
        load: () => repo.getKv(REMOTE_USERS_KEY) ?? null,
        save: (v) => repo.setKv(REMOTE_USERS_KEY, v),
        now: ctx.now,
      });
    },
    routes: {
      web(ctx) {
        const r = new Hono();
        r.get("/remote/machines", async (c) => {
          try {
            return c.json({ machines: await svc!.machines() });
          } catch (e) {
            ctx.log(`원격 접속: 테일스케일 상태를 못 읽음 — ${e instanceof Error ? e.message.slice(0, 200) : ""}`); // i18n-ignore — 로그
            return c.json({ error: "unavailable" }, 503);
          }
        });
        r.put("/remote/machines/:id/user", async (c) => {
          const body = (await c.req.json().catch(() => null)) as { user?: unknown } | null;
          if (typeof body?.user !== "string" || !(await svc!.setUser(c.req.param("id"), body.user))) return c.json({ error: "bad_request" }, 400);
          return c.json({ ok: true });
        });
        // 셸 표. shellId 를 주면 그 셸이 relay 에 살아 있을 때만 다시 붙는다 — 죽은 ID 로 열면 relay 가 이 맥의 새 셸을 띄우기 때문이다
        r.post("/remote/machines/:id/ticket", async (c) => {
          if (c.req.header("sec-fetch-site") === "cross-site") return c.json({ error: "forbidden" }, 403);
          const shells = ctx.services.get("cc.shells");
          const host = ctx.services.get("cc.hub")?.connectedHosts()[0];
          if (!shells || !host) return c.json({ error: "unavailable" }, 503);
          const id = c.req.param("id");
          const target = await svc!.ssh(id).catch(() => undefined);
          if (!target) return c.json({ error: "not_found" }, 404);
          const body = (await c.req.json().catch(() => null)) as { shellId?: unknown } | null;
          const want = ShellId.safeParse(body?.shellId);
          const list = want.success ? await shells.list(host) : null;
          const alive = want.success && list?.ok === true && list.shells.some((s) => s.shellId === want.data);
          const token = shells.issueTicket({ host, shellId: alive ? want.data! : null, ...(!alive && target.command ? { run: target.command } : {}) });
          ctx.repo.audit("me", "remote.shell.ticket", id, { reattach: alive });
          // host: 셸을 끝낼 때(DELETE /api/cc/shells/:host/:id) 쓴다. 맥 이름과 relay 이름은 다르다
          return c.json({ token, path: SHELL_WS_PATH, host });
        });
        return r;
      },
    },
  };
}

export const remoteModule = createRemoteModule();
