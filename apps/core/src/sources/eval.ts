// 자료 찾기 시험 셈(O-71) — 질문마다 정답 자료(ref)가 위 k 안에 드나(recall@k)와 첫 정답 순위의 역수(MRR@k).
// i18n-ignore-file — 시험 셈
//   cli.ts eval(실제 자료 사본 + 저장소 밖 질문 파일)과 recall-eval.test.ts(지어낸 자료)가 같이 쓴다.
import type { SearchMode, SourceSearch } from "./search.ts";
import type { SourceStore } from "./store.ts";

export interface EvalQuestion {
  q: string;
  /** 정답 자료 ref(하나라도 위 k 안이면 맞음) */
  gold: string[];
  cat?: string;
}

export interface ModeScore {
  recall: number;
  mrr: number;
  ms: number;
  misses: string[];
  byCat: Record<string, { hit: number; n: number }>;
}

export async function scoreModes(store: SourceStore, search: SourceSearch, qs: EvalQuestion[], modes: SearchMode[], k = 5): Promise<Record<string, ModeScore>> {
  const refOf = store.db.prepare("SELECT ref FROM sources WHERE id = ?");
  const out: Record<string, ModeScore> = {};
  for (const m of modes) {
    // 첫 질문 임베딩(서버 데우기)은 시간에 넣지 않는다
    if ((m === "vector" || m === "hybrid") && qs[0]) await search.search(qs[0].q, { mode: m, limit: k });
    let hit = 0;
    let rr = 0;
    let ms = 0;
    const misses: string[] = [];
    const byCat: Record<string, { hit: number; n: number }> = {};
    for (const x of qs) {
      const t0 = performance.now();
      const r = await search.search(x.q, { mode: m, limit: k });
      ms += performance.now() - t0;
      const refs = r.hits.map((h) => String((refOf.get(h.sourceId) as { ref: string }).ref));
      const rank = refs.findIndex((ref) => x.gold.includes(ref));
      const c = (byCat[x.cat ?? "-"] ??= { hit: 0, n: 0 });
      c.n++;
      if (rank >= 0) {
        hit++;
        rr += 1 / (rank + 1);
        c.hit++;
      } else misses.push(x.q);
    }
    const n = qs.length || 1;
    out[m] = { recall: hit / n, mrr: rr / n, ms: ms / n, misses, byCat };
  }
  return out;
}
