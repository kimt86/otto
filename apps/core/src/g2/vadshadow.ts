// Silero "판단만 기록하는 모드"(상시 청취 ①): 연결은 지금처럼 소리 크기로 여닫고, Silero 가 여닫았다면 어땠을지를 센다.
//   - Silero 로 놓쳤을 말: Soniox 가 확정한 낱말 중 Silero 로 여닫았다면 안 보냈을 곳(말 구간 앞 0.5초 ~ 뒤 4초 밖) — 글자까지 남긴다.
//     이게 0 에 가까워야 Silero 로 바꾼다.
//   - 소리 크기가 놓친 말: Silero 는 말인데 소리 크기로는 안 보낸 곳(무슨 말인지는 모름 — 보내지 않았으니).
//   - Silero 로 보냈을 시간: 말 구간마다 앞 0.5초 ~ 뒤 4초를 이어 붙인 길이 — 지금 보낸 시간(sttMs)과 비교.
// 2026-10-19 녹음 비교(DECISIONS D-14): 사무실 7분 360초 → 313초, 강연 42분 2400초 → 2451초(강연은 계속 말이라 줄지 않음).
import type { Region } from "./silero.ts";
import type { SonioxToken } from "./soniox.ts";

export type ShadowEvent =
  /** Silero 말 구간 하나: 길이, Silero 로 여닫았다면 늘어났을 보낸 시간 */
  | { kind: "region"; ms: number; gateMs: number }
  /** Soniox 가 알아들은 말인데 Silero 로는 안 보냈을 곳 */
  | { kind: "silero_miss"; at: number; ms: number; text: string }
  /** Silero 는 말인데 소리 크기로는 안 보낸 곳 */
  | { kind: "energy_miss"; at: number; ms: number };

/** 이만큼 지난 판단만 매긴다(연결이 열리고 닫히는 게 다 정해진 뒤) */
const SETTLE_MS = 2000;
/** 이보다 짧게 겹치지 않으면 놓친 것으로 치지 않는다(경계 오차) */
const MIN_MISS_MS = 100;

const overlap = (a: Region, b: Region) => Math.max(0, Math.min(a.to, b.to) - Math.max(a.from, b.from));

export class VadShadow {
  private readonly preRoll: number;
  private readonly hangover: number;
  private readonly emit: (e: ShadowEvent) => void;
  /** Silero 로 여닫았다면 보냈을 구간(이어 붙임) */
  private gate: Region[] = [];
  /** 아직 매기지 않은 Silero 말 구간 */
  private regions: Region[] = [];
  /** 소리 크기로 실제 보낸 구간 */
  private sent: Region[] = [];
  /** 아직 매기지 않은 Soniox 확정 낱말(녹음 시각) */
  private words: { from: number; to: number; text: string }[] = [];

  constructor(emit: (e: ShadowEvent) => void, preRoll: number, hangover: number) {
    this.emit = emit;
    this.preRoll = preRoll;
    this.hangover = hangover;
  }

  /** Silero 말 구간이 끝남 */
  region(r: Region): void {
    this.regions.push(r);
    const g = { from: r.from - this.preRoll, to: r.to + this.hangover };
    const last = this.gate.at(-1);
    let added = g.to - g.from;
    if (last && g.from <= last.to) {
      added = Math.max(0, g.to - last.to);
      last.to = Math.max(last.to, g.to);
    } else this.gate.push(g);
    this.emit({ kind: "region", ms: r.to - r.from, gateMs: added });
  }

  /** 소리 크기로 보낸 구간(연결 하나, 열려 있으면 지금까지) */
  sentRange(from: number, to: number): void {
    const last = this.sent.at(-1);
    if (last && last.from === from) last.to = Math.max(last.to, to);
    else this.sent.push({ from, to });
  }

  /** Soniox 확정 낱말들(base = 그 연결의 시작 녹음 시각) */
  finalTokens(base: number, ts: SonioxToken[]): void {
    for (const t of ts) {
      if (t.start_ms === undefined || t.end_ms === undefined || !t.text.trim()) continue;
      this.words.push({ from: base + t.start_ms, to: base + t.end_ms, text: t.text });
    }
  }

  /**
   * 판단이 끝난 곳(processedUntil)까지 매긴다. speakingFrom: Silero 가 지금 말하는 중이면 그 시작(아직 끝나지 않은 구간).
   */
  tick(processedUntil: number, speakingFrom: number | null): void {
    const upto = processedUntil - SETTLE_MS;
    const open: Region | null = speakingFrom === null ? null : { from: speakingFrom - this.preRoll, to: Infinity };
    // Soniox 낱말: Silero 로 여닫았다면 보냈을 구간 밖이면 놓친 것. 이어진 낱말은 한 번에 묶어 알린다
    let miss: { at: number; to: number; text: string } | null = null;
    const flush = () => {
      if (miss && miss.to - miss.at >= MIN_MISS_MS) this.emit({ kind: "silero_miss", at: miss.at, ms: miss.to - miss.at, text: miss.text.trim() });
      miss = null;
    };
    const keep: typeof this.words = [];
    for (const w of this.words) {
      if (w.to > upto) {
        keep.push(w);
        continue;
      }
      const inGate = this.gate.some((g) => overlap(g, w) > 0) || (open !== null && w.to > open.from);
      if (inGate) flush();
      else if (miss) {
        miss.to = w.to;
        miss.text += w.text;
      } else miss = { at: w.from, to: w.to, text: w.text };
    }
    flush();
    this.words = keep;
    // Silero 말 구간: 소리 크기로 보낸 구간에 안 덮인 곳
    const left: Region[] = [];
    for (const r of this.regions) {
      if (r.to > upto) {
        left.push(r);
        continue;
      }
      const out = r.to - r.from - this.sent.reduce((a, s) => a + overlap(r, s), 0);
      if (out >= MIN_MISS_MS) this.emit({ kind: "energy_miss", at: r.from, ms: out });
    }
    this.regions = left;
    // 오래된 구간은 버린다(앞으로 올 낱말·구간은 이보다 뒤)
    const old = upto - 120_000;
    this.gate = this.gate.filter((g) => g.to > old);
    this.sent = this.sent.filter((s) => s.to > old);
  }
}
