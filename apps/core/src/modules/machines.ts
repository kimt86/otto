// 기기 모듈(O-120 3단계) — 목록·넣기·고치기·지우기·지문·연결해 보기·셸. 설계: docs/ref/own-terminal.md §4, 일은 machines/service.ts.
//   GET    /api/machines                목록(이 맥이 첫 줄)
//   GET    /api/machines/sources        고를 것(테일넷의 맥 · ~/.ssh/config 의 Host · ~/.ssh 의 열쇠 이름)
//   POST   /api/machines                넣기          PUT /api/machines/:id  고치기      DELETE /api/machines/:id(?keep=1) 지우기
//   POST   /api/machines/:id/scan       지문 읽기      POST …/trust {shown, replace?}  지문 확인
//   POST   /api/machines/:id/test       연결해 보기 + 살펴보기
//   POST   /api/machines/:id/key-term   열쇠 등록 한 줄을 채운 이 맥의 터미널 → {host, pane}. 비밀번호는 사용자가 거기에 친다
//   POST   /api/machines/:id/term       터미널 열기 → {host, pane}. 이미 열린 칸이 있으면 그것
//   POST   /api/machines/:id/plan       설치하면 무엇을 어디에 넣는지·막힌 것(아무것도 바꾸지 않는다)
//   POST   /api/machines/:id/install {version}      plan 을 본 뒤 설치·올리기 — 바로 답하고, 진행은 목록의 job·installFail 로
//   POST   /api/machines/:id/uninstall {allow}      넣은 것 빼기. allow 는 닫아도 된다고 확인한 터미널 수(모르면 "any")
// 비밀 저장소가 memory 이거나 OTTO_BACKGROUND=off 면 ssh 를 부르지 않는다(시험·미리 보기). 목록과 고치기는 그대로 된다.
import type { AddressInfo } from "node:net";
import path from "node:path";
import { Hono } from "hono";
import type { OttoModule } from "../core.ts";
import { t } from "../i18n.ts";
import { hashToken, newRelayToken } from "../cc/hub.ts";
import { MachineInstaller, type InstallerDeps } from "../machines/installer.ts";
import { nodeDist } from "../machines/node-dist.ts";
import { MachineService, type MachineDeps, type TailnetMac } from "../machines/service.ts";
import { MachineTerms } from "../machines/term.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** 기기 목록과 접속 */
    machines: MachineService;
    /** 기기에 relay·지킴이를 설치하는 일 */
    "machines.installer": MachineInstaller;
    "machines.terms": MachineTerms;
    /** 내 테일넷의 맥(원격 접속 모듈이 읽는다) */
    "remote.macs": () => Promise<TailnetMac[]>;
  }
}

/** 끝맺지 못한 설치의 relay 이름들 */
const INSTALLING_KEY = "machines.installing.v1";

export function createMachinesModule(o: Partial<MachineDeps> = {}, io: Partial<InstallerDeps> = {}): OttoModule {
  let svc: MachineService | null = null;
  let inst: MachineInstaller | null = null;
  let hubPort = 0;
  return {
    name: "machines",
    setup(ctx) {
      const { cfg, repo, services } = ctx;
      svc = new MachineService({
        dataDir: cfg.dataDir,
        load: (k) => repo.getKv(k) ?? null,
        save: (k, v) => repo.setKv(k, v),
        changed: () => void ctx.bus.publish("machines.changed", {}),
        connectedHosts: () => services.get("cc.hub")?.connectedHosts() ?? [],
        tailnet: async () => (await services.get("remote.macs")?.()) ?? [],
        installer: () => services.get("machines.installer"),
        terms: () => services.get("machines.terms"),
        enabled: cfg.background && cfg.secrets !== "memory",
        now: ctx.now,
        log: ctx.log,
        ...o,
      });
      const made = svc;
      services.provide("machines", made);
      const terms = services.get("cc.terms");
      if (terms) {
        const mine = new MachineTerms(terms);
        services.provide("machines.terms", mine);
        ctx.bus.onPassing((type, data) => {
          const host = (data as { host?: string }).host;
          if (type !== "cc.terms" || !host || host !== made.localHost()) return;
          if (mine.seen(host, (pane, label) => services.get("cc.hub")!.labelTerm(host, pane, label), (name) => t("coreWork.mcCutLabel", { name }))) ctx.bus.publish("machines.changed", {});
        });
      }
      const dropped = (host: string) => {
        repo.revokeHost(host);
        services.get("cc.hub")?.disconnect(host);
        ctx.bus.publish("cc.host_updated", { host, connected: false });
      };
      inst = new MachineInstaller({
        remote: (m) => made.remote(m),
        machine: (id) => made.machine(id),
        setInstalled: (id, v) => void made.setInstalled(id, v),
        changed: () => void ctx.bus.publish("machines.changed", {}),
        createHost: (host) => {
          const token = newRelayToken();
          return repo.createHost(host, hashToken(token)) ? token : null;
        },
        revokeHost: dropped,
        hostVersion: (host) => (services.get("cc.hub")?.isConnected(host) ? (repo.getHost(host)?.version ?? null) : null),
        nodeDist: nodeDist(path.join(cfg.dataDir, "machines", "node")),
        hasCli: (id) => made.hasCli(id),
        link: (id) => made.link(id),
        load: () => repo.getKv(INSTALLING_KEY) ?? null,
        save: (v) => repo.setKv(INSTALLING_KEY, v),
        audit: (what, id, detail) => repo.audit("me", `machine.${what}`, id, detail),
        now: ctx.now,
        log: ctx.log,
        ...io,
      });
      services.provide("machines.installer", inst);
      services.get("cc.hub")?.setMachineIdOf((h) => made.machineIdOf(h));
    },
    routes: {
      web(ctx) {
        const r = new Hono();
        const s = svc!;
        // 앱이 아닌 곳(다른 사이트, 같은 도메인의 파일 보기 주소)에서 온 요청은 받지 않는다. 쓰기는 apps.ts 가 Origin 도 본다
        const own = async (c: import("hono").Context, next: () => Promise<void>) => {
          const site = c.req.header("sec-fetch-site");
          if (site && site !== "same-origin" && site !== "none") return c.json({ error: "forbidden" }, 403);
          return next();
        };
        r.use("/machines", own);
        r.use("/machines/*", own);
        const body = async (c: import("hono").Context) => ((await c.req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
        // 감사 기록에는 id 와 종류만 — 주소·계정·열쇠 경로는 적지 않는다
        const audit = (what: string, id: string, detail: Record<string, unknown> = {}) => ctx.repo.audit("me", `machine.${what}`, id, detail);

        r.get("/machines", async (c) => c.json(await s.list()));
        r.get("/machines/sources", async (c) => c.json(await s.sources()));
        r.post("/machines", async (c) => {
          const b = await body(c);
          const x = s.add(b);
          if (!x.ok) return c.json(x, x.error === "bad_field" ? 400 : 409);
          const m = s.machine(x.id)!;
          audit("added", x.id, { auth: m.auth.kind, jump: m.jump !== null });
          return c.json({ id: x.id }, 201);
        });
        r.put("/machines/:id", async (c) => {
          const id = c.req.param("id");
          const x = s.update(id, await body(c));
          if (!x.ok) return c.json(x, x.error === "bad_field" ? 400 : x.error === "not_found" ? 404 : 409);
          audit("edited", id);
          return c.json({ ok: true });
        });
        r.delete("/machines/:id", (c) => {
          const id = c.req.param("id");
          const x = s.remove(id, c.req.query("keep") === "1");
          if (!x.ok) return c.json(x, x.error === "not_found" ? 404 : 409);
          if (x.revoke) {
            // 그 기기에 남은 relay 가 다시 붙지 못하게 토큰을 거둔다
            ctx.repo.revokeHost(x.revoke);
            ctx.services.get("cc.hub")?.disconnect(x.revoke);
            ctx.bus.publish("cc.host_updated", { host: x.revoke, connected: false });
          }
          audit("removed", id, { installed: x.revoke !== null });
          return c.json({ ok: true });
        });
        r.post("/machines/:id/scan", async (c) => {
          const x = await s.scan(c.req.param("id"));
          return x ? c.json(x) : c.json({ error: "not_found" }, 404);
        });
        r.post("/machines/:id/trust", async (c) => {
          const id = c.req.param("id");
          const b = await body(c);
          const x = s.trust(id, b.shown, b.replace === true);
          if (x !== "ok") return c.json({ error: x }, x === "not_found" ? 404 : 409);
          // 지문은 비밀이 아니다. 언제 무엇을 확인했는지 남겨 바뀐 까닭을 되짚는다
          audit("trusted", id, { replace: b.replace === true, shown: b.shown });
          return c.json({ ok: true });
        });
        r.post("/machines/:id/test", async (c) => {
          const id = c.req.param("id");
          const x = await s.test(id);
          if (!x) return c.json({ error: "not_found" }, 404);
          audit("tested", id, x.ok ? { ok: true } : { ok: false, reason: x.fail.reason });
          return c.json(x);
        });
        r.post("/machines/:id/key-term", async (c) => {
          const id = c.req.param("id");
          const terms = ctx.services.get("machines.terms");
          const x = s.keyPlace(id);
          if (!x.ok) return c.json({ error: x.error }, x.error === "not_found" ? 404 : 409);
          if (!terms) return c.json({ error: "no_relay" }, 409);
          const o = await terms.key({ id, name: t("coreWork.mcKeyLabel", { name: s.machine(id)!.name }), host: x.host, line: x.line }, "me");
          if (!o.ok) return c.json({ error: "failed", message: o.error }, 409);
          audit("key", id, { reused: o.reused });
          return c.json({ host: o.host, pane: o.pane });
        });
        r.post("/machines/:id/plan", async (c) => {
          if (!s.machine(c.req.param("id"))) return c.json({ error: "not_found" }, 404);
          return c.json(await inst!.plan(c.req.param("id")));
        });
        const begun = (x: "started" | "not_found" | "busy" | "stale") => (x === "started" ? ({ body: { ok: true }, code: 202 } as const) : ({ body: { error: x }, code: x === "not_found" ? 404 : 409 } as const));
        r.post("/machines/:id/install", async (c) => {
          const { version } = await body(c);
          const x = begun(inst!.install(c.req.param("id"), typeof version === "string" ? version : ""));
          return c.json(x.body, x.code);
        });
        r.post("/machines/:id/uninstall", async (c) => {
          const { allow } = await body(c);
          const x = begun(inst!.uninstall(c.req.param("id"), allow === "any" ? "any" : typeof allow === "number" && allow >= 0 ? Math.floor(allow) : 0));
          return c.json(x.body, x.code);
        });
        r.post("/machines/:id/term", async (c) => {
          const id = c.req.param("id");
          const terms = ctx.services.get("machines.terms");
          const x = s.shell(id);
          if (!x.ok) return c.json({ error: x.error }, x.error === "not_found" ? 404 : 409);
          if (!terms) return c.json({ error: "no_relay" }, 409);
          const o = await terms.open({ machine: id, name: s.machine(id)?.name ?? x.host, host: x.host, run: x.run }, "me");
          if (!o.ok) return c.json({ error: "failed", message: o.error }, 409);
          audit("terminal", id, { ssh: x.run !== null, reused: o.reused });
          return c.json({ host: o.host, pane: o.pane });
        });
        return r;
      },
    },
    attach(servers) {
      hubPort = (servers.relay.address() as AddressInfo).port;
    },
    background() {
      svc!.startTunnels(hubPort);
      return () => svc!.close();
    },
    close: async () => {
      await inst?.close();
      await svc?.close();
    },
  };
}

export const machinesModule = createMachinesModule();
