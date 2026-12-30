// 지킴이 클라이언트(relay·CLI 가 쓴다): 모든 세대의 소켓에 붙어 하나처럼 보여 주고, 끊기면 다시 붙는다.
//
// - 세션 목록은 세대마다의 목록을 합친 것이다. 지킴이와 끊긴 동안은 마지막으로 안 값을 그대로 둔다(up(id) 가 false) — 끊긴 것은 끝난 것이 아니다.
//   다시 붙었는데 없으면 removed, 새로 있으면 created 를 낸다.
// - 붙은 화면(attach)은 지킴이가 다시 뜨거나 연결이 끊겨도 저절로 다시 붙어 스냅숏부터 이어진다.
//   seq 가 이어지지 않으면(있어서는 안 되는 일) 스스로 다시 붙어 맞춘다.
import { EventEmitter } from "node:events";
import { mkdirSync, watch, type FSWatcher } from "node:fs";
import net from "node:net";
import {
  encodeInputFrame,
  encodeJson,
  FrameDecoder,
  KEEPER_PROTO,
  KeeperEvent,
  keeperIdOf,
  type KeeperArgs,
  type KeeperAttached,
  type KeeperErrorCode,
  type KeeperHello,
  type KeeperOp,
  type KeeperReply,
  type KeeperResults,
  type KeeperScreen,
  type KeeperSession,
} from "@otto/shared/keeper";
import { ensureKeeper, type Ensured } from "./ensure.ts";
import { currentGen, generations, inode, keeperDir, runDir, sockPath } from "./paths.ts";
import { mono } from "./time.ts";

export class KeeperError extends Error {
  /** 지킴이의 오류 이름, 또는 offline(붙은 지킴이 없음)·timeout */
  readonly code: KeeperErrorCode | "offline" | "timeout" | (string & {});
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

const REQUEST_MS = 20_000;
/** 연결이 안 되는 소켓을 다시 두드리는 사이 */
const RETRY_MIN_MS = 100;
const RETRY_MAX_MS = 5000;

type Answer = (r: KeeperReply | null) => void;

/** 세대 하나와의 연결 */
class Link {
  readonly gen: string;
  hello: KeeperHello | null = null;
  private sock: net.Socket | null = null;
  private decoder = new FrameDecoder();
  private readonly pending = new Map<number, Answer>();
  private nextId = 1;
  private retry = RETRY_MIN_MS;
  private timer: NodeJS.Timeout | null = null;
  private readonly c: KeeperClient;
  constructor(c: KeeperClient, gen: string) {
    this.c = c;
    this.gen = gen;
  }

  get up(): boolean {
    return this.hello !== null;
  }

  /** 붙는 중 */
  get trying(): boolean {
    return this.sock !== null && this.hello === null;
  }

  connect(): void {
    if (this.sock || this.c.closed) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const s = net.connect(sockPath(this.c.dir, this.gen));
    this.sock = s;
    this.decoder = new FrameDecoder();
    s.on("error", () => {});
    s.on("connect", () => {
      this.send("hello", { proto: KEEPER_PROTO, client: this.c.name }, (h) => {
        if (!h?.ok) return void s.destroy();
        this.send("list", {}, (l) => {
          if (!l?.ok) return void s.destroy();
          this.hello = h as unknown as KeeperHello;
          this.retry = RETRY_MIN_MS;
          this.c._linkUp(this, (l as unknown as KeeperResults["list"]).sessions);
        });
      });
    });
    s.on("data", (d) => {
      try {
        for (const f of this.decoder.push(d as Buffer)) {
          if (f.kind === "output") this.c._output(this, f.session, f.seq, f.data);
          else if (f.kind === "json") this.onJson(f.value);
        }
      } catch (e) {
        this.c.emit("problem", e);
        s.destroy();
      }
    });
    s.on("close", () => {
      if (this.sock !== s) return;
      this.sock = null;
      const was = this.hello !== null;
      this.hello = null;
      const p = [...this.pending.values()];
      this.pending.clear();
      for (const f of p) f(null);
      if (was) this.c._linkDown(this);
      if (this.c.closed) return;
      if (!generations(this.c.dir).includes(this.gen)) return this.c._linkGone(this);
      this.timer = setTimeout(() => this.connect(), this.retry);
      this.retry = Math.min(RETRY_MAX_MS, this.retry * 2);
    });
  }

  private onJson(v: unknown): void {
    const id = (v as { id?: unknown } | null)?.id;
    if (typeof id === "number") {
      const f = this.pending.get(id);
      this.pending.delete(id);
      f?.(v as KeeperReply);
      return;
    }
    const e = KeeperEvent.safeParse(v);
    // 모르는 소식은 새 판의 것이다 — 넘긴다
    if (e.success) this.c._event(this, e.data);
  }

  send(op: KeeperOp, args: object, answer: Answer): void {
    if (!this.sock) return answer(null);
    const id = this.nextId++;
    this.pending.set(id, answer);
    this.sock.write(encodeJson({ ...args, id, op }));
  }

  call<O extends KeeperOp>(op: O, args: KeeperArgs<O>): Promise<KeeperResults[O]> {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new KeeperError("timeout", `${op} timed out`)), REQUEST_MS);
      this.send(op, args, (r) => {
        clearTimeout(t);
        if (!r) reject(new KeeperError("offline", "the keeper is not connected"));
        else if (r.ok) {
          const { id: _id, ok: _ok, ...rest } = r;
          resolve(rest as unknown as KeeperResults[O]);
        }
        else reject(new KeeperError(r.code, r.error));
      });
    });
  }

  input(id: string, data: Uint8Array | string): boolean {
    return this.sock?.write(encodeInputFrame(id, data)) !== undefined;
  }

  close(): void {
    if (this.timer) clearTimeout(this.timer);
    this.sock?.destroy();
  }
}

export interface AttachHandlers {
  /** 화면을 되돌리고(reset) 이것부터 그린다. 처음 붙을 때, 다시 붙을 때, 밀려서 따라잡을 때 */
  snapshot(s: { snapshot: string; seq: number; session: KeeperSession }): void;
  output(data: Uint8Array, seq: number): void;
  /** 지킴이와 끊겼다. 다시 붙으면 snapshot 이 온다 */
  lost?(): void;
  /** 세션이 끝났거나 없어졌다. 더 오지 않는다 */
  end?(why: "exited" | "removed"): void;
}

export class Attachment {
  readonly id: string;
  /** 지금 어디까지 받았나 */
  seq = 0;
  /** @internal */ ready = false;
  /** @internal */ o: Omit<KeeperArgs<"attach">, "session">;
  /** @internal */ readonly h: AttachHandlers;
  private readonly c: KeeperClient;
  /** @internal */
  constructor(c: KeeperClient, id: string, o: Omit<KeeperArgs<"attach">, "session">, h: AttachHandlers) {
    this.c = c;
    this.id = id;
    this.o = o;
    this.h = h;
  }
  /** 키 입력. 끊겨 있으면 버리고 false(나중에 한꺼번에 들어가면 위험하다) */
  write(data: Uint8Array | string): boolean {
    return this.c.input(this.id, data);
  }
  resize(cols: number, rows: number): void {
    this.o = { ...this.o, cols, rows };
    if (this.ready) this.c.resize(this.id, cols, rows).catch(() => {});
  }
  /** 스냅숏부터 다시 받는다 */
  refresh(): void {
    this.c._attach(this);
  }
  detach(): void {
    this.c._detach(this);
  }
}

export interface KeeperClientOptions {
  dir?: string;
  /** hello 에 싣는 이름 */
  name?: string;
}

export interface KeeperClientEvents {
  /** 세대에 붙음·끊김 */
  up: [KeeperHello];
  down: [{ gen: string }];
  created: [KeeperSession];
  changed: [KeeperSession];
  exited: [KeeperSession];
  removed: [KeeperSession];
  activity: [{ session: string; at: number; busy: boolean }];
  screen: [{ session: string; rev: number }];
  bell: [{ session: string }];
  notify: [{ session: string; text: string }];
  problem: [unknown];
}

export class KeeperClient extends EventEmitter<KeeperClientEvents> {
  readonly dir: string;
  readonly name: string;
  closed = false;
  private readonly links = new Map<string, Link>();
  private readonly known = new Map<string, { session: KeeperSession; link: Link }>();
  private readonly attached = new Map<string, Attachment>();
  private watcher: FSWatcher | null = null;
  private watched = "";
  private timer: NodeJS.Timeout | null = null;

  constructor(o: KeeperClientOptions = {}) {
    super();
    this.setMaxListeners(100); // 화면마다 듣는다
    this.dir = o.dir ?? keeperDir();
    this.name = o.name ?? "client";
  }

  /** 붙기 시작한다. 지금 있는 지킴이들의 첫 답(또는 없음)까지 기다린다. 지킴이가 없어도 던지지 않는다 — 나중에 뜨면 붙는다 */
  async start(waitMs = 2000): Promise<this> {
    mkdirSync(runDir(this.dir), { recursive: true, mode: 0o700 });
    this.watch();
    // 폴더가 통째로 지워졌다 다시 생기면 옛 폴더를 보고 있게 된다
    this.timer = setInterval(() => {
      if (inode(runDir(this.dir)) !== this.watched) this.watch();
      this.scan();
    }, 5000);
    this.timer.unref();
    this.scan();
    const until = mono() + waitMs;
    // 죽은 소켓은 곧바로 거절되므로 여기서 오래 걸리지 않는다
    while (mono() < until && [...this.links.values()].some((l) => l.trying)) await new Promise((r) => setTimeout(r, 5));
    return this;
  }

  /** 지금 판의 지킴이가 없으면 띄우고, 붙을 때까지 기다린다 */
  async ensure(o: { retry?: boolean } = {}): Promise<Ensured> {
    const r = await ensureKeeper({ dir: this.dir, ...o });
    if (r.state === "running" || r.state === "started") {
      this.scan();
      const until = mono() + 5000;
      while (mono() < until && !this.links.get(r.hello.gen)?.up) await new Promise((x) => setTimeout(x, 5));
    }
    return r;
  }

  private watch(): void {
    this.watcher?.close();
    this.watcher = null;
    this.watched = inode(runDir(this.dir));
    if (!this.watched) return;
    this.watcher = watch(runDir(this.dir), () => this.scan());
    this.watcher.on("error", (e) => this.emit("problem", e));
  }

  private scan(): void {
    if (this.closed) return;
    for (const g of generations(this.dir)) {
      let l = this.links.get(g);
      if (!l) this.links.set(g, (l = new Link(this, g)));
      if (!l.up) l.connect();
    }
  }

  close(): void {
    this.closed = true;
    if (this.timer) clearInterval(this.timer);
    this.watcher?.close();
    for (const l of this.links.values()) l.close();
  }

  // ── 보기 ──

  /** 붙어 있는 지킴이가 하나라도 있나 */
  get online(): boolean {
    return [...this.links.values()].some((l) => l.up);
  }
  /** 붙은 지킴이들 */
  get keepers(): KeeperHello[] {
    return [...this.links.values()].flatMap((l) => (l.hello ? [l.hello] : []));
  }
  /** 모든 세대의 세션(끝난 것도 24시간). 끊긴 지킴이의 것은 마지막으로 안 값 */
  list(): KeeperSession[] {
    return [...this.known.values()].map((k) => k.session).sort((a, b) => a.startedAt - b.startedAt);
  }
  get(ref: string): KeeperSession | null {
    return this.known.get(keeperIdOf(ref) ?? "")?.session ?? null;
  }
  /** 그 세션의 지킴이와 지금 이어져 있나 */
  up(ref: string): boolean {
    return this.known.get(keeperIdOf(ref) ?? "")?.link.up ?? false;
  }

  // ── 하기 ──

  private linkOf(ref: string): Link {
    const k = this.known.get(keeperIdOf(ref) ?? "");
    if (!k) throw new KeeperError(this.online ? "not_found" : "offline", "no such session");
    return k.link;
  }
  private async ask<O extends KeeperOp>(op: O, args: KeeperArgs<O> & { session: string }): Promise<KeeperResults[O]> {
    return this.linkOf(args.session).call(op, args);
  }

  async create(o: KeeperArgs<"create">): Promise<KeeperResults["create"]> {
    if (o.key !== undefined) for (const k of this.known.values()) if (k.session.key === o.key && !k.session.exited && k.link.up) return { session: k.session, existing: true };
    for (let i = 0; ; i++) {
      const link = this.links.get(currentGen(this.dir) ?? "");
      if (!link?.up) {
        // 막 뜬 지킴이에 붙는 중일 수 있다
        this.scan();
        // 또는 그 지킴이가 막 죽어 다른 세대가 이어받는 중일 수 있다
        if (i >= 20 || !(this.online || [...this.links.values()].some((l) => l.trying))) throw new KeeperError("offline", "no keeper is running");
        await new Promise((r) => setTimeout(r, 100));
        continue;
      }
      try {
        const r = await link.call("create", o);
        // 옛 세대의 것을 돌려받았으면 그 연결이 이미 안다
        if (!this.known.has(r.session.id)) this.known.set(r.session.id, { session: r.session, link });
        return r;
      } catch (e) {
        // 막 새 세대가 떴다 → 그쪽으로 다시
        if (!(e instanceof KeeperError && e.code === "retired") || i >= 20) throw e;
        this.scan();
        await new Promise((r) => setTimeout(r, 100));
      }
    }
  }
  text(session: string, text: string, o: { enter?: boolean; paste?: boolean | "required" } = {}): Promise<{ wrapped: boolean }> {
    return this.ask("text", { session, text, ...o });
  }
  async keys(session: string, keys: string[]): Promise<void> {
    await this.ask("keys", { session, keys });
  }
  screen(session: string, o: { format?: "text" | "ansi"; lines?: number } = {}): Promise<KeeperScreen> {
    return this.ask("screen", { session, format: o.format ?? "text", ...(o.lines === undefined ? {} : { lines: o.lines }) });
  }
  procs(session: string): Promise<KeeperResults["procs"]> {
    return this.ask("procs", { session });
  }
  /** 닫기(딸린 프로세스까지). signal 을 주면 그 신호만 보낸다 */
  async kill(session: string, signal?: KeeperArgs<"kill">["signal"]): Promise<void> {
    await this.ask("kill", { session, ...(signal ? { signal } : {}) });
  }
  async remove(session: string): Promise<void> {
    await this.ask("remove", { session });
  }
  async set(session: string, v: Omit<KeeperArgs<"set">, "session">): Promise<KeeperSession> {
    return (await this.ask("set", { session, ...v })).session;
  }
  async resize(session: string, cols: number, rows: number): Promise<void> {
    await this.ask("resize", { session, cols, rows });
  }
  input(session: string, data: Uint8Array | string): boolean {
    const k = this.known.get(keeperIdOf(session) ?? "");
    return k?.link.up ? k.link.input(k.session.id, data) : false;
  }

  /** 붙기. 한 클라이언트에서 한 세션에 하나만(다시 부르면 앞의 것은 떨어진다) */
  attach(ref: string, o: Omit<KeeperArgs<"attach">, "session">, h: AttachHandlers): Attachment {
    const k = this.known.get(keeperIdOf(ref) ?? "");
    if (!k) throw new KeeperError("not_found", "no such session");
    const a = new Attachment(this, k.session.id, o, h);
    this.attached.set(a.id, a);
    this._attach(a);
    return a;
  }

  /** @internal */
  _attach(a: Attachment): void {
    if (this.attached.get(a.id) !== a) return;
    a.ready = false;
    const link = this.known.get(a.id)?.link;
    if (!link?.up) return;
    link.send("attach", { session: a.id, ...a.o }, (r) => {
      if (this.attached.get(a.id) !== a || !r) return;
      if (!r.ok) {
        if (r.code === "not_found") this.end(a, "removed");
        return;
      }
      const v = r as unknown as KeeperAttached;
      a.ready = true;
      a.seq = v.seq;
      a.h.snapshot({ snapshot: v.snapshot, seq: v.seq, session: v.session });
      if (v.session.exited) this.end(a, "exited");
      else if (!a.o.view && (v.session.cols < a.o.cols || v.session.rows !== a.o.rows)) a.resize(a.o.cols, a.o.rows); // 붙는 사이에 크기가 바뀌었다
    });
  }
  /** @internal */
  _detach(a: Attachment): void {
    if (this.attached.get(a.id) !== a) return;
    this.attached.delete(a.id);
    this.ask("detach", { session: a.id }).catch(() => {});
  }
  private end(a: Attachment, why: "exited" | "removed"): void {
    if (this.attached.get(a.id) !== a) return;
    this.attached.delete(a.id);
    a.h.end?.(why);
  }

  // ── 연결이 부르는 것 ──

  /** @internal */
  _linkUp(link: Link, sessions: readonly KeeperSession[]): void {
    this.emit("up", link.hello!);
    const now = new Set(sessions.map((s) => s.id));
    for (const [id, k] of [...this.known]) if (k.link === link && !now.has(id)) this.drop(id);
    for (const s of sessions) this.put(link, s);
    for (const a of [...this.attached.values()]) if (this.known.get(a.id)?.link === link) this._attach(a);
  }
  /** @internal */
  _linkDown(link: Link): void {
    this.emit("down", { gen: link.gen });
    for (const a of this.attached.values()) {
      if (this.known.get(a.id)?.link !== link || !a.ready) continue;
      a.ready = false;
      a.h.lost?.();
    }
  }
  /** @internal 소켓 파일까지 없어졌다: 그 지킴이는 제대로 끝났다. 남긴 세션은 지금 세대가 곧 넘겨받아 created 로 알린다 */
  _linkGone(link: Link): void {
    this.links.delete(link.gen);
    setTimeout(() => {
      for (const [id, k] of [...this.known]) if (k.link === link) this.drop(id);
    }, 1500).unref();
  }

  private put(link: Link, s: KeeperSession): void {
    const old = this.known.get(s.id);
    this.known.set(s.id, { session: s, link });
    if (!old) this.emit("created", s);
    else if (s.exited && !old.session.exited) this.emit("exited", s);
    else this.emit("changed", s);
    if (old && old.link !== link) {
      const a = this.attached.get(s.id);
      if (a) this._attach(a);
    }
  }
  private drop(id: string): void {
    const k = this.known.get(id);
    if (!k) return;
    this.known.delete(id);
    const a = this.attached.get(id);
    if (a) this.end(a, "removed");
    this.emit("removed", k.session);
  }

  /** @internal */
  _event(link: Link, e: KeeperEvent): void {
    if (e.ev === "created" || e.ev === "changed") {
      this.put(link, e.session);
      // 되살리지 못해 붙기를 거절당했던 세션이 이제 열렸다
      const a = this.attached.get(e.session.id);
      if (e.ev === "created" && a && !a.ready) this._attach(a);
      return;
    }
    const k = this.known.get(e.session);
    if (!k || k.link !== link) return;
    const a = this.attached.get(e.session);
    switch (e.ev) {
      case "exited":
        k.session = { ...k.session, busy: false, exited: { at: e.at, code: e.code, signal: e.signal, ...(e.closed ? { closed: true as const } : {}) } };
        if (a?.ready) this.end(a, "exited");
        this.emit("exited", k.session);
        break;
      case "removed":
        this.drop(e.session);
        break;
      case "activity":
        k.session = { ...k.session, busy: e.busy, ...(e.busy ? { lastOutputAt: e.at } : {}) };
        this.emit("activity", { session: e.session, at: e.at, busy: e.busy });
        break;
      case "screen":
        this.emit("screen", { session: e.session, rev: e.rev });
        break;
      case "bell":
        this.emit("bell", { session: e.session });
        break;
      case "notify":
        this.emit("notify", { session: e.session, text: e.text });
        break;
      case "snapshot":
        if (!a?.ready) break;
        a.seq = e.seq;
        a.h.snapshot({ snapshot: e.snapshot, seq: e.seq, session: { ...k.session, cols: e.cols, rows: e.rows } });
        break;
    }
  }
  /** @internal */
  _output(link: Link, id: string, seq: number, data: Uint8Array): void {
    const a = this.attached.get(id);
    if (!a?.ready || this.known.get(id)?.link !== link) return;
    if (seq !== a.seq) {
      this.emit("problem", new Error(`output gap in ${id}: expected ${a.seq}, got ${seq}`));
      this._attach(a);
      return;
    }
    a.seq += data.length;
    a.h.output(data, seq);
  }
}
