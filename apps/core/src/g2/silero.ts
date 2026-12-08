// Silero VAD(말소리 판별, 상시 청취 ①) — 소리 크기(segmenter.ts)가 아니라 "사람 말인지"로 판단한다. 맥북에서 onnxruntime-node 로(0.032초 분량에 약 0.2ms).
// 모델: data/models/silero_vad.onnx — snakers4/silero-vad v6.2.2(MIT), 같은 판을 받아 data/models 에 둔다(받는 법 근거는 모모 D-14 — OTTO 저장소에는 없음). 없으면 말소리 판별 없이 돈다.
// 입출력은 공식 래퍼(silero_vad/utils_vad.py OnnxWrapper)를 그대로 따른다:
//   16kHz 에서 512 샘플씩, 앞 조각의 끝 64 샘플(문맥)을 붙여 576 → input[1,576] float32(-1~1), state[2,1,128], sr int64 → output[1,1](말일 확률), stateN.
// 말 구간은 공식 VADIterator 처럼: 확률 ≥ 0.5 면 말 시작, 0.35 아래가 MIN_SILENCE_MS 이어지면 말 끝.
import { existsSync } from "node:fs";
import { RATE } from "./segmenter.ts";

const FRAME = 512;
const CONTEXT = 64;
const FRAME_MS = (FRAME / RATE) * 1000; // 32ms
export const SILERO_THRESHOLD = 0.5;
const NEG_THRESHOLD = SILERO_THRESHOLD - 0.15;
/** 말 사이 이만큼 조용하면 말 구간을 끊는다(공식 기본 100ms — 문장 안의 짧은 쉼은 이어 붙이려고 길게) */
const MIN_SILENCE_MS = 300;
/**
 * 말이 아닌 채로 이만큼 지나면 모델 상태를 새로. 이어서 오래 돌리면 상태가 "말 없음"으로 굳어 다시 안 돌아온다
 * (2026-10-19 G2 녹음 42분: 19:40 부터 강연이 계속되는데 확률 0 — 그 구간만 따로 돌리면 62%가 말. NaN 은 아니었다).
 * 5초 조용하면 새로 시작하니 굳어도 5초 안에 풀린다.
 */
const RESET_AFTER_MS = 5000;

/** 말 구간(녹음 시각, ms) */
export interface Region {
  from: number;
  to: number;
}

/** 576 샘플 → 말일 확률(시험에서 바꿔 끼울 수 있게 모양만) */
export interface SileroRunner {
  run(x: Float32Array, state: Float32Array): Promise<{ p: number; state: Float32Array }>;
}

/** 모델 하나(기기마다 상태만 따로) — 실행은 한 줄로 세운다 */
export class SileroModel implements SileroRunner {
  // onnxruntime-node 의 InferenceSession(타입은 동적 import 라 좁게 적는다)
  private readonly session: { run(feeds: Record<string, unknown>): Promise<Record<string, { data: unknown }>> };
  private readonly ort: typeof import("onnxruntime-node");
  private chain: Promise<unknown> = Promise.resolve();

  private constructor(ort: typeof import("onnxruntime-node"), session: SileroModel["session"]) {
    this.ort = ort;
    this.session = session;
  }

  /** 모델 파일이나 onnxruntime 이 없으면 null(소리 크기 판단만으로 돈다) */
  static async load(file: string, log?: (m: string) => void): Promise<SileroModel | null> {
    if (!existsSync(file)) {
      log?.(`Silero 모델이 없어 말소리 판별은 소리 크기로만: ${file}`);
      return null;
    }
    try {
      const ort = await import("onnxruntime-node");
      const session = await ort.InferenceSession.create(file, { intraOpNumThreads: 1, interOpNumThreads: 1 });
      return new SileroModel(ort, session as unknown as SileroModel["session"]);
    } catch (err) {
      log?.(`Silero 를 못 올림: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }

  /** 576 샘플 → 말일 확률, 다음 상태 */
  run(x: Float32Array, state: Float32Array): Promise<{ p: number; state: Float32Array }> {
    const { Tensor } = this.ort;
    const job = this.chain.then(async () => {
      const r = await this.session.run({
        input: new Tensor("float32", x, [1, x.length]),
        state: new Tensor("float32", state, [2, 1, 128]),
        sr: new Tensor("int64", BigInt64Array.from([BigInt(RATE)]), []),
      });
      return { p: (r.output!.data as Float32Array)[0]!, state: Float32Array.from(r.stateN!.data as Float32Array) };
    });
    this.chain = job.catch(() => {});
    return job;
  }
}

/**
 * 기기 하나의 말소리 판별. push 는 바로 돌아오고 판단은 뒤따라온다(비동기) — processedUntil 까지 판단이 끝났다.
 * 말 구간이 끝날 때마다 onRegion.
 */
export class SileroStream {
  private readonly model: SileroRunner;
  private state: Float32Array = new Float32Array(256);
  private context = new Float32Array(CONTEXT);
  private buf = new Float32Array(0);
  /** buf[0] 의 녹음 시각 */
  private bufAt = 0;
  private queue: Promise<void> = Promise.resolve();
  private triggered = false;
  private start = 0;
  /** 말 끝 후보(확률이 내려간 첫 조각) */
  private tempEnd = 0;
  private lastEnd = 0;
  private done = 0;
  /** 말이 아닌 조각이 이어진 길이 */
  private quietMs = 0;
  private readonly onRegion: (r: Region) => void;

  constructor(model: SileroRunner, onRegion: (r: Region) => void = () => {}) {
    this.model = model;
    this.onRegion = onRegion;
  }

  /** 지금 말하는 중인지(판단이 끝난 곳 기준) */
  get isSpeaking(): boolean {
    return this.triggered;
  }

  /** 지금 말 구간의 시작 */
  get speechStartAt(): number {
    return this.start;
  }

  /** 마지막으로 말이었던 때(말하는 중이면 판단이 끝난 곳) */
  get lastSpeechAt(): number {
    return this.triggered ? (this.tempEnd || this.done) : this.lastEnd;
  }

  /** 여기까지 판단이 끝났다 */
  get processedUntil(): number {
    return this.done;
  }

  /** 다 판단할 때까지(시험용) */
  idle(): Promise<void> {
    return this.queue;
  }

  push(pcm: Int16Array, at: number): void {
    // 소리가 끊겼다 이어지면 상태를 새로(연결 안의 소리만 잇는다)
    const end = this.bufAt + (this.buf.length / RATE) * 1000;
    if (this.buf.length === 0 || Math.abs(at - end) > 2000) {
      if (this.bufAt && Math.abs(at - end) > 2000) this.reset(end);
      this.buf = new Float32Array(0);
      this.bufAt = at;
    }
    const f = new Float32Array(this.buf.length + pcm.length);
    f.set(this.buf);
    for (let i = 0; i < pcm.length; i++) f[this.buf.length + i] = pcm[i]! / 32768;
    this.buf = f;
    while (this.buf.length >= FRAME) {
      const x = new Float32Array(CONTEXT + FRAME);
      x.set(this.context);
      x.set(this.buf.subarray(0, FRAME), CONTEXT);
      this.context = x.slice(-CONTEXT);
      const t = this.bufAt;
      this.buf = this.buf.slice(FRAME);
      this.bufAt += FRAME_MS;
      this.queue = this.queue.then(() => this.step(x, t));
    }
  }

  /** 끊김: 하던 말 구간을 닫는다 */
  private reset(end: number): void {
    // 판단은 뒤따라오므로 상태는 줄에서 차례가 왔을 때 읽는다
    this.queue = this.queue.then(() => {
      if (this.triggered) this.closeRegion(this.start, Math.max(this.start, this.tempEnd || end));
      this.state = new Float32Array(256);
      this.context = new Float32Array(CONTEXT);
      this.triggered = false;
      this.tempEnd = 0;
    });
  }

  flush(): void {
    this.reset(this.bufAt);
  }

  private async step(x: Float32Array, t: number): Promise<void> {
    let p = 0;
    try {
      const r = await this.model.run(x, this.state);
      this.state = r.state;
      p = r.p;
    } catch {
      p = 0;
    }
    this.done = t + FRAME_MS;
    if (p >= SILERO_THRESHOLD) {
      this.quietMs = 0;
      this.tempEnd = 0;
      if (!this.triggered) {
        this.triggered = true;
        this.start = t;
      }
      return;
    }
    if (this.triggered && p < NEG_THRESHOLD) {
      if (!this.tempEnd) this.tempEnd = t;
      if (t + FRAME_MS - this.tempEnd >= MIN_SILENCE_MS) {
        this.closeRegion(this.start, this.tempEnd);
        this.triggered = false;
        this.tempEnd = 0;
      }
    }
    if (!this.triggered && (this.quietMs += FRAME_MS) >= RESET_AFTER_MS) {
      this.state = new Float32Array(256);
      this.quietMs = 0;
    }
  }

  private closeRegion(from: number, to: number): void {
    this.lastEnd = to;
    if (to > from) this.onRegion({ from, to });
  }
}
