// 지킴이 본체: 유닉스 소켓을 열고 세션들을 붙든다. 규칙은 docs/ref/own-terminal.md §2·§7.
// 판단하지 않는다 — Claude·승인·상태의 뜻을 모른다. 작게 두고 거의 고치지 않는다.
import { randomInt, randomUUID } from "node:crypto";
import { accessSync, appendFileSync, chmodSync, constants, existsSync, renameSync, rmSync, statSync, watch, type FSWatcher } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import {
  encodeJson,
  KEEPER_PROTO,
  keeperIdOf,
  KeeperRequest,
  paneOf,
  type KeeperErrorCode,
  type KeeperEvent,
  type KeeperResults,
  type KeeperSession,
} from "@otto/shared/keeper";
import { Conn, ConnViewer } from "./conn.ts";
import { ask } from "./ensure.ts";
import { loginShell, sessionEnv } from "./env.ts";
import { tryLock, type Lock } from "./lock.ts";
import { currentGen, generations, inode, logFile, prepareDirs, runDir, sessionsDir, setCurrentGen, sockPath } from "./paths.ts";
import { bootId, closeTree, listProcs, signal, startOf, tree, type Proc } from "./procs.ts";
import { Records, type Owner, type SessionRecord } from "./records.ts";
import { Screen } from "./screen.ts";
import { readScreen, Session, type SpawnSpec } from "./session.ts";
import { claimSource } from "./source.ts";
import { Starts } from "./starts.ts";
import { mono, sleep, within } from "./time.ts";
import { KEEPER_VERSION } from "./version.ts";

const KEEP_EXITED_MS = 24 * 3600_000;
/**
 * 스스로 멀쩡히 끝난 것(코드 0)이 아니면 끝났다고 적기를 미룬다: 맥을 다시 켤 때 프로그램이 지킴이보다 먼저 죽는데,
 * 그것을 끝난 세션으로 적으면 다시 켠 뒤 열리지 않는다. 이 사이에 지킴이도 끝나면 기록은 「살아 있음」으로 남는다.
 */
const EXIT_COMMIT_MS = 15_000;
/** 그래도 이만큼 지났으면 맥을 끄기 전에 끝난 것이다(사람이 exit 로 나간 셸은 앞 명령의 코드를 물려받아 0 이 아닐 때가 많다) */
const EXIT_SURE_MS = 5000;
const MAX_LIVE = 200;
/** 다시 켠 뒤 한꺼번에 여는 수. 수십 개의 CLI 가 함께 뜨면 맥이 몇 분을 버벅인다 */
const RESTORE_AT_ONCE = 4;
/** 되살리는 중인 세션에 온 요청이 기다리는 시간(클라이언트의 요청 제한 20초보다 짧게) */
const HOLD_MS = 15_000;
/** 놓친 것을 살피는 사이: 지워진 폴더, 못 쓴 기록, 못 연 세션 */
const TICK_MS = 30_000;
/** 지킴이 폴더가 지워졌는지 보는 사이. 맥의 폴더 알림은 그 폴더 자체가 지워진 것을 알려 주지 않을 때가 있다 */
const WHOLE_MS = 5000;

class Refuse extends Error {
  readonly code: KeeperErrorCode;
  constructor(code: KeeperErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

/** 아직 열지 않은(되살릴) 세션 */
interface Pending {
  r: SessionRecord;
  /** 앞 지킴이와 같은 부팅이다 — 앞 프로세스가 남아 있을 수 있다 */
  sameBoot: boolean;
  /** 앞 프로세스를 치웠다 — 이제 열어도 된다 */
  clear: boolean;
  error: string | null;
  opened: Promise<void>;
  open(): void;
}

export interface KeeperOptions {
  dir: string;
  gen: string;
  env?: NodeJS.ProcessEnv;
  /** 프로세스를 끝내는 법(시험이 바꾼다) */
  exit?: () => void;
}

export class Keeper {
  private readonly dir: string;
  private readonly gen: string;
  private readonly env: NodeJS.ProcessEnv;
  private readonly sessions = new Map<string, Session>();
  /** 앞 지킴이가 남긴 끝난 세션(화면은 파일에 있다) */
  private readonly past = new Map<string, SessionRecord>();
  /** 되살릴 세션. 목록에는 산 것으로 보인다 */
  private readonly pending = new Map<string, Pending>();
  /** 디스크에 못 쓴 끝난 화면 */
  private readonly unwritten = new Map<string, string>();
  /** 디스크에 못 쓴 기록 → 다시 쓴다 */
  private readonly unsaved = new Set<string>();
  private readonly soon = new Map<string, NodeJS.Timeout>();
  private readonly told = new Set<string>();
  private readonly childStart = new Map<string, string>();
  private readonly conns = new Set<Conn>();
  private readonly peers = new Map<string, net.Socket>();
  private readonly commits = new Map<string, { timer: NodeJS.Timeout; since: number }>();
  private readonly expiry = new Map<string, NodeJS.Timeout>();
  private readonly records: Records;
  private readonly owner: Owner;
  private readonly starts: Starts;
  private server: net.Server;
  private readonly sock: string;
  private readonly exit: () => void;
  private lock: Lock | null = null;
  private watcher: FSWatcher | null = null;
  private watched = "";
  private lockIno = "";
  private ticker: NodeJS.Timeout | null = null;
  private up = false;
  private stopping = false;
  /** 마지막으로 보았을 때 새 세션을 받는 세대였나 */
  private wasCurrent = false;
  private adopting: Promise<void> = Promise.resolve();
  private adoptAgain = false;
  private restoring = false;
  private creating: Promise<unknown> = Promise.resolve();
  /** 앞 지킴이의 기록을 처음 집기까지. 그 전의 목록은 비어 보여 클라이언트가 세션이 없어진 줄 안다 */
  private ready: Promise<void> | null = null;
  /** 답하지 않은 요청 수 — 물러나는 길에 마지막 세션을 닫은 답을 잃지 않게 */
  private inflight = 0;

  constructor(o: KeeperOptions) {
    this.dir = o.dir;
    this.gen = o.gen;
    this.env = o.env ?? process.env;
    prepareDirs(this.dir);
    this.records = new Records(this.dir);
    this.owner = { gen: this.gen, pid: process.pid, inst: randomUUID(), boot: bootId() };
    this.starts = new Starts(this.dir, this.gen, this.owner.boot);
    this.sock = sockPath(this.dir, this.gen);
    this.exit = o.exit ?? (() => process.exit(0));
    this.server = net.createServer((s) => this.onConn(s));
  }

  /** "busy": 같은 세대가 이미 돈다 · "halted": 잇달아 죽어 멈춰 두었다 */
  async start(): Promise<"ok" | "busy" | "halted"> {
    this.lock = tryLock(this.lockFile(this.gen));
    if (!this.lock) return "busy";
    this.lockIno = inode(this.lockFile(this.gen));
    // 잠금 파일이 지워졌다 새로 생겼으면 잠금을 잡고도 임자가 따로 있을 수 있다
    if (await this.answers(this.gen)) {
      this.lock.release();
      return "busy";
    }
    if (!this.starts.begin()) {
      this.lock.release();
      return "halted";
    }
    // 차례: 소켓을 연다 → 새 세션을 받는 세대가 된다 → 남은 세션을 집는다.
    // 소켓을 열지 못하고 죽는 판이 이름만 차지하거나 세션을 집은 채 사라지지 않게
    await this.listen();
    setCurrentGen(this.dir, this.gen);
    this.wasCurrent = true;
    this.up = true;
    try {
      claimSource(this.dir);
    } catch (e) {
      this.log(`소스 자리를 적지 못함: ${String(e)}`);
    }
    this.watch();
    let n = 0;
    this.ticker = setInterval(() => (++n % (TICK_MS / WHOLE_MS) ? this.look() : this.tick()), WHOLE_MS);
    this.ready = this.adopt().finally(() => (this.ready = null));
    this.watchPeers();
    await this.ready;
    this.log(`떴다: 판 ${KEEPER_VERSION} 세대 ${this.gen} pid ${process.pid}, 되살릴 세션 ${this.pending.size}개`);
    return "ok";
  }

  private lockFile(gen: string): string {
    return path.join(runDir(this.dir), `${gen}.lock`);
  }

  private async listen(): Promise<void> {
    // 잠금을 쥐었으므로 남아 있는 소켓은 죽은 것이다
    rmSync(this.sock, { force: true });
    await new Promise<void>((resolve, reject) => {
      this.server.once("error", reject);
      this.server.listen(this.sock, resolve);
    });
    this.server.removeAllListeners("error");
    this.server.on("error", (e) => this.log(`소켓 오류: ${e.message}`));
    chmodSync(this.sock, 0o600);
  }

  // ── 폴더가 지워졌을 때 ──

  private watch(): void {
    this.watcher?.close();
    this.watched = "";
    const now = inode(runDir(this.dir));
    this.watcher = watch(runDir(this.dir), () => this.onRunDir());
    this.watcher.on("error", (e) => this.log(`폴더 지켜보기 오류: ${String(e)}`));
    this.watched = now;
  }

  private onRunDir(): void {
    if (this.stopping) return;
    void this.heal();
    this.watchPeers();
    this.maybeRetire();
    // 폴더째 지우면 마지막 알림이 다 지워지기 전에 오고 그 뒤로는 오지 않는다 → 조금 뒤에 한 번 더
    clearTimeout(this.recheck);
    this.recheck = setTimeout(() => void this.heal(), 250);
  }

  private recheck: NodeJS.Timeout | undefined;
  private healing = false;
  /**
   * 누가 소켓·잠금·폴더를 지웠다: 그대로 두면 아무도 닿지 못하는 지킴이가 되고, 같은 세대가 하나 더 뜬다.
   * 세션이 있으면 모두 다시 쓰고, 없으면 끝낸다.
   */
  private async heal(): Promise<void> {
    if (this.stopping || this.healing || this.whole()) return;
    this.healing = true;
    try {
      // 지우는 쪽(rm -rf)이 아직 지우는 중일 수 있다 → 온전해질 때까지 몇 번
      for (let i = 0; i < 20 && !this.stopping && !this.whole(); i++) {
        if (this.liveCount() === 0) return this.stop(true);
        this.log("지킴이 폴더의 파일이 없어져 다시 쓴다");
        try {
          await this.rebuild();
        } catch (e) {
          this.log(`다시 쓰지 못함: ${String(e)}`);
        }
        await sleep(150);
      }
    } finally {
      this.healing = false;
    }
  }
  private whole(): boolean {
    return this.lockIno !== "" && this.watched !== "" && existsSync(this.sock) && inode(this.lockFile(this.gen)) === this.lockIno && inode(runDir(this.dir)) === this.watched && existsSync(sessionsDir(this.dir));
  }
  private async rebuild(): Promise<void> {
    prepareDirs(this.dir);
    if (!this.lockIno || inode(this.lockFile(this.gen)) !== this.lockIno) {
      // 그새 같은 세대가 하나 더 떴으면(기록이 없어 빈손이다) 물러나 달라고 한다. 세션을 이미 받았으면 거절하고, 그때는 다음에 다시
      if (existsSync(this.sock)) await ask(this.sock, "shutdown").then(() => sleep(200), () => {});
      const l = tryLock(this.lockFile(this.gen));
      if (!l) throw new Error("잠금을 잡지 못함");
      this.lock?.release();
      this.lock = l;
      this.lockIno = inode(this.lockFile(this.gen));
    }
    if (!this.watched || inode(runDir(this.dir)) !== this.watched) this.watch();
    if (!existsSync(this.sock)) {
      this.server.close();
      this.server = net.createServer((s) => this.onConn(s));
      await this.listen();
    }
    if (this.wasCurrent && currentGen(this.dir) === null) setCurrentGen(this.dir, this.gen);
    claimSource(this.dir);
    for (const s of this.sessions.values()) this.save(s);
    for (const p of this.pending.values()) this.records.write(p.r);
    for (const p of this.past.values()) if (!this.commits.has(p.session.id)) this.savePast(p.session.id);
  }

  private look(): void {
    void this.heal();
    if (this.pending.size) void this.restore();
  }

  private tick(): void {
    if (this.stopping) return;
    this.onRunDir();
    for (const id of [...this.unsaved]) {
      const s = this.sessions.get(id);
      if (s) this.save(s);
      else this.savePast(id);
    }
    if (this.adoptAgain) void this.adopt();
    else if (this.pending.size) void this.restore();
  }

  log(m: string): void {
    const line = `${new Date().toISOString()} [${this.gen}] ${m}\n`;
    try {
      const f = logFile(this.dir);
      if (existsSync(f) && statSync(f).size > 5 * 1024 * 1024) renameSync(f, `${f}.1`);
      appendFileSync(f, line, { mode: 0o600 });
    } catch {
      // 적지 못해도 세션은 산다
    }
  }

  // ── 세대 ──

  /** 새 세션을 받는 세대가 따로 있고 살아 있다. 이름만 남기고 죽었으면 물러난 것이 아니다 — 받을 지킴이가 나뿐이다 */
  private get retired(): boolean {
    const c = currentGen(this.dir);
    if (c !== null) this.wasCurrent = c === this.gen;
    return c !== null && c !== this.gen && this.seemsAlive(c);
  }

  /** 사는 동안 쥐는 잠금, 아니면 지금 이어진 연결 */
  private seemsAlive(gen: string): boolean {
    if (this.peers.get(gen)?.readyState === "open") return true;
    try {
      if (!existsSync(this.lockFile(gen))) return false;
      const l = tryLock(this.lockFile(gen));
      l?.release();
      return l === null;
    } catch {
      return false;
    }
  }

  /** 그 세대의 소켓이 답하나. 붙기는 하는데 답이 늦으면 바쁜 것이지 죽은 것이 아니다 */
  private async answers(gen: string): Promise<boolean> {
    const f = sockPath(this.dir, gen);
    if (!existsSync(f)) return false;
    return ask(f, "hello").then(
      () => true,
      (e: NodeJS.ErrnoException) => e.code !== "ECONNREFUSED" && e.code !== "ENOENT",
    );
  }

  /** 다른 세대에 붙어만 둔다: 끊기면 그 지킴이가 끝난 것 → 남긴 세션을 넘겨받는다(살피는 타이머를 두지 않으려고) */
  private watchPeers(): void {
    for (const g of generations(this.dir)) {
      if (g === this.gen || this.peers.has(g)) continue;
      const s = net.connect(sockPath(this.dir, g));
      this.peers.set(g, s);
      s.on("error", () => {});
      s.resume();
      s.on("close", () => {
        this.peers.delete(g);
        if (!this.stopping) this.peerGone(g);
      });
    }
  }

  private peerGone(g: string): void {
    try {
      if (this.retired) return; // 사는 지금 세대가 한다
      // 잠금까지 비어 있어야 죽은 것이다(뜨는 중일 수 있다)
      const l = tryLock(this.lockFile(g));
      if (!l) return;
      rmSync(sockPath(this.dir, g), { force: true });
      l.release();
      const c = currentGen(this.dir);
      if (c !== this.gen) {
        this.log(`새 세션을 받던 세대 ${c ?? "없음"} 이 죽어 이어받는다`);
        setCurrentGen(this.dir, this.gen);
      }
    } catch (e) {
      this.log(`죽은 세대 ${g} 를 치우지 못함: ${String(e)}`);
    }
    void this.adopt();
  }

  /** 물러난 세대는 맡은 세션이 다 끝나면 스스로 끝난다. 끝난 화면은 파일로 남아 지금 세대가 이어 보여 준다 */
  private maybeRetire(): void {
    if (!this.up || this.stopping || this.inflight > 0 || this.liveCount() > 0 || !this.retired) return;
    this.log("새 세대가 있고 맡은 세션이 없어 끝낸다");
    this.stop(true);
  }

  private liveCount(): number {
    let n = this.pending.size;
    for (const s of this.sessions.values()) if (s.live) n++;
    return n;
  }

  // ── 되살리기 ──

  /**
   * 그 기록의 임자가 살아 있나. 잠금(과 소켓)으로만 본다 — 부팅 표지가 다르다고 죽은 것으로 치면,
   * 표지를 한 번 잘못 읽었을 때 산 세션을 하나 더 열게 된다.
   */
  private async ownerAlive(o: Owner): Promise<boolean> {
    if (o.inst === this.owner.inst) return true;
    if (o.gen === this.gen) return false; // 이 세대의 잠금은 내가 쥐고 있다
    return this.seemsAlive(o.gen) || this.answers(o.gen);
  }

  /** 주인 없는 기록을 넘겨받는다. 두 지킴이가 한 기록을 함께 집지 않게 잠그고, 먼저 내 이름을 적은 뒤에 연다. 집기까지 기다리고 여는 것은 뒤에서 한다 */
  private adopt(): Promise<void> {
    this.adopting = this.adopting
      .then(() => this.claim())
      .catch((e) => {
        this.adoptAgain = true;
        this.log(`남은 세션을 집지 못함: ${String(e)}`);
      });
    return this.adopting;
  }

  private async claim(): Promise<void> {
    this.adoptAgain = false;
    let lock: Lock | null = null;
    for (const end = mono() + 10_000; !(lock = tryLock(path.join(runDir(this.dir), "adopt.lock"))); await sleep(50)) if (mono() > end) throw new Error("되살리기 잠금이 잡혀 있다");
    const got: Pending[] = [];
    const known = new Map<string, Promise<boolean>>();
    try {
      for (const r of this.records.all((f, why) => this.once(`읽지 못한 기록 ${f}: ${why}`))) {
        const id = r.session.id;
        const mineAlready = () => this.stopping || this.sessions.has(id) || this.past.has(id) || this.pending.has(id);
        if (mineAlready()) continue;
        const key = `${r.owner.gen} ${r.owner.inst}`;
        if (!known.has(key)) known.set(key, this.ownerAlive(r.owner));
        if ((await known.get(key)!) || mineAlready()) continue;
        try {
          const mine = { ...r, owner: this.owner };
          this.records.write(mine);
          if (r.session.exited) {
            this.keepPast(mine);
            continue;
          }
          const p = waiting({ ...mine, session: { ...r.session, restored: true, busy: false } }, r.owner.boot === this.owner.boot);
          this.pending.set(id, p);
          got.push(p);
          this.broadcast({ ev: "created", session: p.r.session });
        } catch (e) {
          // 이름을 적지 못했는데 열면 다른 지킴이와 겹칠 수 있다 → 다음에 다시
          this.adoptAgain = true;
          this.once(`기록을 넘겨받지 못함 ${id}: ${String(e)}`);
        }
      }
    } finally {
      lock.release();
    }
    if (got.length) void this.restore();
  }

  /** 되살릴 것을 몇 개씩 연다. 못 연 것은 그대로 두고 다음에 다시 한다 */
  private async restore(): Promise<void> {
    if (this.restoring || this.stopping) return;
    this.restoring = true;
    const tried = new Set<Pending>();
    try {
      for (;;) {
        const all = [...this.pending.values()].filter((p) => !tried.has(p));
        if (!all.length || this.stopping) return;
        await this.endLeftovers(all.filter((p) => !p.clear));
        const queue = all.filter((p) => p.clear);
        for (const p of all) tried.add(p);
        await Promise.all(
          Array.from({ length: RESTORE_AT_ONCE }, async () => {
            for (let p = queue.shift(); p && !this.stopping; p = queue.shift()) {
              const s = this.tryOpen(p);
              if (s) await Promise.race([s.started, sleep(HOLD_MS)]);
            }
          }),
        );
      }
    } catch (e) {
      this.once(`되살리다 멈춤: ${String(e)}`);
    } finally {
      this.restoring = false;
    }
  }

  private tryOpen(p: Pending): Session | null {
    const id = p.r.session.id;
    if (this.pending.get(id) !== p) return null; // 그새 열렸거나 닫혔다
    try {
      const s = this.reopen(p.r);
      this.pending.delete(id);
      p.open();
      return s;
    } catch (e) {
      p.error = e instanceof Error ? e.message : String(e);
      this.once(`되살리지 못함(다시 해 본다) ${id}: ${p.error}`);
      return null;
    }
  }

  /** 되살리는 중인 세션에 온 요청을 붙잡아 둔다. now: 차례를 기다리지 않고 바로 연다(사람이 보려고 한다) */
  private hold(ref: string, now: boolean): Promise<void> | null {
    const p = this.pending.get(keeperIdOf(ref) ?? "");
    if (!p) return null;
    if (now && p.clear) {
      if (this.tryOpen(p)) return null;
      throw new Refuse("spawn_failed", p.error ?? "cannot reopen the session");
    }
    return Promise.race([p.opened, sleep(HOLD_MS)]).then(() => {
      if (this.pending.has(p.r.session.id)) throw p.error ? new Refuse("spawn_failed", p.error) : new Refuse("busy", "the session is still being reopened");
    });
  }

  /** 같은 부팅에서 지킴이만 죽었을 때: 터미널을 잃고도 살아 있는 앞 프로세스를 끝낸다(다시 붙을 길이 없고, 두면 같은 대화가 둘 열린다) */
  private async endLeftovers(ps: readonly Pending[]): Promise<void> {
    const want = ps.filter((p) => p.sameBoot);
    // 시작 시각을 적기 전에 죽었으면 세션을 만든 시각과 맞춰 본다
    const same = (p: Proc, r: SessionRecord): boolean =>
      p.pid === r.session.pid && !p.zombie && (r.childStart ? p.start === r.childStart : Math.abs(Date.parse(p.start) - r.session.startedAt) < 3000);
    if (want.length) {
      const all = await listProcs(true);
      let left = want.flatMap(({ r }) => (all.some((p) => same(p, r)) ? tree(all, r.session.pid) : []));
      for (const p of left) signal(p.pid, "SIGHUP");
      for (const end = mono() + 2000; left.length && mono() < end; left = left.filter((p) => signal(p.pid, 0))) await sleep(50);
      if (left.length) {
        const now = new Map((await listProcs(true)).map((p) => [p.pid, p.start]));
        left = left.filter((p) => now.get(p.pid) === p.start);
        for (const p of left) signal(p.pid, "SIGKILL");
        for (const end = mono() + 2000; left.length && mono() < end; left = left.filter((p) => signal(p.pid, 0))) await sleep(20);
      }
    }
    for (const p of ps) p.clear = true;
  }

  /** 같은 말을 되풀이해 적지 않는다 */
  private once(m: string): void {
    if (this.told.has(m)) return;
    if (this.told.size > 1000) this.told.clear();
    this.told.add(m);
    this.log(m);
  }

  private reopen(r: SessionRecord): Session {
    const old = r.session;
    let cwd = old.cwd;
    // 폴더가 없어졌으면 홈에서 셸만 연다. resume 은 폴더에 매인 명령이라 다른 곳에서 치지 않는다
    const there = isDir(cwd);
    if (!there) cwd = os.homedir();
    return this.open(
      { ...old, cwd: old.cwd, startedAt: Date.now(), restored: true },
      { file: loginShell(this.env), args: ["-l"], cwd, env: sessionEnv(this.env, undefined, old.id), type: there ? old.resume : null },
    );
  }

  private keepPast(r: SessionRecord): void {
    const at = r.session.exited!.at;
    if (Date.now() - at >= KEEP_EXITED_MS) return this.records.remove(r.session.id);
    this.past.set(r.session.id, r);
    this.expire(r.session.id, at);
    this.broadcast({ ev: "created", session: r.session });
  }

  private expire(id: string, at: number): void {
    clearTimeout(this.expiry.get(id));
    const t = setTimeout(() => this.forget(id), within(at + KEEP_EXITED_MS - Date.now(), KEEP_EXITED_MS));
    t.unref();
    this.expiry.set(id, t);
  }

  private forget(id: string): void {
    clearTimeout(this.expiry.get(id));
    this.expiry.delete(id);
    this.sessions.delete(id);
    this.past.delete(id);
    this.childStart.delete(id);
    this.unwritten.delete(id);
    this.unsaved.delete(id);
    clearTimeout(this.commits.get(id)?.timer);
    this.commits.delete(id);
    for (const c of this.conns) c.viewers.delete(id);
    this.records.remove(id);
    this.broadcast({ ev: "removed", session: id });
  }

  // ── 세션 ──

  private recordOf(s: Session): SessionRecord {
    return { v: 1, session: { ...s.info }, owner: this.owner, childStart: this.childStart.get(s.id) ?? null, envNames: s.envNames };
  }

  /** 산 세션의 기록. 못 쓰면 다음에 다시 */
  private save(s: Session): void {
    clearTimeout(this.soon.get(s.id));
    this.soon.delete(s.id);
    if (!s.live || this.sessions.get(s.id) !== s) return;
    try {
      this.records.write(this.recordOf(s));
      this.unsaved.delete(s.id);
    } catch (e) {
      this.unsaved.add(s.id);
      this.once(`기록을 쓰지 못함(다시 해 본다) ${s.id}: ${String(e)}`);
    }
  }

  /** 끝난 세션의 기록. 못 쓰면 앞서 적은 「살아 있음」이라도 지운다 — 남겨 두면 끝난 세션이 다음에 되살아난다 */
  private savePast(id: string): void {
    const r = this.past.get(id);
    if (!r) return void this.unsaved.delete(id);
    try {
      const screen = this.unwritten.get(id);
      if (screen !== undefined) this.records.writeScreen(id, screen);
      this.unwritten.delete(id);
      this.records.write(r);
      this.unsaved.delete(id);
    } catch (e) {
      this.unsaved.add(id);
      this.once(`끝난 기록을 쓰지 못함(다시 해 본다) ${id}: ${String(e)}`);
      try {
        this.records.drop(id);
      } catch {
        // 다음에 다시
      }
    }
  }

  private lastScreen(id: string): string {
    return this.unwritten.get(id) ?? this.records.readScreen(id);
  }

  private open(info: Omit<KeeperSession, "pid" | "title" | "busy" | "lastOutputAt" | "exited">, spec: SpawnSpec): Session {
    const s = new Session(info, spec, {
      event: (e) => this.broadcast(e),
      exited: (x, screen) => this.onExited(x, screen),
      // 창을 끄는 동안 크기가 수십 번 바뀐다. 디스크까지 내리는 쓰기라 모아서 한 번
      dirty: (x) => {
        if (x.live && !this.soon.has(x.id)) this.soon.set(x.id, setTimeout(() => this.save(x), 200));
      },
      problem: (x, what, e) => this.log(`${x.id} ${what} 처리 중 예외: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`),
    });
    this.sessions.set(s.id, s);
    this.save(s);
    this.broadcast({ ev: "created", session: s.info });
    void this.learnStart(s);
    return s;
  }

  private async learnStart(s: Session): Promise<void> {
    // 적힐 때까지. 그 사이 죽으면 만든 시각으로 맞춰 본다(endLeftovers)
    for (let i = 0; s.live && !this.stopping; i++) {
      const start = await startOf(s.info.pid);
      if (start) {
        this.childStart.set(s.id, start);
        return this.save(s);
      }
      this.once("ps 가 늦어 세션의 시작 시각을 다시 읽는다");
      await sleep(Math.min(300 * (i + 1), 10_000));
    }
  }

  private onExited(s: Session, screen: string): void {
    const exit = s.info.exited!;
    const id = s.id;
    clearTimeout(this.soon.get(id));
    this.soon.delete(id);
    this.unsaved.delete(id);
    if (this.sessions.get(id) !== s) return;
    this.past.set(id, this.recordOf(s));
    this.sessions.delete(id);
    this.expire(id, exit.at);
    try {
      this.records.writeScreen(id, screen);
    } catch (e) {
      this.unwritten.set(id, screen);
      this.unsaved.add(id);
      this.once(`끝난 화면을 쓰지 못함(다시 해 본다) ${id}: ${String(e)}`);
    }
    const commit = (): void => {
      this.commits.delete(id);
      this.savePast(id);
      this.maybeRetire();
    };
    if (s.closing || exit.code === 0) commit();
    // 아직 「살아 있음」으로 남은 기록을 그대로 둔다
    else this.commits.set(id, { timer: setTimeout(commit, EXIT_COMMIT_MS), since: mono() });
  }

  private find(ref: string): Session {
    const id = keeperIdOf(ref);
    const s = id === null ? undefined : this.sessions.get(id);
    if (s) return s;
    if (id !== null && this.past.has(id)) throw new Refuse("exited", "the session has ended");
    throw new Refuse("not_found", "no such session");
  }
  private findLive(ref: string): Session {
    const s = this.find(ref);
    if (!s.live) throw new Refuse("exited", "the session has ended");
    return s;
  }

  /** 하나씩 만든다: 같은 key 로 함께 온 둘이 서로를 못 보고 둘 다 만들지 않게 */
  private create(r: Extract<KeeperRequest, { op: "create" }>): Promise<KeeperResults["create"]> {
    const p = this.creating.then(() => this.createOne(r));
    this.creating = p.catch(() => {});
    return p;
  }
  private async createOne(r: Extract<KeeperRequest, { op: "create" }>): Promise<KeeperResults["create"]> {
    if (this.stopping || this.retired) throw new Refuse("retired", "a newer keeper takes new sessions");
    if (r.key !== undefined) {
      for (const s of this.sessions.values()) if (s.live && s.info.key === r.key) return { session: s.info, existing: true };
      // 옛 세대가 붙들고 있는 것도 본다(기록은 한 폴더에 모인다)
      for (const p of this.pending.values()) if (p.r.session.key === r.key) return { session: p.r.session, existing: true };
      for (const o of this.records.all()) if (o.session.key === r.key && !o.session.exited && o.owner.inst !== this.owner.inst && (await this.ownerAlive(o.owner))) return { session: o.session, existing: true };
    }
    if (r.argv && r.command !== undefined) throw new Refuse("bad_request", "argv and command cannot be used together");
    if (this.liveCount() >= MAX_LIVE) throw new Refuse("busy", `already ${MAX_LIVE} sessions`);
    if (!path.isAbsolute(r.cwd) || !isDir(r.cwd)) throw new Refuse("bad_cwd", "cwd is not a folder");
    const id = randomId();
    const env = sessionEnv(this.env, r.env, id);
    let file = loginShell(env);
    let args = ["-l"];
    if (r.argv) {
      const found = which(r.argv[0]!, env.PATH ?? "", r.cwd);
      if (!found) throw new Refuse("bad_argv", `not found or not executable: ${r.argv[0]}`);
      file = found;
      args = r.argv.slice(1);
    }
    const minCols = r.minCols ?? null;
    let s: Session;
    try {
      s = this.open(
        {
          id,
          pane: paneOf(id),
          label: r.label ?? null,
          cwd: r.cwd,
          argv: r.argv ?? null,
          command: r.command ?? null,
          startedAt: Date.now(),
          cols: Math.max(r.cols, minCols ?? 0),
          rows: r.rows,
          restored: false,
          resume: r.resume ?? null,
          meta: r.meta ?? {},
          key: r.key ?? null,
          minCols,
        },
        { file, args, cwd: r.cwd, env, type: r.command ?? null },
      );
    } catch (e) {
      throw new Refuse("spawn_failed", e instanceof Error ? e.message : String(e));
    }
    if (r.colors) s.colors = r.colors;
    return { session: s.info, existing: false };
  }

  // ── 연결 ──

  private broadcast(e: KeeperEvent): void {
    let b: Uint8Array | null = null;
    for (const c of this.conns) if (c.hello) c.send((b ??= encodeJson(e)));
  }

  private onConn(sock: net.Socket): void {
    const c = new Conn(sock, (why) => this.log(`연결을 끊는다: ${why}`));
    this.conns.add(c);
    sock.on("error", () => {});
    sock.on("close", () => {
      this.conns.delete(c);
      for (const [id, v] of c.viewers) this.sessions.get(id)?.detach(v);
      c.viewers.clear();
    });
    sock.on("drain", () => {
      for (const [id, v] of c.viewers) {
        if (!v.lagging) continue;
        const send = (at: KeeperSession, seq: number, snapshot: string): void => {
          if (c.viewers.get(id) !== v) return;
          v.lagging = false;
          c.json({ ev: "snapshot", session: id, seq, snapshot, cols: at.cols, rows: at.rows } satisfies KeeperEvent);
        };
        c.whenRoom(() => {
          const s = this.sessions.get(id);
          if (v.lagging && s) s.resync(v.scrollback, ({ seq, snapshot }) => send(s.info, seq, snapshot));
        });
      }
    });
    sock.on("data", (d) => {
      try {
        for (const f of c.decoder.push(d as Buffer)) {
          if (f.kind === "json") void this.onRequest(c, f.value);
          else if (f.kind === "input" && c.hello) this.onInput(c, f.session, Buffer.from(f.data));
        }
      } catch (e) {
        // 깨진 흐름은 그 연결만 끊는다
        this.log(`연결을 끊는다: ${e instanceof Error ? e.message : String(e)}`);
        sock.destroy();
      }
    });
  }

  private onInput(c: Conn, ref: string, data: Buffer): void {
    const id = keeperIdOf(ref);
    const s = id === null ? undefined : this.sessions.get(id);
    if (!s?.live) return;
    const v = c.viewers.get(s.id);
    if (v && !v.view) s.use(v);
    s.write(data);
  }

  private async onRequest(c: Conn, value: unknown): Promise<void> {
    const rawId = (value as { id?: unknown } | null)?.id;
    const id = typeof rawId === "number" && Number.isInteger(rawId) && rawId >= 0 ? rawId : 0;
    const fail = (code: KeeperErrorCode, error: string): void => c.json({ id, ok: false, code, error });
    const p = KeeperRequest.safeParse(value);
    if (!p.success) {
      const i = p.error.issues[0];
      return fail("bad_request", `${i?.path.join(".") ?? ""}: ${i?.message ?? "bad request"}`);
    }
    const r = p.data;
    if (!c.hello && r.op !== "hello") return fail("bad_proto", "say hello first");
    this.inflight++;
    try {
      if (this.ready && r.op !== "hello") await this.ready;
      if (r.op === "attach") return await this.attach(c, r);
      const out = await this.handle(c, r);
      c.json({ id, ok: true, ...out });
      if (r.op === "shutdown") this.stop(true);
    } catch (e) {
      if (e instanceof Refuse) return fail(e.code, e.message);
      this.log(`${r.op} 처리 중 예외: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
      fail("internal", "internal error");
    } finally {
      this.inflight--;
      this.maybeRetire();
    }
  }

  private async attach(c: Conn, r: Extract<KeeperRequest, { op: "attach" }>): Promise<void> {
    const sid = keeperIdOf(r.session)!;
    const held = this.hold(sid, true);
    if (held) await held;
    if (!this.past.has(sid)) this.find(sid);
    const old = c.viewers.get(sid);
    if (old) this.sessions.get(sid)?.detach(old);
    const v = new ConnViewer(c, sid, { view: r.view ?? false, cols: r.cols, rows: r.rows, scrollback: r.scrollback });
    c.viewers.set(sid, v);
    const still = (): boolean => {
      if (c.viewers.get(sid) === v && !c.sock.destroyed) return true;
      c.json({ id: r.id, ok: false, code: "bad_request", error: "detached before the screen was ready" });
      return false;
    };
    c.whenRoom(() => {
      if (!still()) return;
      const past = this.past.get(sid);
      if (past) return c.json({ id: r.id, ok: true, session: past.session, seq: 0, snapshot: this.lastScreen(sid) });
      const s = this.sessions.get(sid);
      if (!s) return c.json({ id: r.id, ok: false, code: "not_found", error: "no such session" });
      if (r.colors) s.colors = r.colors;
      s.attach(v, r.scrollback, ({ seq, snapshot }) => c.json({ id: r.id, ok: true, session: s.info, seq, snapshot }), still);
    });
  }

  private async handle(c: Conn, r: Exclude<KeeperRequest, { op: "attach" }>): Promise<KeeperResults[keyof KeeperResults]> {
    if ("session" in r && r.op !== "detach" && r.op !== "remove" && !(r.op === "kill" && !r.signal)) {
      const held = this.hold(r.session, r.op === "text" || r.op === "keys");
      if (held) await held;
    }
    switch (r.op) {
      case "hello":
        if (r.proto !== KEEPER_PROTO) throw new Refuse("bad_proto", `this keeper speaks protocol ${KEEPER_PROTO}`);
        c.hello = true;
        return { proto: KEEPER_PROTO, version: KEEPER_VERSION, gen: this.gen, pid: process.pid };
      case "list":
        return { sessions: [...[...this.sessions.values()].map((s) => s.info), ...[...this.pending.values()].map((p) => p.r.session), ...[...this.past.values()].map((p) => p.session)] };
      case "create":
        return this.create(r);
      case "detach": {
        const id = keeperIdOf(r.session)!;
        const v = c.viewers.get(id);
        c.viewers.delete(id);
        if (v) this.sessions.get(id)?.detach(v);
        return {};
      }
      case "resize": {
        const s = this.findLive(r.session);
        const v = c.viewers.get(s.id);
        if (v) {
          v.cols = r.cols;
          v.rows = r.rows;
          if (!v.view) s.use(v);
        } else s.resize(r.cols, r.rows);
        return {};
      }
      case "screen": {
        const past = this.past.get(keeperIdOf(r.session)!);
        if (!past) return this.findLive(r.session).read(r.format, r.lines);
        const t = new Screen(past.session.cols, past.session.rows);
        try {
          t.write(this.lastScreen(past.session.id));
          return readScreen(t, r.format, r.lines);
        } finally {
          t.dispose();
        }
      }
      case "text": {
        const a = await this.findLive(r.session).text(r.text, { enter: r.enter, paste: r.paste });
        if (a === "not_ready") throw new Refuse("not_ready", "bracketed paste is off, so several lines would be entered one by one");
        if (a === "input_full") throw new Refuse("input_full", "the program is not reading its input");
        return a;
      }
      case "keys": {
        const a = await this.findLive(r.session).keys(r.keys);
        if (a === "input_full") throw new Refuse("input_full", "the program is not reading its input");
        if (a) throw new Refuse("bad_key", `unknown key: ${a.bad}`);
        return {};
      }
      case "procs": {
        const s = this.findLive(r.session);
        const all = await listProcs().catch(() => {
          throw new Refuse("busy", "cannot read the process list right now");
        });
        const top = all.find((p) => p.pid === s.info.pid);
        const foreground = top ? all.filter((p) => p.tty === top.tty && p.pgid === p.tpgid && !p.zombie && !p.name.startsWith("(")).map((p) => ({ pid: p.pid, name: p.name })) : [];
        return { shellPid: s.info.pid, foreground };
      }
      case "kill": {
        const waiting = this.pending.get(keeperIdOf(r.session)!);
        if (waiting && !r.signal) {
          await this.closePending(waiting, true);
          return {};
        }
        const s = this.findLive(r.session);
        if (r.signal) {
          for (const p of tree(await listProcs(true), s.info.pid)) signal(p.pid, r.signal);
          return {};
        }
        await this.close(s, true);
        return {};
      }
      case "remove": {
        const id = keeperIdOf(r.session)!;
        if (this.pending.has(id) || (!this.past.has(id) && this.find(id).live)) throw new Refuse("not_exited", "the session is still running");
        this.forget(id);
        return {};
      }
      case "set": {
        const s = this.findLive(r.session);
        if (r.label !== undefined) s.info.label = r.label;
        if (r.meta !== undefined) s.info.meta = r.meta;
        if (r.resume !== undefined) s.info.resume = r.resume;
        if (r.minCols !== undefined) {
          s.info.minCols = r.minCols;
          s.resize(s.info.cols, s.info.rows);
        }
        s.changed(false);
        this.save(s); // 되살릴 명령이 들어 있다 — 바로
        return { session: s.info };
      }
      case "shutdown": {
        const live = [...this.sessions.values()].filter((s) => s.live);
        const n = this.liveCount();
        if (n && !r.force) throw new Refuse("busy", `${n} sessions are running`);
        await Promise.all([...live.map((s) => this.close(s)), ...[...this.pending.values()].map((p) => this.closePending(p))]);
        return {};
      }
    }
  }

  private async close(s: Session, killed = false): Promise<void> {
    s.closing = true;
    s.killed ||= killed;
    await closeTree(s.info.pid);
    // 끝남이 알려질 때까지(대개 곧바로)
    for (let i = 0; i < 40 && s.live; i++) await new Promise((r) => setTimeout(r, 25));
  }

  /** 아직 열지 않은 세션을 닫는다 */
  private async closePending(p: Pending, killed = false): Promise<void> {
    const id = p.r.session.id;
    if (!p.clear) await this.endLeftovers([p]).catch((e) => this.log(`앞 프로세스를 끝내지 못함 ${id}: ${String(e)}`));
    const s = this.sessions.get(id);
    if (s?.live) return this.close(s, killed); // 그새 열렸다
    if (this.pending.get(id) !== p) return;
    this.pending.delete(id);
    p.open();
    const exited = { at: Date.now(), code: null, signal: null, ...(killed ? { closed: true as const } : {}) };
    this.past.set(id, { ...p.r, session: { ...p.r.session, exited } });
    this.savePast(id);
    this.expire(id, exited.at);
    this.broadcast({ ev: "exited", session: id, ...exited });
  }

  /** clean: 제대로 끝냄. 세션 기록은 건드리지 않으므로 살아 있던 것은 다음에 되살아난다 */
  stop(clean: boolean): void {
    if (this.stopping) return;
    this.stopping = true;
    this.watcher?.close();
    if (this.ticker) clearInterval(this.ticker);
    clearTimeout(this.recheck);
    for (const id of [...this.soon.keys()]) this.save(this.sessions.get(id)!);
    // 끝난 지 얼마 안 된 것: 새 세대가 있어 물러나는 길이면 끝난 것으로 적는다
    if (clean && this.liveCount() === 0) {
      for (const [id, c] of this.commits) {
        clearTimeout(c.timer);
        this.savePast(id);
      }
    }
    if (clean) this.starts.end();
    try {
      rmSync(this.sock, { force: true });
    } catch {
      // 다음에 뜨는 지킴이가 치운다
    }
    this.server.close();
    this.lock?.release();
    for (const c of this.conns) c.sock.end();
    this.log("끝난다");
    // 답이 나갈 틈
    setTimeout(this.exit, 50);
  }

  /** 맥이 꺼지는 중(SIGTERM): 기록을 「살아 있음」으로 둔 채 바로 끝난다 → 다음에 뜰 때 되살린다 */
  onTerm(): void {
    if (this.stopping) return;
    this.stopping = true;
    this.log("SIGTERM — 세션 기록을 남기고 끝난다");
    for (const id of [...this.soon.keys()]) this.save(this.sessions.get(id)!);
    for (const [id, c] of this.commits) {
      clearTimeout(c.timer);
      if (mono() - c.since > EXIT_SURE_MS) this.savePast(id);
    }
    this.starts.end();
    setTimeout(this.exit, 20);
  }
}

function waiting(r: SessionRecord, sameBoot: boolean): Pending {
  let open!: () => void;
  const opened = new Promise<void>((ok) => (open = ok));
  return { r, sameBoot, clear: false, error: null, opened, open };
}

const isDir = (p: string): boolean => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

const randomId = (): string => Array.from({ length: 10 }, () => randomInt(36).toString(36)).join("");

function which(cmd: string, PATH: string, cwd: string): string | null {
  const list = cmd.includes("/") ? [path.resolve(cwd, cmd)] : PATH.split(":").filter(Boolean).map((d) => path.join(d, cmd));
  for (const f of list) {
    try {
      accessSync(f, constants.X_OK);
      if (statSync(f).isFile()) return f;
    } catch {
      // 다음 곳
    }
  }
  return null;
}
