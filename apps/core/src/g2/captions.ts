// G2 실시간 자막: 말 덩어리(segmenter.ts) → 맥북 로컬 whisper.cpp(whisper-server, Metal) → 자막.
// whisper-server 두 개를 자식 프로세스로 127.0.0.1 에 띄운다(모델은 한 번만 올린다, 꺼지면 다시 띄운다):
//   - 빠른 쪽(중간 자막): -ac 640(인코더가 약 12.8초만 봄) + 욕심 탐색 → 한 번 0.17초. 말하는 중 0.6초마다.
//   - 정확한 쪽(확정 자막): large-v3(turbo 아님) + 빔 탐색 5 + 앞 문장을 문맥(prompt)으로 → 한 번 1.2초, 더 정확하게.
// 둘 다 보내기 전에 소리를 키운다(segmenter.ts normalize). 되돌려 듣기 비교: 모모 D-14.
// 중간 자막을 빨리 보이게 하려고 한 엔진에 -ac 640 을 걸었더니 확정 자막까지 틀린 말이 늘었다(2026-10-19 사용자) → 둘로 나눔.
// 확정은 빠짐없이, 중간은 가장 최근 것만 받아쓴다 — 밀리지 않게.
// 모델: data/models/ggml-large-v3-turbo-q5_0.bin (G2 녹음 2.5분을 5.6초에, 한국어 인식 확인)
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { HighPass } from "./filter.ts";
import { RollingLine } from "./rolling.ts";
import { SonioxLine, type SonioxDraft, type SttFactory, type VadOptions } from "./sonioxline.ts";
import type { ShadowEvent } from "./vadshadow.ts";
import { cleanText, normalize, RATE, Segmenter, wav, type Chunk, type GateOptions } from "./segmenter.ts";

export interface Caption {
  /** 같은 말 덩어리의 중간·확정 자막은 같은 번호 */
  id: number;
  /** 그 소리를 다 받은 때부터 자막이 나올 때까지(ms) — 지연 측정용 */
  lagMs?: number;
  /** 말 시작 시각(녹음 시각, ISO) */
  at: string;
  text: string;
  final: boolean;
  /** Soniox 화자 분리: 이 문장을 주로 말한 사람(연결마다 번호가 새로 매겨진다) */
  speaker?: string;
  /** Soniox 언어 알아채기: "ko"·"en" 등 */
  lang?: string;
  /** Soniox 연결 번호 — 화자 번호는 연결마다 새로 매겨지므로 연결이 다르면 다른 사람일 수 있다(글라스 줄바꿈) */
  stream?: number;
  /** 말 끝 시각(녹음 시각, ISO) — Soniox 확정 자막만. 없으면 at */
  endAt?: string;
}

/** 받아쓰기 결과: 글자, 신뢰도(구간 평균 로그 확률의 평균), 알아챈 언어(-l auto 일 때, "korean"·"english" 등) */
export interface Heard {
  text: string;
  logprob?: number;
  language?: string;
}

export interface WhisperOptions {
  bin: string;
  model: string;
  port: number;
  /** 추가 인자(-ac 640, -bs 5 등) */
  args?: string[];
  /** 언어. 기본 ko. "auto" 면 덩어리마다 알아챈다(요청마다 언어를 바꾸는 값은 whisper-server 가 무시한다 — 실측) */
  language?: string;
  log?: (m: string) => void;
  /** 자식 프로세스 띄우기(시험이 가짜를 넣어 부른 횟수를 센다). 기본 node:child_process spawn */
  spawn?: SpawnFn;
}

/** 자식 프로세스 띄우는 함수 모양(시험 주입용) */
export type SpawnFn = typeof spawn;

/** whisper-server 하나(자식 프로세스) */
export class Whisper {
  private proc: ChildProcess | null = null;
  private stopped = false;
  private readonly o: WhisperOptions;

  constructor(o: WhisperOptions) {
    this.o = o;
  }

  static available(bin: string, model: string): boolean {
    return existsSync(bin) && existsSync(model);
  }

  start(): void {
    this.stopped = false;
    const p = (this.o.spawn ?? spawn)(
      this.o.bin,
      [
        "-m",
        this.o.model,
        "-l",
        this.o.language ?? "ko",
        "--host",
        "127.0.0.1",
        "--port",
        String(this.o.port),
        "-nt",
        "-t",
        "4",
        "-sns",
        ...(this.o.args ?? []),
      ],
      {
        stdio: ["ignore", "ignore", "pipe"],
      },
    );
    this.proc = p;
    let tail = "";
    p.stderr?.on("data", (d: Buffer) => (tail = (tail + d.toString()).slice(-2000)));
    p.on("exit", (code) => {
      if (this.proc === p) this.proc = null;
      if (this.stopped) return;
      this.o.log?.(`whisper-server(${this.o.port}) 끝남(${code}) — 5초 뒤 다시: ${tail.split("\n").slice(-3).join(" ")}`);
      setTimeout(() => !this.stopped && this.start(), 5000).unref();
    });
  }

  stop(): void {
    this.stopped = true;
    this.proc?.kill();
  }

  async transcribe(pcm: Int16Array, prompt?: string): Promise<Heard> {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(wav(pcm))], { type: "audio/wav" }), "a.wav");
    form.append("response_format", "verbose_json");
    form.append("temperature", "0.0");
    if (prompt) form.append("prompt", prompt);
    const r = await fetch(`http://127.0.0.1:${this.o.port}/inference`, { method: "POST", body: form, signal: AbortSignal.timeout(30_000) });
    if (!r.ok) throw new Error(`whisper-server ${r.status}`);
    const j = (await r.json()) as { text?: string; detected_language?: string; segments?: { avg_logprob?: number }[] };
    const lp = (j.segments ?? []).map((s) => s.avg_logprob).filter((v): v is number => typeof v === "number");
    return {
      text: j.text ?? "",
      ...(lp.length ? { logprob: lp.reduce((a, b) => a + b, 0) / lp.length } : {}),
      ...(j.detected_language ? { language: j.detected_language } : {}),
    };
  }
}

/** 받아쓰기 두 갈래: partial(빠르게, 언어를 정해 줌), final(정확하게, 앞 문장 문맥, 언어는 스스로) */
export interface Engines {
  partial: (pcm: Int16Array, lang: PartialLang) => Promise<Heard>;
  final: (pcm: Int16Array, prompt?: string) => Promise<Heard>;
  /** 롤링 자막(Qwen3-ASR, rolling.ts) — 있으면 whisper 대신 이걸로, 없으면 whisper(partial·final) */
  rolling?: (pcm: Int16Array) => Promise<Heard>;
  /** Soniox 실시간(클라우드, sonioxline.ts) — 있으면 1순위, 실패하면 롤링(Qwen3)으로 */
  soniox?: SttFactory;
}

/**
 * 중간 자막 언어. 빠른 엔진은 짧은 소리로 언어를 잘 못 알아챈다(-l auto 면 조용한 한국어를 "You're" 같은 영어로 — 2026-10-19 실측),
 * 한국어로 못박으면 영어 문장 앞머리를 지어낸 한국어("지금 시작합니다")로 쓴다. → 대화를 따라간다:
 * 앞 확정 문장이 영어였거나(30초 안), 이 말 덩어리의 중간 결과가 이미 영어면 영어 엔진, 아니면 한국어 엔진.
 */
export type PartialLang = "ko" | "en";
const FOLLOW_MS = 30_000;
const looksEnglish = (t: string) => !/[가-힣]/.test(t) && (t.match(/[A-Za-z]/g) ?? []).length >= 3;

/**
 * 확정 자막: 정확한 엔진은 언어를 스스로 알아챈다(-l auto). 한국어로 못박았더니 large-v3 가 영어 문장을 한국어로 번역해 버렸다
 * ("Okay, I think…" → "오케이, 저는 …생각합니다", 2026-10-19 실측). 조용한 한국어도 korean 0.95~1.0 으로 잘 알아챘다.
 * 한국어·영어가 아닌 언어로 알아채면(작은 소리를 일본어 등으로 잘못 듣는 경우) 한국어로 못박은 빠른 엔진 결과를 쓴다.
 */
export function finalWithFallback(exact: (pcm: Int16Array, prompt?: string) => Promise<Heard>, fast: (pcm: Int16Array) => Promise<Heard>) {
  return async (pcm: Int16Array, prompt?: string): Promise<Heard> => {
    const h = await exact(pcm, prompt);
    if (h.language && h.language !== "korean" && h.language !== "english") return fast(pcm);
    return h;
  };
}

/** 중간 자막은 빠른 엔진이 보는 만큼(약 12초)만 — 긴 말이면 끝부분 */
const PARTIAL_MAX = 12 * RATE;
/** 앞 문장 문맥은 이만큼만(길면 Whisper 가 앞 문장을 되풀이하기도 한다) */
const PROMPT_CHARS = 120;

/** 기기 하나의 자막 줄: 덩어리를 받아 받아쓰기 순서를 맞춘다 */
class Line {
  private readonly seg = new Segmenter();
  /** 걸을 때 진동·바람(150Hz 아래)을 말로 보지 않게 — 받아쓰기에 쓰는 소리에만(저장 원본은 그대로). filter.ts */
  private readonly hp = new HighPass(150);
  private lastEnd: number | null = null;
  private finals: Chunk[] = [];
  private partial: Chunk | null = null;
  private doneIds = new Set<number>();
  private context = "";
  /** 말 덩어리별로 정한 중간 자막 언어 */
  private readonly segLang = new Map<number, PartialLang>();
  /** 마지막 확정 문장이 영어였던 때 */
  private lastEnglishAt = 0;
  private readonly engines: Engines;
  private readonly emit: (c: Caption) => void;

  constructor(engines: Engines, emit: (c: Caption) => void) {
    this.engines = engines;
    this.emit = emit;
  }

  push(pcm: Int16Array, at: number): void {
    // 소리가 끊겼다 이어지면 필터가 앞 소리와 잇지 않게
    if (this.lastEnd !== null && Math.abs(at - this.lastEnd) > 500) this.hp.reset();
    this.lastEnd = at + pcm.length / (RATE / 1000);
    for (const c of this.seg.push(this.hp.process(pcm), at)) this.queue(c);
    this.work();
  }

  flush(): void {
    const c = this.seg.flush();
    if (c) this.queue(c);
    this.work();
  }

  private queue(c: Chunk): void {
    if (c.final) {
      this.finals.push(c);
      if (this.partial?.id === c.id) this.partial = null;
    } else this.partial = c;
  }

  /** 두 갈래로 돈다: 확정은 중간 자막 뒤에서 기다리지 않는다(2026-10-19: 한 줄로 돌렸더니 확정이 문장 끝 뒤 2.5~5초). */
  private work(): void {
    void this.workFinals();
    void this.workPartial();
  }

  private finalBusy = false;
  private partialBusy = false;

  private async workFinals(): Promise<void> {
    if (this.finalBusy) return;
    this.finalBusy = true;
    try {
      for (let c = this.finals.shift(); c; c = this.finals.shift()) {
        let text = "";
        try {
          const heard = await this.engines.final(normalize(c.pcm), this.context || undefined);
          text = cleanText(heard.text, { ...(heard.logprob !== undefined ? { logprob: heard.logprob } : {}), loudMs: c.loudMs });
          if (heard.language === "english" || (text && looksEnglish(text))) this.lastEnglishAt = Date.now();
          else if (text) this.lastEnglishAt = 0;
        } catch {
          text = "";
        }
        this.segLang.delete(c.id);
        this.doneIds.add(c.id);
        if (text) this.context = text.slice(-PROMPT_CHARS);
        this.emit({ id: c.id, at: new Date(c.at).toISOString(), text, final: true, lagMs: this.lag(c) });
        if (this.doneIds.size > 200) this.doneIds = new Set([...this.doneIds].slice(-100));
      }
    } finally {
      this.finalBusy = false;
      // 확정하는 동안 미뤄 둔 중간 자막
      void this.workPartial();
    }
  }

  /** 중간 자막: 가장 최근 것만. 확정 받아쓰기가 도는 동안엔 GPU 를 비켜 준다(서로 느려진다). */
  private async workPartial(): Promise<void> {
    if (this.partialBusy || this.finalBusy) return;
    this.partialBusy = true;
    try {
      for (let c = this.takePartial(); c; c = this.finalBusy ? null : this.takePartial()) {
        if (this.doneIds.has(c.id)) continue;
        let text = "";
        try {
          const lang = this.segLang.get(c.id) ?? (Date.now() - this.lastEnglishAt < FOLLOW_MS ? "en" : "ko");
          const heard = await this.engines.partial(normalize(c.pcm.length > PARTIAL_MAX ? c.pcm.subarray(c.pcm.length - PARTIAL_MAX) : c.pcm), lang);
          text = cleanText(heard.text, { ...(heard.logprob !== undefined ? { logprob: heard.logprob } : {}), loudMs: c.loudMs });
          this.segLang.set(c.id, lang === "ko" && looksEnglish(text) ? "en" : lang);
          if (this.segLang.size > 50) this.segLang.delete(this.segLang.keys().next().value!);
        } catch {
          text = "";
        }
        if (text && !this.doneIds.has(c.id)) this.emit({ id: c.id, at: new Date(c.at).toISOString(), text, final: false, lagMs: this.lag(c) });
      }
    } finally {
      this.partialBusy = false;
    }
  }

  /** 그 소리를 다 받은 때부터 지금까지(ms) */
  private lag(c: Chunk): number {
    return Math.round(Date.now() - (c.at + c.pcm.length / (RATE / 1000)));
  }

  private takePartial(): Chunk | null {
    const p = this.partial;
    this.partial = null;
    return p;
  }
}

export interface CaptionsOptions {
  /** 클라우드 받아쓰기에 보낸 소리(연결 하나씩) */
  usage?: (deviceId: string, ms: number, fillMs: number) => void;
  log?: (m: string) => void;
  /** Silero 말소리 판별(sonioxline.ts) — 없으면 소리 크기로만 */
  vad?: VadOptions;
  /** 「말인지」 기준을 기기마다 다르게(segmenter.ts) — 없으면 기본 */
  gate?: (deviceId: string) => GateOptions | undefined;
  /** 판단만 기록하는 모드의 결과 */
  shadow?: (deviceId: string, e: ShadowEvent) => void;
  /** Soniox 번역문(번역을 켠 연결) */
  translation?: (deviceId: string, d: SonioxDraft) => void;
}

/** 기기별 자막 줄을 관리한다. 엔진은 테스트에서 바꿔 끼울 수 있다. */
export class Captions {
  private readonly lines = new Map<string, Line | RollingLine | SonioxLine>();
  private readonly engines: Engines;
  private readonly emit: (deviceId: string, c: Caption) => void;

  private readonly opts: CaptionsOptions;

  constructor(engines: Engines, emit: (deviceId: string, c: Caption) => void, opts: CaptionsOptions = {}) {
    this.engines = engines;
    this.emit = emit;
    this.opts = opts;
  }

  push(deviceId: string, pcm: Int16Array, at: number): void {
    let l = this.lines.get(deviceId);
    if (!l) {
      const rolling = this.engines.rolling;
      const emit = (c: Caption) => this.emit(deviceId, c);
      const local = rolling ? new RollingLine(rolling, emit) : new Line(this.engines, emit);
      const { usage, shadow, vad, translation } = this.opts;
      const gate = this.opts.gate?.(deviceId);
      l = this.engines.soniox
        ? new SonioxLine(
            this.engines.soniox,
            local,
            {
              emit,
              ...(usage ? { usage: (ms: number, fillMs: number) => usage(deviceId, ms, fillMs) } : {}),
              ...(this.opts.log ? { log: this.opts.log } : {}),
              ...(shadow ? { shadow: (e: ShadowEvent) => shadow(deviceId, e) } : {}),
              ...(translation ? { translation: (d: SonioxDraft) => translation(deviceId, d) } : {}),
            },
            { ...(vad ? { vad } : {}), ...(gate ? { gate } : {}) },
          )
        : local;
      this.lines.set(deviceId, l);
    }
    l.push(pcm, at);
  }

  /** 연결이 끊김: 하던 말을 확정 */
  flush(deviceId: string): void {
    this.lines.get(deviceId)?.flush();
  }
}

/** PCM 바이트(s16le) → Int16Array (정렬이 안 맞을 수 있어 복사) */
export function toInt16(buf: Buffer): Int16Array {
  const out = new Int16Array(buf.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = buf.readInt16LE(i * 2);
  return out;
}
