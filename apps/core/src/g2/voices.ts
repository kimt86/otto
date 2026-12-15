// 목소리 이름 붙이기(2026-10-30 사용자 「목소리 학습 전용 페이지 하나 개설해 — 구분되는 목소리 샘플들 보여 주면 거기에 내가 답 줄게」):
// 측정(research/2026-10-30-목소리-구별)이 묶은 목소리 무리에서 고른 샘플(<data>/voice/samples.json + samples/<id>.wav — samples.py 가 만든다)을
// 웹 G2 → 목소리 칸에 보이고, 사용자가 붙인 이름을 <data>/voice/labels.json 에 둔다({id: 이름}). 이름은 다음 단계(누구 목소리인지 알아보기)의 정답이다.
// 소리 파일은 data 안(git 밖)에만 있고 Access 뒤 웹 API 로만 나간다.
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

export interface VoiceSample {
  id: string;
  /** 모델이 묶은 무리(g1 이 가장 큼, etc 는 작은 무리·안 묶인 것) */
  group: string;
  /** 그 무리 조각 수(etc 는 0) */
  groupSize: number;
  /** 말한 때(유닉스 ms) */
  at: number;
  dur: number;
  /** 그때 받아쓴 글 앞부분 */
  text: string;
}

export interface VoiceView {
  samples: (VoiceSample & { name: string | null })[];
  /** 지금까지 붙인 이름(많이 쓴 차례) */
  names: string[];
}

const ID = /^v\d{3}$/;
/** 이름 한도 */
export const NAME_MAX = 20;

export class VoiceSamples {
  private readonly dir: string;

  constructor(dataDir: string) {
    this.dir = path.join(dataDir, "voice");
  }

  private samples(): VoiceSample[] {
    const f = path.join(this.dir, "samples.json");
    if (!existsSync(f)) return [];
    try {
      const j = JSON.parse(readFileSync(f, "utf8")) as { samples?: unknown };
      return Array.isArray(j.samples) ? (j.samples as VoiceSample[]).filter((s) => typeof s?.id === "string" && ID.test(s.id)) : [];
    } catch {
      return [];
    }
  }

  private labels(): Record<string, string> {
    const f = path.join(this.dir, "labels.json");
    if (!existsSync(f)) return {};
    try {
      const j = JSON.parse(readFileSync(f, "utf8")) as unknown;
      return j && typeof j === "object" ? (j as Record<string, string>) : {};
    } catch {
      return {};
    }
  }

  view(): VoiceView {
    const labels = this.labels();
    const count = new Map<string, number>();
    for (const n of Object.values(labels)) count.set(n, (count.get(n) ?? 0) + 1);
    return {
      samples: this.samples().map((s) => ({ ...s, name: labels[s.id] ?? null })),
      names: [...count.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n),
    };
  }

  /** 소리 파일 경로(없는 번호면 null) */
  audioPath(id: string): string | null {
    if (!ID.test(id)) return null;
    const f = path.join(this.dir, "samples", `${id}.wav`);
    return existsSync(f) && this.samples().some((s) => s.id === id) ? f : null;
  }

  /** 이름표 붙은 조각: 이름 → 조각 번호들과 길이(목소리 알아보기의 정답, voice-id.ts) */
  named(): Map<string, { id: string; dur: number }[]> {
    const labels = this.labels();
    const out = new Map<string, { id: string; dur: number }[]>();
    for (const s of this.samples()) {
      const n = labels[s.id];
      if (n) out.set(n, [...(out.get(n) ?? []), { id: s.id, dur: s.dur }]);
    }
    return out;
  }

  /** 이름 붙이기(null·빈 글이면 지움). 없는 번호면 false */
  setName(id: string, name: string | null): boolean {
    if (!ID.test(id) || !this.samples().some((s) => s.id === id)) return false;
    const labels = this.labels();
    const n = name?.replace(/\s+/g, " ").trim().slice(0, NAME_MAX) ?? "";
    if (n) labels[id] = n;
    else delete labels[id];
    const f = path.join(this.dir, "labels.json");
    writeFileSync(`${f}.tmp`, JSON.stringify(labels, null, 1));
    renameSync(`${f}.tmp`, f);
    return true;
  }
}
