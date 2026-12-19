// 시험용 가짜 임베딩(O-71) — 뜻은 모르고 길만 본다. 저장소 시험(sources.test.ts·recall-eval.test.ts)만 쓴다.
// i18n-ignore-file — 시험 도구
import type { Embedder } from "./embed.ts";
import { indexTerms } from "./text.ts";

/** 가짜 임베딩: 한글 두 글자·영문 낱말을 64칸에 해시해 세고 길이 1로 */
export class FakeEmbedder implements Embedder {
  readonly model = "fake-64";
  calls = 0;
  async embed(texts: string[]): Promise<Float32Array[]> {
    this.calls++;
    return texts.map((t) => {
      const v = new Float32Array(64);
      for (const tok of indexTerms(t).split(" ")) {
        if (!tok) continue;
        let h = 0;
        for (const ch of tok) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
        v[h % 64]! += 1;
      }
      const n = Math.hypot(...v) || 1;
      return v.map((x) => x / n);
    });
  }
}
