// G2 소리 → 말 덩어리(순수 계산). 자막을 바로바로 띄우려고, 말하는 동안에는 0.6초마다 "지금까지"를 받아쓰게 하고(partial),
// 말이 0.5초 넘게 멈추거나 12초가 되면 그 덩어리를 끝내 확정한다(final).
// 받아쓰기 한 번은 0.2초 안팎이라(-ac 640, 2026-10-19 실측) 간격을 줄여도 밀리지 않는다. 처음엔 1.5초·0.7초 — "자막이 느리다"(사용자).
// 확정은 0.9초 쉼까지 기다린다: 0.5초로 줄였더니 문장이 2~3초 조각으로 잘려 앞뒤 맥락이 없어 틀린 말이 늘었다("정확도가 떨어졌다", 사용자).
// 중간 자막이 먼저 보이니 확정이 0.4초 늦어도 체감은 같다.
// 말인지는 소리 크기(RMS)로 본다. 주변 소음 수준을 계속 재서 그보다 확실히 클 때만 말로 본다.
// (Silero VAD 는 G2 소리가 작아 말을 하나도 못 찾았다 — 2026-10-19 실측: 배경 ~450, 말 1,000~6,000)
// 기준을 낮춤(2026-10-20, "소리가 많이 걸러진다" — 사용자): 소음의 2.2배·900 → 1.6배·500, 짧은 덩어리 300 → 200ms.
// 오늘 녹음 3개(31~38분)를 다시 돌려 Silero 말 구간과 맞대 보니 옛 기준은 조용한 녹음에서 말의 40~59% 를 안 보냈고,
// 1.6배·500 은 0.7~4.9%. 1.5배 아래로 내리면 녹음의 76~91% 를 보내 잡음까지 다 연다 — 그래서 1.6배에서 멈춤. 모모 D-14

export const RATE = 16_000;
const WINDOW = 1600; // 0.1초
/** 말이 멈췄다고 보는 시간 */
export const HANG_MS = 900;
/** 한 덩어리 최대 길이 */
export const MAX_MS = 15_000;
/** 말하는 중 중간 받아쓰기 간격 */
export const PARTIAL_EVERY_MS = 600;
const LOUD_RATIO_DEFAULT = 1.6;
const LOUD_MIN_DEFAULT = 500;
const MIN_LOUD_MS_DEFAULT = 200;
// 말로 보는 기준(1단계 거르기) — 환경변수로 조정한다(.env.example). 숫자가 아니면 기본값.
const envNum = (name: string, def: number) => {
  const v = Number(process.env[name]);
  return process.env[name] && Number.isFinite(v) ? v : def;
};
/** 창 소리 크기가 주변 소음의 이 배수를 넘어야 말 — OTTO_G2_LOUD_RATIO */
export const LOUD_RATIO = envNum("OTTO_G2_LOUD_RATIO", LOUD_RATIO_DEFAULT);
/** 그리고 이 크기(150Hz 아래를 걸러 낸 RMS)를 넘어야 말 — OTTO_G2_LOUD_MIN */
export const LOUD_MIN = envNum("OTTO_G2_LOUD_MIN", LOUD_MIN_DEFAULT);
/** 큰 소리가 이보다 짧은 덩어리는 버린다(헛기침·잡음) — OTTO_G2_MIN_LOUD_MS */
export const MIN_LOUD_MS = envNum("OTTO_G2_MIN_LOUD_MS", MIN_LOUD_MS_DEFAULT);

/** 기준을 기기마다 다르게(없는 칸은 기본값). floor: 켤 때의 주변 소음 짐작 */
export interface GateOptions {
  loudRatio?: number;
  loudMin?: number;
  floor?: number;
}
/**
 * Omi: 안경보다 소리가 훨씬 작다(2026-12-15 하루 녹음 86분 실측 — 조용할 때 60~75, 작은 말은 500 을 잘 못 넘음).
 * 같은 녹음을 다시 돌려 Silero 말 구간(73초)과 맞대 보니 500·1.6배는 13.3초를 놓치고 250·1.8배는 0.8초. 보내는 소리는 37.7 → 45.3분.
 */
export const OMI_GATE: GateOptions = { loudMin: 250, loudRatio: 1.8, floor: 100 };

export interface Chunk {
  /** 덩어리 번호(같은 덩어리의 partial·final 은 같은 번호) */
  id: number;
  /** 덩어리 시작 시각(녹음 시각, ms) */
  at: number;
  pcm: Int16Array;
  final: boolean;
  /** 이 덩어리에서 소리가 큰(말) 시간 */
  loudMs: number;
}

const rms = (s: Int16Array, from: number, to: number) => {
  let sum = 0;
  for (let i = from; i < to; i++) sum += s[i]! * s[i]!;
  return Math.sqrt(sum / Math.max(1, to - from));
};

export class Segmenter {
  private readonly hangMs: number;
  private readonly maxMs: number;
  private readonly loudRatio: number;
  private readonly loudMin: number;
  private readonly minLoudMs: number;

  /** 기본은 위의 HANG_MS·MAX_MS·LOUD_RATIO·LOUD_MIN·MIN_LOUD_MS. 설정 비교(되돌려 듣기)용으로 바꿀 수 있다. */
  constructor(o: { hangMs?: number; maxMs?: number; loudRatio?: number; loudMin?: number; minLoudMs?: number; floor?: number } = {}) {
    this.hangMs = o.hangMs ?? HANG_MS;
    this.maxMs = o.maxMs ?? MAX_MS;
    this.loudRatio = o.loudRatio ?? LOUD_RATIO;
    this.loudMin = o.loudMin ?? LOUD_MIN;
    this.minLoudMs = o.minLoudMs ?? MIN_LOUD_MS;
    this.floor = o.floor ?? 500;
  }

  private floor: number;
  private carry: Int16Array = new Int16Array(0);
  private carryAt = 0;
  private buf: Int16Array[] = [];
  private bufLen = 0;
  private startAt = 0;
  private silentMs = 0;
  private sincePartialMs = 0;
  private loudMs = 0;
  private nextId = 1;
  private speaking = false;

  /** 지금 말 덩어리가 시작된 녹음 시각(말하는 중일 때) */
  get speechStartAt(): number {
    return this.startAt;
  }

  /** 지금 말하는 중인가(말 덩어리가 열려 있음) */
  get isSpeaking(): boolean {
    return this.speaking;
  }

  /** 지금 주변 소음 수준(디버그용) */
  get noise(): number {
    return this.floor;
  }

  /** PCM 조각 하나(녹음 시각 at). 만들어진 덩어리들을 돌려준다. */
  push(pcm: Int16Array, at: number): Chunk[] {
    const out: Chunk[] = [];
    let data = pcm;
    let dataAt = at;
    // 남겨 둔 조각과 시각이 이어지지 않으면(다시 연결됨·끊김) 버린다 — 이어 붙이면 그 뒤 모든 시각이 옛 시각으로 밀린다
    // (2026-10-19: 다시 붙은 뒤 자막 시각·지연이 43초씩 어긋남)
    if (this.carry.length && Math.abs(at - (this.carryAt + (this.carry.length / RATE) * 1000)) > 500) {
      this.carry = new Int16Array(0);
      if (this.speaking) {
        const c = this.finish();
        if (c) out.push(c);
      }
    }
    if (this.carry.length) {
      const merged = new Int16Array(this.carry.length + pcm.length);
      merged.set(this.carry);
      merged.set(pcm, this.carry.length);
      data = merged;
      dataAt = this.carryAt;
    }
    let i = 0;
    for (; i + WINDOW <= data.length; i += WINDOW) {
      const level = rms(data, i, i + WINDOW);
      const loud = level > Math.max(this.floor * this.loudRatio, this.loudMin);
      // 소음 수준: 조용한 창으로만 천천히 따라간다
      if (!loud) this.floor = this.floor * 0.95 + level * 0.05;
      const win = data.subarray(i, i + WINDOW);
      const winAt = dataAt + (i / RATE) * 1000;
      if (!this.speaking) {
        if (!loud) continue;
        this.speaking = true;
        this.buf = [];
        this.bufLen = 0;
        this.startAt = winAt;
        this.silentMs = 0;
        this.sincePartialMs = 0;
        this.loudMs = 0;
      }
      this.buf.push(win);
      this.bufLen += win.length;
      this.silentMs = loud ? 0 : this.silentMs + 100;
      if (loud) this.loudMs += 100;
      this.sincePartialMs += 100;
      const len = (this.bufLen / RATE) * 1000;
      if (this.silentMs >= this.hangMs || len >= this.maxMs) {
        const c = this.finish();
        if (c) out.push(c);
      } else if (this.sincePartialMs >= PARTIAL_EVERY_MS) {
        this.sincePartialMs = 0;
        out.push({ id: this.nextId, at: this.startAt, pcm: this.joined(), final: false, loudMs: this.loudMs });
      }
    }
    this.carry = data.slice(i);
    this.carryAt = dataAt + (i / RATE) * 1000;
    return out;
  }

  /** 소리가 끊겼을 때(연결이 끊김 등) 하던 말을 확정한다 */
  flush(): Chunk | null {
    return this.speaking ? this.finish() : null;
  }

  private finish(): Chunk | null {
    this.speaking = false;
    // 끝의 조용한 꼬리는 덜어 낸다(받아쓰기가 빈 곳을 지어내지 않게)
    const tail = Math.min(this.buf.length - 1, Math.floor(this.silentMs / 100) - 2);
    if (tail > 0) {
      for (let k = 0; k < tail; k++) this.bufLen -= this.buf.pop()!.length;
    }
    const id = this.nextId++;
    if (this.loudMs < this.minLoudMs) return null;
    return { id, at: this.startAt, pcm: this.joined(), final: true, loudMs: this.loudMs };
  }

  private joined(): Int16Array {
    const out = new Int16Array(this.bufLen);
    let o = 0;
    for (const b of this.buf) {
      out.set(b, o);
      o += b.length;
    }
    return out;
  }
}

/**
 * 받아쓰기 결과 다듬기: Whisper 가 조용한 곳에서 지어내는 말(유튜브 끝인사 등)을 버리고, 같은 말이 줄줄이 반복되면 한 번만.
 * 버릴 것이면 빈 문자열.
 */
const HALLUCINATIONS = [
  /시청해\s*주셔서\s*감사/,
  /구독(과|이랑|하고)?\s*좋아요/,
  /좋아요(와|랑)?\s*구독/,
  /알림\s*설정/,
  /다음\s*(영상|시간|이\s*시간)에(서)?\s*(만나요|뵙겠습니다|만나겠습니다)/,
  /이\s*시각\s*세계였습니다/,
  /(MBC|KBS|SBS|YTN)\s*뉴스/,
  /뉴스\s*\S+입니다\.?$/,
  /^\s*\(?(음악|박수|웃음|침묵)\)?\s*$/,
  /자막\s*(제공|by|제작)/i,
];
/** 말이 아니라 소리만 낸 것(음·아·흠…) — 자막으로 띄우지 않는다 */
const FILLER_ONLY = /^[\s음아흠어으응오에휴하허헉엄흐흥후,.!?…~\-]+$/;
/** 혼자 오면 지어낸 경우가 많은 짧은 말: 신뢰도가 낮거나 소리가 짧을 때만 버린다 */
const SUSPICIOUS_ALONE = /^(감사합니다|고맙습니다|네|예|안녕하세요)[.!?]?$/;

export function cleanText(text: string, sig: { logprob?: number; loudMs?: number } = {}): string {
  let t = text.replace(/\s+/g, " ").trim();
  if (!t || /^[\s.,!?…·\-~]*$/.test(t)) return "";
  if (FILLER_ONLY.test(t)) return "";
  // 한글이 없는 아주 짧은 글자("ft" 등) — 잡음이 영어 조각으로 나온 것
  // (영어 짧은 대답 "Yes"·"OK" 는 남기려고 두 글자까지만)
  if (!/[가-힣]/.test(t) && t.replace(/[^A-Za-z0-9]/g, "").length <= 2) return "";
  if (HALLUCINATIONS.some((r) => r.test(t))) return "";
  // 신뢰도(평균 로그 확률): 지어낸 끝인사 -0.53, 실제 말 -0.16~-0.29 (2026-10-19 실측)
  if (sig.logprob !== undefined && sig.logprob < -0.9) return "";
  if (SUSPICIOUS_ALONE.test(t) && ((sig.logprob ?? 0) < -0.4 || (sig.loudMs ?? Infinity) < 600)) return "";
  // "여보세요? 여보세요? 여보세요?" → "여보세요?" (같은 짧은 말이 3번 넘게 이어지면)
  t = t.replace(/(\S.{0,20}?)(?:\s*\1){3,}/g, "$1");
  // 긴 구절이 그대로 되풀이되면(whisper 반복 버릇) 한 번만: "…많은 걸음 속에서 2015년도 … 많은 걸음 속에서" ×2 (2026-10-19)
  t = t.replace(/(\S.{11,}?)(?:\s*\1)+/g, "$1");
  // 중간 길이 구절이 세 번 이상: "He's dead. He's dead. He's dead." → 한 번
  t = t.replace(/(\S.{5,}?)(?:\s*\1){2,}/g, "$1");
  return t;
}

/**
 * 소리 키우기: 덩어리의 가장 큰 소리가 약 -3dBFS 가 되게(최대 12배). G2 소리는 작아서(말이 최대 ~6,000/32,768)
 * 조용히 말하면 잘 못 알아들었다 — 키우면 large-v3 가 "정확도가 좀", "떨어진 것 같은데" 를 맞혔다(2026-10-19 되돌려 듣기).
 */
export function normalize(pcm: Int16Array): Int16Array {
  let peak = 1;
  for (const v of pcm) peak = Math.max(peak, Math.abs(v));
  const g = Math.min(12, 23_000 / peak);
  if (g <= 1.05) return pcm;
  const out = new Int16Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) out[i] = Math.max(-32768, Math.min(32767, Math.round(pcm[i]! * g)));
  return out;
}

/** WAV(16kHz·16bit·모노) 머리말을 붙인다 */
export function wav(pcm: Int16Array): Buffer {
  const data = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write("WAVE", 8);
  h.write("fmt ", 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}
