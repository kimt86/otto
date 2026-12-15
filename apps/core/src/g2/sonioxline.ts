// 기기 하나의 Soniox 자막 줄(상시 청취 ①②, Omi 참고 설계): 말소리일 때만 Soniox 연결을 열고(요금이 "스트림 길이 전체"라서),
// 조용하면 닫는다. 말 시작 직전 PRE_ROLL_MS 를 함께 보내 첫 음절이 잘리지 않게, 마지막 말 뒤 HANGOVER_MS 까지는 계속 보낸다.
//   - 말인지: 기본은 Segmenter(소리 크기, 150Hz 아래 걸러 낸 소리로). Silero(silero.ts)는 "판단만 기록"(shadow, vadshadow.ts)으로 붙여
//     놓칠 말이 없는지 본 뒤 "silero"(Silero 로 여닫음)로 바꾼다 — OTTO_G2_VAD.
//   - Soniox 로는 걸러 내지 않은 원래 소리를 보낸다(Omi: STT 앞에 잡음 제거를 끼우지 말 것).
//   - 중간 결과(비확정 토큰)는 중간 자막, 말끝(<end>)·끝냄에서 확정 자막. 시각은 스트림 시작(녹음 시각) + 토큰 start_ms — 연결 안에선 소리를 이어 보낸다.
//   - 연결이 계속 실패하면(키·잔액 오류는 바로) FALLBACK_MS 동안 Qwen3 롤링 자막으로.
//   - 번역을 켠 연결이면 Soniox 번역문을 자막과 따로 알린다(hooks.translation): 말하는 중엔 지금까지의 번역(final:false),
//     문장 확정 때 그 문장의 번역(final:true — 번역이 없으면 ko ""). 자막 글에는 번역이 섞이지 않는다(soniox.ts TokenAssembler).
// 2026-10-19 같은 녹음 비교: 강연·사무실·걷는 중 모두 Qwen3·whisper 보다 크게 정확(화자 구분까지) — 모모 D-14.
// 소리가 끊겼다 이어질 때(2026-10-29, research/2026-10-29-자막-성능/보고.md 「고치는 법」 2): KEEP_GAP_MS 안이면 연결을 그대로 두고
//   빈 시간만큼 무음(0 샘플)을 채워 보낸다 — 연결 안에서 보낸 샘플 수 = 녹음 시각으로 흐른 시간(Soniox 토큰 시각 = 실제 시각).
//   예전엔 2초 넘게 끊길 때마다 닫고 다시 열어, 끊김 구간(약 2초 끊김 → 1~2초 소리 되풀이)에서 0.8초짜리 차가운 연결이 줄줄이 생겼고
//   그 조각에서 한국어가 영어로 잡히거나 없는 말이 지어졌다(끊김 뒤 10초 안 확정의 en 36.6%, 끊김 없을 때 3.6%).
//   끊긴 시간은 「조용함」으로 치지 않는다(뒤 4초 닫기는 받은 소리 기준). KEEP_GAP_MS 를 넘으면 예전처럼 닫는다.
import type { Caption } from "./captions.ts";
import { HighPass } from "./filter.ts";
import { AudioRing } from "./rolling.ts";
import { RATE, Segmenter, type GateOptions } from "./segmenter.ts";
import type { Region } from "./silero.ts";
import { isTranslationToken, mainSpeaker, speakerText, TokenAssembler, tokensText, type Sentence, type SonioxError, type SonioxToken } from "./soniox.ts";
import { VadShadow, type ShadowEvent } from "./vadshadow.ts";

const PRE_ROLL_MS = 500;
const HANGOVER_MS = 4000;
const FAIL_WINDOW_MS = 60_000;
const FAILS_TO_FALLBACK = 3;
const FALLBACK_MS = 10 * 60_000;
/** 소리가 이만큼 안에서 다시 이어지면 연결을 닫지 않고 빈 곳을 무음으로 채운다(Soniox keepalive 한도 20초 안) */
export const KEEP_GAP_MS = 10_000;
/** 이보다 크게 시각이 튀면 필터 상태를 새로(예전 「끊겼다 이어짐」 기준) */
const JUMP_MS = 2000;

const msOf = (samples: number) => (samples / RATE) * 1000;

/** Soniox 연결 하나(시험에서 바꿔 끼울 수 있게 모양만) */
export interface SttStream {
  open(): Promise<void>;
  send(pcm: Buffer): void;
  end(): void;
  close(): void;
}

export interface SttCallbacks {
  onTokens: (tokens: SonioxToken[]) => void;
  onError: (e: SonioxError) => void;
  /** code: WebSocket 닫힘 번호(소켓이 닫혀서 끝났을 때만) */
  onClose: (code?: number) => void;
}

export type SttFactory = (cb: SttCallbacks) => SttStream;

/**
 * 연결 하나의 상태. 연결을 닫아도(end) Soniox 는 남은 확정 결과를 잠시 더 보낸다 — 그 사이 새 연결이 열려도 섞이지 않게 연결마다 따로 둔다
 * (2026-10-19: 함께 쓰다가 닫힌 연결의 늦은 확정이 새 연결 상태에 섞여 "네. 아, 네. 그, 보시면 제가…"가 통째로 사라졌다).
 */
interface StreamCtx {
  s: SttStream | null;
  asm: TokenAssembler;
  /** 이 연결에 보낸 소리의 시작(녹음 시각) — 토큰 start_ms 의 기준 */
  from: number;
  sentUntil: number;
  /** 지금 문장의 자막 번호 */
  id: number;
  lastPartial: string;
  /** 지금 문장에 마지막으로 알린 번역(말하는 중) */
  lastKo: string;
  closed: boolean;
  /** 연결 번호 */
  no: number;
  /** 이 연결에 소리 대신 채워 보낸 무음(ms) — 끊긴 곳·링 앞 */
  fillMs: number;
  /** ko·en 아닌 말을 기록에 남긴 자막 번호(문장마다 한 번) */
  otherLangId?: number;
}

/** 말소리 판별(SileroStream) — 시험에서 바꿔 끼울 수 있게 모양만 */
export interface VadStream {
  push(pcm: Int16Array, at: number): void;
  flush(): void;
  readonly isSpeaking: boolean;
  readonly speechStartAt: number;
  readonly lastSpeechAt: number;
  readonly processedUntil: number;
}

/** Silero 를 어떻게 쓸지: shadow = 판단만 기록(여닫기는 소리 크기), silero = Silero 로 여닫음 */
export interface VadOptions {
  make: (onRegion: (r: Region) => void) => VadStream;
  mode: "shadow" | "silero";
}

/** Soniox 번역문 하나(자막 번호에 붙는다). final: 문장 확정 때 한 번(번역 없으면 ko ""), 아니면 말하는 중 지금까지의 번역 */
export interface SonioxDraft {
  id: number;
  at: string;
  /** 원문 자막 글 */
  text: string;
  ko: string;
  final: boolean;
}

/** 자막 줄이 바깥에 알리는 것 */
export interface SonioxLineHooks {
  emit: (c: Caption) => void;
  /** Soniox 번역문(번역을 켠 연결) — 확정 자막을 알린 바로 뒤에 그 문장 것이 온다 */
  translation?: (d: SonioxDraft) => void;
  /** 연결 하나가 끝남: 보낸 소리 길이(ms, 채운 무음 포함 — 요금·하루 비율 기록)와 그중 채운 무음(ms) */
  usage?: (ms: number, fillMs: number) => void;
  log?: (m: string) => void;
  /** 판단만 기록하는 모드의 결과(vadshadow.ts) */
  shadow?: (e: ShadowEvent) => void;
}

/** push·flush 만 있으면 된다(RollingLine) */
export interface LineLike {
  push(pcm: Int16Array, at: number): void;
  flush(): void;
}

export class SonioxLine {
  private readonly seg: Segmenter;
  private readonly hp = new HighPass(150);
  private readonly ring = new AudioRing();
  /**
   * 앞 연결들이 이미 보낸 소리의 끝(녹음 시각) — 새 연결은 이 앞을 다시 보내지 않는다.
   * 2026-10-27 사용자 「번역모드가 켜진 후 계속 번역모드」: 소리가 2초 넘게 끊겼다 이어질 때마다(폰이 2~3초마다 몰아 보냄) 연결을 닫고 다시 열면서
   * 말 시작(그대로 「말하는 중」)부터 다시 보내 같은 말이 연결마다 또 받아써졌다(「응.」 6번, 영어 한마디 → 번역이 끝없이) — 연결 82~91, 20초.
   */
  private sentEnd = 0;
  /** 지금 소리를 보내는 연결(닫는 중인 연결은 여기 없다) */
  private cur: StreamCtx | null = null;
  private opening = false;
  private audioEnd = 0;
  /** 마지막으로 길게 끊긴(KEEP_GAP_MS 넘음) 뒤 첫 소리 — 새 연결은 이 앞을 보내지 않는다(빈 곳을 무음으로 채우지 않게) */
  private cutAt = 0;
  /** 끊긴 구간(녹음 시각) — 「조용함」 시간에서 뺀다 */
  private holes: { from: number; to: number }[] = [];
  private lastSpeech = 0;
  private nextId = 1;
  private nextStream = 1;
  private fails: number[] = [];
  private fallbackUntil = 0;
  private readonly factory: SttFactory;
  private readonly fallback: LineLike | null;
  private readonly hooks: SonioxLineHooks;
  private readonly now: () => number;
  private readonly vad: VadStream | null;
  /** Silero 로 여닫는가(아니면 소리 크기) */
  private readonly vadActive: boolean;
  private readonly shadow: VadShadow | null;

  constructor(factory: SttFactory, fallback: LineLike | null, hooks: SonioxLineHooks, opts: { now?: () => number; vad?: VadOptions; gate?: GateOptions } = {}) {
    this.seg = new Segmenter(opts.gate);
    this.factory = factory;
    this.fallback = fallback;
    this.hooks = hooks;
    this.now = opts.now ?? Date.now;
    const shadowHook = hooks.shadow;
    this.vadActive = opts.vad?.mode === "silero";
    this.shadow = opts.vad && !this.vadActive && shadowHook ? new VadShadow(shadowHook, PRE_ROLL_MS, HANGOVER_MS) : null;
    this.vad = opts.vad ? opts.vad.make((r) => this.shadow?.region(r)) : null;
  }

  get usingFallback(): boolean {
    return !!this.fallback && this.now() < this.fallbackUntil;
  }

  push(pcm: Int16Array, at: number): void {
    if (this.usingFallback) {
      this.fallback!.push(pcm, at);
      return;
    }
    // 소리가 끊겼다 이어짐: KEEP_GAP_MS 안이면 연결은 그대로(빈 곳은 sendUpTo 가 무음으로), 넘거나 시각이 거꾸로 튀면 예전처럼 닫는다
    const jump = this.audioEnd ? at - this.audioEnd : 0;
    if (jump > KEEP_GAP_MS || jump < -JUMP_MS) {
      this.hp.reset();
      this.closeStream();
      this.cutAt = at;
    } else if (jump > JUMP_MS) this.hp.reset();
    if (jump > 1 && jump <= KEEP_GAP_MS) {
      this.holes.push({ from: this.audioEnd, to: at });
      this.holes = this.holes.filter((h) => h.to > at - 60_000);
    }
    this.ring.push(pcm, at);
    this.audioEnd = at + msOf(pcm.length);
    this.vad?.push(pcm, at);
    for (const c of this.seg.push(this.hp.process(pcm), at)) this.lastSpeech = Math.max(this.lastSpeech, c.at + msOf(c.pcm.length));
    if (this.seg.isSpeaking) this.lastSpeech = this.audioEnd;
    const speaking = this.vadActive && this.vad ? this.vadSpeaking(this.vad) : this.seg.isSpeaking || this.quietMs(this.lastSpeech, this.audioEnd) < HANGOVER_MS;
    const heard = this.vadActive && this.vad ? this.vad.lastSpeechAt > 0 : this.lastSpeech > 0;
    if (speaking && !this.cur && !this.opening && heard) void this.openStream();
    if (this.cur) {
      this.sendUpTo(this.cur, this.audioEnd);
      if (!speaking) this.closeStream();
    }
    if (this.shadow && this.vad) {
      if (this.cur) this.shadow.sentRange(this.cur.from, this.cur.sentUntil);
      this.shadow.tick(this.vad.processedUntil, this.vad.isSpeaking ? this.vad.speechStartAt : null);
    }
  }

  /** Silero 로 여닫을 때: 말하는 중이거나 마지막 말 뒤 HANGOVER_MS 안(판단이 끝난 곳 기준 — 판단은 조금 뒤따라온다) */
  private vadSpeaking(v: VadStream): boolean {
    return v.isSpeaking || (v.lastSpeechAt > 0 && this.quietMs(v.lastSpeechAt, v.processedUntil) < HANGOVER_MS);
  }

  /** from~to 중 소리가 실제로 온 시간(끊긴 구간을 뺌) — 끊긴 시간은 조용했는지 모르니 「뒤 4초」에 넣지 않는다 */
  private quietMs(from: number, to: number): number {
    let ms = to - from;
    for (const h of this.holes) ms -= Math.max(0, Math.min(h.to, to) - Math.max(h.from, from));
    return ms;
  }

  flush(): void {
    if (this.usingFallback) this.fallback!.flush();
    this.closeStream();
    this.vad?.flush();
  }

  private async openStream(): Promise<void> {
    this.opening = true;
    // 말 시작 직전부터(첫 음절이 잘리지 않게). 열리는 동안 들어온 소리도 링에 있으니 이어서 보낸다
    // 끊긴 구간 안에서 시작하면 그다음 소리부터(연결 시각 = 보낸 첫 소리 — 토큰 시각이 밀리지 않게)
    // 길게 끊긴 곳(cutAt) 앞은 보내지 않는다 — 그 사이를 무음으로 채우면 KEEP_GAP_MS 넘는 무음이 나간다
    const from = this.ring.startAtOrAfter(Math.max(this.speechStart() - PRE_ROLL_MS, this.audioEnd - 30_000, this.sentEnd, this.cutAt));
    const ctx: StreamCtx = { s: null, asm: new TokenAssembler(), from, sentUntil: from, id: this.nextId++, lastPartial: "", lastKo: "", closed: false, no: this.nextStream++, fillMs: 0 };
    const s = this.factory({
      onTokens: (ts) => this.onTokens(ctx, ts),
      onError: (e) => this.onError(e),
      onClose: (code) => this.onClose(ctx, code),
    });
    ctx.s = s;
    try {
      await s.open();
    } catch {
      this.opening = false;
      ctx.closed = true;
      this.fail();
      return;
    }
    this.opening = false;
    // 여는 동안 길게 끊겼으면 그 뒤부터(아직 아무것도 안 보냈으니 기준 시각을 옮겨도 된다)
    if (ctx.from < this.cutAt) ctx.from = ctx.sentUntil = this.ring.startAtOrAfter(this.cutAt);
    this.cur = ctx;
    this.sendUpTo(ctx, this.audioEnd);
  }

  /** 지금 말 덩어리가 시작된 곳(Segmenter 기준). 이미 끝난 말이면 그 끝 1초 전 */
  private speechStart(): number {
    if (this.vadActive && this.vad) return this.vad.isSpeaking ? this.vad.speechStartAt : this.vad.lastSpeechAt - 1000;
    return this.seg.isSpeaking ? this.seg.speechStartAt : this.lastSpeech - 1000;
  }

  private sendUpTo(ctx: StreamCtx, to: number): void {
    if (!ctx.s || to <= ctx.sentUntil) return;
    // 연결 시작(ctx.from)부터 샘플 칸을 세어, 빈 곳은 무음으로 — 보낸 샘플 수가 녹음 시각과 늘 맞는다
    const { pcm, filled } = this.ring.extractFilled(ctx.from, ctx.sentUntil, to);
    if (!pcm.length) return;
    ctx.s.send(Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength));
    ctx.fillMs += msOf(filled);
    // 보낸 곳 = to(시각). 보낸 길이로 더하면 사이에 끊긴 구간이 있을 때 시각보다 뒤처져 같은 소리를 또 보냈다(2026-10-27)
    ctx.sentUntil = to;
  }

  private closeStream(): void {
    const ctx = this.cur;
    if (!ctx?.s) return;
    this.cur = null;
    this.sentEnd = Math.max(this.sentEnd, ctx.sentUntil);
    this.shadow?.sentRange(ctx.from, ctx.sentUntil);
    const s = ctx.s;
    // 소리 끝 → 서버가 남은 걸 확정하고 finished 로 닫는다(onClose). 그 사이 오는 확정은 이 연결(ctx)로
    s.end();
    this.hooks.usage?.(Math.round(ctx.sentUntil - ctx.from), Math.round(ctx.fillMs));
    setTimeout(() => s.close(), 8000).unref?.();
  }

  private onTokens(ctx: StreamCtx, ts: SonioxToken[]): void {
    // ko·en 아닌 말(일본어 등)이 오면 문장마다 한 번 기록(11-05 — 일본어 번역 안 됨을 다음에 잡으려고, 부분 자막은 따로 안 남으므로)
    const other = ts.find((t) => !isTranslationToken(t) && t.language && t.language !== "ko" && t.language !== "en" && t.text.trim());
    if (other && ctx.otherLangId !== ctx.id) {
      ctx.otherLangId = ctx.id;
      this.hooks.log?.(`Soniox ko·en 아닌 말 lang ${other.language}(연결 ${ctx.no}·자막 ${ctx.id}): ${other.text.trim().slice(0, 20)}`);
    }
    for (const seg of ctx.asm.push(ts)) this.emitFinal(ctx, seg);
    const cur = ctx.asm.current;
    const text = speakerText(cur);
    const at = new Date(ctx.from + (cur[0]?.start_ms ?? 0)).toISOString();
    if (text && text !== ctx.lastPartial) {
      ctx.lastPartial = text;
      const speaker = cur.find((t) => t.speaker)?.speaker;
      this.hooks.emit({
        id: ctx.id,
        at,
        text,
        final: false,
        lagMs: this.lagOf(cur, ctx.from),
        stream: ctx.no,
        ...(speaker ? { speaker } : {}),
      });
    }
    const ko = ctx.asm.currentKo;
    if (this.hooks.translation && ko && ko !== ctx.lastKo && ctx.lastPartial) {
      ctx.lastKo = ko;
      this.hooks.translation({ id: ctx.id, at, text: ctx.lastPartial, ko, final: false });
    }
    const dropped = ctx.asm.takeDropped();
    if (dropped) this.hooks.log?.(`Soniox 번역 ${dropped}자를 붙일 문장이 없어 버림(연결 ${ctx.no})`);
  }

  private emitFinal(ctx: StreamCtx, sentence: Sentence): void {
    const seg = sentence.tokens;
    this.shadow?.finalTokens(ctx.from, seg);
    const text = tokensText(seg);
    const speaker = mainSpeaker(seg);
    const lang = seg.find((t) => t.language)?.language;
    this.hooks.emit({
      id: ctx.id,
      at: new Date(ctx.from + (seg[0]?.start_ms ?? 0)).toISOString(),
      text,
      final: true,
      lagMs: this.lagOf(seg, ctx.from),
      stream: ctx.no,
      ...(seg.at(-1)?.end_ms !== undefined ? { endAt: new Date(ctx.from + seg.at(-1)!.end_ms!).toISOString() } : {}),
      ...(speaker ? { speaker } : {}),
      ...(lang ? { lang } : {}),
    });
    if (this.hooks.translation && text) this.hooks.translation({ id: ctx.id, at: new Date(ctx.from + (seg[0]?.start_ms ?? 0)).toISOString(), text, ko: sentence.ko, final: true });
    ctx.id = this.nextId++;
    ctx.lastPartial = "";
    ctx.lastKo = "";
  }

  /** 말이 끝난 때부터 지금까지 */
  private lagOf(ts: SonioxToken[], base: number): number {
    const end = ts.at(-1)?.end_ms;
    return end === undefined ? 0 : Math.round(this.now() - (base + end));
  }

  private onClose(ctx: StreamCtx, code?: number): void {
    if (ctx.closed) return;
    ctx.closed = true;
    // 우리가 닫지 않았는데(closeStream 은 cur 를 먼저 비운다) 닫힘 — 2026-11-26: 몇 번이나 끊기는지 몰라 Soniox stream reconnect
    // (enable_reconnect)를 붙일지 못 정했다. 이 줄이 잦으면 붙인다(오류 응답이 있었으면 그 줄이 「Soniox 오류」로 바로 앞에 있다)
    if (this.cur === ctx) this.hooks.log?.(`Soniox 연결 ${ctx.no} 이 중간에 닫힘(code ${code ?? "-"}, ${((ctx.sentUntil - ctx.from) / 1000).toFixed(1)}초 보낸 뒤)`);
    const rest = ctx.asm.drain();
    if (rest) this.emitFinal(ctx, rest);
    else if (ctx.lastPartial) {
      // 확정 없이 끝남: 화면의 중간 자막을 지운다
      this.hooks.emit({ id: ctx.id, at: new Date(ctx.from).toISOString(), text: "", final: true });
      ctx.lastPartial = "";
      ctx.lastKo = "";
    }
    if (this.cur === ctx) this.cur = null;
  }

  private onError(e: SonioxError): void {
    this.hooks.log?.(`Soniox 오류 ${e.code ?? ""} ${e.message}`);
    // 키·잔액·권한 오류는 다시 해도 안 된다 → 바로 대체
    if (e.code === 401 || e.code === 402 || e.code === 403) this.fallbackUntil = this.now() + FALLBACK_MS;
    else this.fail();
  }

  private fail(): void {
    const t = this.now();
    this.fails = [...this.fails.filter((x) => t - x < FAIL_WINDOW_MS), t];
    if (this.fails.length >= FAILS_TO_FALLBACK) {
      this.fallbackUntil = t + FALLBACK_MS;
      this.fails = [];
      this.hooks.log?.(`Soniox 가 ${FAILS_TO_FALLBACK}번 실패 — ${FALLBACK_MS / 60_000}분 동안 맥북 Qwen3 로`);
    }
  }
}
