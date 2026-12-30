// 지킴이 본체: 유닉스 소켓을 열고 세션들을 붙든다. 규칙은 docs/ref/own-terminal.md §2·§7.
// 판단하지 않는다 — Claude·승인·상태의 뜻을 모른다. 작게 두고 거의 고치지 않는다.
import { randomInt, randomUUID } from "node:crypto";
import { accessSync, appendFileSync, chmodSync, constants, existsSync, renameSync, rmSync, statSync, watch, type FSWatcher } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import {
  encodeJson,
  encodeOutputFrame,
  FrameDecoder,
  KEEPER_PROTO,
  keeperIdOf,
  KeeperRequest,
  paneOf,
  type KeeperErrorCode,
  type KeeperEvent,
  type KeeperResults,
  type KeeperSession,
} from "@otto/shared/keeper";
import { loginShell, sessionEnv } from "./env.ts";
import { tryLock, type Lock } from "./lock.ts";
import { currentGen, generations, logFile, prepareDirs, runDir, setCurrentGen, sockPath } from "./paths.ts";
import { bootId, closeTree, listProcs, listProcsSync, signal, tree } from "./procs.ts";
import { Records, type Owner, type SessionRecord } from "./records.ts";
import { Screen } from "./screen.ts";
import { Session, type SpawnSpec, type Viewer } from "./session.ts";
import { Starts } from "./starts.ts";
import { KEEPER_VERSION } from "./version.ts";

/** 화면 하나에 밀린 양이 이만큼을 넘으면 출력을 버리고 스냅숏으로 따라잡게 한다 */
const LAG_BYTES = 1024 * 1024;
/** 스냅숏 하나(8MB)를 보내고도 이만큼 쌓였으면 읽지 않는 연결이다 → 끊는다 */
const DEAD_BYTES = 24 * 1024 * 1024;
const KEEP_EXITED_MS = 24 * 3600_000;
/**
 * 스스로 멀쩡히 끝난 것(코드 0)이 아니면 끝났다고 적기를 미룬다: 맥을 다시 켤 때 프로그램이 지킴이보다 먼저 죽는데,
 * 그것을 끝난 세션으로 적으면 다시 켠 뒤 열리지 않는다. 이 사이에 지킴이도 끝나면 기록은 「살아 있음」으로 남는다.
 */
const EXIT_COMMIT_MS = 15_000;
const MAX_LIVE = 200;

class Refuse extends Error {
  readonly code: KeeperErrorCode;
  constructor(code: KeeperErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

class Conn {
  readonly sock: net.Socket;
  readonly decoder = new FrameDecoder();
  readonly viewers = new Map<string, ConnViewer>();
  hello = false;
  constructor(sock: net.Socket) {
    this.sock = sock;
  }
  send(b: Uint8Array): void {
    if (this.sock.destroyed) return;
    this.sock.write(b);
    if (this.sock.writableLength > DEAD_BYTES) this.sock.destroy();
  }
  json(v: unknown): void {
    this.send(encodeJson(v));
  }
}

class ConnViewer implements Viewer {
  view: boolean;
  cols: number;
  rows: number;
  used = 0;
  lagging = false;
  private readonly conn: Conn;
  private readonly id: string;
  constructor(conn: Conn, id: string, view: boolean, cols: number, rows: number) {
    this.conn = conn;
    this.id = id;
    this.view = view;
    this.cols = cols;
    this.rows = rows;
  }
  output(seq: number, data: Buffer): void {
    if (this.lagging) return;
    if (this.conn.sock.writableLength > LAG_BYTES) {
      this.lagging = true; // 이어지는 것은 버린다. 밀린 것이 다 나가면(drain) 스냅숏부터
      return;
    }
    this.conn.send(encodeOutputFrame(this.id, seq, data));
  }
}

export interface KeeperOptions {
  dir: string;
  gen: string;
  env?: NodeJS.ProcessEnv;
}

export class Keeper {
  private readonly dir: string;
  private readonly gen: string;
  private readonly env: NodeJS.ProcessEnv;
  private readonly sessions = new Map<string, Session>();
  /** 앞 지킴이가 남긴 끝난 세션(화면은 파일에 있다) */
  private readonly past = new Map<string, SessionRecord>();
  private readonly childStart = new Map<string, string>();
  private readonly conns = new Set<Conn>();
  private readonly peers = new Map<string, net.Socket>();
  private readonly commitTimers = new Map<string, NodeJS.Timeout>();
  private readonly expiry = new Map<string, NodeJS.Timeout>();
  private readonly records: Records;
  private readonly owner: Owner;
  private readonly starts: Starts;
  private server: net.Server;
  private lock: Lock | null = null;
  private watcher: FSWatcher | null = null;
  private stopping = false;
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
    this.server = net.createServer((s) => this.onConn(s));
  }

  /** "busy": 같은 세대가 이미 돈다 · "halted": 잇달아 죽어 멈춰 두었다 */
  async start(): Promise<"ok" | "busy" | "halted"> {
    const sock = sockPath(this.dir, this.gen);
    this.lock = tryLock(path.join(runDir(this.dir), `${this.gen}.lock`));
    if (!this.lock) return "busy";
    if (!this.starts.begin()) {
      this.lock.release();
      return "halted";
    }
    setCurrentGen(this.dir, this.gen);
    this.adopt();
    await this.listen(sock);
    this.watcher = watch(runDir(this.dir), () => {
      if (!existsSync(sock)) void this.lostSocket(sock);
      this.watchPeers();
      this.maybeRetire();
    });
    this.watcher.on("error", (e) => this.log(`폴더 지켜보기 오류: ${String(e)}`));
    this.watchPeers();
    this.log(`떴다: 판 ${KEEPER_VERSION} 세대 ${this.gen} pid ${process.pid}, 되살린 세션 ${[...this.sessions.values()].filter((s) => s.info.restored).length}개`);
    return "ok";
  }

  private async listen(sock: string): Promise<void> {
    // 잠금을 쥐었으므로 남아 있는 소켓은 죽은 것이다
    rmSync(sock, { force: true });
    await new Promise<void>((resolve, reject) => {
      this.server.once("error", reject);
      this.server.listen(sock, resolve);
    });
    this.server.removeAllListeners("error");
    this.server.on("error", (e) => this.log(`소켓 오류: ${e.message}`));
    chmodSync(sock, 0o600);
  }

  private relistening = false;
  /** 누가 소켓 파일을 지웠다: 그대로 두면 아무도 닿지 못하는 지킴이가 된다. 세션이 있으면 다시 열고, 없으면 끝낸다 */
  private async lostSocket(sock: string): Promise<void> {
    if (this.stopping || this.relistening) return;
    if (this.liveCount() === 0) return this.stop(true);
    this.relistening = true;
    this.log("소켓 파일이 없어져 다시 연다");
    try {
      prepareDirs(this.dir);
      this.server.close();
      this.server = net.createServer((s) => this.onConn(s));
      await this.listen(sock);
    } catch (e) {
      this.log(`소켓을 다시 열지 못함: ${String(e)}`);
    } finally {
      this.relistening = false;
    }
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

  private get retired(): boolean {
    const c = currentGen(this.dir);
    return c !== null && c !== this.gen;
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
        if (this.stopping || this.retired) return;
        // 잠금까지 비어 있어야 죽은 것이다(뜨는 중일 수 있다)
        const l = tryLock(path.join(runDir(this.dir), `${g}.lock`));
        if (!l) return;
        rmSync(sockPath(this.dir, g), { force: true });
        l.release();
        this.adopt();
      });
    }
  }

  /** 물러난 세대는 맡은 세션이 다 끝나면 스스로 끝난다. 끝난 화면은 파일로 남아 지금 세대가 이어 보여 준다 */
  private maybeRetire(): void {
    if (this.stopping || this.inflight > 0 || !this.retired || this.liveCount() > 0) return;
    this.log("새 세대가 있고 맡은 세션이 없어 끝낸다");
    this.stop(true);
  }

  private liveCount(): number {
    let n = 0;
    for (const s of this.sessions.values()) if (s.live) n++;
    return n;
  }

  // ── 되살리기 ──

  private ownerAlive(o: Owner): boolean {
    if (o.inst === this.owner.inst) return true;
    if (o.boot !== this.owner.boot || o.gen === this.gen) return false; // 같은 세대의 잠금은 내가 쥐고 있다
    const l = tryLock(path.join(runDir(this.dir), `${o.gen}.lock`));
    l?.release();
    return l === null;
  }

  /** 주인 없는 기록을 넘겨받는다. 두 지킴이가 한 기록을 함께 집지 않게 잠그고, 먼저 내 이름을 적은 뒤에 연다 */
  private adopt(): void {
    const lock = tryLock(path.join(runDir(this.dir), "adopt.lock"), 5000);
    if (!lock) return this.log("되살리기 잠금을 잡지 못했다");
    const live: SessionRecord[] = [];
    try {
      for (const r of this.records.all()) {
        if (this.sessions.has(r.session.id) || this.past.has(r.session.id) || this.ownerAlive(r.owner)) continue;
        const sameBoot = r.owner.boot === this.owner.boot;
        const mine = { ...r, owner: this.owner };
        this.records.write(mine);
        if (r.session.exited) this.keepPast(mine);
        else live.push({ ...mine, childStart: sameBoot ? r.childStart : null });
      }
    } finally {
      lock.release();
    }
    this.endLeftovers(live);
    for (const r of live) {
      try {
        this.reopen(r);
      } catch (e) {
        this.log(`되살리지 못함 ${r.session.id}: ${String(e)}`);
        const gone = { ...r, session: { ...r.session, busy: false, exited: { at: Date.now(), code: null, signal: null } } };
        this.records.write(gone);
        this.keepPast(gone);
      }
    }
  }

  /** 같은 부팅에서 지킴이만 죽었을 때: 터미널을 잃고도 살아 있는 앞 프로세스를 끝낸다(다시 붙을 길이 없고, 두면 같은 대화가 둘 열린다) */
  private endLeftovers(rs: readonly SessionRecord[]): void {
    const want = rs.filter((r) => r.childStart);
    if (!want.length) return;
    const alive = () => {
      const all = listProcsSync();
      return want.flatMap((r) => (all.some((p) => p.pid === r.session.pid && p.start === r.childStart && !p.zombie) ? tree(all, r.session.pid) : []));
    };
    let left = alive();
    for (const p of left) signal(p.pid, "SIGHUP");
    const until = Date.now() + 2000;
    while (left.length && Date.now() < until) {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
      left = left.filter((p) => signal(p.pid, 0));
    }
    if (!left.length) return;
    const now = new Map(listProcsSync().map((p) => [p.pid, p.start]));
    for (const p of left) if (now.get(p.pid) === p.start) signal(p.pid, "SIGKILL");
  }

  private reopen(r: SessionRecord): void {
    const old = r.session;
    let cwd = old.cwd;
    // 폴더가 없어졌으면 홈에서 셸만 연다. resume 은 폴더에 매인 명령이라 다른 곳에서 치지 않는다
    const there = isDir(cwd);
    if (!there) cwd = os.homedir();
    this.open(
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
    const t = setTimeout(() => this.forget(id), Math.max(0, at + KEEP_EXITED_MS - Date.now()));
    t.unref();
    this.expiry.set(id, t);
  }

  private forget(id: string): void {
    clearTimeout(this.expiry.get(id));
    this.expiry.delete(id);
    this.sessions.delete(id);
    this.past.delete(id);
    this.childStart.delete(id);
    for (const c of this.conns) c.viewers.delete(id);
    this.records.remove(id);
    this.broadcast({ ev: "removed", session: id });
  }

  // ── 세션 ──

  private save(s: Session): void {
    this.saveAs(s, s.info);
  }
  private saveAs(s: Session, info: KeeperSession): void {
    try {
      this.records.write({ v: 1, session: info, owner: this.owner, childStart: this.childStart.get(s.id) ?? null, envNames: s.envNames });
    } catch (e) {
      this.log(`기록을 쓰지 못함 ${s.id}: ${String(e)}`);
    }
  }

  private open(info: Omit<KeeperSession, "pid" | "title" | "busy" | "lastOutputAt" | "exited">, spec: SpawnSpec): Session {
    const s = new Session(info, spec, {
      event: (e) => this.broadcast(e),
      exited: (x) => this.onExited(x),
      dirty: (x) => {
        if (!x.live) return;
        this.save(x);
      },
      problem: (x, what, e) => this.log(`${x.id} ${what} 처리 중 예외: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`),
    });
    this.sessions.set(s.id, s);
    this.save(s);
    this.broadcast({ ev: "created", session: s.info });
    void listProcs()
      .then((all) => {
        const p = all.find((x) => x.pid === s.info.pid);
        if (!p) return;
        this.childStart.set(s.id, p.start);
        if (s.live) this.save(s);
      })
      .catch(() => {});
    return s;
  }

  private onExited(s: Session): void {
    const exit = s.info.exited!;
    this.expire(s.id, exit.at);
    try {
      this.records.writeScreen(s.id, s.finalScreen);
    } catch (e) {
      this.log(`끝난 화면을 쓰지 못함 ${s.id}: ${String(e)}`);
    }
    const commit = (): void => {
      this.commitTimers.delete(s.id);
      if (this.sessions.get(s.id) === s) this.save(s);
      this.maybeRetire();
    };
    if (s.closing || exit.code === 0) commit();
    else {
      // 아직 「살아 있음」으로 남은 기록을 그대로 둔다
      const t = setTimeout(commit, EXIT_COMMIT_MS);
      this.commitTimers.set(s.id, t);
    }
  }

  private find(ref: string): Session {
    const id = keeperIdOf(ref);
    const s = id === null ? undefined : this.sessions.get(id);
    if (!s) throw new Refuse(id !== null && this.past.has(id) ? "exited" : "not_found", "no such session");
    return s;
  }
  private findLive(ref: string): Session {
    const s = this.find(ref);
    if (!s.live) throw new Refuse("exited", "the session has ended");
    return s;
  }

  private create(r: Extract<KeeperRequest, { op: "create" }>): KeeperResults["create"] {
    if (this.stopping || this.retired) throw new Refuse("retired", "a newer keeper takes new sessions");
    if (r.key !== undefined) {
      for (const s of this.sessions.values()) if (s.live && s.info.key === r.key) return { session: s.info, existing: true };
      // 옛 세대가 붙들고 있는 것도 본다(기록은 한 폴더에 모인다)
      for (const o of this.records.all()) if (o.session.key === r.key && !o.session.exited && o.owner.inst !== this.owner.inst && this.ownerAlive(o.owner)) return { session: o.session, existing: true };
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
    const c = new Conn(sock);
    this.conns.add(c);
    sock.on("error", () => {});
    sock.on("close", () => {
      this.conns.delete(c);
      for (const [id, v] of c.viewers) this.sessions.get(id)?.detach(v);
      c.viewers.clear();
    });
    sock.on("drain", () => {
      for (const [id, v] of c.viewers) {
        const s = this.sessions.get(id);
        if (!v.lagging || !s) continue;
        s.resync(({ seq, snapshot }) => {
          if (c.viewers.get(id) !== v) return;
          v.lagging = false;
          c.json({ ev: "snapshot", session: id, seq, snapshot, cols: s.info.cols, rows: s.info.rows } satisfies KeeperEvent);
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
      if (r.op === "attach") return this.attach(c, r);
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

  private attach(c: Conn, r: Extract<KeeperRequest, { op: "attach" }>): void {
    const sid = keeperIdOf(r.session)!;
    const past = this.past.get(sid);
    if (past) return c.json({ id: r.id, ok: true, session: past.session, seq: 0, snapshot: this.records.readScreen(sid) });
    const s = this.find(sid);
    if (r.colors) s.colors = r.colors;
    const old = c.viewers.get(sid);
    if (old) s.detach(old);
    const v = new ConnViewer(c, sid, r.view ?? false, r.cols, r.rows);
    c.viewers.set(sid, v);
    s.attach(
      v,
      r.scrollback,
      ({ seq, snapshot }) => c.json({ id: r.id, ok: true, session: s.info, seq, snapshot }),
      () => {
        if (c.viewers.get(sid) === v && !c.sock.destroyed) return true;
        c.json({ id: r.id, ok: false, code: "bad_request", error: "detached before the screen was ready" });
        return false;
      },
    );
  }

  private async handle(c: Conn, r: Exclude<KeeperRequest, { op: "attach" }>): Promise<KeeperResults[keyof KeeperResults]> {
    switch (r.op) {
      case "hello":
        if (r.proto !== KEEPER_PROTO) throw new Refuse("bad_proto", `this keeper speaks protocol ${KEEPER_PROTO}`);
        c.hello = true;
        return { proto: KEEPER_PROTO, version: KEEPER_VERSION, gen: this.gen, pid: process.pid };
      case "list":
        return { sessions: [...[...this.sessions.values()].map((s) => s.info), ...[...this.past.values()].map((p) => p.session)] };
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
        if (!past) return this.find(r.session).read(r.format, r.lines);
        const t = new Screen(past.session.cols, past.session.rows);
        try {
          t.write(this.records.readScreen(past.session.id));
          return { text: r.format === "text" ? t.text(r.lines) : t.ansi(r.lines), cols: t.cols, rows: t.rows, cursor: t.cursor() };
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
        const all = await listProcs();
        const top = all.find((p) => p.pid === s.info.pid);
        const foreground = top ? all.filter((p) => p.tty === top.tty && p.pgid === p.tpgid && !p.zombie && !p.name.startsWith("(")).map((p) => ({ pid: p.pid, name: p.name })) : [];
        return { shellPid: s.info.pid, foreground };
      }
      case "kill": {
        const s = this.findLive(r.session);
        if (r.signal) {
          for (const p of tree(await listProcs(), s.info.pid)) signal(p.pid, r.signal);
          return {};
        }
        await this.close(s);
        return {};
      }
      case "remove": {
        const id = keeperIdOf(r.session)!;
        if (!this.past.has(id) && this.find(id).live) throw new Refuse("not_exited", "the session is still running");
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
        s.changed(true);
        return { session: s.info };
      }
      case "shutdown": {
        const live = [...this.sessions.values()].filter((s) => s.live);
        if (live.length && !r.force) throw new Refuse("busy", `${live.length} sessions are running`);
        await Promise.all(live.map((s) => this.close(s)));
        return {};
      }
    }
  }

  private async close(s: Session): Promise<void> {
    s.closing = true;
    await closeTree(s.info.pid);
    // 끝남이 알려질 때까지(대개 곧바로)
    for (let i = 0; i < 40 && s.live; i++) await new Promise((r) => setTimeout(r, 25));
  }

  /** clean: 제대로 끝냄. 세션 기록은 건드리지 않으므로 살아 있던 것은 다음에 되살아난다 */
  stop(clean: boolean): void {
    if (this.stopping) return;
    this.stopping = true;
    this.watcher?.close();
    // 끝난 지 얼마 안 된 것: 새 세대가 있어 물러나는 길이면 끝난 것으로 적는다
    if (clean && this.liveCount() === 0) {
      for (const [id, t] of this.commitTimers) {
        clearTimeout(t);
        const s = this.sessions.get(id);
        if (s) this.save(s);
      }
    }
    if (clean) this.starts.end();
    try {
      rmSync(sockPath(this.dir, this.gen), { force: true });
    } catch {
      // 다음에 뜨는 지킴이가 치운다
    }
    this.server.close();
    this.lock?.release();
    for (const c of this.conns) c.sock.end();
    this.log("끝난다");
    // 답이 나갈 틈
    setTimeout(() => process.exit(0), 50);
  }

  /** 맥이 꺼지는 중(SIGTERM): 기록을 「살아 있음」으로 둔 채 바로 끝난다 → 다음에 뜰 때 되살린다 */
  onTerm(): void {
    if (this.stopping) return;
    this.stopping = true;
    this.log("SIGTERM — 세션 기록을 남기고 끝난다");
    for (const t of this.commitTimers.values()) clearTimeout(t);
    this.starts.end();
    setTimeout(() => process.exit(0), 20);
  }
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
