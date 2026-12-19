// 자료 표(sources·chunks·chunks_fts·chunk_vecs — DB v51, O-71) 읽고 쓰기.
// i18n-ignore-file — 개발자 오류·로그만
//   - 원본은 고치지 않는다: 같은 ref 의 글이 바뀌면 새 줄 + 옛 줄 superseded(조각·색인·벡터는 걷음, 글은 남김).
//   - 같은 ref·같은 hash 는 다시 넣지 않는다(멱등 — 다시 훑어도 같은 결과).
import type { DatabaseSync } from "node:sqlite";
import { approxTokens, chunkText, indexTerms, sha } from "./text.ts";

export const SOURCE_KINDS = ["heard", "talk", "meeting", "diary", "memo", "reading", "share", "video", "notification", "chat", "ledger", "workout", "meal", "travel", "record"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export interface SourceInput {
  kind: SourceKind;
  /** 어디서 왔나: 「표:번호」, 「video:<채널>/<파일>」, 「share:<메시지 id>」 */
  ref: string;
  url?: string | null;
  title: string;
  /** 그 일이 있었던 때(ISO 또는 YYYY-MM-DD) */
  capturedAt: string;
  via?: string;
  text: string;
  meta?: Record<string, unknown> | null;
}

export interface SourceRow {
  id: number;
  kind: SourceKind;
  ref: string;
  url: string | null;
  title: string;
  capturedAt: string;
  via: string;
  text: string;
  hash: string;
  status: "pending" | "indexed" | "failed" | "superseded" | "gone";
  meta: Record<string, unknown> | null;
}

export interface ChunkRow {
  id: number;
  sourceId: number;
  ord: number;
  text: string;
  context: string;
  contextBy: string;
}

type Row = Record<string, unknown>;
const toSource = (r: Row): SourceRow => ({
  id: Number(r.id),
  kind: String(r.kind) as SourceKind,
  ref: String(r.ref),
  url: (r.url as string | null) ?? null,
  title: String(r.title),
  capturedAt: String(r.captured_at),
  via: String(r.captured_via),
  text: String(r.text),
  hash: String(r.hash),
  status: String(r.status) as SourceRow["status"],
  meta: r.meta ? (JSON.parse(String(r.meta)) as Record<string, unknown>) : null,
});
const toChunk = (r: Row): ChunkRow => ({ id: Number(r.id), sourceId: Number(r.source_id), ord: Number(r.ord), text: String(r.text), context: String(r.context), contextBy: String(r.context_by) });

/** 자료 종류 이름(맥락 줄·인용에 쓰는 한국어 — 화면 글은 web i18n) */
export const KIND_LABEL: Record<SourceKind, string> = {
  heard: "들은 대화",
  talk: "대화 정리",
  meeting: "회의록",
  diary: "일기",
  memo: "메모",
  reading: "독서",
  share: "공유한 글",
  video: "영상 글",
  notification: "폰 알림",
  chat: "OTTO 대화",
  ledger: "가계부",
  workout: "운동",
  meal: "식사",
  travel: "여행",
  record: "기록",
};

/** 기록 앱에서 온 자료 종류(O-72) — 모델이 붙일 곳을 고르지 않는다(쪽의 「기록」 칸이 코드로 센다) */
export const RECORD_KINDS: readonly SourceKind[] = ["ledger", "workout", "meal", "travel", "record"];

/** 규칙으로 만든 맥락 한 줄: 「일기 · 2026-11-12 · 새벽 러닝」 */
export function ruleContext(s: Pick<SourceRow, "kind" | "title" | "capturedAt">): string {
  return [KIND_LABEL[s.kind], s.capturedAt.slice(0, 10), s.title.trim()].filter(Boolean).join(" · ");
}

/** 색인·임베딩에 넣는 글 = 맥락 줄 + 조각 */
export const embedText = (c: Pick<ChunkRow, "context" | "text">): string => (c.context ? `${c.context}\n${c.text}` : c.text);

export class SourceStore {
  readonly db: DatabaseSync;
  private readonly now: () => number;
  /** 벡터가 바뀔 때마다 오른다(찾기의 메모리 벡터 묶음이 다시 읽을지 본다) */
  version = 0;

  constructor(db: DatabaseSync, now: () => number = Date.now) {
    this.db = db;
    this.now = now;
  }

  private iso(): string {
    return new Date(this.now()).toISOString();
  }

  /** 자료 하나 넣기. 같은 ref·같은 글이면 그대로(created false). 글이 바뀌었으면 새 줄 + 옛 줄 닫기 */
  put(i: SourceInput): { id: number; created: boolean } {
    const text = i.text.trim();
    const hash = sha(`${i.kind}\n${i.title}\n${i.url ?? ""}\n${text}`);
    const had = this.db.prepare("SELECT id, status FROM sources WHERE ref = ? AND hash = ?").get(i.ref, hash) as { id: number; status: string } | undefined;
    if (had) {
      // 지웠다가(gone) 같은 글로 되살아난 원래 줄 — 다시 색인
      if (had.status === "gone") this.db.prepare("UPDATE sources SET status = 'pending', updated_at = ? WHERE id = ?").run(this.iso(), had.id);
      return { id: Number(had.id), created: false };
    }
    const at = this.iso();
    this.db.exec("SAVEPOINT src_put");
    try {
      const r = this.db
        .prepare("INSERT INTO sources (kind, ref, url, title, captured_at, captured_via, text, hash, status, meta, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)")
        .run(i.kind, i.ref, i.url ?? null, i.title.slice(0, 300), i.capturedAt, i.via ?? "", text, hash, i.meta ? JSON.stringify(i.meta) : null, at, at);
      const id = Number(r.lastInsertRowid);
      const olds = this.db.prepare("SELECT id FROM sources WHERE ref = ? AND id <> ? AND status NOT IN ('superseded', 'gone')").all(i.ref, id) as { id: number }[];
      for (const o of olds) {
        this.dropChunks(Number(o.id));
        this.db.prepare("UPDATE sources SET status = 'superseded', superseded_by = ?, updated_at = ? WHERE id = ?").run(id, at, o.id);
      }
      this.db.exec("RELEASE src_put");
      return { id, created: true };
    } catch (e) {
      this.db.exec("ROLLBACK TO src_put");
      this.db.exec("RELEASE src_put");
      throw e;
    }
  }

  /** 원래 줄이 사라짐(사용자가 지움): 조각·색인·벡터를 걷고 status gone. 글은 남긴다 */
  markGone(sourceId: number): void {
    this.dropChunks(sourceId);
    this.db.prepare("UPDATE sources SET status = 'gone', updated_at = ? WHERE id = ?").run(this.iso(), sourceId);
  }

  private dropChunks(sourceId: number): void {
    const n = this.db.prepare("DELETE FROM chunks WHERE source_id = ?").run(sourceId).changes;
    if (n) this.version++;
  }

  /** 살아 있는(닫히거나 사라지지 않은) 자료 — ref 앞머리로 */
  liveByRefPrefix(prefix: string): { id: number; ref: string }[] {
    return (this.db.prepare("SELECT id, ref FROM sources WHERE ref >= ? AND ref < ? AND status NOT IN ('superseded', 'gone')").all(prefix, `${prefix}\uffff`) as Row[]).map((r) => ({ id: Number(r.id), ref: String(r.ref) }));
  }

  get(id: number): SourceRow | null {
    const r = this.db.prepare("SELECT * FROM sources WHERE id = ?").get(id) as Row | undefined;
    return r ? toSource(r) : null;
  }

  /** 아직 조각을 안 낸 자료 */
  pending(limit = 200): SourceRow[] {
    return (this.db.prepare("SELECT * FROM sources WHERE status = 'pending' ORDER BY id LIMIT ?").all(limit) as Row[]).map(toSource);
  }

  /** 조각 내고 낱말 색인(규칙 맥락 줄). 이미 조각이 있으면 걷고 다시 */
  index(s: SourceRow): number {
    const parts = chunkText(s.text);
    const context = ruleContext(s);
    this.db.exec("SAVEPOINT src_index");
    try {
      this.dropChunks(s.id);
      const ins = this.db.prepare("INSERT INTO chunks (source_id, ord, text, context, context_by, token_count) VALUES (?, ?, ?, ?, 'rule', ?)");
      const fts = this.db.prepare("INSERT INTO chunks_fts (rowid, terms) VALUES (?, ?)");
      parts.forEach((p, ord) => {
        const id = Number(ins.run(s.id, ord, p, context, approxTokens(p)).lastInsertRowid);
        fts.run(id, indexTerms(`${context}\n${p}`));
      });
      this.db.prepare("UPDATE sources SET status = ?, updated_at = ? WHERE id = ?").run(parts.length ? "indexed" : "failed", this.iso(), s.id);
      this.db.exec("RELEASE src_index");
      return parts.length;
    } catch (e) {
      this.db.exec("ROLLBACK TO src_index");
      this.db.exec("RELEASE src_index");
      throw e;
    }
  }

  /** 맥락 줄을 모델이 쓴 것으로 바꾼다 — 색인을 다시 넣고 벡터는 지운다(다시 만듦) */
  setContext(chunkId: number, context: string, by: string): void {
    const c = this.db.prepare("SELECT * FROM chunks WHERE id = ?").get(chunkId) as Row | undefined;
    if (!c) return;
    this.db.prepare("UPDATE chunks SET context = ?, context_by = ? WHERE id = ?").run(context, by, chunkId);
    this.db.prepare("DELETE FROM chunks_fts WHERE rowid = ?").run(chunkId);
    this.db.prepare("INSERT INTO chunks_fts (rowid, terms) VALUES (?, ?)").run(chunkId, indexTerms(`${context}\n${String(c.text)}`));
    if (this.db.prepare("DELETE FROM chunk_vecs WHERE chunk_id = ?").run(chunkId).changes) this.version++;
  }

  /** 맥락 줄이 아직 규칙 줄인 조각(모델로 다시 쓸 것) — 자료별로 묶어 */
  chunksNeedingContext(limit = 100): ChunkRow[] {
    return (
      this.db.prepare("SELECT c.* FROM chunks c JOIN sources s ON s.id = c.source_id WHERE c.context_by = 'rule' AND s.status = 'indexed' ORDER BY c.source_id, c.ord LIMIT ?").all(limit) as Row[]
    ).map(toChunk);
  }

  chunksOf(sourceId: number): ChunkRow[] {
    return (this.db.prepare("SELECT * FROM chunks WHERE source_id = ? ORDER BY ord").all(sourceId) as Row[]).map(toChunk);
  }

  /** 이 모델의 벡터가 없는 조각 */
  chunksWithoutVec(model: string, limit = 64): ChunkRow[] {
    return (
      this.db.prepare("SELECT c.* FROM chunks c LEFT JOIN chunk_vecs v ON v.chunk_id = c.id AND v.model = ? WHERE v.chunk_id IS NULL ORDER BY c.id LIMIT ?").all(model, limit) as Row[]
    ).map(toChunk);
  }

  putVecs(model: string, rows: { chunkId: number; vec: Float32Array }[]): void {
    const st = this.db.prepare("INSERT OR REPLACE INTO chunk_vecs (chunk_id, model, dim, vec) VALUES (?, ?, ?, ?)");
    this.db.exec("SAVEPOINT src_vec");
    for (const r of rows) st.run(r.chunkId, model, r.vec.length, new Uint8Array(r.vec.buffer, r.vec.byteOffset, r.vec.byteLength));
    this.db.exec("RELEASE src_vec");
    if (rows.length) this.version++;
  }

  /** 다른 모델의 옛 벡터 걷기(모델을 바꾼 뒤) */
  dropOtherVecs(model: string): number {
    const n = Number(this.db.prepare("DELETE FROM chunk_vecs WHERE model <> ?").run(model).changes);
    if (n) this.version++;
    return n;
  }

  stats(): { sources: Record<string, number>; chunks: number; vecs: Record<string, number>; contextByModel: number; chars: number } {
    const sources: Record<string, number> = {};
    for (const r of this.db.prepare("SELECT kind, count(*) AS n FROM sources WHERE status = 'indexed' GROUP BY kind").all() as Row[]) sources[String(r.kind)] = Number(r.n);
    const vecs: Record<string, number> = {};
    for (const r of this.db.prepare("SELECT model, count(*) AS n FROM chunk_vecs GROUP BY model").all() as Row[]) vecs[String(r.model)] = Number(r.n);
    const c = this.db.prepare("SELECT count(*) AS n, sum(length(text)) AS chars, sum(context_by <> 'rule') AS ctx FROM chunks").get() as Row;
    return { sources, chunks: Number(c.n), vecs, contextByModel: Number(c.ctx ?? 0), chars: Number(c.chars ?? 0) };
  }

  getKv(key: string): string | undefined {
    return (this.db.prepare("SELECT value FROM kv WHERE key = ?").get(key) as { value: string } | undefined)?.value;
  }

  setKv(key: string, value: string): void {
    this.db.prepare("INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
  }
}
