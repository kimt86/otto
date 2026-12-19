// 자료 찾기(O-71) — 낱말 찾기(FTS5 bigram, bm25) + 뜻 찾기(벡터, 코사인)를 따로 돌려 순위로만 합친다(RRF, k=60).
// i18n-ignore-file — 개발자 오류만
//   - 두 목록을 먼저 자료(source) 단위로 접는다(자료마다 가장 잘 맞은 조각 하나) — 인용은 자료 단위.
//   - 벡터는 메모리에 한 덩어리로 올려 무차별 내적(정규화된 벡터라 내적 = 코사인). 조각 수만 개까지는 수 ms(O-71 측정).
//   - 거르기: 종류(kinds)·날짜(from 이상, to 미만 — captured_at 글자 비교. 날짜만 쓴 자료와 ISO 시각이 섞여 있어 YYYY-MM-DD 로 준다).
//   - like: 예전 찾기(낱말별 LIKE + 맞은 낱말 수 순위 — memory/facts.ts 방식)를 같은 자료에 — 평가 기준선.
import type { DatabaseSync } from "node:sqlite";
import { terms } from "../memory/facts.ts";
import type { Embedder } from "./embed.ts";
import type { SourceKind, SourceStore } from "./store.ts";
import { matchQuery } from "./text.ts";

export const RRF_K = 60;
/** 목록마다 몇 개까지 보고 합치나 */
const DEPTH = 50;

export type SearchMode = "hybrid" | "keyword" | "vector" | "like";

export interface SearchOptions {
  kinds?: SourceKind[];
  from?: string;
  to?: string;
  limit?: number;
  mode?: SearchMode;
  /** 뜻 찾기를 이만큼만 기다린다(임베딩 서버가 꺼져 있어 띄우는 동안 — 넘으면 낱말 찾기만, 서버는 계속 뜬다). 없으면 끝까지 */
  waitMs?: number;
}

/** 웹 찾기·도구가 뜻 찾기를 기다리는 시간 */
export const VECTOR_WAIT_WEB_MS = 2500;
export const VECTOR_WAIT_TOOL_MS = 20_000;

export interface Citation {
  sourceId: number;
  chunkId: number;
  kind: SourceKind;
  ref: string;
  title: string;
  /** 그 일이 있었던 때(captured_at) */
  at: string;
  url: string | null;
  /** 맞은 조각 둘레 글 */
  snippet: string;
  /** 맞은 조각 전체(답에 인용할 근거) */
  text: string;
  score: number;
  /** 어느 찾기에서 나왔나 */
  via: ("keyword" | "vector")[];
  meta: Record<string, unknown> | null;
}

export interface SearchResult {
  hits: Citation[];
  /** 벡터 찾기를 못 했으면 이유(임베딩 서버 없음 등) — 낱말 찾기만으로 답함 */
  vectorError: string | null;
  ms: number;
}

type Row = Record<string, unknown>;

/** 메모리 벡터 묶음(한 모델) */
class VectorIndex {
  private version = -1;
  private model = "";
  dim = 0;
  ids: Int32Array = new Int32Array(0);
  sources: Int32Array = new Int32Array(0);
  kinds: string[] = [];
  ats: string[] = [];
  mat: Float32Array = new Float32Array(0);

  load(store: SourceStore, model: string): void {
    if (this.version === store.version && this.model === model) return;
    const rows = store.db
      .prepare("SELECT v.chunk_id, v.dim, v.vec, c.source_id, s.kind, s.captured_at FROM chunk_vecs v JOIN chunks c ON c.id = v.chunk_id JOIN sources s ON s.id = c.source_id WHERE v.model = ? AND s.status = 'indexed' ORDER BY v.chunk_id")
      .all(model) as Row[];
    const dim = rows.length ? Number(rows[0]!.dim) : 0;
    const mat = new Float32Array(rows.length * dim);
    const ids = new Int32Array(rows.length);
    const sources = new Int32Array(rows.length);
    const kinds: string[] = [];
    const ats: string[] = [];
    rows.forEach((r, i) => {
      const b = r.vec as Uint8Array;
      mat.set(new Float32Array(b.buffer, b.byteOffset, dim), i * dim);
      ids[i] = Number(r.chunk_id);
      sources[i] = Number(r.source_id);
      kinds.push(String(r.kind));
      ats.push(String(r.captured_at));
    });
    Object.assign(this, { version: store.version, model, dim, mat, ids, sources, kinds, ats });
  }

  /** 위 k 개(조각 id, 점수) — 거르기를 지난 것만 */
  top(q: Float32Array, k: number, ok: (i: number) => boolean): { chunkId: number; sourceId: number; score: number }[] {
    const n = this.ids.length;
    const d = this.dim;
    if (!n || q.length !== d) return [];
    const best: { i: number; s: number }[] = [];
    let floor = -Infinity;
    for (let i = 0; i < n; i++) {
      let s = 0;
      const o = i * d;
      for (let j = 0; j < d; j++) s += this.mat[o + j]! * q[j]!;
      if (best.length >= k && s <= floor) continue;
      if (!ok(i)) continue;
      best.push({ i, s });
      if (best.length > k * 4) {
        best.sort((a, b) => b.s - a.s);
        best.length = k;
        floor = best[k - 1]!.s;
      }
    }
    best.sort((a, b) => b.s - a.s);
    return best.slice(0, k).map((x) => ({ chunkId: this.ids[x.i]!, sourceId: this.sources[x.i]!, score: x.s }));
  }
}

/** 순위 목록들 → RRF 점수(자료 단위). 목록 안 같은 자료는 첫 번째만 */
export function rrf(lists: { sourceId: number; chunkId: number }[][], k = RRF_K): Map<number, { score: number; chunkId: number; via: number[] }> {
  const out = new Map<number, { score: number; chunkId: number; via: number[] }>();
  lists.forEach((list, li) => {
    const seen = new Set<number>();
    let rank = 0;
    for (const h of list) {
      if (seen.has(h.sourceId)) continue;
      seen.add(h.sourceId);
      rank++;
      const cur = out.get(h.sourceId);
      if (cur) {
        cur.score += 1 / (k + rank);
        cur.via.push(li);
      } else out.set(h.sourceId, { score: 1 / (k + rank), chunkId: h.chunkId, via: [li] });
    }
  });
  return out;
}

/** 조각 글에서 낱말 둘레 한 줄 */
export function snippetOf(text: string, ts: string[], size = 120): string {
  const flat = text.replace(/[#*_>`]/g, "").replace(/\s+/g, " ").trim();
  if (flat.length <= size) return flat;
  const low = flat.toLowerCase();
  const at = ts.map((t) => low.indexOf(t)).filter((i) => i >= 0).sort((a, b) => a - b)[0] ?? 0;
  const start = Math.max(0, Math.min(at - Math.floor(size / 3), flat.length - size));
  return `${start > 0 ? "…" : ""}${flat.slice(start, start + size).trim()}${start + size < flat.length ? "…" : ""}`;
}

export class SourceSearch {
  private readonly store: SourceStore;
  private readonly embedder: () => Embedder | null;
  private readonly vecs = new VectorIndex();

  constructor(store: SourceStore, embedder: () => Embedder | null) {
    this.store = store;
    this.embedder = embedder;
  }

  private get db(): DatabaseSync {
    return this.store.db;
  }

  private filterSql(o: SearchOptions): { sql: string; args: string[] } {
    const parts: string[] = ["s.status = 'indexed'"];
    const args: string[] = [];
    if (o.kinds?.length) {
      parts.push(`s.kind IN (${o.kinds.map(() => "?").join(", ")})`);
      args.push(...o.kinds);
    }
    if (o.from) {
      parts.push("s.captured_at >= ?");
      args.push(o.from);
    }
    if (o.to) {
      parts.push("s.captured_at < ?");
      args.push(o.to);
    }
    return { sql: parts.join(" AND "), args };
  }

  /** 낱말 찾기(bm25 순) */
  keyword(q: string, o: SearchOptions = {}, depth = DEPTH): { sourceId: number; chunkId: number }[] {
    const m = matchQuery(q);
    if (!m) return [];
    const f = this.filterSql(o);
    return (
      this.db
        .prepare(`SELECT c.id AS chunk_id, c.source_id FROM chunks_fts JOIN chunks c ON c.id = chunks_fts.rowid JOIN sources s ON s.id = c.source_id WHERE chunks_fts MATCH ? AND ${f.sql} ORDER BY bm25(chunks_fts) LIMIT ?`)
        .all(m, ...f.args, depth) as Row[]
    ).map((r) => ({ chunkId: Number(r.chunk_id), sourceId: Number(r.source_id) }));
  }

  /** 예전 찾기(낱말별 LIKE, 맞은 낱말 수·길이 순 — 기준선) */
  like(q: string, o: SearchOptions = {}, depth = DEPTH): { sourceId: number; chunkId: number }[] {
    const ts = terms(q);
    if (!ts.length) return [];
    const f = this.filterSql(o);
    const rows = this.db
      .prepare(`SELECT c.id AS chunk_id, c.source_id, c.context || ' ' || c.text AS hay, s.captured_at FROM chunks c JOIN sources s ON s.id = c.source_id WHERE (${ts.map(() => "(c.context || ' ' || c.text) LIKE ?").join(" OR ")}) AND ${f.sql} LIMIT 2000`)
      .all(...ts.map((t) => `%${t}%`), ...f.args) as Row[];
    return rows
      .map((r) => {
        const hay = String(r.hay).toLowerCase();
        const score = ts.filter((t) => hay.includes(t)).reduce((a, t) => a + 1 + t.length / 4, 0);
        return { chunkId: Number(r.chunk_id), sourceId: Number(r.source_id), score, at: String(r.captured_at) };
      })
      .sort((a, b) => b.score - a.score || (a.at < b.at ? 1 : -1))
      .slice(0, depth);
  }

  /** 뜻 찾기(코사인 순). 임베딩을 못 하면 던진다 */
  async vector(q: string, o: SearchOptions = {}, depth = DEPTH): Promise<{ sourceId: number; chunkId: number; score: number }[]> {
    const e = this.embedder();
    if (!e) throw new Error("임베딩 서버 없음");
    const [qv] = await e.embed([q], "query");
    this.vecs.load(this.store, e.model);
    const kinds = o.kinds?.length ? new Set<string>(o.kinds) : null;
    return this.vecs.top(qv!, depth, (i) => (!kinds || kinds.has(this.vecs.kinds[i]!)) && (!o.from || this.vecs.ats[i]! >= o.from) && (!o.to || this.vecs.ats[i]! < o.to));
  }

  async search(q: string, o: SearchOptions = {}): Promise<SearchResult> {
    const t0 = Date.now();
    const mode = o.mode ?? "hybrid";
    const limit = o.limit ?? 8;
    const lists: { sourceId: number; chunkId: number }[][] = [];
    const via: ("keyword" | "vector")[] = [];
    let vectorError: string | null = null;
    if (mode === "like") {
      lists.push(this.like(q, o));
      via.push("keyword");
    }
    if (mode === "hybrid" || mode === "keyword") {
      lists.push(this.keyword(q, o));
      via.push("keyword");
    }
    if (mode === "hybrid" || mode === "vector") {
      try {
        const v = this.vector(q, o);
        let timer: NodeJS.Timeout | undefined;
        const capped = o.waitMs === undefined ? v : Promise.race([v, new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error("임베딩 서버를 켜는 중")), o.waitMs)))]);
        v.catch(() => {});
        lists.push(await capped.finally(() => clearTimeout(timer)));
        via.push("vector");
      } catch (e) {
        vectorError = e instanceof Error ? e.message : String(e);
      }
    }
    const fused = [...rrf(lists)].sort((a, b) => b[1].score - a[1].score).slice(0, limit);
    const ts = terms(q);
    const hits: Citation[] = [];
    const getChunk = this.db.prepare("SELECT c.text, s.* FROM chunks c JOIN sources s ON s.id = c.source_id WHERE c.id = ?");
    for (const [sourceId, f] of fused) {
      const r = getChunk.get(f.chunkId) as Row | undefined;
      if (!r) continue;
      hits.push({
        sourceId,
        chunkId: f.chunkId,
        kind: String(r.kind) as SourceKind,
        ref: String(r.ref),
        title: String(r.title),
        at: String(r.captured_at),
        url: (r.url as string | null) ?? null,
        snippet: snippetOf(String(r.text), ts),
        text: String(r.text),
        score: Math.round(f.score * 1e5) / 1e5,
        via: [...new Set(f.via.map((i) => via[i]!))],
        meta: r.meta ? (JSON.parse(String(r.meta)) as Record<string, unknown>) : null,
      });
    }
    return { hits, vectorError, ms: Date.now() - t0 };
  }
}
