// 롤링 자막(사용자 제안 2026-10-19: "긴 음성 정확도가 높다면 롤링 호라이즌 방식으로 하면 실시간으로 정확도가 높아지지 않을까"):
// 말이 시작된 곳(anchor)부터 지금까지를 Qwen3-ASR 로 계속 다시 받아써 "말하는 중" 문단을 고쳐 가고(중간 자막),
// 말이 멈추면 그 문단을 확정한다(확정 자막). 소리가 길어질수록 문맥이 쌓여 정확해진다 — 짧게 잘라 받아쓰면 어떤 엔진이든 약했다(모모 D-14).
//   - 다시 받아쓰기: 새 소리가 STEP_MS 쌓이고 엔진이 놀 때. 확정이 먼저.
//   - 확정: 말이 PAUSE_MS 멈췄고 문단이 MIN_PARA_MS 넘음 / 말이 LONG_PAUSE_MS 멈춤 / 문단이 MAX_PARA_MS 넘음(그땐 마지막 쉼에서) / 연결 끊김
//   - 말인지는 Segmenter(소리 크기)로 본다 — 말이 없는 구간은 받아쓰지 않는다(지어낸 말 방지).
// 측정(맥 M1 Max, 1.7B): 10초 2.7초, 20초 3.9초, 30초 5.3초 — 문단이 길수록 고쳐지는 간격이 길어진다.
// 자막 번호(id)는 문단마다 하나: 중간·확정 자막이 같은 번호라 글라스·폰·번역이 그대로 받는다.
import type { Caption, Heard } from "./captions.ts";
import { HighPass } from "./filter.ts";
import { cleanText, normalize, RATE, Segmenter } from "./segmenter.ts";

const STEP_MS = 1500;
const PAUSE_MS = 1200;
const MIN_PARA_MS = 10_000;
const LONG_PAUSE_MS = 3000;
const MAX_PARA_MS = 25_000;
/** 문단 앞뒤 여유(말머리·말꼬리) */
const PAD_MS = 300;
/** 소리는 이만큼만 들고 있는다 */
const KEEP_MS = 60_000;

const msOf = (samples: number) => (samples / RATE) * 1000;

/** 받아쓰기에 쓰는 소리(필터를 거친 것)를 녹음 시각과 함께 들고 있다가 구간을 꺼낸다 */
export class AudioRing {
  private parts: { at: number; pcm: Int16Array }[] = [];

  push(pcm: Int16Array, at: number): void {
    this.parts.push({ at, pcm });
    const keepFrom = at - KEEP_MS;
    while (this.parts.length && this.parts[0]!.at + msOf(this.parts[0]!.pcm.length) < keepFrom) this.parts.shift();
  }

  /** from~to(녹음 시각 ms) 사이 소리를 이어 붙인다 */
  /** from 이 끊긴 구간 안이면 그다음 조각 시작, 아니면 from 그대로(링 맨 앞보다 앞이면 그대로 — 예전 시각 계산을 바꾸지 않게) */
  startAtOrAfter(from: number): number {
    if (!this.parts.length || from < this.parts[0]!.at) return from;
    for (const a of this.parts) {
      const aEnd = a.at + msOf(a.pcm.length);
      if (aEnd <= from) continue;
      return Math.max(from, a.at);
    }
    return from;
  }

  extract(from: number, to: number): Int16Array {
    const out: Int16Array[] = [];
    for (const a of this.parts) {
      const aEnd = a.at + msOf(a.pcm.length);
      if (aEnd <= from || a.at >= to) continue;
      const s = Math.max(0, Math.round(((from - a.at) * RATE) / 1000));
      const e = Math.min(a.pcm.length, Math.round(((to - a.at) * RATE) / 1000));
      if (e > s) out.push(a.pcm.subarray(s, e));
    }
    const pcm = new Int16Array(out.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of out) {
      pcm.set(p, o);
      o += p.length;
    }
    return pcm;
  }

  /**
   * from~to 를 샘플 칸 그대로 꺼낸다: 칸은 base(연결 시작)부터 센다 — 칸 번호 = round((시각 - base) × 16).
   * 소리가 없는 칸(끊긴 곳·링 앞)은 0(무음), 그 수가 filled. 앞뒤로 이어 부르면 칸이 겹치거나 빠지지 않는다(Soniox 연결, sonioxline.ts).
   */
  extractFilled(base: number, from: number, to: number): { pcm: Int16Array; filled: number } {
    const idx = (t: number) => Math.round(((t - base) * RATE) / 1000);
    const start = idx(from);
    const n = Math.max(0, idx(to) - start);
    const pcm = new Int16Array(n);
    const have = new Uint8Array(n);
    for (const a of this.parts) {
      const s = idx(a.at) - start;
      const lo = Math.max(0, s);
      const hi = Math.min(n, s + a.pcm.length);
      if (hi <= lo) continue;
      pcm.set(a.pcm.subarray(lo - s, hi - s), lo);
      have.fill(1, lo, hi);
    }
    let filled = 0;
    for (let i = 0; i < n; i++) if (!have[i]) filled++;
    return { pcm, filled };
  }
}

export class RollingLine {
  private readonly seg = new Segmenter();
  private readonly hp = new HighPass(150);
  private readonly ring = new AudioRing();
  /** 열려 있는 문단의 시작(녹음 시각). 말이 없으면 null */
  private anchor: number | null = null;
  /** 받은 소리의 끝(녹음 시각) */
  private audioEnd = 0;
  /** 마지막으로 확인된 말의 끝(Segmenter 확정 덩어리 끝) */
  private speechEnd = 0;
  /** 마지막 중간 받아쓰기가 본 소리의 끝 */
  private lastRunEnd = 0;
  private lastPartial = "";
  private id = 1;
  private busy = false;
  private flushing = false;
  private readonly engine: (pcm: Int16Array) => Promise<Heard>;
  private readonly emit: (c: Caption) => void;

  constructor(engine: (pcm: Int16Array) => Promise<Heard>, emit: (c: Caption) => void) {
    this.engine = engine;
    this.emit = emit;
  }

  push(pcm: Int16Array, at: number): void {
    // 소리가 끊겼다 이어지면(다시 연결) 앞 문단은 거기서 확정
    if (this.audioEnd && Math.abs(at - this.audioEnd) > 2000) {
      this.hp.reset();
      if (this.anchor !== null) this.flushing = true;
    }
    const f = this.hp.process(pcm);
    this.ring.push(f, at);
    for (const c of this.seg.push(f, at)) {
      if (this.anchor === null && !this.flushing) this.anchor = c.at - PAD_MS;
      if (c.final) this.speechEnd = Math.max(this.speechEnd, c.at + msOf(c.pcm.length));
    }
    this.audioEnd = at + msOf(pcm.length);
    void this.work();
  }

  /** 연결 끊김: 하던 문단을 확정 */
  flush(): void {
    const c = this.seg.flush();
    if (c) this.speechEnd = Math.max(this.speechEnd, c.at + msOf(c.pcm.length));
    if (this.anchor !== null) this.flushing = true;
    void this.work();
  }

  /** 지금 할 일: 확정이 먼저, 아니면 중간 다시 받아쓰기 */
  private next(): { kind: "final" | "partial"; from: number; to: number } | null {
    const a = this.anchor;
    if (a === null) return null;
    const speaking = this.seg.isSpeaking;
    const quiet = speaking ? 0 : this.audioEnd - this.speechEnd;
    const paraMs = this.speechEnd - a;
    if (this.flushing) return { kind: "final", from: a, to: Math.max(this.speechEnd, a) + PAD_MS };
    if (this.speechEnd > a && ((quiet >= PAUSE_MS && paraMs >= MIN_PARA_MS) || quiet >= LONG_PAUSE_MS)) {
      return { kind: "final", from: a, to: this.speechEnd + PAD_MS };
    }
    if (this.audioEnd - a >= MAX_PARA_MS) {
      // 쉬지 않고 이어지는 말: 마지막 쉼에서, 쉼이 너무 앞이면 그냥 25초에서 끊는다
      const cut = this.speechEnd - a >= 5000 ? this.speechEnd + PAD_MS : a + MAX_PARA_MS;
      return { kind: "final", from: a, to: cut };
    }
    // 말이 이어지는 중이고 새 소리가 충분히 쌓였으면 지금까지를 다시
    if ((speaking || this.speechEnd > this.lastRunEnd) && this.audioEnd - Math.max(this.lastRunEnd, a) >= STEP_MS) {
      return { kind: "partial", from: a, to: this.audioEnd };
    }
    return null;
  }

  private async work(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      for (let job = this.next(); job; job = this.next()) {
        const pcm = this.ring.extract(job.from, job.to);
        let text = "";
        try {
          text = pcm.length >= RATE / 2 ? cleanText((await this.engine(normalize(pcm))).text) : "";
        } catch {
          text = "";
        }
        const at = new Date(job.from + PAD_MS).toISOString();
        if (job.kind === "partial") {
          this.lastRunEnd = job.to;
          if (text && text !== this.lastPartial && this.anchor === job.from) {
            this.lastPartial = text;
            this.emit({ id: this.id, at, text, final: false, lagMs: Math.round(Date.now() - job.to) });
          }
          continue;
        }
        // 확정: 문단 하나 끝. 빈 글이면(잡음) 화면에 나간 중간 자막을 지우려고 빈 확정을 보낸다
        this.emit({ id: this.id, at, text, final: true, lagMs: Math.round(Date.now() - job.to) });
        this.id++;
        this.lastPartial = "";
        this.lastRunEnd = job.to;
        this.flushing = false;
        // 확정 뒤에 이미 새 말이 시작됐으면 거기서 이어서, 아니면 다음 말이 올 때
        this.anchor = this.seg.isSpeaking || this.speechEnd > job.to ? job.to - PAD_MS : null;
      }
    } finally {
      this.busy = false;
    }
  }
}
