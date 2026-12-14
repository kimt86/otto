// 폰 마이크로 듣기(2026-11-14 사용자 「모모앱에서 g2 대신 폰마이크로 들을 수도 있는 기능」): 이 앱이 브라우저 마이크 소리를 모모에 보낸다.
// 안경 플러그인과 같은 규약이다 — hello {deviceId, token} → ready → 프레임(["G2U1"] + 8바이트 녹음 시각 + μ-law 16kHz 모노, core g2/stream.ts).
// 그래서 받아쓰기·번역·힌트·대화 정리·「지금 듣는 중」 화면이 안경과 같은 길로 돈다.
//   - 토큰: POST /api/g2/web-mic(Access 뒤)가 켤 때마다 새로 준다. 메모리에만 든다(다시 붙을 때 같은 토큰).
//   - 소리 길: 같은 출처의 WebSocket(path — 보안 헤더 connect-src 'self' 그대로).
//   - 멈추기: { t: "bye" } 를 보내고 닫는다 → core 가 「녹음 끊김」 알림을 걸지 않는다.
//   - 끊긴 동안(다시 붙는 중) 소리는 버리지 않고 FrameQueue 에 최대 3분 모았다가 ready 가 오면 보낸다(플러그인 link.ts 와 같다 —
//     2026-11-26 Soniox stream reconnect 검토: 폰이 Wi-Fi → LTE 로 바뀌는 사이 한 말이 자막에서 빠졌다). 프레임마다 녹음 시각이 있어 core 가 제자리에 놓는다.
//   - 화면이 꺼지거나 다른 앱으로 가면 브라우저가 마이크를 멈춘다(특히 아이폰). 듣는 동안 화면 켜 두기(Wake Lock)를 건다.
// 마이크 고르기(O-25, core g2/service.ts): 브라우저마다 따로 기기 ID(mic-id.ts). 「듣기」로 켜면 hello 에 takeover:true(= 이 마이크를 고름).
//   다른 기기가 듣는 중이어도 core 는 묻지 않고 ready — 듣는 것은 들은 것 화면의 마이크 줄이 정한다.
//   옛 규약(12-07)의 busy·replaced 처리는 남겨 둔다(지금 core 는 보내지 않는다).
// 앱 안에서 화면을 옮겨도 계속 듣도록 화면(React) 밖에 하나만 둔다.
import { mulawEncode } from "@otto/shared/mulaw";
import { api } from "./api.ts";
import { browserName, thisMicId } from "./mic-id.ts";
import { t } from "./i18n.ts";

export const MIC_RATE = 16_000;
/** 프레임 하나 길이(ms) — 플러그인과 비슷하게 100ms */
export const FRAME_MS = 100;
const FRAME_SAMPLES = (MIC_RATE * FRAME_MS) / 1000;
/** 보내려는데 아직 못 나간 게 이만큼(μ-law 3초분) 넘으면 새 소리는 건너뛴다(플러그인 link.ts 와 같은 기준) */
const BACKLOG_BYTES = 3 * MIC_RATE;
/** 다른 기기로 넘어가 닫힘(core REPLACED_CODE) */
export const REPLACED_CODE = 4004;
/** 끊긴 동안 모아 둘 소리 — 넘으면 오래된 것부터 버린다(플러그인 link.ts MAX_BUFFER_MS 와 같다) */
export const MAX_QUEUE_MS = 3 * 60_000;

/** 끊긴 동안의 프레임 줄. 넘치면 오래된 것부터 버린다 */
export class FrameQueue {
  private q: Uint8Array[] = [];
  /** 모아 둔 소리(ms) */
  queuedMs = 0;
  /** 넘쳐서 버린 소리(ms) */
  droppedMs = 0;
  private readonly frameMs: number;
  private readonly maxMs: number;
  constructor(frameMs: number = FRAME_MS, maxMs: number = MAX_QUEUE_MS) {
    this.frameMs = frameMs;
    this.maxMs = maxMs;
  }
  get length(): number {
    return this.q.length;
  }
  push(f: Uint8Array): void {
    this.q.push(f);
    this.queuedMs += this.frameMs;
    while (this.queuedMs > this.maxMs && this.q.length) {
      this.q.shift();
      this.queuedMs -= this.frameMs;
      this.droppedMs += this.frameMs;
    }
  }
  /** 보낼 수 있는 동안(canSend) 앞에서부터 보낸다 */
  flush(canSend: () => boolean, send: (f: Uint8Array) => void): void {
    while (this.q.length && canSend()) {
      send(this.q.shift()!);
      this.queuedMs -= this.frameMs;
    }
  }
  clear(): void {
    this.q = [];
    this.queuedMs = 0;
  }
}

/** 모모에 소리를 보내는 기기 종류(core MicKind) */
export type MicKind = "glasses" | "phone" | "external";
/** 이미 듣는 중인 기기(busy) */
export interface MicActive {
  kind: MicKind;
  deviceId: string;
  since: string;
}

/** 「안경이 이미 듣는 중입니다」 */
export const busyTitle = (a: MicActive): string => (a.kind === "glasses" ? t("voice.busyGlasses") : a.kind === "phone" ? t("voice.busyPhone") : t("voice.busyOther"));
/** 다른 기기로 넘어가 꺼졌을 때 안내 */
export const replacedText = (by: MicKind | null): string =>
  by === "glasses" ? t("voice.replacedGlasses") : by === "phone" ? t("voice.replacedPhone") : by === "external" ? t("voice.replacedOther") : t("voice.replacedDevice");

export type PhoneMicState =
  /** note: 꺼진 까닭(다른 기기로 넘어감 등) */
  | { kind: "off"; note?: string }
  /** 다른 기기가 듣는 중 — 대체할지 묻는다(마이크는 켠 채, 소리는 보내지 않음) */
  | { kind: "busy"; active: MicActive }
  | { kind: "starting" }
  /** link: 모모와의 연결(ready = 소리가 가고 있음, connecting = 다시 붙는 중). level: 최근 소리 크기 0~1 */
  | { kind: "on"; since: number; link: "connecting" | "ready"; level: number }
  | { kind: "error"; message: string };

const MAGIC = new TextEncoder().encode("G2U1");
/** 프레임(플러그인 link.ts encodeFrame 과 같은 모양): ["G2U1"] + [녹음 시작 시각 float64 LE] + [μ-law] */
export function encodeMicFrame(at: number, pcm: Uint8Array): Uint8Array {
  const u = mulawEncode(pcm);
  const out = new Uint8Array(4 + 8 + u.length);
  out.set(MAGIC, 0);
  new DataView(out.buffer).setFloat64(4, at, true);
  out.set(u, 12);
  return out;
}

/** Float32(-1~1) → PCM s16le 바이트 */
export function floatToPcm16(f: Float32Array): Uint8Array {
  const out = new Uint8Array(f.length * 2);
  const v = new DataView(out.buffer);
  for (let i = 0; i < f.length; i++) {
    const x = Math.max(-1, Math.min(1, f[i]!));
    v.setInt16(i * 2, Math.round(x < 0 ? x * 0x8000 : x * 0x7fff), true);
  }
  return out;
}

/**
 * 마이크 샘플 속도 → 16kHz(직선 보간). 조각 사이를 이어 가게 자리(pos)를 들고 다닌다.
 * 받아쓰기용이라 정밀한 필터는 쓰지 않는다(48k·44.1k → 16k).
 */
export class Resampler {
  /** 다음에 뽑을 자리(이번 조각 기준, 0 이상) */
  private pos = 0;
  private readonly step: number;
  constructor(from: number, to: number = MIC_RATE) {
    this.step = from / to;
  }
  push(input: Float32Array): Float32Array {
    if (this.step === 1) return input;
    const out: number[] = [];
    while (this.pos < input.length) {
      const i = Math.floor(this.pos);
      const a = input[i]!;
      // 조각 끝에서는 마지막 샘플을 그대로(다음 조각 첫 샘플과의 사이는 잇지 않는다 — 한 샘플 안쪽 오차)
      const b = i + 1 < input.length ? input[i + 1]! : a;
      out.push(a + (b - a) * (this.pos - i));
      this.pos += this.step;
    }
    this.pos -= input.length;
    return Float32Array.from(out);
  }
}

/** 자동 증폭이 맞추려는 가장 큰 소리(0~1) */
export const GAIN_TARGET = 0.5;
/** 자동 증폭 상한(배) */
export const GAIN_MAX = 16;
/** 최근 가장 큰 소리가 절반으로 잊히는 시간(ms) */
const GAIN_HALF_MS = 10_000;

/**
 * 자동 증폭(2026-11-23): 폰 마이크 소리를 안경 소리만큼 키운다.
 * core 는 0.1초 창의 크기가 500(16비트)을 넘어야 말로 보고 받아쓰기에 보낸다(g2/segmenter.ts — 안경 기준: 배경 300~450, 말 1,000~6,000).
 * 폰 마이크는 울림 지우기를 끄면 훨씬 작게 들어온다(11-14·11-18 녹음: 배경 19~32, 가장 큰 표본 1,436~2,620) → 말로 안 쳐서 자막이 안 나왔다.
 * 최근 가장 큰 소리(천천히 잊음)가 GAIN_TARGET 이 되게 1~GAIN_MAX 배. 큰 소리가 오면 그 조각부터 바로 줄여 찢어지지 않게 하고, 올릴 때는 조각 안에서 고르게.
 */
export class AutoGain {
  /** 최근 가장 큰 소리(0~1) */
  private peak = 0;
  private gain = GAIN_MAX;
  private readonly decay: number;
  constructor(frameMs: number = FRAME_MS) {
    this.decay = Math.pow(0.5, frameMs / GAIN_HALF_MS);
  }
  /** 지금 배수 */
  get now(): number {
    return this.gain;
  }
  /** 조각 하나를 키워 새 배열로 */
  push(f: Float32Array): Float32Array {
    let p = 0;
    for (let i = 0; i < f.length; i++) p = Math.max(p, Math.abs(f[i]!));
    this.peak = Math.max(p, this.peak * this.decay);
    const want = Math.max(1, Math.min(GAIN_MAX, GAIN_TARGET / Math.max(this.peak, 1e-6)));
    const from = Math.min(this.gain, want);
    const out = new Float32Array(f.length);
    for (let i = 0; i < f.length; i++) out[i] = f[i]! * (from + ((want - from) * i) / f.length);
    this.gain = want;
    return out;
  }
}

/** 조각의 소리 크기(RMS, 0~1) */
export function rms(f: Float32Array): number {
  if (!f.length) return 0;
  let s = 0;
  for (let i = 0; i < f.length; i++) s += f[i]! * f[i]!;
  return Math.sqrt(s / f.length);
}

/** 마이크를 못 켠 까닭을 한 줄로 */
export function micErrorText(e: unknown): string {
  const name = (e as { name?: string } | null)?.name ?? "";
  if (name === "NotAllowedError" || name === "SecurityError") return t("voice.micDenied");
  if (name === "NotFoundError" || name === "OverconstrainedError") return t("voice.micNotFound");
  if (name === "NotReadableError" || name === "AbortError") return t("voice.micInUse");
  return e instanceof Error && e.message ? e.message : t("voice.micFailed");
}

/** 경과 「3:07」·「1:02:07」 */
export function micElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** 이 브라우저에서 쓸 수 있나(https 또는 localhost + getUserMedia + AudioContext) */
export const micSupported = (): boolean =>
  typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof window !== "undefined" && !!(window.AudioContext ?? (window as { webkitAudioContext?: unknown }).webkitAudioContext);

type Listener = (s: PhoneMicState) => void;

class PhoneMic {
  private state: PhoneMicState = { kind: "off" };
  private readonly listeners = new Set<Listener>();
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private node: ScriptProcessorNode | null = null;
  private ws: WebSocket | null = null;
  private wsReady = false;
  private auth: { deviceId: string; token: string; path: string } | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private retryMs = 1000;
  private wake: { release: () => Promise<void> } | null = null;
  private resampler: Resampler | null = null;
  private gain = new AutoGain();
  private pending: number[] = [];
  private queue = new FrameQueue();
  private nextAt = 0;
  private levelAt = 0;
  /** 켜는 중에 「멈추기」를 누르면 올라가 켜기를 그만둔다 */
  private run = 0;
  /** 다음 hello 에 takeover:true(busy 동안 연결이 끊긴 뒤 「대체」) */
  private takeoverNext = false;
  /** replaced 로 받은 대체한 기기 종류 */
  private replacedBy: MicKind | null = null;

  get(): PhoneMicState {
    return this.state;
  }
  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  private set(s: PhoneMicState) {
    this.state = s;
    for (const fn of this.listeners) fn(s);
  }

  async start(): Promise<void> {
    if (this.state.kind === "starting" || this.state.kind === "on" || this.state.kind === "busy") return;
    if (!micSupported()) {
      this.set({ kind: "error", message: t("voice.micUnsupported") });
      return;
    }
    const run = ++this.run;
    this.set({ kind: "starting" });
    try {
      // 주변 말소리를 받는 것이라 울림 지우기·잡음 줄이기는 끈다(멀리 있는 말을 깎는다). 자동 크기 맞춤은 켠다
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
      if (run !== this.run) return void stream.getTracks().forEach((t) => t.stop());
      this.stream = stream;
      // 브라우저마다 따로(O-25): 이 브라우저의 기기 ID·이름으로 토큰을 받는다
      this.auth = await api.g2WebMic({ deviceId: thisMicId(), name: browserName(navigator.userAgent) });
      if (run !== this.run) return this.teardown();
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      let ctx: AudioContext;
      try {
        ctx = new Ctx({ sampleRate: MIC_RATE });
      } catch {
        ctx = new Ctx();
      }
      this.ctx = ctx;
      // 깨우기가 끝나지 않는 브라우저에서 「켜는 중」에 멈춰 있지 않게 1.5초만 기다린다(안 깨어났으면 소리 조각이 안 올 뿐 — 돌아오면 다시 깨운다)
      await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 1500))]);
      this.resampler = new Resampler(ctx.sampleRate);
      this.gain = new AutoGain();
      this.pending = [];
      this.queue = new FrameQueue();
      this.nextAt = 0;
      const src = ctx.createMediaStreamSource(stream);
      // ScriptProcessor: 오래된 방식이지만 아이폰 Safari·홈 화면 앱까지 그대로 돈다(따로 워커 파일·보안 헤더 변경 없음)
      const node = ctx.createScriptProcessor(ctx.sampleRate > 24_000 ? 4096 : 2048, 1, 1);
      node.onaudioprocess = (e) => this.onAudio(e.inputBuffer.getChannelData(0));
      const mute = ctx.createGain();
      mute.gain.value = 0;
      src.connect(node);
      node.connect(mute);
      mute.connect(ctx.destination);
      this.node = node;
      // 마이크가 밖에서 꺼지면(권한 회수·기기 빠짐) 멈춘다
      stream.getAudioTracks()[0]?.addEventListener("ended", () => this.fail(t("voice.micEnded")));
      document.addEventListener("visibilitychange", this.onVisible);
      void this.holdWake();
      // 사람이 「듣기」를 눌렀다 = 이 마이크를 고름(O-25 — core 는 고른 마이크가 있을 때 이 기기로 바꾼다). 다시 붙을 때는 보내지 않는다
      this.takeoverNext = true;
      this.replacedBy = null;
      this.set({ kind: "on", since: Date.now(), link: "connecting", level: 0 });
      this.connect();
    } catch (e) {
      if (run !== this.run) return;
      this.teardown();
      this.set({ kind: "error", message: micErrorText(e) });
    }
  }

  /** busy 에서 「대체」: 듣던 기기를 멈추고 이 폰으로 */
  takeover(): void {
    if (this.state.kind !== "busy") return;
    this.set({ kind: "on", since: Date.now(), link: "connecting", level: 0 });
    const ws = this.ws;
    if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: "takeover" }));
    else {
      // busy 를 받은 연결이 그 사이 끊겼으면 hello 에 실어 다시
      this.takeoverNext = true;
      if (!ws) this.connect();
    }
  }

  /** 멈추기(사람이 누름) · busy 에서 「취소」: 모모에 「일부러 멈춤」을 알리고 닫는다 */
  stop(): void {
    this.run++;
    if (this.ws && this.wsReady) {
      try {
        this.ws.send(JSON.stringify({ t: "bye" }));
      } catch {
        /* 닫는 중 */
      }
    }
    this.teardown();
    this.set({ kind: "off" });
  }

  private off(note: string) {
    this.run++;
    this.teardown();
    this.set({ kind: "off", note });
  }

  private fail(message: string) {
    this.run++;
    this.teardown();
    this.set({ kind: "error", message });
  }

  private teardown() {
    document.removeEventListener("visibilitychange", this.onVisible);
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    const ws = this.ws;
    this.ws = null;
    this.wsReady = false;
    if (ws) {
      ws.onclose = null;
      ws.onmessage = null;
      ws.onerror = null;
      try {
        ws.close(1000, "멈춤"); // i18n-ignore — 닫는 까닭(화면에 안 나감)
      } catch {
        /* 이미 닫힘 */
      }
    }
    if (this.node) this.node.onaudioprocess = null;
    this.node?.disconnect();
    this.node = null;
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    void this.wake?.release().catch(() => {});
    this.wake = null;
    this.auth = null;
    this.pending = [];
    this.queue.clear();
  }

  private onVisible = () => {
    if (document.visibilityState !== "visible" || this.state.kind !== "on") return;
    // 돌아오면 소리 받기를 다시 깨우고 화면 켜 두기를 다시 건다
    void this.ctx?.resume().catch(() => {});
    void this.holdWake();
    if (!this.ws) this.connect();
  };

  private async holdWake() {
    try {
      const w = (navigator as { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock;
      if (w) this.wake = await w.request("screen");
    } catch {
      /* 못 걸어도 듣기는 된다 */
    }
  }

  private connect() {
    const a = this.auth;
    if (!a || this.state.kind !== "on") return;
    const url = `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}${a.path}`;
    const ws = new WebSocket(url);
    ws.binaryType = "arraybuffer";
    this.ws = ws;
    this.wsReady = false;
    ws.onopen = () => {
      ws.send(JSON.stringify({ t: "hello", deviceId: a.deviceId, token: a.token, kind: "phone", ...(this.takeoverNext ? { takeover: true } : {}) }));
      this.takeoverNext = false;
    };
    ws.onmessage = (e) => {
      if (typeof e.data !== "string") return;
      let m: { t?: string; active?: MicActive; by?: MicKind };
      try {
        m = JSON.parse(e.data) as typeof m;
      } catch {
        return;
      }
      if (m.t === "busy" && m.active) {
        // 기다리는 동안 소리는 보내지 않는다(onAudio 는 on 일 때만) — 대체하면 그때부터
        this.queue.clear();
        this.set({ kind: "busy", active: m.active });
      } else if (m.t === "replaced") this.replacedBy = m.by ?? null;
      else if (m.t === "ready") {
        this.wsReady = true;
        this.retryMs = 1000;
        // 끊긴 동안 모은 소리를 먼저(녹음 시각 순서)
        this.queue.flush(() => this.ws === ws && ws.readyState === 1, (f) => ws.send(f.buffer as ArrayBuffer));
        if (this.state.kind === "on") this.set({ ...this.state, link: "ready" });
      }
    };
    ws.onerror = () => {};
    ws.onclose = (e) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.wsReady = false;
      // 4001: 토큰이 안 맞음 — 다른 곳(다른 창·기기)에서 폰 마이크를 켰다
      if (e.code === 4001) return this.fail(t("voice.phoneTakenElsewhere"));
      if (e.code === 4003) return this.fail(t("voice.phoneReopened"));
      // 4004: 다른 기기(안경 등)로 넘어감 — 끄고 다시 붙지 않는다
      if (e.code === REPLACED_CODE) return this.off(replacedText(this.replacedBy));
      // busy 를 기다리는 중 끊김: 그대로 묻고, 「대체」면 다시 붙는다(takeover)
      if (this.state.kind !== "on") return;
      this.set({ ...this.state, link: "connecting" });
      this.retry = setTimeout(() => this.connect(), this.retryMs);
      this.retryMs = Math.min(15_000, this.retryMs * 2);
    };
  }

  private onAudio(input: Float32Array) {
    if (this.state.kind !== "on" || !this.resampler) return;
    const now = Date.now();
    const chunk = this.resampler.push(input);
    if (now - this.levelAt > 250) {
      this.levelAt = now;
      const level = Math.min(1, rms(input) * 6);
      if (Math.abs(level - this.state.level) > 0.02) this.set({ ...this.state, level });
    }
    for (let i = 0; i < chunk.length; i++) this.pending.push(chunk[i]!);
    // 녹음 시각: 받은 소리 길이로 이어 가되, 시계와 0.5초 넘게 벌어지면(멈췄다 다시) 다시 맞춘다
    const haveMs = (this.pending.length / MIC_RATE) * 1000;
    if (!this.nextAt || Math.abs(now - haveMs - this.nextAt) > 500) this.nextAt = now - haveMs;
    while (this.pending.length >= FRAME_SAMPLES) {
      const f = this.gain.push(Float32Array.from(this.pending.splice(0, FRAME_SAMPLES)));
      const at = this.nextAt;
      this.nextAt += FRAME_MS;
      const frame = encodeMicFrame(at, floatToPcm16(f));
      const ws = this.ws;
      // 연결이 없거나 다시 붙는 중이면 모아 둔다(예전엔 버렸다). 붙어 있는데 못 따라가면(올리기가 3초분 넘게 밀림) 건너뛴다 — 플러그인과 같다
      if (!ws || !this.wsReady || ws.readyState !== 1 || this.queue.length) {
        this.queue.push(frame);
        continue;
      }
      if (ws.bufferedAmount > BACKLOG_BYTES) continue;
      ws.send(frame.buffer as ArrayBuffer);
    }
  }
}

/** 앱에 하나뿐인 폰 마이크 */
export const phoneMic = new PhoneMic();
