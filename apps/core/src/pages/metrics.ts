// 세컨드 브레인 품질 지표(O-74) — 모두 코드가 센다(모델 없음). cli metrics · GET /api/pages/metrics · 쪽 제안 시트의 작은 칸 · 하루 한 번 brain_metrics 사본.
// i18n-ignore-file — 지표 이름(개발자·로그)
//   겹침 비율      = 열린 겹침 의심(page_lint duplicate, 모델이 다르다고 하지 않은 것)에 든 쪽 수 / 살아 있는 쪽 수(받은 함 빼고)
//   잘못 합친 비율 = 되돌린 합치기 / 합치기(merge_log)
//   고침 수        = corrections(옮김 move · 떼기 detach · 합치기 되돌림 note) — 모두와 지난 30일
//   안 쓰인 자료   = 붙일 자료 종류(attach.ts ATTACH_KINDS) 중 어느 쪽(받은 함 빼고)에도 안 붙은 것의 몫
//   붙이기 결과    = 지난 30일 붙이기(모델 llm·규칙 rule — 씨앗·사용자 빼고): 붙임 · 받은 함 · 나중에 옮김(= 틀린 붙임의 대리 값) · 정확도 대리 = 1 − 옮김/붙임
//   사실 근거      = fact_sources 로 자료와 이어진 열린 사실 / 열린 사실
//   운영 DB(v52, 새 표 없음)에서도 돌게 표가 없으면 그 칸은 null.
import type { DatabaseSync } from "node:sqlite";
import { ATTACH_KINDS } from "./attach.ts";

type Row = Record<string, unknown>;

export interface BrainMetrics {
  at: string;
  pages: { active: number; byKind: Record<string, number>; merged: number };
  duplicates: { pagesInvolved: number; openPairs: number; rate: number | null; openMergeProposals: number; openNewProposals: number };
  merges: { total: number; undone: number; wrongRate: number | null };
  corrections: { total: number; last30: number; byKind: Record<string, number> };
  sources: { attachable: number; unused: number; unusedRate: number | null; byKind: Record<string, { total: number; unused: number }> };
  attach: { since: string; attached: number; inbox: number; movedLater: number; byWho: Record<string, number>; accuracyProxy: number | null };
  facts: { open: number; linked: number | null; rate: number | null };
  lint: Record<string, number> | null;
}

const has = (db: DatabaseSync, t: string) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
const n = (db: DatabaseSync, sql: string, ...a: (string | number)[]) => Number((db.prepare(sql).get(...a) as Row).n ?? 0);
const ratio = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 1000 : null);

export function computeMetrics(db: DatabaseSync, now = Date.now()): BrainMetrics {
  const at = new Date(now).toISOString();
  const since = new Date(now - 30 * 86_400_000).toISOString();
  const byKind: Record<string, number> = {};
  for (const r of db.prepare("SELECT kind, count(*) AS n FROM pages WHERE status = 'active' AND kind <> 'inbox' GROUP BY kind").all() as Row[]) byKind[String(r.kind)] = Number(r.n);
  const active = Object.values(byKind).reduce((a, b) => a + b, 0);
  const merged = n(db, "SELECT count(*) AS n FROM pages WHERE status = 'merged'");

  const lintOn = has(db, "page_lint");
  let pagesInvolved = 0;
  let openPairs = 0;
  let lint: Record<string, number> | null = null;
  if (lintOn) {
    const pairs = db.prepare("SELECT l.page_id, l.other_page_id FROM page_lint l JOIN pages a ON a.id = l.page_id JOIN pages b ON b.id = l.other_page_id WHERE l.kind = 'duplicate' AND l.status = 'open' AND a.status = 'active' AND b.status = 'active' AND (l.verdict IS NULL OR l.verdict = 'same')").all() as Row[];
    openPairs = pairs.length;
    pagesInvolved = new Set(pairs.flatMap((p) => [Number(p.page_id), Number(p.other_page_id)])).size;
    lint = {};
    for (const r of db.prepare("SELECT kind, count(*) AS n FROM page_lint WHERE status = 'open' GROUP BY kind").all() as Row[]) lint[String(r.kind)] = Number(r.n);
  }
  const openProps = (k: string) =>
    n(db, "SELECT count(*) AS n FROM page_proposals pp LEFT JOIN pages a ON a.id = pp.page_id LEFT JOIN pages b ON b.id = pp.other_page_id WHERE pp.kind = ? AND pp.status = 'open' AND (pp.kind = 'new' OR (a.status = 'active' AND b.status = 'active'))", k);

  const mergeOn = has(db, "merge_log");
  const mTotal = mergeOn ? n(db, "SELECT count(*) AS n FROM merge_log") : 0;
  const mUndone = mergeOn ? n(db, "SELECT count(*) AS n FROM merge_log WHERE undone_at IS NOT NULL") : 0;

  const cByKind: Record<string, number> = {};
  for (const r of db.prepare("SELECT kind, count(*) AS n FROM corrections GROUP BY kind").all() as Row[]) cByKind[String(r.kind)] = Number(r.n);

  const kinds = [...ATTACH_KINDS];
  const q = kinds.map(() => "?").join(", ");
  const srcByKind: Record<string, { total: number; unused: number }> = {};
  for (const r of db
    .prepare(
      `SELECT s.kind, count(*) AS total, sum(CASE WHEN EXISTS (SELECT 1 FROM page_sources x JOIN pages p ON p.id = x.page_id WHERE x.source_id = s.id AND x.role = 'attach' AND x.state <> 'moved' AND p.kind <> 'inbox' AND p.status <> 'archived') THEN 0 ELSE 1 END) AS unused FROM sources s WHERE s.status = 'indexed' AND s.kind IN (${q}) GROUP BY s.kind`,
    )
    .all(...kinds) as Row[])
    srcByKind[String(r.kind)] = { total: Number(r.total), unused: Number(r.unused) };
  const attachable = Object.values(srcByKind).reduce((a, b) => a + b.total, 0);
  const unused = Object.values(srcByKind).reduce((a, b) => a + b.unused, 0);

  const byWho: Record<string, number> = {};
  for (const r of db.prepare("SELECT x.by, count(*) AS n FROM page_sources x JOIN pages p ON p.id = x.page_id WHERE x.role = 'attach' AND x.source_id IS NOT NULL AND x.created_at >= ? AND x.by IN ('llm', 'rule') AND p.kind <> 'inbox' GROUP BY x.by").all(since) as Row[]) byWho[String(r.by)] = Number(r.n);
  const attached = Object.values(byWho).reduce((a, b) => a + b, 0);
  const inbox = n(db, "SELECT count(*) AS n FROM page_sources x JOIN pages p ON p.id = x.page_id WHERE x.role = 'attach' AND x.created_at >= ? AND p.kind = 'inbox'", since);
  const movedLater = n(db, "SELECT count(*) AS n FROM page_sources x JOIN pages p ON p.id = x.page_id WHERE x.role = 'attach' AND x.state = 'moved' AND x.created_at >= ? AND x.by IN ('llm', 'rule') AND p.kind <> 'inbox'", since);

  const openFacts = n(db, "SELECT count(*) AS n FROM memory_facts WHERE valid_to IS NULL");
  const linked = has(db, "fact_sources") ? n(db, "SELECT count(DISTINCT f.fact_id) AS n FROM fact_sources f JOIN memory_facts m ON m.id = f.fact_id WHERE m.valid_to IS NULL") : null;

  return {
    at,
    pages: { active, byKind, merged },
    duplicates: { pagesInvolved, openPairs, rate: lintOn ? ratio(pagesInvolved, active) : null, openMergeProposals: openProps("merge"), openNewProposals: openProps("new") },
    merges: { total: mTotal, undone: mUndone, wrongRate: mergeOn ? ratio(mUndone, mTotal) : null },
    corrections: { total: Object.values(cByKind).reduce((a, b) => a + b, 0), last30: n(db, "SELECT count(*) AS n FROM corrections WHERE created_at >= ?", since), byKind: cByKind },
    sources: { attachable, unused, unusedRate: ratio(unused, attachable), byKind: srcByKind },
    attach: { since, attached, inbox, movedLater, byWho, accuracyProxy: attached ? Math.round((1 - movedLater / attached) * 1000) / 1000 : null },
    facts: { open: openFacts, linked, rate: linked === null ? null : ratio(linked, openFacts) },
    lint,
  };
}

/** 하루 하나 사본(이미 있으면 그대로). 남겼으면 true */
export function snapshotMetrics(db: DatabaseSync, day: string, now = Date.now()): boolean {
  if (!has(db, "brain_metrics") || db.prepare("SELECT 1 FROM brain_metrics WHERE day = ?").get(day)) return false;
  db.prepare("INSERT INTO brain_metrics (day, data, created_at) VALUES (?, ?, ?)").run(day, JSON.stringify(computeMetrics(db, now)), new Date(now).toISOString());
  return true;
}

export function metricsHistory(db: DatabaseSync, limit = 30): { day: string; data: BrainMetrics }[] {
  if (!has(db, "brain_metrics")) return [];
  return (db.prepare("SELECT day, data FROM brain_metrics ORDER BY day DESC LIMIT ?").all(limit) as Row[]).map((r) => ({ day: String(r.day), data: JSON.parse(String(r.data)) as BrainMetrics }));
}

const pct = (x: number | null) => (x === null ? "-" : `${Math.round(x * 1000) / 10}%`);

/** 사람이 읽는 몇 줄(cli·도구) */
export function metricsText(m: BrainMetrics): string {
  return [
    `쪽 ${m.pages.active}개(${Object.entries(m.pages.byKind).map(([k, v]) => `${k} ${v}`).join(" · ")}), 합쳐진 쪽 ${m.pages.merged}`,
    `겹침 의심 ${m.duplicates.openPairs}쌍 · 쪽 ${m.duplicates.pagesInvolved}개(${pct(m.duplicates.rate)}) · 물어볼 합치기 ${m.duplicates.openMergeProposals} · 새 쪽 ${m.duplicates.openNewProposals}`,
    `합치기 ${m.merges.total} · 되돌림 ${m.merges.undone}(잘못 합친 비율 ${pct(m.merges.wrongRate)})`,
    `고침 ${m.corrections.total}(지난 30일 ${m.corrections.last30}) ${JSON.stringify(m.corrections.byKind)}`,
    `안 쓰인 자료 ${m.sources.unused}/${m.sources.attachable}(${pct(m.sources.unusedRate)}) — ${Object.entries(m.sources.byKind).map(([k, v]) => `${k} ${v.unused}/${v.total}`).join(" · ")}`,
    `지난 30일 붙이기: 붙임 ${m.attach.attached}(${JSON.stringify(m.attach.byWho)}) · 받은 함 ${m.attach.inbox} · 나중에 옮김 ${m.attach.movedLater} · 정확도 대리 ${pct(m.attach.accuracyProxy)}`,
    `사실 근거: 자료와 이어진 열린 사실 ${m.facts.linked ?? "-"}/${m.facts.open}(${pct(m.facts.rate)})`,
    m.lint ? `점검(열림): ${Object.entries(m.lint).map(([k, v]) => `${k} ${v}`).join(" · ") || "없음"}` : "점검: 표 없음(v52)",
  ].join("\n");
}
