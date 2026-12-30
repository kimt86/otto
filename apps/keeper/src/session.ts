// 세션 하나: pty · 화면 기억 · 붙은 화면들.
//
// 출력이 지나는 길: pty → 거름(stream-filter) → 모으기(쉬다가 온 첫 출력은 바로, 쏟아지면 8ms 씩) → 화면들에 보내고 → 화면 기억에 쓴다.
// 스냅숏은 모으던 것을 다 흘려보낸 뒤에 뜬다. 보내기와 쓰기가 한 차례 안에서 끝나므로 스냅숏의 seq 와 이어지는 프레임 사이에 틈도 겹침도 없다.
import os from "node:os";
import { encodeJson, KEEPER_COLORS, KEEPER_MAX_FRAME, type KeeperColors, type KeeperEvent, type KeeperExit, type KeeperSession } from "@otto/shared/keeper";
import { keysToBytes } from "./keys.ts";
import { Pty } from "./pty.ts";
import { Screen } from "./screen.ts";
import { oscBody, StreamFilter } from "./stream-filter.ts";
import { mono, within } from "./time.ts";
import { KEEPER_VERSION } from "./version.ts";

const FLUSH_MS = 8;
const QUIET_MS = 1500;
const SCREEN_MS = 100;
/** 결합 글자가 뒤따를지 모르는 자리에서 붙으려 할 때 이만큼만 기다린다 */
const SETTLE_MS = 20;
/** 셸에 한 줄 치기: 출력이 이만큼 조용하면 준비된 것으로 본다. 아무것도 안 나오는 셸도 있으니 늦어도 TYPE_MAX_MS 에는 친다 */
const TYPE_QUIET_MS = 250;
const TYPE_MAX_MS = 5000;
/** 친 명령이 가장 바쁘게 뜨는 동안 */
const TYPED_REST_MS = 1000;
/** 글과 Enter 를 나누는 사이. 한 번에 읽히면 CLI 가 Enter 를 글의 줄바꿈으로 본다 */
const ENTER_GAP_MS = 60;
const FRAME_DATA = 1024 * 1024;

/** 붙은 화면 하나(연결이 만든다) */
export interface Viewer {
  view: boolean;
  cols: number;
  rows: number;
  /** 마지막으로 키를 치거나 크기를 바꾼 때(순서 번호) */
  used: number;
  scrollback?: number | undefined;
  output(seq: number, data: Buffer): void;
}

export interface SessionHooks {
  event(e: KeeperEvent): void;
  /** 끝났다. screen: 마지막 화면(ANSI) — 세션은 들고 있지 않는다 */
  exited(s: Session, screen: string): void;
  /** 기록에 남길 것이 바뀌었다 */
  dirty(s: Session): void;
  problem(s: Session, what: string, e: unknown): void;
}

export interface SpawnSpec {
  file: string;
  args: string[];
  cwd: string;
  env: Record<string, string>;
  /** 셸이 준비되면 한 번 칠 줄 */
  type: string | null;
}

const hex = (c: string): string => `rgb:${[1, 3, 5].map((i) => c.slice(i, i + 2).repeat(2)).join("/")}`;

let useCount = 0;

export class Session {
  readonly info: KeeperSession;
  colors: KeeperColors = KEEPER_COLORS;
  /** 닫는 중이다(꺼지는 중의 죽음과 가린다) */
  closing = false;
  /** kill 요청으로 닫는다 */
  killed = false;
  readonly envNames: string[];
  /** 셸이 조용해지고(칠 줄이 있으면 치고) 조금 뒤. 여럿을 되살릴 때 몰리지 않게 기다린다 */
  readonly started: Promise<void>;
  private readonly pty: Pty;
  private screen: Screen | null;
  private readonly filter = new StreamFilter();
  private readonly viewers = new Set<Viewer>();
  private readonly hooks: SessionHooks;
  private seq = 0;
  private rev = 0;
  // 모으는 중인 출력
  private pend: Buffer[] = [];
  private pendLen = 0;
  private pendClean = -1;
  private pendQueries: { at: number; bytes: Buffer }[] = [];
  private flushTimer: (() => void) | null = null;
  private lastFlush = 0;
  /** 마지막으로 내보낸 바이트가 제어 문자의 끝이다 */
  private atClean = true;
  private waiting: (() => void)[] = [];
  private quietTimer: NodeJS.Timeout | null = null;
  private screenTimer: NodeJS.Timeout | null = null;
  private lastScreen = 0;
  private lastData = 0;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(info: Omit<KeeperSession, "pid" | "title" | "busy" | "lastOutputAt" | "exited" | "pane"> & { pane: string }, spec: SpawnSpec, hooks: SessionHooks) {
    this.hooks = hooks;
    this.envNames = Object.keys(spec.env).sort();
    this.screen = new Screen(info.cols, info.rows, {
      title: (t) => {
        if (t === this.info.title) return;
        this.info.title = t;
        this.changed(false);
      },
      bell: () => hooks.event({ ev: "bell", session: info.id }),
      notify: (text) => hooks.event({ ev: "notify", session: info.id, text }),
      reply: (d) => void this.pty.write(Buffer.from(d)),
    });
    try {
      this.pty = new Pty(spec.file, spec.args, { cwd: spec.cwd, env: spec.env, cols: info.cols, rows: info.rows });
    } catch (e) {
      this.screen.dispose();
      throw e;
    }
    this.info = { ...info, pid: this.pty.pid, title: "", busy: false, lastOutputAt: null, exited: null };
    this.pty.onData((d) => this.guard("output", () => this.onData(d)));
    this.pty.onExit((e) => this.guard("exit", () => this.onExit(e)));
    this.started = this.typeWhenQuiet(spec.type);
  }

  get id(): string {
    return this.info.id;
  }
  get live(): boolean {
    return this.info.exited === null;
  }

  private guard(what: string, f: () => void): void {
    try {
      f();
    } catch (e) {
      this.hooks.problem(this, what, e);
    }
  }

  // ── 출력 ──

  private onData(d: Buffer): void {
    const now = mono();
    const at = Date.now();
    this.lastData = now;
    this.info.lastOutputAt = at;
    if (!this.info.busy) {
      this.info.busy = true;
      this.hooks.event({ ev: "activity", session: this.id, at, busy: true });
    }
    this.quietTimer ??= setTimeout(() => this.checkQuiet(), QUIET_MS);
    const { out, queries, clean } = this.filter.push(d);
    if (clean >= 0) this.pendClean = this.pendLen + clean;
    for (const q of queries) this.pendQueries.push({ at: this.pendLen + q.at, bytes: q.bytes });
    if (out.length) {
      this.pend.push(out);
      this.pendLen += out.length;
    }
    if (this.pendLen >= FRAME_DATA) this.flush();
    else if (!this.flushTimer && (this.pendLen || this.pendQueries.length)) {
      const wait = within(this.lastFlush + FLUSH_MS - now, FLUSH_MS);
      if (wait > 0) {
        const t = setTimeout(() => this.guard("flush", () => this.flush()), wait);
        this.flushTimer = () => clearTimeout(t);
      } else {
        const t = setImmediate(() => this.guard("flush", () => this.flush()));
        this.flushTimer = () => clearImmediate(t);
      }
    }
  }

  private checkQuiet(): void {
    this.quietTimer = null;
    const left = within(this.lastData + QUIET_MS - mono(), QUIET_MS);
    if (left > 0) this.quietTimer = setTimeout(() => this.checkQuiet(), left);
    else this.setQuiet();
  }
  private setQuiet(): void {
    if (!this.info.busy) return;
    this.info.busy = false;
    this.hooks.event({ ev: "activity", session: this.id, at: Date.now(), busy: false });
  }

  private flush(): void {
    this.flushTimer?.();
    this.flushTimer = null;
    if (!this.pendLen && !this.pendQueries.length) return;
    this.lastFlush = mono();
    const data = this.pend.length === 1 ? this.pend[0]! : Buffer.concat(this.pend, this.pendLen);
    const queries = this.pendQueries;
    const clean = this.pendClean;
    this.pend = [];
    this.pendLen = 0;
    this.pendClean = -1;
    this.pendQueries = [];
    if (this.waiting.length && clean >= 0) {
      this.publish(data.subarray(0, clean), queries.filter((q) => q.at <= clean));
      this.atClean = true;
      this.serve();
      this.publish(
        data.subarray(clean),
        queries.filter((q) => q.at > clean).map((q) => ({ ...q, at: q.at - clean })),
      );
    } else this.publish(data, queries);
    if (data.length) this.atClean = clean === data.length;
    this.touchScreen();
  }

  private publish(data: Buffer, queries: { at: number; bytes: Buffer }[]): void {
    if (data.length) {
      for (const v of this.viewers) v.output(this.seq, data);
      this.seq += data.length;
    }
    const s = this.screen;
    if (!s) return;
    let from = 0;
    const put = (b: Buffer): void => {
      const e = s.write(b);
      if (e) this.hooks.problem(this, "screen", e);
    };
    for (const q of queries) {
      put(data.subarray(from, q.at));
      from = q.at;
      if (!this.answer(q.bytes)) put(q.bytes);
    }
    put(data.subarray(from));
  }

  /** xterm headless 가 답하지 않는 물음(색·판)에 답한다. 나머지는 headless 가 onData 로 답한다 */
  private answer(q: Buffer): boolean {
    const kind = q[0] === 0xc2 ? q[1]! - 0x40 : q[1];
    if (q[0] === 0x05) return true;
    if (kind === 0x5b && q[q.length - 1] === 0x71) {
      this.pty.write(Buffer.from(`\x1bP>|OTTO(${KEEPER_VERSION})\x1b\\`));
      return true;
    }
    if (kind !== 0x5d) return false;
    const m = /^(\d+);(.*)$/s.exec(oscBody(q));
    const at = Number(m?.[1]);
    if (at < 10 || at > 19) return true;
    m![2]!.split(";").forEach((v, i) => {
      const c = { 10: this.colors.fg, 11: this.colors.bg, 12: this.colors.fg }[at + i];
      if (v === "?" && c) this.pty.write(Buffer.from(`\x1b]${at + i};${hex(c)}${q[q.length - 1] === 7 ? "\x07" : "\x1b\\"}`));
    });
    return true;
  }

  private touchScreen(): void {
    this.rev++;
    if (this.screenTimer) return;
    const send = (): void => {
      this.screenTimer = null;
      this.lastScreen = mono();
      this.hooks.event({ ev: "screen", session: this.id, rev: this.rev });
    };
    const wait = within(this.lastScreen + SCREEN_MS - mono(), SCREEN_MS);
    if (wait <= 0) send();
    else this.screenTimer = setTimeout(send, wait);
  }

  private onExit(e: { exitCode: number; signal?: number }): void {
    // 끝났다는 것부터 적는다: 화면을 다루다 던져도 「끝난 프로그램이 산 것으로 남는」 일은 없게
    const signal = e.signal ? (Object.entries(os.constants.signals).find(([, n]) => n === e.signal)?.[0] ?? String(e.signal)) : null;
    const exit: KeeperExit = { at: Date.now(), code: signal ? null : e.exitCode, signal, ...(this.killed ? { closed: true as const } : {}) };
    let screen = "";
    this.guard("last output", () => this.flush());
    this.serve();
    this.info.exited = exit;
    if (this.quietTimer) clearTimeout(this.quietTimer);
    this.quietTimer = null;
    this.setQuiet();
    this.guard("last screen", () => (screen = this.fit(0).snapshot));
    // 끝난 세션의 화면은 파일로 가고 터미널은 놓아 준다(5,000줄이면 한 세션이 10MB 가까이 된다)
    this.guard("last screen", () => this.screen?.dispose());
    this.screen = null;
    this.guard("exit", () => this.hooks.exited(this, screen));
    this.hooks.event({ ev: "exited", session: this.id, ...exit });
  }

  // ── 스냅숏 ──

  /** 한 프레임(8MB)에 드는 스냅숏. 넘치면 지난 줄을 줄여 간다 */
  private fit(extra: number, scrollback?: number): { seq: number; snapshot: string } {
    const s = this.screen;
    if (!s) return { seq: this.seq, snapshot: "" };
    let lines = scrollback ?? s.term.buffer.normal.baseY;
    for (;;) {
      const snapshot = s.snapshot(lines);
      if (encodedSize(snapshot) + extra < KEEPER_MAX_FRAME - 128 * 1024) return { seq: this.seq, snapshot };
      if (lines === 0) return { seq: this.seq, snapshot: s.text().replace(/\n/g, "\r\n") };
      lines = Math.floor(lines / 2);
    }
  }

  private serve(): void {
    const w = this.waiting;
    this.waiting = [];
    for (const f of w) this.guard("attach", f);
  }

  /** 스냅숏을 떠도 되는 때에 부른다(대개 그 자리에서) */
  private settled(f: () => void): void {
    this.flush();
    if (!this.live || this.atClean || mono() - this.lastData >= SETTLE_MS) return f();
    this.waiting.push(f);
    setTimeout(() => {
      if (!this.waiting.includes(f)) return;
      this.guard("attach", () => this.flush());
      this.serve();
    }, SETTLE_MS);
  }

  /** 붙이기. ready 안에서 스냅숏을 보내면 그 뒤로 v.output 이 이어진다 */
  attach(v: Viewer, scrollback: number | undefined, ready: (s: { seq: number; snapshot: string }) => void, still: () => boolean = () => true): void {
    this.settled(() => {
      if (!still()) return;
      this.viewers.add(v);
      if (!v.view) this.use(v);
      ready(this.fit(128 * 1024, scrollback));
    });
  }

  /** 밀린 화면에 다시 보낼 스냅숏 */
  resync(scrollback: number | undefined, send: (s: { seq: number; snapshot: string }) => void): void {
    this.settled(() => send(this.fit(1024, scrollback)));
  }

  detach(v: Viewer): void {
    if (!this.viewers.delete(v) || v.view) return;
    // 크기를 이끌던 화면이 떠나면 남은 화면 가운데 마지막에 쓰던 것을 따른다
    const next = [...this.viewers].filter((x) => !x.view).sort((a, b) => b.used - a.used)[0];
    if (next && next.used < v.used) this.resize(next.cols, next.rows);
  }

  // ── 크기·입력 ──

  /** 이 화면이 쓰는 중이다 → 크기를 이 화면에 맞춘다 */
  use(v: Viewer): void {
    v.used = ++useCount;
    if (!v.view) this.resize(v.cols, v.rows);
  }

  resize(cols: number, rows: number): void {
    const s = this.screen;
    if (!s) return;
    const c = Math.max(cols, this.info.minCols ?? 0);
    if (c === this.info.cols && rows === this.info.rows) return;
    this.flush();
    this.info.cols = c;
    this.info.rows = rows;
    s.resize(c, rows);
    this.pty.resize(c, rows);
    this.changed(true);
    this.touchScreen();
  }

  changed(save: boolean): void {
    this.hooks.event({ ev: "changed", session: this.info });
    if (save) this.hooks.dirty(this);
  }

  write(d: Buffer): boolean {
    return this.pty.write(d);
  }

  /** 앞서 부탁한 글·키가 다 나간 뒤에(글과 Enter 사이에 다른 것이 끼지 않게) */
  private inOrder<T>(f: () => Promise<T> | T): Promise<T> {
    const p = this.chain.then(f);
    this.chain = p.catch(() => {});
    return p;
  }

  text(text: string, o: { enter?: boolean | undefined; paste?: boolean | "required" | undefined }): Promise<{ wrapped: boolean } | "not_ready" | "input_full"> {
    return this.inOrder(async () => {
      this.flush();
      const on = this.screen?.bracketedPaste ?? false;
      let body = text;
      const wrapped = !!o.paste && on;
      if (o.paste) {
        if (o.paste === "required" && !on && /[\r\n]/.test(text)) return "not_ready" as const;
        // 붙여넣는 글의 줄바꿈은 터미널처럼 CR 로. 글 속의 끝표지는 빼야 거기서 붙여넣기가 끊기지 않는다
        body = text.replace(/\r\n|\n/g, "\r");
        if (on) {
          let prev;
          do {
            prev = body;
            body = body.replaceAll("\x1b[201~", "").replaceAll("\x1b[200~", "");
          } while (body !== prev);
          body = `\x1b[200~${body}\x1b[201~`;
        }
      }
      if (!this.write(Buffer.from(body))) return "input_full" as const;
      if (o.enter) {
        if (text) await new Promise((r) => setTimeout(r, ENTER_GAP_MS));
        if (!this.write(Buffer.from("\r"))) return "input_full" as const;
      }
      return { wrapped };
    });
  }

  keys(keys: readonly string[]): Promise<{ bad: string } | "input_full" | null> {
    return this.inOrder(() => {
      this.flush();
      const r = keysToBytes(keys, this.screen?.appCursor ?? false);
      if ("bad" in r) return r;
      return this.write(Buffer.from(r.bytes)) ? null : ("input_full" as const);
    });
  }

  private typeWhenQuiet(line: string | null): Promise<void> {
    // 칠 줄이 있으면 그 뒤에 온 글·키는 그것을 친 다음에
    let typed = (): void => {};
    if (line !== null) this.chain = new Promise<void>((ok) => (typed = ok));
    return new Promise((done) => {
      const born = mono();
      const tick = (): void => {
        if (!this.live) {
          typed();
          return done();
        }
        const now = mono();
        const quiet = this.lastData ? this.lastData + TYPE_QUIET_MS - now : Infinity;
        const left = Math.min(quiet, born + TYPE_MAX_MS - now);
        if (left > 0) return void setTimeout(tick, within(left, TYPE_QUIET_MS));
        if (line === null) return done();
        this.write(Buffer.from(`${line}\r`));
        typed();
        setTimeout(done, TYPED_REST_MS);
      };
      setTimeout(tick, TYPE_QUIET_MS);
    });
  }

  // ── 읽기 ──

  read(format: "text" | "ansi", lines?: number): { text: string; cols: number; rows: number; cursor: { x: number; y: number } } {
    this.flush();
    if (!this.screen) throw new Error("the session has ended");
    return readScreen(this.screen, format, lines);
  }
}

export const readScreen = (s: Screen, format: "text" | "ansi", lines?: number) => ({ text: format === "text" ? s.text(lines) : s.ansi(lines), cols: s.cols, rows: s.rows, cursor: s.cursor() });

/** JSON 글로 만들었을 때의 바이트 수. 제어 문자는 \u001b 처럼 여섯 바이트가 된다 */
export const encodedSize = (s: string): number => {
  try {
    return encodeJson(s).length;
  } catch {
    return Infinity;
  }
};
