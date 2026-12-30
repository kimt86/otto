// 터미널 화면 하나의 연결(O-120). 표를 받아 붙고, 이진 프레임을 주고받는다. 약속은 docs/ref/own-terminal.md §3.
// 이어지지 않은 동안의 입력은 버린다 — 다시 붙었을 때 쌓인 글이 한꺼번에 들어가 뜻하지 않은 명령이 돌지 않게.
import { decodeTermServer, encodeInput, encodeMode, encodePause, encodeResize, encodeResume, type Bytes, type TermWireEvent } from "@otto/shared/shell-wire";
import { INPUT_CHUNK, wsUrl } from "../shell-socket.ts";
import { termsApi } from "./api.ts";

export interface TermSize {
  cols: number;
  rows: number;
}

export interface TermSocketHandlers {
  onReady(view: boolean): void;
  onState(s: { view: boolean; cols: number; rows: number; locked: boolean }): void;
  onSnapshot(size: TermSize, data: Uint8Array): void;
  onOutput(data: Uint8Array): void;
  /** closed: 사용자가 닫았다 */
  onExit(code: number | null, signal: string | null, closed?: boolean): void;
  /** 화면만 떨어짐. retry 가 거짓이면 없는 칸이다. 까닭 없이 끊긴 것(망·core 재시작)은 reason 이 null */
  onClosed(reason: string | null, retry: boolean): void;
}

/** 소켓에 이만큼 밀려 있으면 큰 붙여넣기를 잠깐 멈춘다 */
const SEND_HIGH = 256_000;
const SEND_WAIT_MS = 15;

/** 긴 글을 프레임 한도로 나눈다. 짝 글자(이모지 등)는 가르지 않는다 */
export function chunks(data: string, size = INPUT_CHUNK): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < data.length) {
    let end = Math.min(data.length, i + size);
    const c = data.charCodeAt(end - 1);
    if (end < data.length && end - i > 1 && c >= 0xd800 && c <= 0xdbff) end--;
    out.push(data.slice(i, end));
    i = end;
  }
  return out;
}

/** n 번째로 다시 붙기까지 기다릴 시간(1초부터, 가장 길게 15초) */
export const retryWait = (n: number): number => Math.min(15_000, 1000 * 2 ** Math.min(n, 4));

/** 열려 있는 터미널 소켓 수(새는지 재는 시험용) */
let live = 0;
export const liveSockets = (): number => live;

export class TermSocket {
  private ws: WebSocket | null = null;
  private done = false;
  private queue: Bytes[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly h: TermSocketHandlers;
  constructor(h: TermSocketHandlers) {
    this.h = h;
  }

  get open(): boolean {
    return !this.done && this.ws?.readyState === 1;
  }

  /** hello 는 표를 받은 뒤에 부른다(그 사이 글꼴이 받아져 크기가 달라질 수 있다). 표 받기의 오류는 그대로 던진다 */
  async connect(host: string, pane: string, hello: () => Promise<TermSize & { view: boolean; scrollback: number }>, WS: typeof WebSocket = WebSocket, ticket = termsApi.ticket): Promise<void> {
    const [t, first] = await Promise.all([ticket(host, pane), hello()]);
    if (this.done) return;
    const ws = new WS(wsUrl(t.path));
    ws.binaryType = "arraybuffer";
    this.ws = ws;
    live++;
    let counted = true;
    ws.onopen = () => ws.send(JSON.stringify({ token: t.token, ...first }));
    ws.onmessage = (e) => {
      if (this.done || !(e.data instanceof ArrayBuffer)) return;
      const f = decodeTermServer(new Uint8Array(e.data));
      if (!f) return;
      if (f.t === "output") this.h.onOutput(f.data);
      else if (f.t === "snapshot") this.h.onSnapshot({ cols: f.cols, rows: f.rows }, f.data);
      else this.event(f.event);
    };
    ws.onclose = () => {
      if (counted) {
        counted = false;
        live--;
      }
      if (this.done) return;
      this.finish();
      this.h.onClosed(null, true);
    };
  }

  private event(e: TermWireEvent): void {
    switch (e.t) {
      case "ready":
        return this.h.onReady(e.view);
      case "state":
        return this.h.onState(e);
      case "exit":
        this.finish();
        return this.h.onExit(e.code, e.signal, e.closed === true);
      case "closed":
        this.finish();
        return this.h.onClosed(e.reason, e.retry);
    }
  }

  input(data: string): void {
    if (!this.open || !data) return;
    for (const c of chunks(data)) this.queue.push(encodeInput(c));
    this.pump();
  }

  /** 밀린 것이 많으면 쉬었다 보낸다. 뒤에 친 글도 같은 줄에 서므로 차례가 바뀌지 않는다 */
  private pump(): void {
    if (this.timer) return;
    while (this.queue.length && this.open) {
      if (this.ws!.bufferedAmount > SEND_HIGH) {
        this.timer = setTimeout(() => {
          this.timer = null;
          this.pump();
        }, SEND_WAIT_MS);
        return;
      }
      this.ws!.send(this.queue.shift()!);
    }
  }

  resize(s: TermSize): void {
    if (this.open) this.ws!.send(encodeResize(s.cols, s.rows));
  }

  mode(view: boolean, s: TermSize): void {
    if (this.open) this.ws!.send(encodeMode(view, s.cols, s.rows));
  }

  flow(cmd: "pause" | "resume"): void {
    if (this.open) this.ws!.send(cmd === "pause" ? encodePause() : encodeResume());
  }

  private finish(): void {
    this.done = true;
    this.queue = [];
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  close(): void {
    this.finish();
    const ws = this.ws;
    this.ws = null;
    if (ws && ws.readyState <= 1) ws.close(1000);
  }
}
