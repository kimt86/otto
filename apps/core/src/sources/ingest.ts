// 자료 받아들이기 한 차례(O-71): 모으기(collect) → 조각·낱말 색인(index) → [맥락 줄(모델, 열쇠 있을 때만)] → 벡터(embed).
// i18n-ignore-file — 로그만
//   sources 모듈이 background 에서 몇 분마다 부르고(뒤채움도 같은 길 — 처음엔 cursor 가 비어 전부), 공유가 오면 바로 한 번 더 부른다.
//   한 차례에 너무 오래 붙잡지 않게 벡터는 maxEmbed 조각까지만 — 남은 것은 다음 차례.
import { collectOnce, type CollectOptions, type CollectReport } from "./collect.ts";
import type { ContextWriter } from "./context.ts";
import type { Embedder } from "./embed.ts";
import { embedText, type SourceStore } from "./store.ts";

export const EMBED_BATCH = 32;

export interface IngestReport {
  collect: CollectReport;
  indexed: number;
  chunks: number;
  contexts: number;
  embedded: number;
  embedMs: number;
  embedError: string | null;
  contextError: string | null;
}

export interface IngestDeps {
  store: SourceStore;
  embedder: () => Embedder | null;
  context?: () => ContextWriter | null;
  /** false 면 모으기를 건너뛴다(시험·이미 넣은 자료만 색인) */
  collect?: CollectOptions | false;
  log?: (m: string) => void;
}

export class Ingestor {
  private readonly d: IngestDeps;
  private running: Promise<IngestReport> | null = null;
  private readonly listeners: ((indexed: { id: number; kind: string }[]) => void)[] = [];

  constructor(d: IngestDeps) {
    this.d = d;
  }

  /** 한 차례에 새로 색인한 자료를 듣는다(주제 쪽 붙이기 — O-72). 벡터까지 만든 뒤 부른다 */
  onIndexed(fn: (indexed: { id: number; kind: string }[]) => void): void {
    this.listeners.push(fn);
  }

  /** 한 차례(이미 도는 중이면 그 결과를 기다린다) */
  run(o: { maxEmbed?: number; maxContext?: number } = {}): Promise<IngestReport> {
    if (this.running) return this.running;
    this.running = this.once(o).finally(() => (this.running = null));
    return this.running;
  }

  private async once(o: { maxEmbed?: number; maxContext?: number }): Promise<IngestReport> {
    const { store } = this.d;
    const collect = this.d.collect === false ? { added: {}, gone: 0, ms: 0 } : collectOnce(store, this.d.collect);
    let indexed = 0;
    let chunks = 0;
    const fresh: { id: number; kind: string }[] = [];
    for (;;) {
      const batch = store.pending(200);
      if (!batch.length) break;
      for (const s of batch) {
        const n = store.index(s);
        chunks += n;
        indexed++;
        if (n) fresh.push({ id: s.id, kind: s.kind });
      }
    }
    // 맥락 줄(모델) — 벡터보다 먼저(맥락이 바뀌면 벡터를 다시 만들어야 하므로)
    let contexts = 0;
    let contextError: string | null = null;
    const cw = this.d.context?.() ?? null;
    if (cw) {
      try {
        contexts = await cw.run(store, o.maxContext ?? 200);
      } catch (e) {
        contextError = e instanceof Error ? e.message : String(e);
      }
    }
    let embedded = 0;
    let embedMs = 0;
    let embedError: string | null = null;
    const e = this.d.embedder();
    if (e) {
      const t0 = Date.now();
      const max = o.maxEmbed ?? 2000;
      try {
        while (embedded < max) {
          const cs = store.chunksWithoutVec(e.model, Math.min(EMBED_BATCH, max - embedded));
          if (!cs.length) break;
          const vs = await e.embed(cs.map(embedText), "doc");
          store.putVecs(e.model, cs.map((c, i) => ({ chunkId: c.id, vec: vs[i]! })));
          embedded += cs.length;
        }
      } catch (err) {
        embedError = err instanceof Error ? err.message : String(err);
      }
      embedMs = Date.now() - t0;
    }
    if (fresh.length)
      for (const fn of this.listeners)
        try {
          fn(fresh);
        } catch (err) {
          this.d.log?.(`[sources] 색인 알림 실패: ${err instanceof Error ? err.message : String(err)}`);
        }
    const r: IngestReport = { collect, indexed, chunks, contexts, embedded, embedMs, embedError, contextError };
    if (indexed || embedded || contexts || collect.gone || embedError || contextError)
      this.d.log?.(
        `[sources] 자료 ${indexed}개(조각 ${chunks}) 색인${collect.gone ? `, 사라짐 ${collect.gone}` : ""}${contexts ? `, 맥락 줄 ${contexts}` : ""}, 벡터 ${embedded}개 ${embedMs}ms${embedError ? ` — 벡터 실패: ${embedError}` : ""}${contextError ? ` — 맥락 실패: ${contextError}` : ""}`,
      );
    return r;
  }
}
