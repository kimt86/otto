// 기기 목록과 접속(O-120 3단계) — 기록·지문 확인·연결해 보기·살펴보기·셸 한 줄·연결 붙들기를 한데 묶는다. 설계: docs/ref/own-terminal.md §4.
// 지키는 것: 열쇠 내용과 비밀번호는 읽지도 적지도 않는다. 지문은 사용자가 확인한 것만 적는다. 이 맥은 늘 첫 기기다.
import { statSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import { MACHINE_SELF, type MachineCheck, type MachineFacts, type MachineFail, type MachineField, type MachineInstalled, type MachineList, type MachineScan, type MachineSources, type MachineView } from "@otto/shared/machines";
import { classify } from "./fail.ts";
import { fingerprint, matchKeys, readHostKeys } from "./hostkey.ts";
import { INSPECT_COMMAND, INSPECT_SCRIPT, parseFacts } from "./inspect.ts";
import type { MachineInstaller } from "./installer.ts";
import type { MachineTerms } from "./term.ts";
import type { Remote } from "./remote.ts";
import { expandHome, jumpChain, MACHINES_BAD_KEY, MACHINES_KEY, MachineRow, MAX_MACHINES, newMachineId, parseInput, parseMachinesKv, sameDoor, shortHome, type HostKeyLine, type Machine } from "./model.ts";
import { readConfigHosts, readKeys, type ConfigHost } from "./ssh-config.ts";
import { copyIdLine, runBin, shellLine, sshArgs, SSH_BIN, SSH_KEYGEN_BIN, sshFiles, writeSshFiles, type Runner, type SshFiles } from "./ssh.ts";
import { TunnelKeeper, type TunnelTarget } from "./tunnel.ts";

export interface TailnetMac {
  id: string;
  name: string;
  dns: string;
  self: boolean;
  online: boolean;
  user: string;
}

export interface MachineDeps {
  dataDir: string;
  load: (key: string) => string | null;
  save: (key: string, v: string) => void;
  /** 바뀜 알림(화면이 다시 읽는다) */
  changed: () => void;
  /** 지금 붙어 있는 relay 이름들 */
  connectedHosts: () => string[];
  /** 내 테일넷의 맥(원격 접속 O-115 이 읽은 것). 못 읽으면 빈 목록 */
  tailnet: () => Promise<TailnetMac[]>;
  installer: () => MachineInstaller | undefined;
  terms?: () => MachineTerms | undefined;
  /** ssh 를 부를까. 시험·미리 보기(비밀 저장소 memory, 뒤 작업 끔)에서는 false */
  enabled: boolean;
  now?: () => number;
  log?: (m: string) => void;
  home?: string;
  hostname?: string;
  user?: string;
  run?: Runner;
  bins?: { ssh?: string; keyscan?: string; keygen?: string };
  /** 닿는지 묻기(tcp). 시험이 바꾼다 */
  reach?: (address: string, port: number) => Promise<boolean>;
  tunnel?: { backoff?: readonly number[]; steadyMs?: number; readyMs?: number; slowMs?: number };
}

export type Change = { ok: true; id: string } | { ok: false; error: "bad_field"; field: MachineField } | { ok: false; error: "exists"; id: string } | { ok: false; error: "not_found" | "full" | "busy" };
export type Removal = { ok: true; revoke: string | null } | { ok: false; error: "not_found" | "installed" | "busy" } | { ok: false; error: "used_as_jump"; names: string[] };

/** 지문을 읽고 나서 이 안에 확인해야 한다 */
export const SCAN_TTL_MS = 10 * 60_000;
const REACH_MS = 1_500;
const REACH_STALE_MS = 15_000;

const tcpReach = (address: string, port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const s = net.connect({ host: address, port });
    const end = (ok: boolean) => {
      s.destroy();
      resolve(ok);
    };
    s.setTimeout(REACH_MS, () => end(false));
    s.once("connect", () => end(true));
    s.once("error", () => end(false));
  });

export class MachineService {
  readonly files: SshFiles;
  private readonly d: MachineDeps;
  private readonly now: () => number;
  private readonly home: string;
  private readonly run: Runner;
  private rows: Machine[];
  private readonly scans = new Map<string, { keys: HostKeyLine[]; exp: number }>();
  /** 마지막으로 해 본 결과(메모리만) */
  private readonly last = new Map<string, MachineCheck>();
  private readonly facts = new Map<string, MachineFacts>();
  private readonly reached = new Map<string, { at: number; ok: boolean }>();
  private readonly busy = new Map<string, Promise<unknown>>();
  private keeper: TunnelKeeper | null = null;
  private written = false;

  constructor(d: MachineDeps) {
    this.d = d;
    this.now = d.now ?? Date.now;
    this.home = d.home ?? os.homedir();
    this.run = d.run ?? runBin;
    this.files = sshFiles(d.dataDir);
    const raw = d.load(MACHINES_KEY);
    const { machines, bad } = parseMachinesKv(raw);
    if (bad && raw) {
      d.save(MACHINES_BAD_KEY, raw);
      d.log?.(`기기: 읽지 못한 기록 ${bad}개 — 원본을 ${MACHINES_BAD_KEY} 에 옮겨 둠`);
    }
    this.rows = machines;
  }

  // ── 기록 ──

  machine(id: string): Machine | undefined {
    return this.rows.find((m) => m.id === id);
  }

  private chain(m: Machine): Machine[] {
    return jumpChain(m.id, m.jump, this.rows) ?? [];
  }

  private store(rows: Machine[]): void {
    this.rows = rows;
    this.d.save(MACHINES_KEY, JSON.stringify({ v: 1, machines: rows }));
    this.written = false;
    this.d.changed();
    void this.keeper?.sync(this.targets());
  }

  private put(m: Machine): void {
    this.store(this.rows.map((x) => (x.id === m.id ? m : x)));
  }

  /** ssh 를 부르기 전에 설정 파일이 기록과 같은지 */
  private prepare(): void {
    if (this.written) return;
    writeSshFiles(this.rows, this.files, this.home);
    this.written = true;
  }

  private check(body: unknown, id: string): { ok: true; value: Omit<Machine, "id" | "hostKey" | "installed"> } | Extract<Change, { ok: false }> {
    const p = parseInput(body);
    if (!p.ok) return { ok: false, error: "bad_field", field: p.field };
    let v = p.value;
    if (v.auth.kind === "config") {
      // 별칭은 지금 설정에 또렷이 있는 것만. 주소·계정은 보여 주려고 설정에서 옮겨 적는다
      const { alias } = v.auth;
      const h = this.configHosts().find((x) => x.alias === alias);
      if (!h) return { ok: false, error: "bad_field", field: "alias" };
      v = { ...v, address: h.address, port: h.port, user: h.user };
    }
    if (v.auth.kind === "key") {
      const file = shortHome(v.auth.path, this.home).replace(/\.pub$/, "");
      try {
        if (!statSync(expandHome(file, this.home)).isFile()) throw new Error();
      } catch {
        return { ok: false, error: "bad_field", field: "key" };
      }
      v = { ...v, auth: { kind: "key", path: file } };
    }
    if (jumpChain(id, v.jump, this.rows) === null) return { ok: false, error: "bad_field", field: "jump" };
    const twin = this.rows.find((m) => m.id !== id && sameDoor(m, v));
    if (twin) return { ok: false, error: "exists", id: twin.id };
    return { ok: true, value: v };
  }

  add(body: unknown): Change {
    if (this.rows.length >= MAX_MACHINES) return { ok: false, error: "full" };
    const id = newMachineId();
    const c = this.check(body, id);
    if (!c.ok) return c;
    this.store([...this.rows, MachineRow.parse({ id, ...c.value, hostKey: null, installed: null })]);
    return { ok: true, id };
  }

  update(id: string, body: unknown): Change {
    const was = this.machine(id);
    if (!was) return { ok: false, error: "not_found" };
    if (this.d.installer()?.job(id)) return { ok: false, error: "busy" };
    const c = this.check(body, id);
    if (!c.ok) return c;
    const next = MachineRow.parse({ ...was, ...c.value });
    // 이 기기를 경유로 쓰는 기기들의 길이 끊기거나 돌지 않게
    const rows = this.rows.map((m) => (m.id === id ? next : m));
    if (rows.some((m) => m.jump && jumpChain(m.id, m.jump, rows) === null)) return { ok: false, error: "bad_field", field: next.auth.kind === "config" ? "alias" : "jump" };
    // 가리키는 곳이 달라졌으면 지문을 다시 확인한다
    const moved = was.address !== next.address || was.port !== next.port || was.jump !== next.jump || JSON.stringify([was.auth.kind, was.auth.kind === "config" && was.auth.alias]) !== JSON.stringify([next.auth.kind, next.auth.kind === "config" && next.auth.alias]);
    this.forget(id, moved);
    this.store(rows.map((m) => (m.id === id && moved ? { ...m, hostKey: null } : m)));
    return { ok: true, id };
  }

  private forget(id: string, facts: boolean): void {
    this.scans.delete(id);
    this.last.delete(id);
    this.reached.delete(id);
    if (facts) this.facts.delete(id);
  }

  /** 지우기. 설치한 것이 있으면 그대로 두겠다고 분명히 해야 한다(keepInstalled). revoke: 못 쓰게 할 relay 이름 */
  remove(id: string, keepInstalled: boolean): Removal {
    const m = this.machine(id);
    if (!m) return { ok: false, error: "not_found" };
    if (this.d.installer()?.job(id)) return { ok: false, error: "busy" };
    const users = this.rows.filter((x) => x.jump === id);
    if (users.length) return { ok: false, error: "used_as_jump", names: users.map((x) => x.name) };
    if (m.installed && !keepInstalled) return { ok: false, error: "installed" };
    this.forget(id, true);
    this.d.installer()?.forget(id);
    this.store(this.rows.filter((x) => x.id !== id));
    return { ok: true, revoke: m.installed?.host ?? null };
  }

  /** 설치 작업이 끝났을 때(또는 뺐을 때 null) */
  setInstalled(id: string, installed: MachineInstalled | null): boolean {
    const m = this.machine(id);
    if (!m) return false;
    this.put(MachineRow.parse({ ...m, installed }));
    return true;
  }

  // ── 고를 것 ──

  private configHosts(): ConfigHost[] {
    return readConfigHosts(this.home);
  }

  /** 그 테일넷 맥을 이미 넣었나 */
  byTailnet(mac: Pick<TailnetMac, "id" | "dns">): Machine | undefined {
    return this.rows.find((m) => !m.jump && (m.address === mac.dns || m.address === mac.id));
  }

  async sources(): Promise<MachineSources> {
    const macs = await this.d.tailnet().catch(() => []);
    return {
      tailnet: macs.filter((t) => !t.self && !this.byTailnet(t)).map((t) => ({ id: t.id, name: t.name, address: t.dns, user: t.user, online: t.online })),
      config: this.configHosts().map((h) => ({ ...h, taken: this.rows.some((m) => sameDoor(m, { ...h, jump: null, auth: { kind: "config", alias: h.alias } })) })),
      keys: readKeys(this.home),
    };
  }

  // ── 보기 ──

  /** 그 relay 가 hello 에 실어야 하는 기기 id(cc/hub.ts). 설치한 기기의 것이 아니면 null */
  machineIdOf(host: string): string | null {
    return this.rows.find((m) => m.installed?.host === host)?.installed?.machineId ?? null;
  }

  /** 이 맥의 relay — 설치한 기기의 relay 가 아닌 것 */
  localHost(): string | undefined {
    const far = new Set(this.rows.flatMap((m) => (m.installed ? [m.installed.host] : [])));
    return this.d.connectedHosts().find((h) => !far.has(h));
  }

  async list(): Promise<MachineList> {
    const macs = await this.d.tailnet().catch(() => []);
    const far = new Set(this.rows.flatMap((m) => (m.installed ? [m.installed.host] : [])));
    const self: MachineView = {
      id: MACHINE_SELF,
      name: (this.d.hostname ?? os.hostname()).replace(/\.local$/, "").split(".")[0] || MACHINE_SELF,
      self: true,
      address: "127.0.0.1",
      port: 0,
      user: this.d.user ?? os.userInfo().username,
      auth: { kind: "agent" },
      group: "",
      jump: null,
      fingerprints: [],
      installed: null,
      // 이 화면이 떠 있으면 이 맥은 켜져 있다. relay 가 아직 안 붙은 것뿐이다
      state: this.localHost() ? "connected" : "connecting",
      fail: null,
      hosts: this.d.connectedHosts().filter((h) => !far.has(h)),
      facts: null,
      tailnet: macs.find((t) => t.self)?.id ?? null,
      cut: false,
      job: null,
      installFail: null,
      upgrade: false,
    };
    const rest = await Promise.all(this.rows.map((m) => this.view(m, macs)));
    return { machines: [self, ...rest], installer: this.d.installer()?.available ?? false, ssh: this.d.enabled };
  }

  private async view(m: Machine, macs: TailnetMac[]): Promise<MachineView> {
    const { state, fail } = await this.state(m);
    const inst = this.d.installer();
    const newest = m.installed ? inst?.version() : null;
    return {
      id: m.id,
      name: m.name,
      self: false,
      address: m.address,
      port: m.port,
      user: m.user,
      auth: m.auth,
      group: m.group,
      jump: m.jump,
      fingerprints: (m.hostKey?.keys ?? []).map(fingerprint),
      installed: m.installed ? { host: m.installed.host, version: m.installed.version, port: m.installed.port, at: m.installed.at } : null,
      state,
      fail,
      hosts: m.installed ? [m.installed.host] : [],
      facts: this.facts.get(m.id) ?? null,
      tailnet: macs.find((t) => !t.self && this.byTailnet(t)?.id === m.id)?.id ?? null,
      cut: this.isCut(m.id),
      job: inst?.job(m.id) ?? null,
      installFail: inst?.fail(m.id) ?? null,
      upgrade: Boolean(newest && newest !== m.installed?.version),
    };
  }

  link(id: string): { state: MachineView["state"]; fail: MachineFail | null } | null {
    return this.keeper?.status(id) ?? null;
  }

  private async state(m: Machine): Promise<Pick<MachineView, "state" | "fail">> {
    if (!m.hostKey) return { state: "blocked", fail: { reason: "hostkey_unknown" } };
    const t = this.keeper?.status(m.id);
    // ssh 가 이어졌어도 relay 가 hub 에 붙어야 세션이 보인다
    if (t) return t.state === "connected" && !this.d.connectedHosts().includes(m.installed!.host) ? { state: "connecting", fail: null } : t;
    const last = this.last.get(m.id);
    if (last && !last.ok) {
      const why = last.fail.viaReason ?? last.fail.reason;
      const far = why === "unreachable" || why === "timeout" || why === "name_unknown";
      if (!far) return { state: "blocked", fail: last.fail };
      if (m.jump || m.auth.kind === "config" || !this.d.enabled) return { state: "away", fail: last.fail };
    }
    // 곧바로 닿는 기기는 포트가 열렸는지만 가볍게 본다(로그인하지 않는다)
    if (this.d.enabled && !m.jump && m.auth.kind !== "config") return (await this.reachable(m)) ? { state: "ready", fail: null } : { state: "away", fail: { reason: "unreachable" } };
    return { state: last?.ok ? "ready" : "unchecked", fail: null };
  }

  private async reachable(m: Machine): Promise<boolean> {
    const c = this.reached.get(m.id);
    if (c && this.now() - c.at < REACH_STALE_MS) return c.ok;
    const ok = await (this.d.reach ?? tcpReach)(m.address, m.port);
    this.reached.set(m.id, { at: this.now(), ok });
    return ok;
  }

  // ── 지문 ──

  /** 같은 기기에 같은 일을 겹쳐 하지 않는다 */
  private once<T>(key: string, f: () => Promise<T>): Promise<T> {
    const on = this.busy.get(key) as Promise<T> | undefined;
    if (on) return on;
    const p = f().finally(() => this.busy.delete(key));
    this.busy.set(key, p);
    return p;
  }

  scan(id: string): Promise<{ ok: true; scan: MachineScan } | { ok: false; fail: MachineFail } | null> {
    return this.once(`scan:${id}`, async () => {
      const m = this.machine(id);
      if (!m) return null;
      if (!this.d.enabled) return { ok: false, fail: { reason: "off" } };
      this.prepare();
      const r = await readHostKeys(m, this.chain(m), this.files, this.run, this.d.bins);
      // 읽는 사이에 고쳤거나 지웠으면 버린다
      if (this.machine(id) !== m) return { ok: false, fail: { reason: "other" } };
      if (!r.ok) {
        this.last.set(id, { ok: false, fail: r.fail });
        this.d.changed();
        return r;
      }
      this.scans.set(id, { keys: r.keys, exp: this.now() + SCAN_TTL_MS });
      const match = matchKeys(m.hostKey?.keys ?? null, r.keys);
      if (match === "changed") {
        this.last.set(id, { ok: false, fail: { reason: "hostkey_changed" } });
        this.d.changed();
      }
      return { ok: true, scan: { fingerprints: r.keys.map(fingerprint), match } };
    });
  }

  /**
   * 사용자가 확인한 지문을 적는다. 화면이 보낸 것은 지문뿐이고, 열쇠는 core 가 방금 읽어 둔 것에서 꺼낸다.
   * 화면에 보인 것과 읽어 둔 것이 하나라도 다르면 받지 않는다. 이미 확인한 것을 바꿀 때는 replace 가 있어야 한다.
   */
  trust(id: string, shown: unknown, replace: boolean): "ok" | "not_found" | "stale" | "changed" {
    const m = this.machine(id);
    if (!m) return "not_found";
    const s = this.scans.get(id);
    if (!s || s.exp < this.now() || !Array.isArray(shown)) return "stale";
    const want = s.keys.map((k) => fingerprint(k).sha256).sort();
    if (JSON.stringify([...shown].sort()) !== JSON.stringify(want)) return "stale";
    if (matchKeys(m.hostKey?.keys ?? null, s.keys) === "changed" && !replace) return "changed";
    this.forget(id, false);
    this.put({ ...m, hostKey: { keys: s.keys, at: this.now() } });
    return "ok";
  }

  // ── 접속 ──

  /** 연결해 보기 + 살펴보기(ssh 한 번) */
  test(id: string): Promise<MachineCheck | null> {
    return this.once(`test:${id}`, async () => {
      const m = this.machine(id);
      if (!m) return null;
      const r = await this.tryOnce(m);
      if (this.machine(id) !== m) return { ok: false, fail: { reason: "other" } };
      this.last.set(id, r);
      if (r.ok) {
        if (r.facts) this.facts.set(id, r.facts);
        this.reached.set(id, { at: this.now(), ok: true });
        this.keeper?.retry(id);
      } else this.reached.delete(id);
      this.d.changed();
      return r;
    });
  }

  private async tryOnce(m: Machine): Promise<MachineCheck> {
    if (!this.d.enabled) return { ok: false, fail: { reason: "off" } };
    if (!m.hostKey) return { ok: false, fail: { reason: "hostkey_unknown" } };
    const key = m.auth.kind === "key" ? expandHome(m.auth.path, this.home) : null;
    if (key) {
      try {
        statSync(key);
      } catch {
        return { ok: false, fail: { reason: "key_missing" } };
      }
    }
    this.prepare();
    const args = sshArgs(m, "batch", this.files, ["-T", "-o", "ClearAllForwardings=yes"], INSPECT_COMMAND);
    const r = await this.run(this.d.bins?.ssh ?? SSH_BIN, args, { input: INSPECT_SCRIPT, timeoutMs: 30_000 });
    const facts = parseFacts(r.stdout, this.now());
    // 셸이 열렸으면 들어간 것이다. 살펴보기가 중간에 멈춰도 연결은 된다
    if (facts || (r.code !== null && r.code !== 255 && !r.timedOut)) return { ok: true, facts };
    const fail = classify(r.stderr, m, this.chain(m), r.timedOut);
    if (fail.reason === "auth_denied" && key) {
      // 열쇠에 암호 문구가 있어서인지 — 빈 문구로 열리는지만 본다. 나온 글(공개 열쇠)은 버린다
      const g = await this.run(this.d.bins?.keygen ?? SSH_KEYGEN_BIN, ["-y", "-P", "", "-f", key], { timeoutMs: 5_000 });
      if (/incorrect passphrase/i.test(g.stderr)) return { ok: false, fail: { reason: "key_locked" } };
    }
    return { ok: false, fail };
  }

  /** 설치가 그 기기에서 글을 돌리는 길. 지문을 확인하지 않은 기기에는 가지 않는다 */
  remote(m: Machine): Remote {
    return async (command, o) => {
      if (!this.d.enabled) return { ok: false, fail: { reason: "off" } };
      if (!m.hostKey) return { ok: false, fail: { reason: "hostkey_unknown" } };
      this.prepare();
      const r = await this.run(this.d.bins?.ssh ?? SSH_BIN, sshArgs(m, "batch", this.files, ["-T", "-o", "ClearAllForwardings=yes"], command), o);
      // 무엇이든 답이 왔으면 들어간 것이다. 도중에 끊겼는지는 부른 쪽이 글을 보고 안다
      return r.stdout || (r.code !== null && r.code !== 255 && !r.timedOut) ? { ok: true, r } : { ok: false, fail: classify(r.stderr, m, this.chain(m), r.timedOut) };
    };
  }

  /** 살펴본 것 가운데 코딩 CLI 가 있는가. 살펴보지 않았으면 null */
  hasCli(id: string): boolean | null {
    const f = this.facts.get(id);
    return f ? f.clis.length > 0 : null;
  }

  /**
   * 셸 표에 실을 것. 이 맥이면 run null(그냥 셸). 지문을 확인하지 않은 기기는 열지 않는다.
   * host 는 ssh 를 칠 이 맥의 relay — 설정 파일이 이 맥에 있으므로 다른 기기의 relay 로 보내지 않는다.
   */
  private isCut(id: string): boolean {
    const host = this.localHost();
    return !!host && (this.d.terms?.()?.cut(host, id) ?? false);
  }

  /** 그 기기의 터미널을 열 자리. 설치한 기기의 relay 와 지킴이가 붙어 있으면 거기, 아니면 이 맥에서 ssh */
  shell(id: string): { ok: true; host: string; run: string | null } | { ok: false; error: "not_found" | "no_relay" | "hostkey_unknown" | "off" } {
    const m = this.machine(id);
    if (!m && id !== MACHINE_SELF) return { ok: false, error: "not_found" };
    if (m && !m.hostKey) return { ok: false, error: "hostkey_unknown" };
    const far = m?.installed?.host;
    if (far && this.d.connectedHosts().includes(far) && this.d.terms?.()?.ready(far)) return { ok: true, host: far, run: null };
    const host = this.localHost();
    if (!host) return { ok: false, error: "no_relay" };
    if (!m) return { ok: true, host, run: null };
    if (!this.d.enabled) return { ok: false, error: "off" };
    this.prepare();
    return { ok: true, host, run: shellLine(m, this.files, this.d.bins?.ssh) };
  }

  /** 비밀번호로 들어가는 기기에 열쇠를 등록하는 한 줄. 이 맥의 터미널에 채워 열고, 비밀번호는 사용자가 그 터미널에 직접 친다 */
  copyId(id: string): string | null {
    const m = this.machine(id);
    if (!m?.hostKey) return null;
    this.prepare();
    return copyIdLine(m, this.files, this.home);
  }

  /** 위 한 줄을 돌릴 자리 */
  keyPlace(id: string): { ok: true; host: string; line: string } | { ok: false; error: "not_found" | "no_relay" | "off" } {
    const line = this.copyId(id);
    if (!line) return { ok: false, error: "not_found" };
    if (!this.d.enabled) return { ok: false, error: "off" };
    const host = this.localHost();
    return host ? { ok: true, host, line } : { ok: false, error: "no_relay" };
  }

  // ── 연결 붙들기 ──

  private targets(): TunnelTarget[] {
    if (!this.keeper) return [];
    try {
      this.prepare();
    } catch (e) {
      // 설정 파일을 못 쓰면 연결만 쉰다 — core 는 떠야 한다
      this.d.log?.(`기기: ssh 설정을 쓰지 못함 — ${e instanceof Error ? e.message : ""}`);
      return [];
    }
    return this.rows.flatMap((m) => (m.installed && m.hostKey ? [{ machine: m, chain: this.chain(m), port: m.installed.port }] : []));
  }

  startTunnels(hubPort: number): void {
    if (this.keeper || !this.d.enabled) return;
    this.keeper = new TunnelKeeper({
      files: this.files,
      hubPort,
      onChange: () => this.d.changed(),
      ...(this.d.log ? { log: this.d.log } : {}),
      ...(this.d.bins?.ssh ? { bin: this.d.bins.ssh } : {}),
      ...this.d.tunnel,
    });
    void this.keeper.sync(this.targets());
  }

  async close(): Promise<void> {
    const k = this.keeper;
    this.keeper = null;
    await k?.close();
  }
}
