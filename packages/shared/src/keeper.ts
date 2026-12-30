// 터미널 지킴이와 나누는 약속(프로토콜 1) — docs/ref/own-terminal.md §2 「약속」.
// 지킴이(apps/keeper)·relay·CLI·웹이 함께 쓴다. 그래서 node 전용 모듈을 쓰지 않는다(Uint8Array·DataView 만).
//
// 프레임: u32 길이(BE, 종류 바이트부터 끝까지) · u8 종류 · 본문
//   0 = JSON(UTF-8) · 1 = 출력(u8 id 길이 · id · u64 seq · 바이트) · 2 = 입력(u8 id 길이 · id · 바이트)
// seq 는 그 세션 출력의 바이트 자리다. 출력 프레임의 seq 는 첫 바이트의 자리이고, 스냅숏의 seq 는 「여기부터 이어진다」는 자리다.
//   스냅숏 seq = S 이면 다음 출력 프레임의 seq 는 S, 그다음은 S + 앞 프레임의 바이트 수.
// 출력은 지킴이가 한 번 거른 흐름이다: 제어 문자열·UTF-8 글자가 프레임 사이에서 잘리지 않고,
//   터미널에 되묻는 말(커서 자리·장치 종류·색)은 빠져 있다(지킴이가 혼자 답한다 — 화면마다 답하면 겹친다).
// 시각은 모두 epoch ms.
import { z } from "zod";

export const KEEPER_PROTO = 1;
export const KEEPER_MAX_FRAME = 8 * 1024 * 1024;
export const FrameKind = { json: 0, output: 1, input: 2 } as const;

// ── 이름 ─────────────────────────────

/** 세션 id: 소문자 36진 */
export const KEEPER_ID_RE = /^[0-9a-z]{6,32}$/;
/** 칸 이름 wk<id>:p1 — herdr 칸(w2X:p7)과 앞머리로 갈린다 */
export const KEEPER_PANE_RE = /^wk([0-9a-z]{6,32}):p1$/;
export const paneOf = (id: string): string => `wk${id}:p1`;
/** 칸 이름이나 id → id. 지킴이 것이 아니면 null */
export function keeperIdOf(s: string): string | null {
  const m = KEEPER_PANE_RE.exec(s);
  if (m) return m[1]!;
  return KEEPER_ID_RE.test(s) ? s : null;
}
export const isKeeperPane = (s: string): boolean => KEEPER_PANE_RE.test(s);

// ── 세션 ─────────────────────────────

export const KeeperExit = z.object({
  at: z.number(),
  code: z.number().nullable(),
  signal: z.string().nullable(),
  /** 사용자가 닫았다(kill 요청). 셸은 닫혀도 코드 1 로 끝나므로 코드만 보면 오류 같다. 1.1.0 부터 — 옛 지킴이는 싣지 않는다 */
  closed: z.literal(true).optional(),
});
export type KeeperExit = z.infer<typeof KeeperExit>;

/** 붙이는 쪽(relay)이 마음대로 적는 쪽지. 지킴이는 뜻을 모른다 */
export const KeeperMeta = z.record(z.string(), z.unknown());
export type KeeperMeta = z.infer<typeof KeeperMeta>;

// 이 모양은 디스크의 기록에도 들어가고 판이 다른 지킴이·클라이언트가 함께 읽는다.
// 칸을 더할 때는 반드시 .optional() 로, 있던 칸은 지우거나 뜻을 바꾸지 않는다.
export const KeeperSession = z.object({
  id: z.string().regex(KEEPER_ID_RE),
  pane: z.string(),
  label: z.string().nullable(),
  cwd: z.string(),
  argv: z.array(z.string()).nullable(),
  command: z.string().nullable(),
  /** 세션 첫 프로세스(셸 또는 argv 프로그램). 끝난 뒤에도 그때 값 */
  pid: z.number().int(),
  startedAt: z.number(),
  cols: z.number().int(),
  rows: z.number().int(),
  title: z.string(),
  busy: z.boolean(),
  lastOutputAt: z.number().nullable(),
  exited: KeeperExit.nullable(),
  restored: z.boolean(),
  resume: z.string().nullable(),
  meta: KeeperMeta,
  /** create 의 key. 같은 key 로 다시 만들면 새로 만들지 않는다 */
  key: z.string().nullable(),
  /** 화면이 더 좁아도 이 아래로 줄이지 않는다 */
  minCols: z.number().int().nullable(),
});
export type KeeperSession = z.infer<typeof KeeperSession>;

// ── 요청 ─────────────────────────────

const Id = z.number().int().nonnegative();
/** 세션 가리키기: id 또는 칸 이름 */
const Ref = z.string().refine((s) => keeperIdOf(s) !== null, "not a keeper session");
const Cols = z.number().int().min(2).max(1000);
const Rows = z.number().int().min(1).max(500);
/** 셸에 치는 한 줄: 줄바꿈·제어문자가 있으면 한 줄이 아니다 */
// eslint-disable-next-line no-control-regex
const Line = z.string().min(1).max(8192).regex(/^[^\u0000-\u001f\u007f]+$/, "must be one line without control characters");
const NoNul = (max: number) => z.string().max(max).refine((s) => !s.includes("\0"), "NUL is not allowed");
const Label = NoNul(200);
const Meta = KeeperMeta.refine((m) => JSON.stringify(m).length <= 64 * 1024, "meta is larger than 64KB");
/** 겹쳐 만들기를 막는 이름표 */
const Key = z.string().min(1).max(200);
const EnvName = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/);
const Color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
/** 바탕·글자 색. 지킴이가 OSC 10·11 물음에 이것으로 답한다. 없으면 KEEPER_COLORS */
export const KeeperColors = z.object({ fg: Color, bg: Color });
export type KeeperColors = z.infer<typeof KeeperColors>;
export const KEEPER_COLORS: KeeperColors = { fg: "#d4d4d4", bg: "#1e1e1e" };

/** keys 의 이름(소문자). 화살표·home·end 는 프로그램이 켠 모드(DECCKM)를 따른다 */
export const KEEPER_KEYS = [
  "enter", "return", "esc", "escape", "tab", "backspace", "space", "delete", "insert", "up", "down", "left", "right", "home", "end", "pageup", "pagedown",
  "f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8", "f9", "f10", "f11", "f12",
] as const;

export const KEEPER_SIGNALS = ["SIGHUP", "SIGINT", "SIGQUIT", "SIGTERM", "SIGKILL", "SIGUSR1", "SIGUSR2", "SIGCONT", "SIGSTOP"] as const;

export const KeeperRequest = z.discriminatedUnion("op", [
  z.object({ id: Id, op: z.literal("hello"), proto: z.number().int(), client: z.string().max(200) }),
  z.object({ id: Id, op: z.literal("list") }),
  z.object({
    id: Id,
    op: z.literal("create"),
    cwd: NoNul(4096),
    /** 셸을 거치지 않고 바로 띄운다 */
    argv: z.array(NoNul(128 * 1024)).min(1).max(1000).optional(),
    /** 로그인 셸에 한 줄 친다. argv 와 함께 줄 수 없다 */
    command: Line.optional(),
    /** 비밀로 보이는 이름은 지킴이가 뺀다(§7 거름) */
    env: z.record(EnvName, NoNul(128 * 1024)).optional(),
    cols: Cols,
    rows: Rows,
    label: Label.optional(),
    meta: Meta.optional(),
    resume: Line.optional(),
    /** 같은 key 의 사는 세션이 있으면 만들지 않고 그것을 돌려준다(existing: true) */
    key: Key.optional(),
    minCols: Cols.optional(),
    colors: KeeperColors.optional(),
  }),
  z.object({
    id: Id,
    op: z.literal("attach"),
    session: Ref,
    cols: Cols,
    rows: Rows,
    /** 보기: 크기를 바꾸지 않는다(붙을 때도, resize 로도, 키를 쳐도). 입력은 된다 — 폰이 이렇게 붙는다 */
    view: z.boolean().optional(),
    /** 스냅숏에 담을 지난 줄 수(없으면 전부) */
    scrollback: z.number().int().min(0).max(100_000).optional(),
    colors: KeeperColors.optional(),
  }),
  z.object({ id: Id, op: z.literal("detach"), session: Ref }),
  z.object({ id: Id, op: z.literal("resize"), session: Ref, cols: Cols, rows: Rows }),
  z.object({
    id: Id,
    op: z.literal("screen"),
    session: Ref,
    format: z.enum(["text", "ansi"]),
    /** 끝에서부터 몇 줄(지난 줄 포함). 없으면 지금 화면만 */
    lines: z.number().int().min(1).max(100_000).optional(),
  }),
  z.object({
    id: Id,
    op: z.literal("text"),
    session: Ref,
    text: z.string().max(4 * 1024 * 1024),
    /** 글 뒤에 Enter. 글과 다른 쓰기로 보낸다 */
    enter: z.boolean().optional(),
    /**
     * true: 붙여넣기 — 그 모드가 켜졌으면 괄호로 감싸고, 꺼졌으면 그냥 친다.
     * "required": 여러 줄인데 모드가 꺼져 있으면 아무것도 쓰지 않고 not_ready 로 거절한다(줄마다 Enter 로 먹히지 않게).
     */
    paste: z.union([z.boolean(), z.literal("required")]).optional(),
  }),
  /** 이름은 KEEPER_KEYS(대소문자 안 가림, ctrl+·alt+·shift+ 앞머리), 한 글자는 그대로. 하나라도 모르면 아무것도 쓰지 않고 bad_key */
  z.object({ id: Id, op: z.literal("keys"), session: Ref, keys: z.array(z.string().min(1).max(40)).min(1).max(200) }),
  z.object({ id: Id, op: z.literal("procs"), session: Ref }),
  /** signal 이 없으면 닫기: 딸린 프로세스까지 HUP, 남으면 KILL. 있으면 그 신호만 보낸다 */
  z.object({ id: Id, op: z.literal("kill"), session: Ref, signal: z.enum(KEEPER_SIGNALS).optional() }),
  z.object({ id: Id, op: z.literal("remove"), session: Ref }),
  z.object({ id: Id, op: z.literal("set"), session: Ref, label: Label.nullable().optional(), meta: Meta.optional(), resume: Line.nullable().optional(), minCols: Cols.nullable().optional() }),
  z.object({ id: Id, op: z.literal("shutdown"), force: z.boolean().optional() }),
]);
export type KeeperRequest = z.infer<typeof KeeperRequest>;
export type KeeperOp = KeeperRequest["op"];
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
/** 요청 번호 없이 */
export type KeeperCall = DistributiveOmit<KeeperRequest, "id">;
export type KeeperArgs<O extends KeeperOp> = Omit<Extract<KeeperRequest, { op: O }>, "id" | "op">;

// ── 답 ─────────────────────────────

export interface KeeperHello {
  proto: number;
  version: string;
  gen: string;
  pid: number;
}
export interface KeeperAttached {
  session: KeeperSession;
  seq: number;
  /** ANSI. 빈(되돌린) 터미널에 cols×rows 크기로 쓰면 지금 화면이 된다 */
  snapshot: string;
}
export interface KeeperScreen {
  text: string;
  cols: number;
  rows: number;
  /** 화면 안 자리(0부터) */
  cursor: { x: number; y: number };
}
export interface KeeperProcs {
  shellPid: number;
  foreground: { pid: number; name: string }[];
}
type Nothing = Record<never, never>;
export interface KeeperResults {
  hello: KeeperHello;
  list: { sessions: KeeperSession[] };
  /** existing: 같은 key 의 세션이 이미 있었다 */
  create: { session: KeeperSession; existing: boolean };
  attach: KeeperAttached;
  detach: Nothing;
  resize: Nothing;
  screen: KeeperScreen;
  /** wrapped: 괄호 붙여넣기로 감쌌나 */
  text: { wrapped: boolean };
  keys: Nothing;
  procs: KeeperProcs;
  kill: Nothing;
  remove: Nothing;
  set: { session: KeeperSession };
  shutdown: Nothing;
}

export const KEEPER_ERRORS = ["bad_request", "bad_proto", "not_found", "exited", "not_exited", "bad_cwd", "bad_argv", "bad_key", "not_ready", "retired", "busy", "input_full", "spawn_failed", "internal"] as const;
export type KeeperErrorCode = (typeof KEEPER_ERRORS)[number];

export const KeeperReply = z.discriminatedUnion("ok", [
  z.looseObject({ id: Id, ok: z.literal(true) }),
  z.object({ id: Id, ok: z.literal(false), code: z.string(), error: z.string() }),
]);
export type KeeperReply = z.infer<typeof KeeperReply>;

// ── 소식 ─────────────────────────────

const Sid = z.string();
export const KeeperEvent = z.discriminatedUnion("ev", [
  z.object({ ev: z.literal("created"), session: KeeperSession }),
  /** label·meta·resume·title·cols·rows 가 바뀜 — 바뀐 뒤의 세션 전체 */
  z.object({ ev: z.literal("changed"), session: KeeperSession }),
  z.object({ ev: z.literal("exited"), session: Sid, ...KeeperExit.shape }),
  z.object({ ev: z.literal("removed"), session: Sid }),
  z.object({ ev: z.literal("activity"), session: Sid, at: z.number(), busy: z.boolean() }),
  z.object({ ev: z.literal("screen"), session: Sid, rev: z.number() }),
  z.object({ ev: z.literal("bell"), session: Sid }),
  z.object({ ev: z.literal("notify"), session: Sid, text: z.string() }),
  /** 붙어 있는 화면이 밀려 쌓인 출력을 버렸다 → 되돌리고 이것부터 다시 그린다(붙은 연결에만 온다) */
  z.object({ ev: z.literal("snapshot"), session: Sid, seq: z.number(), snapshot: z.string(), cols: z.number(), rows: z.number() }),
]);
export type KeeperEvent = z.infer<typeof KeeperEvent>;

// ── 프레임 ─────────────────────────────

export type Bytes = Uint8Array<ArrayBuffer>;
export type KeeperFrame =
  | { kind: "json"; value: unknown }
  | { kind: "output"; session: string; seq: number; data: Uint8Array }
  | { kind: "input"; session: string; data: Uint8Array };

/** 다시 맞출 수 없는 흐름 — 연결을 끊는다 */
export class KeeperFrameError extends Error {}

const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { fatal: true });

function frame(kind: number, bodyLen: number): { out: Bytes; view: DataView } {
  if (bodyLen + 1 > KEEPER_MAX_FRAME) throw new KeeperFrameError(`frame of ${bodyLen + 1} bytes is over the ${KEEPER_MAX_FRAME} limit`);
  const out = new Uint8Array(5 + bodyLen);
  const view = new DataView(out.buffer);
  view.setUint32(0, bodyLen + 1);
  out[4] = kind;
  return { out, view };
}

function idBytes(session: string): Uint8Array {
  const id = enc.encode(session);
  if (id.length === 0 || id.length > 255) throw new KeeperFrameError("bad session id");
  return id;
}

export function encodeJson(value: unknown): Bytes {
  const body = enc.encode(JSON.stringify(value));
  const { out } = frame(FrameKind.json, body.length);
  out.set(body, 5);
  return out;
}

export function encodeOutputFrame(session: string, seq: number, data: Uint8Array): Bytes {
  const id = idBytes(session);
  const { out, view } = frame(FrameKind.output, 1 + id.length + 8 + data.length);
  out[5] = id.length;
  out.set(id, 6);
  view.setBigUint64(6 + id.length, BigInt(seq));
  out.set(data, 14 + id.length);
  return out;
}

export function encodeInputFrame(session: string, data: Uint8Array | string): Bytes {
  const id = idBytes(session);
  const body = typeof data === "string" ? enc.encode(data) : data;
  const { out } = frame(FrameKind.input, 1 + id.length + body.length);
  out[5] = id.length;
  out.set(id, 6);
  out.set(body, 6 + id.length);
  return out;
}

/** 길이 머리를 뗀 한 프레임 읽기 */
function parseFrame(b: Uint8Array): KeeperFrame {
  const kind = b[0];
  if (kind === FrameKind.json) {
    try {
      return { kind: "json", value: JSON.parse(dec.decode(b.subarray(1))) as unknown };
    } catch {
      throw new KeeperFrameError("broken JSON frame");
    }
  }
  if (kind !== FrameKind.output && kind !== FrameKind.input) throw new KeeperFrameError(`unknown frame kind ${kind}`);
  const n = b[1] ?? 0;
  const head = 2 + n + (kind === FrameKind.output ? 8 : 0);
  if (n === 0 || b.length < head) throw new KeeperFrameError("frame is too short");
  let session: string;
  try {
    session = dec.decode(b.subarray(2, 2 + n));
  } catch {
    throw new KeeperFrameError("broken session id");
  }
  if (kind === FrameKind.input) return { kind: "input", session, data: b.subarray(head) };
  const seq = Number(new DataView(b.buffer, b.byteOffset + 2 + n, 8).getBigUint64(0));
  if (!Number.isSafeInteger(seq)) throw new KeeperFrameError("seq is out of range");
  return { kind: "output", session, seq, data: b.subarray(head) };
}

/**
 * 조각난 바이트 → 프레임. 덩어리 경계는 아무 데나 와도 된다.
 * 깨진 흐름이면 KeeperFrameError 를 던지고, 그 뒤로는 쓰지 못한다(어디서 다시 시작할지 알 수 없다).
 * 한도를 넘는 길이는 본문을 기다리지 않고 머리만 보고 바로 거절한다.
 */
export class FrameDecoder {
  private chunks: Uint8Array[] = [];
  private have = 0;
  private need = -1;
  private broken = false;
  private readonly max: number;
  constructor(max: number = KEEPER_MAX_FRAME) {
    this.max = max;
  }

  /** 아직 한 프레임이 못 된 바이트 */
  get buffered(): number {
    return this.have;
  }

  *push(chunk: Uint8Array): Generator<KeeperFrame> {
    if (this.broken) throw new KeeperFrameError("decoder already failed");
    if (chunk.length) {
      this.chunks.push(chunk);
      this.have += chunk.length;
    }
    try {
      for (;;) {
        if (this.need < 0) {
          if (this.have < 4) return;
          const h = this.take(4);
          const len = new DataView(h.buffer, h.byteOffset, 4).getUint32(0);
          if (len === 0 || len > this.max) throw new KeeperFrameError(`bad frame length ${len}`);
          this.need = len;
        }
        if (this.have < this.need) return;
        const body = this.take(this.need);
        this.need = -1;
        yield parseFrame(body);
      }
    } catch (e) {
      this.broken = true;
      this.chunks = [];
      this.have = 0;
      throw e;
    }
  }

  /** 앞에서 n 바이트(한 덩어리 안이면 복사하지 않는다) */
  private take(n: number): Uint8Array {
    this.have -= n;
    const first = this.chunks[0]!;
    if (first.length >= n) {
      if (first.length === n) this.chunks.shift();
      else this.chunks[0] = first.subarray(n);
      return first.subarray(0, n);
    }
    const out = new Uint8Array(n);
    let at = 0;
    let used = 0;
    while (at < n) {
      const c = this.chunks[used]!;
      const part = Math.min(c.length, n - at);
      out.set(part === c.length ? c : c.subarray(0, part), at);
      at += part;
      if (part === c.length) used++;
      else this.chunks[used] = c.subarray(part);
    }
    this.chunks.splice(0, used);
    return out;
  }
}
