// 쪽 합치기와 되돌리기(O-74) — 사용자가 받은 합치기 제안(또는 page_proposal_decide)만 합친다. OTTO 가 스스로 합치지 않는다.
// i18n-ignore-file — 이력·고침 글(쪽 이력에 남는 짧은 글)·개발자 오류
//   합치기(keep ← gone, SAVEPOINT 하나):
//     별칭 → keep 에 더함(없던 것만) · 붙임(attach, 옮김 아님) → keep 으로(done 은 pending — 밤에 keep 을 다시 쓴다, keep 에 이미 있으면 gone 에 둠)
//     기록 묶음 → keep(같은 묶음이 있으면 gone 에 둠) · 잇기 → gone 자리를 keep 으로(제 자신 잇기·겹침은 버림)
//     gone 본문은 page_revisions 에(gone 쪽 줄 — 본문 그대로 남는다) · gone 은 status merged · merged_into keep.
//     merge_log.snapshot 에 되돌릴 것을 모두 적는다.
//   되돌리기(undo): snapshot 대로 붙임·별칭·기록 묶음·잇기·gone 상태를 돌리고, keep 본문이 합친 뒤 바뀌었으면 합치기 전 본문으로(이력 남김),
//     합친 뒤 keep 에 반영된 붙임은 pending 으로(다음 밤에 다시 씀). 제안은 rejected(다시 묻지 않음), 고침(corrections note)에 남김,
//     점검(page_lint duplicate)은 verdict different 로.
import type { PageStore } from "./store.ts";

type Row = Record<string, unknown>;

export interface MergeSnapshot {
  v: 53;
  keep: { title: string; summary: string; body: string; dirtyAt: string | null };
  gone: { title: string; status: string; dirtyAt: string | null };
  /** 옮긴 붙임 [page_sources.id, 옛 state] */
  moved: [number, string][];
  /** keep 에 더한 별칭 norm */
  aliases: string[];
  /** 옮긴 기록 묶음 id */
  records: number[];
  links: { removed: { from: number; to: number; relation: string; by: string; createdAt: string }[]; added: [number, number][] };
}

export interface MergeEntry {
  id: number;
  proposalId: number | null;
  keep: { id: number; title: string };
  gone: { id: number; title: string };
  by: string;
  createdAt: string;
  undoneAt: string | null;
  /** 지금 되돌릴 수 있나(keep 이 살아 있고 gone 이 아직 keep 에 합쳐져 있음) */
  undoable: boolean;
}

export class MergeError extends Error {
  readonly code: "not_found" | "not_active" | "same" | "inbox" | "undone" | "moved_on";
  constructor(code: MergeError["code"], m: string) {
    super(m);
    this.code = code;
  }
}

function tx<T>(pages: PageStore, name: string, fn: () => T): T {
  pages.db.exec(`SAVEPOINT ${name}`);
  try {
    const out = fn();
    pages.db.exec(`RELEASE ${name}`);
    return out;
  } catch (e) {
    pages.db.exec(`ROLLBACK TO ${name}`);
    pages.db.exec(`RELEASE ${name}`);
    throw e;
  }
}

/** keep 이 gone 을 품는다. merge_log id */
export function mergePages(pages: PageStore, keepId: number, goneId: number, o: { proposalId?: number | null; by?: "user" | "otto" } = {}): number {
  const db = pages.db;
  const keep = pages.get(keepId);
  const gone = pages.get(goneId);
  if (!keep || !gone) throw new MergeError("not_found", `없는 쪽: ${!keep ? keepId : goneId}`);
  if (keep.id === gone.id) throw new MergeError("same", "같은 쪽");
  if (keep.status !== "active" || gone.status !== "active") throw new MergeError("not_active", "살아 있는 쪽만 합친다");
  if (keep.kind === "inbox" || gone.kind === "inbox") throw new MergeError("inbox", "받은 함은 합치지 않는다");
  const at = pages.iso();
  return tx(pages, "page_merge", () => {
    const snap: MergeSnapshot = {
      v: 53,
      keep: { title: keep.title, summary: keep.summary, body: keep.body, dirtyAt: keep.dirtyAt },
      gone: { title: gone.title, status: gone.status, dirtyAt: gone.dirtyAt },
      moved: [],
      aliases: [],
      records: [],
      links: { removed: [], added: [] },
    };
    // 별칭
    const keepNorms = new Set((db.prepare("SELECT norm FROM page_aliases WHERE page_id = ?").all(keep.id) as Row[]).map((r) => String(r.norm)));
    for (const a of db.prepare("SELECT alias, norm FROM page_aliases WHERE page_id = ?").all(gone.id) as Row[]) {
      if (keepNorms.has(String(a.norm))) continue;
      db.prepare("INSERT INTO page_aliases (page_id, alias, norm, by) VALUES (?, ?, ?, 'merge')").run(keep.id, String(a.alias), String(a.norm));
      snap.aliases.push(String(a.norm));
    }
    // 붙임
    const has = db.prepare("SELECT 1 FROM page_sources WHERE page_id = ? AND role = 'attach' AND state <> 'moved' AND ((? IS NOT NULL AND source_id = ?) OR (? IS NOT NULL AND fact_id = ?)) LIMIT 1");
    for (const r of db.prepare("SELECT id, source_id, fact_id, state FROM page_sources WHERE page_id = ? AND role = 'attach' AND state <> 'moved' ORDER BY id").all(gone.id) as Row[]) {
      const sid = r.source_id === null ? null : Number(r.source_id);
      const fid = r.fact_id === null ? null : Number(r.fact_id);
      if (has.get(keep.id, sid, sid, fid, fid)) continue;
      db.prepare("UPDATE page_sources SET page_id = ?, state = CASE WHEN state = 'done' THEN 'pending' ELSE state END WHERE id = ?").run(keep.id, Number(r.id));
      snap.moved.push([Number(r.id), String(r.state)]);
    }
    // 기록 묶음
    for (const b of db.prepare("SELECT id, app, filter FROM page_records WHERE page_id = ?").all(gone.id) as Row[]) {
      if (db.prepare("SELECT 1 FROM page_records WHERE page_id = ? AND app = ? AND filter = ?").get(keep.id, String(b.app), String(b.filter))) continue;
      db.prepare("UPDATE page_records SET page_id = ? WHERE id = ?").run(keep.id, Number(b.id));
      snap.records.push(Number(b.id));
    }
    // 잇기
    const links = db.prepare("SELECT from_page, to_page, relation, by, created_at FROM page_links WHERE from_page = ? OR to_page = ?").all(gone.id, gone.id) as Row[];
    for (const l of links) snap.links.removed.push({ from: Number(l.from_page), to: Number(l.to_page), relation: String(l.relation), by: String(l.by), createdAt: String(l.created_at) });
    db.prepare("DELETE FROM page_links WHERE from_page = ? OR to_page = ?").run(gone.id, gone.id);
    for (const l of snap.links.removed) {
      const from = l.from === gone.id ? keep.id : l.from;
      const to = l.to === gone.id ? keep.id : l.to;
      if (from === to) continue;
      const r = db.prepare("INSERT OR IGNORE INTO page_links (from_page, to_page, relation, by, created_at) VALUES (?, ?, ?, ?, ?)").run(from, to, l.relation, l.by, at);
      if (Number(r.changes) === 1) snap.links.added.push([from, to]);
    }
    // 이력: gone 본문은 gone 쪽 이력에, keep 에는 합친 표시
    const rev = db.prepare("INSERT INTO page_revisions (page_id, by, why, changes, prev_summary, prev_body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)");
    const by = o.by ?? "user";
    rev.run(gone.id, by === "otto" ? "otto" : "user", JSON.stringify({ note: `합침 → ${keep.title}`, mergedInto: keep.id }), JSON.stringify([`「${keep.title}」 쪽에 합침`]), gone.summary, gone.body, at);
    rev.run(keep.id, by === "otto" ? "otto" : "user", JSON.stringify({ note: `${gone.title} 합침`, merged: gone.id }), JSON.stringify([`「${gone.title}」 쪽을 합침`]), keep.summary, keep.body, at);
    db.prepare("UPDATE pages SET status = 'merged', merged_into = ?, updated_at = ? WHERE id = ?").run(keep.id, at, gone.id);
    db.prepare("UPDATE pages SET dirty_at = COALESCE(dirty_at, ?), updated_at = ? WHERE id = ?").run(at, at, keep.id);
    return Number(
      db.prepare("INSERT INTO merge_log (proposal_id, keep_page, gone_page, snapshot, by, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(o.proposalId ?? null, keep.id, gone.id, JSON.stringify(snap), by, at).lastInsertRowid,
    );
  });
}

/** 합치기 되돌리기. 다시 살아난 쪽 id */
export function undoMerge(pages: PageStore, logId: number, note = ""): number {
  const db = pages.db;
  const row = db.prepare("SELECT * FROM merge_log WHERE id = ?").get(logId) as Row | undefined;
  if (!row) throw new MergeError("not_found", `없는 합치기: ${logId}`);
  if (row.undone_at) throw new MergeError("undone", "이미 되돌렸다");
  const keepId = Number(row.keep_page);
  const goneId = Number(row.gone_page);
  const keep = pages.get(keepId);
  const gone = pages.get(goneId);
  if (!keep || !gone || keep.status !== "active" || gone.status !== "merged" || gone.mergedInto !== keepId) throw new MergeError("moved_on", "그 뒤로 쪽이 바뀌어(다시 합침·보관) 되돌릴 수 없다");
  const snap = JSON.parse(String(row.snapshot)) as MergeSnapshot;
  const mergedAt = String(row.created_at);
  const at = pages.iso();
  return tx(pages, "page_unmerge", () => {
    for (const [id, st] of snap.moved) db.prepare("UPDATE page_sources SET page_id = ?, state = CASE WHEN state = 'moved' THEN 'moved' ELSE ? END WHERE id = ? AND page_id = ?").run(goneId, st, id, keepId);
    for (const n of snap.aliases) db.prepare("DELETE FROM page_aliases WHERE page_id = ? AND norm = ? AND by = 'merge'").run(keepId, n);
    for (const id of snap.records) db.prepare("UPDATE page_records SET page_id = ? WHERE id = ? AND page_id = ?").run(goneId, id, keepId);
    for (const [from, to] of snap.links.added) db.prepare("DELETE FROM page_links WHERE from_page = ? AND to_page = ?").run(from, to);
    for (const l of snap.links.removed) db.prepare("INSERT OR IGNORE INTO page_links (from_page, to_page, relation, by, created_at) VALUES (?, ?, ?, ?, ?)").run(l.from, l.to, l.relation, l.by, l.createdAt);
    db.prepare("UPDATE pages SET status = 'active', merged_into = NULL, dirty_at = ?, updated_at = ? WHERE id = ?").run(snap.gone.dirtyAt, at, goneId);
    // keep 본문이 합친 뒤 다시 쓰였으면(gone 근거가 섞였을 수 있음) 합치기 전 본문으로 — 그 뒤 반영한 붙임은 다시 pending
    if (keep.body !== snap.keep.body || keep.summary !== snap.keep.summary) {
      pages.setBody(keepId, { summary: snap.keep.summary, body: snap.keep.body, changes: [`「${snap.gone.title}」 합치기 되돌림`] }, "otto", { note: "합치기 되돌림" });
      db.prepare("UPDATE page_sources SET state = 'pending', done_at = NULL WHERE page_id = ? AND role = 'attach' AND state = 'done' AND done_at > ?").run(keepId, mergedAt);
    }
    const pending = db.prepare("SELECT 1 FROM page_sources WHERE page_id = ? AND role = 'attach' AND state = 'pending' LIMIT 1").get(keepId);
    db.prepare("UPDATE pages SET dirty_at = ?, updated_at = ? WHERE id = ?").run(pending ? (keep.dirtyAt ?? at) : snap.keep.dirtyAt, at, keepId);
    db.prepare("INSERT INTO page_revisions (page_id, by, why, changes, prev_summary, prev_body, created_at) VALUES (?, 'user', ?, ?, ?, ?, ?)").run(
      goneId,
      JSON.stringify({ note: "합치기 되돌림", from: keepId }),
      JSON.stringify([`「${keep.title}」에서 다시 나옴`]),
      gone.summary,
      gone.body,
      at,
    );
    if (row.proposal_id !== null) db.prepare("UPDATE page_proposals SET status = 'rejected', decided_at = ? WHERE id = ?").run(at, Number(row.proposal_id));
    db.prepare("INSERT INTO corrections (kind, from_page, to_page, note, created_at) VALUES ('note', ?, ?, ?, ?)").run(keepId, goneId, `합치기 되돌림${note ? `: ${note}` : ""}`.slice(0, 300), at);
    db.prepare("UPDATE page_lint SET verdict = 'different', status = 'resolved', resolved_at = ? WHERE kind = 'duplicate' AND ((page_id = ? AND other_page_id = ?) OR (page_id = ? AND other_page_id = ?))").run(at, keepId, goneId, goneId, keepId);
    db.prepare("UPDATE merge_log SET undone_at = ? WHERE id = ?").run(at, logId);
    return goneId;
  });
}

const entry = (pages: PageStore, r: Row): MergeEntry => {
  const keep = pages.get(Number(r.keep_page));
  const gone = pages.get(Number(r.gone_page));
  const snap = JSON.parse(String(r.snapshot)) as MergeSnapshot;
  return {
    id: Number(r.id),
    proposalId: r.proposal_id === null ? null : Number(r.proposal_id),
    keep: { id: Number(r.keep_page), title: keep?.title ?? snap.keep.title },
    gone: { id: Number(r.gone_page), title: gone?.title ?? snap.gone.title },
    by: String(r.by),
    createdAt: String(r.created_at),
    undoneAt: (r.undone_at as string | null) ?? null,
    undoable: !r.undone_at && keep?.status === "active" && gone?.status === "merged" && gone.mergedInto === keep.id,
  };
};

/** 최근 합치기(쪽을 주면 그 쪽이 품은 것) */
export function merges(pages: PageStore, o: { pageId?: number; limit?: number } = {}): MergeEntry[] {
  const rows = (
    o.pageId === undefined
      ? pages.db.prepare("SELECT * FROM merge_log ORDER BY id DESC LIMIT ?").all(o.limit ?? 20)
      : pages.db.prepare("SELECT * FROM merge_log WHERE keep_page = ? ORDER BY id DESC LIMIT ?").all(o.pageId, o.limit ?? 20)
  ) as Row[];
  return rows.map((r) => entry(pages, r));
}
