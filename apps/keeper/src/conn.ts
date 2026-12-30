// 붙은 연결 하나: 보내기, 밀림, 읽지 않는 연결 끊기.
import type net from "node:net";
import { encodeJson, encodeOutputFrame, FrameDecoder } from "@otto/shared/keeper";
import type { Viewer } from "./session.ts";

/** 화면 하나에 밀린 양이 이만큼을 넘으면 출력을 버리고 스냅숏으로 따라잡게 한다 */
const LAG_BYTES = 1024 * 1024;
/** 밀린 것이 이만큼이면 스냅숏을 더 만들지 않고 다 나갈 때까지 줄을 세운다(여럿을 한꺼번에 붙으면 하나에 8MB 까지다) */
const ROOM_BYTES = 8 * 1024 * 1024;
/** 줄을 세워도 이만큼 쌓였으면 무언가 잘못됐다 */
const MAX_BACKLOG = 128 * 1024 * 1024;
/** 이만큼 한 바이트도 안 나가면 읽지 않는 연결이다. 양이 아니라 시간으로 본다 — 큰 것을 잘 읽는 연결을 끊지 않게 */
const STALL_MS = 30_000;
const STALL_CHECKS = 6;

export class Conn {
  readonly sock: net.Socket;
  readonly decoder = new FrameDecoder();
  readonly viewers = new Map<string, ConnViewer>();
  hello = false;
  private readonly onDrop: (why: string) => void;
  private readonly stallMs: number;
  private queue: (() => void)[] = [];
  private sent = 0;
  private seen = 0;
  private idle = 0;
  private timer: NodeJS.Timeout | null = null;

  constructor(sock: net.Socket, onDrop: (why: string) => void, stallMs = STALL_MS) {
    this.sock = sock;
    this.onDrop = onDrop;
    this.stallMs = stallMs;
    sock.on("drain", () => this.pump());
    sock.on("close", () => {
      this.queue = [];
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
    });
  }

  send(b: Uint8Array): void {
    if (this.sock.destroyed) return;
    this.sock.write(b, () => this.sent++);
    const n = this.sock.writableLength;
    if (n > MAX_BACKLOG) this.drop(`${Math.round(n / 1048576)}MB 가 밀림`);
    else if (n && !this.timer) {
      this.idle = 0;
      this.seen = this.sent;
      // 지킴이나 맥이 멈췄다 깬 것을 「읽지 않음」으로 보지 않게 여러 번에 나눠 센다
      this.timer = setInterval(() => this.check(), this.stallMs / STALL_CHECKS);
      this.timer.unref();
    }
  }
  json(v: unknown): void {
    this.send(encodeJson(v));
  }

  /** 큰 것(스냅숏)은 자리가 날 때 만든다. 자리가 있으면 그 자리에서 부른다 */
  whenRoom(f: () => void): void {
    if (this.queue.length || this.sock.writableLength >= ROOM_BYTES) this.queue.push(f);
    else f();
  }

  private pump(): void {
    while (this.queue.length && this.sock.writableLength < ROOM_BYTES) this.queue.shift()!();
  }

  private check(): void {
    if (!this.sock.writableLength) {
      clearInterval(this.timer!);
      this.timer = null;
    } else if (this.sent !== this.seen) {
      this.seen = this.sent;
      this.idle = 0;
    } else if (++this.idle >= STALL_CHECKS) this.drop(`${Math.round(this.stallMs / 1000)}초 동안 읽지 않음`);
  }

  private drop(why: string): void {
    this.onDrop(why);
    this.sock.destroy();
  }
}

export class ConnViewer implements Viewer {
  view: boolean;
  cols: number;
  rows: number;
  used = 0;
  lagging = false;
  /** 붙을 때 청한 지난 줄 수 — 밀려서 다시 그릴 때도 이만큼만 */
  readonly scrollback: number | undefined;
  private readonly conn: Conn;
  private readonly id: string;
  constructor(conn: Conn, id: string, o: { view: boolean; cols: number; rows: number; scrollback: number | undefined }) {
    this.conn = conn;
    this.id = id;
    this.view = o.view;
    this.cols = o.cols;
    this.rows = o.rows;
    this.scrollback = o.scrollback;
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
