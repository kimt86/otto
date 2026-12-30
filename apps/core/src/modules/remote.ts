// 원격 접속 모듈(O-115): GET /api/remote/machines · PUT /api/remote/machines/:id/user · POST /api/remote/machines/:id/ticket
// 셸은 세션 화면 터미널과 같은 길(relay 의 zsh → cc/shell-ws.ts)을 쓰고, 다른 맥이면 첫 줄로 ssh 를 친다.
// 목록은 「기기」(O-120, modules/machines.ts)와 하나다: 기기에 넣은 맥은 그 기록의 계정·지문으로 들어가고, 넣은 서버도 여기에 함께 나온다.
// 아직 넣지 않은 맥은 전처럼 테일넷 이름과 remote.sshUsers 로 들어간다.
// 테일스케일 CLI 가 없거나 OTTO_SECRETS=memory·OTTO_BACKGROUND=off 면 빈 목록이다.
import { existsSync } from "node:fs";
import { Hono } from "hono";
import type { ShellService } from "../cc/shell.ts";
import type { OttoModule } from "../core.ts";
import { MACHINE_SELF } from "@otto/shared/machines";
import { shellTicket } from "../machines/ticket.ts";
import { REMOTE_USERS_KEY, RemoteService, tailscaleCli, validTailnet, type RemoteMachine, type ScreenProbe, type TailscaleRun } from "../remote/service.ts";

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
      const remote = svc;
      ctx.services.provide("remote.macs", () => remote.macs());
    },
    routes: {
      web(ctx) {
        const r = new Hono();
        /** 이 이름(테일넷 이름 또는 기기 id)으로 넣은 기기 */
        const twinOf = async (id: string) => {
          const ms = ctx.services.get("machines");
          const mac = (await svc!.macs().catch(() => [])).find((x) => x.id === id);
          return mac ? (mac.self ? undefined : ms?.byTailnet(mac)) : ms?.machine(id);
        };
        r.get("/remote/machines", async (c) => {
          const list = (await ctx.services.get("machines")?.list())?.machines.filter((m) => !m.self) ?? [];
          let macs: RemoteMachine[] = [];
          try {
            macs = await svc!.machines();
          } catch (e) {
            ctx.log(`원격 접속: 테일스케일 상태를 못 읽음 — ${e instanceof Error ? e.message.slice(0, 200) : ""}`); // i18n-ignore — 로그
            // 테일스케일이 없어도 넣은 기기의 터미널은 열린다
            if (!list.length) return c.json({ error: "unavailable" }, 503);
          }
          const rows = macs.map((m) => {
            const t = m.self ? undefined : list.find((x) => x.tailnet === m.id);
            return t ? { ...m, name: t.name, sshUser: t.user || m.sshUser, machineId: t.id, blocked: t.state === "blocked" } : { ...m, machineId: m.self ? MACHINE_SELF : null };
          });
          const rest = list
            .filter((t) => !macs.some((m) => m.id === t.tailnet))
            .map((t): RemoteMachine => ({ id: t.id, name: t.name, self: false, online: t.state !== "away", screen: false, screenUrl: null, sshUser: t.user, machineId: t.id, blocked: t.state === "blocked" }));
          return c.json({ machines: [...rows, ...rest] });
        });
        r.put("/remote/machines/:id/user", async (c) => {
          const id = c.req.param("id");
          const body = (await c.req.json().catch(() => null)) as { user?: unknown } | null;
          if (typeof body?.user !== "string") return c.json({ error: "bad_request" }, 400);
          const twin = await twinOf(id);
          const ok = twin ? twin.auth.kind !== "config" && ctx.services.get("machines")!.update(twin.id, { ...twin, user: body.user }).ok : await svc!.setUser(id, body.user);
          return ok ? c.json({ ok: true }) : c.json({ error: "bad_request" }, 400);
        });
        r.post("/remote/machines/:id/ticket", async (c) => {
          if (c.req.header("sec-fetch-site") === "cross-site") return c.json({ error: "forbidden" }, 403);
          const id = c.req.param("id");
          const ms = ctx.services.get("machines");
          const shells = ctx.services.get("cc.shells");
          const host = ms ? ms.localHost() : ctx.services.get("cc.hub")?.connectedHosts()[0];
          if (!shells || !host) return c.json({ error: "unavailable" }, 503);
          const twin = await twinOf(id);
          let run: string | null;
          if (twin) {
            const x = ms!.shell(twin.id);
            if (!x.ok) return c.json({ error: x.error }, x.error === "hostkey_unknown" ? 409 : 503);
            run = x.run;
          } else {
            const target = await svc!.ssh(id).catch(() => undefined);
            if (!target) return c.json({ error: "not_found" }, 404);
            run = target.command;
          }
          const body = (await c.req.json().catch(() => null)) as { shellId?: unknown } | null;
          const t = await shellTicket(shells, host, run, body?.shellId);
          ctx.repo.audit("me", "remote.shell.ticket", id, { reattach: t.reattach });
          return c.json({ token: t.token, path: t.path, host: t.host });
        });
        return r;
      },
    },
  };
}

export const remoteModule = createRemoteModule();
