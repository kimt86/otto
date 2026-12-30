// OTTO 셸 통신 꼴(2026-12-10 「터미널을 ssh.akadia.app(ttyd) 기술로」).
// ttyd 1.7.7(html/src/components/terminal/xterm/index.ts)처럼 이진 WebSocket 프레임의 첫 바이트가 명령이고, 나머지는 바이트 그대로다.
// 출력은 JSON·base64 로 감싸지 않는다 — relay 가 만든 UTF-8 바이트가 core 를 거쳐 브라우저 xterm.write 까지 그대로 간다.
//
// 브라우저 ↔ core (웹 리스너 SHELL_WS_PATH):
//   브라우저 → core: 첫 메시지만 글 JSON {token, cols, rows}(한 번 쓰는 표 — POST …/ticket 으로 받는다). 그 뒤는 이진:
//     '0' INPUT + UTF-8 · '1' RESIZE + JSON {cols, rows} · '2' PAUSE · '3' RESUME   (ttyd 와 같은 글자)
//   core → 브라우저(이진): '0' OUTPUT + 바이트 · '1' REPLAY + 바이트(화면을 지우고 다시 그림) · '2' EVENT + JSON(ready·exit·closed)
//   터미널(TERM_WS_PATH, O-120)은 같은 글자에 둘을 더한다: 브라우저 → core '4' MODE + JSON {view, cols, rows} ·
//     core → 브라우저 '3' SNAPSHOT + u16 cols + u16 rows + 바이트(화면을 되돌리고 그 크기로 다시 그림). EVENT 는 TermWireEvent
// relay → core (relay 링크, caps shell.bin 일 때): 이진 [종류 1바이트][shellId 길이 1바이트][shellId ASCII][UTF-8 바이트]
//
// 흐름 제어(ttyd 기본값과 같음): 브라우저는 받은 바이트를 세다가 limit 을 넘을 때마다 write 콜백을 하나 걸고,
// 화면이 못 따라가 걸린 콜백이 highWater 를 넘으면 PAUSE, lowWater 아래로 내려오면 RESUME 을 보낸다. relay 는 PAUSE 동안 pty 를 읽지 않는다.

/** 웹 리스너에서 셸 WebSocket 을 받는 경로(Access 뒤, 한 번 쓰는 표로 확인) */
export const SHELL_WS_PATH = "/api/cc/shells/ws";

/** 지킴이 터미널 화면(O-120) */
export const TERM_WS_PATH = "/api/cc/terms/ws";

export const ClientCmd = { input: 0x30, resize: 0x31, pause: 0x32, resume: 0x33, mode: 0x34 } as const;
export const ServerCmd = { output: 0x30, replay: 0x31, event: 0x32, snapshot: 0x33 } as const;

/** core → 브라우저 EVENT 프레임 내용 */
export type ShellWireEvent = { t: "ready"; shellId: string; created: boolean } | { t: "exit"; reason: string } | { t: "closed"; reason: string };

/** 브라우저 → core 첫 메시지 */
export interface ShellHello {
  token: string;
  cols: number;
  rows: number;
}

export type ClientFrame = { t: "input"; data: Uint8Array } | { t: "resize"; cols: number; rows: number } | { t: "pause" } | { t: "resume" };
export type ServerFrame = { t: "output"; data: Uint8Array } | { t: "replay"; data: Uint8Array } | { t: "event"; event: ShellWireEvent };

/** 보낼 프레임(ArrayBuffer 위 — WebSocket.send 가 받는 꼴) */
export type Bytes = Uint8Array<ArrayBuffer>;

const enc = new TextEncoder();
const dec = new TextDecoder();

function withCmd(cmd: number, body: Uint8Array): Bytes {
  const out = new Uint8Array(body.length + 1);
  out[0] = cmd;
  out.set(body, 1);
  return out;
}

/** 키 입력 프레임. 글자 수 ×3 칸을 잡고 encodeInto 로 한 번에(ttyd sendData 와 같음) */
export function encodeInput(data: string): Bytes {
  const buf = new Uint8Array(data.length * 3 + 1);
  buf[0] = ClientCmd.input;
  const { written } = enc.encodeInto(data, buf.subarray(1));
  return buf.subarray(0, written + 1);
}

export const encodeResize = (cols: number, rows: number): Bytes => withCmd(ClientCmd.resize, enc.encode(JSON.stringify({ cols, rows })));
export const encodePause = (): Bytes => Uint8Array.of(ClientCmd.pause);
export const encodeResume = (): Bytes => Uint8Array.of(ClientCmd.resume);

/** 브라우저 → core 이진 프레임 읽기. 모르는 꼴이면 null */
export function decodeClient(frame: Uint8Array): ClientFrame | null {
  if (frame.length === 0) return null;
  const body = frame.subarray(1);
  switch (frame[0]) {
    case ClientCmd.input:
      return body.length ? { t: "input", data: body } : null;
    case ClientCmd.resize:
      try {
        const v = JSON.parse(dec.decode(body)) as { cols?: unknown; rows?: unknown };
        return Number.isInteger(v.cols) && Number.isInteger(v.rows) ? { t: "resize", cols: v.cols as number, rows: v.rows as number } : null;
      } catch {
        return null;
      }
    case ClientCmd.pause:
      return { t: "pause" };
    case ClientCmd.resume:
      return { t: "resume" };
    default:
      return null;
  }
}

/** core → 브라우저 출력 프레임(바이트는 한 번만 복사) */
export const encodeOutput = (data: Uint8Array, replay = false): Bytes => withCmd(replay ? ServerCmd.replay : ServerCmd.output, data);
export const encodeEvent = (e: ShellWireEvent): Bytes => withCmd(ServerCmd.event, enc.encode(JSON.stringify(e)));

/** core → 브라우저 프레임 읽기(바이트는 복사하지 않고 그 자리를 가리킨다) */
export function decodeServer(frame: Uint8Array): ServerFrame | null {
  if (frame.length === 0) return null;
  const body = frame.subarray(1);
  switch (frame[0]) {
    case ServerCmd.output:
      return { t: "output", data: body };
    case ServerCmd.replay:
      return { t: "replay", data: body };
    case ServerCmd.event:
      try {
        return { t: "event", event: JSON.parse(dec.decode(body)) as ShellWireEvent };
      } catch {
        return null;
      }
    default:
      return null;
  }
}

// ── relay → core 이진 출력 ──
export const RelayShellKind = { output: 1, replay: 2 } as const;
const SHELL_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

export function encodeRelayShell(shellId: string, data: Uint8Array, replay: boolean): Bytes {
  const id = enc.encode(shellId);
  const out = new Uint8Array(2 + id.length + data.length);
  out[0] = replay ? RelayShellKind.replay : RelayShellKind.output;
  out[1] = id.length;
  out.set(id, 2);
  out.set(data, 2 + id.length);
  return out;
}

export function decodeRelayShell(frame: Uint8Array): { shellId: string; data: Uint8Array; replay: boolean } | null {
  if (frame.length < 2) return null;
  const kind = frame[0];
  if (kind !== RelayShellKind.output && kind !== RelayShellKind.replay) return null;
  const n = frame[1]!;
  if (frame.length < 2 + n) return null;
  const shellId = dec.decode(frame.subarray(2, 2 + n));
  if (!SHELL_ID_RE.test(shellId)) return null;
  return { shellId, data: frame.subarray(2 + n), replay: kind === RelayShellKind.replay };
}

// ── 흐름 제어(브라우저 쪽) ──
/** ttyd 1.7.7 app.tsx 기본값 */
export const FLOW = { limit: 100_000, highWater: 10, lowWater: 4 } as const;

/**
 * ttyd writeData 와 같은 셈. write(data, done) 은 xterm.write(콜백은 화면이 그 조각을 다 처리했을 때).
 * send 는 PAUSE·RESUME 을 보낸다. 상태가 바뀔 때만 보낸다(ttyd 는 lowWater 아래에서 콜백마다 RESUME 을 보냈다 — 같은 뜻, 메시지만 적게).
 */
export class FlowControl {
  private written = 0;
  private pending = 0;
  private paused = false;
  private readonly write: (data: Uint8Array, done?: () => void) => void;
  private readonly send: (cmd: "pause" | "resume") => void;
  private readonly o: { limit: number; highWater: number; lowWater: number };
  constructor(write: (data: Uint8Array, done?: () => void) => void, send: (cmd: "pause" | "resume") => void, o: { limit: number; highWater: number; lowWater: number } = FLOW) {
    this.write = write;
    this.send = send;
    this.o = o;
  }

  get isPaused(): boolean {
    return this.paused;
  }

  get pendingCallbacks(): number {
    return this.pending;
  }

  push(data: Uint8Array): void {
    this.written += data.length;
    if (this.written <= this.o.limit) {
      this.write(data);
      return;
    }
    this.written = 0;
    this.pending++;
    this.write(data, () => {
      this.pending = Math.max(this.pending - 1, 0);
      if (this.paused && this.pending < this.o.lowWater) {
        this.paused = false;
        this.send("resume");
      }
    });
    if (!this.paused && this.pending > this.o.highWater) {
      this.paused = true;
      this.send("pause");
    }
  }

  /** 다시 이을 때(새 연결은 멈춤 없이 시작) */
  reset(): void {
    this.written = 0;
    this.pending = 0;
    this.paused = false;
  }
}

// ── 터미널(O-120, TERM_WS_PATH) ──
/**
 * state: 칸의 실제 크기 — 웹은 이 크기로 그린다(다른 화면이 크기를 바꿀 수 있다). locked: OTTO 가 조작 중이라 입력을 받지 않는다.
 * exit: 프로그램이 끝남. closed: 화면만 떨어짐 — retry 면 다시 붙어 볼 것(relay·지킴이가 다시 켜지는 중)
 */
export type TermWireEvent =
  | { t: "ready"; pane: string; view: boolean }
  | { t: "state"; view: boolean; cols: number; rows: number; locked: boolean }
  | { t: "exit"; code: number | null; signal: string | null }
  | { t: "closed"; reason: string; retry: boolean };

export type TermClientFrame = ClientFrame | { t: "mode"; view: boolean; cols: number; rows: number };
export type TermServerFrame = { t: "output"; data: Uint8Array } | { t: "snapshot"; cols: number; rows: number; data: Uint8Array } | { t: "event"; event: TermWireEvent };

export const encodeMode = (view: boolean, cols: number, rows: number): Bytes => withCmd(ClientCmd.mode, enc.encode(JSON.stringify({ view, cols, rows })));

export function decodeTermClient(frame: Uint8Array): TermClientFrame | null {
  if (frame[0] !== ClientCmd.mode) return decodeClient(frame);
  try {
    const v = JSON.parse(dec.decode(frame.subarray(1))) as { view?: unknown; cols?: unknown; rows?: unknown };
    return typeof v.view === "boolean" && Number.isInteger(v.cols) && Number.isInteger(v.rows) ? { t: "mode", view: v.view, cols: v.cols as number, rows: v.rows as number } : null;
  } catch {
    return null;
  }
}

export const encodeTermEvent = (e: TermWireEvent): Bytes => withCmd(ServerCmd.event, enc.encode(JSON.stringify(e)));

export function encodeSnapshot(cols: number, rows: number, data: Uint8Array): Bytes {
  const out = new Uint8Array(5 + data.length);
  const v = new DataView(out.buffer);
  out[0] = ServerCmd.snapshot;
  v.setUint16(1, cols);
  v.setUint16(3, rows);
  out.set(data, 5);
  return out;
}

export function decodeTermServer(frame: Uint8Array): TermServerFrame | null {
  if (frame[0] === ServerCmd.snapshot) {
    if (frame.length < 5) return null;
    const v = new DataView(frame.buffer, frame.byteOffset, 5);
    return { t: "snapshot", cols: v.getUint16(1), rows: v.getUint16(3), data: frame.subarray(5) };
  }
  if (frame[0] === ServerCmd.output) return { t: "output", data: frame.subarray(1) };
  if (frame[0] !== ServerCmd.event) return null;
  try {
    return { t: "event", event: JSON.parse(dec.decode(frame.subarray(1))) as TermWireEvent };
  } catch {
    return null;
  }
}

/** relay → core 터미널 이진: [종류][viewId 길이][viewId][스냅숏이면 u16 cols · u16 rows][바이트]. 종류는 셸(1·2)과 겹치지 않는다 */
export const RelayTermKind = { output: 3, snapshot: 4 } as const;
export type RelayTermFrame = { viewId: string; data: Uint8Array; size?: { cols: number; rows: number } };

/** size 가 있으면 스냅숏 */
export function encodeRelayTerm(viewId: string, data: Uint8Array, size?: { cols: number; rows: number }): Bytes {
  const id = enc.encode(viewId);
  const head = 2 + id.length + (size ? 4 : 0);
  const out = new Uint8Array(head + data.length);
  out[0] = size ? RelayTermKind.snapshot : RelayTermKind.output;
  out[1] = id.length;
  out.set(id, 2);
  if (size) {
    const v = new DataView(out.buffer);
    v.setUint16(2 + id.length, size.cols);
    v.setUint16(4 + id.length, size.rows);
  }
  out.set(data, head);
  return out;
}

export function decodeRelayTerm(frame: Uint8Array): RelayTermFrame | null {
  const kind = frame[0];
  if (kind !== RelayTermKind.output && kind !== RelayTermKind.snapshot) return null;
  const n = frame[1] ?? 0;
  const head = 2 + n + (kind === RelayTermKind.snapshot ? 4 : 0);
  if (frame.length < head) return null;
  const viewId = dec.decode(frame.subarray(2, 2 + n));
  if (!SHELL_ID_RE.test(viewId)) return null;
  if (kind === RelayTermKind.output) return { viewId, data: frame.subarray(head) };
  const v = new DataView(frame.buffer, frame.byteOffset + 2 + n, 4);
  return { viewId, data: frame.subarray(head), size: { cols: v.getUint16(0), rows: v.getUint16(2) } };
}
