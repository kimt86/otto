// 기기에 relay·지킴이를 설치하고, 올리고, 지운다. 그 기기에서 하는 일은 remote-setup.ts, 여기는 차례와 되돌리기다(docs/ref/own-terminal.md §4 「설치」).
//   살펴보기 → 묶음 올리기 → 풀고 확인(여기까지는 도는 것이 하나도 바뀌지 않는다) → 토큰·기록 → 연결 → 켜기 → relay 가 새 판으로 붙는지 확인 → 옛 판 치우기
// 켠 뒤에 붙지 않으면 처음 설치는 도로 지우고, 올리기는 앞 판을 다시 켠다.
import type { InstallFail, InstallItem, InstallPlan, InstallPlanResult, MachineFail, MachineInstalled, MachineJob, MachineStep } from "@otto/shared/machines";
import { buildBundle, bundleVersion, canBundle, hasMacApp, REPO } from "./bundle.ts";
import { newInstallId, type Machine } from "./model.ts";
import { dropNode, NODE_VERSION, nodeFits, nodeWhere, putNode, type NodeDist } from "./node-dist.ts";
import { NodeMissing, probe, setup, SetupError, upload, type NodeNeed, type Probe, type Remote } from "./remote.ts";
import type { SetupStatus } from "./remote-setup.ts";

export interface InstallerDeps {
  /** 그 기기로 ssh 한 번 */
  remote: (m: Machine) => Remote;
  machine: (id: string) => Machine | undefined;
  setInstalled: (id: string, v: MachineInstalled | null) => void;
  /** 그 기기의 일이 바뀌었다 */
  changed: () => void;
  /** relay 이름에 토큰을 새로 낸다. 이미 쓰는 이름이면 false */
  createHost: (host: string) => string | null;
  revokeHost: (host: string) => void;
  /** 지금 붙은 relay 의 판. 붙지 않았으면 null */
  hostVersion: (host: string) => string | null;
  /** 그 기기로 이어 둔 연결의 상태. 붙들고 있지 않으면 null */
  link?: (id: string) => { state: string; fail: MachineFail | null } | null;
  /** 이 기기에서 찾은 CLI 가 있는가. 살펴보지 않았으면 null */
  hasCli: (id: string) => boolean | null;
  /** 끝맺지 못한 설치의 relay 이름을 적어 둔다 — core 가 도중에 꺼져도 다음에 토큰을 거둔다 */
  load: () => string | null;
  save: (v: string) => void;
  audit: (what: string, id: string, detail: Record<string, unknown>) => void;
  now: () => number;
  log?: ((m: string) => void) | undefined;
  repo?: string | undefined;
  /** 전용 node 를 받아 오는 길. 없으면 node 가 없는 기기는 막힌다 */
  nodeDist?: NodeDist | undefined;
  /** relay 가 붙기를 기다리는 시간 */
  connectMs?: number | undefined;
}

const VERSION_TTL_MS = 60_000;

export class MachineInstaller {
  private readonly d: InstallerDeps;
  private readonly repo: string;
  private readonly jobs = new Map<string, MachineJob>();
  private readonly fails = new Map<string, InstallFail>();
  private latest: { at: number; v: string | null } | null = null;
  private closed = false;
  private readonly running = new Set<Promise<void>>();

  constructor(d: InstallerDeps) {
    this.d = d;
    this.repo = d.repo ?? REPO;
    // 지난번에 끝맺지 못한 것 가운데 기록에 남지 않은 토큰을 거둔다
    for (const [id, host] of Object.entries(this.pending())) if (d.machine(id)?.installed?.host !== host) d.revokeHost(host);
    if (d.load()) d.save("{}");
  }

  get available(): boolean {
    return canBundle(this.repo);
  }
  job(id: string): MachineJob | null {
    return this.jobs.get(id) ?? null;
  }
  fail(id: string): InstallFail | null {
    return this.fails.get(id) ?? null;
  }
  forget(id: string): void {
    this.fails.delete(id);
  }
  /** 이 저장소가 넣을 판. 만들 수 없으면 null */
  version(): string | null {
    if (this.latest && this.d.now() - this.latest.at < VERSION_TTL_MS) return this.latest.v;
    let v: string | null = null;
    try {
      if (this.available) v = bundleVersion(this.repo);
    } catch (e) {
      this.d.log?.(`기기: 설치 묶음을 만들 수 없음 — ${text(e)}`);
    }
    this.latest = { at: this.d.now(), v };
    return v;
  }

  private pending(): Record<string, string> {
    try {
      return JSON.parse(this.d.load() ?? "{}") as Record<string, string>;
    } catch {
      return {};
    }
  }
  private note(id: string, host: string | null): void {
    const p = this.pending();
    if (host) p[id] = host;
    else delete p[id];
    this.d.save(JSON.stringify(p));
  }

  /** 아무것도 바꾸지 않고, 무엇을 어디에 넣을지와 막힌 것을 본다 */
  async plan(id: string): Promise<InstallPlanResult> {
    const m = this.d.machine(id);
    const kind = m?.installed ? "upgrade" : "install";
    const version = this.version();
    if (!m || !version) return { ok: false, fail: { kind, reason: "pack_failed" } };
    try {
      const remote = this.d.remote(m);
      let p: Probe;
      try {
        p = await probe(remote);
      } catch (e) {
        if (e instanceof NodeMissing && this.canPut(e.need)) return { ok: true, plan: this.nodeless(m, version, e.need) };
        throw e;
      }
      const s = await setup(remote, p.node, "status", {}, { repo: this.repo });
      return { ok: true, plan: this.planOf(m, version, s) };
    } catch (e) {
      const f = failOf(kind, e);
      // node 문제는 그 기기에서 할 일이 있는 「막힘」이다
      if (f.reason === "node_missing" || f.reason === "node_old") return { ok: true, plan: { version, current: m.installed?.version ?? null, items: [], blocks: [f.reason], takeover: false, live: null, after: [] } };
      return { ok: false, fail: f };
    }
  }

  private canPut(n: NodeNeed): boolean {
    return !!this.d.nodeDist && nodeFits(n.platform);
  }
  /** 전용 node 를 넣어야 하는 기기. 설치 글이 아직 돌 수 없어, 나머지 막힘(디스크·감독)은 node 를 넣은 뒤에 본다 — 막히면 node 도 도로 뺀다 */
  private nodeless(m: Machine, version: string, n: NodeNeed): InstallPlan {
    const s = { platform: n.platform.split("-")[0]!, state: n.owner ? { machineId: n.owner } : null, blocks: [], live: n.owner ? null : 0 } as unknown as SetupStatus;
    const plan = this.planOf(m, version, s);
    return { ...plan, current: m.installed?.version ?? null, items: [{ what: "node", where: [nodeWhere], version: NODE_VERSION }, ...plan.items] };
  }
  /** 돌 수 있는 node. 없으면 전용 node 를 넣는다. 돌려준 made 는 이번에 넣었는가 */
  private async node(remote: Remote, step: (s: MachineStep) => void): Promise<{ p: Probe; made: boolean }> {
    try {
      return { p: await probe(remote), made: false };
    } catch (e) {
      if (!(e instanceof NodeMissing) || !this.canPut(e.need)) throw e;
      step("node");
      await putNode(remote, e.need, this.d.nodeDist!);
      return { p: await probe(remote), made: true };
    }
  }

  private planOf(m: Machine, version: string, s: SetupStatus): InstallPlan {
    const mac = s.platform === "darwin";
    const sup = mac ? ["~/Library/LaunchAgents/com.akadia.otto-remote-relay.plist", "~/Library/LaunchAgents/com.akadia.otto-remote-keeper.plist"] : ["~/.config/systemd/user/otto-remote-relay.service", "~/.config/systemd/user/otto-remote-keeper.service", "~/.config/systemd/user/otto-remote-keeper.timer"];
    const items: InstallItem[] = [
      { what: "program", where: [`~/.otto-remote/${version}/`] },
      { what: "relay", where: ["~/.otto-remote/relay/"] },
      { what: "token", where: ["~/.otto-remote/relay/token"] },
      { what: "supervise", where: sup },
      { what: "hooks", where: ["~/.claude/settings.json"] },
      { what: "keeper", where: ["~/.otto-keeper/"] },
      ...(mac && hasMacApp() ? [{ what: "app" as const, where: ["~/Applications/OTTO 터미널.app"] }] : []), // i18n-ignore — 앱 폴더 이름
    ];
    return {
      version,
      current: s.state?.version ?? null,
      items,
      blocks: s.blocks,
      takeover: s.state !== null && s.state.machineId !== m.installed?.machineId,
      live: s.live,
      after: [...(this.d.hasCli(m.id) === false ? (["cli_none"] as const) : []), ...(mac ? (["sleep"] as const) : [])],
    };
  }

  /** 사용자가 plan 을 보고 허락한 뒤에만. 이미 설치했으면 올리기(같은 판이면 고쳐 놓기) */
  install(id: string, version: string): "started" | "not_found" | "busy" | "stale" {
    const m = this.d.machine(id);
    if (!m) return "not_found";
    if (this.jobs.has(id) || this.closed) return "busy";
    // 본 것과 넣을 것이 다르면 다시 보게 한다
    this.latest = null;
    if (version !== this.version()) return "stale";
    const kind = m.installed ? "upgrade" : "install";
    this.start(m, kind, (step) => this.doInstall(m, kind, version, step), { version });
    return "started";
  }

  /** allow: 사용자가 보고 닫아도 된다고 한 살아 있는 터미널 수. 그보다 많으면 멈추고 알린다 */
  uninstall(id: string, allow: number | "any"): "started" | "not_found" | "busy" {
    const m = this.d.machine(id);
    if (!m) return "not_found";
    if (this.jobs.has(id) || this.closed) return "busy";
    this.start(
      m,
      "uninstall",
      async (step) => {
        const remote = this.d.remote(m);
        const { p } = await this.node(remote, step);
        const r = await setup(remote, p.node, "uninstall", { allow }, { onStep: step, repo: this.repo });
        if (m.installed) this.d.revokeHost(m.installed.host);
        this.d.setInstalled(id, null);
        if (r.left.length) throw Object.assign(new SetupError("other", r.left.join(" ")), { left: true });
      },
      {},
    );
    return "started";
  }

  private start(m: Machine, kind: MachineJob["kind"], run: (step: (s: MachineStep) => void) => Promise<void>, detail: Record<string, unknown>): void {
    const step = (s: MachineStep) => {
      this.jobs.set(m.id, { kind, step: s });
      this.d.changed();
    };
    this.fails.delete(m.id);
    step("check");
    const p = run(step)
      .then(
        () => this.d.audit(kind, m.id, { ...detail, ok: true }),
        (e: unknown) => {
          const f = failOf(kind, e);
          this.fails.set(m.id, f);
          this.d.audit(kind, m.id, { ...detail, ok: false, reason: f.reason });
          this.d.log?.(`기기 ${m.id}: ${kind} 멈춤 — ${f.reason}${f.detail ? ` ${f.detail}` : ""}`);
        },
      )
      .finally(() => {
        this.jobs.delete(m.id);
        this.running.delete(p);
        this.d.changed();
      });
    this.running.add(p);
  }

  private async doInstall(m: Machine, kind: "install" | "upgrade", version: string, step: (s: MachineStep) => void): Promise<void> {
    const remote = this.d.remote(m);
    const { p, made } = await this.node(remote, step);
    try {
      await this.put(m, kind, version, step, remote, p);
    } catch (e) {
      // 설치 기록이 남아 있으면(되돌리지 못했거나 앞 판이 돈다) 그대로 둔다
      if (made) await dropNode(remote).catch(() => {});
      throw e;
    }
  }

  private async put(m: Machine, kind: "install" | "upgrade", version: string, step: (s: MachineStep) => void, remote: Remote, p: Probe): Promise<void> {
    const opt = { onStep: step, repo: this.repo };
    const s = await setup(remote, p.node, "status", {}, opt);
    if (s.blocks.length) throw new SetupError(s.blocks[0]!);
    let b;
    try {
      b = buildBundle(`${s.platform}-${s.arch}`, this.repo);
    } catch (e) {
      throw new SetupError("pack_failed", text(e));
    }
    // 허락한 뒤 저장소가 바뀌었으면 본 적 없는 것을 넣지 않는다
    if (b.version !== version) throw new SetupError("pack_failed", b.version);
    step("send");
    await upload(remote, version, b.tgz);
    const ports = await setup(remote, p.node, "prepare", { version, sha256: b.sha256 }, { ...opt, timeoutMs: 900_000 });

    const was = m.installed;
    // 기록에 있던 것과 그 기기의 것이 같으면 토큰과 이름을 그대로 쓴다
    const keep = was !== null && s.state?.machineId === was.machineId && s.state.host === was.host;
    const machineId = keep ? was.machineId : newInstallId();
    let host = was?.host ?? "";
    let token: string | undefined;
    if (!keep) {
      if (was) this.d.revokeHost(was.host);
      [host, token] = this.newHost(m);
      this.note(m.id, host);
    }
    // 연결과 machineId 확인이 이 기록을 본다. 그래서 켜기 전에 적는다
    const installed: MachineInstalled = { host, version, machineId, port: ports.port, at: this.d.now() };
    this.d.setInstalled(m.id, installed);
    const on = (v: string) => ({ version: v, machineId, host, port: ports.port, hookPort: ports.hookPort, path: p.path, node: p.node });
    try {
      await setup(remote, p.node, "activate", { ...on(version), ...(token ? { token } : {}) }, opt);
      step("connect");
      await this.connected(m.id, host, version);
    } catch (e) {
      step("undo");
      await this.undo(m, remote, p, e, keep && s.state!.version !== version && s.ready.includes(s.state!.version) ? { ...was, port: ports.port } : null, on, keep);
      throw e;
    }
    this.note(m.id, null);
    // 치우지 못해도 설치는 된 것이다. 다음에 올릴 때 다시 치운다
    await setup(remote, p.node, "settle", { version }, opt).catch((e: unknown) => this.d.log?.(`기기 ${m.id}: 옛 판을 치우지 못함 — ${text(e)}`));
  }

  /** 앞 판이 있으면 그것을 다시 켜고, 처음 설치였으면 넣은 것을 뺀다. 되돌리지 못했으면 e 에 left 를 단다 */
  private async undo(m: Machine, remote: Remote, p: Probe, e: unknown, before: MachineInstalled | null, on: (v: string) => Parameters<typeof setup<"activate">>[3], keep: boolean): Promise<void> {
    const left = () => e instanceof SetupError && Object.assign(e, { left: true });
    try {
      if (before) {
        await setup(remote, p.node, "activate", on(before.version), { repo: this.repo });
        this.d.setInstalled(m.id, before);
      } else if (!keep) {
        await setup(remote, p.node, "uninstall", { allow: 0 }, { repo: this.repo });
        this.drop(m.id);
      } else left();
    } catch (x) {
      this.d.log?.(`기기 ${m.id}: 되돌리지 못함 — ${text(x)}`);
      left();
      // 처음 설치면 그 기기에 남은 relay 가 붙지 못하게 토큰은 거둔다. 다시 누르면 새 토큰으로 이어서 설치한다
      if (!keep) this.drop(m.id);
    }
  }
  private drop(id: string): void {
    const host = this.d.machine(id)?.installed?.host;
    if (host) this.d.revokeHost(host);
    this.d.setInstalled(id, null);
    this.note(id, null);
  }

  /** 이름은 세션 줄에 보인다. 영문 이름이면 그것으로, 아니면 기기 id 로 */
  private newHost(m: Machine): [string, string] {
    const base = m.name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24).replace(/-+$/, "") || m.id.replace("_", "-");
    for (let i = 1; i < 100; i++) {
      const host = i === 1 ? base : `${base}-${i}`;
      const token = this.d.createHost(host);
      if (token) return [host, token];
    }
    throw new SetupError("other", "host name");
  }

  /** 새 판의 relay 가 붙고, 연결이 그 기기의 포트가 바깥에 열리지 않은 것까지 확인할 때까지 */
  private async connected(id: string, host: string, version: string): Promise<void> {
    const end = Date.now() + (this.d.connectMs ?? 90_000);
    for (;;) {
      const link = this.d.link?.(id) ?? null;
      if (this.d.hostVersion(host) === `0.0.0+${version}` && (!link || link.state === "connected")) return;
      if (Date.now() > end) throw link?.fail ? new SetupError("ssh", "", link.fail) : new SetupError("relay_silent");
      if (this.closed) throw new SetupError("interrupted");
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    // 하던 ssh 가 끝나기를 조금 기다린다. 그 기기 쪽 일은 연결이 끊겨도 끝까지 간다
    if (!this.running.size) return;
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([Promise.allSettled([...this.running]), new Promise((r) => (timer = setTimeout(r, 3_000)))]);
    clearTimeout(timer);
  }
}

const text = (e: unknown): string => (e instanceof Error ? e.message : String(e));
function failOf(kind: MachineJob["kind"], e: unknown): InstallFail {
  if (!(e instanceof SetupError)) return { kind, reason: "other", detail: text(e).slice(0, 300) };
  const detail = e.message.replace(/[^\P{C}\n]/gu, "").slice(0, 600);
  return { kind, reason: e.reason, ...(detail ? { detail } : {}), ...(e.ssh ? { ssh: e.ssh } : {}), ...((e as { left?: boolean }).left ? { left: true } : {}) };
}
