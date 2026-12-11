// 받아쓰기(2026-11-27 사용자 「마이크 입력 기능 넣어줘」 — 모든 입력창, Soniox): 입력창 마이크 단추가 말한 것을 커서 자리에 채운다.
//   - core dictate.ts: POST /api/dictate → 한 번 쓰는 토큰 + 경로 → 같은 출처 WebSocket, hello → 소리(pcm_s16le 16kHz) → { t: "stop" }.
//   - core 는 { t: "text", final, partial }(이 받아쓰기에서 지금까지의 글 전부)를 보낸다 → 입력창의 넣은 자리를 그 글로 바꾼다.
//   - 한 번에 하나만(다른 입력창 단추를 누르면 앞 것을 멈춘다). 말이 SILENCE_MS 동안 없거나 화면을 떠나면 저절로 멈춘다(Soniox 는 연결 길이로 과금).
//   - 마이크는 가까이서 말하는 것이라 울림 지우기·잡음 줄이기를 켠다(폰 마이크로 듣기 phone-mic.ts 와 반대).
// 계속 듣기(keep — 음성 조작 모드 O-37): core 가 한 마디마다 보내는 { t: "utterance" } 를 onUtterance 로 넘기고, 받아쓰기 한도(core DICTATE_MAX_MS)·
//   끊김에서는 마이크를 켠 채 새 토큰으로 다시 붙는다(그사이 소리는 모아 두었다 새 연결에 보낸다). 물러나는 연결은 남은 마디만 넘기고 닫힌다.
// 소리 받기는 phone-mic.ts 와 같은 방식(ScriptProcessor + Resampler — 아이폰 홈 화면 앱에서도 돈다).
import { api, ConflictError, NotFoundError } from "./api.ts";
import { floatToPcm16, MIC_RATE, micErrorText, micSupported, Resampler } from "./phone-mic.ts";

/** 이만큼 새 글이 없으면 저절로 멈춘다 */
export const SILENCE_MS = 30_000;
/** 열리기 전(토큰·연결) 모아 둘 소리 — 16kHz 16비트 20초 */
const PRE_BYTES = 20 * MIC_RATE * 2;
/** 멈춘 뒤 마지막 글(done)을 기다리는 시간 */
const DONE_WAIT_MS = 10_000;
/** 계속 듣기에서 ready 없이 잇달아 다시 붙는 한도 */
export const MAX_RENEW = 3;

export interface DictOptions {
  /** 이만큼 새 글이 없으면 멈춘다(기본 SILENCE_MS) */
  idleMs?: number;
  /** 계속 듣기: 한도·끊김에서 다시 붙는다 */
  keep?: boolean;
}

export type DictState = { kind: "off" } | { kind: "starting"; owner: string } | { kind: "on"; owner: string; since: number } | { kind: "finishing"; owner: string };

export interface DictHandlers {
  /** 지금까지의 글(확정 + 아직 바뀔 수 있는 글) */
  onText: (final: string, partial: string) => void;
  /** 끝(마지막 글을 받았거나 실패) */
  onEnd?: () => void;
  onError?: (message: string) => void;
  /** 끝난 한 마디(core { t: "utterance" }) */
  onUtterance?: (text: string) => void;
  /** 조용해서 저절로 멈춤(멈추기 직전) */
  onIdle?: () => void;
}

/**
 * 입력창의 넣을 자리: 넣기 시작한 곳(at)과 지금까지 넣은 글(put). 글이 바뀔 때마다 그 자리만 새 글로 바꾼다.
 * 앞 글자와 붙지 않게 사이를 하나 띄운다(앞이 비었거나 빈칸·줄바꿈이면 안 띄움). 받아쓴 글 앞의 빈칸은 지운다.
 */
export function placeText(before: string, said: string): string {
  const t = said.replace(/^\s+/, "");
  if (!t) return "";
  return before === "" || /\s$/.test(before) ? t : ` ${t}`;
}

/** value 의 [at, at+put.length) 가 put 그대로면 next 로 바꾼 글, 아니면(그사이 손으로 고침) null */
export function replaceAt(value: string, at: number, put: string, next: string): string | null {
  if (value.slice(at, at + put.length) !== put) return null;
  return value.slice(0, at) + next + value.slice(at + put.length);
}

/** 입력창에 넣는 자리 */
export interface Spot {
  /** 넣는 자리 */
  at: number;
  /** 그 앞 글(띄어쓰기 판단) */
  before: string;
  /** 지금 넣어 둔 글 */
  put: string;
  /** 받아쓴 글 중 앞서 넣고 끝낸 길이(손으로 고친 뒤 — 그 뒤만 새로 넣는다) */
  skip: number;
  /** 마지막으로 받은 글 길이 */
  len: number;
}

/** 시작: 커서가 입력창에 있으면 그 자리(고른 글은 지운다), 없으면 글 끝 */
export function startSpot(value: string, focused: boolean, selStart: number | null, selEnd: number | null): { value: string; spot: Spot } {
  const a = focused ? (selStart ?? value.length) : value.length;
  const b = focused ? Math.max(a, selEnd ?? a) : a;
  return { value: value.slice(0, a) + value.slice(b), spot: { at: a, before: value.slice(0, a), put: "", skip: 0, len: 0 } };
}

/**
 * 받아쓴 글 전부(all)를 넣은 입력창 글. 넣어 둔 자리가 그대로면 그 자리만 바꾸고,
 * 그사이 손으로 고쳤으면 넣어 둔 데까지는 그대로 두고 나머지를 글 끝에 잇는다.
 */
export function applySaid(value: string, sp: Spot, all: string): { value: string; spot: Spot } {
  const next = placeText(sp.before, all.slice(sp.skip));
  const v = replaceAt(value, sp.at, sp.put, next);
  if (v !== null) return { value: v, spot: { ...sp, put: next, len: all.length } };
  const rest = placeText(value, all.slice(sp.len));
  return { value: value + rest, spot: { at: value.length, before: value, put: rest, skip: sp.len, len: all.length } };
}

type Listener = (s: DictState) => void;

class Dictation {
  private state: DictState = { kind: "off" };
  private readonly listeners = new Set<Listener>();
  private h: DictHandlers | null = null;
  private run = 0;
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private node: ScriptProcessorNode | null = null;
  private ws: WebSocket | null = null;
  private sending = false;
  private pre: Uint8Array<ArrayBuffer>[] = [];
  private preBytes = 0;
  private resampler: Resampler | null = null;
  private lastText = "";
  private lastAt = 0;
  private idle: ReturnType<typeof setInterval> | null = null;
  private doneTimer: ReturnType<typeof setTimeout> | null = null;
  private opts: DictOptions = {};
  private renews = 0;
  /** 다시 붙은 뒤 남은 마디를 기다리는 옛 연결 */
  private readonly retiring = new Set<WebSocket>();

  get(): DictState {
    return this.state;
  }
  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  private set(s: DictState) {
    this.state = s;
    for (const fn of this.listeners) fn(s);
  }

  /** owner(단추 하나)로 받아쓰기를 켠다. 다른 단추가 켜 둔 것은 바로 끈다(마무리를 기다리면 그쪽 타이머가 새것을 끈다) */
  async start(owner: string, h: DictHandlers, opts: DictOptions = {}): Promise<void> {
    if (this.state.kind !== "off") this.finish();
    if (!micSupported()) {
      h.onError?.("이 브라우저에서는 마이크를 쓸 수 없습니다(https 로 연 앱에서만 됩니다).");
      return;
    }
    const run = ++this.run;
    this.h = h;
    this.opts = opts;
    this.renews = 0;
    this.pre = [];
    this.preBytes = 0;
    this.sending = false;
    this.lastText = "";
    this.lastAt = Date.now();
    this.set({ kind: "starting", owner });
    try {
      // 토큰과 마이크를 함께 — 마이크 허락을 기다리는 사이 토큰이 온다
      const authP = api.dictate();
      authP.catch(() => {});
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (run !== this.run) return void stream.getTracks().forEach((t) => t.stop());
      this.stream = stream;
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      let ctx: AudioContext;
      try {
        ctx = new Ctx({ sampleRate: MIC_RATE });
      } catch {
        ctx = new Ctx();
      }
      this.ctx = ctx;
      await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 1500))]);
      if (run !== this.run) return;
      this.resampler = new Resampler(ctx.sampleRate);
      const src = ctx.createMediaStreamSource(stream);
      const node = ctx.createScriptProcessor(ctx.sampleRate > 24_000 ? 4096 : 2048, 1, 1);
      node.onaudioprocess = (e) => this.onAudio(e.inputBuffer.getChannelData(0));
      const mute = ctx.createGain();
      mute.gain.value = 0;
      src.connect(node);
      node.connect(mute);
      mute.connect(ctx.destination);
      this.node = node;
      stream.getAudioTracks()[0]?.addEventListener("ended", () => this.fail("마이크가 꺼졌습니다."));
      document.addEventListener("visibilitychange", this.onVisible);
      this.set({ kind: "on", owner, since: Date.now() });
      this.idle = setInterval(() => {
        if (this.state.kind === "on" && Date.now() - this.lastAt > (this.opts.idleMs ?? SILENCE_MS)) {
          this.h?.onIdle?.();
          this.stop();
        }
      }, 1000);
      const auth = await authP;
      if (run !== this.run) return;
      this.connect(auth, run);
    } catch (e) {
      if (run !== this.run) return;
      this.fail(e instanceof ConflictError ? e.message : e instanceof NotFoundError ? "OTTO 가 아직 받아쓰기를 모릅니다(OTTO 서버를 새로 시작해야 합니다)." : micErrorText(e));
    }
  }

  private connect(auth: { token: string; path: string }, run: number) {
    const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${auth.path}`;
    const ws = new WebSocket(url);
    ws.binaryType = "arraybuffer";
    this.ws = ws;
    ws.onopen = () => {
      if (run !== this.run && this.state.kind !== "finishing") return;
      ws.send(JSON.stringify({ t: "hello", token: auth.token }));
      // core 가 Soniox 가 열릴 때까지 모아 두므로 hello 뒤 바로 보낸다
      this.sending = true;
      for (const b of this.pre) ws.send(b);
      this.pre = [];
      this.preBytes = 0;
      if (this.state.kind === "finishing") ws.send(JSON.stringify({ t: "stop" }));
    };
    ws.onmessage = (ev) => {
      if (typeof ev.data !== "string") return;
      let m: { t?: string; final?: string; partial?: string; message?: string; text?: string };
      try {
        m = JSON.parse(ev.data) as typeof m;
      } catch {
        return;
      }
      if (m.t === "utterance") {
        if (m.text) {
          this.lastAt = Date.now();
          this.h?.onUtterance?.(m.text);
        }
        return;
      }
      if (this.ws !== ws) {
        // 물러나는 연결: 남은 마디만 받고 닫는다
        if (m.t === "done") ws.close(1000);
        return;
      }
      if (m.t === "ready") this.renews = 0;
      else if (m.t === "limit" && this.opts.keep) this.renew(run, ws);
      else if (m.t === "text" || m.t === "done") {
        const all = (m.final ?? "") + (m.partial ?? "");
        if (all !== this.lastText) {
          this.lastText = all;
          this.lastAt = Date.now();
        }
        this.h?.onText(m.final ?? "", m.t === "done" ? "" : (m.partial ?? ""));
        if (m.t === "done") {
          if (this.opts.keep && this.state.kind === "on") this.renew(run, ws);
          else this.finish();
        }
      } else if (m.t === "error" && m.message) this.h?.onError?.(m.message);
    };
    ws.onclose = (ev) => {
      this.retiring.delete(ws);
      if (this.ws !== ws) return;
      if (this.state.kind === "off") return;
      if (ev.code === 4001 || ev.code === 4003) return this.fail("받아쓰기 연결을 열지 못했습니다. 다시 눌러 주세요.");
      if (this.state.kind === "finishing") return this.finish();
      if (this.opts.keep && this.state.kind === "on" && ev.code !== 4029) return this.renew(run, ws);
      this.fail("받아쓰기 연결이 끊겼습니다.");
    };
  }

  /**
   * 계속 듣기: 지금 연결을 물러나게 하고(남은 마디는 그쪽에서 계속 받는다) 새 토큰으로 다시 붙는다.
   * 그사이 소리는 pre 에 모았다가 새 연결이 열리면 보낸다. ready 없이 MAX_RENEW 번 넘게 잇달면 멈춘다.
   */
  private renew(run: number, from: WebSocket) {
    if (run !== this.run || this.state.kind !== "on" || this.ws !== from) return;
    if (++this.renews > MAX_RENEW) return this.fail("받아쓰기 연결이 자꾸 끊깁니다. 잠시 뒤 다시 켜 주세요.");
    this.sending = false;
    this.ws = null;
    if (from.readyState <= WebSocket.OPEN) this.retiring.add(from);
    api.dictate().then(
      (auth) => {
        if (run === this.run && this.state.kind === "on") this.connect(auth, run);
      },
      (e: unknown) => {
        if (run === this.run) this.fail(e instanceof ConflictError ? e.message : "받아쓰기 연결을 다시 열지 못했습니다.");
      },
    );
  }

  private onAudio(f: Float32Array) {
    if (this.state.kind !== "on" || !this.resampler) return;
    const b = floatToPcm16(this.resampler.push(f)) as Uint8Array<ArrayBuffer>;
    if (this.sending && this.ws?.readyState === WebSocket.OPEN) this.ws.send(b);
    else if (this.preBytes + b.length <= PRE_BYTES) {
      this.pre.push(b);
      this.preBytes += b.length;
    }
  }

  private onVisible = () => {
    if (document.visibilityState === "hidden") this.stop();
  };

  /** 말 끝(단추를 다시 누름): 마이크를 끄고, 남은 글을 받고 닫는다 */
  stop(): void {
    const s = this.state;
    if (s.kind === "off" || s.kind === "finishing") return;
    this.stopMic();
    if (s.kind === "starting" && !this.ws) {
      // 아직 마이크·토큰을 기다리는 중 — 보낸 것이 없다
      this.run++;
      return this.finish();
    }
    this.set({ kind: "finishing", owner: s.owner });
    if (this.ws?.readyState === WebSocket.OPEN && this.sending) this.ws.send(JSON.stringify({ t: "stop" }));
    this.doneTimer = setTimeout(() => this.finish(), DONE_WAIT_MS);
  }

  /** 바로 끄기(남은 글을 받지 않는다 — 보냈거나 화면을 떠남) */
  cancel(): void {
    if (this.state.kind !== "off") this.finish();
  }

  private fail(message: string) {
    const h = this.h;
    this.finish();
    h?.onError?.(message);
  }

  private stopMic() {
    document.removeEventListener("visibilitychange", this.onVisible);
    if (this.idle) clearInterval(this.idle);
    this.idle = null;
    if (this.node) this.node.onaudioprocess = null;
    try {
      this.node?.disconnect();
    } catch {
      /* 이미 끊김 */
    }
    this.node = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
  }

  private finish() {
    this.run++;
    this.stopMic();
    if (this.doneTimer) clearTimeout(this.doneTimer);
    this.doneTimer = null;
    const ws = this.ws;
    this.ws = null;
    this.sending = false;
    this.pre = [];
    this.preBytes = 0;
    if (ws && ws.readyState <= WebSocket.OPEN) ws.close(1000);
    for (const r of this.retiring) if (r.readyState <= WebSocket.OPEN) r.close(1000);
    this.retiring.clear();
    this.opts = {};
    const h = this.h;
    this.h = null;
    if (this.state.kind !== "off") this.set({ kind: "off" });
    h?.onEnd?.();
  }
}

export const dictation = new Dictation();
