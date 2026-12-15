// 목소리 특징(O-63): 소리 조각 → 256칸 벡터. 같은 사람이면 벡터 방향이 비슷하다. 이 맥 안에서만 계산한다(onnxruntime).
// 모델: data/models/wespeaker_en_voxceleb_resnet34_LM.onnx — WeSpeaker ResNet34-LM(VoxCeleb), k2-fsa/sherpa-onnx 릴리스 speaker-recongition-models 에서 받는다.
//   없으면 이름 붙이기 없이 돈다. 2026-12-15 실측(이름 붙인 조각, 다른 날 녹음으로만): 무조건 고르면 57/63, 0.55 이상만 붙이면 45개 붙여 틀림 0, 낯선 사람 0/67.
// 앞단(fbank): kaldi 와 같은 80칸 로그 멜(25ms/10ms, 프리엠퍼시스 0.97, povey 창, 20~7600Hz, snip_edges 끔) + 조각 평균 빼기. 표본은 16비트 값 그대로(−1~1 로 줄이지 않음).
import { existsSync } from "node:fs";

const RATE = 16_000;
const WIN = 400;
const HOP = 160;
const FFT = 512;
const MELS = 80;
const LOW_HZ = 20;
const HIGH_HZ = 7600;
export const VOICE_DIM = 256;

const mel = (hz: number) => 1127 * Math.log(1 + hz / 700);
const WINDOW = Float64Array.from({ length: WIN }, (_, i) => (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WIN - 1))) ** 0.85);
/** 멜 칸마다 [첫 FFT 칸, 무게들] */
const BANKS: [number, number[]][] = (() => {
  const lo = mel(LOW_HZ);
  const step = (mel(HIGH_HZ) - lo) / (MELS + 1);
  return Array.from({ length: MELS }, (_, b) => {
    const [l, c, r] = [lo + b * step, lo + (b + 1) * step, lo + (b + 2) * step];
    let first = -1;
    const w: number[] = [];
    for (let i = 0; i < FFT / 2; i++) {
      const m = mel((i * RATE) / FFT);
      if (m <= l || m >= r) continue;
      if (first < 0) first = i;
      w.push(m <= c ? (m - l) / (c - l) : (r - m) / (r - c));
    }
    return [Math.max(0, first), w];
  });
})();

/** 제자리 FFT(길이 512) */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len;
    for (let k = 0; k < len / 2; k++) {
      const [c, s] = [Math.cos(a * k), Math.sin(a * k)];
      for (let i = k; i < n; i += len) {
        const j = i + len / 2;
        const tr = re[j]! * c - im[j]! * s;
        const ti = re[j]! * s + im[j]! * c;
        re[j] = re[i]! - tr;
        im[j] = im[i]! - ti;
        re[i] = re[i]! + tr;
        im[i] = im[i]! + ti;
      }
    }
  }
}

/** 소리 → [프레임 × 80] 로그 멜(평균 뺌) */
export function fbank(pcm: Int16Array): { data: Float32Array; frames: number } {
  const n = pcm.length;
  const frames = Math.floor((n + HOP / 2) / HOP);
  const data = new Float32Array(frames * MELS);
  const x = new Float64Array(WIN);
  const re = new Float64Array(FFT);
  const im = new Float64Array(FFT);
  for (let f = 0; f < frames; f++) {
    const start = Math.floor(f * HOP + HOP / 2 - WIN / 2);
    let mean = 0;
    for (let i = 0; i < WIN; i++) {
      // 가장자리는 거울처럼 되비춘다(kaldi snip_edges=false)
      let k = start + i;
      while (k < 0 || k >= n) k = k < 0 ? -k - 1 : 2 * n - 1 - k;
      x[i] = pcm[k]!;
      mean += x[i]!;
    }
    mean /= WIN;
    for (let i = 0; i < WIN; i++) x[i] = x[i]! - mean;
    for (let i = WIN - 1; i > 0; i--) x[i] = x[i]! - 0.97 * x[i - 1]!;
    x[0] = x[0]! * 0.03;
    re.fill(0);
    im.fill(0);
    for (let i = 0; i < WIN; i++) re[i] = x[i]! * WINDOW[i]!;
    fft(re, im);
    for (let b = 0; b < MELS; b++) {
      const [first, w] = BANKS[b]!;
      let e = 0;
      for (let i = 0; i < w.length; i++) e += w[i]! * (re[first + i]! ** 2 + im[first + i]! ** 2);
      data[f * MELS + b] = Math.log(Math.max(e, 1.1920929e-7));
    }
  }
  for (let b = 0; b < MELS; b++) {
    let m = 0;
    for (let f = 0; f < frames; f++) m += data[f * MELS + b]!;
    m /= Math.max(1, frames);
    for (let f = 0; f < frames; f++) data[f * MELS + b] = data[f * MELS + b]! - m;
  }
  return { data, frames };
}

export function unit(v: Float32Array): Float32Array {
  let s = 0;
  for (const x of v) s += x * x;
  const n = Math.sqrt(s) || 1;
  return v.map((x) => x / n);
}
/** 방향이 얼마나 같은가(−1~1). 길이는 상관없다 */
export function cosine(a: Float32Array, b: Float32Array): number {
  let [d, x, y] = [0, 0, 0];
  for (let i = 0; i < a.length; i++) {
    d += a[i]! * b[i]!;
    x += a[i]! * a[i]!;
    y += b[i]! * b[i]!;
  }
  return x && y ? d / Math.sqrt(x * y) : 0;
}

export interface VoiceEmbedder {
  embed(pcm: Int16Array): Promise<Float32Array>;
}

export class VoiceModel implements VoiceEmbedder {
  private readonly ort: typeof import("onnxruntime-node");
  private readonly session: import("onnxruntime-node").InferenceSession;
  private constructor(ort: VoiceModel["ort"], session: VoiceModel["session"]) {
    this.ort = ort;
    this.session = session;
  }

  /** 모델 파일이나 onnxruntime 이 없으면 null */
  static async load(file: string, log?: (m: string) => void): Promise<VoiceModel | null> {
    if (!existsSync(file)) {
      log?.(`목소리 모델이 없어 화자 이름은 자동으로 붙이지 않음: ${file}`);
      return null;
    }
    try {
      const ort = await import("onnxruntime-node");
      return new VoiceModel(ort, await ort.InferenceSession.create(file, { intraOpNumThreads: 2, interOpNumThreads: 1 }));
    } catch (e) {
      log?.(`목소리 모델을 못 올림: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  }

  async embed(pcm: Int16Array): Promise<Float32Array> {
    const { data, frames } = fbank(pcm);
    const r = await this.session.run({ [this.session.inputNames[0]!]: new this.ort.Tensor("float32", data, [1, frames, MELS]) });
    return unit(Float32Array.from(r[this.session.outputNames[0]!]!.data as Float32Array));
  }
}
