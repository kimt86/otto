// 지킴이(apps/keeper)에 붙는 쪽(O-120, docs/ref/own-terminal.md §2 「약속」).
//   - 지킴이는 세대마다 소켓이 하나다(run/<세대>.sock). 전부에 붙어 세션을 합쳐 본다. 새 세션은 새 판이 받고, 옛 판은 retired 로 거절한다.
//   - 연결이 끊긴 세대의 세션은 마지막으로 안 값을 그대로 둔다(끝난 것이 아니라 모르는 것이다). 그 지킴이가 죽은 지 오래면 그때 뺀다 —
//     되살아난 세션은 새 세대에 같은 id 로 나타난다.
//   - 화면 하나 = 연결 하나(openView). 지킴이는 연결마다 밀린 양을 재고 크기를 고르므로, 한 연결에 여러 화면을 섞지 않는다.
import { readdirSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import {
  encodeInputFrame,
  encodeJson,
  FrameDecoder,
  keeperIdOf,
  KeeperEvent,
  KeeperReply,
  KeeperSession,
  KEEPER_PROTO,
  type KeeperArgs,
  type KeeperOp,
  type KeeperResults,
} from "@otto/shared/keeper";
import { t as tr } from "./i18n.ts";

export class KeeperError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export const keeperDir = (env: NodeJS.ProcessEnv = process.env): string => env.OTTO_KEEPER_DIR || path.join(os.homedir(), ".otto-keeper");

const SCAN_MS = 1_000;
const CALL_MS = 10_000;
/** 죽은 지킴이의 세션을 이만큼 더 들고 있는다(다시 떠서 되살리는 시간) */
export const LOST_KEEP_MS = 60_000;

interface ConnHandlers {
  event(e: KeeperEvent): void;
  output?(session: string, seq: number, data: Uint8Array): void;
  closed(why: string): void;
}

/** 소켓 하나 */
export class KeeperConn {
  private readonly sock: net.Socket;
  private readonly h: ConnHandlers;
  private readonly waiting = new Map<number, { resolve: (v: never) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
  private seq = 0;
  private dead = false;

  constructor(file: string, h: ConnHandlers) {
    this.h = h;
    this.sock = net.connect(file);
    const dec = new FrameDecoder();
    this.sock.on("data", (chunk: Buffer) => {
      try {
        for (const f of dec.push(chunk)) {
          if (f.kind === "output") this.h.output?.(f.session, f.seq, f.data);
          else if (f.kind === "json") this.onJson(f.value);
        }
      } catch (e) {
        this.close(e instanceof Error ? e.message : String(e));
      }
    });
    this.sock.on("error", (e) => this.close(e.message));
    this.sock.on("close", () => this.close("closed"));
  }

  private onJson(v: unknown): void {
    if (v && typeof v === "object" && "ev" in v) {
      // 모르는 소식(새 판)은 버린다
      const e = KeeperEvent.safeParse(v);
      if (e.success) this.h.event(e.data);
      return;
    }
    const r = KeeperReply.safeParse(v);
    if (!r.success) return;
    const w = this.waiting.get(r.data.id);
    if (!w) return;
    this.waiting.delete(r.data.id);
    clearTimeout(w.timer);
    if (r.data.ok) w.resolve(r.data as never);
    else w.reject(new KeeperError(r.data.code, r.data.error));
  }

  /** onReply: 답을 받은 그 자리에서 부른다. 한 덩어리로 같이 온 뒤 프레임(출력·소식)보다 먼저 처리해야 할 때 */
  call<O extends KeeperOp>(op: O, args: KeeperArgs<O>, timeoutMs = CALL_MS, onReply?: (r: KeeperResults[O]) => void): Promise<KeeperResults[O]> {
    if (this.dead) return Promise.reject(new KeeperError("down", tr("relay.keeperDown")));
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        reject(new KeeperError("timeout", tr("relay.keeperNoReply", { op })));
      }, timeoutMs);
      const settle = (r: KeeperResults[O]) => {
        onReply?.(r);
        resolve(r);
      };
      this.waiting.set(id, { resolve: settle as (v: never) => void, reject, timer });
      this.sock.write(encodeJson({ id, op, ...args }));
    });
  }

  input(session: string, data: Uint8Array | string): void {
    if (!this.dead) this.sock.write(encodeInputFrame(session, data));
  }

  /** 읽기를 멈춘다 — 지킴이가 밀린 것을 버리고 나중에 스냅숏을 다시 준다 */
  pause(paused: boolean): void {
    if (paused) this.sock.pause();
    else this.sock.resume();
  }

  close(why = "closed"): void {
    if (this.dead) return;
    this.dead = true;
    this.sock.destroy();
    for (const w of this.waiting.values()) {
      clearTimeout(w.timer);
      w.reject(new KeeperError("down", tr("relay.keeperDown")));
    }
    this.waiting.clear();
    this.h.closed(why);
  }
}

export interface KeeperListener {
  /** 붙었거나 목록을 새로 읽음 */
  synced?(): void;
  event?(e: KeeperEvent): void;
  disconnected?(why: string): void;
}

interface Gen {
  file: string;
  conn: KeeperConn | null;
  up: boolean;
  pid: number | null;
  retired: boolean;
  /** 끊긴 때(ms) */
  lostAt: number | null;
}

export interface ViewHandlers {
  snapshot(cols: number, rows: number, data: string): void;
  output(data: Uint8Array): void;
  /** 칸 크기가 바뀜 */
  size(cols: number, rows: number): void;
  /** closed: 사용자가 닫았다 */
  exited(code: number | null, signal: string | null, closed?: true): void;
  /** gone: 없는 칸 · lost: 지킴이와 끊김 */
  closed(why: "gone" | "lost"): void;
}

export interface KeeperView {
  input(data: string): void;
  resize(cols: number, rows: number): void;
  pause(paused: boolean): void;
  close(): void;
}

const pidAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
};

export class KeeperClient {
  private readonly runDir: string;
  private readonly name: string;
  private readonly log: (m: string) => void;
  private readonly now: () => number;
  private readonly gens = new Map<string, Gen>();
  private readonly known = new Map<string, { s: KeeperSession; gen: Gen }>();
  private readonly listeners = new Set<KeeperListener>();
  private timer: NodeJS.Timeout | undefined;
  private stopped = false;

  constructor(o: { dir: string; client: string; log?: (m: string) => void; now?: () => number }) {
    this.runDir = path.join(o.dir, "run");
    this.name = o.client;
    this.log = o.log ?? (() => {});
    this.now = o.now ?? Date.now;
  }

  listen(l: KeeperListener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  start(): void {
    this.stopped = false;
    this.scan();
    this.timer = setInterval(() => this.scan(), SCAN_MS);
  }

  stop(): void {
    this.stopped = true;
    clearInterval(this.timer);
    for (const g of this.gens.values()) g.conn?.close("stop");
  }

  /** 새 세션을 받을 지킴이가 붙어 있나 */
  get available(): boolean {
    return [...this.gens.values()].some((g) => g.up && !g.retired);
  }

  /** 이 relay 가 도는 동안 지킴이를 본 적이 있나 */
  get seen(): boolean {
    return [...this.gens.values()].some((g) => g.pid !== null);
  }

  sessions(): KeeperSession[] {
    return [...this.known.values()].map((k) => k.s).sort((a, b) => a.startedAt - b.startedAt);
  }

  get(ref: string): KeeperSession | undefined {
    const id = keeperIdOf(ref);
    return id ? this.known.get(id)?.s : undefined;
  }

  /** 지금 이 세션의 지킴이와 붙어 있나(아니면 값은 마지막으로 안 것) */
  isLive(ref: string): boolean {
    const id = keeperIdOf(ref);
    return id ? (this.known.get(id)?.gen.up ?? false) : false;
  }

  async call<O extends Exclude<KeeperOp, "hello" | "list" | "create" | "shutdown">>(op: O, args: KeeperArgs<O> & { session: string }, timeoutMs?: number): Promise<KeeperResults[O]> {
    const id = keeperIdOf(args.session);
    const k = id ? this.known.get(id) : undefined;
    if (!k) throw new KeeperError("not_found", tr("relay.keeperGone"));
    if (!k.gen.conn || !k.gen.up) throw new KeeperError("down", tr("relay.keeperDown"));
    const r = await k.gen.conn.call(op, args, timeoutMs);
    if (op === "set") this.put((r as KeeperResults["set"]).session, k.gen);
    return r;
  }

  async create(args: KeeperArgs<"create">): Promise<KeeperResults["create"]> {
    // 늦게 붙은 세대가 새 판일 때가 많다 — 뒤에서부터. 옛 판이면 retired 로 거절하니 다음 것
    for (const g of [...this.gens.values()].reverse()) {
      if (!g.up || g.retired || !g.conn) continue;
      try {
        const r = await g.conn.call("create", args, 20_000);
        this.put(r.session, g);
        return r;
      } catch (e) {
        if (!(e instanceof KeeperError) || e.code !== "retired") throw e;
        g.retired = true;
      }
    }
    throw new KeeperError("down", tr("relay.keeperDown"));
  }

  /** 화면 하나를 붙인다. 실패도 handlers.closed 로 온다 */
  openView(ref: string, o: { cols: number; rows: number; view: boolean; scrollback?: number | undefined }, h: ViewHandlers): KeeperView {
    const id = keeperIdOf(ref);
    const k = id ? this.known.get(id) : undefined;
    let over = false;
    let conn: KeeperConn | undefined;
    let size = "";
    const end = (why: "gone" | "lost") => {
      if (over) return;
      over = true;
      conn?.close();
      h.closed(why);
    };
    if (!id || !k) {
      queueMicrotask(() => end("gone"));
      return { input: () => {}, resize: () => {}, pause: () => {}, close: () => void (over = true) };
    }
    const setSize = (cols: number, rows: number) => {
      if (size === `${cols}x${rows}`) return;
      size = `${cols}x${rows}`;
      h.size(cols, rows);
    };
    conn = new KeeperConn(k.gen.file, {
      event: (e) => {
        if (over) return;
        if (e.ev === "snapshot" && e.session === id) {
          setSize(e.cols, e.rows);
          h.snapshot(e.cols, e.rows, e.snapshot);
        } else if (e.ev === "changed" && e.session.id === id) setSize(e.session.cols, e.session.rows);
        else if (e.ev === "exited" && e.session === id) h.exited(e.code, e.signal, e.closed);
        else if (e.ev === "removed" && e.session === id) end("gone");
      },
      output: (s, _seq, data) => {
        if (!over && s === id) h.output(data);
      },
      closed: () => end("lost"),
    });
    const c = conn;
    void (async () => {
      try {
        await c.call("hello", { proto: KEEPER_PROTO, client: `${this.name}/view` });
        await c.call("attach", { session: id, cols: o.cols, rows: o.rows, view: o.view, ...(o.scrollback !== undefined ? { scrollback: o.scrollback } : {}) }, CALL_MS, (r) => {
          if (over) return;
          setSize(r.session.cols, r.session.rows);
          h.snapshot(r.session.cols, r.session.rows, r.snapshot);
          if (r.session.exited) h.exited(r.session.exited.code, r.session.exited.signal, r.session.exited.closed);
        });
      } catch (e) {
        end(e instanceof KeeperError && e.code === "not_found" ? "gone" : "lost");
      }
    })();
    return {
      input: (data) => {
        if (!over) c.input(id, data);
      },
      resize: (cols, rows) => {
        if (!over && !o.view) void c.call("resize", { session: id, cols, rows }).catch(() => {});
      },
      pause: (p) => c.pause(p),
      close: () => {
        over = true;
        c.close();
      },
    };
  }

  // ── 연결 ──

  private emit(f: (l: KeeperListener) => void): void {
    for (const l of this.listeners) {
      try {
        f(l);
      } catch (e) {
        this.log(`지킴이 소식 처리 실패: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }

  private put(s: KeeperSession, gen: Gen): void {
    this.known.set(s.id, { s, gen });
  }

  private scan(): void {
    if (this.stopped) return;
    let files: string[] = [];
    try {
      files = readdirSync(this.runDir).filter((f) => f.endsWith(".sock"));
    } catch {
      // 지킴이가 없다 — 정상
    }
    for (const f of files) {
      const g = this.gens.get(f);
      if (!g?.conn) this.connect(f);
    }
    for (const [name, g] of this.gens) {
      if (g.conn) continue;
      if (g.lostAt === null) {
        if (!files.includes(name)) this.gens.delete(name);
        continue;
      }
      const dead = g.pid === null || !pidAlive(g.pid);
      if (!dead || this.now() - g.lostAt < LOST_KEEP_MS) continue;
      for (const [id, k] of this.known) {
        if (k.gen !== g) continue;
        this.known.delete(id);
        this.emit((l) => l.event?.({ ev: "removed", session: id }));
      }
      if (!files.includes(name)) this.gens.delete(name);
    }
  }

  private connect(name: string): void {
    const file = path.join(this.runDir, name);
    const g: Gen = this.gens.get(name) ?? { file, conn: null, up: false, pid: null, retired: false, lostAt: null };
    const conn = new KeeperConn(file, {
      event: (e) => {
        if (g.up) this.onEvent(e, g);
      },
      closed: (why) => {
        const was = g.up;
        g.conn = null;
        g.up = false;
        if (was) {
          g.lostAt = this.now();
          this.log(`지킴이 연결 끊김 ${name}: ${why}`);
          this.emit((l) => l.disconnected?.(why));
        }
      },
    });
    g.conn = conn;
    if (!this.gens.has(name)) this.gens.set(name, g);
    void (async () => {
      try {
        const hi = await conn.call("hello", { proto: KEEPER_PROTO, client: this.name });
        g.pid = hi.pid;
        // 목록을 받은 그 자리에서 up 으로 — 목록보다 앞선 소식은 버리고, 뒤따른 소식은 하나도 놓치지 않는다
        const { sessions } = await conn.call("list", {}, CALL_MS, (r) => {
          this.adopt(name, g, r.sessions);
        });
        this.log(`지킴이 연결됨 ${name} v${hi.version} — 세션 ${sessions.length}개`);
        this.emit((l) => l.synced?.());
      } catch (e) {
        // 못 붙는 소켓(죽은 지킴이가 남긴 파일)은 조용히 다음 번에
        if (e instanceof KeeperError && e.code !== "down") this.log(`지킴이 ${name} 에 붙지 못함: ${e.message}`);
        conn.close();
      }
    })();
  }

  private adopt(name: string, g: Gen, sessions: KeeperSession[]): void {
    g.up = true;
    g.lostAt = null;
    g.retired = false;
    this.gens.delete(name);
    this.gens.set(name, g);
    const here = new Set<string>();
    for (const raw of sessions) {
      const s = KeeperSession.safeParse(raw);
      if (!s.success) continue;
      here.add(s.data.id);
      this.put(s.data, g);
    }
    for (const [id, k] of this.known) {
      if (k.gen !== g || here.has(id)) continue;
      this.known.delete(id);
      this.emit((l) => l.event?.({ ev: "removed", session: id }));
    }
  }

  private onEvent(e: KeeperEvent, g: Gen): void {
    if (e.ev === "created" || e.ev === "changed") this.put(e.session, g);
    else if (e.ev !== "snapshot") {
      const k = this.known.get(e.session);
      if (!k || k.gen !== g) return; // 다른 세대가 이어받은 세션
      if (e.ev === "removed") this.known.delete(e.session);
      else if (e.ev === "exited") k.s = { ...k.s, busy: false, exited: { at: e.at, code: e.code, signal: e.signal, ...(e.closed ? { closed: e.closed } : {}) } };
      else if (e.ev === "activity") k.s = { ...k.s, busy: e.busy, lastOutputAt: e.at };
    }
    this.emit((l) => l.event?.(e));
  }
}
