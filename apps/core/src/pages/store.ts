// 주제 쪽 표(pages·page_aliases·page_sources·page_links·page_revisions·corrections·page_proposals·page_records — DB v52, O-72) 읽고 쓰기.
// i18n-ignore-file — 개발자 오류·로그만
//   - 본문은 고칠 때마다 옛 본문 전체를 page_revisions 에 남긴다(by otto·user·seed).
//   - 붙임(role attach)은 지우지 않는다: state pending → 밤 다시 쓰기가 반영하면 done, 사용자가 옮기면 moved.
//   - 인용(role cite)은 본문을 바꿀 때마다 다시 만든다(본문의 [c:n]·[f:n] 에서).
import type { DatabaseSync } from "node:sqlite";
import { citesOf } from "./body.ts";

export const PAGE_KINDS = ["person", "project", "topic", "place", "inbox"] as const;
export type PageKind = (typeof PAGE_KINDS)[number];

export interface Page {
  id: number;
  kind: PageKind;
  title: string;
  summary: string;
  body: string;
  userLines: string[];
  status: "active" | "archived" | "merged";
  mergedInto: number | null;
  seedKey: string | null;
  createdBy: "seed" | "otto" | "user";
  dirtyAt: string | null;
  rewrittenAt: string | null;
  createdAt: string;
  updatedAt: string;
  aliases: string[];
}

export interface Proposal {
  id: number;
  kind: "new" | "merge";
  title: string;
  pageKind: PageKind | null;
  pageId: number | null;
  otherPageId: number | null;
  reason: string;
  sourceIds: number[];
  status: "open" | "accepted" | "rejected";
  createdAt: string;
}

export interface Revision {
  id: number;
  by: "otto" | "user" | "seed";
  why: { sources?: number[]; facts?: number[]; note?: string };
  changes: string[];
  prevSummary: string;
  prevBody: string;
  createdAt: string;
}

export interface RecordBinding {
  id: number;
  pageId: number;
  app: string;
  filter: Record<string, unknown>;
  addedBy: "seed" | "otto" | "user";
}

type Row = Record<string, unknown>;

/** 별칭 비교 글: 소문자, 공백·문장부호 없앰 */
export const norm = (s: string): string => s.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");

/** 기억 사실 대상 → 묶음 열쇠(첫 낱말, 소문자, 문장부호 없앰) */
export const factKey = (subject: string): string => norm(subject.trim().split(/\s+/)[0] ?? "");

const json = <T>(v: unknown, d: T): T => {
  try {
    return v ? (JSON.parse(String(v)) as T) : d;
  } catch {
    return d;
  }
};

export class PageStore {
  readonly db: DatabaseSync;
  private readonly now: () => number;

  constructor(db: DatabaseSync, now: () => number = Date.now) {
    this.db = db;
    this.now = now;
  }

  iso(): string {
    return new Date(this.now()).toISOString();
  }

  private toPage(r: Row): Page {
    const id = Number(r.id);
    return {
      id,
      kind: String(r.kind) as PageKind,
      title: String(r.title),
      summary: String(r.summary),
      body: String(r.body_md),
      userLines: json<string[]>(r.user_lines, []),
      status: String(r.status) as Page["status"],
      mergedInto: r.merged_into === null ? null : Number(r.merged_into),
      seedKey: (r.seed_key as string | null) ?? null,
      createdBy: String(r.created_by) as Page["createdBy"],
      dirtyAt: (r.dirty_at as string | null) ?? null,
      rewrittenAt: (r.rewritten_at as string | null) ?? null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
      aliases: (this.db.prepare("SELECT alias FROM page_aliases WHERE page_id = ? ORDER BY alias").all(id) as Row[]).map((a) => String(a.alias)),
    };
  }

  get(id: number): Page | null {
    const r = this.db.prepare("SELECT * FROM pages WHERE id = ?").get(id) as Row | undefined;
    return r ? this.toPage(r) : null;
  }

  /** 합쳐진 쪽이면 합친 쪽으로 따라간다 */
  resolve(id: number): Page | null {
    let p = this.get(id);
    for (let i = 0; p && p.status === "merged" && p.mergedInto && i < 5; i++) p = this.get(p.mergedInto);
    return p;
  }

  bySeed(key: string): Page | null {
    const r = this.db.prepare("SELECT * FROM pages WHERE seed_key = ?").get(key) as Row | undefined;
    return r ? this.toPage(r) : null;
  }

  /** 제목·별칭이 같은(norm) 살아 있는 쪽 */
  byName(name: string): Page | null {
    const n = norm(name);
    if (!n) return null;
    const r = this.db
      .prepare("SELECT p.* FROM pages p LEFT JOIN page_aliases a ON a.page_id = p.id WHERE p.status = 'active' AND (a.norm = ? OR lower(replace(p.title, ' ', '')) = ?) ORDER BY p.id LIMIT 1")
      .get(n, n) as Row | undefined;
    return r ? this.toPage(r) : null;
  }

  list(o: { kind?: PageKind; status?: Page["status"] } = {}): Page[] {
    const rows = this.db
      .prepare(`SELECT * FROM pages WHERE status = ? ${o.kind ? "AND kind = ?" : ""} ORDER BY COALESCE(rewritten_at, updated_at) DESC, id`)
      .all(...[o.status ?? "active", ...(o.kind ? [o.kind] : [])]) as Row[];
    return rows.map((r) => this.toPage(r));
  }

  create(p: { kind: PageKind; title: string; summary?: string; body?: string; seedKey?: string | null; by: Page["createdBy"]; aliases?: string[] }): Page {
    const at = this.iso();
    const id = Number(
      this.db
        .prepare("INSERT INTO pages (kind, title, summary, body_md, seed_key, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .run(p.kind, p.title.slice(0, 120), p.summary ?? "", p.body ?? "", p.seedKey ?? null, p.by, at, at).lastInsertRowid,
    );
    for (const a of [p.title, ...(p.aliases ?? [])]) this.addAlias(id, a, p.by === "user" ? "user" : "seed");
    return this.get(id)!;
  }

  addAlias(pageId: number, alias: string, by = "otto"): void {
    const a = alias.trim();
    if (!norm(a)) return;
    this.db.prepare("INSERT OR IGNORE INTO page_aliases (page_id, alias, norm, by) VALUES (?, ?, ?, ?)").run(pageId, a.slice(0, 80), norm(a), by);
  }

  /** 모든 살아 있는 쪽의 별칭(붙일 곳 찾기) */
  aliasTable(): { pageId: number; alias: string; norm: string }[] {
    return (this.db.prepare("SELECT a.page_id, a.alias, a.norm FROM page_aliases a JOIN pages p ON p.id = a.page_id WHERE p.status = 'active' AND p.kind <> 'inbox'").all() as Row[]).map((r) => ({
      pageId: Number(r.page_id),
      alias: String(r.alias),
      norm: String(r.norm),
    }));
  }

  // ── 붙임 ─────────────────────────────

  /** 자료·사실을 쪽에 붙인다(이미 붙어 있으면 그대로). 붙었으면 쪽을 dirty 로 */
  attach(pageId: number, a: { sourceId?: number | null; factId?: number | null; by: string; why?: string }): boolean {
    const had = a.sourceId
      ? this.db.prepare("SELECT 1 FROM page_sources WHERE page_id = ? AND role = 'attach' AND source_id = ? AND state <> 'moved'").get(pageId, a.sourceId)
      : this.db.prepare("SELECT 1 FROM page_sources WHERE page_id = ? AND role = 'attach' AND fact_id = ? AND state <> 'moved'").get(pageId, a.factId ?? null);
    if (had) return false;
    const at = this.iso();
    this.db.prepare("INSERT INTO page_sources (page_id, role, source_id, fact_id, state, by, why, created_at) VALUES (?, 'attach', ?, ?, 'pending', ?, ?, ?)").run(pageId, a.sourceId ?? null, a.factId ?? null, a.by, a.why ?? null, at);
    this.db.prepare("UPDATE pages SET dirty_at = COALESCE(dirty_at, ?) WHERE id = ?").run(at, pageId);
    return true;
  }

  /** 이 자료가 이미 어느 쪽에든 붙었나(옮긴 것 포함) */
  isAttached(sourceId: number): boolean {
    return !!this.db.prepare("SELECT 1 FROM page_sources WHERE role = 'attach' AND source_id = ?").get(sourceId);
  }

  /** 쪽에 붙고 아직 반영하지 않은 것 */
  pending(pageId: number): { id: number; sourceId: number | null; factId: number | null; by: string }[] {
    return (this.db.prepare("SELECT id, source_id, fact_id, by FROM page_sources WHERE page_id = ? AND role = 'attach' AND state = 'pending' ORDER BY id").all(pageId) as Row[]).map((r) => ({
      id: Number(r.id),
      sourceId: r.source_id === null ? null : Number(r.source_id),
      factId: r.fact_id === null ? null : Number(r.fact_id),
      by: String(r.by),
    }));
  }

  markDone(ids: number[]): void {
    const at = this.iso();
    const st = this.db.prepare("UPDATE page_sources SET state = 'done', done_at = ? WHERE id = ? AND state = 'pending'");
    for (const id of ids) st.run(at, id);
  }

  /** 다시 쓸 쪽(새 근거가 붙은 것) — 오래 기다린 것부터 */
  dirtyPages(limit = 100): Page[] {
    return (this.db.prepare("SELECT * FROM pages WHERE status = 'active' AND dirty_at IS NOT NULL ORDER BY dirty_at, id LIMIT ?").all(limit) as Row[]).map((r) => this.toPage(r));
  }

  /** 남은 pending 이 없으면 dirty 를 걷는다 */
  settleDirty(pageId: number): void {
    const left = this.db.prepare("SELECT 1 FROM page_sources WHERE page_id = ? AND role = 'attach' AND state = 'pending' LIMIT 1").get(pageId);
    if (!left) this.db.prepare("UPDATE pages SET dirty_at = NULL WHERE id = ?").run(pageId);
  }

  /** 붙은 자료 수(옮긴 것 빼고) */
  sourceCount(pageId: number): number {
    return Number((this.db.prepare("SELECT count(DISTINCT COALESCE('s' || source_id, 'f' || fact_id)) AS n FROM page_sources WHERE page_id = ? AND role = 'attach' AND state <> 'moved'").get(pageId) as Row).n);
  }

  /** 자료가 붙은 쪽들 */
  pagesOfSource(sourceId: number): Page[] {
    return (this.db.prepare("SELECT DISTINCT p.* FROM pages p JOIN page_sources x ON x.page_id = p.id WHERE x.source_id = ? AND x.role = 'attach' AND x.state <> 'moved' AND p.status = 'active'").all(sourceId) as Row[]).map((r) =>
      this.toPage(r),
    );
  }

  /**
   * 사용자가 옮김(「그건 다른 주제야」): from 의 붙임을 moved 로, to 가 있으면 거기 붙이고, 고침 기록을 남긴다.
   * 두 쪽 모두 다시 쓰도록 dirty. from 본문에서 이 자료 인용은 다음 다시 쓰기 때 빠진다(근거 목록에서 빠짐).
   */
  move(sourceId: number, fromPage: number | null, toPage: number | null, note = ""): void {
    const at = this.iso();
    if (fromPage) {
      this.db.prepare("UPDATE page_sources SET state = 'moved', done_at = ? WHERE page_id = ? AND role = 'attach' AND source_id = ? AND state <> 'moved'").run(at, fromPage, sourceId);
      this.db.prepare("UPDATE pages SET dirty_at = COALESCE(dirty_at, ?) WHERE id = ?").run(at, fromPage);
    }
    if (toPage) this.attach(toPage, { sourceId, by: "user", why: note || "옮김" });
    this.db.prepare("INSERT INTO corrections (kind, source_id, from_page, to_page, note, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(toPage ? "move" : "detach", sourceId, fromPage, toPage, note, at);
  }

  /** 최근 고침(붙이기 판단 예시) */
  corrections(limit = 8): { sourceId: number | null; from: string | null; to: string | null; note: string; title: string }[] {
    return (
      this.db
        .prepare(
          "SELECT c.source_id, c.note, f.title AS f, t.title AS t, s.title AS st FROM corrections c LEFT JOIN pages f ON f.id = c.from_page LEFT JOIN pages t ON t.id = c.to_page LEFT JOIN sources s ON s.id = c.source_id WHERE c.kind IN ('move', 'detach') ORDER BY c.id DESC LIMIT ?",
        )
        .all(limit) as Row[]
    ).map((r) => ({ sourceId: r.source_id === null ? null : Number(r.source_id), from: (r.f as string | null) ?? null, to: (r.t as string | null) ?? null, note: String(r.note ?? ""), title: String(r.st ?? "") }));
  }

  // ── 본문 ─────────────────────────────

  /**
   * 본문 바꾸기: 옛 본문을 이력에 남기고 인용 줄을 다시 만든다.
   * by user 면 새로 생긴·바뀐 줄을 user_lines 에 더한다(밤 다시 쓰기가 그대로 둔다). 사용자가 지운 줄은 user_lines 에서도 뺀다.
   */
  setBody(pageId: number, next: { summary?: string; body: string; changes?: string[] }, by: Revision["by"], why: Revision["why"] = {}): void {
    const p = this.get(pageId);
    if (!p) throw new Error(`없는 쪽: ${pageId}`);
    const at = this.iso();
    this.db.exec("SAVEPOINT page_body");
    try {
      this.db
        .prepare("INSERT INTO page_revisions (page_id, by, why, changes, prev_summary, prev_body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .run(pageId, by, JSON.stringify(why), JSON.stringify(next.changes ?? []), p.summary, p.body, at);
      let userLines = p.userLines;
      const lines = next.body.split("\n").map((l) => l.trim()).filter(Boolean);
      if (by === "user") {
        const old = new Set(p.body.split("\n").map((l) => l.trim()));
        const kept = new Set(lines);
        userLines = [...new Set([...userLines.filter((l) => kept.has(l)), ...lines.filter((l) => !old.has(l) && !/^#/.test(l))])];
      }
      this.db
        .prepare(`UPDATE pages SET summary = ?, body_md = ?, user_lines = ?, updated_at = ?${by === "otto" ? ", rewritten_at = ?" : ""} WHERE id = ?`)
        .run(...[next.summary ?? p.summary, next.body, JSON.stringify(userLines), at, ...(by === "otto" ? [at] : []), pageId]);
      this.rebuildCites(pageId, next.body);
      this.db.exec("RELEASE page_body");
    } catch (e) {
      this.db.exec("ROLLBACK TO page_body");
      this.db.exec("RELEASE page_body");
      throw e;
    }
  }

  private rebuildCites(pageId: number, body: string): void {
    const prev = new Map<string, Row>();
    for (const r of this.db.prepare("SELECT marker, source_id, chunk_id, fact_id FROM page_sources WHERE page_id = ? AND role = 'cite'").all(pageId) as Row[]) prev.set(String(r.marker), r);
    this.db.prepare("DELETE FROM page_sources WHERE page_id = ? AND role = 'cite'").run(pageId);
    const ins = this.db.prepare("INSERT INTO page_sources (page_id, role, source_id, chunk_id, fact_id, marker, anchor, state, by, created_at) VALUES (?, 'cite', ?, ?, ?, ?, ?, 'done', 'otto', ?)");
    const chunkSrc = this.db.prepare("SELECT source_id FROM chunks WHERE id = ?");
    const at = this.iso();
    for (const c of citesOf(body)) {
      const marker = `${c.type}:${c.id}`;
      if (c.type === "f") {
        ins.run(pageId, null, null, this.db.prepare("SELECT 1 FROM memory_facts WHERE id = ?").get(c.id) ? c.id : null, marker, `L${c.line}`, at);
        continue;
      }
      const live = chunkSrc.get(c.id) as Row | undefined;
      const old = prev.get(marker);
      const sourceId = live ? Number(live.source_id) : old?.source_id != null ? Number(old.source_id) : null;
      ins.run(pageId, sourceId, live ? c.id : null, null, marker, `L${c.line}`, at);
    }
  }

  /** 인용 표시 → 근거(자료 또는 사실). 조각이 사라졌어도 자료는 남는다 */
  citeTargets(pageId: number): Map<string, { sourceId: number | null; chunkId: number | null; factId: number | null }> {
    const out = new Map<string, { sourceId: number | null; chunkId: number | null; factId: number | null }>();
    for (const r of this.db.prepare("SELECT marker, source_id, chunk_id, fact_id FROM page_sources WHERE page_id = ? AND role = 'cite'").all(pageId) as Row[])
      out.set(String(r.marker), { sourceId: r.source_id === null ? null : Number(r.source_id), chunkId: r.chunk_id === null ? null : Number(r.chunk_id), factId: r.fact_id === null ? null : Number(r.fact_id) });
    return out;
  }

  revisions(pageId: number, limit = 20): Revision[] {
    return (this.db.prepare("SELECT * FROM page_revisions WHERE page_id = ? ORDER BY id DESC LIMIT ?").all(pageId, limit) as Row[]).map((r) => ({
      id: Number(r.id),
      by: String(r.by) as Revision["by"],
      why: json(r.why, {}),
      changes: json<string[]>(r.changes, []),
      prevSummary: String(r.prev_summary),
      prevBody: String(r.prev_body),
      createdAt: String(r.created_at),
    }));
  }

  // ── 잇기 ─────────────────────────────

  link(from: number, to: number, relation: string, by = "otto"): void {
    if (from === to) return;
    this.db
      .prepare("INSERT INTO page_links (from_page, to_page, relation, by, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(from_page, to_page) DO UPDATE SET relation = excluded.relation")
      .run(from, to, relation.slice(0, 80), by, this.iso());
  }

  links(pageId: number): { id: number; title: string; kind: PageKind; relation: string }[] {
    return (
      this.db
        .prepare(
          "SELECT p.id, p.title, p.kind, l.relation FROM page_links l JOIN pages p ON p.id = l.to_page WHERE l.from_page = ? AND p.status = 'active' UNION SELECT p.id, p.title, p.kind, l.relation FROM page_links l JOIN pages p ON p.id = l.from_page WHERE l.to_page = ? AND p.status = 'active'",
        )
        .all(pageId, pageId) as Row[]
    ).map((r) => ({ id: Number(r.id), title: String(r.title), kind: String(r.kind) as PageKind, relation: String(r.relation) }));
  }

  // ── 제안 ─────────────────────────────

  /** 제안 하나(같은 제목의 열린 새 쪽 제안·같은 두 쪽의 합치기 제안이 이미 있으면 그대로) */
  propose(p: { kind: "new" | "merge"; title?: string; pageKind?: PageKind; pageId?: number; otherPageId?: number; reason: string; sourceIds?: number[] }): number | null {
    if (p.kind === "new") {
      if (!p.title || this.byName(p.title)) return null;
      const had = this.db.prepare("SELECT id, source_ids FROM page_proposals WHERE kind = 'new' AND status IN ('open', 'rejected') AND lower(replace(title, ' ', '')) = ?").get(norm(p.title)) as Row | undefined;
      if (had) {
        const ids = [...new Set([...json<number[]>(had.source_ids, []), ...(p.sourceIds ?? [])])].slice(-50);
        this.db.prepare("UPDATE page_proposals SET source_ids = ? WHERE id = ?").run(JSON.stringify(ids), Number(had.id));
        return null;
      }
    } else {
      const [a, b] = [p.pageId ?? 0, p.otherPageId ?? 0].sort((x, y) => x - y);
      if (!a || !b || a === b) return null;
      if (this.db.prepare("SELECT 1 FROM page_proposals WHERE kind = 'merge' AND ((page_id = ? AND other_page_id = ?) OR (page_id = ? AND other_page_id = ?))").get(a, b, b, a)) return null;
    }
    return Number(
      this.db
        .prepare("INSERT INTO page_proposals (kind, title, page_kind, page_id, other_page_id, reason, source_ids, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .run(p.kind, p.title ?? "", p.pageKind ?? null, p.pageId ?? null, p.otherPageId ?? null, p.reason.slice(0, 300), JSON.stringify(p.sourceIds ?? []), this.iso()).lastInsertRowid,
    );
  }

  proposals(status: Proposal["status"] = "open", since?: string): Proposal[] {
    return (this.db.prepare(`SELECT * FROM page_proposals WHERE status = ? ${since ? "AND created_at > ?" : ""} ORDER BY id`).all(...[status, ...(since ? [since] : [])]) as Row[]).map((r) => ({
      id: Number(r.id),
      kind: String(r.kind) as Proposal["kind"],
      title: String(r.title),
      pageKind: (r.page_kind as PageKind | null) ?? null,
      pageId: r.page_id === null ? null : Number(r.page_id),
      otherPageId: r.other_page_id === null ? null : Number(r.other_page_id),
      reason: String(r.reason),
      sourceIds: json<number[]>(r.source_ids, []),
      status: String(r.status) as Proposal["status"],
      createdAt: String(r.created_at),
    }));
  }

  /**
   * 제안 받기·버리기. 받으면: 새 쪽은 만들고 모아 둔 자료를 붙인다 · 합치기는 둘째 쪽을 merged(merged_into 첫 쪽)로,
   * 그 별칭·붙임·기록 묶음을 첫 쪽으로 옮기고 첫 쪽을 다시 쓰게 한다(본문은 밤에 합쳐 쓴다). 만든·남은 쪽 id.
   */
  decide(id: number, accept: boolean): number | null {
    const p = this.proposals("open").find((x) => x.id === id);
    if (!p) return null;
    const at = this.iso();
    this.db.prepare("UPDATE page_proposals SET status = ?, decided_at = ? WHERE id = ?").run(accept ? "accepted" : "rejected", at, id);
    if (!accept) return null;
    if (p.kind === "new") {
      const page = this.byName(p.title) ?? this.create({ kind: p.pageKind ?? "topic", title: p.title, by: "user" });
      for (const s of p.sourceIds) this.attach(page.id, { sourceId: s, by: "user", why: "제안 받음" });
      return page.id;
    }
    const keep = p.pageId!;
    const gone = p.otherPageId!;
    this.db.prepare("UPDATE pages SET status = 'merged', merged_into = ?, updated_at = ? WHERE id = ?").run(keep, at, gone);
    this.db.prepare("INSERT OR IGNORE INTO page_aliases (page_id, alias, norm, by) SELECT ?, alias, norm, by FROM page_aliases WHERE page_id = ?").run(keep, gone);
    this.db.prepare("UPDATE page_sources SET page_id = ?, state = CASE WHEN state = 'done' THEN 'pending' ELSE state END WHERE page_id = ? AND role = 'attach'").run(keep, gone);
    this.db.prepare("UPDATE OR IGNORE page_records SET page_id = ? WHERE page_id = ?").run(keep, gone);
    this.db.prepare("UPDATE pages SET dirty_at = COALESCE(dirty_at, ?) WHERE id = ?").run(at, keep);
    return keep;
  }

  // ── 기록 묶음 ─────────────────────────────

  bindRecords(pageId: number, app: string, filter: Record<string, unknown>, by: RecordBinding["addedBy"]): void {
    this.db.prepare("INSERT OR IGNORE INTO page_records (page_id, app, filter, added_by, created_at) VALUES (?, ?, ?, ?, ?)").run(pageId, app, JSON.stringify(filter), by, this.iso());
  }

  bindings(pageId?: number): RecordBinding[] {
    const rows = (pageId === undefined ? this.db.prepare("SELECT b.* FROM page_records b JOIN pages p ON p.id = b.page_id WHERE p.status = 'active'").all() : this.db.prepare("SELECT * FROM page_records WHERE page_id = ? ORDER BY id").all(pageId)) as Row[];
    return rows.map((r) => ({ id: Number(r.id), pageId: Number(r.page_id), app: String(r.app), filter: json(r.filter, {}), addedBy: String(r.added_by) as RecordBinding["addedBy"] }));
  }

  getKv(key: string): string | undefined {
    return (this.db.prepare("SELECT value FROM kv WHERE key = ?").get(key) as { value: string } | undefined)?.value;
  }

  setKv(key: string, value: string): void {
    this.db.prepare("INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
  }
}
