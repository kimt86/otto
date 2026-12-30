// 시험용 지킴이: 약속(packages/shared/src/keeper.ts)대로 답하되 pty 는 없다. 쳐진 것(typed)과 앞 프로세스(fg)를 시험이 정하고 본다.
import { mkdirSync, rmSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { encodeJson, encodeOutputFrame, FrameDecoder, keeperIdOf, KeeperRequest, paneOf, type KeeperEvent, type KeeperSession } from "@otto/shared/keeper";

export interface FakeSession {
  s: KeeperSession;
  fg: { pid: number; name: string }[];
  typed: string[];
  screen: string;
}

const te = new TextEncoder();
let ids = 0;

export class FakeKeeper {
  readonly sessions = new Map<string, FakeSession>();
  readonly calls: { op: string }[] = [];
  retired = false;
  private readonly file: string;
  private server: net.Server | undefined;
  private readonly conns = new Set<net.Socket>();
  /** 붙은 화면: 소켓 → 세션 */
  private readonly attached = new Map<net.Socket, { id: string; view: boolean }>();
  private seq = 0;

  constructor(dir: string, gen = "g1") {
    mkdirSync(path.join(dir, "run"), { recursive: true });
    this.file = path.join(dir, "run", `${gen}.sock`);
  }

  async listen(): Promise<this> {
    rmSync(this.file, { force: true });
    this.server = net.createServer((c) => {
      this.conns.add(c);
      const dec = new FrameDecoder();
      c.on("data", (d: Buffer) => {
        for (const f of dec.push(d)) {
          if (f.kind === "json") this.answer(c, KeeperRequest.parse(f.value));
          else if (f.kind === "input") this.sessions.get(f.session)?.typed.push(Buffer.from(f.data).toString("utf8"));
        }
      });
      c.on("close", () => {
        this.conns.delete(c);
        this.attached.delete(c);
      });
      c.on("error", () => {});
    });
    await new Promise<void>((r) => this.server!.listen(this.file, r));
    return this;
  }

  async close(): Promise<void> {
    for (const c of this.conns) c.destroy();
    await new Promise<void>((r) => (this.server ? this.server.close(() => r()) : r()));
  }

  add(o: Partial<KeeperSession> = {}): FakeSession {
    const id = o.id ?? `fake${String(++ids).padStart(4, "0")}`;
    const s: KeeperSession = {
      id, pane: paneOf(id), label: null, cwd: "/w", argv: null, command: null, pid: 1000 + ids * 10, startedAt: 1000 + ids, cols: 120, rows: 40, title: "", busy: false,
      lastOutputAt: null, exited: null, restored: false, resume: null, meta: {}, key: null, minCols: null, ...o,
    };
    const f: FakeSession = { s, fg: [{ pid: s.pid, name: "zsh" }], typed: [], screen: "" };
    this.sessions.set(id, f);
    this.emit({ ev: "created", session: s });
    return f;
  }

  emit(e: KeeperEvent): void {
    for (const c of this.conns) c.write(encodeJson(e));
  }

  output(id: string, text: string): void {
    const b = te.encode(text);
    for (const [c, a] of this.attached) if (a.id === id) c.write(encodeOutputFrame(id, this.seq, b));
    this.seq += b.length;
  }

  exit(id: string, code = 0, closed?: true): void {
    const f = this.sessions.get(id)!;
    f.s = { ...f.s, exited: { at: Date.now(), code, signal: null, ...(closed ? { closed } : {}) } };
    this.emit({ ev: "exited", session: id, at: Date.now(), code, signal: null, ...(closed ? { closed } : {}) });
  }

  private answer(c: net.Socket, r: KeeperRequest): void {
    this.calls.push(r);
    const ok = (o: object = {}) => c.write(encodeJson({ id: r.id, ok: true, ...o }));
    const no = (code: string) => c.write(encodeJson({ id: r.id, ok: false, code, error: code }));
    if (r.op === "hello") return void ok({ proto: 1, version: "0", gen: "g", pid: process.pid });
    if (r.op === "list") return void ok({ sessions: [...this.sessions.values()].map((f) => f.s) });
    if (r.op === "shutdown") return void ok();
    if (r.op === "create") {
      if (this.retired) return void no("retired");
      const old = r.key ? [...this.sessions.values()].find((f) => f.s.key === r.key) : undefined;
      if (old) return void ok({ session: old.s, existing: true });
      const f = this.add({ cwd: r.cwd, command: r.command ?? null, argv: r.argv ?? null, label: r.label ?? null, meta: r.meta ?? {}, key: r.key ?? null, minCols: r.minCols ?? null, resume: r.resume ?? null, cols: r.cols, rows: r.rows });
      return void ok({ session: f.s, existing: false });
    }
    const id = keeperIdOf(r.session)!;
    const f = this.sessions.get(id);
    if (!f) return void no("not_found");
    switch (r.op) {
      case "attach":
        this.attached.set(c, { id, view: r.view === true });
        ok({ session: f.s, seq: this.seq, snapshot: f.screen });
        // 답과 한 덩어리로 바로 뒤따르는 출력
        c.write(encodeOutputFrame(id, this.seq, te.encode("바로")));
        return;
      case "resize":
        f.s = { ...f.s, cols: r.cols, rows: r.rows };
        this.emit({ ev: "changed", session: f.s });
        return void ok();
      case "screen":
        return void ok({ text: f.screen, cols: f.s.cols, rows: f.s.rows, cursor: { x: 0, y: 0 } });
      case "text":
        f.typed.push(r.text + (r.enter ? "⏎" : ""));
        return void ok({ wrapped: false });
      case "keys":
        f.typed.push(`<${r.keys.join(",")}>`);
        return void ok();
      case "procs":
        return void ok({ shellPid: f.s.pid, foreground: f.fg });
      case "kill":
        ok();
        return this.exit(id);
      case "remove":
        this.sessions.delete(id);
        ok();
        return this.emit({ ev: "removed", session: id });
      case "set":
        f.s = { ...f.s, ...(r.label !== undefined ? { label: r.label } : {}), ...(r.meta ? { meta: r.meta } : {}), ...(r.resume !== undefined ? { resume: r.resume } : {}), ...(r.minCols !== undefined ? { minCols: r.minCols } : {}) };
        ok({ session: f.s });
        return this.emit({ ev: "changed", session: f.s });
      default:
        return void ok();
    }
  }
}
