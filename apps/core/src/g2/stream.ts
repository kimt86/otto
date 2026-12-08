import { mulawDecode } from "@otto/shared/mulaw";
// G2 소리 조각과 끊김 계산(순수 함수). 플러그인 → core 프레임 두 가지:
//   v1(0.1.12 까지) = [8바이트 float64 LE: 이 조각을 녹음하기 시작한 시각(유닉스 ms)] + [PCM s16le 16kHz 모노]
//   v2(μ-law, 절반 크기) = ["G2U1" 4바이트] + [8바이트 시각] + [μ-law 바이트, 샘플당 1] — 받으면 s16le 로 되살린다(@otto/shared/mulaw)
//   v2 이유: 폰 → OTTO 올리기가 256kbps 를 못 따라가 소리가 밀렸다(2026-10-19, 자막 52초 지연).
// 녹음 시각이 실려 오므로, 네트워크가 끊겨 플러그인이 모아 뒀다가 늦게 보낸 조각도 제자리에 놓인다.

export const SAMPLE_RATE = 16_000;
export const BYTES_PER_MS = (SAMPLE_RATE * 2) / 1000; // 32
const HEADER = 8;
const MAGIC = Buffer.from("G2U1");
const validAt = (at: number) => Number.isFinite(at) && at >= 1.6e12 && at <= 4e12;
/** 이보다 길게 비면 "끊긴 구간"으로 센다(조각 사이 자연스러운 틈은 이보다 훨씬 짧다) */
export const GAP_MS = 1500;

export interface Frame {
  /** 녹음 시작 시각(유닉스 ms) */
  at: number;
  pcm: Buffer;
}

/** 바이너리 프레임 → 조각. 모양이 이상하면 null. */
export function decodeFrame(buf: Buffer): Frame | null {
  if (buf.length > MAGIC.length + HEADER && buf.subarray(0, MAGIC.length).equals(MAGIC)) {
    const at = buf.readDoubleLE(MAGIC.length);
    if (!validAt(at)) return null;
    const u = buf.subarray(MAGIC.length + HEADER);
    return { at, pcm: Buffer.from(mulawDecode(u)) };
  }
  if (buf.length <= HEADER || (buf.length - HEADER) % 2 !== 0) return null;
  const at = buf.readDoubleLE(0);
  if (!validAt(at)) return null;
  return { at, pcm: buf.subarray(HEADER) };
}

export const pcmMs = (bytes: number) => bytes / BYTES_PER_MS;

export interface Gap {
  from: number;
  to: number;
  ms: number;
}

/**
 * 받은 소리의 길이와 끊긴 구간을 센다. 조각은 녹음 시각 순으로 오지만, 다시 붙은 뒤 모아 둔 조각이 오면
 * 이미 지난 시각일 수 있다 → 그 조각은 이미 센 구간 안이면 소리 길이만 더하지 않고 버린다(중복 방지).
 */
export class Coverage {
  first: number | null = null;
  /** 지금까지 받은 소리의 끝 시각 */
  end: number | null = null;
  audioMs = 0;
  gaps: Gap[] = [];
  gapMs = 0;

  /** 조각 하나. 새로 생긴 끊긴 구간이 있으면 돌려준다. 이미 받은 구간과 겹치는 조각이면 "dup". */
  add(f: { at: number; bytes: number }): Gap | "dup" | null {
    const len = pcmMs(f.bytes);
    if (this.end === null) {
      this.first = f.at;
      this.end = f.at + len;
      this.audioMs += len;
      return null;
    }
    if (f.at + len <= this.end + 1) return "dup";
    let gap: Gap | null = null;
    if (f.at - this.end > GAP_MS) {
      gap = { from: this.end, to: f.at, ms: f.at - this.end };
      this.gaps.push(gap);
      this.gapMs += gap.ms;
    }
    const start = Math.max(f.at, this.end);
    this.audioMs += f.at + len - start;
    this.end = f.at + len;
    return gap;
  }

  /** 받은 비율: 처음 조각부터 지금(또는 마지막 조각)까지 중 소리가 있는 비율(0~100) */
  percent(until?: number): number | null {
    if (this.first === null || this.end === null) return null;
    const span = Math.max(this.end, until ?? this.end) - this.first;
    return span <= 0 ? 100 : Math.min(100, (this.audioMs / span) * 100);
  }
}

/** 이보다 크게 어긋나 찍혀 온 조각을 「늦게 옴」·「앞서 옴」으로 센다(restamp 의 jitter 와 같은 기준) */
export const LATE_MS = 500;

/**
 * 1분 합 — core 가 소리 조각을 어떻게 받았나(log.jsonl `audio_min`, 글 없음). 2026-10-29 끊김 원인 가리기
 * (research/2026-10-29-자막-성능/보고.md 「고치는 법」 1): 끊김의 97% 가 2.0~2.2초라, 소리가 정말 없어진 것인지
 * core 가 늦게 온 조각을 겹침(dup)으로 버린 것인지를 가린다. 폰이 SDK 에서 받은 소리(stat.audioMs 차이)와 나란히 둔다.
 *   - 어긋남 d = 플러그인이 찍은 시각(restamp 앞) − 지금까지 받은 소리의 끝. d > LATE_MS 늦게 옴(블루투스가 멈췄다 넘김·진짜 끊김),
 *     d < −LATE_MS 앞서 옴(이미 받은 자리와 겹치게 찍힘 — 몰려 옴)
 *   - 버림 = 조각 길이 − Coverage 가 받은 소리로 센 길이(통째 dup + 일부 겹침)
 */
export class AudioTally {
  readonly from: number;
  frames = 0;
  /** Coverage 가 받은 소리로 센 ms */
  keptMs = 0;
  /** 겹쳐서 버린 ms(통째 dup + 일부 겹침) */
  dupMs = 0;
  /** 통째로 버린(dup) 조각 수 */
  dups = 0;
  /** 늦게 온 조각의 늦은 정도(ms) */
  readonly lates: number[] = [];
  /** 앞서 찍혀 온 조각 수 */
  early = 0;
  gaps = 0;
  gapMs = 0;
  /** 폰(플러그인)이 SDK 에서 받은 소리 — stat 이 이 분에 알린 증가분. 알린 적 없으면 null(옛 플러그인) */
  phoneMs: number | null = null;
  phoneFrames: number | null = null;

  constructor(from: number) {
    this.from = from;
  }

  /** 조각 하나: d = 어긋남(첫 조각이면 null), len = 조각 길이, kept = 받은 소리로 센 길이, r = Coverage.add 결과 */
  frame(d: number | null, len: number, kept: number, r: Gap | "dup" | null): void {
    this.frames++;
    this.keptMs += kept;
    this.dupMs += Math.max(0, len - kept);
    if (r === "dup") this.dups++;
    else if (r) {
      this.gaps++;
      this.gapMs += r.ms;
    }
    if (d !== null && d > LATE_MS) this.lates.push(d);
    else if (d !== null && d < -LATE_MS) this.early++;
  }

  phone(ms: number, frames: number | null): void {
    this.phoneMs = (this.phoneMs ?? 0) + ms;
    if (frames !== null) this.phoneFrames = (this.phoneFrames ?? 0) + frames;
  }

  get empty(): boolean {
    return this.frames === 0 && this.phoneMs === null;
  }

  /** log.jsonl 한 줄(숫자만) */
  line(): Record<string, number | string> {
    const l = [...this.lates].sort((a, b) => a - b);
    return {
      from: new Date(this.from).toISOString(),
      frames: this.frames,
      ms: Math.round(this.keptMs),
      dupMs: Math.round(this.dupMs),
      dups: this.dups,
      late: l.length,
      lateMaxMs: l.length ? Math.round(l.at(-1)!) : 0,
      lateMedMs: l.length ? Math.round(l[Math.floor(l.length / 2)]!) : 0,
      early: this.early,
      gaps: this.gaps,
      gapMs: Math.round(this.gapMs),
      ...(this.phoneMs !== null ? { phoneMs: Math.round(this.phoneMs) } : {}),
      ...(this.phoneFrames !== null ? { phoneFrames: this.phoneFrames } : {}),
    };
  }
}

/** 4자리 연결 번호 */
export function pairCode(rand: () => number = Math.random): string {
  return String(Math.floor(rand() * 10_000)).padStart(4, "0");
}
